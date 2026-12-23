/* Lightweight audio + Web Audio synth chimes + mobile haptic feedback.
 * Safe in headless browsers and respects user mute toggle. */
import { SND_SWORD_HIT, SND_SWORD_HIT_ARMOR } from '../assets/index.js';

let audioCtx = null;
let muted = false;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function setAudioMuted(nextMuted) {
  muted = Boolean(nextMuted);
}

export function isAudioMuted() {
  return muted;
}

function playClip(src, volume = 0.5, playbackRate = 1) {
  if (muted || typeof Audio === 'undefined' || !src) return;
  try {
    const audio = new Audio(src);
    audio.volume = volume;
    audio.playbackRate = playbackRate;
    audio.play().catch(() => {});
  } catch {
    // Ignore autoplay errors before user gesture
  }
}

function playTone({ freq, endFreq, duration = 0.12, type = 'triangle', gain = 0.14 }) {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }
    amp.gain.setValueAtTime(gain, now);
    amp.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  } catch {
    // Ignore Web Audio errors
  }
}

export function vibrate(pattern) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore vibration errors on unsupported platforms
    }
  }
}

export function playHitFeedback(tier, isCrit) {
  if (tier === 'perfect') {
    playClip(SND_SWORD_HIT, isCrit ? 0.65 : 0.5, isCrit ? 1.18 : 1.08);
    playTone({ freq: isCrit ? 880 : 660, endFreq: isCrit ? 1320 : 990, duration: 0.16, type: 'triangle', gain: 0.16 });
    vibrate(isCrit ? [18, 22, 32] : [14, 18, 22]);
  } else if (tier === 'counter') {
    playClip(SND_SWORD_HIT, 0.6, 1.15);
    playTone({ freq: 520, endFreq: 1040, duration: 0.18, type: 'sine', gain: 0.18 });
    vibrate([15, 15, 25]);
  } else {
    playClip(SND_SWORD_HIT, isCrit ? 0.55 : 0.4, isCrit ? 1.08 : 0.96);
    if (isCrit) {
      playTone({ freq: 580, endFreq: 840, duration: 0.13, type: 'triangle', gain: 0.13 });
    }
    vibrate(isCrit ? [15, 15] : 10);
  }
}

export function playMissFeedback(shielded) {
  if (shielded) {
    playTone({ freq: 520, endFreq: 780, duration: 0.24, type: 'sine', gain: 0.18 });
    vibrate([15, 25, 15, 25]);
  } else {
    playTone({ freq: 180, endFreq: 95, duration: 0.14, type: 'sawtooth', gain: 0.1 });
    vibrate(32);
  }
}

export function playEnemyHitFeedback(isCrit) {
  playClip(SND_SWORD_HIT_ARMOR, isCrit ? 0.55 : 0.38, isCrit ? 0.9 : 1.0);
  vibrate(isCrit ? 28 : 14);
}

export function playEvadeFeedback() {
  playTone({ freq: 440, endFreq: 700, duration: 0.11, type: 'sine', gain: 0.12 });
  vibrate(12);
}

export function playShieldChargedFeedback() {
  playTone({ freq: 587, endFreq: 1174, duration: 0.28, type: 'triangle', gain: 0.18 });
  vibrate([12, 20, 12, 20, 24]);
}

export function playConfettiFirework() {
  if (typeof window === 'undefined' || typeof window.confetti !== 'function') return;
  const fire = (ratio, opts) => {
    window.confetti({
      origin: { y: 0.72 },
      ...opts,
      particleCount: Math.floor(240 * ratio),
    });
  };
  fire(0.3, { spread: 36, startVelocity: 50 });
  fire(0.25, { spread: 70 });
  fire(0.3, { spread: 110, decay: 0.92, scalar: 0.85 });
  fire(0.15, { spread: 120, startVelocity: 40 });
}
