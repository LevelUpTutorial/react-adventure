/* 100% procedural Web Audio API SFX, adaptive non-synced per-Act music grooves,
 * split SFX/Music bus routing with soft limiter, and mobile haptic feedback.
 * Safe in headless browsers, gracefully handles suspended AudioContext / missing globals. */
import { LOW_HP_THRESHOLD_RATIO, RUN_OUTCOMES } from '../data/constants.js';
import { ID_FIRE, ID_ICE, ID_LIGHTNING } from '../data/enchantments.js';
import { CITY_ID } from '../data/locations.js';
import {
  SKILL_ASTRAL_OVERDRIVE,
  SKILL_ELEMENTAL_BURST,
  SKILL_GUARD_RECOVER,
  SKILL_SHATTER_STUN,
} from '../data/skills.js';
import { loadAudioPreferences, saveAudioPreferences } from './storage.js';

export { LOW_HP_THRESHOLD_RATIO };
export const LOW_HP_PULSE_COOLDOWN_MS = 3000;

const MASTER_GAIN = 0.85;
const SFX_BUS_GAIN = 0.9;
const MUSIC_GAIN_CITY = 0.24;
const MUSIC_GAIN_NORMAL = 0.30;
const MUSIC_GAIN_TENSION = 0.35;
const MUSIC_GAIN_PAUSED = 0.16;
const MUSIC_FILTER_PAUSED_HZ = 760;
const MIN_RAMP_VALUE = 0.0001;

function midiToFreq(midi) {
  return 440 * (2 ** ((midi - 69) / 12));
}

function scaleFreq(profile, degree, octaveOffset = 0) {
  const len = profile.scale.length;
  const normalized = ((degree % len) + len) % len;
  const extraOctaves = Math.floor(degree / len);
  const semitones = profile.scale[normalized] + (octaveOffset + extraOctaves) * 12;
  return midiToFreq(profile.rootMidi + semitones);
}

/* Declarative non-synced ambient & per-Act musical profiles (City + Acts 1-8).
 * Distinct keys, scales, bass characters, and percussion tunings per Act.
 * Intentionally decoupled from ClashTimingBar cooldowns so timing accuracy stays sharp. */
