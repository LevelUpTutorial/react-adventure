import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { LOW_HP_THRESHOLD_RATIO, RUN_OUTCOMES } from '@/data/constants.js';
import { ID_FIRE, ID_ICE, ID_LIGHTNING, ID_NONE } from '@/data/enchantments.js';
import { CITY_ID } from '@/data/locations.js';
import {
  SKILL_ASTRAL_OVERDRIVE,
  SKILL_ELEMENTAL_BURST,
  SKILL_GUARD_RECOVER,
  SKILL_SHATTER_STUN,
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
  omitRamps = false,
} = {}) {
  const oscillators = [];
  const gains = [];
  const filters = [];
  const compressors = [];
  const bufferSources = [];
  const buffers = [];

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
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => {
      const node = {
        gain: createAudioParam(1, { omitRamps }),
        connect: vi.fn(),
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
  };

  if (withFilter) {
    ctx.createBiquadFilter = vi.fn(() => {
      const filter = {
        type: 'lowpass',
        frequency: createAudioParam(1000, { omitRamps }),
        Q: createAudioParam(1, { omitRamps }),
        connect: vi.fn(),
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
        start: vi.fn(),
        stop: vi.fn(),
      };
      bufferSources.push(src);
      return src;
    });
  }

  return ctx;
}

function createConstructible(factory) {
  return vi.fn(function MockCtor(...args) {
    return factory(...args);
  });
}

describe('procedural Web Audio engine (src/engine/audio.js)', () => {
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

  it('builds split SFX/Music bus graph with soft limiter and supports independent SFX & Music mute toggles', async () => {
    const ctx = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });

    const audio = await import('@/engine/audio.js');
    expect(audio.getAudioPreferences()).toEqual({ sfxMuted: false, musicMuted: false });
    expect(audio.isSfxMuted()).toBe(false);
    expect(audio.isMusicMuted()).toBe(false);
    expect(audio.isAudioMuted()).toBe(false);

    // Start Act 1 groove so graph & buses initialize
    audio.updateMusicContext({ locationId: 'act1' });
    expect(ctx.createDynamicsCompressor).toHaveBeenCalledOnce();
    expect(ctx._compressors[0].connect).toHaveBeenCalledWith(ctx.destination);
    // Gains created: masterGain (0), sfxGain (1), musicGain (2), then voice gains
    const [masterGain, sfxGain, musicGain] = ctx._gains;
    expect(masterGain.connect).toHaveBeenCalledWith(ctx._compressors[0]);
    expect(sfxGain.connect).toHaveBeenCalledWith(masterGain);
    expect(musicGain.connect).toHaveBeenCalledWith(masterGain);
    expect(audio.getMusicState().isPlaying).toBe(true);

    // Muting Music stops groove scheduling & zeroes musicGain while SFX still play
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
    vi.advanceTimersByTime(1000);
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

    // Advancing timers still schedules Music steps while SFX is muted
    vi.advanceTimersByTime(600);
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

  it('defines distinct musical profiles for City + Acts 1-8 and modulates tension without restarting tracks', async () => {
    const ctx = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });

    const audio = await import('@/engine/audio.js');
    const actIds = ['act1', 'act2', 'act3', 'act4', 'act5', 'act6', 'act7', 'act8'];

    expect(audio.MUSIC_PROFILES[CITY_ID]).toBeDefined();
    expect(audio.MUSIC_PROFILES[CITY_ID].isAmbient).toBe(true);

    const rootNotes = new Set();
    for (const actId of actIds) {
      const profile = audio.MUSIC_PROFILES[actId];
      expect(profile).toBeDefined();
      expect(profile.isAmbient).toBe(false);
      expect(profile.bassPattern).toHaveLength(16);
      expect(profile.arpPattern).toHaveLength(16);
      expect(profile.tensionHatSteps).toHaveLength(16);
      rootNotes.add(profile.rootMidi);
    }
    expect(rootNotes.size).toBe(8); // Distinct musical root/key for every Act

    // Pure tension rules
    expect(audio.computeMusicTension({ locationId: CITY_ID, isActBoss: true, isLowHp: true })).toBe(0);
    expect(audio.computeMusicTension({ locationId: 'act1' })).toBe(0);
    expect(audio.computeMusicTension({ locationId: 'act1', isMiniBoss: true })).toBe(1);
    expect(audio.computeMusicTension({ locationId: 'act1', isLowHp: true })).toBe(1);
    expect(audio.computeMusicTension({ locationId: 'act1', isMiniBoss: true, isLowHp: true })).toBe(2);
    expect(audio.computeMusicTension({ locationId: 'act1', isActBoss: true })).toBe(2);
    expect(audio.computeMusicTension()).toBe(0);

    // City ambient groove runs calmly with no percussion noise bursts
    audio.updateMusicContext({ locationId: CITY_ID });
    expect(audio.getMusicState()).toMatchObject({
      trackId: CITY_ID,
      tensionLevel: 0,
      isPlaying: true,
    });
    vi.advanceTimersByTime(4000);
    expect(ctx._bufferSources).toHaveLength(0);

    // Switch to Act 2 combat groove
    audio.updateMusicContext({ locationId: 'act2' });
    const musicBusFilter = ctx._filters[0];
    const normalFilterHz = musicBusFilter.frequency.value;
    vi.advanceTimersByTime(600);
    const stepBeforeTension = audio.getMusicState().stepIndex;
    expect(stepBeforeTension).toBeGreaterThan(0);

    // Mini-Boss tension (level 1): opens filter & preserves stepIndex without restarting track
    audio.updateMusicContext({ locationId: 'act2', isMiniBoss: true });
    expect(audio.getMusicState().stepIndex).toBe(stepBeforeTension);
    expect(audio.getMusicState().tensionLevel).toBe(1);
    expect(musicBusFilter.frequency.value).toBeGreaterThan(normalFilterHz);

    // Act Boss tension (level 2): opens filter further & layers driving sub-pulse + tension hats
    const oscBeforeBoss = ctx._oscillators.length;
    const noiseBeforeBoss = ctx._bufferSources.length;
    audio.updateMusicContext({ locationId: 'act2', isActBoss: true, isLowHp: true });
    expect(audio.getMusicState().tensionLevel).toBe(2);
    expect(musicBusFilter.frequency.value).toBeGreaterThan(audio.MUSIC_PROFILES.act2.tensionFilterHz);
    vi.advanceTimersByTime(2600); // full 16-step bar
    expect(ctx._oscillators.length).toBeGreaterThan(oscBeforeBoss);
    expect(ctx._bufferSources.length).toBeGreaterThan(noiseBeforeBoss);

    // Paused combat softly muffles filter and ducks music bus gain
    const [, , musicGain] = ctx._gains;
    const activeMusicGain = musicGain.gain.value;
    audio.updateMusicContext({ locationId: 'act2', isActBoss: true, isPaused: true });
    expect(musicGain.gain.value).toBeLessThan(activeMusicGain);
    expect(musicBusFilter.frequency.value).toBeLessThan(normalFilterHz);

    // Unknown locationId safely falls back to City
    audio.updateMusicContext({ locationId: 'unknown-realm' });
    expect(audio.getMusicState().trackId).toBe(CITY_ID);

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
    vi.advanceTimersByTime(1000);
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
    vi.advanceTimersByTime(800);
    expect(ctx._oscillators.length).toBe(oscWhileHidden);

    // Visible document resumes music steps
    vi.stubGlobal('document', { hidden: false });
    vi.advanceTimersByTime(800);
    expect(ctx._oscillators.length).toBeGreaterThan(oscWhileHidden);

    // unlockAudio restarts scheduler when music was pending without active timer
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

    // Aegis charged / saved / shattered / miss / evade / enemy shield shatter
    audio.playShieldChargedFeedback();
    expect(vibrateMock).toHaveBeenLastCalledWith([12, 20, 12, 20, 24]);
    audio.playAegisSavedFeedback();
    audio.playAegisShatteredFeedback();
    audio.playMissFeedback(true);
    audio.playMissFeedback(false);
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

    // Skills (all 4 + elemental variants)
    audio.playSkillFeedback(true, { skillId: SKILL_GUARD_RECOVER });
    audio.playSkillFeedback(false, { skillId: SKILL_ASTRAL_OVERDRIVE });
    audio.playSkillFeedback(false, { skillId: SKILL_SHATTER_STUN });
    audio.playSkillFeedback(false, { skillId: SKILL_ELEMENTAL_BURST, enchantmentId: ID_FIRE });
    audio.playSkillFeedback(false, { skillId: SKILL_ELEMENTAL_BURST, enchantmentId: ID_ICE });
    audio.playSkillFeedback(false, { skillId: SKILL_ELEMENTAL_BURST, enchantmentId: ID_LIGHTNING });
    audio.playSkillFeedback(false, { skillId: SKILL_ELEMENTAL_BURST, enchantmentId: ID_NONE });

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

    // Run outcomes: victory, defeat, retreat + unknown no-op
    audio.playRunOutcomeFeedback(RUN_OUTCOMES.VICTORY);
    audio.playRunOutcomeFeedback(RUN_OUTCOMES.DEFEAT);
    audio.playRunOutcomeFeedback(RUN_OUTCOMES.RETREAT);
    audio.playRunOutcomeFeedback('unknown');

    // Level-up & stat upgrade confirmation
    audio.playLevelUpFeedback();
    audio.playUpgradeConfirmFeedback();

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
      audio.playMissFeedback(false);
      audio.playEnemyHitFeedback(false);
      audio.playEvadeFeedback();
      audio.playParryFeedback(false, { isTight: true });
      audio.playParryWhiffFeedback();
      audio.playShieldChargedFeedback();
      audio.playAegisSavedFeedback();
      audio.playAegisShatteredFeedback();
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
      audio.playUpgradeConfirmFeedback();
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

    // 4. Minimal AudioContext without compressor, filter, noise, or ramp methods
    vi.resetModules();
    const minimalCtx = createMockAudioContext({
      withCompressor: false,
      withFilter: false,
      withNoise: false,
      omitRamps: true,
    });
    vi.stubGlobal('window', { AudioContext: createConstructible(() => minimalCtx) });
    audio = await import('@/engine/audio.js');
    audio.updateMusicContext({ locationId: 'act1', isActBoss: true });
    audio.playHitFeedback('perfect', true);
    audio.playParryFeedback(true, { isTight: true });
    audio.playEnchantmentSwapFeedback(ID_FIRE);
    expect(minimalCtx._oscillators.length).toBeGreaterThan(0);
    audio.stopMusic();

    // 4b. AudioContext with noise support but without createBiquadFilter routes noise directly to amp
    vi.resetModules();
    const noFilterCtx = createMockAudioContext({
      withCompressor: false,
      withFilter: false,
      withNoise: true,
    });
    vi.stubGlobal('window', { AudioContext: createConstructible(() => noFilterCtx) });
    audio = await import('@/engine/audio.js');
    audio.playChargeStartFeedback();
    expect(noFilterCtx._bufferSources.length).toBe(1);
    expect(noFilterCtx._bufferSources[0].connect).toHaveBeenCalled();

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

    // 5. Nodes throwing on createOscillator, createBuffer, createBufferSource, and AudioParam updates
    vi.resetModules();
    const brokenCtx = createMockAudioContext();
    brokenCtx.createOscillator.mockImplementation(() => {
      throw new Error('OscillatorError');
    });
    brokenCtx.createBuffer.mockImplementation(() => {
      throw new Error('BufferError');
    });
    vi.stubGlobal('window', { AudioContext: createConstructible(() => brokenCtx) });
    audio = await import('@/engine/audio.js');
    expect(() => {
      audio.playHitFeedback('perfect', true);
      audio.playParryWhiffFeedback();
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
});

