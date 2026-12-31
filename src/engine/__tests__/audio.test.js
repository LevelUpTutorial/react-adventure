import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { LOW_HP_THRESHOLD_RATIO, RUN_OUTCOMES, SAVE_COMPATIBILITY } from '@/data/constants.js';
import { ID_FIRE, ID_ICE, ID_LIGHTNING, ID_NONE } from '@/data/enchantments.js';
import { CITY_ID } from '@/data/locations.js';
import {
  SKILL_BLOOD_PACT,
  SKILL_NO_MERCY,
  SKILL_TACTICAL_SURGE,
} from '@/data/skills.js';
import { AUDIO_PREFS_STORAGE_KEY } from '@/engine/storage.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: vi.fn((key) => (store.has(key) ? store.get(key) : null)),
    setItem: vi.fn((key, value) => {
      store.set(key, String(value));
    }),
    removeItem: vi.fn((key) => store.delete(key)),
    clear: vi.fn(() => store.clear()),
    _store: store,
  };
}

function createAudioParam(initial = 0, { omitRamps = false } = {}) {
  const param = {
    value: initial,
    setValueAtTime: vi.fn((v) => {
      param.value = v;
    }),
  };
  if (!omitRamps) {
    param.linearRampToValueAtTime = vi.fn((v) => {
      param.value = v;
    });
    param.exponentialRampToValueAtTime = vi.fn((v) => {
      param.value = v;
    });
  }
  return param;
}