export const MUSIC_PROFILES = Object.freeze({
  [CITY_ID]: Object.freeze({
    id: CITY_ID,
    name: 'Sanctuary Hearth',
    bpm: 68,
    rootMidi: 50, // D3
    scale: Object.freeze([0, 2, 4, 7, 9, 11]), // D Lydian pentatonic-feel
    bassWave: 'sine',
    bassFilterHz: 520,
    padWave: 'sine',
    arpWave: 'triangle',
    baseFilterHz: 1150,
    tensionFilterHz: 1150,
    isAmbient: true,
    bassPattern: Object.freeze([0, null, null, null, null, null, null, null, 3, null, null, null, 2, null, null, null]),
    arpPattern: Object.freeze([null, null, 2, null, null, 4, null, null, null, null, 5, null, null, 3, null, null]),
    kickSteps: Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    snareSteps: Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    hatSteps: Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    tensionHatSteps: Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    percTone: Object.freeze({ kickFreq: 95, kickEnd: 40, snareFreq: 1400, hatFreq: 5500 }),
  }),
  act1: Object.freeze({
    id: 'act1',
    name: 'Hearthfield Stride',
    bpm: 96,
    rootMidi: 38, // D2
    scale: Object.freeze([0, 2, 3, 5, 7, 9, 10]), // D Dorian
    bassWave: 'triangle',
    bassFilterHz: 460,
    padWave: 'sine',
    arpWave: 'triangle',
    baseFilterHz: 1450,
    tensionFilterHz: 2250,
    isAmbient: false,
    bassPattern: Object.freeze([0, null, null, 0, null, null, 3, null, 4, null, null, 2, null, null, 5, null]),
    arpPattern: Object.freeze([0, null, 2, null, 4, null, 3, null, 5, null, 4, null, 2, null, 1, null]),
    kickSteps: Object.freeze([1, 0, 0, 0, 0, 0, 0.7, 0, 1, 0, 0, 0, 0, 0, 0.5, 0]),
    snareSteps: Object.freeze([0, 0, 0, 0, 0.65, 0, 0, 0, 0, 0, 0, 0, 0.7, 0, 0, 0]),
    hatSteps: Object.freeze([0, 0, 0.45, 0, 0, 0, 0.45, 0, 0, 0, 0.45, 0, 0, 0, 0.5, 0]),
    tensionHatSteps: Object.freeze([0.5, 0.35, 0.6, 0.4, 0.5, 0.35, 0.6, 0.45, 0.5, 0.35, 0.6, 0.4, 0.5, 0.4, 0.65, 0.5]),
    percTone: Object.freeze({ kickFreq: 108, kickEnd: 44, snareFreq: 1650, hatFreq: 6200 }),
  }),
  act2: Object.freeze({
    id: 'act2',
    name: 'Crimson Dunes Caravan',
    bpm: 102,
    rootMidi: 40, // E2
    scale: Object.freeze([0, 1, 4, 5, 7, 8, 10]), // E Phrygian Dominant
    bassWave: 'sawtooth',
    bassFilterHz: 540,
    padWave: 'triangle',
    arpWave: 'triangle',
    baseFilterHz: 1550,
    tensionFilterHz: 2400,
    isAmbient: false,
    bassPattern: Object.freeze([0, null, 0, 1, null, null, 0, null, 4, null, 1, null, 3, null, 1, null]),
    arpPattern: Object.freeze([0, 1, null, 2, null, 4, 5, null, 4, null, 2, 1, null, 2, 1, 0]),
    kickSteps: Object.freeze([1, 0, 0, 0.75, 0, 0, 0.8, 0, 1, 0, 0, 0.7, 0, 0, 0, 0.5]),
    snareSteps: Object.freeze([0, 0, 0.5, 0, 0.75, 0, 0, 0.4, 0, 0, 0.5, 0, 0.8, 0, 0.45, 0]),
    hatSteps: Object.freeze([0.4, 0, 0.55, 0, 0.4, 0, 0.55, 0, 0.4, 0, 0.55, 0, 0.4, 0, 0.55, 0]),
    tensionHatSteps: Object.freeze([0.55, 0.4, 0.65, 0.45, 0.55, 0.4, 0.65, 0.5, 0.55, 0.4, 0.65, 0.45, 0.6, 0.45, 0.7, 0.55]),
    percTone: Object.freeze({ kickFreq: 122, kickEnd: 48, snareFreq: 1300, hatFreq: 5400 }),
  }),
  act3: Object.freeze({
    id: 'act3',
    name: 'Frostspire Glacial Pulse',
    bpm: 92,
    rootMidi: 42, // F#2
    scale: Object.freeze([0, 2, 3, 5, 7, 8, 10]), // F# Aeolian
    bassWave: 'sine',
    bassFilterHz: 380,
    padWave: 'sine',
    arpWave: 'sine',
    baseFilterHz: 1650,
    tensionFilterHz: 2550,
    isAmbient: false,
    bassPattern: Object.freeze([0, null, null, null, 5, null, null, null, 3, null, null, null, 4, null, 2, null]),
    arpPattern: Object.freeze([4, null, 2, 4, null, 6, null, 4, 3, null, 2, null, 5, null, 4, 2]),
    kickSteps: Object.freeze([0.9, 0, 0, 0, 0, 0, 0, 0, 0.85, 0, 0.55, 0, 0, 0, 0, 0]),
    snareSteps: Object.freeze([0, 0, 0, 0, 0.55, 0, 0, 0, 0, 0, 0, 0, 0.6, 0, 0, 0.35]),
    hatSteps: Object.freeze([0, 0.4, 0, 0.5, 0, 0.4, 0, 0.5, 0, 0.4, 0, 0.5, 0, 0.4, 0, 0.55]),
    tensionHatSteps: Object.freeze([0.5, 0.5, 0.45, 0.6, 0.5, 0.5, 0.45, 0.6, 0.5, 0.5, 0.45, 0.6, 0.55, 0.55, 0.6, 0.7]),
    percTone: Object.freeze({ kickFreq: 92, kickEnd: 36, snareFreq: 2400, hatFreq: 7800 }),
  }),
  act4: Object.freeze({
    id: 'act4',
    name: 'Whispering Shadow Canopy',
    bpm: 98,
    rootMidi: 36, // C2
    scale: Object.freeze([0, 3, 5, 6, 7, 10]), // C Dark Blues / Shadow
    bassWave: 'triangle',
    bassFilterHz: 420,
    padWave: 'triangle',
    arpWave: 'sine',
    baseFilterHz: 1350,
    tensionFilterHz: 2150,
    isAmbient: false,
    bassPattern: Object.freeze([0, null, null, 3, null, 2, null, null, 0, null, 4, null, 3, null, 1, null]),
    arpPattern: Object.freeze([5, null, 3, null, 2, null, 1, 0, null, 3, null, 4, 3, null, 1, null]),
    kickSteps: Object.freeze([0.95, 0, 0, 0, 0, 0.6, 0, 0, 0.9, 0, 0, 0.5, 0, 0, 0.6, 0]),
    snareSteps: Object.freeze([0, 0, 0, 0.45, 0.65, 0, 0, 0, 0, 0, 0.45, 0, 0.7, 0, 0, 0]),
    hatSteps: Object.freeze([0.35, 0, 0, 0.5, 0, 0, 0.45, 0, 0.35, 0, 0, 0.5, 0, 0, 0.45, 0]),
    tensionHatSteps: Object.freeze([0.5, 0.35, 0.55, 0.55, 0.45, 0.35, 0.6, 0.45, 0.5, 0.35, 0.55, 0.55, 0.5, 0.45, 0.65, 0.55]),
    percTone: Object.freeze({ kickFreq: 100, kickEnd: 38, snareFreq: 1100, hatFreq: 4800 }),
  }),
  act5: Object.freeze({
    id: 'act5',
    name: 'Forgotten Vault Engine',
    bpm: 104,
    rootMidi: 43, // G2
    scale: Object.freeze([0, 1, 3, 5, 7, 8, 10]), // G Phrygian
    bassWave: 'square',
    bassFilterHz: 410,
    padWave: 'triangle',
    arpWave: 'triangle',
    baseFilterHz: 1500,
    tensionFilterHz: 2350,
    isAmbient: false,
    bassPattern: Object.freeze([0, 0, null, 1, null, 0, null, 4, 0, 0, null, 1, null, 3, null, 1]),
    arpPattern: Object.freeze([0, null, 4, null, 1, null, 4, 5, 0, null, 3, null, 1, 2, null, 0]),
    kickSteps: Object.freeze([1, 0, 0, 0, 0.75, 0, 0.6, 0, 1, 0, 0.6, 0, 0.75, 0, 0, 0.5]),
    snareSteps: Object.freeze([0, 0, 0, 0, 0.85, 0, 0, 0, 0, 0, 0, 0, 0.85, 0, 0.4, 0]),
    hatSteps: Object.freeze([0.45, 0, 0.5, 0, 0.45, 0, 0.5, 0, 0.45, 0, 0.5, 0, 0.45, 0, 0.55, 0]),
    tensionHatSteps: Object.freeze([0.55, 0.45, 0.6, 0.5, 0.55, 0.45, 0.65, 0.5, 0.55, 0.45, 0.6, 0.5, 0.6, 0.5, 0.7, 0.6]),
    percTone: Object.freeze({ kickFreq: 115, kickEnd: 42, snareFreq: 2100, hatFreq: 6800 }),
  }),
  act6: Object.freeze({
    id: 'act6',
    name: 'Radiant Spire March',
    bpm: 108,
    rootMidi: 45, // A2
    scale: Object.freeze([0, 2, 4, 6, 7, 9, 11]), // A Lydian
    bassWave: 'sawtooth',
    bassFilterHz: 600,
    padWave: 'triangle',
    arpWave: 'triangle',
    baseFilterHz: 1750,
    tensionFilterHz: 2650,
    isAmbient: false,
    bassPattern: Object.freeze([0, null, 4, null, 0, null, 3, 4, 5, null, 4, null, 2, null, 4, null]),
    arpPattern: Object.freeze([0, 2, 4, null, 6, 4, 2, null, 3, 4, 6, null, 4, 2, 1, 2]),
    kickSteps: Object.freeze([1, 0, 0, 0.5, 0, 0, 0.8, 0, 1, 0, 0.5, 0, 0, 0, 0.8, 0]),
    snareSteps: Object.freeze([0, 0, 0, 0, 0.8, 0, 0, 0.35, 0, 0, 0, 0, 0.85, 0, 0.4, 0.4]),
    hatSteps: Object.freeze([0.45, 0, 0.55, 0, 0.45, 0, 0.55, 0, 0.45, 0, 0.55, 0, 0.45, 0, 0.6, 0]),
    tensionHatSteps: Object.freeze([0.6, 0.45, 0.65, 0.5, 0.6, 0.45, 0.65, 0.55, 0.6, 0.45, 0.65, 0.5, 0.65, 0.55, 0.72, 0.6]),
    percTone: Object.freeze({ kickFreq: 118, kickEnd: 45, snareFreq: 1900, hatFreq: 7200 }),
  }),
  act7: Object.freeze({
    id: 'act7',
    name: 'Shattered Steppe Storm',
    bpm: 114,
    rootMidi: 46, // Bb2
    scale: Object.freeze([0, 2, 3, 5, 7, 8, 11]), // Bb Harmonic Minor
    bassWave: 'sawtooth',
    bassFilterHz: 560,
    padWave: 'sawtooth',
    arpWave: 'triangle',
    baseFilterHz: 1650,
    tensionFilterHz: 2600,
    isAmbient: false,
    bassPattern: Object.freeze([0, 0, null, 0, 3, null, 2, 0, 4, 4, null, 3, 2, null, 6, 0]),
    arpPattern: Object.freeze([0, 3, 4, 6, 4, 3, null, 2, 0, 4, 5, 6, 4, 2, 1, null]),
    kickSteps: Object.freeze([1, 0, 0.6, 0, 0.85, 0, 0.7, 0, 1, 0, 0.65, 0, 0.9, 0, 0.75, 0.5]),
    snareSteps: Object.freeze([0, 0, 0, 0, 0.9, 0, 0, 0.5, 0, 0, 0, 0.45, 0.9, 0, 0.5, 0]),
    hatSteps: Object.freeze([0.5, 0.35, 0.55, 0.35, 0.5, 0.35, 0.55, 0.35, 0.5, 0.35, 0.55, 0.35, 0.5, 0.4, 0.6, 0.45]),
    tensionHatSteps: Object.freeze([0.65, 0.5, 0.7, 0.55, 0.65, 0.5, 0.7, 0.6, 0.65, 0.5, 0.7, 0.55, 0.7, 0.6, 0.75, 0.65]),
    percTone: Object.freeze({ kickFreq: 102, kickEnd: 34, snareFreq: 1550, hatFreq: 6000 }),
  }),
  act8: Object.freeze({
    id: 'act8',
    name: 'Eclipse Gate Requiem',
    bpm: 118,
    rootMidi: 35, // B1
    scale: Object.freeze([0, 1, 3, 5, 6, 8, 10]), // B Locrian
    bassWave: 'sawtooth',
    bassFilterHz: 520,
    padWave: 'sawtooth',
    arpWave: 'sawtooth',
    baseFilterHz: 1700,
    tensionFilterHz: 2800,
    isAmbient: false,
    bassPattern: Object.freeze([0, null, 0, 1, 0, null, 4, 3, 0, null, 1, 4, 5, null, 4, 1]),
    arpPattern: Object.freeze([0, 4, 3, 6, 4, 1, 3, 0, 4, 5, 6, 4, 3, 1, 4, 6]),
    kickSteps: Object.freeze([1, 0, 0.65, 0, 0.9, 0, 0.65, 0.5, 1, 0, 0.7, 0, 0.95, 0, 0.7, 0.6]),
    snareSteps: Object.freeze([0, 0, 0, 0.45, 0.9, 0, 0, 0.5, 0, 0, 0.45, 0, 0.95, 0, 0.55, 0.45]),
    hatSteps: Object.freeze([0.5, 0.4, 0.6, 0.4, 0.5, 0.4, 0.6, 0.45, 0.5, 0.4, 0.6, 0.4, 0.55, 0.45, 0.65, 0.5]),
    tensionHatSteps: Object.freeze([0.7, 0.55, 0.75, 0.6, 0.7, 0.55, 0.75, 0.65, 0.7, 0.55, 0.75, 0.6, 0.75, 0.65, 0.8, 0.7]),
    percTone: Object.freeze({ kickFreq: 96, kickEnd: 32, snareFreq: 1800, hatFreq: 7600 }),
  }),
});

/* Ascending pitch & harmonic richness profiles for Loot Drop rarities */
export const LOOT_RARITY_PROFILES = Object.freeze({
  common: Object.freeze({
    notes: Object.freeze([392, 440]),
    stepSec: 0.065,
    duration: 0.14,
    wave: 'triangle',
    gain: 0.13,
    shimmer: false,
    sparkleNoise: false,
    vibrate: 10,
  }),
  uncommon: Object.freeze({
    notes: Object.freeze([440, 554.37]),
    stepSec: 0.065,
    duration: 0.16,
    wave: 'triangle',
    gain: 0.14,
    shimmer: false,
    sparkleNoise: false,
    vibrate: [12, 16],
  }),
  rare: Object.freeze({
    notes: Object.freeze([523.25, 659.25, 783.99]),
    stepSec: 0.06,
    duration: 0.2,
    wave: 'triangle',
    gain: 0.15,
    shimmer: true,
    sparkleNoise: false,
    vibrate: [14, 16, 18],
  }),
  epic: Object.freeze({
    notes: Object.freeze([587.33, 739.99, 880, 1174.66]),
    stepSec: 0.058,
    duration: 0.24,
    wave: 'triangle',
    gain: 0.16,
    shimmer: true,
    sparkleNoise: true,
    vibrate: [16, 18, 22],
  }),
  legendary: Object.freeze({
    notes: Object.freeze([659.25, 830.61, 987.77, 1318.51, 1661.22]),
    stepSec: 0.055,
    duration: 0.3,
    wave: 'triangle',
    gain: 0.18,
    shimmer: true,
    sparkleNoise: true,
    vibrate: [20, 18, 20, 26],
  }),
  perfectLegendary: Object.freeze({
    notes: Object.freeze([783.99, 987.77, 1174.66, 1567.98, 1975.53, 2349.32]),
    stepSec: 0.052,
    duration: 0.36,
    wave: 'triangle',
    gain: 0.2,
    shimmer: true,
    sparkleNoise: true,
    vibrate: [24, 16, 24, 16, 36],
  }),
});

