import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/assets/index.js', () => ({
  SND_SWORD_HIT: 'sword-hit.ogg',
  SND_SWORD_HIT_ARMOR: 'sword-hit-armor.wav',
}));

function createMockAudioContext(state = 'running') {
  const osc = {
    type: '',
    frequency: {
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
  const amp = {
    gain: {
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
  };
  const ctx = {
    state,
    currentTime: 1.5,
    destination: { id: 'dest' },
    resume: vi.fn(() => Promise.resolve()),
    createOscillator: vi.fn(() => osc),
    createGain: vi.fn(() => amp),
    _osc: osc,
    _amp: amp,
  };
  return ctx;
}

function createConstructible(factory) {
  return vi.fn(function MockCtor(...args) {
    return factory(...args);
  });
}

function createMockAudioClass(playImpl = () => Promise.resolve()) {
  const instances = [];
  class MockAudio {
    constructor(src) {
      this.src = src;
      this.volume = 1;
      this.playbackRate = 1;
      this.play = vi.fn(playImpl);
      instances.push(this);
    }
  }
  return { MockAudio, instances };
}

describe('audio', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('toggles muted state and blocks audio playback when muted', async () => {
    const ctx = createMockAudioContext();
    const { MockAudio, instances } = createMockAudioClass();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });
    vi.stubGlobal('Audio', MockAudio);

    const audio = await import('@/engine/audio.js');
    expect(audio.isAudioMuted()).toBe(false);

    audio.setAudioMuted(true);
    expect(audio.isAudioMuted()).toBe(true);

    audio.playHitFeedback('perfect', true);
    audio.playChargeReadyFeedback();
    expect(instances).toHaveLength(0);
    expect(ctx.createOscillator).not.toHaveBeenCalled();

    audio.setAudioMuted(false);
    expect(audio.isAudioMuted()).toBe(false);
  });

  it('gracefully no-ops when window, Audio, navigator.vibrate, and confetti are missing', async () => {
    vi.stubGlobal('window', undefined);
    vi.stubGlobal('Audio', undefined);
    vi.stubGlobal('navigator', {});

    const audio = await import('@/engine/audio.js');
    expect(() => {
      audio.vibrate(20);
      audio.playChargeReadyFeedback();
      audio.playHeavyHitFeedback('perfect', true);
      audio.playFollowupSpawnFeedback();
      audio.playHitFeedback('good', false);
      audio.playMissFeedback(false);
      audio.playEnemyHitFeedback(false);
      audio.playEvadeFeedback();
      audio.playParryFeedback(false);
      audio.playParryWhiffFeedback();
      audio.playShieldChargedFeedback();
      audio.playShieldShatterFeedback();
      audio.playEnrageFeedback();
      audio.playDisruptionFeedback(false);
      audio.playSkillFeedback(false);
      audio.playConfettiFirework();
    }).not.toThrow();
  });

  it('handles missing AudioContext, constructor errors, suspended resume rejections, and oscillator errors', async () => {
    // No AudioContext or webkitAudioContext
    vi.stubGlobal('window', {});
    let audio = await import('@/engine/audio.js');
    audio.playChargeReadyFeedback();

    // AudioContext constructor throws
    vi.resetModules();
    vi.stubGlobal('window', {
      AudioContext: createConstructible(() => {
        throw new Error('NotAllowedError');
      }),
    });
    audio = await import('@/engine/audio.js');
    audio.playChargeReadyFeedback();

    // webkitAudioContext fallback with suspended state whose resume rejects
    vi.resetModules();
    const suspendedCtx = createMockAudioContext('suspended');
    suspendedCtx.resume.mockReturnValue(Promise.reject(new Error('blocked')));
    vi.stubGlobal('window', { webkitAudioContext: createConstructible(() => suspendedCtx) });
    audio = await import('@/engine/audio.js');
    audio.playFollowupSpawnFeedback();
    expect(suspendedCtx.resume).toHaveBeenCalledOnce();
    expect(suspendedCtx._osc.start).toHaveBeenCalledWith(1.5);

    // createOscillator throws
    vi.resetModules();
    const brokenCtx = createMockAudioContext('running');
    brokenCtx.createOscillator.mockImplementation(() => {
      throw new Error('AudioNode error');
    });
    vi.stubGlobal('window', { AudioContext: createConstructible(() => brokenCtx) });
    audio = await import('@/engine/audio.js');
    audio.playEvadeFeedback();
    expect(brokenCtx.createOscillator).toHaveBeenCalledOnce();
  });

  it('handles Audio constructor throwing, play() rejecting, and vibrate throwing', async () => {
    const throwingAudio = createConstructible(() => {
      throw new Error('Audio unsupported');
    });
    const vibrateMock = vi.fn(() => {
      throw new Error('Vibration blocked');
    });
    vi.stubGlobal('window', {});
    vi.stubGlobal('Audio', throwingAudio);
    vi.stubGlobal('navigator', { vibrate: vibrateMock });

    let audio = await import('@/engine/audio.js');
    audio.playEnemyHitFeedback(true);
    expect(throwingAudio).toHaveBeenCalledOnce();
    expect(vibrateMock).toHaveBeenCalledWith(28);

    // Rejected play promise
    vi.resetModules();
    const { MockAudio, instances } = createMockAudioClass(() => Promise.reject(new Error('autoplay')));
    vi.stubGlobal('window', {});
    vi.stubGlobal('Audio', MockAudio);
    audio = await import('@/engine/audio.js');
    audio.playEnemyHitFeedback(false);
    expect(instances).toHaveLength(1);
    expect(instances[0].volume).toBe(0.38);
    expect(instances[0].playbackRate).toBe(1.0);
  });

  it('drives clips, synth tones, and vibrations across all exported feedback helpers', async () => {
    const ctx = createMockAudioContext('running');
    const { MockAudio, instances } = createMockAudioClass();
    const vibrateMock = vi.fn();
    vi.stubGlobal('window', { AudioContext: createConstructible(() => ctx) });
    vi.stubGlobal('Audio', MockAudio);
    vi.stubGlobal('navigator', { vibrate: vibrateMock });

    const audio = await import('@/engine/audio.js');

    audio.playChargeReadyFeedback();
    expect(vibrateMock).toHaveBeenLastCalledWith(14);

    audio.playHeavyHitFeedback('perfect', true);
    expect(instances.at(-1).playbackRate).toBe(0.88);
    expect(vibrateMock).toHaveBeenLastCalledWith([26, 18, 38]);

    audio.playHeavyHitFeedback('good', false);
    expect(instances.at(-1).playbackRate).toBe(0.82);
    expect(vibrateMock).toHaveBeenLastCalledWith([22, 16, 30]);

    audio.playFollowupSpawnFeedback();
    expect(ctx._osc.frequency.setValueAtTime).toHaveBeenLastCalledWith(740, 1.5);

    // playHitFeedback branches
    audio.playHitFeedback('perfect', false, { isHeavy: true });
    expect(vibrateMock).toHaveBeenLastCalledWith([26, 18, 38]);

    audio.playHitFeedback('good', true, { isFollowup: true });
    expect(instances.at(-1).playbackRate).toBe(1.28);
    expect(vibrateMock).toHaveBeenLastCalledWith([12, 14, 20]);

    audio.playHitFeedback('good', false, { isFollowup: true });
    expect(ctx._osc.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(1320, expect.any(Number));

    audio.playHitFeedback('perfect', true);
    expect(instances.at(-1).playbackRate).toBe(1.18);
    expect(vibrateMock).toHaveBeenLastCalledWith([18, 22, 32]);

    audio.playHitFeedback('perfect', false);
    expect(instances.at(-1).playbackRate).toBe(1.08);
    expect(vibrateMock).toHaveBeenLastCalledWith([14, 18, 22]);

    audio.playHitFeedback('counter', false);
    expect(instances.at(-1).playbackRate).toBe(1.15);
    expect(vibrateMock).toHaveBeenLastCalledWith([15, 15, 25]);

    audio.playHitFeedback('good', true);
    expect(instances.at(-1).playbackRate).toBe(1.08);
    expect(vibrateMock).toHaveBeenLastCalledWith([15, 15]);

    const oscCallsBeforeGoodNonCrit = ctx.createOscillator.mock.calls.length;
    audio.playHitFeedback('good', false);
    expect(instances.at(-1).playbackRate).toBe(0.96);
    expect(vibrateMock).toHaveBeenLastCalledWith(10);
    expect(ctx.createOscillator.mock.calls.length).toBe(oscCallsBeforeGoodNonCrit);

    // Remaining feedback helpers
    audio.playMissFeedback(true);
    expect(vibrateMock).toHaveBeenLastCalledWith([15, 25, 15, 25]);
    audio.playMissFeedback(false);
    expect(vibrateMock).toHaveBeenLastCalledWith(32);

    audio.playEnemyHitFeedback(true);
    expect(instances.at(-1).volume).toBe(0.55);
    audio.playEnemyHitFeedback(false);
    expect(instances.at(-1).volume).toBe(0.38);

    audio.playEvadeFeedback();
    expect(vibrateMock).toHaveBeenLastCalledWith(12);

    audio.playParryFeedback(true);
    expect(instances.at(-1).playbackRate).toBe(1.24);
    expect(vibrateMock).toHaveBeenLastCalledWith([18, 18, 30]);
    audio.playParryFeedback(false);
    expect(instances.at(-1).playbackRate).toBe(1.14);
    expect(vibrateMock).toHaveBeenLastCalledWith([16, 16, 24]);

    audio.playParryWhiffFeedback();
    expect(vibrateMock).toHaveBeenLastCalledWith(18);

    audio.playShieldChargedFeedback();
    expect(vibrateMock).toHaveBeenLastCalledWith([12, 20, 12, 20, 24]);

    audio.playShieldShatterFeedback();
    expect(instances.at(-1).playbackRate).toBe(1.3);
    expect(vibrateMock).toHaveBeenLastCalledWith([22, 14, 28]);

    audio.playEnrageFeedback();
    expect(vibrateMock).toHaveBeenLastCalledWith([20, 20, 20]);

    audio.playDisruptionFeedback(true);
    expect(ctx._osc.frequency.setValueAtTime).toHaveBeenLastCalledWith(700, 1.5);
    audio.playDisruptionFeedback();
    expect(ctx._osc.frequency.setValueAtTime).toHaveBeenLastCalledWith(480, 1.5);

    audio.playSkillFeedback(true);
    expect(vibrateMock).toHaveBeenLastCalledWith([14, 18, 22]);
    audio.playSkillFeedback();
    expect(instances.at(-1).playbackRate).toBe(1.04);
    expect(vibrateMock).toHaveBeenLastCalledWith([24, 16, 36]);
  });

  it('fires 4 confetti bursts when window.confetti is available', async () => {
    const confetti = vi.fn();
    vi.stubGlobal('window', { confetti });

    const audio = await import('@/engine/audio.js');
    audio.playConfettiFirework();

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
  });
});