function createMockAudioContext({
  state = 'running',
  withCompressor = true,
  withFilter = true,
  withNoise = true,
  withDelay = true,
  withPanner = true,
  omitRamps = false,
} = {}) {
  const oscillators = [];
  const gains = [];
  const filters = [];
  const compressors = [];
  const bufferSources = [];
  const buffers = [];
  const delays = [];
  const panners = [];

  const ctx = {
    state,
    currentTime: 2.0,
    sampleRate: 44100,
    destination: { id: 'dest' },
    resume: vi.fn(() => {
      ctx.state = 'running';
      return Promise.resolve();
    }),
    createOscillator: vi.fn(() => {
      const osc = {
        type: 'sine',
        frequency: createAudioParam(440, { omitRamps }),
        detune: createAudioParam(0, { omitRamps }),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      oscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => {
      const node = {
        gain: createAudioParam(1, { omitRamps }),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node;
    }),
    _oscillators: oscillators,
    _gains: gains,
    _filters: filters,
    _compressors: compressors,
    _bufferSources: bufferSources,
    _buffers: buffers,
    _delays: delays,
    _panners: panners,
  };

  if (withFilter) {
    ctx.createBiquadFilter = vi.fn(() => {
      const filter = {
        type: 'lowpass',
        frequency: createAudioParam(1000, { omitRamps }),
        Q: createAudioParam(1, { omitRamps }),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(filter);
      return filter;
    });
  }

  if (withCompressor) {
    ctx.createDynamicsCompressor = vi.fn(() => {
      const comp = {
        threshold: createAudioParam(-24, { omitRamps }),
        knee: createAudioParam(30, { omitRamps }),
        ratio: createAudioParam(12, { omitRamps }),
        attack: createAudioParam(0.003, { omitRamps }),
        release: createAudioParam(0.25, { omitRamps }),
        connect: vi.fn(),
      };
      compressors.push(comp);
      return comp;
    });
  }

  if (withNoise) {
    ctx.createBuffer = vi.fn((channels, length, sampleRate) => {
      const channelData = new Float32Array(length);
      const buf = {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData: vi.fn(() => channelData),
      };
      buffers.push(buf);
      return buf;
    });
    ctx.createBufferSource = vi.fn(() => {
      const src = {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      bufferSources.push(src);
      return src;
    });
  }

  if (withDelay) {
    ctx.createDelay = vi.fn(() => {
      const delay = {
        delayTime: createAudioParam(0.15, { omitRamps }),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      delays.push(delay);
      return delay;
    });
  }

  if (withPanner) {
    ctx.createStereoPanner = vi.fn(() => {
      const panner = {
        pan: createAudioParam(0, { omitRamps }),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      panners.push(panner);
      return panner;
    });
  }

  return ctx;
}

function createConstructible(factory) {
  return vi.fn(function MockCtor(...args) {
    return factory(...args);
  });
}

function advanceAudioClockAndTimers(ctx, ms) {
  ctx.currentTime += ms / 1000;
  vi.advanceTimersByTime(ms);
}

describe('procedural Web Audio engine & multi-voice fantasy sequencer (src/engine/audio.js)', () => {
  let mockStorage;

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    mockStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', mockStorage);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('builds split SFX/Music bus graph with soft limiter, LFO pad filter, stereo delay send, and independent mute toggles', async () => {
    const ctx = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });

    const audio = await import('@/engine/audio.js');
    expect(SAVE_COMPATIBILITY).toBe(3);
    expect(audio.getAudioPreferences()).toEqual({ sfxMuted: false, musicMuted: false });
    expect(audio.isSfxMuted()).toBe(false);
    expect(audio.isMusicMuted()).toBe(false);
    expect(audio.isAudioMuted()).toBe(false);

    // Start Act 3 groove so graph, LFO pad bus, and stereo ping-pong DelayNodes initialize
    audio.updateMusicContext({ locationId: 'act3' });
    expect(ctx.createDynamicsCompressor).toHaveBeenCalledOnce();
    expect(ctx._compressors[0].connect).toHaveBeenCalledWith(ctx.destination);
    expect(ctx._delays).toHaveLength(2); // Stereo L/R ping-pong delay taps
    expect(ctx._panners.length).toBeGreaterThanOrEqual(2);

    // First 3 gains are always masterGain, sfxGain, musicGain
    const [masterGain, sfxGain, musicGain] = ctx._gains;
    expect(masterGain.connect).toHaveBeenCalledWith(ctx._compressors[0]);
    expect(sfxGain.connect).toHaveBeenCalledWith(masterGain);
    expect(musicGain.connect).toHaveBeenCalledWith(masterGain);
    expect(audio.getMusicState().isPlaying).toBe(true);

    // Muting Music stops lookahead scheduling & zeroes musicGain while SFX still play
    audio.setMusicMuted(true);
    expect(audio.isMusicMuted()).toBe(true);
    expect(audio.isSfxMuted()).toBe(false);
    expect(audio.isAudioMuted()).toBe(false);
    expect(audio.getMusicState().isPlaying).toBe(false);
    expect(musicGain.gain.value).toBe(0);
    expect(JSON.parse(mockStorage._store.get(AUDIO_PREFS_STORAGE_KEY))).toEqual({
      sfxMuted: false,
      musicMuted: true,
    });

    const oscBeforeSfx = ctx._oscillators.length;
    advanceAudioClockAndTimers(ctx, 1000);
    expect(ctx._oscillators.length).toBe(oscBeforeSfx); // music stopped

    audio.playHitFeedback('perfect', false);
    expect(ctx._oscillators.length).toBeGreaterThan(oscBeforeSfx); // SFX still play!

    // Unmuting Music resumes active groove; muting SFX silences SFX while Music keeps playing
    audio.setMusicMuted(false);
    expect(audio.getMusicState().isPlaying).toBe(true);
    expect(musicGain.gain.value).toBeGreaterThan(0);

    audio.setSfxMuted(true);
    expect(audio.isSfxMuted()).toBe(true);
    expect(sfxGain.gain.value).toBe(0);

    const oscBeforeMutedSfx = ctx._oscillators.length;
    audio.playHitFeedback('perfect', true);
    audio.playParryFeedback(true, { isTight: true });
    audio.playLootDropFeedback('legendary');
    expect(ctx._oscillators.length).toBe(oscBeforeMutedSfx);

    // Advancing lookahead clock still schedules Music steps while SFX is muted
    advanceAudioClockAndTimers(ctx, 400);
    expect(ctx._oscillators.length).toBeGreaterThan(oscBeforeMutedSfx);

    // Legacy setAudioMuted toggles both buses together
    audio.setAudioMuted(true);
    expect(audio.isAudioMuted()).toBe(true);
    expect(audio.isSfxMuted()).toBe(true);
    expect(audio.isMusicMuted()).toBe(true);
    expect(audio.getMusicState().isPlaying).toBe(false);

    audio.setAudioMuted(false);
    expect(audio.isAudioMuted()).toBe(false);
    expect(audio.getMusicState().isPlaying).toBe(true);

    audio.stopMusic();
    expect(audio.getMusicState().isPlaying).toBe(false);
  });

  it('hydrates initial split SFX/Music mute preferences from localStorage on module load', async () => {
    mockStorage._store.set(
      AUDIO_PREFS_STORAGE_KEY,
      JSON.stringify({ sfxMuted: true, musicMuted: false }),
    );
    const ctx = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });

    const audio = await import('@/engine/audio.js');
    expect(audio.isSfxMuted()).toBe(true);
    expect(audio.isMusicMuted()).toBe(false);
    expect(audio.isAudioMuted()).toBe(false);

    // Calling updateMusicContext while music is muted skips starting scheduler
    audio.setMusicMuted(true);
    const state = audio.updateMusicContext({ locationId: 'act3', isMiniBoss: true });
    expect(state.isPlaying).toBe(false);
    expect(state.trackId).toBe('act3');
    expect(state.tensionLevel).toBe(1);
    audio.stopMusic();
  });

  it('calibrates BPM ranges, musical modes, and biome-matched multi-voice profiles across City + Acts 1-8', async () => {
    const ctx = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });

    const audio = await import('@/engine/audio.js');
    const profiles = audio.MUSIC_PROFILES;

    // 1. City: 92 BPM, D Major / Lydian, pastoral harp/lute + warm pad + gentle brushed/hand-drum pulse
    expect(profiles[CITY_ID].bpm).toBe(92);
    expect(profiles[CITY_ID].rootMidi).toBe(50); // D3
    expect(profiles[CITY_ID].mode).toContain('D');
    expect(profiles[CITY_ID].isAmbient).toBe(true);
    expect(profiles[CITY_ID].fxLayer).toBeNull();

    // 2. Acts 1-5: 136-144 BPM combat cadence with distinct biome identities
    const expectedStandardActs = [
      { id: 'act1', rootMidi: 43, modePart: 'G Mixolydian', leadStyle: 'heroicLute', percStyle: 'gallop' },
      { id: 'act2', rootMidi: 38, modePart: 'Phrygian Dominant', leadStyle: 'oud', percStyle: 'desert' },
      { id: 'act3', rootMidi: 40, modePart: 'E Dorian', leadStyle: 'crystalBell', percStyle: 'ice' },
      { id: 'act4', rootMidi: 36, modePart: 'C Harmonic Minor', leadStyle: 'eerieWind', percStyle: 'timber' },
      { id: 'act5', rootMidi: 38, modePart: 'D Dorian', leadStyle: 'cavernBrass', percStyle: 'anvil' },
    ];
    for (const spec of expectedStandardActs) {
      const p = profiles[spec.id];
      expect(p).toBeDefined();
      expect(p.isAmbient).toBe(false);
      expect(p.bpm).toBeGreaterThanOrEqual(136);
      expect(p.bpm).toBeLessThanOrEqual(144);
      expect(p.rootMidi).toBe(spec.rootMidi);
      expect(p.mode).toContain(spec.modePart);
      expect(p.leadStyle).toBe(spec.leadStyle);
      expect(p.percStyle).toBe(spec.percStyle);
      expect(p.cycleSteps).toBe(16);
      expect(p.bassPattern).toHaveLength(16);
      expect(p.arpPattern).toHaveLength(16);
      expect(p.fxLayer).toBeNull();
    }
    // Act 3 uses strong stereo delay send for icy reflections; Act 2 stays dry for desert punch
    expect(profiles.act3.delaySend).toBeGreaterThan(profiles.act2.delaySend);

    // 3. Acts 6-8: 150-160 BPM space-distortion escalation with FX layer & asymmetrical 7/8 on Act 7
    const expectedUnrealActs = [
      { id: 'act6', rootMidi: 42, modePart: 'F# Locrian', steps: 16 },
      { id: 'act7', rootMidi: 45, modePart: 'Octatonic', steps: 14 }, // 7/8 asymmetrical meter
      { id: 'act8', rootMidi: 35, modePart: 'B Phrygian', steps: 16 },
    ];
    let prevUnrealBpm = 149;
    for (const spec of expectedUnrealActs) {
      const p = profiles[spec.id];
      expect(p.bpm).toBeGreaterThanOrEqual(150);
      expect(p.bpm).toBeLessThanOrEqual(160);
      expect(p.bpm).toBeGreaterThan(prevUnrealBpm);
      prevUnrealBpm = p.bpm;
      expect(p.rootMidi).toBe(spec.rootMidi);
      expect(p.mode).toContain(spec.modePart);
      expect(p.cycleSteps).toBe(spec.steps);
      expect(p.bassPattern).toHaveLength(spec.steps);
      expect(p.arpPattern).toHaveLength(spec.steps);
      expect(p.fxLayer).not.toBeNull();
    }

    // Exercise every biome preset across multi-bar progression to verify all voices & FX synthesize cleanly
    for (const trackId of [CITY_ID, 'act1', 'act2', 'act3', 'act4', 'act5', 'act6', 'act7', 'act8']) {
      const oscBefore = ctx._oscillators.length;
      const noiseBefore = ctx._bufferSources.length;
      audio.updateMusicContext({ locationId: trackId });
      expect(audio.getMusicState().trackId).toBe(trackId);
      expect(audio.getMusicState().baseBpm).toBe(profiles[trackId].bpm);

      // Advance ~3.6 seconds (~2 full bars) so Bar A, Bar B, swells, percussion, and FX sweeps all run
      for (let i = 0; i < 36; i += 1) {
        advanceAudioClockAndTimers(ctx, 100);
      }
      expect(ctx._oscillators.length).toBeGreaterThan(oscBefore + 12);
      expect(ctx._bufferSources.length).toBeGreaterThan(noiseBefore + 4);
      expect(audio.getMusicState().barIndex).toBeGreaterThanOrEqual(1);
      expect(audio.getMusicState().activeVoices).toBeLessThanOrEqual(audio.MAX_ACTIVE_MUSIC_VOICES + 4);
    }

    audio.stopMusic();
  });

  it('schedules notes with sample-accurate lookahead, cleans up ended voice nodes, snaps after tab gaps, and enforces polyphony caps', async () => {
    const ctx = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });

    const audio = await import('@/engine/audio.js');
    expect(audio.SEQUENCER_TICK_MS).toBeGreaterThanOrEqual(80);
    expect(audio.SEQUENCER_TICK_MS).toBeLessThanOrEqual(120);
    expect(audio.SEQUENCER_LOOKAHEAD_SEC).toBeGreaterThanOrEqual(0.12);
    expect(audio.SEQUENCER_LOOKAHEAD_SEC).toBeLessThanOrEqual(0.2);

    ctx.currentTime = 10.0;
    audio.updateMusicContext({ locationId: 'act8', isActBoss: true, isLowHp: true });

    // Exclude the continuous padLfo oscillator (index 0) and inspect scheduled music oscillators
    const scheduledOscs = ctx._oscillators.slice(1);
    expect(scheduledOscs.length).toBeGreaterThan(4);
    for (const osc of scheduledOscs) {
      const startTime = osc.start.mock.calls[0][0];
      expect(startTime).toBeGreaterThanOrEqual(10.0);
      expect(startTime).toBeLessThanOrEqual(10.0 + audio.SEQUENCER_LOOKAHEAD_SEC + 0.05);
    }

    // Firing onended on a finished voice disconnects its node chain and frees its voice slot
    const sampleVoiceOsc = scheduledOscs[0];
    expect(typeof sampleVoiceOsc.onended).toBe('function');
    sampleVoiceOsc.onended();
    expect(sampleVoiceOsc.disconnect).toHaveBeenCalled();

    // Simulate a large background-tab jump (+12 seconds): lookahead snaps forward without flooding hundreds of stale steps
    const oscBeforeJump = ctx._oscillators.length;
    ctx.currentTime += 12.0;
    vi.advanceTimersByTime(audio.SEQUENCER_TICK_MS);
    const spawnedOnWake = ctx._oscillators.length - oscBeforeJump;
    expect(spawnedOnWake).toBeGreaterThan(0);
    expect(spawnedOnWake).toBeLessThanOrEqual(audio.MAX_ACTIVE_MUSIC_VOICES + 4);

    // Saturate overlapping voices across rapid dense Act 8 Boss + FX ticks and verify polyphony cap holds strictly
    for (let i = 0; i < 8; i += 1) {
      advanceAudioClockAndTimers(ctx, 45);
      expect(audio.getMusicState().activeVoices).toBeLessThanOrEqual(audio.MAX_ACTIVE_MUSIC_VOICES + 4);
    }

    // Also works when a mock AudioContext keeps static currentTime while fake timers advance
    const oscBeforeStaticTick = ctx._oscillators.length;
    vi.advanceTimersByTime(500);
    expect(ctx._oscillators.length).toBeGreaterThan(oscBeforeStaticTick);

    audio.stopMusic();
  });

  it('modulates Mini-Boss, Act Boss, Low-HP heartbeat tension, and Victory/Defeat/Retreat run endings without restarting tracks', async () => {
    const ctx = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });

    const audio = await import('@/engine/audio.js');

    // Pure tension rules
    expect(audio.computeMusicTension({ locationId: CITY_ID, isActBoss: true, isLowHp: true })).toBe(0);
    expect(audio.computeMusicTension({ locationId: 'act1' })).toBe(0);
    expect(audio.computeMusicTension({ locationId: 'act1', isMiniBoss: true })).toBe(1);
    expect(audio.computeMusicTension({ locationId: 'act1', isLowHp: true })).toBe(1);
    expect(audio.computeMusicTension({ locationId: 'act1', isMiniBoss: true, isLowHp: true })).toBe(2);
    expect(audio.computeMusicTension({ locationId: 'act1', isActBoss: true })).toBe(2);
    expect(audio.computeMusicTension()).toBe(0);

    // Start Act 2 normal combat groove
    audio.updateMusicContext({ locationId: 'act2' });
    const musicBusFilter = ctx._filters[0];
    const [, , musicGain] = ctx._gains;
    const normalFilterHz = musicBusFilter.frequency.value;
    const normalQ = musicBusFilter.Q.value;
    const normalBpm = audio.getMusicState().bpm;

    advanceAudioClockAndTimers(ctx, 400);
    const stepBeforeTension = audio.getMusicState().stepIndex;
    expect(stepBeforeTension).toBeGreaterThan(0);

    // 1. Mini-Boss tension (level 1): widens filter cutoff & layers counter-motif without resetting stepIndex
    audio.updateMusicContext({ locationId: 'act2', isMiniBoss: true });
    expect(audio.getMusicState().stepIndex).toBe(stepBeforeTension);
    expect(audio.getMusicState().tensionLevel).toBe(1);
    expect(musicBusFilter.frequency.value).toBeGreaterThan(normalFilterHz);

    // 2. Low-HP (< 35%) + Act Boss (level 2): tightens filter Q, opens filter further, and layers low-pass heartbeat pulse
    const oscBeforeBossLowHp = ctx._oscillators.length;
    audio.updateMusicContext({ locationId: 'act2', isActBoss: true, isLowHp: true });
    expect(audio.getMusicState().tensionLevel).toBe(2);
    expect(musicBusFilter.frequency.value).toBeGreaterThan(audio.MUSIC_PROFILES.act2.tensionFilterHz);
    expect(musicBusFilter.Q.value).toBeGreaterThan(normalQ);

    for (let i = 0; i < 20; i += 1) {
      advanceAudioClockAndTimers(ctx, 100);
    }
    const bossLowHpFreqs = ctx._oscillators
      .slice(oscBeforeBossLowHp)
      .map((o) => o.frequency.setValueAtTime.mock.calls[0]?.[0] || 0);
    // Verifies both low-pass heartbeat pulse (~54-62 Hz) and high-register counter-motif (> 500 Hz)
    expect(bossLowHpFreqs.some((f) => f >= 50 && f <= 65)).toBe(true);
    expect(bossLowHpFreqs.some((f) => f >= 500)).toBe(true);

    // 3. Paused combat softly muffles filter and ducks music bus gain
    const activeMusicGain = musicGain.gain.value;
    audio.updateMusicContext({ locationId: 'act2', isActBoss: true, isPaused: true });
    expect(musicGain.gain.value).toBeLessThan(activeMusicGain);
    expect(musicBusFilter.frequency.value).toBeLessThan(normalFilterHz);

    // 4. Run Endings: Victory ducks & resolves with tonic chord swell; Defeat & Retreat slow BPM & filter down
    const oscBeforeVictory = ctx._oscillators.length;
    audio.updateMusicContext({
      locationId: 'act2',
      isActBoss: true,
      isPaused: true,
      runOutcome: RUN_OUTCOMES.VICTORY,
    });
    expect(audio.getMusicState().runOutcome).toBe(RUN_OUTCOMES.VICTORY);
    expect(musicGain.gain.value).toBeLessThan(activeMusicGain);
    expect(ctx._oscillators.length - oscBeforeVictory).toBeGreaterThanOrEqual(4); // 4-note resolution swell

    audio.updateMusicContext({
      locationId: 'act2',
      isPaused: true,
      runOutcome: RUN_OUTCOMES.DEFEAT,
    });
    expect(audio.getMusicState().bpm).toBeLessThan(normalBpm);
    expect(musicBusFilter.frequency.value).toBeLessThan(600);

    audio.updateMusicContext({
      locationId: 'act2',
      isPaused: true,
      runOutcome: RUN_OUTCOMES.RETREAT,
    });
    expect(audio.getMusicState().bpm).toBeLessThan(normalBpm);
    expect(musicBusFilter.frequency.value).toBeLessThan(650);

    // Unknown locationId safely falls back to City at 92 BPM and clears runOutcome
    audio.updateMusicContext({ locationId: 'unknown-realm', runOutcome: RUN_OUTCOMES.DEFEAT });
    expect(audio.getMusicState().trackId).toBe(CITY_ID);
    expect(audio.getMusicState().bpm).toBe(92);
    expect(audio.getMusicState().runOutcome).toBeNull();

    audio.stopMusic();
  });

  it('handles suspended AudioContext, unlockAudio(), and hidden document tab safely', async () => {
    const ctx = createMockAudioContext({ state: 'suspended' });
    ctx.resume = vi.fn(() => Promise.reject(new Error('NotAllowedError')));
    vi.stubGlobal('window', { webkitAudioContext: createConstructible(() => ctx) });

    const audio = await import('@/engine/audio.js');
    audio.updateMusicContext({ locationId: 'act4' });
    expect(audio.getMusicState().isPlaying).toBe(true);

    // While suspended, music ticks do not stack oscillator nodes
    const oscWhileSuspended = ctx._oscillators.length;
    advanceAudioClockAndTimers(ctx, 1000);
    expect(ctx._oscillators.length).toBe(oscWhileSuspended);

    // Unlock on user gesture transitions context to running
    ctx.resume = vi.fn(() => {
      ctx.state = 'running';
      return Promise.resolve();
    });
    expect(audio.unlockAudio()).toBe(true);
    expect(ctx.resume).toHaveBeenCalled();

    // Hidden document pauses music step scheduling
    vi.stubGlobal('document', { hidden: true });
    const oscWhileHidden = ctx._oscillators.length;
    advanceAudioClockAndTimers(ctx, 800);
    expect(ctx._oscillators.length).toBe(oscWhileHidden);

    // Visible document resumes music steps
    vi.stubGlobal('document', { hidden: false });
    advanceAudioClockAndTimers(ctx, 800);
    expect(ctx._oscillators.length).toBeGreaterThan(oscWhileHidden);

    // Unmuting restarts scheduler when music was updated while muted
    audio.stopMusic();
    audio.setMusicMuted(true);
    audio.updateMusicContext({ locationId: 'act5' });
    audio.setMusicMuted(false);
    expect(audio.getMusicState().isPlaying).toBe(true);

    audio.stopMusic();
  });

  it('rate-limits Low-HP heartbeat pulse (< 35%) and respects mute & reset', async () => {
    const ctx = createMockAudioContext();
    const vibrateMock = vi.fn();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });
    vi.stubGlobal('navigator', { vibrate: vibrateMock });

    const audio = await import('@/engine/audio.js');
    expect(LOW_HP_THRESHOLD_RATIO).toBe(0.35);
    expect(audio.LOW_HP_THRESHOLD_RATIO).toBe(0.35);

    expect(audio.playLowHpPulse(10_000)).toBe(true);
    expect(vibrateMock).toHaveBeenLastCalledWith([10, 85, 8]);

    // Blocked within cooldown window
    expect(audio.playLowHpPulse(10_500)).toBe(false);
    expect(audio.playLowHpPulse(10_000 + audio.LOW_HP_PULSE_COOLDOWN_MS - 1)).toBe(false);

    // Fires again once cooldown elapses
    expect(audio.playLowHpPulse(10_000 + audio.LOW_HP_PULSE_COOLDOWN_MS)).toBe(true);

    // Reset allows immediate trigger again
    audio.resetLowHpPulseCooldown();
    expect(audio.playLowHpPulse(10_000 + audio.LOW_HP_PULSE_COOLDOWN_MS + 50)).toBe(true);

    // Muted SFX returns false
    audio.resetLowHpPulseCooldown();
    audio.setSfxMuted(true);
    expect(audio.playLowHpPulse(20_000)).toBe(false);
  });

  it('scales loot drop pitch and harmonic richness strictly ascending across all 6 item rarities', async () => {
    const ctx = createMockAudioContext();
    const vibrateMock = vi.fn();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });
    vi.stubGlobal('navigator', { vibrate: vibrateMock });

    const audio = await import('@/engine/audio.js');
    const rarities = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'perfectLegendary'];

    let prevBaseFreq = 0;
    let prevVoiceCount = 0;
    for (const rarity of rarities) {
      const profile = audio.LOOT_RARITY_PROFILES[rarity];
      expect(profile.notes[0]).toBeGreaterThan(prevBaseFreq);
      prevBaseFreq = profile.notes[0];

      const oscBefore = ctx._oscillators.length;
      audio.playLootDropFeedback(rarity);
      const voicesSpawned = ctx._oscillators.length - oscBefore;
      expect(voicesSpawned).toBeGreaterThanOrEqual(prevVoiceCount);
      prevVoiceCount = voicesSpawned;
    }
    expect(prevVoiceCount).toBeGreaterThan(2);

    // Unknown rarity falls back cleanly to common
    const oscBeforeFallback = ctx._oscillators.length;
    audio.playLootDropFeedback('mythic-unknown');
    expect(ctx._oscillators.length - oscBeforeFallback).toBe(audio.LOOT_RARITY_PROFILES.common.notes.length);
  });

  it('distinguishes Hero sword strikes vs Enemy dull thuds and Normal vs Tight Parry chimes', async () => {
    const ctx = createMockAudioContext();
    const vibrateMock = vi.fn();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });
    vi.stubGlobal('navigator', { vibrate: vibrateMock });

    const audio = await import('@/engine/audio.js');

    // Hero strike uses bright frequencies (>= 450 Hz)
    const beforeHero = ctx._oscillators.length;
    audio.playHitFeedback('good', false);
    const heroStrikeFreqs = ctx._oscillators
      .slice(beforeHero)
      .map((o) => o.frequency.setValueAtTime.mock.calls[0][0]);
    expect(Math.max(...heroStrikeFreqs)).toBeGreaterThanOrEqual(450);

    // Enemy hit uses low dull thud (<= 140 Hz)
    const beforeEnemy = ctx._oscillators.length;
    audio.playEnemyHitFeedback(false);
    const enemyHitFreqs = ctx._oscillators
      .slice(beforeEnemy)
      .map((o) => o.frequency.setValueAtTime.mock.calls[0][0]);
    expect(Math.max(...enemyHitFreqs)).toBeLessThanOrEqual(140);

    // Normal Parry vs Tight Parry: Tight Parry is strictly higher pitch and adds extra crystalline overtone
    const beforeNormalParry = ctx._oscillators.length;
    audio.playParryFeedback(false, { isTight: false });
    const normalParryOscs = ctx._oscillators.slice(beforeNormalParry);
    const normalPeakFreq = Math.max(...normalParryOscs.map((o) => o.frequency.setValueAtTime.mock.calls[0][0]));

    const beforeTightParry = ctx._oscillators.length;
    audio.playParryFeedback(false, { isTight: true });
    const tightParryOscs = ctx._oscillators.slice(beforeTightParry);
    const tightPeakFreq = Math.max(...tightParryOscs.map((o) => o.frequency.setValueAtTime.mock.calls[0][0]));

    expect(tightParryOscs.length).toBeGreaterThan(normalParryOscs.length);
    expect(tightPeakFreq).toBeGreaterThan(normalPeakFreq);
  });

  it('exercises all required combat, archetype, skill, enchantment, milestone, level-up, and run-outcome SFX cues', async () => {
    const ctx = createMockAudioContext();
    const vibrateMock = vi.fn();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });
    vi.stubGlobal('navigator', { vibrate: vibrateMock });

    const audio = await import('@/engine/audio.js');

    // Charge start / ready / heavy slam
    audio.playChargeStartFeedback();
    audio.playChargeReadyFeedback();
    expect(vibrateMock).toHaveBeenLastCalledWith(14);
    audio.playHeavyHitFeedback('perfect', true);
    expect(vibrateMock).toHaveBeenLastCalledWith([26, 18, 38]);
    audio.playHeavyHitFeedback('good', false);
    expect(vibrateMock).toHaveBeenLastCalledWith([22, 16, 30]);

    // Duelist double-beat spawn & strike branches
    audio.playFollowupSpawnFeedback();
    audio.playHitFeedback('perfect', false, { isHeavy: true });
    audio.playHitFeedback('good', true, { isFollowup: true });
    audio.playHitFeedback('good', false, { isFollowup: true });
    audio.playHitFeedback('perfect', true);
    audio.playHitFeedback('perfect', false);
    audio.playHitFeedback('counter', false);
    audio.playHitFeedback('good', true);
    audio.playHitFeedback('good', false);

    // Enemy hit variants
    audio.playEnemyHitFeedback(true);
    audio.playEnemyHitFeedback(false, { blockedByShield: true });

    // Parry variants & lockout tap
    audio.playParryFeedback(true, { isTight: true });
    audio.playParryFeedback(true, { isTight: false });
    audio.playParryWhiffFeedback();
    expect(vibrateMock).toHaveBeenLastCalledWith(18);
    audio.playParryWhiffFeedback({ isLockoutTap: true });
    expect(vibrateMock).toHaveBeenLastCalledWith(8);

    // Miss / evade / enemy shield shatter (zero Aegis SFX exports)
    expect(audio.playShieldChargedFeedback).toBeUndefined();
    expect(audio.playAegisSavedFeedback).toBeUndefined();
    expect(audio.playAegisShatteredFeedback).toBeUndefined();
    audio.playMissFeedback();
    audio.playEvadeFeedback();
    audio.playShieldShatterFeedback();

    // Enemy archetype cues
    audio.playEnrageFeedback();
    audio.playCasterCastFeedback();
    audio.playDisruptionFeedback(true);
    audio.playDisruptionFeedback(false);
    audio.playCounterStanceTelegraphFeedback('warn');
    audio.playCounterStanceTelegraphFeedback('active');

    // Enchantment swaps
    audio.playEnchantmentSwapFeedback(ID_FIRE);
    audio.playEnchantmentSwapFeedback(ID_ICE);
    audio.playEnchantmentSwapFeedback(ID_LIGHTNING);
    audio.playEnchantmentSwapFeedback(ID_NONE);

    // Skills: distinct procedural Web Audio cues for Tactical Surge, Blood Pact, and No Mercy
    const oscBeforeSurge = ctx._oscillators.length;
    audio.playSkillFeedback(false, { skillId: SKILL_TACTICAL_SURGE, didInterrupt: false });
    const surgeOscs = ctx._oscillators.length - oscBeforeSurge;
    expect(surgeOscs).toBeGreaterThanOrEqual(2);

    const oscBeforeSurgeInt = ctx._oscillators.length;
    audio.playSkillFeedback(false, { skillId: SKILL_TACTICAL_SURGE, didInterrupt: true });
    const surgeIntOscs = ctx._oscillators.length - oscBeforeSurgeInt;
    expect(surgeIntOscs).toBeGreaterThan(surgeOscs);

    const oscBeforeBlood = ctx._oscillators.length;
    audio.playSkillFeedback(true, { skillId: SKILL_BLOOD_PACT });
    expect(ctx._oscillators.length - oscBeforeBlood).toBeGreaterThanOrEqual(3);

    const oscBeforeMercy = ctx._oscillators.length;
    audio.playSkillFeedback(false, { skillId: SKILL_NO_MERCY });
    expect(ctx._oscillators.length - oscBeforeMercy).toBeGreaterThanOrEqual(3);

    // Fallback unknown skill id still synthesizes safely
    const oscBeforeUnknownSkill = ctx._oscillators.length;
    audio.playSkillFeedback(false, { skillId: 'UNKNOWN_SKILL' });
    expect(ctx._oscillators.length - oscBeforeUnknownSkill).toBeGreaterThanOrEqual(1);

    // Combo milestones 15x, 25x, 50x + sub-15 no-op
    const oscBeforeNoMilestone = ctx._oscillators.length;
    audio.playComboMilestoneFeedback(10);
    expect(ctx._oscillators.length).toBe(oscBeforeNoMilestone);

    const oscBefore15 = ctx._oscillators.length;
    audio.playComboMilestoneFeedback(15);
    const count15 = ctx._oscillators.length - oscBefore15;

    const oscBefore25 = ctx._oscillators.length;
    audio.playComboMilestoneFeedback(25);
    const count25 = ctx._oscillators.length - oscBefore25;

    const oscBefore50 = ctx._oscillators.length;
    audio.playComboMilestoneFeedback(50);
    const count50 = ctx._oscillators.length - oscBefore50;

    expect(count15).toBe(2);
    expect(count25).toBe(3);
    expect(count50).toBe(4);

    // Run outcomes: victory, defeat, retreat + unknown no-op (also modulates active combat music)
    audio.updateMusicContext({ locationId: 'act1' });
    audio.playRunOutcomeFeedback(RUN_OUTCOMES.VICTORY);
    expect(audio.getMusicState().runOutcome).toBe(RUN_OUTCOMES.VICTORY);
    audio.playRunOutcomeFeedback(RUN_OUTCOMES.DEFEAT);
    expect(audio.getMusicState().runOutcome).toBe(RUN_OUTCOMES.DEFEAT);
    audio.playRunOutcomeFeedback(RUN_OUTCOMES.RETREAT);
    expect(audio.getMusicState().runOutcome).toBe(RUN_OUTCOMES.RETREAT);
    audio.playRunOutcomeFeedback('unknown');
    audio.stopMusic();

    // Level-up, standard vs 3x Empowered vs 5x Jackpot stat upgrade confirmation, Mini-Boss heal, and Reroll cue
    audio.playLevelUpFeedback();
    const oscBeforeStdUpgrade = ctx._oscillators.length;
    audio.playUpgradeConfirmFeedback();
    const stdUpgradeOscCount = ctx._oscillators.length - oscBeforeStdUpgrade;

    const oscBeforeEmpUpgrade = ctx._oscillators.length;
    audio.playUpgradeConfirmFeedback({ tier: 'pity', isEmpowered: true });
    const empUpgradeOscCount = ctx._oscillators.length - oscBeforeEmpUpgrade;
    expect(empUpgradeOscCount).toBeGreaterThan(stdUpgradeOscCount);

    const oscBeforeJackpotUpgrade = ctx._oscillators.length;
    audio.playUpgradeConfirmFeedback({ tier: 'jackpot', isEmpowered: true, isJackpot: true });
    const jackpotUpgradeOscCount = ctx._oscillators.length - oscBeforeJackpotUpgrade;
    expect(jackpotUpgradeOscCount).toBeGreaterThan(empUpgradeOscCount);

    const oscBeforeMiniBossHeal = ctx._oscillators.length;
    audio.playMiniBossHealFeedback();
    expect(ctx._oscillators.length - oscBeforeMiniBossHeal).toBeGreaterThanOrEqual(4);

    const oscBeforeReroll = ctx._oscillators.length;
    audio.playUpgradeRerollFeedback();
    expect(ctx._oscillators.length - oscBeforeReroll).toBeGreaterThanOrEqual(3);

    // Cached noise buffer allocated only once across all calls
    expect(ctx.createBuffer).toHaveBeenCalledOnce();
    expect(ctx._oscillators.length).toBeGreaterThan(50);
  });

  it('gracefully handles missing window/AudioContext, optional node fallbacks, and throwing Web Audio / vibrate APIs', async () => {
    // 1. Completely missing globals
    vi.stubGlobal('window', undefined);
    vi.stubGlobal('navigator', {});
    let audio = await import('@/engine/audio.js');
    expect(audio.unlockAudio()).toBe(false);
    expect(() => {
      audio.vibrate(20);
      audio.updateMusicContext({ locationId: 'act1' });
      audio.playChargeStartFeedback();
      audio.playChargeReadyFeedback();
      audio.playHeavyHitFeedback('perfect', true);
      audio.playFollowupSpawnFeedback();
      audio.playHitFeedback('good', false);
      audio.playMissFeedback();
      audio.playEnemyHitFeedback(false);
      audio.playEvadeFeedback();
      audio.playParryFeedback(false, { isTight: true });
      audio.playParryWhiffFeedback();
      audio.playShieldShatterFeedback();
      audio.playEnrageFeedback();
      audio.playCasterCastFeedback();
      audio.playDisruptionFeedback(false);
      audio.playCounterStanceTelegraphFeedback('active');
      audio.playEnchantmentSwapFeedback(ID_FIRE);
      audio.playSkillFeedback(false);
      audio.playLootDropFeedback('perfectLegendary');
      audio.playComboMilestoneFeedback(50);
      audio.playRunOutcomeFeedback(RUN_OUTCOMES.VICTORY);
      audio.playLevelUpFeedback();
      audio.playMiniBossHealFeedback();
      audio.playUpgradeConfirmFeedback();
      audio.playUpgradeConfirmFeedback({ tier: 'pity', isEmpowered: true });
      audio.playUpgradeConfirmFeedback({ tier: 'jackpot', isJackpot: true });
      audio.playUpgradeRerollFeedback();
      audio.playLowHpPulse(1000);
      audio.playConfettiFirework();
      audio.stopMusic();
    }).not.toThrow();

    // 2. Window exists without AudioContext
    vi.resetModules();
    vi.stubGlobal('window', {});
    audio = await import('@/engine/audio.js');
    expect(audio.unlockAudio()).toBe(false);

    // 3. AudioContext constructor throws & vibrate throws
    vi.resetModules();
    const throwingVibrate = vi.fn(() => {
      throw new Error('Vibration blocked');
    });
    vi.stubGlobal('window', {
      AudioContext: createConstructible(() => {
        throw new Error('NotAllowedError');
      }),
    });
    vi.stubGlobal('navigator', { vibrate: throwingVibrate });
    audio = await import('@/engine/audio.js');
    audio.playChargeReadyFeedback();
    expect(throwingVibrate).toHaveBeenCalledOnce();

    // 4. Minimal AudioContext without compressor, filter, noise, delay, panner, or ramp methods
    vi.resetModules();
    const minimalCtx = createMockAudioContext({
      withCompressor: false,
      withFilter: false,
      withNoise: false,
      withDelay: false,
      withPanner: false,
      omitRamps: true,
    });
    vi.stubGlobal('window', { AudioContext: createConstructible(() => minimalCtx) });
    audio = await import('@/engine/audio.js');
    audio.updateMusicContext({ locationId: 'act6', isActBoss: true });
    advanceAudioClockAndTimers(minimalCtx, 300);
    audio.playHitFeedback('perfect', true);
    audio.playParryFeedback(true, { isTight: true });
    audio.playEnchantmentSwapFeedback(ID_FIRE);
    expect(minimalCtx._oscillators.length).toBeGreaterThan(0);
    audio.stopMusic();

    // 4b. AudioContext with noise & delay support but without createBiquadFilter or createStereoPanner
    vi.resetModules();
    const noFilterPannerCtx = createMockAudioContext({
      withCompressor: false,
      withFilter: false,
      withNoise: true,
      withDelay: true,
      withPanner: false,
    });
    vi.stubGlobal('window', { AudioContext: createConstructible(() => noFilterPannerCtx) });
    audio = await import('@/engine/audio.js');
    audio.updateMusicContext({ locationId: 'act3' });
    audio.playChargeStartFeedback();
    expect(noFilterPannerCtx._bufferSources.length).toBeGreaterThanOrEqual(1);
    expect(noFilterPannerCtx._delays).toHaveLength(2);
    audio.stopMusic();

    // 4c. AudioContext initially throws before user gesture, then succeeds when unlockAudio() runs
    vi.resetModules();
    const deferredCtx = createMockAudioContext();
    let allowAudioCtor = false;
    vi.stubGlobal('window', {
      AudioContext: createConstructible(() => {
        if (!allowAudioCtor) throw new Error('BlockedBeforeGesture');
        return deferredCtx;
      }),
    });
    audio = await import('@/engine/audio.js');
    const pendingState = audio.updateMusicContext({ locationId: 'act6' });
    expect(pendingState.trackId).toBe('act6');
    expect(pendingState.isPlaying).toBe(false);
    allowAudioCtor = true;
    expect(audio.unlockAudio()).toBe(true);
    expect(audio.getMusicState().isPlaying).toBe(true);
    audio.stopMusic();

    // 5. Nodes throwing on createOscillator, createBuffer, createBufferSource, createDelay, disconnect, and AudioParam updates
    vi.resetModules();
    const brokenCtx = createMockAudioContext();
    brokenCtx.createOscillator.mockImplementation(() => {
      throw new Error('OscillatorError');
    });
    brokenCtx.createBuffer.mockImplementation(() => {
      throw new Error('BufferError');
    });
    brokenCtx.createDelay.mockImplementation(() => {
      throw new Error('DelayError');
    });
    vi.stubGlobal('window', { AudioContext: createConstructible(() => brokenCtx) });
    audio = await import('@/engine/audio.js');
    expect(() => {
      audio.updateMusicContext({ locationId: 'act5' });
      audio.playHitFeedback('perfect', true);
      audio.playParryWhiffFeedback();
      audio.stopMusic();
    }).not.toThrow();

    vi.resetModules();
    const brokenNoiseSrcCtx = createMockAudioContext({ withFilter: false });
    brokenNoiseSrcCtx.createBufferSource.mockImplementation(() => {
      throw new Error('BufferSourceError');
    });
    vi.stubGlobal('window', { AudioContext: createConstructible(() => brokenNoiseSrcCtx) });
    audio = await import('@/engine/audio.js');
    expect(() => {
      audio.playChargeStartFeedback();
    }).not.toThrow();

    // AudioParam throwing inside applyBusGainsAndFilter
    brokenNoiseSrcCtx._gains[1].gain.setValueAtTime.mockImplementation(() => {
      throw new Error('ParamError');
    });
    expect(() => audio.setSfxMuted(true)).not.toThrow();
  });

  it('synthesizes escalating chest tap SFX and boss/miniboss entry SFX while respecting sfxMuted', async () => {
    const ctx = createMockAudioContext();
    const vibrate = vi.fn();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });
    vi.stubGlobal('navigator', { vibrate });

    const audio = await import('@/engine/audio.js');
    const oscStart = ctx._oscillators.length;

    audio.playChestTapFeedback('rare', 1, 2);
    const firstTapOscs = ctx._oscillators.slice(oscStart);
    expect(firstTapOscs.length).toBeGreaterThanOrEqual(2);

    const oscMid = ctx._oscillators.length;
    audio.playChestTapFeedback('perfectLegendary', 3, 4);
    const higherTapOscs = ctx._oscillators.slice(oscMid);
    expect(higherTapOscs[1].frequency.value).toBeGreaterThan(firstTapOscs[1].frequency.value);

    const oscBeforeBoss = ctx._oscillators.length;
    audio.playBossEntryFeedback(true);
    audio.playBossEntryFeedback(false);
    expect(ctx._oscillators.length).toBeGreaterThan(oscBeforeBoss + 2);

    audio.setSfxMuted(true);
    const mutedCount = ctx._oscillators.length;
    audio.playChestTapFeedback('epic', 2, 3);
    audio.playBossEntryFeedback(true);
    expect(ctx._oscillators.length).toBe(mutedCount);
  });

  it('fires 4 confetti bursts when window.confetti is available, enforces cooldown, and respects prefers-reduced-motion', async () => {
    const confetti = vi.fn();
    vi.stubGlobal('window', { confetti });

    const audio = await import('@/engine/audio.js');
    expect(audio.prefersReducedMotion()).toBe(false);
    expect(audio.playConfettiFirework(1000)).toBe(true);

    expect(confetti).toHaveBeenCalledTimes(4);
    expect(confetti).toHaveBeenNthCalledWith(1, {
      origin: { y: 0.72 },
      spread: 36,
      startVelocity: 50,
      particleCount: 72,
    });
    expect(confetti).toHaveBeenNthCalledWith(2, {
      origin: { y: 0.72 },
      spread: 70,
      particleCount: 60,
    });
    expect(confetti).toHaveBeenNthCalledWith(3, {
      origin: { y: 0.72 },
      spread: 110,
      decay: 0.92,
      scalar: 0.85,
      particleCount: 72,
    });
    expect(confetti).toHaveBeenNthCalledWith(4, {
      origin: { y: 0.72 },
      spread: 120,
      startVelocity: 40,
      particleCount: 36,
    });

    // Cooldown prevents double-stacking immediate back-to-back calls
    expect(audio.playConfettiFirework(1100)).toBe(false);
    expect(confetti).toHaveBeenCalledTimes(4);

    // Reduced-motion preference suppresses confetti cleanly
    vi.resetModules();
    const reducedConfetti = vi.fn();
    vi.stubGlobal('window', {
      confetti: reducedConfetti,
      matchMedia: vi.fn(() => ({ matches: true })),
    });
    const reducedAudio = await import('@/engine/audio.js');
    expect(reducedAudio.prefersReducedMotion()).toBe(true);
    expect(reducedAudio.playConfettiFirework(5000)).toBe(false);
    expect(reducedAudio.playRarityConfetti('legendary', 6000)).toBe(false);
    expect(reducedConfetti).not.toHaveBeenCalled();

    // Throwing matchMedia falls back safely to false
    vi.resetModules();
    vi.stubGlobal('window', {
      matchMedia: vi.fn(() => {
        throw new Error('matchMedia unavailable');
      }),
    });
    const safeAudio = await import('@/engine/audio.js');
    expect(safeAudio.prefersReducedMotion()).toBe(false);
  });

  it('scales playRarityConfetti bursts cleanly by rarity and skips common/uncommon', async () => {
    const confetti = vi.fn();
    vi.stubGlobal('window', { confetti });

    const audio = await import('@/engine/audio.js');
    expect(audio.playRarityConfetti('common', 1000)).toBe(false);
    expect(audio.playRarityConfetti('uncommon', 2000)).toBe(false);
    expect(confetti).not.toHaveBeenCalled();

    expect(audio.playRarityConfetti('rare', 3000)).toBe(true);
    expect(confetti).toHaveBeenCalledTimes(1);

    // Cooldown blocks immediate re-fire
    expect(audio.playRarityConfetti('epic', 3100)).toBe(false);
    expect(confetti).toHaveBeenCalledTimes(1);

    audio.resetConfettiCooldown();
    expect(audio.playRarityConfetti('epic', 3100)).toBe(true);
    expect(confetti).toHaveBeenCalledTimes(3); // +2 bursts

    expect(audio.playRarityConfetti('legendary', 4000)).toBe(true);
    expect(confetti).toHaveBeenCalledTimes(6); // +3 bursts

    expect(audio.playRarityConfetti('perfectLegendary', 5000)).toBe(true);
    expect(confetti).toHaveBeenCalledTimes(10); // +4 bursts
  });

  it('synthesizes anvil/forge SFX for playReforgeFeedback (standard vs rarity promotion vs Perfect upgrade) and crystalline chimes for playSalvageEssenceFeedback', async () => {
    const ctx = createMockAudioContext();
    const vibrate = vi.fn();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });
    vi.stubGlobal('navigator', { vibrate });

    const audio = await import('@/engine/audio.js');

    const oscBefore = ctx._oscillators.length;
    audio.playReforgeFeedback({ upgradedToPerfect: false });
    const standardOscDelta = ctx._oscillators.length - oscBefore;
    expect(standardOscDelta).toBeGreaterThanOrEqual(5);
    expect(vibrate).toHaveBeenLastCalledWith([16, 14, 18]);

    const oscBeforePromotion = ctx._oscillators.length;
    audio.playReforgeFeedback({ upgradedToPerfect: false, upgradedRarity: true });
    const promotionOscDelta = ctx._oscillators.length - oscBeforePromotion;
    expect(promotionOscDelta).toBeGreaterThan(standardOscDelta);
    expect(vibrate).toHaveBeenLastCalledWith([18, 14, 22, 14]);

    const oscBeforePerfect = ctx._oscillators.length;
    audio.playReforgeFeedback({ upgradedToPerfect: true, upgradedRarity: true });
    const perfectOscDelta = ctx._oscillators.length - oscBeforePerfect;
    expect(perfectOscDelta).toBeGreaterThan(promotionOscDelta);
    expect(vibrate).toHaveBeenLastCalledWith([20, 14, 20, 14, 34]);

    // Salvage Essence cues (+1, +3, Normal +2 / +4, and 0 no-op)
    const oscBeforeZero = ctx._oscillators.length;
    audio.playSalvageEssenceFeedback(0);
    expect(ctx._oscillators.length).toBe(oscBeforeZero);

    audio.playSalvageEssenceFeedback(1);
    expect(ctx._oscillators.length - oscBeforeZero).toBe(2);
    expect(vibrate).toHaveBeenLastCalledWith(10);

    const oscBeforeThree = ctx._oscillators.length;
    audio.playSalvageEssenceFeedback(3);
    expect(ctx._oscillators.length - oscBeforeThree).toBe(3);
    expect(vibrate).toHaveBeenLastCalledWith([12, 16, 18]);

    const oscBeforeNormalLow = ctx._oscillators.length;
    audio.playSalvageEssenceFeedback(2, 'normal');
    expect(ctx._oscillators.length - oscBeforeNormalLow).toBe(2);
    expect(vibrate).toHaveBeenLastCalledWith(10);

    const oscBeforeNormalHigh = ctx._oscillators.length;
    audio.playSalvageEssenceFeedback(4, 'normal');
    expect(ctx._oscillators.length - oscBeforeNormalHigh).toBe(3);
    expect(vibrate).toHaveBeenLastCalledWith([12, 16, 18]);

    audio.setSfxMuted(true);
    const mutedCount = ctx._oscillators.length;
    audio.playReforgeFeedback({ upgradedToPerfect: true });
    audio.playReforgeFeedback({ upgradedRarity: true });
    audio.playSalvageEssenceFeedback(3, 'legendary');
    audio.playSalvageEssenceFeedback(4, 'normal');
    expect(ctx._oscillators.length).toBe(mutedCount);
  });
});