/* --- Module state --------------------------------------------------------- */
const initialPrefs = loadAudioPreferences();
let sfxMuted = Boolean(initialPrefs.sfxMuted);
let musicMuted = Boolean(initialPrefs.musicMuted);

let audioGraph = null;
let noiseBufferCache = null;

let musicContext = {
  locationId: null,
  isMiniBoss: false,
  isActBoss: false,
  isLowHp: false,
  isPaused: false,
};
let activeTrackId = null;
let musicTensionLevel = 0;
let musicTimerId = null;
let musicStepIndex = 0;

let lastLowHpPulseAt = -Infinity;

/* --- Web Audio graph & bus routing --------------------------------------- */
function safeSetParam(param, value, time) {
  if (!param) return;
  if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(value, time);
  }
}

function safeRampParam(param, value, time, mode = 'exponential') {
  if (!param) return;
  if (mode === 'linear' && typeof param.linearRampToValueAtTime === 'function') {
    param.linearRampToValueAtTime(value, time);
  } else if (typeof param.exponentialRampToValueAtTime === 'function') {
    param.exponentialRampToValueAtTime(Math.max(MIN_RAMP_VALUE, value), time);
  } else if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(value, time);
  }
}

function getMusicTargetGain(trackId, tensionLevel, isPaused) {
  if (musicMuted) return 0;
  if (isPaused) return MUSIC_GAIN_PAUSED;
  if (trackId === CITY_ID) return MUSIC_GAIN_CITY;
  return tensionLevel > 0 ? MUSIC_GAIN_TENSION : MUSIC_GAIN_NORMAL;
}

function getMusicTargetFilterHz(profile, tensionLevel, isPaused) {
  if (isPaused) return MUSIC_FILTER_PAUSED_HZ;
  if (profile.isAmbient || tensionLevel <= 0) return profile.baseFilterHz;
  if (tensionLevel >= 2) return profile.tensionFilterHz + 300;
  return profile.tensionFilterHz;
}

function applyBusGainsAndFilter() {
  if (!audioGraph) return;
  const { ctx, sfxGain, musicGain, musicFilter } = audioGraph;
  const now = ctx.currentTime || 0;
  const profile = MUSIC_PROFILES[activeTrackId] || MUSIC_PROFILES[CITY_ID];
  const targetMusicGain = getMusicTargetGain(profile.id, musicTensionLevel, musicContext.isPaused);
  const targetFilterHz = getMusicTargetFilterHz(profile, musicTensionLevel, musicContext.isPaused);

  try {
    safeSetParam(sfxGain.gain, sfxMuted ? 0 : SFX_BUS_GAIN, now);
    safeSetParam(musicGain.gain, targetMusicGain, now);
    if (musicFilter) {
      safeSetParam(musicFilter.frequency, targetFilterHz, now);
      safeSetParam(musicFilter.Q, musicTensionLevel >= 2 && !musicContext.isPaused ? 2.1 : 1.0, now);
    }
  } catch {
    // Ignore AudioParam update failures
  }
}

function ensureAudioGraph({ resume = true } = {}) {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;

  if (!audioGraph) {
    try {
      const ctx = new Ctx();
      const now = ctx.currentTime || 0;
      const masterGain = ctx.createGain();
      const sfxGain = ctx.createGain();
      const musicGain = ctx.createGain();

      safeSetParam(masterGain.gain, MASTER_GAIN, now);
      safeSetParam(sfxGain.gain, sfxMuted ? 0 : SFX_BUS_GAIN, now);
      safeSetParam(musicGain.gain, musicMuted ? 0 : MUSIC_GAIN_NORMAL, now);

      let masterOut = ctx.destination;
      let limiter = null;
      if (typeof ctx.createDynamicsCompressor === 'function') {
        limiter = ctx.createDynamicsCompressor();
        safeSetParam(limiter.threshold, -10, now);
        safeSetParam(limiter.knee, 14, now);
        safeSetParam(limiter.ratio, 6, now);
        safeSetParam(limiter.attack, 0.004, now);
        safeSetParam(limiter.release, 0.14, now);
        limiter.connect(ctx.destination);
        masterOut = limiter;
      }

      masterGain.connect(masterOut);
      sfxGain.connect(masterGain);

      let musicFilter = null;
      let musicInput = musicGain;
      if (typeof ctx.createBiquadFilter === 'function') {
        musicFilter = ctx.createBiquadFilter();
        musicFilter.type = 'lowpass';
        safeSetParam(musicFilter.frequency, MUSIC_PROFILES[CITY_ID].baseFilterHz, now);
        safeSetParam(musicFilter.Q, 1.0, now);
        musicFilter.connect(musicGain);
        musicInput = musicFilter;
      }
      musicGain.connect(masterGain);

      audioGraph = {
        ctx,
        masterGain,
        sfxGain,
        musicGain,
        musicFilter,
        musicInput,
        limiter,
      };
      noiseBufferCache = null;
    } catch {
      return null;
    }
  }

  if (resume && audioGraph.ctx.state === 'suspended' && typeof audioGraph.ctx.resume === 'function') {
    Promise.resolve(audioGraph.ctx.resume()).catch(() => {});
  }

  return audioGraph;
}

function getNoiseBuffer(ctx) {
  if (noiseBufferCache) return noiseBufferCache;
  if (typeof ctx.createBuffer !== 'function') return null;
  try {
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.max(256, Math.min(sampleRate, 44100));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    // Deterministic-friendly fast LCG noise so it never depends on crypto and stays lightweight
    let seed = 0x51a7c3;
    for (let i = 0; i < length; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      data[i] = (seed / 0x80000000) - 1;
    }
    noiseBufferCache = buffer;
    return buffer;
  } catch {
    return null;
  }
}

/* --- Core Synthesis Primitives ------------------------------------------- */
function scheduleTone(graph, dest, {
  freq,
  endFreq,
  startOffset = 0,
  duration = 0.12,
  type = 'triangle',
  gain = 0.14,
  attack = 0.004,
  detune = 0,
  filterType = null,
  filterFreq = 1800,
  filterEndFreq = null,
  filterQ = 1,
}) {
  const { ctx } = graph;
  try {
    const t0 = (ctx.currentTime || 0) + Math.max(0, startOffset);
    const dur = Math.max(0.015, duration);
    const t1 = t0 + dur;
    const atk = Math.min(dur * 0.45, Math.max(0.002, attack));

    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    safeSetParam(osc.frequency, Math.max(20, freq), t0);
    if (endFreq && endFreq > 0) {
      safeRampParam(osc.frequency, Math.max(20, endFreq), t1, 'exponential');
    }
    if (detune && osc.detune) {
      safeSetParam(osc.detune, detune, t0);
    }

    safeSetParam(amp.gain, MIN_RAMP_VALUE, t0);
    safeRampParam(amp.gain, Math.max(MIN_RAMP_VALUE, gain), t0 + atk, 'linear');
    safeRampParam(amp.gain, MIN_RAMP_VALUE, t1, 'exponential');

    if (filterType && typeof ctx.createBiquadFilter === 'function') {
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      safeSetParam(filter.frequency, Math.max(40, filterFreq), t0);
      if (filterEndFreq && filterEndFreq > 0) {
        safeRampParam(filter.frequency, Math.max(40, filterEndFreq), t1, 'exponential');
      }
      safeSetParam(filter.Q, filterQ, t0);
      osc.connect(filter);
      filter.connect(amp);
    } else {
      osc.connect(amp);
    }

    amp.connect(dest);
    osc.start(t0);
    osc.stop(t1 + 0.01);
  } catch {
    // Ignore Web Audio errors
  }
}

