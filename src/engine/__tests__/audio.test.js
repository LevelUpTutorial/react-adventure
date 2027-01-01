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
  withMediaElementSource = false,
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
  const mediaSources = [];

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
    _mediaSources: mediaSources,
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
        playbackRate: createAudioParam(1, { omitRamps }),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      bufferSources.push(src);
      return src;
    });
    ctx.decodeAudioData = vi.fn((arrayBuffer) => Promise.resolve({
      decodedFrom: arrayBuffer,
      duration: 0.25,
      numberOfChannels: 1,
      sampleRate: 44100,
    }));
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

  if (withMediaElementSource) {
    ctx.createMediaElementSource = vi.fn((element) => {
      const node = {
        mediaElement: element,
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      mediaSources.push(node);
      return node;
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

function createMockAudioElementFactory({
  defaultDuration = 60,
  onPlay = null,
} = {}) {
  const instances = [];

  const AudioCtor = createConstructible(() => {
    const listeners = new Map();
    const el = {
      src: '',
      loop: false,
      preload: '',
      crossOrigin: '',
      playsInline: false,
      muted: false,
      volume: 1,
      duration: defaultDuration,
      currentTime: 0,
      paused: true,
      addEventListener: vi.fn((event, handler) => {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event).add(handler);
      }),
      removeEventListener: vi.fn((event, handler) => {
        listeners.get(event)?.delete(handler);
      }),
      dispatch(event, payload = {}) {
        const set = listeners.get(event);
        if (set) {
          for (const handler of [...set]) {
            handler(payload);
          }
        }
        const prop = el[`on${event}`];
        if (typeof prop === 'function') {
          prop(payload);
        }
      },
      play: vi.fn(() => {
        el.paused = false;
        if (typeof onPlay === 'function') {
          return onPlay(el);
        }
        return Promise.resolve();
      }),
      pause: vi.fn(() => {
        el.paused = true;
      }),
    };
    instances.push(el);
    return el;
  });

  return { AudioCtor, instances };
}

function createMockDocument() {
  const listeners = new Map();
  return {
    hidden: false,
    addEventListener: vi.fn((event, handler) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
    }),
    removeEventListener: vi.fn((event, handler) => {
      listeners.get(event)?.delete(handler);
    }),
    dispatch(event) {
      const set = listeners.get(event);
      if (!set) return;
      for (const handler of [...set]) {
        handler();
      }
    },
    _listeners: listeners,
  };
}

describe('drop-in dual-deck background music player & procedural fallback (src/engine/audio.js)', () => {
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

  it('computes safe crossfade durations, equal-power gain curves, and non-repeating track rotation for 0 / 1 / 2+ tracks', async () => {
    const audio = await import('@/engine/audio.js');

    // Safe crossfade clamping for normal, short, ultra-short, and non-finite durations
    expect(audio.computeSafeCrossfadeMs(150)).toBe(audio.FILE_LOOP_CROSSFADE_MS);
    expect(audio.computeSafeCrossfadeMs(4)).toBe(1400);
    expect(audio.computeSafeCrossfadeMs(1)).toBe(350);
    expect(audio.computeSafeCrossfadeMs(0.1)).toBe(0);
    expect(audio.computeSafeCrossfadeMs(0)).toBe(0);
    expect(audio.computeSafeCrossfadeMs(Number.NaN)).toBe(0);
    expect(audio.computeSafeCrossfadeMs(Number.POSITIVE_INFINITY)).toBe(0);

    // Equal-power curve preserves constant energy: sin^2 + cos^2 === 1
    expect(audio.computeEqualPowerGains(0)).toEqual({ fadeIn: 0, fadeOut: 1 });
    const mid = audio.computeEqualPowerGains(0.5);
    expect(mid.fadeIn).toBeCloseTo(Math.SQRT1_2, 5);
    expect(mid.fadeOut).toBeCloseTo(Math.SQRT1_2, 5);
    expect(mid.fadeIn ** 2 + mid.fadeOut ** 2).toBeCloseTo(1, 5);
    const end = audio.computeEqualPowerGains(1);
    expect(end.fadeIn).toBeCloseTo(1, 5);
    expect(end.fadeOut).toBeCloseTo(0, 5);

    // 0 tracks -> null
    expect(audio.selectNextTrackFromRotation([]).track).toBeNull();

    // 1 track -> always returns that track
    const single = audio.selectNextTrackFromRotation(['/music/city.mp3']);
    expect(single.track.url).toBe('/music/city.mp3');

    // 2 tracks -> strict alternation with ZERO consecutive repeats across bag refills, even under extreme RNG
    const twoTracks = [
      { url: '/music/act1_a.mp3', filename: 'act1_a.mp3' },
      { url: '/music/act1_b.mp3', filename: 'act1_b.mp3' },
    ];
    for (const fixedRng of [() => 0, () => 0.5, () => 0.9999]) {
      let rotState = null;
      let prevUrl = null;
      for (let i = 0; i < 12; i += 1) {
        const res = audio.selectNextTrackFromRotation(twoTracks, rotState, fixedRng);
        expect(res.track.url).not.toBe(prevUrl);
        prevUrl = res.track.url;
        rotState = res.nextState;
      }
    }

    // 4 tracks -> visits all 4 unique tracks per shuffle bag and never repeats across bag boundaries
    const fourTracks = [
      '/music/act2_1.mp3',
      '/music/act2_2.mp3',
      '/music/act2_3.mp3',
      '/music/act2_4.mp3',
    ];
    let bagState = null;
    let lastUrl = null;
    for (let cycle = 0; cycle < 4; cycle += 1) {
      const seenInBag = new Set();
      for (let i = 0; i < 4; i += 1) {
        const res = audio.selectNextTrackFromRotation(fourTracks, bagState, () => 0.37);
        expect(res.track.url).not.toBe(lastUrl);
        expect(seenInBag.has(res.track.url)).toBe(false);
        seenInBag.add(res.track.url);
        lastUrl = res.track.url;
        bagState = res.nextState;
      }
      expect(seenInBag.size).toBe(4);
    }
  });

  it('loops a single track seamlessly with dual-deck equal-power crossfade overlap and short-clip clamping', async () => {
    const ctx = createMockAudioContext({ withMediaElementSource: true });
    const { AudioCtor, instances } = createMockAudioElementFactory({ defaultDuration: 30 });
    const doc = createMockDocument();
    vi.stubGlobal('window', {
      AudioContext: createConstructible(() => ctx),
      Audio: AudioCtor,
    });
    vi.stubGlobal('document', doc);

    const audio = await import('@/engine/audio.js');
    audio.setMusicTrackCatalog({
      city: [{ locationId: 'city', filename: 'city.mp3', url: '/assets/city.mp3' }],
    });

    const started = audio.updateMusicContext({ locationId: CITY_ID });
    expect(started.isPlaying).toBe(true);
    expect(started.playbackMode).toBe('file');
    expect(started.activeFileUrl).toBe('/assets/city.mp3');
    expect(started.routedToWebAudio).toBe(true);
    expect(instances).toHaveLength(1);
    expect(instances[0].loop).toBe(false);
    expect(instances[0].paused).toBe(false);

    // Connected to musicGain via fileMusicFilter (not bypassing soft limiter!)
    expect(ctx.createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(ctx._filters).toHaveLength(2); // [0] procedural musicFilter, [1] fileMusicFilter
    expect(ctx._filters[1].connect).toHaveBeenCalledWith(ctx._gains[2]); // musicGain

    // Advance near end of track (1.8s left <= 2.2s crossfade overlap) -> Deck 1 kicks in and crossfades!
    instances[0].currentTime = 28.2;
    advanceAudioClockAndTimers(ctx, audio.FILE_MONITOR_TICK_MS);

    expect(instances).toHaveLength(2);
    expect(instances[1].src).toBe('/assets/city.mp3');
    expect(instances[1].paused).toBe(false);
    expect(audio.getMusicState().isCrossfading).toBe(true);

    // Mid-crossfade (~50%): both decks hold equal-power gains (~0.707)
    advanceAudioClockAndTimers(ctx, audio.FILE_LOOP_CROSSFADE_MS / 2);
    const deck0GainNode = ctx._gains[3];
    const deck1GainNode = ctx._gains[4];
    expect(deck0GainNode.gain.value).toBeGreaterThan(0.5);
    expect(deck0GainNode.gain.value).toBeLessThan(0.9);
    expect(deck1GainNode.gain.value).toBeGreaterThan(0.5);
    expect(deck1GainNode.gain.value).toBeLessThan(0.9);

    // Complete crossfade: outgoing Deck 0 is paused and reset cleanly; Deck 1 holds full gain
    advanceAudioClockAndTimers(ctx, audio.FILE_LOOP_CROSSFADE_MS / 2 + 120);
    expect(audio.getMusicState().isCrossfading).toBe(false);
    expect(instances[0].paused).toBe(true);
    expect(instances[0].currentTime).toBe(0);
    expect(instances[1].paused).toBe(false);
    expect(deck1GainNode.gain.value).toBeCloseTo(1, 3);

    // Very short clip (0.1s -> 0ms overlap) cleanly restarts via 'ended' event safety net
    instances[1].duration = 0.1;
    instances[1].currentTime = 0.1;
    instances[1].dispatch('ended');
    expect(instances[0].paused).toBe(false);
    expect(audio.getMusicState().playbackMode).toBe('file');

    audio.stopMusic();
    expect(instances[0].paused).toBe(true);
    expect(instances[1].paused).toBe(true);
    expect(doc.removeEventListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });

  it('plays 2+ tracks in non-repeating shuffled rotation, crossfades at track end, and picks a fresh track when re-entering an Act', async () => {
    const ctx = createMockAudioContext({ withMediaElementSource: true });
    const { AudioCtor, instances } = createMockAudioElementFactory({ defaultDuration: 40 });
    vi.stubGlobal('window', {
      AudioContext: createConstructible(() => ctx),
      Audio: AudioCtor,
    });

    const audio = await import('@/engine/audio.js');
    audio.setMusicTrackCatalog({
      city: [{ locationId: 'city', filename: 'city.mp3', url: '/assets/city.mp3' }],
      act1: [
        { locationId: 'act1', filename: 'act1_01.mp3', url: '/assets/act1_01.mp3' },
        { locationId: 'act1', filename: 'act1_02.mp3', url: '/assets/act1_02.mp3' },
      ],
    });

    // Enter Act 1 -> picks Track A
    const firstEntry = audio.updateMusicContext({ locationId: 'act1' });
    expect(firstEntry.playbackMode).toBe('file');
    const trackA = firstEntry.activeFileUrl;
    expect(['/assets/act1_01.mp3', '/assets/act1_02.mp3']).toContain(trackA);

    // Near end of Track A -> crossfades into Track B (guaranteed !== Track A)
    instances[0].currentTime = 38.2;
    advanceAudioClockAndTimers(ctx, audio.FILE_MONITOR_TICK_MS);
    const secondTrack = audio.getMusicState().activeFileUrl;
    expect(secondTrack).not.toBe(trackA);
    expect(audio.getMusicState().isCrossfading).toBe(true);

    // Finish track-to-track crossfade
    advanceAudioClockAndTimers(ctx, audio.FILE_LOOP_CROSSFADE_MS + 100);
    expect(audio.getMusicState().isCrossfading).toBe(false);
    expect(instances[0].paused).toBe(true);

    // Return to City -> crossfades cleanly over ~750ms to City track
    audio.updateMusicContext({ locationId: CITY_ID });
    expect(audio.getMusicState().activeFileUrl).toBe('/assets/city.mp3');
    expect(audio.getMusicState().isCrossfading).toBe(true);
    advanceAudioClockAndTimers(ctx, audio.FILE_LOCATION_CROSSFADE_MS + 80);
    expect(audio.getMusicState().isCrossfading).toBe(false);
    expect(instances[1].paused).toBe(true);

    // Re-enter Act 1 -> picks a fresh track (guaranteed !== secondTrack)
    audio.updateMusicContext({ locationId: 'act1' });
    const reentryTrack = audio.getMusicState().activeFileUrl;
    expect(reentryTrack).not.toBe(secondTrack);
    expect(reentryTrack).toBe(trackA);

    audio.stopMusic();
  });

  it('falls back seamlessly to procedural sequencer when a location has 0 tracks and crossfades between file and procedural locations', async () => {
    const ctx = createMockAudioContext({ withMediaElementSource: true });
    const { AudioCtor, instances } = createMockAudioElementFactory({ defaultDuration: 60 });
    vi.stubGlobal('window', {
      AudioContext: createConstructible(() => ctx),
      Audio: AudioCtor,
    });

    const audio = await import('@/engine/audio.js');
    audio.setMusicTrackCatalog({
      city: [{ locationId: 'city', filename: 'city.mp3', url: '/assets/city.mp3' }],
      act1: [], // 0 tracks -> procedural fallback
    });

    // City plays file track (zero procedural oscillators spawned)
    audio.updateMusicContext({ locationId: CITY_ID });
    expect(audio.getMusicState().playbackMode).toBe('file');
    expect(ctx._oscillators).toHaveLength(0);

    // Travel to Act 1 (0 tracks) -> fades out City file deck and starts procedural sequencer
    audio.updateMusicContext({ locationId: 'act1' });
    expect(audio.getMusicState().playbackMode).toBe('procedural');
    expect(audio.getMusicState().isPlaying).toBe(true);
    expect(ctx._oscillators.length).toBeGreaterThan(1);

    // After location crossfade finishes, outgoing City deck is cleanly paused and reset
    advanceAudioClockAndTimers(ctx, audio.FILE_LOCATION_CROSSFADE_MS + 100);
    expect(instances[0].paused).toBe(true);
    expect(instances[0].currentTime).toBe(0);

    // Return to City (file) -> stops procedural scheduler and crossfades City file back in
    const oscBeforeReturn = ctx._oscillators.length;
    audio.updateMusicContext({ locationId: CITY_ID });
    expect(audio.getMusicState().playbackMode).toBe('file');
    expect(audio.getMusicState().isCrossfading).toBe(true);
    advanceAudioClockAndTimers(ctx, audio.FILE_LOCATION_CROSSFADE_MS + 100);
    expect(ctx._oscillators.length).toBe(oscBeforeReturn); // procedural stayed stopped
    expect(instances[0].paused).toBe(false);

    audio.stopMusic();
  });

  it('falls back cleanly to procedural sequencer on 404/decode errors and autoplay blocks without throwing, and recovers after unlockAudio()', async () => {
    const ctx = createMockAudioContext({ withMediaElementSource: true });
    let blockAutoplay = true;
    const { AudioCtor, instances } = createMockAudioElementFactory({
      onPlay: () => {
        if (blockAutoplay) {
          const err = new Error('Autoplay blocked');
          err.name = 'NotAllowedError';
          return Promise.reject(err);
        }
        return Promise.resolve();
      },
    });
    vi.stubGlobal('window', {
      AudioContext: createConstructible(() => ctx),
      Audio: AudioCtor,
    });

    const audio = await import('@/engine/audio.js');
    audio.setMusicTrackCatalog({
      act1: [{ locationId: 'act1', filename: 'act1.mp3', url: '/assets/act1.mp3' }],
      act2: [
        { locationId: 'act2', filename: 'act2_bad.mp3', url: '/assets/act2_bad.mp3' },
        { locationId: 'act2', filename: 'act2_good.mp3', url: '/assets/act2_good.mp3' },
      ],
    });

    // 1. Autoplay rejection falls back to procedural without throwing or blacklisting the track
    audio.updateMusicContext({ locationId: 'act1' });
    await Promise.resolve();
    await Promise.resolve();
    expect(audio.getMusicState().playbackMode).toBe('procedural');
    expect(audio.getMusicState().isPlaying).toBe(true);

    // 2. First user gesture unlocks autoplay -> recovers file playback cleanly!
    blockAutoplay = false;
    expect(audio.unlockAudio()).toBe(true);
    expect(audio.getMusicState().playbackMode).toBe('file');
    expect(audio.getMusicState().activeFileUrl).toBe('/assets/act1.mp3');

    // 3. Single-track media load/decode error blacklists dead URL and falls back to procedural
    instances[0].dispatch('error');
    expect(audio.getMusicState().playbackMode).toBe('procedural');
    expect(audio.getMusicState().isPlaying).toBe(true);

    // 4. Multi-track location: if first track errors, switches cleanly to sibling track; if all error, falls back to procedural
    audio.updateMusicContext({ locationId: 'act2' });
    expect(audio.getMusicState().playbackMode).toBe('file');
    const firstAct2Url = audio.getMusicState().activeFileUrl;
    const activeEl = instances.find((el) => el.src === firstAct2Url && !el.paused);
    activeEl.dispatch('error');

    expect(audio.getMusicState().playbackMode).toBe('file');
    const secondAct2Url = audio.getMusicState().activeFileUrl;
    expect(secondAct2Url).not.toBe(firstAct2Url);

    const secondEl = instances.find((el) => el.src === secondAct2Url && !el.paused);
    secondEl.dispatch('error');
    expect(audio.getMusicState().playbackMode).toBe('procedural');
    expect(audio.getMusicState().isPlaying).toBe(true);

    audio.stopMusic();
  });

  it('randomizes first-entry picks, cycles all 3+ tracks before repeating across crossfades and repeated Act re-entries, and never persists queues to localStorage', async () => {
    const createSeededRng = (seed) => {
      let state = seed >>> 0;
      return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
      };
    };

    const act1ThreeTracks = [
      { locationId: 'act1', filename: 'act1_ambient_01.m4a', url: '/assets/act1_ambient_01.m4a' },
      { locationId: 'act1', filename: 'act1_ambient_02.m4a', url: '/assets/act1_ambient_02.m4a' },
      { locationId: 'act1', filename: 'act1_ambient_03.m4a', url: '/assets/act1_ambient_03.m4a' },
    ];

    const audio = await import('@/engine/audio.js');

    // 1. Pure helper: first-entry randomization across seeds does NOT always pick index 0
    const firstPicks = new Set();
    for (let seed = 1; seed <= 24; seed += 1) {
      const pick = audio.selectNextTrackFromRotation(act1ThreeTracks, null, createSeededRng(seed));
      firstPicks.add(pick.track.url);
    }
    expect(firstPicks.size).toBe(3);

    // Pure helper edge cases: deduplicates duplicate URLs, handles stale 1-item queue matching lastTrackUrl, and clamps bad RNG values
    const dupes = [act1ThreeTracks[0], act1ThreeTracks[0], act1ThreeTracks[1]];
    const afterStale = audio.selectNextTrackFromRotation(
      dupes,
      { queue: [act1ThreeTracks[0].url], lastTrackUrl: act1ThreeTracks[0].url },
      () => Number.NaN,
    );
    expect(afterStale.track.url).toBe(act1ThreeTracks[1].url);

    // 2. End-to-end dual-deck playback with deterministic seeded RNG:
    // First-entry pick is randomized (seed chosen to start away from index 0)
    const ctx = createMockAudioContext({ withMediaElementSource: true });
    const { AudioCtor, instances } = createMockAudioElementFactory({ defaultDuration: 36 });
    vi.stubGlobal('window', {
      AudioContext: createConstructible(() => ctx),
      Audio: AudioCtor,
    });

    // Find a deterministic seed whose first pick for 3 tracks is not index 0
    let nonZeroSeed = 1;
    while (
      audio.selectNextTrackFromRotation(act1ThreeTracks, null, createSeededRng(nonZeroSeed)).track.url
      === act1ThreeTracks[0].url
    ) {
      nonZeroSeed += 1;
    }
    audio.setMusicTrackRng(createSeededRng(nonZeroSeed));
    audio.setMusicTrackCatalog({
      city: [{ locationId: 'city', filename: 'city_ambient_02.m4a', url: '/assets/city_ambient_02.m4a' }],
      act1: act1ThreeTracks,
    });

    const initial = audio.updateMusicContext({ locationId: 'act1' });
    expect(initial.playbackMode).toBe('file');
    expect(initial.activeFileUrl).not.toBe(act1ThreeTracks[0].url);

    // Advance across 3 full bags (9 tracks total) via track-end crossfades:
    // each bag visits all 3 unique tracks, with zero back-to-back repeats across reshuffles
    const playedSequence = [initial.activeFileUrl];
    for (let step = 0; step < 8; step += 1) {
      const playingDeck = instances.find((el) => !el.paused);
      expect(playingDeck).toBeTruthy();
      playingDeck.currentTime = 34.4;
      advanceAudioClockAndTimers(ctx, audio.FILE_MONITOR_TICK_MS);
      expect(audio.getMusicState().isCrossfading).toBe(true);
      const nextUrl = audio.getMusicState().activeFileUrl;
      expect(nextUrl).not.toBe(playedSequence[playedSequence.length - 1]);
      playedSequence.push(nextUrl);

      advanceAudioClockAndTimers(ctx, audio.FILE_LOOP_CROSSFADE_MS + 120);
      expect(audio.getMusicState().isCrossfading).toBe(false);
      expect(instances.filter((el) => !el.paused)).toHaveLength(1);
    }

    expect(playedSequence).toHaveLength(9);
    for (let bag = 0; bag < 3; bag += 1) {
      const slice = playedSequence.slice(bag * 3, bag * 3 + 3);
      expect(new Set(slice).size).toBe(3);
    }

    // 3. Repeated Act re-entry (act1 -> city -> act1 across 4 re-entries):
    // persists per-location shuffle queue in memory and never repeats the last-heard track
    let lastAct1Url = playedSequence[playedSequence.length - 1];
    const reentryBag = [];
    for (let run = 0; run < 4; run += 1) {
      audio.updateMusicContext({ locationId: CITY_ID });
      expect(audio.getMusicState().activeFileUrl).toBe('/assets/city_ambient_02.m4a');
      advanceAudioClockAndTimers(ctx, audio.FILE_LOCATION_CROSSFADE_MS + 100);

      audio.updateMusicContext({ locationId: 'act1' });
      const currentUrl = audio.getMusicState().activeFileUrl;
      expect(currentUrl).not.toBe(lastAct1Url);
      reentryBag.push(currentUrl);
      lastAct1Url = currentUrl;
      advanceAudioClockAndTimers(ctx, audio.FILE_LOCATION_CROSSFADE_MS + 100);
    }
    // First 3 re-entries exhaust a full 3-track bag without repeating
    expect(new Set(reentryBag.slice(0, 3)).size).toBe(3);
    // 4th re-entry reshuffles cleanly without repeating the 3rd re-entry's track
    expect(reentryBag[3]).not.toBe(reentryBag[2]);

    // Queue state stays strictly in memory (never written to localStorage)
    expect(mockStorage.setItem).not.toHaveBeenCalled();
    expect(SAVE_COMPATIBILITY).toBe(3);

    audio.setMusicTrackRng(null);
    audio.stopMusic();
  });

  it('skips synchronously failing tracks without infinite loops or killing recovered siblings, handles outgoing-deck errors, and falls back to procedural when all fail', async () => {
    const ctx = createMockAudioContext({ withMediaElementSource: true });
    const brokenUrls = new Set(['/assets/act1_bad_1.m4a', '/assets/act1_bad_2.m4a']);
    const { AudioCtor, instances } = createMockAudioElementFactory({
      defaultDuration: 30,
      onPlay: (el) => {
        if (brokenUrls.has(el.src)) {
          throw new Error(`Sync decode failure for ${el.src}`);
        }
        return Promise.resolve();
      },
    });
    vi.stubGlobal('window', {
      AudioContext: createConstructible(() => ctx),
      Audio: AudioCtor,
    });

    const audio = await import('@/engine/audio.js');
    // Force deterministic order where the two broken tracks are attempted before the good track
    audio.setMusicTrackRng(() => 0.99);
    audio.setMusicTrackCatalog({
      city: [{ locationId: 'city', filename: 'city.m4a', url: '/assets/city.m4a' }],
      act1: [
        { locationId: 'act1', filename: 'act1_bad_1.m4a', url: '/assets/act1_bad_1.m4a' },
        { locationId: 'act1', filename: 'act1_bad_2.m4a', url: '/assets/act1_bad_2.m4a' },
        { locationId: 'act1', filename: 'act1_good_3.m4a', url: '/assets/act1_good_3.m4a' },
      ],
      act2: [
        { locationId: 'act2', filename: 'act2_bad_1.m4a', url: '/assets/act2_bad_1.m4a' },
        { locationId: 'act2', filename: 'act2_bad_2.m4a', url: '/assets/act2_bad_2.m4a' },
      ],
    });
    brokenUrls.add('/assets/act2_bad_1.m4a');
    brokenUrls.add('/assets/act2_bad_2.m4a');

    // Start in City, then enter Act 1: both broken Act 1 tracks fail synchronously and are skipped cleanly to act1_good_3
    audio.updateMusicContext({ locationId: CITY_ID });
    expect(audio.getMusicState().activeFileUrl).toBe('/assets/city.m4a');

    const act1State = audio.updateMusicContext({ locationId: 'act1' });
    expect(act1State.playbackMode).toBe('file');
    expect(act1State.isPlaying).toBe(true);
    expect(act1State.activeFileUrl).toBe('/assets/act1_good_3.m4a');

    // If outgoing City deck errors mid-crossfade, healthy incoming Act 1 deck keeps playing uninterrupted
    const outgoingCityEl = instances.find((el) => el.src === '/assets/city.m4a');
    outgoingCityEl.dispatch('error');
    expect(audio.getMusicState().playbackMode).toBe('file');
    expect(audio.getMusicState().activeFileUrl).toBe('/assets/act1_good_3.m4a');
    advanceAudioClockAndTimers(ctx, audio.FILE_LOCATION_CROSSFADE_MS + 120);
    expect(audio.getMusicState().isCrossfading).toBe(false);
    expect(audio.getMusicState().activeFileUrl).toBe('/assets/act1_good_3.m4a');

    // Enter Act 2 where ALL tracks fail synchronously -> terminates cleanly and falls back to procedural sequencer
    const act2State = audio.updateMusicContext({ locationId: 'act2' });
    expect(act2State.playbackMode).toBe('procedural');
    expect(act2State.isPlaying).toBe(true);
    expect(act2State.trackId).toBe('act2');
    advanceAudioClockAndTimers(ctx, audio.FILE_LOCATION_CROSSFADE_MS + 120);
    expect(instances.every((el) => el.paused)).toBe(true);

    audio.setMusicTrackRng(null);
    audio.stopMusic();
  });

  it('modulates fileMusicFilter & musicGain for Boss lift, Low-HP tension, Pause, Victory, Defeat, Retreat, and falls back to HTMLAudioElement.volume when MediaElementSource is unavailable', async () => {
    // Part A: Web Audio routed file playback (with fileMusicFilter -> musicGain)
    const ctx = createMockAudioContext({ withMediaElementSource: true });
    const { AudioCtor } = createMockAudioElementFactory({ defaultDuration: 60 });
    vi.stubGlobal('window', {
      AudioContext: createConstructible(() => ctx),
      Audio: AudioCtor,
    });

    const audio = await import('@/engine/audio.js');
    audio.setMusicTrackCatalog({
      act3: [{ locationId: 'act3', filename: 'act3.mp3', url: '/assets/act3.mp3' }],
    });

    audio.updateMusicContext({ locationId: 'act3' });
    const [, , musicGain] = ctx._gains;
    const fileFilter = ctx._filters[1];
    const normalGain = musicGain.gain.value;
    const openCutoff = fileFilter.frequency.value;
    expect(openCutoff).toBeGreaterThanOrEqual(15000);

    // Mini-Boss & Act Boss lift gain without restarting file track
    audio.updateMusicContext({ locationId: 'act3', isMiniBoss: true });
    const miniBossGain = musicGain.gain.value;
    expect(miniBossGain).toBeGreaterThan(normalGain);

    audio.updateMusicContext({ locationId: 'act3', isActBoss: true });
    const actBossGain = musicGain.gain.value;
    expect(actBossGain).toBeGreaterThan(miniBossGain);

    // Low HP (< 35%) applies subtle tension filter cutoff + higher Q
    audio.updateMusicContext({ locationId: 'act3', isLowHp: true });
    expect(fileFilter.frequency.value).toBeLessThan(openCutoff);
    expect(fileFilter.Q.value).toBeGreaterThan(1.2);

    // Paused combat ducks gain and muffles filter
    audio.updateMusicContext({ locationId: 'act3', isPaused: true });
    expect(musicGain.gain.value).toBeLessThan(normalGain);
    expect(fileFilter.frequency.value).toBeLessThan(2000);

    // Victory gently ducks gain & warms filter without spawning clashing procedural victory chord
    const oscBeforeVictory = ctx._oscillators.length;
    audio.updateMusicContext({ locationId: 'act3', isPaused: true, runOutcome: RUN_OUTCOMES.VICTORY });
    expect(musicGain.gain.value).toBeLessThan(normalGain);
    expect(ctx._oscillators.length).toBe(oscBeforeVictory);

    // Defeat & Retreat calmly fade gain & filter down
    audio.updateMusicContext({ locationId: 'act3', isPaused: true, runOutcome: RUN_OUTCOMES.RETREAT });
    const retreatFilter = fileFilter.frequency.value;
    expect(retreatFilter).toBeLessThan(1200);
    expect(musicGain.gain.value).toBeLessThan(normalGain);

    audio.updateMusicContext({ locationId: 'act3', isPaused: true, runOutcome: RUN_OUTCOMES.DEFEAT });
    expect(fileFilter.frequency.value).toBeLessThan(retreatFilter);
    expect(musicGain.gain.value).toBeLessThan(normalGain);
    audio.stopMusic();

    // Part B: Fallback HTMLAudioElement.volume mode when MediaElementAudioSourceNode cannot attach
    vi.resetModules();
    const throwingSourceCtx = createMockAudioContext({ withMediaElementSource: true });
    throwingSourceCtx.createMediaElementSource.mockImplementation(() => {
      throw new Error('CORS MediaElementSource blocked');
    });
    const fallbackAudio = createMockAudioElementFactory({ defaultDuration: 60 });
    vi.stubGlobal('window', {
      AudioContext: createConstructible(() => throwingSourceCtx),
      Audio: fallbackAudio.AudioCtor,
    });

    const audioFallback = await import('@/engine/audio.js');
    audioFallback.setMusicTrackCatalog({
      act4: [{ locationId: 'act4', filename: 'act4.mp3', url: '/assets/act4.mp3' }],
    });

    const fallbackState = audioFallback.updateMusicContext({ locationId: 'act4' });
    expect(fallbackState.playbackMode).toBe('file');
    expect(fallbackState.routedToWebAudio).toBe(false);
    const el = fallbackAudio.instances[0];
    const normalFallbackVol = el.volume;
    expect(normalFallbackVol).toBeGreaterThan(0);

    audioFallback.updateMusicContext({ locationId: 'act4', isActBoss: true });
    expect(el.volume).toBeGreaterThan(normalFallbackVol);

    audioFallback.updateMusicContext({ locationId: 'act4', isPaused: true });
    expect(el.volume).toBeLessThan(normalFallbackVol);

    audioFallback.setMusicMuted(true);
    expect(el.muted).toBe(true);
    expect(el.volume).toBe(0);
    expect(el.paused).toBe(true);

    audioFallback.stopMusic();
  });

  it('persists musicMuted, pauses/resumes file decks on mute & tab visibility changes, and cleans up on rapid location switches', async () => {
    const ctx = createMockAudioContext({ withMediaElementSource: true });
    const { AudioCtor, instances } = createMockAudioElementFactory({ defaultDuration: 60 });
    const doc = createMockDocument();
    vi.stubGlobal('window', {
      AudioContext: createConstructible(() => ctx),
      Audio: AudioCtor,
    });
    vi.stubGlobal('document', doc);

    const audio = await import('@/engine/audio.js');
    expect(SAVE_COMPATIBILITY).toBe(3);

    audio.setMusicTrackCatalog({
      city: [{ locationId: 'city', filename: 'city.mp3', url: '/assets/city.mp3' }],
      act1: [{ locationId: 'act1', filename: 'act1.mp3', url: '/assets/act1.mp3' }],
      act2: [{ locationId: 'act2', filename: 'act2.mp3', url: '/assets/act2.mp3' }],
    });

    audio.updateMusicContext({ locationId: CITY_ID });
    instances[0].currentTime = 12.5;
    expect(instances[0].paused).toBe(false);

    // Tab hidden via visibilitychange pauses deck; returning visible resumes at same position
    doc.hidden = true;
    doc.dispatch('visibilitychange');
    expect(instances[0].paused).toBe(true);

    doc.hidden = false;
    doc.dispatch('visibilitychange');
    expect(instances[0].paused).toBe(false);
    expect(instances[0].currentTime).toBe(12.5);

    // Muting music immediately mutes/pauses deck and persists preference without muting SFX
    audio.setMusicMuted(true);
    expect(instances[0].muted).toBe(true);
    expect(instances[0].paused).toBe(true);
    expect(audio.getMusicState().isPlaying).toBe(false);
    expect(JSON.parse(mockStorage._store.get(AUDIO_PREFS_STORAGE_KEY))).toEqual({
      sfxMuted: false,
      musicMuted: true,
    });

    // Unmuting on same location resumes cleanly at preserved currentTime
    audio.setMusicMuted(false);
    expect(instances[0].muted).toBe(false);
    expect(instances[0].paused).toBe(false);
    expect(instances[0].currentTime).toBe(12.5);

    // Switching location while muted cleans up old deck and starts new location on unmute
    audio.setMusicMuted(true);
    audio.updateMusicContext({ locationId: 'act1' });
    expect(instances[0].paused).toBe(true);
    expect(audio.getMusicState().isPlaying).toBe(false);

    audio.setMusicMuted(false);
    expect(audio.getMusicState().isPlaying).toBe(true);
    expect(audio.getMusicState().activeFileUrl).toBe('/assets/act1.mp3');

    // Rapid location switch mid-crossfade (act1 -> act2 -> city) cleans up stale decks cleanly
    audio.updateMusicContext({ locationId: 'act2' });
    advanceAudioClockAndTimers(ctx, 160);
    audio.updateMusicContext({ locationId: CITY_ID });
    advanceAudioClockAndTimers(ctx, audio.FILE_LOCATION_CROSSFADE_MS + 120);

    expect(audio.getMusicState().trackId).toBe(CITY_ID);
    expect(audio.getMusicState().activeFileUrl).toBe('/assets/city.mp3');
    expect(audio.getMusicState().isCrossfading).toBe(false);
    const playingDecks = instances.filter((el) => !el.paused);
    expect(playingDecks).toHaveLength(1);
    expect(playingDecks[0].src).toBe('/assets/city.mp3');

    // Full cleanup on stopMusic()
    audio.stopMusic();
    expect(audio.getMusicState().isPlaying).toBe(false);
    expect(audio.getMusicState().playbackMode).toBe('none');
    expect(instances.every((el) => el.paused)).toBe(true);
  });
});

describe('Title Screen drop-in background music (src/engine/audio.js)', () => {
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

  it('stays completely silent when 0 title tracks exist (never forces procedural city/battle synth)', async () => {
    const ctx = createMockAudioContext({ withMediaElementSource: true });
    const { AudioCtor, instances } = createMockAudioElementFactory({ defaultDuration: 45 });
    const AudioCtxCtor = createConstructible(() => ctx);
    vi.stubGlobal('window', {
      AudioContext: AudioCtxCtor,
      Audio: AudioCtor,
    });

    const audio = await import('@/engine/audio.js');
    audio.setMusicTrackCatalog({
      title: [],
      city: [{ locationId: 'city', filename: 'city.mp3', url: '/assets/city.mp3' }],
    });

    const state = audio.updateMusicContext({ locationId: audio.TITLE_MUSIC_ID });
    expect(state.trackId).toBe('title');
    expect(state.isPlaying).toBe(false);
    expect(state.playbackMode).toBe('none');
    expect(state.bpm).toBe(0);
    expect(state.baseBpm).toBe(0);
    expect(state.activeFileUrl).toBeNull();
    expect(instances).toHaveLength(0);
    expect(ctx._oscillators).toHaveLength(0);
    expect(AudioCtxCtor).not.toHaveBeenCalled();

    // Even after unlockAudio() on first gesture, 0 title tracks stays silent
    expect(audio.unlockAudio()).toBe(true);
    expect(audio.getMusicState().isPlaying).toBe(false);
    expect(audio.getMusicState().playbackMode).toBe('none');
    expect(ctx._oscillators).toHaveLength(0);

    // Entering City from silent Title starts City cleanly
    const cityState = audio.updateMusicContext({ locationId: CITY_ID });
    expect(cityState.isPlaying).toBe(true);
    expect(cityState.playbackMode).toBe('file');
    expect(cityState.activeFileUrl).toBe('/assets/city.mp3');

    // Returning to a 0-track Title Screen fades out City and settles cleanly into silence
    const backToTitle = audio.updateMusicContext({ locationId: audio.TITLE_MUSIC_ID });
    expect(backToTitle.trackId).toBe('title');
    expect(backToTitle.isPlaying).toBe(false);
    expect(backToTitle.playbackMode).toBe('none');
    advanceAudioClockAndTimers(ctx, audio.FILE_LOCATION_CROSSFADE_MS + 120);
    expect(instances.every((el) => el.paused)).toBe(true);
    expect(ctx._oscillators).toHaveLength(0);

    audio.stopMusic();
  });

  it('plays 1 or 2+ title tracks with crossfade looping/shuffle, recovers cleanly from autoplay blocks without procedural fallback, and crossfades into City/Act', async () => {
    const ctx = createMockAudioContext({ withMediaElementSource: true });
    const doc = createMockDocument();
    let blockAutoplay = true;
    const { AudioCtor, instances } = createMockAudioElementFactory({
      defaultDuration: 30,
      onPlay: () => {
        if (blockAutoplay) {
          const err = new Error('Autoplay blocked');
          err.name = 'NotAllowedError';
          return Promise.reject(err);
        }
        return Promise.resolve();
      },
    });
    vi.stubGlobal('window', {
      AudioContext: createConstructible(() => ctx),
      Audio: AudioCtor,
    });
    vi.stubGlobal('document', doc);

    const audio = await import('@/engine/audio.js');
    audio.setMusicTrackCatalog({
      title: [
        { locationId: 'title', filename: 'title_01.m4a', url: '/assets/title_01.m4a' },
        { locationId: 'title', filename: 'title_02.m4a', url: '/assets/title_02.m4a' },
      ],
      city: [{ locationId: 'city', filename: 'city.m4a', url: '/assets/city.m4a' }],
      act1: [], // procedural Act to verify Title -> procedural Act crossfade too
    });

    // 1. Mobile autoplay blocked on mount -> stays silent (NEVER starts procedural synth!)
    audio.updateMusicContext({ locationId: audio.TITLE_MUSIC_ID });
    await Promise.resolve();
    await Promise.resolve();
    expect(audio.getMusicState().isPlaying).toBe(false);
    expect(audio.getMusicState().playbackMode).toBe('none');
    expect(ctx._oscillators).toHaveLength(0);

    // 2. First user gesture unlocks audio -> title track starts smoothly
    blockAutoplay = false;
    expect(audio.unlockAudio()).toBe(true);
    const unlockedState = audio.getMusicState();
    expect(unlockedState.trackId).toBe('title');
    expect(unlockedState.isPlaying).toBe(true);
    expect(unlockedState.playbackMode).toBe('file');
    const firstTitleUrl = unlockedState.activeFileUrl;
    expect(['/assets/title_01.m4a', '/assets/title_02.m4a']).toContain(firstTitleUrl);
    expect(ctx._oscillators).toHaveLength(0);

    // 3. Approaching end of first title track crossfades into non-repeating sibling track
    const activeEl = instances.find((el) => !el.paused);
    activeEl.currentTime = 28.5;
    advanceAudioClockAndTimers(ctx, audio.FILE_MONITOR_TICK_MS);
    const secondTitleUrl = audio.getMusicState().activeFileUrl;
    expect(secondTitleUrl).not.toBe(firstTitleUrl);
    expect(audio.getMusicState().isCrossfading).toBe(true);
    advanceAudioClockAndTimers(ctx, audio.FILE_LOOP_CROSSFADE_MS + 120);
    expect(audio.getMusicState().isCrossfading).toBe(false);
    expect(instances.filter((el) => !el.paused)).toHaveLength(1);

    // 4. Transitioning from Title Screen into City crossfades cleanly without duplicate decks
    audio.updateMusicContext({ locationId: CITY_ID });
    expect(audio.getMusicState().trackId).toBe(CITY_ID);
    expect(audio.getMusicState().activeFileUrl).toBe('/assets/city.m4a');
    expect(audio.getMusicState().isCrossfading).toBe(true);
    advanceAudioClockAndTimers(ctx, audio.FILE_LOCATION_CROSSFADE_MS + 120);
    expect(audio.getMusicState().isCrossfading).toBe(false);
    const playingAfterCity = instances.filter((el) => !el.paused);
    expect(playingAfterCity).toHaveLength(1);
    expect(playingAfterCity[0].src).toBe('/assets/city.m4a');

    // 5. Respects musicMuted on Title Screen
    audio.setMusicMuted(true);
    audio.updateMusicContext({ locationId: audio.TITLE_MUSIC_ID });
    expect(audio.getMusicState().isPlaying).toBe(false);
    expect(instances.every((el) => el.paused)).toBe(true);

    audio.stopMusic();
    expect(doc.removeEventListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });
});

describe('bandwidth-aware drop-in SFX loading & procedural fallback (src/engine/audio.js)', () => {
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

  it('detects bandwidth sufficiency across saveData, effectiveType, downlink, and missing navigator.connection', async () => {
    const audio = await import('@/engine/audio.js');

    // Missing navigator.connection -> gracefully allowed (Safari / desktop)
    vi.stubGlobal('navigator', {});
    expect(audio.isBandwidthSufficientForSfx()).toBe(true);
    expect(audio.isBandwidthSufficientForSfx(null)).toBe(true);
    expect(audio.isBandwidthSufficientForSfx(undefined)).toBe(true);

    // Explicit insufficient network profiles
    expect(audio.isBandwidthSufficientForSfx({ saveData: true, effectiveType: '4g', downlink: 10 })).toBe(false);
    expect(audio.isBandwidthSufficientForSfx({ saveData: false, effectiveType: 'slow-2g', downlink: 5 })).toBe(false);
    expect(audio.isBandwidthSufficientForSfx({ saveData: false, effectiveType: '2g', downlink: 5 })).toBe(false);
    expect(audio.isBandwidthSufficientForSfx({ saveData: false, effectiveType: '3g', downlink: 0.8 })).toBe(false);
    expect(audio.isBandwidthSufficientForSfx({ saveData: false, effectiveType: '4g', downlink: 1.49 })).toBe(false);

    // Sufficient network profiles (including downlink === 0 unknown on some browsers)
    expect(audio.isBandwidthSufficientForSfx({ saveData: false, effectiveType: '3g', downlink: 1.5 })).toBe(true);
    expect(audio.isBandwidthSufficientForSfx({ saveData: false, effectiveType: '4g', downlink: 10 })).toBe(true);
    expect(audio.isBandwidthSufficientForSfx({ saveData: false, effectiveType: '4g', downlink: 0 })).toBe(true);

    // Live navigator.connection read
    vi.stubGlobal('navigator', { connection: { saveData: true, effectiveType: '4g', downlink: 10 } });
    expect(audio.isBandwidthSufficientForSfx()).toBe(false);

    vi.stubGlobal('navigator', { connection: { saveData: false, effectiveType: '4g', downlink: 8 } });
    expect(audio.isBandwidthSufficientForSfx()).toBe(true);
  });

  it('warms only discovered SFX files after unlockAudio(), falls back immediately while decoding, plays cached AudioBuffers through sfxGain with non-repeating variants, and respects sfxMuted & low bandwidth', async () => {
    const ctx = createMockAudioContext();
    const deferredByUrl = new Map();
    const mockFetch = vi.fn((url) => new Promise((resolve, reject) => {
      deferredByUrl.set(url, { resolve, reject });
    }));
    const liveConnection = { saveData: false, effectiveType: '4g', downlink: 10 };

    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });
    vi.stubGlobal('navigator', { connection: liveConnection });
    vi.stubGlobal('fetch', mockFetch);

    const audio = await import('@/engine/audio.js');
    audio.setSfxFileCatalog({
      parry_tight: [
        { key: 'parry_tight', filename: 'parry_tight_01.ogg', url: '/sfx/parry_tight_01.ogg' },
        { key: 'parry_tight', filename: 'parry_tight_02.ogg', url: '/sfx/parry_tight_02.ogg' },
      ],
      hit_good: [
        { key: 'hit_good', filename: 'hit_good.ogg', url: '/sfx/hit_good.ogg' },
      ],
      chest_tap: [
        { key: 'chest_tap', filename: 'chest_tap.ogg', url: '/sfx/chest_tap.ogg' },
      ],
    });

    // Zero fetches before first user gesture
    expect(mockFetch).not.toHaveBeenCalled();

    // First user gesture unlocks audio and warms ONLY the 4 discovered SFX files
    expect(audio.unlockAudio()).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(4);
    expect(audio.getSfxLoaderState().pendingUrls).toHaveLength(4);

    // Zero-latency rule: while still downloading/decoding, triggering SFX falls back immediately to procedural synth!
    const oscBeforePending = ctx._oscillators.length;
    audio.playParryFeedback(false, { isTight: true });
    expect(ctx._oscillators.length).toBeGreaterThan(oscBeforePending);

    // Resolve all 4 fetches & decodes and flush all async fetch/arrayBuffer/decode/race microtasks
    for (const [url, deferred] of deferredByUrl.entries()) {
      deferred.resolve({
        ok: true,
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(16)),
        url,
      });
    }
    for (let i = 0; i < 12; i += 1) {
      await Promise.resolve();
    }

    expect(audio.getSfxLoaderState().cachedCount).toBe(4);
    expect(audio.getSfxLoaderState().pendingUrls).toHaveLength(0);

    // Now that buffers are cached AND bandwidth is sufficient:
    // 1. Plays cached AudioBuffer directly through sfxGain with ZERO procedural oscillators spawned!
    const sfxGain = ctx._gains[1];
    const oscBeforeCached = ctx._oscillators.length;
    const bufSrcBefore = ctx._bufferSources.length;

    const playedBuffers = [];
    for (let i = 0; i < 6; i += 1) {
      audio.playParryFeedback(false, { isTight: true });
      const latestSrc = ctx._bufferSources[ctx._bufferSources.length - 1];
      expect(latestSrc.connect).toHaveBeenCalledWith(sfxGain);
      expect(latestSrc.start).toHaveBeenCalledTimes(1);
      // Rapid combat cue applies subtle playbackRate jitter around 1.0
      expect(latestSrc.playbackRate.value).toBeGreaterThanOrEqual(1 - audio.SFX_RAPID_JITTER_RANGE);
      expect(latestSrc.playbackRate.value).toBeLessThanOrEqual(1 + audio.SFX_RAPID_JITTER_RANGE);
      playedBuffers.push(latestSrc.buffer);
    }
    expect(ctx._oscillators.length).toBe(oscBeforeCached);
    expect(ctx._bufferSources.length).toBe(bufSrcBefore + 6);
    // 2 variants never repeat back-to-back
    for (let i = 1; i < playedBuffers.length; i += 1) {
      expect(playedBuffers[i]).not.toBe(playedBuffers[i - 1]);
    }

    // 2. Specialized crit cue reuses cached base hit_good when no dedicated hit_good_crit file exists
    const oscBeforeCrit = ctx._oscillators.length;
    const bufSrcBeforeCrit = ctx._bufferSources.length;
    audio.playHitFeedback('good', true);
    expect(ctx._oscillators.length).toBe(oscBeforeCrit);
    expect(ctx._bufferSources.length).toBe(bufSrcBeforeCrit + 1);

    // 3. Chest tap escalates playbackRate smoothly across multi-tap chests
    audio.playChestTapFeedback('legendary', 1, 3);
    const firstTapRate = ctx._bufferSources[ctx._bufferSources.length - 1].playbackRate.value;
    audio.playChestTapFeedback('legendary', 3, 3);
    const finalTapRate = ctx._bufferSources[ctx._bufferSources.length - 1].playbackRate.value;
    expect(finalTapRate).toBeGreaterThan(firstTapRate);

    // 4. Respects sfxMuted: plays neither cached AudioBuffer nor procedural synth
    audio.setSfxMuted(true);
    const oscMuted = ctx._oscillators.length;
    const bufMuted = ctx._bufferSources.length;
    audio.playParryFeedback(false, { isTight: true });
    audio.playHitFeedback('good', false);
    expect(ctx._oscillators.length).toBe(oscMuted);
    expect(ctx._bufferSources.length).toBe(bufMuted);
    audio.setSfxMuted(false);

    // 5. If bandwidth drops to low (saveData / 2g / downlink < 1.5), immediately falls back to procedural SFX!
    liveConnection.saveData = true;
    const oscLowBw = ctx._oscillators.length;
    audio.playParryFeedback(false, { isTight: true });
    expect(ctx._oscillators.length).toBeGreaterThan(oscLowBw);
  });

  it('skips preloading on low bandwidth or muted SFX, times out slow downloads cleanly, and trips circuit breaker after repeated failures', async () => {
    const ctx = createMockAudioContext();
    const mockFetch = vi.fn();

    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });
    vi.stubGlobal('fetch', mockFetch);

    const audio = await import('@/engine/audio.js');
    audio.setSfxFileCatalog({
      level_up: [{ key: 'level_up', filename: 'level_up.ogg', url: '/sfx/level_up.ogg' }],
      run_victory: [{ key: 'run_victory', filename: 'run_victory.ogg', url: '/sfx/run_victory.ogg' }],
      run_defeat: [{ key: 'run_defeat', filename: 'run_defeat.ogg', url: '/sfx/run_defeat.ogg' }],
      run_retreat: [{ key: 'run_retreat', filename: 'run_retreat.ogg', url: '/sfx/run_retreat.ogg' }],
    });

    // 1. Low bandwidth blocks preloading completely
    vi.stubGlobal('navigator', { connection: { saveData: false, effectiveType: '2g', downlink: 0.4 } });
    audio.unlockAudio();
    expect(mockFetch).not.toHaveBeenCalled();

    // 2. Sufficient bandwidth but sfxMuted blocks preloading completely
    vi.stubGlobal('navigator', { connection: { saveData: false, effectiveType: '4g', downlink: 10 } });
    audio.setSfxMuted(true);
    expect(audio.preloadDiscoveredSfx()).toBe(0);
    expect(mockFetch).not.toHaveBeenCalled();

    // 3. Timeout on slow download (never resolves) + HTTP 404 + decode error -> marks failed & trips degraded mode
    audio.resetSfxCache();
    mockFetch
      .mockImplementationOnce(() => new Promise(() => {})) // stalls forever -> hits SFX_FETCH_TIMEOUT_MS
      .mockImplementationOnce(() => Promise.resolve({ ok: false, status: 404 })) // HTTP 404
      .mockImplementationOnce(() => Promise.resolve({
        ok: true,
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
      })); // decode fails below

    ctx.decodeAudioData.mockImplementationOnce(() => Promise.reject(new Error('Corrupt audio')));

    audio.setSfxMuted(false);
    // Trigger 3 distinct cues to exercise timeout, HTTP error, and decode error
    const osc0 = ctx._oscillators.length;
    audio.playLevelUpFeedback(); // starts stalled fetch #1 -> immediate procedural fallback
    expect(ctx._oscillators.length).toBeGreaterThan(osc0);

    audio.playRunOutcomeFeedback(RUN_OUTCOMES.VICTORY); // starts 404 fetch #2 -> immediate procedural fallback
    audio.playRunOutcomeFeedback(RUN_OUTCOMES.DEFEAT); // starts decode-fail fetch #3 -> immediate procedural fallback

    // Flush microtasks for fetch #2 & #3, then advance timers past SFX_FETCH_TIMEOUT_MS for fetch #1
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    vi.advanceTimersByTime(audio.SFX_FETCH_TIMEOUT_MS + 50);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    const state = audio.getSfxLoaderState();
    expect(state.failedUrls).toHaveLength(3);
    expect(state.consecutiveFailures).toBe(3);
    expect(state.networkDegraded).toBe(true);

    // Circuit breaker prevents retrying failed files or starting new fetches on the 4th cue
    const fetchesBefore = mockFetch.mock.calls.length;
    const oscBeforeDegraded = ctx._oscillators.length;
    audio.playLevelUpFeedback();
    audio.playRunOutcomeFeedback(RUN_OUTCOMES.RETREAT);
    expect(mockFetch.mock.calls.length).toBe(fetchesBefore);
    expect(ctx._oscillators.length).toBeGreaterThan(oscBeforeDegraded);
  });
});