function scheduleNoise(graph, dest, {
  startOffset = 0,
  duration = 0.07,
  gain = 0.1,
  attack = 0.003,
  filterType = 'bandpass',
  filterFreq = 2400,
  filterEndFreq = null,
  filterQ = 1.2,
}) {
  const { ctx } = graph;
  if (typeof ctx.createBufferSource !== 'function') return;
  const buffer = getNoiseBuffer(ctx);
  if (!buffer) return;

  try {
    const t0 = (ctx.currentTime || 0) + Math.max(0, startOffset);
    const dur = Math.max(0.015, duration);
    const t1 = t0 + dur;
    const atk = Math.min(dur * 0.4, Math.max(0.002, attack));

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const amp = ctx.createGain();
    safeSetParam(amp.gain, MIN_RAMP_VALUE, t0);
    safeRampParam(amp.gain, Math.max(MIN_RAMP_VALUE, gain), t0 + atk, 'linear');
    safeRampParam(amp.gain, MIN_RAMP_VALUE, t1, 'exponential');

    if (typeof ctx.createBiquadFilter === 'function') {
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      safeSetParam(filter.frequency, Math.max(40, filterFreq), t0);
      if (filterEndFreq && filterEndFreq > 0) {
        safeRampParam(filter.frequency, Math.max(40, filterEndFreq), t1, 'exponential');
      }
      safeSetParam(filter.Q, filterQ, t0);
      src.connect(filter);
      filter.connect(amp);
    } else {
      src.connect(amp);
    }

    amp.connect(dest);
    src.start(t0);
    src.stop(t1 + 0.01);
  } catch {
    // Ignore noise playback errors
  }
}

function getSfxGraph() {
  if (sfxMuted) return null;
  const graph = ensureAudioGraph({ resume: true });
  if (!graph) return null;
  applyBusGainsAndFilter();
  return graph;
}

/* --- Public Preference & Bus Controls ------------------------------------ */
export function getAudioPreferences() {
  return { sfxMuted, musicMuted };
}

export function isSfxMuted() {
  return sfxMuted;
}

export function isMusicMuted() {
  return musicMuted;
}

export function setSfxMuted(nextMuted) {
  sfxMuted = Boolean(nextMuted);
  saveAudioPreferences({ sfxMuted, musicMuted });
  applyBusGainsAndFilter();
}

export function setMusicMuted(nextMuted) {
  const prev = musicMuted;
  musicMuted = Boolean(nextMuted);
  saveAudioPreferences({ sfxMuted, musicMuted });
  applyBusGainsAndFilter();

  if (musicMuted) {
    stopMusicScheduler();
  } else if (prev && musicContext.locationId) {
    ensureAudioGraph({ resume: true });
    startMusicSchedulerFor(activeTrackId || resolveTrackId(musicContext.locationId));
  }
}

/* Legacy/master helpers retained for backwards compatibility */
export function setAudioMuted(nextMuted) {
  const flag = Boolean(nextMuted);
  sfxMuted = flag;
  musicMuted = flag;
  saveAudioPreferences({ sfxMuted, musicMuted });
  applyBusGainsAndFilter();
  if (flag) {
    stopMusicScheduler();
  } else if (musicContext.locationId) {
    ensureAudioGraph({ resume: true });
    startMusicSchedulerFor(activeTrackId || resolveTrackId(musicContext.locationId));
  }
}

export function isAudioMuted() {
  return sfxMuted && musicMuted;
}

export function unlockAudio() {
  const graph = ensureAudioGraph({ resume: true });
  if (!graph) return false;
  applyBusGainsAndFilter();
  if (!musicMuted && musicContext.locationId && musicTimerId === null) {
    startMusicSchedulerFor(activeTrackId || resolveTrackId(musicContext.locationId));
  }
  return true;
}

/* --- Procedural Non-Synced Per-Act Groove Engine ------------------------- */
function resolveTrackId(locationId) {
  if (locationId && MUSIC_PROFILES[locationId]) {
    return locationId;
  }
  return CITY_ID;
}

export function computeMusicTension({
  locationId = CITY_ID,
  isMiniBoss = false,
  isActBoss = false,
  isLowHp = false,
} = {}) {
  if (resolveTrackId(locationId) === CITY_ID) return 0;
  if (isActBoss || (isMiniBoss && isLowHp)) return 2;
  if (isMiniBoss || isLowHp) return 1;
  return 0;
}

function stopMusicScheduler() {
  if (musicTimerId !== null) {
    clearInterval(musicTimerId);
    musicTimerId = null;
  }
}

function scheduleMusicStep() {
  if (musicMuted || !activeTrackId) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  const graph = ensureAudioGraph({ resume: false });
  if (!graph) return;
  if (graph.ctx.state === 'suspended') return;

  const profile = MUSIC_PROFILES[activeTrackId] || MUSIC_PROFILES[CITY_ID];
  const step = musicStepIndex % 16;
  const stepSec = 60 / profile.bpm / 4;
  const dest = graph.musicInput;
  const tension = profile.isAmbient ? 0 : musicTensionLevel;
  const lookahead = 0.02;

  // Ambient sanctuary pad or rhythmic combat pad on bar boundaries
  if (step === 0 || (profile.isAmbient && step === 8)) {
    const padDegree = step === 0 ? 0 : 3;
    const padFreq = scaleFreq(profile, padDegree, profile.isAmbient ? 0 : 1);
    scheduleTone(graph, dest, {
      freq: padFreq,
      startOffset: lookahead,
      duration: stepSec * (profile.isAmbient ? 8.2 : 6.8),
      type: profile.padWave,
      gain: profile.isAmbient ? 0.11 : 0.065,
      attack: 0.12,
      filterType: 'lowpass',
      filterFreq: profile.isAmbient ? 750 : 980,
    });
  }

  // Bass groove voice
  const bassDeg = profile.bassPattern[step];
  if (bassDeg !== null && bassDeg !== undefined) {
    scheduleTone(graph, dest, {
      freq: scaleFreq(profile, bassDeg, 0),
      startOffset: lookahead,
      duration: stepSec * (profile.isAmbient ? 4.5 : 1.75),
      type: profile.bassWave,
      gain: profile.isAmbient ? 0.12 : 0.17,
      attack: profile.isAmbient ? 0.08 : 0.008,
      filterType: 'lowpass',
      filterFreq: profile.bassFilterHz + tension * 120,
      filterQ: 1.4,
    });
  }

  // Melodic / arpeggio motif voice
  const arpDeg = profile.arpPattern[step];
  if (arpDeg !== null && arpDeg !== undefined) {
    scheduleTone(graph, dest, {
      freq: scaleFreq(profile, arpDeg, profile.isAmbient ? 1 : 2),
      startOffset: lookahead,
      duration: stepSec * (profile.isAmbient ? 3.2 : 1.35),
      type: profile.arpWave,
      gain: profile.isAmbient ? 0.095 : 0.085,
      attack: 0.01,
      filterType: 'lowpass',
      filterFreq: profile.baseFilterHz,
    });
  }

  // Kick drum voice
  const kickVel = profile.kickSteps[step] || 0;
  if (kickVel > 0) {
    scheduleTone(graph, dest, {
      freq: profile.percTone.kickFreq,
      endFreq: profile.percTone.kickEnd,
      startOffset: lookahead,
      duration: 0.11,
      type: 'sine',
      gain: 0.22 * kickVel,
      attack: 0.003,
    });
  }

  // Snare / rim / anvil percussion voice
  const snareVel = profile.snareSteps[step] || 0;
  if (snareVel > 0) {
    scheduleNoise(graph, dest, {
      startOffset: lookahead,
      duration: 0.065,
      gain: 0.09 * snareVel,
      filterType: 'bandpass',
      filterFreq: profile.percTone.snareFreq,
      filterQ: 1.5,
    });
  }

  // Hi-hat / shaker voice (switches to faster tension pulse when Mini-Boss / Boss / Low HP)
  const hatVel = tension >= 1
    ? (profile.tensionHatSteps[step] || 0)
    : (profile.hatSteps[step] || 0);
  if (hatVel > 0) {
    scheduleNoise(graph, dest, {
      startOffset: lookahead,
      duration: tension >= 1 ? 0.032 : 0.04,
      gain: (tension >= 1 ? 0.068 : 0.045) * hatVel,
      filterType: 'highpass',
      filterFreq: profile.percTone.hatFreq,
      filterQ: 0.9,
    });
  }

  // High-tension layer (Act Boss 10/10 or Mini-Boss + Low HP): adds driving 8th-note sub-pulse + tension fifth shimmer
  if (tension >= 2 && step % 2 === 0) {
    scheduleTone(graph, dest, {
      freq: scaleFreq(profile, 0, 1),
      startOffset: lookahead,
      duration: stepSec * 0.95,
      type: 'sawtooth',
      gain: 0.065,
      attack: 0.005,
      filterType: 'lowpass',
      filterFreq: 840,
    });
  }
  if (tension >= 1 && step % 8 === 0) {
    scheduleTone(graph, dest, {
      freq: scaleFreq(profile, 4, 2),
      startOffset: lookahead,
      duration: stepSec * 3.5,
      type: 'sine',
      gain: tension >= 2 ? 0.06 : 0.04,
      attack: 0.06,
      detune: tension >= 2 ? 7 : 0,
    });
  }

  musicStepIndex = (musicStepIndex + 1) % 16;
}

function startMusicSchedulerFor(trackId) {
  stopMusicScheduler();
  activeTrackId = resolveTrackId(trackId);
  if (musicMuted) return;

  const profile = MUSIC_PROFILES[activeTrackId];
  const stepMs = Math.max(70, Math.round((60 / profile.bpm / 4) * 1000));
  applyBusGainsAndFilter();
  scheduleMusicStep();
  musicTimerId = setInterval(scheduleMusicStep, stepMs);
}

export function updateMusicContext({
  locationId = CITY_ID,
  isMiniBoss = false,
  isActBoss = false,
  isLowHp = false,
  isPaused = false,
} = {}) {
  const nextTrackId = resolveTrackId(locationId);
  const nextTension = computeMusicTension({
    locationId: nextTrackId,
    isMiniBoss,
    isActBoss,
    isLowHp,
  });

  const trackChanged = activeTrackId !== nextTrackId;
  musicContext = {
    locationId: nextTrackId,
    isMiniBoss: Boolean(isMiniBoss),
    isActBoss: Boolean(isActBoss),
    isLowHp: Boolean(isLowHp),
    isPaused: Boolean(isPaused),
  };
  musicTensionLevel = nextTension;

  if (trackChanged) {
    musicStepIndex = 0;
  }

  if (musicMuted) {
    activeTrackId = nextTrackId;
    stopMusicScheduler();
    applyBusGainsAndFilter();
    return getMusicState();
  }

  const graph = ensureAudioGraph({ resume: false });
  if (!graph) {
    activeTrackId = nextTrackId;
    return getMusicState();
  }
  if (trackChanged || musicTimerId === null) {
    startMusicSchedulerFor(nextTrackId);
  } else {
    applyBusGainsAndFilter();
  }

  return getMusicState();
}

export function stopMusic() {
  stopMusicScheduler();
  activeTrackId = null;
  musicStepIndex = 0;
  musicTensionLevel = 0;
  musicContext = {
    locationId: null,
    isMiniBoss: false,
    isActBoss: false,
    isLowHp: false,
    isPaused: false,
  };
}

export function getMusicState() {
  return {
    trackId: activeTrackId,
    tensionLevel: musicTensionLevel,
    isMiniBoss: musicContext.isMiniBoss,
    isActBoss: musicContext.isActBoss,
    isLowHp: musicContext.isLowHp,
    isPaused: musicContext.isPaused,
    isPlaying: musicTimerId !== null,
    stepIndex: musicStepIndex,
    sfxMuted,
    musicMuted,
  };
}

/* --- Mobile Haptics ------------------------------------------------------ */
export function vibrate(pattern) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore vibration errors on unsupported platforms
    }
  }
}

/* --- Combat & Lore Procedural SFX ---------------------------------------- */

/* Vanguard Heavy Charge: rising whoosh on hold start */
export function playChargeStartFeedback() {
  const graph = getSfxGraph();
  if (!graph) return;
  scheduleNoise(graph, graph.sfxGain, {
    duration: 0.22,
    gain: 0.11,
    attack: 0.04,
    filterType: 'bandpass',
    filterFreq: 340,
    filterEndFreq: 1450,
    filterQ: 2.0,
  });
  scheduleTone(graph, graph.sfxGain, {
    freq: 155,
    endFreq: 330,
    duration: 0.22,
    type: 'triangle',
    gain: 0.11,
    attack: 0.03,
  });
}

/* Vanguard Heavy Charge: ready lock chime when threshold reached */
export function playChargeReadyFeedback() {
  const graph = getSfxGraph();
  if (graph) {
    scheduleTone(graph, graph.sfxGain, {
      freq: 380,
      endFreq: 760,
      duration: 0.11,
      type: 'triangle',
      gain: 0.15,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 1140,
      endFreq: 1320,
      startOffset: 0.04,
      duration: 0.09,
      type: 'sine',
      gain: 0.11,
    });
  }
  vibrate(14);
}

/* Vanguard Heavy Strike release slam */
export function playHeavyHitFeedback(tier, isCrit) {
  const graph = getSfxGraph();
  if (graph) {
    // Deep heavy slam sub-drop
    scheduleTone(graph, graph.sfxGain, {
      freq: 165,
      endFreq: 44,
      duration: 0.22,
      type: 'sine',
      gain: 0.28,
      attack: 0.003,
    });
    // Low blunt impact crack
    scheduleNoise(graph, graph.sfxGain, {
      duration: 0.14,
      gain: 0.22,
      filterType: 'lowpass',
      filterFreq: 780,
      filterEndFreq: 160,
      filterQ: 1.1,
    });
    // Steel breaker surge
    scheduleTone(graph, graph.sfxGain, {
      freq: tier === 'perfect' ? 280 : 220,
      endFreq: isCrit ? 960 : 660,
      duration: 0.23,
      type: 'sawtooth',
      gain: 0.16,
      filterType: 'lowpass',
      filterFreq: 2400,
    });
  }
  vibrate(tier === 'perfect' ? [26, 18, 38] : [22, 16, 30]);
}

/* Duelist Double-Beat FOLLOW-UP spawn: rising dual chime */
export function playFollowupSpawnFeedback() {
  const graph = getSfxGraph();
  if (!graph) return;
  scheduleTone(graph, graph.sfxGain, {
    freq: 784,
    endFreq: 880,
    startOffset: 0,
    duration: 0.075,
    type: 'sine',
    gain: 0.14,
  });
  scheduleTone(graph, graph.sfxGain, {
    freq: 1174.66,
    endFreq: 1318.51,
    startOffset: 0.055,
    duration: 0.1,
    type: 'triangle',
    gain: 0.16,
  });
}

/* Hero Sword Strike (bright metallic blade slash — distinct from enemy dull thud) */
export function playHitFeedback(tier, isCrit, { isHeavy = false, isFollowup = false } = {}) {
  if (isHeavy) {
    playHeavyHitFeedback(tier, isCrit);
    return;
  }

  const graph = getSfxGraph();
  if (isFollowup) {
    if (graph) {
      scheduleNoise(graph, graph.sfxGain, {
        duration: 0.055,
        gain: 0.15,
        filterType: 'bandpass',
        filterFreq: 3200,
        filterEndFreq: 5600,
        filterQ: 1.6,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: 880,
        endFreq: isCrit ? 1560 : 1320,
        duration: 0.12,
        type: 'triangle',
        gain: 0.17,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: 1318.51,
        endFreq: 1760,
        startOffset: 0.035,
        duration: 0.1,
        type: 'sine',
        gain: 0.12,
      });
    }
    vibrate([12, 14, 20]);
    return;
  }

  if (tier === 'perfect') {
    if (graph) {
      // Crisp bright steel slash + golden harmonic ring
      scheduleNoise(graph, graph.sfxGain, {
        duration: 0.07,
        gain: 0.16,
        filterType: 'bandpass',
        filterFreq: 2800,
        filterEndFreq: 5400,
        filterQ: 1.5,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: isCrit ? 880 : 660,
        endFreq: isCrit ? 1320 : 990,
        duration: 0.15,
        type: 'triangle',
        gain: 0.17,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: isCrit ? 1318.51 : 987.77,
        endFreq: isCrit ? 1760 : 1318.51,
        startOffset: 0.025,
        duration: 0.14,
        type: 'sine',
        gain: 0.12,
      });
    }
    vibrate(isCrit ? [18, 22, 32] : [14, 18, 22]);
  } else if (tier === 'counter') {
    if (graph) {
      scheduleNoise(graph, graph.sfxGain, {
        duration: 0.065,
        gain: 0.15,
        filterType: 'bandpass',
        filterFreq: 2600,
        filterEndFreq: 4800,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: 520,
        endFreq: 1040,
        duration: 0.16,
        type: 'sine',
        gain: 0.18,
      });
    }
    vibrate([15, 15, 25]);
  } else {
    // Good sword strike: clean metallic slash + crisp steel ring
    if (graph) {
      scheduleNoise(graph, graph.sfxGain, {
        duration: 0.06,
        gain: isCrit ? 0.16 : 0.13,
        filterType: 'bandpass',
        filterFreq: 2200,
        filterEndFreq: 4000,
        filterQ: 1.4,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: isCrit ? 620 : 490,
        endFreq: isCrit ? 980 : 720,
        duration: 0.1,
        type: 'triangle',
        gain: isCrit ? 0.15 : 0.11,
      });
      if (isCrit) {
        scheduleTone(graph, graph.sfxGain, {
          freq: 1046.5,
          endFreq: 1396.91,
          startOffset: 0.02,
          duration: 0.11,
          type: 'sine',
          gain: 0.11,
        });
      }
    }
    vibrate(isCrit ? [15, 15] : 10);
  }
}

/* Enemy hit landing on Hero: dull/heavy low-end thud (clearly distinct from hero slash) */
export function playEnemyHitFeedback(isCritOrHeavy = false, { blockedByShield = false } = {}) {
  const graph = getSfxGraph();
  if (graph) {
    // Low blunt punch
    scheduleTone(graph, graph.sfxGain, {
      freq: isCritOrHeavy ? 108 : 130,
      endFreq: isCritOrHeavy ? 32 : 44,
      duration: isCritOrHeavy ? 0.2 : 0.14,
      type: 'sine',
      gain: isCritOrHeavy ? 0.3 : 0.23,
      attack: 0.003,
    });
    // Dull lowpass impact noise
    scheduleNoise(graph, graph.sfxGain, {
      duration: isCritOrHeavy ? 0.12 : 0.085,
      gain: isCritOrHeavy ? 0.2 : 0.14,
      filterType: 'lowpass',
      filterFreq: isCritOrHeavy ? 420 : 340,
      filterEndFreq: 120,
      filterQ: 0.9,
    });
    if (blockedByShield) {
      // Muted iron-shield buckler thump
      scheduleTone(graph, graph.sfxGain, {
        freq: 250,
        endFreq: 165,
        duration: 0.1,
        type: 'triangle',
        gain: 0.13,
      });
    }
  }
  vibrate(isCritOrHeavy ? 28 : 14);
}

/* Active Parry: Normal chime vs Tight (shrunken) higher/sharper crystalline chime */
export function playParryFeedback(isCritOrHeavy = false, { isTight = false } = {}) {
  const graph = getSfxGraph();
  if (graph) {
    const baseFreq = isTight ? 880 : 587.33;
    const midFreq = isTight ? 1318.51 : 880;
    const peakFreq = isTight
      ? (isCritOrHeavy ? 2093 : 1760)
      : (isCritOrHeavy ? 1479.98 : 1174.66);

    scheduleNoise(graph, graph.sfxGain, {
      duration: isTight ? 0.05 : 0.06,
      gain: isTight ? 0.16 : 0.13,
      filterType: 'bandpass',
      filterFreq: isTight ? 3600 : 2500,
      filterEndFreq: isTight ? 6200 : 4200,
      filterQ: isTight ? 2.6 : 1.6,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: baseFreq,
      endFreq: midFreq,
      startOffset: 0,
      duration: 0.13,
      type: 'triangle',
      gain: 0.2,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: midFreq,
      endFreq: peakFreq,
      startOffset: 0.035,
      duration: isTight ? 0.17 : 0.15,
      type: 'sine',
      gain: isTight ? 0.19 : 0.15,
    });
    if (isTight) {
      // Sharp crystalline overtone unique to Tight Parry
      scheduleTone(graph, graph.sfxGain, {
        freq: 2637.02,
        endFreq: 2093,
        startOffset: 0.02,
        duration: 0.12,
        type: 'sine',
        gain: 0.09,
      });
    }
  }
  vibrate(isCritOrHeavy ? [18, 18, 30] : (isTight ? [14, 12, 26] : [16, 16, 24]));
}

/* Parry Lockout / early tap muted clack */
export function playParryWhiffFeedback({ isLockoutTap = false } = {}) {
  const graph = getSfxGraph();
  if (graph) {
    scheduleNoise(graph, graph.sfxGain, {
      duration: isLockoutTap ? 0.03 : 0.045,
      gain: isLockoutTap ? 0.08 : 0.12,
      filterType: 'bandpass',
      filterFreq: 640,
      filterEndFreq: 280,
      filterQ: 2.2,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: isLockoutTap ? 175 : 220,
      endFreq: 105,
      duration: isLockoutTap ? 0.055 : 0.085,
      type: 'triangle',
      gain: isLockoutTap ? 0.08 : 0.11,
      filterType: 'lowpass',
      filterFreq: 520,
    });
  }
  vibrate(isLockoutTap ? 8 : 18);
}

/* Combo Aegis charged (at 50 consecutive hits) */
export function playShieldChargedFeedback() {
  const graph = getSfxGraph();
  if (graph) {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      scheduleTone(graph, graph.sfxGain, {
        freq,
        startOffset: idx * 0.055,
        duration: 0.24,
        type: idx === notes.length - 1 ? 'sine' : 'triangle',
        gain: 0.15,
      });
    });
  }
  vibrate([12, 20, 12, 20, 24]);
}

/* Combo Aegis absorbed a miss or unparried Normal hit */
export function playAegisSavedFeedback() {
  const graph = getSfxGraph();
  if (graph) {
    scheduleTone(graph, graph.sfxGain, {
      freq: 587.33,
      endFreq: 880,
      duration: 0.18,
      type: 'sine',
      gain: 0.18,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 1174.66,
      endFreq: 1479.98,
      startOffset: 0.045,
      duration: 0.2,
      type: 'triangle',
      gain: 0.13,
    });
    scheduleNoise(graph, graph.sfxGain, {
      duration: 0.08,
      gain: 0.08,
      filterType: 'highpass',
      filterFreq: 3800,
    });
  }
  vibrate([15, 25, 15, 25]);
}

/* Combo Aegis shattered/consumed on missed Tight Parry */
export function playAegisShatteredFeedback() {
  const graph = getSfxGraph();
  if (graph) {
    scheduleNoise(graph, graph.sfxGain, {
      duration: 0.11,
      gain: 0.16,
      filterType: 'bandpass',
      filterFreq: 3200,
      filterEndFreq: 900,
      filterQ: 1.8,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 820,
      endFreq: 310,
      duration: 0.2,
      type: 'triangle',
      gain: 0.17,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 1240,
      endFreq: 480,
      startOffset: 0.03,
      duration: 0.18,
      type: 'sine',
      gain: 0.12,
    });
  }
  vibrate([20, 18, 28]);
}

/* Miss feedback (delegates Aegis save when shielded) */
export function playMissFeedback(shielded = false) {
  if (shielded) {
    playAegisSavedFeedback();
    return;
  }
  const graph = getSfxGraph();
  if (graph) {
    scheduleTone(graph, graph.sfxGain, {
      freq: 185,
      endFreq: 92,
      duration: 0.14,
      type: 'sawtooth',
      gain: 0.11,
      filterType: 'lowpass',
      filterFreq: 680,
    });
  }
  vibrate(32);
}

/* Legacy evade helper */
export function playEvadeFeedback() {
  const graph = getSfxGraph();
  if (graph) {
    scheduleTone(graph, graph.sfxGain, {
      freq: 440,
      endFreq: 700,
      duration: 0.11,
      type: 'sine',
      gain: 0.12,
    });
  }
  vibrate(12);
}

/* Enemy Armor Shield break shatter */
export function playShieldShatterFeedback() {
  const graph = getSfxGraph();
  if (graph) {
    scheduleNoise(graph, graph.sfxGain, {
      startOffset: 0,
      duration: 0.09,
      gain: 0.22,
      filterType: 'bandpass',
      filterFreq: 3600,
      filterEndFreq: 1200,
      filterQ: 1.5,
    });
    scheduleNoise(graph, graph.sfxGain, {
      startOffset: 0.045,
      duration: 0.11,
      gain: 0.16,
      filterType: 'highpass',
      filterFreq: 4600,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 960,
      endFreq: 240,
      duration: 0.22,
      type: 'sawtooth',
      gain: 0.17,
      filterType: 'lowpass',
      filterFreq: 2400,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 1480,
      endFreq: 1975,
      startOffset: 0.05,
      duration: 0.13,
      type: 'triangle',
      gain: 0.11,
    });
  }
  vibrate([22, 14, 28]);
}

/* Enrager / Boss Phase 2 telegraph roar */
export function playEnrageFeedback() {
  const graph = getSfxGraph();
  if (graph) {
    scheduleTone(graph, graph.sfxGain, {
      freq: 145,
      endFreq: 360,
      duration: 0.3,
      type: 'sawtooth',
      gain: 0.17,
      filterType: 'lowpass',
      filterFreq: 950,
      filterEndFreq: 2200,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 110,
      endFreq: 82,
      duration: 0.32,
      type: 'triangle',
      gain: 0.16,
    });
  }
  vibrate([20, 20, 20]);
}

/* Caster / Disruptor starts channeling Hex */
export function playCasterCastFeedback() {
  const graph = getSfxGraph();
  if (!graph) return;
  scheduleTone(graph, graph.sfxGain, {
    freq: 340,
    endFreq: 540,
    duration: 0.18,
    type: 'sine',
    gain: 0.12,
  });
  scheduleTone(graph, graph.sfxGain, {
    freq: 510,
    endFreq: 455,
    startOffset: 0.11,
    duration: 0.16,
    type: 'triangle',
    gain: 0.1,
    detune: 14,
  });
}

/* Caster Hex landed vs Interrupted dispell */
export function playDisruptionFeedback(interrupted = false) {
  const graph = getSfxGraph();
  if (!graph) return;
  if (interrupted) {
    scheduleTone(graph, graph.sfxGain, {
      freq: 660,
      endFreq: 990,
      duration: 0.12,
      type: 'triangle',
      gain: 0.16,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 990,
      endFreq: 1380,
      startOffset: 0.055,
      duration: 0.14,
      type: 'sine',
      gain: 0.15,
    });
  } else {
    scheduleTone(graph, graph.sfxGain, {
      freq: 500,
      endFreq: 210,
      duration: 0.24,
      type: 'sine',
      gain: 0.15,
      detune: -18,
    });
    scheduleNoise(graph, graph.sfxGain, {
      duration: 0.14,
      gain: 0.09,
      filterType: 'bandpass',
      filterFreq: 1400,
      filterEndFreq: 480,
      filterQ: 2.2,
    });
  }
}

/* Counter-Stance enemy telegraph ('warn' blade draw vs 'active' reflective ward) */
export function playCounterStanceTelegraphFeedback(phase = 'warn') {
  const graph = getSfxGraph();
  if (!graph) return;
  if (phase === 'active') {
    scheduleTone(graph, graph.sfxGain, {
      freq: 440,
      endFreq: 420,
      duration: 0.22,
      type: 'sawtooth',
      gain: 0.13,
      filterType: 'bandpass',
      filterFreq: 1100,
      filterQ: 2.0,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 622.25, // tritone warning shimmer
      endFreq: 587.33,
      startOffset: 0.02,
      duration: 0.22,
      type: 'triangle',
      gain: 0.12,
    });
    vibrate([12, 16, 12]);
  } else {
    scheduleNoise(graph, graph.sfxGain, {
      duration: 0.075,
      gain: 0.1,
      filterType: 'bandpass',
      filterFreq: 2600,
      filterEndFreq: 4400,
      filterQ: 2.4,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 620,
      endFreq: 860,
      duration: 0.12,
      type: 'sine',
      gain: 0.11,
    });
  }
}

/* Enchantment swap cues (Fire / Ice / Lightning / None) */
export function playEnchantmentSwapFeedback(enchantmentId) {
  const graph = getSfxGraph();
  if (!graph) return;
  if (enchantmentId === ID_FIRE) {
    scheduleNoise(graph, graph.sfxGain, {
      duration: 0.18,
      gain: 0.15,
      filterType: 'bandpass',
      filterFreq: 480,
      filterEndFreq: 1800,
      filterQ: 1.4,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 293.66,
      endFreq: 587.33,
      duration: 0.18,
      type: 'sawtooth',
      gain: 0.13,
      filterType: 'lowpass',
      filterFreq: 1600,
    });
  } else if (enchantmentId === ID_ICE) {
    [1046.5, 1318.51, 1760].forEach((freq, idx) => {
      scheduleTone(graph, graph.sfxGain, {
        freq,
        startOffset: idx * 0.04,
        duration: 0.16,
        type: 'sine',
        gain: 0.12,
      });
    });
    scheduleNoise(graph, graph.sfxGain, {
      duration: 0.09,
      gain: 0.08,
      filterType: 'highpass',
      filterFreq: 5200,
    });
  } else if (enchantmentId === ID_LIGHTNING) {
    scheduleNoise(graph, graph.sfxGain, {
      duration: 0.05,
      gain: 0.16,
      filterType: 'bandpass',
      filterFreq: 3800,
      filterEndFreq: 6800,
      filterQ: 2.6,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 880,
      endFreq: 1760,
      duration: 0.09,
      type: 'square',
      gain: 0.1,
      filterType: 'bandpass',
      filterFreq: 2400,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 1480,
      endFreq: 1108.73,
      startOffset: 0.05,
      duration: 0.1,
      type: 'triangle',
      gain: 0.12,
    });
  } else {
    scheduleTone(graph, graph.sfxGain, {
      freq: 420,
      endFreq: 290,
      duration: 0.1,
      type: 'triangle',
      gain: 0.11,
    });
  }
  vibrate(10);
}

/* Combo-Spending Skill cast stings */
export function playSkillFeedback(isHeal = false, { skillId = null, enchantmentId = null } = {}) {
  const graph = getSfxGraph();
  if (isHeal || skillId === SKILL_GUARD_RECOVER) {
    if (graph) {
      [440, 554.37, 659.25, 880].forEach((freq, idx) => {
        scheduleTone(graph, graph.sfxGain, {
          freq,
          startOffset: idx * 0.05,
          duration: 0.22,
          type: 'sine',
          gain: 0.15,
        });
      });
    }
    vibrate([14, 18, 22]);
    return;
  }

  if (graph) {
    if (skillId === SKILL_ASTRAL_OVERDRIVE) {
      [523.25, 783.99, 1046.5, 1567.98].forEach((freq, idx) => {
        scheduleTone(graph, graph.sfxGain, {
          freq,
          endFreq: freq * 1.12,
          startOffset: idx * 0.04,
          duration: 0.2,
          type: idx % 2 === 0 ? 'triangle' : 'sine',
          gain: 0.16,
        });
      });
      scheduleNoise(graph, graph.sfxGain, {
        duration: 0.14,
        gain: 0.13,
        filterType: 'highpass',
        filterFreq: 3600,
      });
    } else if (skillId === SKILL_SHATTER_STUN) {
      scheduleTone(graph, graph.sfxGain, {
        freq: 180,
        endFreq: 48,
        duration: 0.24,
        type: 'sine',
        gain: 0.28,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: 420,
        endFreq: 1180,
        duration: 0.22,
        type: 'sawtooth',
        gain: 0.16,
        filterType: 'lowpass',
        filterFreq: 2600,
      });
      scheduleNoise(graph, graph.sfxGain, {
        duration: 0.12,
        gain: 0.18,
        filterType: 'bandpass',
        filterFreq: 2400,
        filterEndFreq: 900,
      });
    } else {
      // Elemental Surge (or generic offensive skill)
      const elemFreq = skillId === SKILL_ELEMENTAL_BURST && enchantmentId === ID_ICE
        ? 660
        : skillId === SKILL_ELEMENTAL_BURST && enchantmentId === ID_LIGHTNING
          ? 784
          : 340;
      const elemEnd = skillId === SKILL_ELEMENTAL_BURST && enchantmentId === ID_FIRE
        ? 980
        : 1240;
      scheduleNoise(graph, graph.sfxGain, {
        duration: 0.14,
        gain: 0.16,
        filterType: 'bandpass',
        filterFreq: 1800,
        filterEndFreq: 4200,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: elemFreq,
        endFreq: elemEnd,
        duration: 0.25,
        type: 'triangle',
        gain: 0.2,
      });
    }
  }
  vibrate([24, 16, 36]);
}

/* Loot Drop: ascending pitch & harmonic richness by item rarity */
export function playLootDropFeedback(rarity = 'common') {
  const profile = LOOT_RARITY_PROFILES[rarity] || LOOT_RARITY_PROFILES.common;
  const graph = getSfxGraph();
  if (graph) {
    profile.notes.forEach((freq, idx) => {
      const startOffset = idx * profile.stepSec;
      scheduleTone(graph, graph.sfxGain, {
        freq,
        startOffset,
        duration: profile.duration,
        type: profile.wave,
        gain: profile.gain,
      });
      if (profile.shimmer && idx >= profile.notes.length - 2) {
        scheduleTone(graph, graph.sfxGain, {
          freq: freq * 1.5,
          startOffset: startOffset + 0.015,
          duration: profile.duration * 0.9,
          type: 'sine',
          gain: profile.gain * 0.48,
        });
      }
    });
    if (profile.sparkleNoise) {
      scheduleNoise(graph, graph.sfxGain, {
        startOffset: profile.stepSec * 2,
        duration: 0.16,
        gain: 0.09,
        filterType: 'highpass',
        filterFreq: 5600,
      });
    }
  }
  vibrate(profile.vibrate);
}

/* Combo Milestones: 15x, 25x, 50x */
export function playComboMilestoneFeedback(milestone) {
  const graph = getSfxGraph();
  if (milestone >= 50) {
    if (graph) {
      [783.99, 1174.66, 1567.98, 1975.53].forEach((freq, idx) => {
        scheduleTone(graph, graph.sfxGain, {
          freq,
          startOffset: idx * 0.05,
          duration: 0.26,
          type: idx % 2 === 0 ? 'triangle' : 'sine',
          gain: 0.16,
        });
      });
      scheduleNoise(graph, graph.sfxGain, {
        startOffset: 0.08,
        duration: 0.15,
        gain: 0.08,
        filterType: 'highpass',
        filterFreq: 5200,
      });
    }
    vibrate([16, 18, 22, 18, 28]);
  } else if (milestone >= 25) {
    if (graph) {
      [659.25, 987.77, 1318.51].forEach((freq, idx) => {
        scheduleTone(graph, graph.sfxGain, {
          freq,
          startOffset: idx * 0.05,
          duration: 0.2,
          type: 'triangle',
          gain: 0.15,
        });
      });
    }
    vibrate([14, 16, 22]);
  } else if (milestone >= 15) {
    if (graph) {
      [587.33, 880].forEach((freq, idx) => {
        scheduleTone(graph, graph.sfxGain, {
          freq,
          startOffset: idx * 0.055,
          duration: 0.17,
          type: 'triangle',
          gain: 0.14,
        });
      });
    }
    vibrate([12, 14]);
  }
}

/* Run Outcomes: victory, defeat, retreat */
export function playRunOutcomeFeedback(outcome) {
  const graph = getSfxGraph();
  if (outcome === RUN_OUTCOMES.VICTORY) {
    if (graph) {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        scheduleTone(graph, graph.sfxGain, {
          freq,
          startOffset: idx * 0.085,
          duration: idx === 3 ? 0.42 : 0.22,
          type: 'triangle',
          gain: 0.18,
        });
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: 130.81,
        startOffset: 0,
        duration: 0.55,
        type: 'sine',
        gain: 0.18,
      });
    }
    vibrate([20, 22, 20, 22, 42]);
  } else if (outcome === RUN_OUTCOMES.DEFEAT) {
    if (graph) {
      [392, 349.23, 311.13, 261.63].forEach((freq, idx) => {
        scheduleTone(graph, graph.sfxGain, {
          freq,
          startOffset: idx * 0.11,
          duration: idx === 3 ? 0.45 : 0.2,
          type: 'triangle',
          gain: 0.15,
          filterType: 'lowpass',
          filterFreq: 1200,
        });
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: 98,
        endFreq: 73.42,
        startOffset: 0.15,
        duration: 0.5,
        type: 'sine',
        gain: 0.18,
      });
    }
    vibrate([38, 30, 50]);
  } else if (outcome === RUN_OUTCOMES.RETREAT) {
    if (graph) {
      [440, 523.25, 392].forEach((freq, idx) => {
        scheduleTone(graph, graph.sfxGain, {
          freq,
          startOffset: idx * 0.08,
          duration: 0.22,
          type: 'sine',
          gain: 0.14,
        });
      });
    }
    vibrate([14, 20]);
  }
}

/* Level-Up fanfare & Stat Upgrade confirmation */
export function playLevelUpFeedback() {
  const graph = getSfxGraph();
  if (graph) {
    [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((freq, idx) => {
      scheduleTone(graph, graph.sfxGain, {
        freq,
        startOffset: idx * 0.055,
        duration: idx === 4 ? 0.34 : 0.18,
        type: idx >= 3 ? 'sine' : 'triangle',
        gain: 0.16,
      });
    });
  }
  vibrate([16, 16, 22, 16, 28]);
}

export function playUpgradeConfirmFeedback() {
  const graph = getSfxGraph();
  if (graph) {
    scheduleTone(graph, graph.sfxGain, {
      freq: 587.33,
      endFreq: 739.99,
      startOffset: 0,
      duration: 0.09,
      type: 'triangle',
      gain: 0.14,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 880,
      endFreq: 1174.66,
      startOffset: 0.055,
      duration: 0.13,
      type: 'sine',
      gain: 0.15,
    });
  }
  vibrate(12);
}

/* Subtle rate-limited Low-HP (< 35%) double heartbeat pulse */
export function resetLowHpPulseCooldown() {
  lastLowHpPulseAt = -Infinity;
}

export function playLowHpPulse(nowMs = Date.now()) {
  if (nowMs - lastLowHpPulseAt < LOW_HP_PULSE_COOLDOWN_MS) {
    return false;
  }
  const graph = getSfxGraph();
  if (!graph) return false;

  lastLowHpPulseAt = nowMs;
  // Lub-dub soft low-end heartbeat
  scheduleTone(graph, graph.sfxGain, {
    freq: 64,
    endFreq: 42,
    startOffset: 0,
    duration: 0.12,
    type: 'sine',
    gain: 0.17,
    attack: 0.012,
    filterType: 'lowpass',
    filterFreq: 180,
  });
  scheduleTone(graph, graph.sfxGain, {
    freq: 56,
    endFreq: 38,
    startOffset: 0.17,
    duration: 0.11,
    type: 'sine',
    gain: 0.12,
    attack: 0.012,
    filterType: 'lowpass',
    filterFreq: 170,
  });
  vibrate([10, 85, 8]);
  return true;
}

/* Interactive Chest Tap: tactile latch creak + ascending anticipation chime */
const CHEST_TAP_BASE_FREQ = Object.freeze({
  common: 392,
  uncommon: 440,
  rare: 523.25,
  epic: 587.33,
  legendary: 659.25,
  perfectLegendary: 783.99,
});

export function playChestTapFeedback(rarity = 'common', tapIndex = 1, requiredTaps = 1) {
  const safeReq = Math.max(1, requiredTaps || 1);
  const safeTap = Math.max(1, Math.min(safeReq, tapIndex || 1));
  const ratio = safeTap / safeReq;
  const baseFreq = CHEST_TAP_BASE_FREQ[rarity] || CHEST_TAP_BASE_FREQ.common;
  const pitch = baseFreq * (1 + ratio * 0.45);

  const graph = getSfxGraph();
  if (graph) {
    // Tactile wood/iron latch knock
    scheduleNoise(graph, graph.sfxGain, {
      duration: 0.045,
      gain: 0.11 + ratio * 0.05,
      filterType: 'bandpass',
      filterFreq: 1400 + ratio * 1200,
      filterEndFreq: 700,
      filterQ: 2.0,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 170 + ratio * 65,
      endFreq: 95,
      duration: 0.07,
      type: 'triangle',
      gain: 0.14,
    });
    // Rising rarity spark chime
    scheduleTone(graph, graph.sfxGain, {
      freq: pitch,
      endFreq: pitch * 1.18,
      startOffset: 0.015,
      duration: 0.12,
      type: 'sine',
      gain: 0.13 + ratio * 0.04,
    });
  }
  vibrate(Math.round(10 + ratio * 10));
}

/* Boss / Mini-Boss arena entrance impact cue */
export function playBossEntryFeedback(isActBoss = true) {
  const graph = getSfxGraph();
  if (graph) {
    scheduleTone(graph, graph.sfxGain, {
      freq: isActBoss ? 92 : 112,
      endFreq: isActBoss ? 36 : 48,
      duration: isActBoss ? 0.42 : 0.26,
      type: 'sine',
      gain: isActBoss ? 0.26 : 0.19,
      attack: 0.008,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: isActBoss ? 146.83 : 196,
      endFreq: isActBoss ? 110 : 146.83,
      startOffset: 0.05,
      duration: isActBoss ? 0.38 : 0.22,
      type: 'sawtooth',
      gain: isActBoss ? 0.12 : 0.09,
      filterType: 'lowpass',
      filterFreq: isActBoss ? 860 : 1050,
    });
  }
  vibrate(isActBoss ? [24, 24, 38] : [16, 18]);
}

/* Motion accessibility check (respects prefers-reduced-motion) */
export function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

export const CONFETTI_COOLDOWN_MS = 380;
let lastConfettiAt = -Infinity;

export function resetConfettiCooldown() {
  lastConfettiAt = -Infinity;
}

/* Celebration Confetti (respects prefers-reduced-motion & prevents double-stacking) */
export function playConfettiFirework(nowMs = Date.now()) {
  if (typeof window === 'undefined' || typeof window.confetti !== 'function') return false;
  if (prefersReducedMotion()) return false;
  if (nowMs - lastConfettiAt < CONFETTI_COOLDOWN_MS) return false;

  lastConfettiAt = nowMs;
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
  return true;
}

/* Rarity-scaled confetti bursts for Interactive Loot Chest reveals (Rare+ only; Common/Uncommon use crisp CSS sparks) */
const RARITY_CONFETTI_CONFIG = Object.freeze({
  rare: Object.freeze({
    colors: Object.freeze(['#3b82f6', '#93c5fd', '#e0f2fe', '#ffffff']),
    bursts: Object.freeze([
      Object.freeze({ particleCount: 40, spread: 58, startVelocity: 38, scalar: 0.88 }),
    ]),
  }),
  epic: Object.freeze({
    colors: Object.freeze(['#c084fc', '#e879f9', '#facc15', '#ffffff']),
    bursts: Object.freeze([
      Object.freeze({ particleCount: 48, spread: 55, startVelocity: 44, scalar: 0.92 }),
      Object.freeze({ particleCount: 34, spread: 92, startVelocity: 34, decay: 0.92, scalar: 0.85 }),
    ]),
  }),
  legendary: Object.freeze({
    colors: Object.freeze(['#fb923c', '#f97316', '#facc15', '#fef08a', '#ffffff']),
    bursts: Object.freeze([
      Object.freeze({ particleCount: 58, spread: 48, startVelocity: 48 }),
      Object.freeze({ particleCount: 48, spread: 86, startVelocity: 38, decay: 0.92 }),
      Object.freeze({ particleCount: 34, spread: 118, startVelocity: 32, scalar: 0.88 }),
    ]),
  }),
  perfectLegendary: Object.freeze({
    colors: Object.freeze(['#facc15', '#fef08a', '#fb923c', '#c084fc', '#38bdf8', '#ffffff']),
    bursts: Object.freeze([
      Object.freeze({ particleCount: 68, spread: 44, startVelocity: 52 }),
      Object.freeze({ particleCount: 56, spread: 80, startVelocity: 44 }),
      Object.freeze({ particleCount: 50, spread: 112, decay: 0.92, scalar: 0.92 }),
      Object.freeze({ particleCount: 38, spread: 130, startVelocity: 38, scalar: 0.85 }),
    ]),
  }),
});

export function playRarityConfetti(rarity = 'common', nowMs = Date.now()) {
  const config = RARITY_CONFETTI_CONFIG[rarity];
  if (!config) return false;
  if (typeof window === 'undefined' || typeof window.confetti !== 'function') return false;
  if (prefersReducedMotion()) return false;
  if (nowMs - lastConfettiAt < CONFETTI_COOLDOWN_MS) return false;

  lastConfettiAt = nowMs;
  for (const burst of config.bursts) {
    window.confetti({
      origin: { y: 0.56 },
      colors: [...config.colors],
      ...burst,
    });
  }
  return true;
}

