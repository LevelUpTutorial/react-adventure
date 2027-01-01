/* Procedural Web Audio API SFX & multi-voice lookahead fantasy music sequencer,
 * drop-in background music streaming (dual-deck HTMLAudioElement with equal-power
 * crossfades & non-repeating shuffle rotation), split SFX/Music bus routing with
 * soft limiter, and mobile haptic feedback.
 * Safe in headless browsers, gracefully handles suspended AudioContext / missing globals. */
import {
  MUSIC_TRACKS_BY_LOCATION,
  TITLE_MUSIC_ID,
  getMusicTracksForLocation,
} from '../assets/music.js';
import {
  SFX_FILES_BY_KEY,
  getDiscoveredSfxEntries,
  getSfxFilesForKey,
} from '../assets/sounds.js';
import { LOW_HP_THRESHOLD_RATIO, RUN_OUTCOMES } from '../data/constants.js';
import { ID_FIRE, ID_ICE, ID_LIGHTNING } from '../data/enchantments.js';
import { CITY_ID } from '../data/locations.js';
import {
  SKILL_BLOOD_PACT,
  SKILL_NO_MERCY,
  SKILL_TACTICAL_SURGE,
} from '../data/skills.js';
import { loadAudioPreferences, saveAudioPreferences } from './storage.js';

export { LOW_HP_THRESHOLD_RATIO, TITLE_MUSIC_ID };
export const LOW_HP_PULSE_COOLDOWN_MS = 3000;

/* Bandwidth-aware drop-in SFX loading & playback constants */
export const SFX_MIN_DOWNLINK_MBPS = 1.5;
export const SFX_FETCH_TIMEOUT_MS = 2500;
export const SFX_MAX_CONSECUTIVE_FAILURES = 3;
export const SFX_RAPID_JITTER_RANGE = 0.04;

/* Lookahead sequencer & mobile CPU/polyphony safety constants */
export const SEQUENCER_TICK_MS = 95;
export const SEQUENCER_LOOKAHEAD_SEC = 0.155;
export const MAX_ACTIVE_MUSIC_VOICES = 28;
const MAX_STEPS_PER_TICK = 6;

/* Dual-deck streaming file music crossfade & monitoring constants */
export const FILE_LOOP_CROSSFADE_MS = 2200;
export const FILE_LOCATION_CROSSFADE_MS = 750;
export const FILE_MONITOR_TICK_MS = 100;
export const FILE_CROSSFADE_STEP_MS = 40;

const MASTER_GAIN = 0.86;
const SFX_BUS_GAIN = 0.92;
const MUSIC_GAIN_CITY = 0.25;
const MUSIC_GAIN_NORMAL = 0.28;
const MUSIC_GAIN_TENSION = 0.32;
const MUSIC_GAIN_ACT_BOSS = 0.35;
const MUSIC_GAIN_PAUSED = 0.15;
const MUSIC_GAIN_VICTORY = 0.11;
const MUSIC_GAIN_DEFEAT = 0.12;
const MUSIC_FILTER_PAUSED_HZ = 760;
const MUSIC_FILTER_VICTORY_HZ = 1420;
const MUSIC_FILTER_DEFEAT_HZ = 430;
const MUSIC_FILTER_RETREAT_HZ = 560;
const FILE_FILTER_OPEN_HZ = 18000;
const FILE_FILTER_LOW_HP_HZ = 2400;
const FILE_FILTER_PAUSED_HZ = 1400;
const FILE_FILTER_VICTORY_HZ = 3200;
const FILE_FILTER_RETREAT_HZ = 950;
const FILE_FILTER_DEFEAT_HZ = 650;
const MIN_RAMP_VALUE = 0.0001;

function midiToFreq(midi) {
  return 440 * (2 ** ((midi - 69) / 12));
}

function scaleFreq(profile, degree, octaveOffset = 0, semitoneOffset = 0) {
  const len = profile.scale.length;
  const normalized = ((degree % len) + len) % len;
  const extraOctaves = Math.floor(degree / len);
  const semitones = profile.scale[normalized] + (octaveOffset + extraOctaves) * 12 + semitoneOffset;
  return midiToFreq(profile.rootMidi + semitones);
}

/* Declarative multi-voice non-synced musical profiles for City + Acts 1-8.
 * Calibrated to combat cadence (City 92 BPM, Acts 1-5 136-144 BPM, Acts 6-8 150-160 BPM)
 * while intentionally decoupled from ClashTimingBar cursor cooldowns so slows/stuns/shifts never drift. */
export const MUSIC_PROFILES = Object.freeze({
  [CITY_ID]: Object.freeze({
    id: CITY_ID,
    name: 'Hearthvale Village Pastorale',
    biome: 'Small Fantasy Village',
    mode: 'D Major / Lydian',
    bpm: 92,
    cycleSteps: 16,
    swingSec: 0.009,
    rootMidi: 50, // D3 (bass drops -1 oct to D2, harp/lute sparkles in D4-A5)
    scale: Object.freeze([0, 2, 4, 6, 7, 9, 11]), // D Lydian (#4 G#)
    barRoots: Object.freeze([0, 0, 4, 1]), // I - I - V - II(Lydian) pastoral progression
    isAmbient: true,
    padWave: 'triangle',
    padFifthSemis: 7,
    padDetuneCents: 7,
    padFilterHz: 920,
    lfoRateHz: 0.18,
    lfoDepthHz: 210,
    bassStyle: 'luteBass',
    bassWave: 'triangle',
    bassOctave: -1,
    bassFilterHz: 620,
    leadStyle: 'harp',
    arpWave: 'triangle',
    leadOctave: 1,
    swellStyle: 'pastoralFlute',
    percStyle: 'village',
    delaySend: 0.22,
    baseFilterHz: 1850,
    tensionFilterHz: 1850,
    bassPattern: Object.freeze([0, null, null, null, 4, null, 7, null, 0, null, null, 4, 2, null, 4, null]),
    arpPattern: Object.freeze([0, 2, 4, 6, 7, 4, 2, null, 4, 5, 7, 9, 7, 4, 2, 1]),
    arpPatternB: Object.freeze([0, 4, 7, 9, 8, 7, 4, 2, 3, 4, 7, 4, 2, 1, 0, null]),
    swellPattern: Object.freeze([null, null, null, null, 2, null, null, null, null, null, null, null, 4, null, null, null]),
    counterMotifPattern: Object.freeze(new Array(16).fill(null)),
    kickSteps: Object.freeze([0.62, 0, 0, 0, 0, 0, 0.42, 0, 0.55, 0, 0, 0.36, 0, 0, 0.38, 0]),
    snareSteps: Object.freeze([0, 0, 0, 0, 0.44, 0, 0, 0.24, 0, 0, 0, 0, 0.48, 0, 0, 0.28]),
    hatSteps: Object.freeze([0.28, 0, 0.36, 0.22, 0.28, 0, 0.38, 0.22, 0.28, 0, 0.36, 0.22, 0.3, 0, 0.4, 0.25]),
    tensionHatSteps: Object.freeze([0.28, 0, 0.36, 0.22, 0.28, 0, 0.38, 0.22, 0.28, 0, 0.36, 0.22, 0.3, 0, 0.4, 0.25]),
    tomSteps: Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.35, 0]),
    percTone: Object.freeze({ kickFreq: 112, kickEnd: 52, snareFreq: 1150, hatFreq: 5200, tomFreq: 165 }),
    fxLayer: null,
  }),

  act1: Object.freeze({
    id: 'act1',
    name: 'Hearthfield Vanguard Gallop',
    biome: 'Fields & Small Hills',
    mode: 'G Mixolydian',
    bpm: 138,
    cycleSteps: 16,
    swingSec: 0.006,
    rootMidi: 43, // G2
    scale: Object.freeze([0, 2, 4, 5, 7, 9, 10]), // G Mixolydian (F natural b7)
    barRoots: Object.freeze([0, 0, 6, 3]), // G - G - F - C heroic Mixolydian cadence
    isAmbient: false,
    padWave: 'triangle',
    padFifthSemis: 7,
    padDetuneCents: 8,
    padFilterHz: 1100,
    lfoRateHz: 0.24,
    lfoDepthHz: 280,
    bassStyle: 'gallop',
    bassWave: 'sawtooth',
    bassOctave: 0,
    bassFilterHz: 680,
    leadStyle: 'heroicLute',
    arpWave: 'sawtooth',
    leadOctave: 2,
    swellStyle: 'hornFifths',
    percStyle: 'gallop',
    delaySend: 0.16,
    baseFilterHz: 2050,
    tensionFilterHz: 2950,
    bassPattern: Object.freeze([0, 0, 4, 0, 7, null, 4, 0, 0, 0, 4, 6, 7, 4, 3, 4]),
    arpPattern: Object.freeze([0, 2, 4, 7, 6, 4, 2, 4, 0, 2, 4, 8, 7, 6, 4, 2]),
    arpPatternB: Object.freeze([4, 6, 7, 9, 7, 6, 4, 2, 3, 4, 6, 7, 6, 4, 2, 0]),
    swellPattern: Object.freeze([0, null, null, null, null, null, null, null, 4, null, null, null, 6, null, null, null]),
    counterMotifPattern: Object.freeze([7, null, 4, 6, 7, null, 9, null, 8, null, 7, 6, 4, null, 6, 7]),
    kickSteps: Object.freeze([1, 0, 0, 0.68, 0.82, 0, 0, 0.65, 1, 0, 0.58, 0, 0.85, 0, 0.62, 0.72]),
    snareSteps: Object.freeze([0, 0, 0, 0, 0.82, 0, 0, 0.32, 0, 0, 0, 0, 0.88, 0, 0.35, 0.42]),
    hatSteps: Object.freeze([0.52, 0.34, 0.64, 0.38, 0.52, 0.34, 0.66, 0.4, 0.52, 0.34, 0.64, 0.38, 0.56, 0.38, 0.7, 0.46]),
    tensionHatSteps: Object.freeze([0.72, 0.5, 0.8, 0.56, 0.72, 0.5, 0.82, 0.58, 0.72, 0.5, 0.8, 0.56, 0.76, 0.58, 0.88, 0.68]),
    tomSteps: Object.freeze([0, 0, 0, 0, 0, 0, 0.45, 0, 0, 0, 0, 0, 0, 0.5, 0.62, 0]),
    percTone: Object.freeze({ kickFreq: 122, kickEnd: 45, snareFreq: 1850, hatFreq: 6400, tomFreq: 148 }),
    fxLayer: null,
  }),

  act2: Object.freeze({
    id: 'act2',
    name: 'Crimson Dunes Hijaz Mirage',
    biome: 'Desert & Volcanic Fire',
    mode: 'D Phrygian Dominant (Hijaz)',
    bpm: 142,
    cycleSteps: 16,
    swingSec: 0.007,
    rootMidi: 38, // D2
    scale: Object.freeze([0, 1, 4, 5, 7, 8, 10]), // D Phrygian Dominant: D Eb F# G A Bb C
    barRoots: Object.freeze([0, 0, 1, 6]), // D - D - Eb - C volcanic Hijaz tension
    isAmbient: false,
    padWave: 'triangle',
    padFifthSemis: 7,
    padDetuneCents: 10,
    padFilterHz: 1020,
    lfoRateHz: 0.22,
    lfoDepthHz: 310,
    bassStyle: 'hijazSaw',
    bassWave: 'sawtooth',
    bassOctave: 0,
    bassFilterHz: 740,
    leadStyle: 'oud',
    arpWave: 'sawtooth',
    leadOctave: 2,
    swellStyle: 'volcanicBrass',
    percStyle: 'desert',
    delaySend: 0.08, // dry desert acoustic character
    baseFilterHz: 2150,
    tensionFilterHz: 3050,
    // 3+3+2 syncopated desert bass & percussion feel
    bassPattern: Object.freeze([0, null, 7, 0, 1, null, 4, 0, 0, null, 7, 1, 4, 3, 1, 0]),
    arpPattern: Object.freeze([0, 1, 2, 4, 2, 1, 0, null, 2, 3, 4, 5, 4, 2, 1, 2]),
    arpPatternB: Object.freeze([4, 5, 4, 2, 3, 2, 1, 0, 1, 2, 4, 7, 5, 4, 2, 1]),
    swellPattern: Object.freeze([0, null, null, null, null, null, 1, null, null, null, null, null, 2, null, null, null]),
    counterMotifPattern: Object.freeze([4, 5, 4, null, 2, 4, 2, 1, 4, 5, 7, null, 5, 4, 2, 1]),
    kickSteps: Object.freeze([1, 0, 0, 0.86, 0, 0, 0.9, 0, 0.95, 0, 0, 0.84, 0, 0, 0.78, 0.55]),
    snareSteps: Object.freeze([0, 0, 0.52, 0, 0.85, 0, 0, 0.56, 0, 0, 0.54, 0, 0.88, 0, 0.5, 0.44]),
    hatSteps: Object.freeze([0.5, 0.32, 0.62, 0.35, 0.5, 0.32, 0.65, 0.38, 0.5, 0.32, 0.62, 0.35, 0.54, 0.4, 0.68, 0.45]),
    tensionHatSteps: Object.freeze([0.7, 0.52, 0.8, 0.58, 0.7, 0.52, 0.82, 0.6, 0.7, 0.52, 0.8, 0.58, 0.75, 0.6, 0.86, 0.68]),
    tomSteps: Object.freeze([0, 0, 0.48, 0, 0, 0.52, 0, 0, 0, 0, 0.48, 0, 0, 0.58, 0, 0.64]),
    percTone: Object.freeze({ kickFreq: 132, kickEnd: 48, snareFreq: 1520, hatFreq: 5600, tomFreq: 196 }),
    fxLayer: null,
  }),

  act3: Object.freeze({
    id: 'act3',
    name: 'Frostspire Crystalline Drive',
    biome: 'Ice Land',
    mode: 'E Dorian',
    bpm: 136,
    cycleSteps: 16,
    swingSec: 0.004,
    rootMidi: 40, // E2
    scale: Object.freeze([0, 2, 3, 5, 7, 9, 10]), // E Dorian: E F# G A B C# D
    barRoots: Object.freeze([0, 2, 5, 4]), // Em - G - C#dim/A - Bm Dorian shimmer
    isAmbient: false,
    padWave: 'sine',
    padFifthSemis: 7,
    padDetuneCents: 9,
    padFilterHz: 1350,
    lfoRateHz: 0.28,
    lfoDepthHz: 380,
    bassStyle: 'glacialPulse',
    bassWave: 'triangle',
    bassOctave: 0,
    bassFilterHz: 620,
    leadStyle: 'crystalBell',
    arpWave: 'sine',
    leadOctave: 2,
    swellStyle: 'glacialShimmer',
    percStyle: 'ice',
    delaySend: 0.42, // tight icy stereo/ping-pong delay taps
    baseFilterHz: 2400,
    tensionFilterHz: 3350,
    bassPattern: Object.freeze([0, 7, 0, 4, 0, 7, 5, 4, 0, 7, 0, 4, 3, 7, 5, 6]),
    arpPattern: Object.freeze([4, 7, 5, 2, 9, 7, 5, 4, 2, 5, 7, 9, 11, 9, 7, 5]),
    arpPatternB: Object.freeze([7, 9, 11, 7, 5, 7, 4, 2, 5, 7, 9, 5, 4, 2, 1, 4]),
    swellPattern: Object.freeze([2, null, null, null, null, null, null, null, 5, null, null, null, null, null, null, null]),
    counterMotifPattern: Object.freeze([9, null, 7, 9, 11, null, 9, 7, 9, null, 11, 12, 9, null, 7, 5]),
    kickSteps: Object.freeze([1, 0, 0, 0.55, 0.85, 0, 0, 0, 1, 0, 0.62, 0, 0.86, 0, 0, 0.6]),
    snareSteps: Object.freeze([0, 0, 0, 0, 0.78, 0, 0, 0.34, 0, 0, 0, 0, 0.82, 0, 0.38, 0.32]),
    hatSteps: Object.freeze([0.48, 0.38, 0.62, 0.42, 0.48, 0.38, 0.64, 0.42, 0.48, 0.38, 0.62, 0.42, 0.52, 0.44, 0.68, 0.5]),
    tensionHatSteps: Object.freeze([0.68, 0.56, 0.8, 0.62, 0.68, 0.56, 0.82, 0.64, 0.68, 0.56, 0.8, 0.62, 0.74, 0.64, 0.88, 0.72]),
    tomSteps: Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.48, 0.54]),
    percTone: Object.freeze({ kickFreq: 114, kickEnd: 42, snareFreq: 2650, hatFreq: 7900, tomFreq: 175 }),
    fxLayer: null,
  }),

  act4: Object.freeze({
    id: 'act4',
    name: 'Whispering Thicket Nocturne',
    biome: 'Deep Dark Forest & Grim Creatures',
    mode: 'C Harmonic Minor',
    bpm: 140,
    cycleSteps: 16,
    swingSec: 0.008,
    rootMidi: 36, // C2
    scale: Object.freeze([0, 2, 3, 5, 7, 8, 11]), // C Harmonic Minor: C D Eb F G Ab B
    barRoots: Object.freeze([0, 5, 3, 4]), // Cm - Ab - Fm - G(maj3 B natural) grim harmonic minor
    isAmbient: false,
    padWave: 'triangle',
    padFifthSemis: 7,
    padDetuneCents: 11,
    padFilterHz: 860,
    lfoRateHz: 0.19,
    lfoDepthHz: 260,
    bassStyle: 'cello',
    bassWave: 'sawtooth',
    bassOctave: 0,
    bassFilterHz: 560,
    leadStyle: 'eerieWind',
    arpWave: 'triangle',
    leadOctave: 2,
    swellStyle: 'darkWoodwind',
    percStyle: 'timber',
    delaySend: 0.24,
    baseFilterHz: 1850,
    tensionFilterHz: 2750,
    bassPattern: Object.freeze([0, null, 0, 4, 5, null, 4, 2, 0, null, 6, 7, 5, 4, 2, 6]),
    arpPattern: Object.freeze([4, null, 5, 4, 2, null, 6, 7, 8, null, 7, 5, 4, 2, 6, null]),
    arpPatternB: Object.freeze([7, null, 6, 7, 9, 8, 7, 5, 4, null, 5, 4, 2, 1, 6, 7]),
    swellPattern: Object.freeze([2, null, null, null, null, null, 5, null, null, null, null, null, 6, null, null, null]),
    counterMotifPattern: Object.freeze([7, 6, 7, null, 9, 8, 7, null, 5, 4, 6, 7, 9, null, 6, 7]),
    kickSteps: Object.freeze([0.96, 0, 0, 0.56, 0, 0.72, 0, 0.48, 0.94, 0, 0.55, 0, 0.76, 0, 0.58, 0]),
    snareSteps: Object.freeze([0, 0, 0.36, 0, 0.76, 0, 0.38, 0, 0, 0.34, 0, 0.4, 0.8, 0, 0.38, 0.45]),
    hatSteps: Object.freeze([0.42, 0.28, 0.52, 0.46, 0.38, 0.3, 0.56, 0.34, 0.42, 0.28, 0.52, 0.48, 0.44, 0.36, 0.58, 0.44]),
    tensionHatSteps: Object.freeze([0.64, 0.46, 0.74, 0.62, 0.62, 0.48, 0.76, 0.56, 0.64, 0.46, 0.74, 0.64, 0.68, 0.56, 0.82, 0.66]),
    tomSteps: Object.freeze([0, 0.44, 0, 0.52, 0, 0, 0.48, 0, 0, 0.42, 0, 0.54, 0, 0.46, 0, 0.6]),
    percTone: Object.freeze({ kickFreq: 106, kickEnd: 38, snareFreq: 1180, hatFreq: 4900, tomFreq: 245 }),
    fxLayer: null,
  }),

  act5: Object.freeze({
    id: 'act5',
    name: 'Forgotten Citadel Anvil March',
    biome: 'Underground Mountain City',
    mode: 'D Dorian / Aeolian',
    bpm: 144,
    cycleSteps: 16,
    swingSec: 0.004,
    rootMidi: 38, // D2
    scale: Object.freeze([0, 2, 3, 5, 7, 9, 10]), // D Dorian (+ Aeolian b6 inflection on bar 4)
    barRoots: Object.freeze([0, 0, 3, 6]), // Dm - Dm - G - C marching cavern progression
    isAmbient: false,
    padWave: 'sawtooth',
    padFifthSemis: 7,
    padDetuneCents: 9,
    padFilterHz: 940,
    lfoRateHz: 0.21,
    lfoDepthHz: 240,
    bassStyle: 'marchBrass',
    bassWave: 'sawtooth',
    bassOctave: 0,
    bassFilterHz: 650,
    leadStyle: 'cavernBrass',
    arpWave: 'sawtooth',
    leadOctave: 2,
    swellStyle: 'brassFifths',
    percStyle: 'anvil',
    delaySend: 0.34, // echoey stone reflections
    baseFilterHz: 2050,
    tensionFilterHz: 2950,
    bassPattern: Object.freeze([0, 0, 4, 0, 7, 4, 0, 4, 0, 0, 4, 5, 6, 4, 3, 4]),
    arpPattern: Object.freeze([0, null, 4, 2, 4, null, 7, 5, 4, null, 6, 4, 2, 3, 4, 0]),
    arpPatternB: Object.freeze([4, null, 7, 6, 5, 4, 2, 0, 3, null, 6, 5, 4, 2, 1, 0]),
    swellPattern: Object.freeze([0, null, null, null, 4, null, null, null, 0, null, null, null, 6, null, null, null]),
    counterMotifPattern: Object.freeze([7, 7, 4, 7, 9, null, 7, 6, 7, 7, 4, 7, 10, 9, 7, 4]),
    kickSteps: Object.freeze([1, 0, 0.56, 0, 0.88, 0, 0.62, 0, 1, 0, 0.58, 0, 0.9, 0, 0.68, 0.58]),
    snareSteps: Object.freeze([0, 0, 0, 0, 0.92, 0, 0, 0, 0, 0, 0, 0, 0.95, 0, 0.48, 0]),
    hatSteps: Object.freeze([0.5, 0.35, 0.58, 0.35, 0.5, 0.35, 0.6, 0.38, 0.5, 0.35, 0.58, 0.35, 0.54, 0.4, 0.65, 0.45]),
    tensionHatSteps: Object.freeze([0.7, 0.54, 0.78, 0.58, 0.7, 0.54, 0.8, 0.6, 0.7, 0.54, 0.78, 0.58, 0.76, 0.62, 0.86, 0.68]),
    tomSteps: Object.freeze([0, 0, 0.6, 0, 0, 0, 0.64, 0.5, 0, 0, 0.6, 0, 0, 0.66, 0.74, 0.62]),
    percTone: Object.freeze({ kickFreq: 118, kickEnd: 40, snareFreq: 2150, hatFreq: 6700, tomFreq: 124 }),
    fxLayer: null,
  }),

  act6: Object.freeze({
    id: 'act6',
    name: 'Radiant Spire Prism Fracture',
    biome: 'Weird Fantasy / Space Distortion 1',
    mode: 'F# Locrian / Whole-Tone',
    bpm: 150,
    cycleSteps: 16,
    swingSec: 0.003,
    rootMidi: 42, // F#2
    scale: Object.freeze([0, 1, 3, 5, 6, 8, 10]), // F# Locrian (dim5 C tritone at degree 4)
    barRoots: Object.freeze([0, 4, 1, 5]), // F# - C(tritone!) - G - D prism shift
    isAmbient: false,
    padWave: 'triangle',
    padFifthSemis: 6, // shimmering tritone pad
    padDetuneCents: 14,
    padFilterHz: 1400,
    lfoRateHz: 0.34,
    lfoDepthHz: 460,
    bassStyle: 'warpBass',
    bassWave: 'sawtooth',
    bassOctave: 0,
    bassFilterHz: 780,
    leadStyle: 'spireBell',
    arpWave: 'triangle',
    leadOctave: 2,
    swellStyle: 'prismTritone',
    percStyle: 'distortion',
    delaySend: 0.38,
    baseFilterHz: 2450,
    tensionFilterHz: 3450,
    bassPattern: Object.freeze([0, 0, 4, 0, 6, 4, 1, 0, 0, 4, 7, 4, 5, 4, 1, 4]),
    arpPattern: Object.freeze([0, 2, 4, 6, 8, 6, 4, 2, 1, 3, 4, 7, 9, 7, 4, 1]),
    arpPatternB: Object.freeze([4, 6, 8, 11, 8, 6, 4, 1, 0, 4, 8, 10, 8, 4, 2, 1]),
    swellPattern: Object.freeze([0, null, null, null, null, null, 4, null, null, null, null, null, 1, null, null, null]),
    counterMotifPattern: Object.freeze([7, 8, 11, 8, 7, 4, 8, 4, 7, 8, 11, 12, 11, 8, 7, 4]),
    kickSteps: Object.freeze([1, 0, 0.55, 0.65, 0, 0.78, 0.85, 0, 1, 0, 0.65, 0, 0.88, 0, 0.75, 0.6]),
    snareSteps: Object.freeze([0, 0, 0, 0, 0.86, 0, 0, 0.44, 0, 0, 0.42, 0, 0.9, 0, 0.46, 0.48]),
    hatSteps: Object.freeze([0.55, 0.4, 0.68, 0.44, 0.55, 0.4, 0.7, 0.46, 0.55, 0.4, 0.68, 0.44, 0.6, 0.48, 0.74, 0.56]),
    tensionHatSteps: Object.freeze([0.74, 0.58, 0.84, 0.64, 0.74, 0.58, 0.86, 0.66, 0.74, 0.58, 0.84, 0.64, 0.8, 0.68, 0.9, 0.74]),
    tomSteps: Object.freeze([0, 0, 0, 0.48, 0, 0, 0, 0, 0, 0, 0.5, 0, 0, 0.56, 0.62, 0]),
    percTone: Object.freeze({ kickFreq: 124, kickEnd: 43, snareFreq: 2050, hatFreq: 7400, tomFreq: 188 }),
    fxLayer: Object.freeze({
      style: 'risingSweep',
      shimmerSemis: Object.freeze([6, 8]), // tritone + whole-tone augmented fifth
      sweepStartHz: 520,
      sweepEndHz: 3100,
      stabSteps: Object.freeze([3, 11]),
      warpRatio: 1.07,
    }),
  }),

  act7: Object.freeze({
    id: 'act7',
    name: 'Shattered Steppe Octatonic Rift',
    biome: 'Deeper Space Distortion 2',
    mode: 'A Diminished / Octatonic (7/8)',
    bpm: 155,
    cycleSteps: 14, // Asymmetrical 7/8 time (14 sixteenth-note pulses: 3+3+4+4 / 2+2+3 eighth feel)
    swingSec: 0.003,
    rootMidi: 45, // A2
    scale: Object.freeze([0, 1, 3, 4, 6, 7, 9, 10]), // 8-note A half-whole Octatonic / Diminished
    barRoots: Object.freeze([0, 4, 2, 6]), // Symmetrical minor-third/tritone octatonic axis (A - Eb - C - F#)
    isAmbient: false,
    padWave: 'sawtooth',
    padFifthSemis: 6,
    padDetuneCents: 17,
    padFilterHz: 1320,
    lfoRateHz: 0.42,
    lfoDepthHz: 500,
    bassStyle: 'warpBass',
    bassWave: 'sawtooth',
    bassOctave: 0,
    bassFilterHz: 810,
    leadStyle: 'octatonicStab',
    arpWave: 'sawtooth',
    leadOctave: 2,
    swellStyle: 'riftBend',
    percStyle: 'distortion',
    delaySend: 0.36,
    baseFilterHz: 2350,
    tensionFilterHz: 3400,
    // 14-step (7/8: 3+3+4+4) driving asymmetrical patterns
    bassPattern: Object.freeze([0, 0, 5, 4, 0, 2, 6, 5, 4, 0, 7, 6, 4, 1]),
    arpPattern: Object.freeze([0, 2, 4, 6, 4, 2, 8, 7, 6, 4, 9, 7, 4, 1]),
    arpPatternB: Object.freeze([4, 6, 8, 10, 8, 6, 4, 5, 7, 9, 8, 6, 4, 2]),
    swellPattern: Object.freeze([0, null, null, null, null, null, 4, null, null, null, 6, null, null, null]),
    counterMotifPattern: Object.freeze([8, 6, 4, 8, 9, 6, 10, 8, 6, 4, 11, 9, 6, 4]),
    kickSteps: Object.freeze([1, 0, 0.55, 0.88, 0, 0.6, 0.94, 0, 0.65, 0, 0.9, 0, 0.72, 0.62]),
    snareSteps: Object.freeze([0, 0, 0.44, 0, 0.88, 0, 0, 0, 0.9, 0, 0, 0.54, 0.86, 0]),
    hatSteps: Object.freeze([0.58, 0.4, 0.66, 0.58, 0.4, 0.66, 0.64, 0.42, 0.68, 0.44, 0.66, 0.44, 0.74, 0.52]),
    tensionHatSteps: Object.freeze([0.76, 0.58, 0.84, 0.76, 0.58, 0.84, 0.82, 0.62, 0.86, 0.64, 0.84, 0.66, 0.9, 0.74]),
    tomSteps: Object.freeze([0, 0, 0, 0, 0, 0.56, 0, 0.52, 0, 0.6, 0, 0, 0.66, 0.7]),
    percTone: Object.freeze({ kickFreq: 116, kickEnd: 37, snareFreq: 1760, hatFreq: 6800, tomFreq: 162 }),
    fxLayer: Object.freeze({
      style: 'octatonicWarp',
      shimmerSemis: Object.freeze([3, 6, 9]), // diminished chord cluster
      sweepStartHz: 2800,
      sweepEndHz: 560,
      stabSteps: Object.freeze([0, 6, 10]),
      warpRatio: 0.89, // downward pitch-bent stabs
    }),
  }),

  act8: Object.freeze({
    id: 'act8',
    name: 'Eclipse Gate Singularity',
    biome: 'Peak Unreal Eclipse',
    mode: 'B Phrygian + Bitonal Fifths',
    bpm: 160,
    cycleSteps: 16,
    swingSec: 0.002,
    rootMidi: 35, // B1
    scale: Object.freeze([0, 1, 3, 5, 7, 8, 10]), // B Phrygian: B C D E F# G A
    barRoots: Object.freeze([0, 1, 0, 4]), // B - C(b2!) - B - F# relentless eclipse Phrygian
    isAmbient: false,
    padWave: 'sawtooth',
    padFifthSemis: 7,
    padDetuneCents: 24, // wide bitonal/detuned fifths
    padFilterHz: 1480,
    lfoRateHz: 0.48,
    lfoDepthHz: 560,
    bassStyle: 'warpBass',
    bassWave: 'sawtooth',
    bassOctave: 0,
    bassFilterHz: 860,
    leadStyle: 'eclipseLead',
    arpWave: 'sawtooth',
    leadOctave: 2,
    swellStyle: 'eclipseDissonance',
    percStyle: 'doubleTime',
    delaySend: 0.35,
    baseFilterHz: 2550,
    tensionFilterHz: 3650,
    bassPattern: Object.freeze([0, 0, 7, 1, 0, 0, 4, 1, 0, 7, 1, 4, 5, 4, 1, 0]),
    arpPattern: Object.freeze([0, 4, 7, 8, 7, 4, 1, 4, 0, 4, 8, 11, 8, 7, 4, 1]),
    arpPatternB: Object.freeze([7, 8, 7, 4, 5, 4, 1, 0, 4, 7, 8, 12, 11, 8, 7, 1]),
    swellPattern: Object.freeze([0, null, null, null, 1, null, null, null, 4, null, null, null, 5, null, null, null]),
    counterMotifPattern: Object.freeze([7, 8, 7, 4, 8, 11, 8, 7, 7, 8, 12, 11, 8, 7, 4, 1]),
    // Relentless double-time percussion accents
    kickSteps: Object.freeze([1, 0.62, 0.75, 0, 0.94, 0, 0.78, 0.68, 1, 0.64, 0.8, 0, 0.96, 0.62, 0.84, 0.74]),
    snareSteps: Object.freeze([0, 0, 0.56, 0, 0.94, 0, 0.54, 0.44, 0, 0, 0.58, 0.42, 0.98, 0, 0.62, 0.54]),
    hatSteps: Object.freeze([0.62, 0.48, 0.74, 0.52, 0.62, 0.48, 0.76, 0.54, 0.62, 0.48, 0.74, 0.52, 0.68, 0.56, 0.82, 0.64]),
    tensionHatSteps: Object.freeze([0.8, 0.64, 0.9, 0.7, 0.8, 0.64, 0.92, 0.72, 0.8, 0.64, 0.9, 0.7, 0.86, 0.74, 0.96, 0.82]),
    tomSteps: Object.freeze([0, 0, 0.52, 0, 0, 0.56, 0, 0.58, 0, 0, 0.54, 0, 0, 0.66, 0.76, 0.82]),
    percTone: Object.freeze({ kickFreq: 112, kickEnd: 34, snareFreq: 1920, hatFreq: 7700, tomFreq: 138 }),
    fxLayer: Object.freeze({
      style: 'eclipseBitonal',
      shimmerSemis: Object.freeze([1, 6, 7]), // minor 2nd + tritone + detuned fifth
      sweepStartHz: 620,
      sweepEndHz: 3600,
      stabSteps: Object.freeze([0, 4, 8, 12, 14]),
      warpRatio: 1.11,
    }),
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
  runOutcome: null,
};
let activeTrackId = null;
let musicTensionLevel = 0;
let musicTimerId = null;
let musicStepIndex = 0;
let musicBarIndex = 0;

/* Dual-deck drop-in file music player state (kept strictly out of gameState) */
let musicTrackCatalog = MUSIC_TRACKS_BY_LOCATION;
let musicPlaybackMode = 'none'; // 'none' | 'procedural' | 'file'
let fileDecks = null;
let activeDeckIndex = -1;
let activeCrossfade = null;
let fileCrossfadeTimerId = null;
let fileMonitorTimerId = null;
let filePlaybackAutoplayBlocked = false;
let filePausedByHidden = false;
let visibilityListenerAttached = false;
let locationPlaylists = new Map();
let failedTrackUrls = new Set();
let customMusicTrackRng = null;

/* Bandwidth-aware drop-in SFX buffer cache & loader state (strictly out of gameState) */
let sfxFileCatalog = SFX_FILES_BY_KEY;
let sfxBufferCache = new Map();
let sfxPendingFetches = new Map();
let sfxFailedUrls = new Set();
let sfxConsecutiveFailures = 0;
let sfxNetworkDegraded = false;
let sfxLastVariantByKey = new Map();
let sfxGestureUnlocked = false;

/* Lookahead clock & active voice polyphony tracker */
let nextStepTimeSec = 0;
let virtualAudioTimeSec = 0;
let lastObservedCtxTimeSec = 0;
let lastTickWallMs = 0;
let activeMusicVoices = [];
let resolvedOutcomeChordFor = null;

let lastLowHpPulseAt = -Infinity;

function isAmbientTrackId(trackId) {
  return trackId === CITY_ID || trackId === TITLE_MUSIC_ID;
}

function supportsProceduralMusic(trackId) {
  return trackId !== TITLE_MUSIC_ID && Boolean(MUSIC_PROFILES[trackId]);
}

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
  } else if (mode === 'exponential' && typeof param.exponentialRampToValueAtTime === 'function') {
    param.exponentialRampToValueAtTime(Math.max(MIN_RAMP_VALUE, value), time);
  } else if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(value, time);
  }
}

function getEffectiveBpm(profile, runOutcome) {
  if (!profile) return 0;
  if (profile.isAmbient) return profile.bpm;
  if (runOutcome === RUN_OUTCOMES.DEFEAT) {
    return Math.round(profile.bpm * 0.68);
  }
  if (runOutcome === RUN_OUTCOMES.RETREAT) {
    return Math.round(profile.bpm * 0.76);
  }
  if (runOutcome === RUN_OUTCOMES.VICTORY) {
    return Math.round(profile.bpm * 0.88);
  }
  return profile.bpm;
}

function getMusicTargetGain(trackId, tensionLevel, isPaused, runOutcome, isActBoss = false) {
  if (musicMuted) return 0;
  const isAmbient = isAmbientTrackId(trackId);
  if (!isAmbient && runOutcome === RUN_OUTCOMES.VICTORY) {
    return MUSIC_GAIN_VICTORY;
  }
  if (!isAmbient && (runOutcome === RUN_OUTCOMES.DEFEAT || runOutcome === RUN_OUTCOMES.RETREAT)) {
    return MUSIC_GAIN_DEFEAT;
  }
  if (isPaused) return MUSIC_GAIN_PAUSED;
  if (isAmbient) return MUSIC_GAIN_CITY;
  if (isActBoss) return MUSIC_GAIN_ACT_BOSS;
  return tensionLevel > 0 ? MUSIC_GAIN_TENSION : MUSIC_GAIN_NORMAL;
}

function getMusicTargetFilterHz(profile, tensionLevel, isPaused, runOutcome) {
  if (!profile.isAmbient) {
    if (runOutcome === RUN_OUTCOMES.DEFEAT) return MUSIC_FILTER_DEFEAT_HZ;
    if (runOutcome === RUN_OUTCOMES.RETREAT) return MUSIC_FILTER_RETREAT_HZ;
    if (runOutcome === RUN_OUTCOMES.VICTORY) return MUSIC_FILTER_VICTORY_HZ;
  }
  if (isPaused) return MUSIC_FILTER_PAUSED_HZ;
  if (profile.isAmbient || tensionLevel <= 0) return profile.baseFilterHz;
  if (tensionLevel >= 2) return profile.tensionFilterHz + 360;
  return profile.tensionFilterHz;
}

function getMusicTargetFilterQ(profile, tensionLevel, isLowHp, isPaused, runOutcome) {
  if (isPaused || runOutcome) return 0.9;
  if (profile.isAmbient) return 0.85;
  let q = tensionLevel >= 2 ? 2.0 : (tensionLevel === 1 ? 1.45 : 1.0);
  if (isLowHp) q += 0.45;
  return q;
}

function getFileMusicTargetFilterHz(trackId, isLowHp, isPaused, runOutcome) {
  const isAmbient = isAmbientTrackId(trackId);
  if (!isAmbient) {
    if (runOutcome === RUN_OUTCOMES.DEFEAT) return FILE_FILTER_DEFEAT_HZ;
    if (runOutcome === RUN_OUTCOMES.RETREAT) return FILE_FILTER_RETREAT_HZ;
    if (runOutcome === RUN_OUTCOMES.VICTORY) return FILE_FILTER_VICTORY_HZ;
  }
  if (isPaused) return FILE_FILTER_PAUSED_HZ;
  if (!isAmbient && isLowHp) return FILE_FILTER_LOW_HP_HZ;
  return FILE_FILTER_OPEN_HZ;
}

function getFileMusicTargetFilterQ(trackId, isLowHp, isPaused, runOutcome) {
  const isAmbient = isAmbientTrackId(trackId);
  if (isPaused || (!isAmbient && runOutcome)) return 0.85;
  if (!isAmbient && isLowHp) return 1.6;
  return 0.7;
}

function syncFileDeckOutputs({ rampSec = 0 } = {}) {
  if (!fileDecks) return;
  for (const deck of fileDecks) {
    if (deck.audio) {
      applyDeckOutputGain(deck, { rampSec });
    }
  }
}

function applyBusGainsAndFilter({ smooth = false } = {}) {
  const trackId = activeTrackId || CITY_ID;
  const profile = MUSIC_PROFILES[trackId] || MUSIC_PROFILES[CITY_ID];
  const isAmbient = isAmbientTrackId(trackId);
  const outcome = isAmbient ? null : musicContext.runOutcome;
  const targetMusicGain = getMusicTargetGain(
    trackId,
    musicTensionLevel,
    musicContext.isPaused,
    outcome,
    musicContext.isActBoss,
  );

  // Sync unrouted/fallback HTMLAudioElement volume & mute state even when AudioContext is unavailable
  syncFileDeckOutputs({ rampSec: smooth ? 0.16 : 0 });

  if (!audioGraph) return;
  const {
    ctx,
    sfxGain,
    musicGain,
    musicFilter,
    fileMusicFilter,
    padFilter,
    padLfo,
    padLfoGain,
  } = audioGraph;
  const now = ctx.currentTime || 0;
  const targetFilterHz = getMusicTargetFilterHz(profile, musicTensionLevel, musicContext.isPaused, outcome);
  const targetQ = getMusicTargetFilterQ(
    profile,
    musicTensionLevel,
    musicContext.isLowHp,
    musicContext.isPaused,
    outcome,
  );
  const targetFileFilterHz = getFileMusicTargetFilterHz(
    trackId,
    musicContext.isLowHp,
    musicContext.isPaused,
    outcome,
  );
  const targetFileFilterQ = getFileMusicTargetFilterQ(
    trackId,
    musicContext.isLowHp,
    musicContext.isPaused,
    outcome,
  );

  try {
    safeSetParam(sfxGain.gain, sfxMuted ? 0 : SFX_BUS_GAIN, now);
    if (musicMuted || !smooth) {
      safeSetParam(musicGain.gain, targetMusicGain, now);
    } else {
      safeRampParam(musicGain.gain, targetMusicGain, now + 0.18, 'linear');
    }

    if (musicFilter) {
      if (smooth) {
        safeRampParam(musicFilter.frequency, targetFilterHz, now + 0.22, 'exponential');
      } else {
        safeSetParam(musicFilter.frequency, targetFilterHz, now);
      }
      safeSetParam(musicFilter.Q, targetQ, now);
    }

    if (fileMusicFilter) {
      if (smooth) {
        safeRampParam(fileMusicFilter.frequency, targetFileFilterHz, now + 0.24, 'exponential');
      } else {
        safeSetParam(fileMusicFilter.frequency, targetFileFilterHz, now);
      }
      safeSetParam(fileMusicFilter.Q, targetFileFilterQ, now);
    }

    if (padFilter) {
      safeSetParam(padFilter.frequency, profile.padFilterHz, now);
    }
    if (padLfo) {
      safeSetParam(padLfo.frequency, profile.lfoRateHz || 0.2, now);
    }
    if (padLfoGain) {
      safeSetParam(padLfoGain.gain, profile.lfoDepthHz || 240, now);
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
      // Keep masterGain [0], sfxGain [1], musicGain [2] first for deterministic bus inspection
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
        fileMusicFilter: null,
        fileMusicInput: null,
        limiter,
        musicSubgraphReady: false,
        trackBus: null,
        padInput: musicInput,
        padFilter: null,
        padLfo: null,
        padLfoGain: null,
        delayInput: null,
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

/* Lazily builds the shared Pad LFO filter bus and stereo Ping-Pong Delay send network
 * only when music playback initializes, keeping SFX-only sessions ultra-lean. */
function ensureMusicSubgraph(graph) {
  if (!graph || graph.musicSubgraphReady) return;
  graph.musicSubgraphReady = true;

  const { ctx, musicInput } = graph;
  const now = ctx.currentTime || 0;

  // 1. Slow LFO-modulated lowpass bus for Warm Pad / Drone fifths
  if (typeof ctx.createBiquadFilter === 'function') {
    try {
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      safeSetParam(padFilter.frequency, 1050, now);
      safeSetParam(padFilter.Q, 1.25, now);
      padFilter.connect(musicInput);
      graph.padFilter = padFilter;
      graph.padInput = padFilter;

      if (typeof ctx.createOscillator === 'function' && padFilter.frequency) {
        const padLfo = ctx.createOscillator();
        const padLfoGain = ctx.createGain();
        padLfo.type = 'sine';
        safeSetParam(padLfo.frequency, 0.22, now);
        safeSetParam(padLfoGain.gain, 260, now);
        padLfo.connect(padLfoGain);
        padLfoGain.connect(padFilter.frequency);
        padLfo.start(now);
        graph.padLfo = padLfo;
        graph.padLfoGain = padLfoGain;
      }
    } catch {
      graph.padInput = musicInput;
    }
  }

  // 2. Short stereo / ping-pong DelayNode send network (Act 3 icy taps, Act 5 stone echo, Acts 6-8 shimmer)
  if (typeof ctx.createDelay === 'function') {
    try {
      const delayInput = ctx.createGain();
      safeSetParam(delayInput.gain, 0.85, now);

      const delayL = ctx.createDelay(1.0);
      const delayR = ctx.createDelay(1.0);
      safeSetParam(delayL.delayTime, 0.145, now);
      safeSetParam(delayR.delayTime, 0.215, now);

      const fbL = ctx.createGain();
      const fbR = ctx.createGain();
      safeSetParam(fbL.gain, 0.3, now);
      safeSetParam(fbR.gain, 0.28, now);

      let dampNode = musicInput;
      if (typeof ctx.createBiquadFilter === 'function') {
        const damp = ctx.createBiquadFilter();
        damp.type = 'lowpass';
        safeSetParam(damp.frequency, 2600, now);
        safeSetParam(damp.Q, 0.7, now);
        damp.connect(musicInput);
        dampNode = damp;
      }

      delayInput.connect(delayL);
      delayL.connect(delayR);
      delayR.connect(fbL);
      fbL.connect(delayL);
      delayL.connect(fbR);
      fbR.connect(delayR);

      if (typeof ctx.createStereoPanner === 'function') {
        const panL = ctx.createStereoPanner();
        const panR = ctx.createStereoPanner();
        safeSetParam(panL.pan, -0.58, now);
        safeSetParam(panR.pan, 0.58, now);
        delayL.connect(panL);
        delayR.connect(panR);
        panL.connect(dampNode);
        panR.connect(dampNode);
      } else {
        delayL.connect(dampNode);
        delayR.connect(dampNode);
      }

      graph.delayInput = delayInput;
    } catch {
      graph.delayInput = null;
    }
  }
}

/* Lazily builds a wide-bandpass/lowpass BiquadFilterNode feeding musicGain for
 * streamed drop-in music tracks so normal playback stays full-range while Low-HP,
 * pause, victory, retreat, and defeat dynamically shape tone without affecting SFX. */
function ensureFileMusicBus(graph) {
  if (!graph) return null;
  if (graph.fileMusicInput) return graph.fileMusicInput;
  const { ctx, musicGain } = graph;
  const now = ctx.currentTime || 0;
  if (typeof ctx.createBiquadFilter === 'function') {
    try {
      const fileFilter = ctx.createBiquadFilter();
      fileFilter.type = 'lowpass';
      safeSetParam(fileFilter.frequency, FILE_FILTER_OPEN_HZ, now);
      safeSetParam(fileFilter.Q, 0.7, now);
      fileFilter.connect(musicGain);
      graph.fileMusicFilter = fileFilter;
      graph.fileMusicInput = fileFilter;
      return fileFilter;
    } catch {
      // Fall back directly to musicGain if filter creation fails
    }
  }
  graph.fileMusicInput = musicGain;
  return musicGain;
}

function fadeOutProceduralTrackBus(graph, fadeOutSec = 0.05) {
  if (!graph || !graph.trackBus) return;
  const now = graph.ctx.currentTime || 0;
  const dur = Math.max(0.02, fadeOutSec);
  try {
    safeRampParam(graph.trackBus.dry.gain, 0, now + dur, 'linear');
    safeRampParam(graph.trackBus.pad.gain, 0, now + dur + 0.01, 'linear');
  } catch {
    // Ignore fadeout errors
  }
  graph.trackBus = null;
}

function rotateTrackBus(graph, { fadeOutSec = 0.04, fadeInSec = 0 } = {}) {
  if (!graph) return null;
  ensureMusicSubgraph(graph);
  const { ctx, musicInput, padInput } = graph;
  const now = ctx.currentTime || 0;

  if (graph.trackBus) {
    fadeOutProceduralTrackBus(graph, fadeOutSec);
  }

  try {
    const dry = ctx.createGain();
    const pad = ctx.createGain();
    if (fadeInSec > 0) {
      safeSetParam(dry.gain, 0, now);
      safeSetParam(pad.gain, 0, now);
      safeRampParam(dry.gain, 1, now + fadeInSec, 'linear');
      safeRampParam(pad.gain, 1, now + fadeInSec, 'linear');
    } else {
      safeSetParam(dry.gain, 1, now);
      safeSetParam(pad.gain, 1, now);
    }
    dry.connect(musicInput);
    pad.connect(padInput || musicInput);
    graph.trackBus = { dry, pad };
    return graph.trackBus;
  } catch {
    graph.trackBus = null;
    return null;
  }
}

function getNoiseBuffer(ctx) {
  if (noiseBufferCache) return noiseBufferCache;
  if (typeof ctx.createBuffer !== 'function') return null;
  try {
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.max(256, Math.min(sampleRate, 44100));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    // Deterministic fast LCG noise so it never depends on crypto and stays lightweight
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

function pruneFinishedVoices(nowAudioSec) {
  if (activeMusicVoices.length === 0) return;
  activeMusicVoices = activeMusicVoices.filter((v) => v.endTime > nowAudioSec);
}

function canSpawnMusicVoice(nowAudioSec, { essential = false } = {}) {
  pruneFinishedVoices(nowAudioSec);
  if (essential) {
    return activeMusicVoices.length < MAX_ACTIVE_MUSIC_VOICES + 4;
  }
  return activeMusicVoices.length < MAX_ACTIVE_MUSIC_VOICES;
}

function registerMusicVoice(sourceNode, chainNodes, endTime) {
  const entry = { endTime };
  activeMusicVoices.push(entry);
  if (sourceNode && 'onended' in sourceNode) {
    sourceNode.onended = () => {
      entry.endTime = -1;
      for (const node of chainNodes) {
        if (node && typeof node.disconnect === 'function') {
          try {
            node.disconnect();
          } catch {
            // Ignore disconnect errors
          }
        }
      }
    };
  }
}

/* --- Core Synthesis Primitives ------------------------------------------- */
function scheduleTone(graph, dest, {
  freq,
  endFreq,
  when = null,
  startOffset = 0,
  duration = 0.12,
  type = 'triangle',
  gain = 0.14,
  attack = 0.004,
  detune = 0,
  pan = 0,
  filterType = null,
  filterFreq = 1800,
  filterEndFreq = null,
  filterQ = 1,
  delaySend = 0,
  trackMusicVoice = false,
  essentialVoice = false,
}) {
  const { ctx } = graph;
  try {
    const baseTime = when !== null ? Math.max(ctx.currentTime || 0, when) : (ctx.currentTime || 0);
    const t0 = baseTime + Math.max(0, startOffset);
    if (trackMusicVoice && !canSpawnMusicVoice(t0, { essential: essentialVoice })) {
      return false;
    }

    const dur = Math.max(0.015, duration);
    const t1 = t0 + dur;
    const atk = Math.min(dur * 0.45, Math.max(0.002, attack));

    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    const chain = [osc, amp];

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

    let lastNode = osc;
    if (filterType && typeof ctx.createBiquadFilter === 'function') {
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      safeSetParam(filter.frequency, Math.max(40, filterFreq), t0);
      if (filterEndFreq && filterEndFreq > 0) {
        safeRampParam(filter.frequency, Math.max(40, filterEndFreq), t1, 'exponential');
      }
      safeSetParam(filter.Q, filterQ, t0);
      lastNode.connect(filter);
      lastNode = filter;
      chain.push(filter);
    }

    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      safeSetParam(panner.pan, Math.max(-1, Math.min(1, pan)), t0);
      lastNode.connect(panner);
      lastNode = panner;
      chain.push(panner);
    }

    lastNode.connect(amp);
    amp.connect(dest);

    if (delaySend > 0 && graph.delayInput) {
      const send = ctx.createGain();
      safeSetParam(send.gain, delaySend, t0);
      amp.connect(send);
      send.connect(graph.delayInput);
      chain.push(send);
    }

    osc.start(t0);
    osc.stop(t1 + 0.01);
    if (trackMusicVoice) {
      registerMusicVoice(osc, chain, t1 + 0.015);
    }
    return true;
  } catch {
    return false;
  }
}

function scheduleNoise(graph, dest, {
  when = null,
  startOffset = 0,
  duration = 0.07,
  gain = 0.1,
  attack = 0.003,
  pan = 0,
  filterType = 'bandpass',
  filterFreq = 2400,
  filterEndFreq = null,
  filterQ = 1.2,
  delaySend = 0,
  trackMusicVoice = false,
  essentialVoice = false,
}) {
  const { ctx } = graph;
  if (typeof ctx.createBufferSource !== 'function') return false;
  const buffer = getNoiseBuffer(ctx);
  if (!buffer) return false;

  try {
    const baseTime = when !== null ? Math.max(ctx.currentTime || 0, when) : (ctx.currentTime || 0);
    const t0 = baseTime + Math.max(0, startOffset);
    if (trackMusicVoice && !canSpawnMusicVoice(t0, { essential: essentialVoice })) {
      return false;
    }

    const dur = Math.max(0.015, duration);
    const t1 = t0 + dur;
    const atk = Math.min(dur * 0.4, Math.max(0.002, attack));

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const amp = ctx.createGain();
    const chain = [src, amp];
    safeSetParam(amp.gain, MIN_RAMP_VALUE, t0);
    safeRampParam(amp.gain, Math.max(MIN_RAMP_VALUE, gain), t0 + atk, 'linear');
    safeRampParam(amp.gain, MIN_RAMP_VALUE, t1, 'exponential');

    let lastNode = src;
    if (typeof ctx.createBiquadFilter === 'function') {
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      safeSetParam(filter.frequency, Math.max(40, filterFreq), t0);
      if (filterEndFreq && filterEndFreq > 0) {
        safeRampParam(filter.frequency, Math.max(40, filterEndFreq), t1, 'exponential');
      }
      safeSetParam(filter.Q, filterQ, t0);
      lastNode.connect(filter);
      lastNode = filter;
      chain.push(filter);
    }

    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      safeSetParam(panner.pan, Math.max(-1, Math.min(1, pan)), t0);
      lastNode.connect(panner);
      lastNode = panner;
      chain.push(panner);
    }

    lastNode.connect(amp);
    amp.connect(dest);

    if (delaySend > 0 && graph.delayInput) {
      const send = ctx.createGain();
      safeSetParam(send.gain, delaySend, t0);
      amp.connect(send);
      send.connect(graph.delayInput);
      chain.push(send);
    }

    src.start(t0);
    src.stop(t1 + 0.01);
    if (trackMusicVoice) {
      registerMusicVoice(src, chain, t1 + 0.015);
    }
    return true;
  } catch {
    return false;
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
  if (!sfxMuted && sfxGestureUnlocked) {
    preloadDiscoveredSfx();
  }
}

export function setMusicMuted(nextMuted) {
  const prev = musicMuted;
  musicMuted = Boolean(nextMuted);
  saveAudioPreferences({ sfxMuted, musicMuted });

  if (musicMuted) {
    stopMusicScheduler();
    pauseFilePlaybackForMute();
    applyBusGainsAndFilter();
  } else {
    applyBusGainsAndFilter();
    if (prev && musicContext.locationId) {
      ensureAudioGraph({ resume: true });
      resumeOrStartMusicFor(activeTrackId || resolveTrackId(musicContext.locationId));
    }
  }
}

/* Legacy/master helpers retained for backwards compatibility */
export function setAudioMuted(nextMuted) {
  const flag = Boolean(nextMuted);
  sfxMuted = flag;
  musicMuted = flag;
  saveAudioPreferences({ sfxMuted, musicMuted });

  if (flag) {
    stopMusicScheduler();
    pauseFilePlaybackForMute();
    applyBusGainsAndFilter();
  } else {
    applyBusGainsAndFilter();
    if (musicContext.locationId) {
      ensureAudioGraph({ resume: true });
      resumeOrStartMusicFor(activeTrackId || resolveTrackId(musicContext.locationId));
    }
    if (sfxGestureUnlocked) {
      preloadDiscoveredSfx();
    }
  }
}

export function isAudioMuted() {
  return sfxMuted && musicMuted;
}

export function unlockAudio() {
  sfxGestureUnlocked = true;
  const graph = ensureAudioGraph({ resume: true });
  if (!graph) {
    if (!musicMuted && musicContext.locationId && filePlaybackAutoplayBlocked) {
      filePlaybackAutoplayBlocked = false;
      startMusicForLocation(activeTrackId || resolveTrackId(musicContext.locationId), {
        isLocationTransition: false,
      });
    }
    return false;
  }

  if (fileDecks) {
    for (const deck of fileDecks) {
      if (deck.audio && !deck.routedToGraph) {
        attachDeckToAudioGraph(deck, graph);
      }
    }
  }

  applyBusGainsAndFilter();
  if (!musicMuted && musicContext.locationId) {
    const trackId = activeTrackId || resolveTrackId(musicContext.locationId);
    if (filePlaybackAutoplayBlocked) {
      filePlaybackAutoplayBlocked = false;
      startMusicForLocation(trackId, { isLocationTransition: false });
    } else if (!isAnyMusicPlaying()) {
      startMusicForLocation(trackId, { isLocationTransition: false });
    }
  }
  if (!sfxMuted) {
    preloadDiscoveredSfx();
  }
  return true;
}

/* --- Multi-Voice Procedural Fantasy Sequencer ---------------------------- */
function resolveTrackId(locationId) {
  if (locationId === TITLE_MUSIC_ID) {
    return TITLE_MUSIC_ID;
  }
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
  if (isAmbientTrackId(resolveTrackId(locationId))) return 0;
  if (isActBoss || (isMiniBoss && isLowHp)) return 2;
  if (isMiniBoss || isLowHp) return 1;
  return 0;
}

function stopMusicScheduler() {
  if (musicTimerId !== null) {
    clearInterval(musicTimerId);
    musicTimerId = null;
  }
  activeMusicVoices = [];
}

function advanceSequencerClock(graph) {
  const rawCtxTime = graph.ctx.currentTime || 0;
  const nowWallMs = Date.now();
  if (rawCtxTime > lastObservedCtxTimeSec + 0.0001) {
    virtualAudioTimeSec = rawCtxTime;
    lastObservedCtxTimeSec = rawCtxTime;
    lastTickWallMs = nowWallMs;
  } else if (nowWallMs > lastTickWallMs) {
    const deltaSec = Math.min(0.45, Math.max(0, (nowWallMs - lastTickWallMs) / 1000));
    virtualAudioTimeSec += deltaSec;
    lastTickWallMs = nowWallMs;
  }
  return Math.max(rawCtxTime, virtualAudioTimeSec);
}

/* Voice 1: Detuned triangle/sine fifths Warm Pad / Drone routed through LFO filter bus */
function schedulePadDroneVoice(graph, padDest, profile, barRootDeg, step, stepSec, when, outcome) {
  const halfCycle = Math.floor(profile.cycleSteps / 2);
  if (step !== 0 && !(profile.isAmbient && step === halfCycle)) return;

  const chordDeg = step === 0 ? barRootDeg : barRootDeg + 2;
  const padOctave = profile.isAmbient ? 0 : 1;
  const rootFreq = scaleFreq(profile, chordDeg, padOctave);
  const fifthFreq = rootFreq * (2 ** (profile.padFifthSemis / 12));
  const dur = stepSec * (profile.isAmbient ? (halfCycle + 1.4) : (profile.cycleSteps * 0.92));
  const baseGain = outcome
    ? 0.05
    : (profile.isAmbient ? 0.072 : 0.054);

  scheduleTone(graph, padDest, {
    freq: rootFreq,
    when,
    duration: dur,
    type: profile.padWave,
    gain: baseGain,
    attack: Math.min(0.28, dur * 0.25),
    detune: -profile.padDetuneCents,
    pan: -0.26,
    filterType: 'lowpass',
    filterFreq: profile.padFilterHz,
    filterEndFreq: profile.padFilterHz * 1.22,
    filterQ: 1.1,
    delaySend: profile.delaySend * 0.35,
    trackMusicVoice: true,
    essentialVoice: true,
  });

  scheduleTone(graph, padDest, {
    freq: fifthFreq,
    when,
    duration: dur,
    type: profile.isAmbient ? 'sine' : profile.padWave,
    gain: baseGain * 0.84,
    attack: Math.min(0.32, dur * 0.28),
    detune: profile.padDetuneCents,
    pan: 0.26,
    filterType: 'lowpass',
    filterFreq: profile.padFilterHz * 1.1,
    delaySend: profile.delaySend * 0.35,
    trackMusicVoice: true,
  });

  // Act 8 bitonal minor-second shadow drone
  if (profile.id === 'act8' && !outcome) {
    scheduleTone(graph, padDest, {
      freq: rootFreq * (2 ** (1 / 12)),
      when,
      duration: dur * 0.72,
      type: 'triangle',
      gain: 0.028,
      attack: 0.18,
      detune: 19,
      pan: 0.35,
      filterType: 'bandpass',
      filterFreq: 960,
      filterQ: 2.0,
      trackMusicVoice: true,
    });
  }
}

/* Voice 2: Rhythmic Ostinato Bass (octave/fifth/modal pulses tailored per biome) */
function scheduleOstinatoBassVoice(graph, dryDest, profile, barRootDeg, step, stepSec, when, tension, outcome) {
  const relDeg = profile.bassPattern[step];
  if (relDeg === null || relDeg === undefined) return;
  if (outcome === RUN_OUTCOMES.VICTORY && step % 4 !== 0) return;

  const deg = relDeg + barRootDeg;
  const freq = scaleFreq(profile, deg, profile.bassOctave);
  const isCello = profile.bassStyle === 'cello';
  const isLute = profile.bassStyle === 'luteBass';
  const isWarp = profile.bassStyle === 'warpBass';
  const accent = step % 4 === 0 ? 1.0 : 0.84;

  scheduleTone(graph, dryDest, {
    freq: isWarp ? freq * 1.035 : freq,
    endFreq: isWarp ? freq : null,
    when,
    duration: stepSec * (isLute ? 2.4 : (isCello ? 1.95 : 1.35)),
    type: profile.bassWave,
    gain: (isLute ? 0.115 : 0.145) * accent,
    attack: isCello ? 0.024 : (isLute ? 0.01 : 0.005),
    detune: isCello ? -5 : 0,
    filterType: 'lowpass',
    filterFreq: (profile.bassFilterHz + tension * 130) * (step % 4 === 0 ? 1.25 : 0.95),
    filterEndFreq: Math.max(160, profile.bassFilterHz * 0.55),
    filterQ: isWarp ? 2.3 : (isCello ? 1.9 : 1.45),
    trackMusicVoice: true,
    essentialVoice: true,
  });

  // Reinforce low sub-fundamental on downbeats so small phone speakers + headphones both feel weight
  if (!profile.isAmbient && step % 4 === 0 && !outcome) {
    scheduleTone(graph, dryDest, {
      freq: Math.max(36, freq),
      when,
      duration: stepSec * 1.15,
      type: 'sine',
      gain: 0.075,
      attack: 0.006,
      trackMusicVoice: true,
    });
  }
}

/* Voice 3: Plucked Lead / Arpeggio + Biome Brass/Horn/Woodwind Swells */
function scheduleLeadAndSwellVoices(
  graph,
  dryDest,
  profile,
  barRootDeg,
  barIdx,
  step,
  stepSec,
  when,
  tension,
  outcome,
) {
  if (outcome === RUN_OUTCOMES.DEFEAT || outcome === RUN_OUTCOMES.RETREAT) return;
  if (outcome === RUN_OUTCOMES.VICTORY && step % 4 !== 0) return;

  const pattern = barIdx % 2 === 1 && profile.arpPatternB ? profile.arpPatternB : profile.arpPattern;
  const arpDeg = pattern[step];
  if (arpDeg !== null && arpDeg !== undefined) {
    const freq = scaleFreq(profile, arpDeg + barRootDeg, profile.leadOctave);
    const pan = ((step % 4) - 1.5) * 0.16;

    if (profile.leadStyle === 'crystalBell' || profile.leadStyle === 'spireBell') {
      // Crystalline FM-like bell pluck + glassy upper partial routed to ping-pong delay
      scheduleTone(graph, dryDest, {
        freq,
        when,
        duration: stepSec * 1.65,
        type: 'triangle',
        gain: 0.076,
        attack: 0.003,
        pan,
        filterType: 'lowpass',
        filterFreq: 3600,
        filterEndFreq: 1100,
        filterQ: 1.8,
        delaySend: profile.delaySend,
        trackMusicVoice: true,
      });
      scheduleTone(graph, dryDest, {
        freq: freq * (profile.leadStyle === 'crystalBell' ? 2.996 : 2.414),
        when,
        duration: stepSec * 0.85,
        type: 'sine',
        gain: 0.032,
        attack: 0.002,
        pan: -pan,
        delaySend: profile.delaySend * 0.8,
        trackMusicVoice: true,
      });
    } else if (profile.leadStyle === 'eerieWind') {
      // Haunting dark-forest woodwind/sine glide
      scheduleTone(graph, dryDest, {
        freq: freq * 0.986,
        endFreq: freq,
        when,
        duration: stepSec * 2.1,
        type: step % 2 === 0 ? 'sine' : 'triangle',
        gain: 0.074,
        attack: 0.028,
        detune: 6,
        pan,
        filterType: 'lowpass',
        filterFreq: 1950,
        filterQ: 2.1,
        delaySend: profile.delaySend,
        trackMusicVoice: true,
      });
    } else if (profile.leadStyle === 'octatonicStab') {
      // Angular pitch-bent stab for Act 7 space distortion
      const bendStart = step % 3 === 0 ? freq * 1.08 : freq;
      scheduleTone(graph, dryDest, {
        freq: bendStart,
        endFreq: freq,
        when,
        duration: stepSec * 1.15,
        type: 'sawtooth',
        gain: 0.072,
        attack: 0.004,
        pan,
        filterType: 'lowpass',
        filterFreq: 2900 + tension * 280,
        filterEndFreq: 720,
        filterQ: 2.8,
        delaySend: profile.delaySend,
        trackMusicVoice: true,
      });
    } else {
      // Harp / Lute / Oud / Cavern Brass / Eclipse Lead resonant lowpass pluck
      const isHarp = profile.leadStyle === 'harp';
      const isOud = profile.leadStyle === 'oud';
      scheduleTone(graph, dryDest, {
        freq,
        when,
        duration: stepSec * (isHarp ? 2.6 : (isOud ? 1.15 : 1.35)),
        type: profile.arpWave,
        gain: isHarp ? 0.082 : 0.074,
        attack: isHarp ? 0.006 : 0.004,
        detune: profile.id === 'act8' ? 11 : 0,
        pan,
        filterType: 'lowpass',
        filterFreq: isHarp ? 2500 : (2700 + tension * 320),
        filterEndFreq: isHarp ? 780 : (isOud ? 620 : 840),
        filterQ: isOud ? 2.7 : 2.1,
        delaySend: profile.delaySend,
        trackMusicVoice: true,
      });
      if (isHarp && step % 2 === 0) {
        scheduleTone(graph, dryDest, {
          freq: freq * 2,
          when,
          duration: stepSec * 1.5,
          type: 'sine',
          gain: 0.026,
          attack: 0.005,
          pan: -pan,
          delaySend: profile.delaySend,
          trackMusicVoice: true,
        });
      }
    }
  }

  // Signature biome swells (Act 1 horn fifths, Act 2 smoldering brass, Act 5 cavern brass, Act 8 dissonant swells, City flute)
  const swellDeg = profile.swellPattern?.[step];
  if (swellDeg !== null && swellDeg !== undefined && !outcome) {
    // Act 5 bar 4 injects Aeolian minor-6th (Bb = +8 semitones) for brooding underground weight
    const aeolianInflect = profile.id === 'act5' && barIdx === 3 && swellDeg === 6 ? -1 : 0;
    const swellFreq = scaleFreq(profile, swellDeg + barRootDeg, 1, aeolianInflect);
    const isPastoral = profile.isAmbient;
    const swellDur = stepSec * (isPastoral ? 4.2 : 3.4);

    scheduleTone(graph, dryDest, {
      freq: swellFreq,
      when,
      duration: swellDur,
      type: isPastoral ? 'sine' : 'sawtooth',
      gain: isPastoral ? 0.052 : 0.058,
      attack: Math.min(0.16, swellDur * 0.36),
      detune: -6,
      pan: -0.18,
      filterType: 'lowpass',
      filterFreq: isPastoral ? 1350 : 620,
      filterEndFreq: isPastoral ? 1650 : 1850,
      filterQ: 1.6,
      delaySend: profile.delaySend * 0.7,
      trackMusicVoice: true,
    });

    // Layer horn/brass fifth (or tritone/minor-2nd dissonance in Acts 6-8)
    if (!isPastoral) {
      const intervalSemis = profile.id === 'act6' || profile.id === 'act7'
        ? 6
        : (profile.id === 'act8' ? 8 : 7);
      scheduleTone(graph, dryDest, {
        freq: swellFreq * (2 ** (intervalSemis / 12)),
        when,
        duration: swellDur,
        type: 'triangle',
        gain: 0.045,
        attack: Math.min(0.18, swellDur * 0.38),
        detune: profile.id === 'act8' ? 18 : 6,
        pan: 0.18,
        filterType: 'lowpass',
        filterFreq: 1600,
        delaySend: profile.delaySend * 0.6,
        trackMusicVoice: true,
      });
    }
  }
}

/* Voice 4: Humanized Fantasy Percussion (pitched kicks, toms/anvils, filtered noise snares/brushes/hats) */
function schedulePercussionVoices(graph, dryDest, profile, step, stepSec, when, tension, outcome) {
  if (outcome === RUN_OUTCOMES.VICTORY) return;
  const isSlowOutcome = outcome === RUN_OUTCOMES.DEFEAT || outcome === RUN_OUTCOMES.RETREAT;
  const velScale = isSlowOutcome
    ? 0.45
    : (musicContext.isActBoss ? 1.24 : (musicContext.isMiniBoss ? 1.14 : 1.0));

  // Kick / Village Hand-Drum / Desert Doumbek Dum
  const kickVel = (profile.kickSteps[step] || 0) * velScale;
  if (kickVel > 0 && (!isSlowOutcome || step === 0)) {
    scheduleTone(graph, dryDest, {
      freq: profile.percTone.kickFreq,
      endFreq: profile.percTone.kickEnd,
      when,
      duration: profile.isAmbient ? 0.13 : 0.115,
      type: profile.isAmbient ? 'triangle' : 'sine',
      gain: (profile.isAmbient ? 0.13 : 0.2) * Math.min(1.25, kickVel),
      attack: profile.isAmbient ? 0.006 : 0.003,
      filterType: profile.isAmbient ? 'lowpass' : null,
      filterFreq: 320,
      trackMusicVoice: true,
      essentialVoice: true,
    });
    // Subtle beater click on combat kicks so mobile speakers translate the transient cleanly
    if (!profile.isAmbient && kickVel >= 0.78 && !isSlowOutcome) {
      scheduleNoise(graph, dryDest, {
        when,
        duration: 0.018,
        gain: 0.036 * Math.min(1.2, kickVel),
        filterType: 'bandpass',
        filterFreq: 920,
        filterQ: 1.8,
        trackMusicVoice: true,
      });
    }
  }

  if (isSlowOutcome) return;

  // Snare / Brush / Darbuka Tek / Woodblock / Underground Anvil
  const snareVel = (profile.snareSteps[step] || 0) * velScale;
  if (snareVel > 0) {
    if (profile.percStyle === 'village') {
      // Soft brushed frame-drum tap
      scheduleNoise(graph, dryDest, {
        when,
        duration: 0.075,
        gain: 0.042 * snareVel,
        attack: 0.008,
        filterType: 'bandpass',
        filterFreq: profile.percTone.snareFreq,
        filterQ: 1.2,
        trackMusicVoice: true,
      });
    } else if (profile.percStyle === 'anvil') {
      // Underground mountain city metallic anvil clang + stone echo
      scheduleTone(graph, dryDest, {
        freq: 830,
        endFreq: 560,
        when,
        duration: 0.095,
        type: 'triangle',
        gain: 0.068 * Math.min(1.2, snareVel),
        attack: 0.002,
        delaySend: profile.delaySend * 0.85,
        trackMusicVoice: true,
      });
      scheduleTone(graph, dryDest, {
        freq: 1228, // inharmonic metallic clang ratio
        endFreq: 910,
        when,
        duration: 0.07,
        type: 'sine',
        gain: 0.044 * Math.min(1.2, snareVel),
        attack: 0.002,
        delaySend: profile.delaySend * 0.85,
        trackMusicVoice: true,
      });
      scheduleNoise(graph, dryDest, {
        when,
        duration: 0.075,
        gain: 0.088 * Math.min(1.2, snareVel),
        filterType: 'bandpass',
        filterFreq: profile.percTone.snareFreq,
        filterQ: 1.8,
        delaySend: profile.delaySend * 0.5,
        trackMusicVoice: true,
      });
    } else {
      // Pitched drum shell body + crisp filtered snare/rim noise
      scheduleTone(graph, dryDest, {
        freq: profile.percStyle === 'desert' ? 320 : (profile.percStyle === 'timber' ? 390 : 215),
        endFreq: profile.percStyle === 'timber' ? 240 : 120,
        when,
        duration: 0.055,
        type: 'triangle',
        gain: 0.065 * Math.min(1.2, snareVel),
        attack: 0.002,
        trackMusicVoice: true,
      });
      scheduleNoise(graph, dryDest, {
        when,
        duration: profile.percStyle === 'ice' ? 0.052 : 0.068,
        gain: 0.092 * Math.min(1.22, snareVel),
        filterType: 'bandpass',
        filterFreq: profile.percTone.snareFreq,
        filterQ: profile.percStyle === 'ice' ? 2.2 : 1.45,
        delaySend: profile.percStyle === 'ice' ? 0.22 : 0,
        trackMusicVoice: true,
      });
    }
  }

  // Pitched Toms / Timber Logs / Cavern Drums
  const tomVel = (profile.tomSteps?.[step] || 0) * velScale;
  if (tomVel > 0) {
    const tomPitch = profile.percTone.tomFreq * (step % 2 === 0 ? 1.0 : 0.84);
    scheduleTone(graph, dryDest, {
      freq: tomPitch,
      endFreq: tomPitch * 0.52,
      when,
      duration: profile.percStyle === 'anvil' ? 0.14 : 0.09,
      type: profile.percStyle === 'timber' ? 'triangle' : 'sine',
      gain: 0.105 * Math.min(1.2, tomVel),
      attack: 0.003,
      pan: step % 2 === 0 ? -0.25 : 0.25,
      delaySend: profile.percStyle === 'anvil' ? 0.25 : 0,
      trackMusicVoice: true,
    });
  }

  // Humanized Hi-Hats / Brushed Shakers
  const useTensionHats = !profile.isAmbient && tension >= 1;
  const hatVel = (useTensionHats
    ? (profile.tensionHatSteps[step] || 0)
    : (profile.hatSteps[step] || 0)) * (useTensionHats ? 1.08 : 1.0);
  if (hatVel > 0) {
    const isAccent = step % 4 === 2;
    scheduleNoise(graph, dryDest, {
      when,
      duration: profile.isAmbient ? 0.052 : (isAccent ? 0.044 : 0.028),
      gain: (profile.isAmbient ? 0.028 : (useTensionHats ? 0.056 : 0.042)) * Math.min(1.2, hatVel),
      attack: profile.isAmbient ? 0.006 : 0.002,
      pan: (step % 2 === 0 ? -0.14 : 0.14),
      filterType: profile.isAmbient ? 'bandpass' : 'highpass',
      filterFreq: profile.percTone.hatFreq,
      filterQ: profile.isAmbient ? 1.1 : 0.9,
      trackMusicVoice: true,
    });
  }
}

/* Voice 5: Acts 6-8 Space Distortion FX Layer (stereo detuned shimmer, bandpass sweeps, pitch-warped stabs) */
function scheduleDistortionFxLayer(graph, dryDest, profile, barRootDeg, step, stepSec, when, outcome) {
  const fx = profile.fxLayer;
  if (!fx || outcome) return;

  // Periodic stereo bandpass sweep at bar boundary
  if (step === 0) {
    scheduleNoise(graph, dryDest, {
      when,
      duration: stepSec * Math.min(8, profile.cycleSteps * 0.55),
      gain: 0.036,
      attack: stepSec * 1.4,
      pan: -0.42,
      filterType: 'bandpass',
      filterFreq: fx.sweepStartHz,
      filterEndFreq: fx.sweepEndHz,
      filterQ: 4.2,
      delaySend: profile.delaySend,
      trackMusicVoice: true,
    });
  }

  // Stereo pitch-warped interval stabs / tritone-octatonic shimmer
  if (fx.stabSteps.includes(step)) {
    const baseFreq = scaleFreq(profile, barRootDeg, 2);
    const semi = fx.shimmerSemis[step % fx.shimmerSemis.length];
    const targetFreq = baseFreq * (2 ** (semi / 12));

    scheduleTone(graph, dryDest, {
      freq: targetFreq * fx.warpRatio,
      endFreq: targetFreq,
      when,
      duration: stepSec * 1.9,
      type: 'triangle',
      gain: 0.048,
      attack: 0.008,
      detune: -18,
      pan: -0.55,
      filterType: 'bandpass',
      filterFreq: 1950,
      filterQ: 2.4,
      delaySend: profile.delaySend,
      trackMusicVoice: true,
    });
    scheduleTone(graph, dryDest, {
      freq: targetFreq,
      endFreq: targetFreq * (2 - fx.warpRatio),
      when,
      duration: stepSec * 1.9,
      type: 'sine',
      gain: 0.044,
      attack: 0.012,
      detune: 21,
      pan: 0.55,
      delaySend: profile.delaySend,
      trackMusicVoice: true,
    });
  }
}

/* Section 4: Mini-Boss / Act Boss high-register counter-motif & Low-HP (< 35%) heartbeat tension bed */
function scheduleTensionModulationVoices(
  graph,
  dryDest,
  profile,
  barRootDeg,
  step,
  stepSec,
  when,
  outcome,
) {
  if (profile.isAmbient || outcome) return;

  // Mini-Boss & Act Boss: extra high-register ostinato / counter-motif
  if (musicContext.isMiniBoss || musicContext.isActBoss) {
    const motifDeg = profile.counterMotifPattern?.[step];
    if (motifDeg !== null && motifDeg !== undefined) {
      const motifFreq = scaleFreq(profile, motifDeg + barRootDeg, 2);
      scheduleTone(graph, dryDest, {
        freq: motifFreq,
        when,
        duration: stepSec * 0.92,
        type: 'sawtooth',
        gain: musicContext.isActBoss ? 0.056 : 0.044,
        attack: 0.004,
        pan: step % 2 === 0 ? 0.24 : -0.24,
        filterType: 'lowpass',
        filterFreq: musicContext.isActBoss ? 3400 : 2800,
        filterEndFreq: 960,
        filterQ: 2.0,
        delaySend: profile.delaySend * 0.65,
        trackMusicVoice: true,
      });

      // Act Boss adds urgent fifth/octave harmony pulse on strong beats
      if (musicContext.isActBoss && step % 2 === 0) {
        scheduleTone(graph, dryDest, {
          freq: scaleFreq(profile, barRootDeg, 1),
          when,
          duration: stepSec * 0.88,
          type: 'sawtooth',
          gain: 0.052,
          attack: 0.004,
          filterType: 'lowpass',
          filterFreq: 920,
          trackMusicVoice: true,
        });
      }
    }
  }

  // Low HP (< 35%): subtle low-pass lub-dub heartbeat pulse & tight tension pedal inside the track groove
  if (musicContext.isLowHp) {
    if (step === 0 || step === 2) {
      const isLub = step === 0;
      scheduleTone(graph, dryDest, {
        freq: isLub ? 62 : 54,
        endFreq: isLub ? 38 : 35,
        when,
        duration: 0.115,
        type: 'sine',
        gain: isLub ? 0.115 : 0.088,
        attack: 0.01,
        filterType: 'lowpass',
        filterFreq: 175,
        trackMusicVoice: true,
      });
    }
    if (step === 8) {
      scheduleTone(graph, dryDest, {
        freq: scaleFreq(profile, barRootDeg + 4, 1),
        when,
        duration: stepSec * 3.2,
        type: 'triangle',
        gain: 0.036,
        attack: 0.04,
        detune: 9,
        filterType: 'bandpass',
        filterFreq: 780,
        filterQ: 2.4,
        trackMusicVoice: true,
      });
    }
  }
}

function scheduleVictoryResolutionChord(graph, profile) {
  if (!graph || musicMuted || !profile || profile.isAmbient) return;
  if (musicPlaybackMode === 'file') return;
  const dest = graph.trackBus?.pad || graph.padInput || graph.musicInput;
  const now = graph.ctx.currentTime || 0;
  const root = scaleFreq(profile, 0, 1);
  // Warm open fifth + octave + major/modal third resolution swell
  const freqs = [root, root * 1.25, root * 1.4983, root * 2];
  freqs.forEach((freq, idx) => {
    scheduleTone(graph, dest, {
      freq,
      when: now + idx * 0.03,
      duration: 1.4,
      type: idx % 2 === 0 ? 'triangle' : 'sine',
      gain: 0.055,
      attack: 0.09,
      pan: (idx - 1.5) * 0.2,
      filterType: 'lowpass',
      filterFreq: 1550,
      delaySend: 0.28,
      trackMusicVoice: true,
    });
  });
}

function scheduleSequencerStepAt(graph, profile, step, barIdx, stepSec, stepAudioTime) {
  const dryDest = graph.trackBus?.dry || graph.musicInput;
  const padDest = graph.trackBus?.pad || graph.padInput || graph.musicInput;
  const tension = profile.isAmbient ? 0 : musicTensionLevel;
  const outcome = profile.isAmbient ? null : musicContext.runOutcome;
  const barRoots = profile.barRoots || [0];
  const barRootDeg = barRoots[barIdx % barRoots.length] || 0;
  const swingOffset = step % 2 === 1 ? (profile.swingSec || 0) : 0;
  const when = stepAudioTime + swingOffset;

  schedulePadDroneVoice(graph, padDest, profile, barRootDeg, step, stepSec, stepAudioTime, outcome);
  scheduleOstinatoBassVoice(graph, dryDest, profile, barRootDeg, step, stepSec, when, tension, outcome);
  scheduleLeadAndSwellVoices(graph, dryDest, profile, barRootDeg, barIdx, step, stepSec, when, tension, outcome);
  schedulePercussionVoices(graph, dryDest, profile, step, stepSec, when, tension, outcome);
  scheduleDistortionFxLayer(graph, dryDest, profile, barRootDeg, step, stepSec, when, outcome);
  scheduleTensionModulationVoices(graph, dryDest, profile, barRootDeg, step, stepSec, when, outcome);
}

function runSequencerLookahead() {
  if (musicMuted || !activeTrackId) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  const graph = ensureAudioGraph({ resume: false });
  if (!graph) return;
  if (graph.ctx.state === 'suspended') return;

  const profile = MUSIC_PROFILES[activeTrackId] || MUSIC_PROFILES[CITY_ID];
  const cycleSteps = profile.cycleSteps || 16;
  const outcome = profile.isAmbient ? null : musicContext.runOutcome;
  const effectiveBpm = Math.max(40, getEffectiveBpm(profile, outcome));
  const stepSec = 60 / effectiveBpm / 4;

  const nowSec = advanceSequencerClock(graph);
  pruneFinishedVoices(nowSec);

  // Snap forward cleanly if tab was backgrounded or context resumed after a gap
  if (nextStepTimeSec < nowSec - 0.06) {
    nextStepTimeSec = nowSec + 0.012;
  }

  let scheduledCount = 0;
  const horizonSec = nowSec + SEQUENCER_LOOKAHEAD_SEC;
  while (nextStepTimeSec <= horizonSec && scheduledCount < MAX_STEPS_PER_TICK) {
    const step = musicStepIndex % cycleSteps;
    scheduleSequencerStepAt(graph, profile, step, musicBarIndex, stepSec, nextStepTimeSec);

    nextStepTimeSec += stepSec;
    musicStepIndex = (step + 1) % cycleSteps;
    if (musicStepIndex === 0) {
      musicBarIndex = (musicBarIndex + 1) % 64;
    }
    scheduledCount += 1;
  }
}

function startMusicSchedulerFor(trackId, { fadeInSec = 0 } = {}) {
  stopMusicScheduler();
  activeTrackId = resolveTrackId(trackId);
  if (musicMuted || !supportsProceduralMusic(activeTrackId)) {
    musicPlaybackMode = 'none';
    return false;
  }

  const graph = ensureAudioGraph({ resume: false });
  if (!graph) {
    musicPlaybackMode = 'none';
    return false;
  }

  musicPlaybackMode = 'procedural';
  rotateTrackBus(graph, { fadeInSec });
  applyBusGainsAndFilter({ smooth: fadeInSec > 0 });

  lastObservedCtxTimeSec = graph.ctx.currentTime || 0;
  virtualAudioTimeSec = lastObservedCtxTimeSec;
  lastTickWallMs = Date.now();
  nextStepTimeSec = virtualAudioTimeSec + 0.01;

  runSequencerLookahead();
  musicTimerId = setInterval(runSequencerLookahead, SEQUENCER_TICK_MS);
  return true;
}

/* --- Dual-Deck Streaming File Music Player & Equal-Power Crossfade ------- */
export function computeSafeCrossfadeMs(durationSec, desiredMs = FILE_LOOP_CROSSFADE_MS) {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  const durationMs = durationSec * 1000;
  if (durationMs < 150) return 0;
  return Math.max(80, Math.min(desiredMs, Math.floor(durationMs * 0.35)));
}

export function computeEqualPowerGains(progress) {
  const t = Math.max(0, Math.min(1, Number(progress) || 0));
  const angle = t * Math.PI * 0.5;
  return {
    fadeIn: Math.sin(angle),
    fadeOut: Math.cos(angle),
  };
}

function normalizeTrackEntry(entry, locationId = null) {
  if (typeof entry === 'string' && entry.length > 0) {
    const parts = entry.split(/[\\/]/);
    const filename = parts[parts.length - 1] || entry;
    return { id: filename, locationId, filename, url: entry };
  }
  if (entry && typeof entry === 'object' && typeof entry.url === 'string' && entry.url.length > 0) {
    const parts = entry.url.split(/[\\/]/);
    const filename = entry.filename || parts[parts.length - 1] || entry.url;
    return {
      id: entry.id || filename,
      locationId: entry.locationId || locationId,
      filename,
      url: entry.url,
    };
  }
  return null;
}

function shuffleTrackUrls(urls, rng = Math.random) {
  const randomFn = typeof rng === 'function' ? rng : Math.random;
  const shuffled = [...urls];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const raw = Number(randomFn());
    const safeRand = Number.isFinite(raw) ? raw : 0;
    const j = Math.max(0, Math.min(i, Math.floor(safeRand * (i + 1))));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }
  return shuffled;
}

export function selectNextTrackFromRotation(tracks, playlistState = null, rng = Math.random) {
  const randomFn = typeof rng === 'function' ? rng : Math.random;
  const byUrl = new Map();
  if (Array.isArray(tracks)) {
    for (const entry of tracks) {
      const normalized = normalizeTrackEntry(entry);
      if (normalized && !byUrl.has(normalized.url)) {
        byUrl.set(normalized.url, normalized);
      }
    }
  }
  const uniqueTracks = Array.from(byUrl.values());
  const lastTrackUrl = playlistState?.lastTrackUrl || null;
  if (uniqueTracks.length === 0) {
    return { track: null, nextState: { queue: [], lastTrackUrl } };
  }
  if (uniqueTracks.length === 1) {
    return {
      track: uniqueTracks[0],
      nextState: { queue: [], lastTrackUrl: uniqueTracks[0].url },
    };
  }

  let queue = [];
  if (Array.isArray(playlistState?.queue)) {
    const seen = new Set();
    for (const url of playlistState.queue) {
      if (byUrl.has(url) && !seen.has(url)) {
        seen.add(url);
        queue.push(url);
      }
    }
  }

  const needsRefill = queue.length === 0
    || (queue.length === 1 && lastTrackUrl && queue[0] === lastTrackUrl);

  if (needsRefill) {
    queue = shuffleTrackUrls(uniqueTracks.map((item) => item.url), randomFn);
    // Guarantee zero consecutive repeats across refill boundaries and location re-entries
    if (lastTrackUrl && queue[0] === lastTrackUrl && queue.length >= 2) {
      const raw = Number(randomFn());
      const safeRand = Number.isFinite(raw) ? raw : 0;
      const swapOffset = Math.max(0, Math.min(queue.length - 2, Math.floor(safeRand * (queue.length - 1))));
      const swapIdx = 1 + swapOffset;
      const tmp = queue[0];
      queue[0] = queue[swapIdx];
      queue[swapIdx] = tmp;
    }
  } else if (lastTrackUrl && queue[0] === lastTrackUrl && queue.length >= 2) {
    const swapIdx = queue.findIndex((url) => url !== lastTrackUrl);
    if (swapIdx > 0) {
      const tmp = queue[0];
      queue[0] = queue[swapIdx];
      queue[swapIdx] = tmp;
    }
  }

  const nextUrl = queue.shift();
  return {
    track: byUrl.get(nextUrl) || uniqueTracks[0],
    nextState: {
      queue,
      lastTrackUrl: nextUrl,
    },
  };
}

export function setMusicTrackRng(rng) {
  customMusicTrackRng = typeof rng === 'function' ? rng : null;
}

function getActiveMusicTrackRng() {
  return typeof customMusicTrackRng === 'function' ? customMusicTrackRng : Math.random;
}

export function setMusicTrackCatalog(catalog) {
  musicTrackCatalog = catalog && typeof catalog === 'object' ? catalog : MUSIC_TRACKS_BY_LOCATION;
  locationPlaylists = new Map();
  failedTrackUrls = new Set();
  filePlaybackAutoplayBlocked = false;
}

export function getMusicTrackCatalog() {
  return musicTrackCatalog;
}

function getPlayableTracksForLocation(trackId) {
  const rawTracks = getMusicTracksForLocation(trackId, musicTrackCatalog);
  if (!rawTracks || rawTracks.length === 0) return [];
  const playable = [];
  for (const entry of rawTracks) {
    const normalized = normalizeTrackEntry(entry, trackId);
    if (normalized && !failedTrackUrls.has(normalized.url)) {
      playable.push(normalized);
    }
  }
  return playable;
}

function pickNextLocationTrack(trackId, playableTracks) {
  const prevState = locationPlaylists.get(trackId) || null;
  const { track, nextState } = selectNextTrackFromRotation(
    playableTracks,
    prevState,
    getActiveMusicTrackRng(),
  );
  locationPlaylists.set(trackId, nextState);
  return track;
}

function isDocumentHidden() {
  return typeof document !== 'undefined' && Boolean(document.hidden);
}

function createAudioElement() {
  try {
    if (typeof window !== 'undefined' && typeof window.Audio === 'function') {
      return new window.Audio();
    }
    if (typeof Audio === 'function') {
      return new Audio();
    }
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      return document.createElement('audio');
    }
  } catch {
    return null;
  }
  return null;
}

function createFileDeck(index) {
  return {
    index,
    audio: null,
    sourceNode: null,
    gainNode: null,
    routedToGraph: false,
    attachedCtx: null,
    track: null,
    loadedUrl: null,
    locationId: null,
    deckGain: 0,
    crossfadeScheduled: false,
    isLoadingOrPlaying: false,
    playbackToken: 0,
  };
}

function ensureFileDecks() {
  if (!fileDecks) {
    fileDecks = [createFileDeck(0), createFileDeck(1)];
  }
  return fileDecks;
}

function getEffectiveFileFallbackVolume() {
  const trackId = activeTrackId || CITY_ID;
  const outcome = isAmbientTrackId(trackId) ? null : musicContext.runOutcome;
  return getMusicTargetGain(
    trackId,
    musicTensionLevel,
    musicContext.isPaused,
    outcome,
    musicContext.isActBoss,
  );
}

function applyDeckOutputGain(deck, { rampSec = 0 } = {}) {
  if (!deck || !deck.audio) return;
  const clampedGain = Math.max(0, Math.min(1, Number(deck.deckGain) || 0));
  deck.deckGain = clampedGain;
  try {
    deck.audio.muted = Boolean(musicMuted);
  } catch {
    // Ignore readonly mock errors
  }

  if (deck.routedToGraph && deck.gainNode && audioGraph) {
    const now = audioGraph.ctx.currentTime || 0;
    try {
      deck.audio.volume = 1;
    } catch {
      // Ignore volume errors
    }
    if (rampSec > 0 && !musicMuted) {
      safeRampParam(deck.gainNode.gain, clampedGain, now + rampSec, 'linear');
    } else {
      safeSetParam(deck.gainNode.gain, musicMuted ? 0 : clampedGain, now);
    }
  } else {
    const vol = musicMuted ? 0 : Math.max(0, Math.min(1, clampedGain * getEffectiveFileFallbackVolume()));
    try {
      deck.audio.volume = vol;
    } catch {
      // Ignore volume errors
    }
  }
}

function attachDeckToAudioGraph(deck, graph) {
  if (!deck || !deck.audio || !graph || !graph.ctx) return false;
  if (deck.routedToGraph && deck.attachedCtx === graph.ctx) return true;
  if (deck.sourceNode && deck.attachedCtx !== graph.ctx) return false;
  if (typeof graph.ctx.createMediaElementSource !== 'function') {
    deck.routedToGraph = false;
    return false;
  }

  try {
    const busInput = ensureFileMusicBus(graph);
    if (!busInput) return false;
    const sourceNode = graph.ctx.createMediaElementSource(deck.audio);
    const gainNode = graph.ctx.createGain();
    const now = graph.ctx.currentTime || 0;
    safeSetParam(gainNode.gain, deck.deckGain, now);
    sourceNode.connect(gainNode);
    gainNode.connect(busInput);
    deck.sourceNode = sourceNode;
    deck.gainNode = gainNode;
    deck.routedToGraph = true;
    deck.attachedCtx = graph.ctx;
    try {
      deck.audio.volume = 1;
    } catch {
      // Ignore volume errors
    }
    return true;
  } catch {
    deck.routedToGraph = false;
    return false;
  }
}

function ensureDeckAudio(deck) {
  if (!deck) return false;
  if (deck.audio) return true;
  const el = createAudioElement();
  if (!el) return false;

  try {
    el.loop = false;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    el.playsInline = true;
  } catch {
    // Ignore optional HTMLAudioElement property failures in mocks
  }

  const onError = () => {
    if (!deck.isLoadingOrPlaying || !deck.track || musicMuted || musicPlaybackMode !== 'file') return;
    handleDeckPlaybackFailure(deck, deck.playbackToken, new Error('MediaLoadError'));
  };
  const onEnded = () => {
    if (!deck.isLoadingOrPlaying || !deck.track || musicMuted || musicPlaybackMode !== 'file') return;
    handleDeckEnded(deck, deck.playbackToken);
  };

  if (typeof el.addEventListener === 'function') {
    el.addEventListener('error', onError);
    el.addEventListener('ended', onEnded);
  } else {
    el.onerror = onError;
    el.onended = onEnded;
  }

  deck.audio = el;
  return true;
}

function clearFileCrossfadeTimer() {
  if (fileCrossfadeTimerId !== null) {
    clearInterval(fileCrossfadeTimerId);
    fileCrossfadeTimerId = null;
  }
}

function clearFileMonitorTimer() {
  if (fileMonitorTimerId !== null) {
    clearInterval(fileMonitorTimerId);
    fileMonitorTimerId = null;
  }
}

function resetDeck(deck) {
  if (!deck) return;
  deck.isLoadingOrPlaying = false;
  deck.playbackToken += 1;
  deck.crossfadeScheduled = false;
  deck.deckGain = 0;
  deck.track = null;
  deck.locationId = null;
  if (deck.audio) {
    try {
      if (typeof deck.audio.pause === 'function') {
        deck.audio.pause();
      }
    } catch {
      // Ignore pause errors
    }
    try {
      deck.audio.currentTime = 0;
    } catch {
      // Ignore InvalidStateError before metadata load
    }
    applyDeckOutputGain(deck);
  }
}

function handleVisibilityChange() {
  if (musicPlaybackMode !== 'file' || musicMuted) return;
  if (isDocumentHidden()) {
    pauseFilePlaybackForHidden();
  } else if (filePausedByHidden) {
    resumeFilePlaybackFromHidden();
  }
}

function ensureVisibilityListener() {
  if (visibilityListenerAttached) return;
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
    visibilityListenerAttached = true;
  }
}

function detachVisibilityListener() {
  if (!visibilityListenerAttached) return;
  if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  }
  visibilityListenerAttached = false;
}

function stepFileCrossfade() {
  if (!activeCrossfade || !fileDecks) {
    clearFileCrossfadeTimer();
    activeCrossfade = null;
    return;
  }
  if (musicMuted) {
    clearFileCrossfadeTimer();
    activeCrossfade = null;
    return;
  }

  const elapsed = Math.max(0, Date.now() - activeCrossfade.startMs);
  const progress = activeCrossfade.durationMs > 0
    ? Math.min(1, elapsed / activeCrossfade.durationMs)
    : 1;
  const { fadeIn, fadeOut } = computeEqualPowerGains(progress);
  const rampSec = FILE_CROSSFADE_STEP_MS / 1000;

  if (activeCrossfade.fromIndex >= 0) {
    const fromDeck = fileDecks[activeCrossfade.fromIndex];
    fromDeck.deckGain = activeCrossfade.fromStartGain * fadeOut;
    applyDeckOutputGain(fromDeck, { rampSec });
  }
  if (activeCrossfade.toIndex >= 0) {
    const toDeck = fileDecks[activeCrossfade.toIndex];
    toDeck.deckGain = activeCrossfade.toStartGain + (1 - activeCrossfade.toStartGain) * fadeIn;
    applyDeckOutputGain(toDeck, { rampSec });
  }

  if (progress >= 1) {
    const finishedFrom = activeCrossfade.fromIndex;
    const finishedTo = activeCrossfade.toIndex;
    clearFileCrossfadeTimer();
    activeCrossfade = null;
    if (finishedFrom >= 0 && finishedFrom !== finishedTo) {
      resetDeck(fileDecks[finishedFrom]);
    }
    if (finishedTo >= 0) {
      fileDecks[finishedTo].deckGain = 1;
      applyDeckOutputGain(fileDecks[finishedTo]);
    }
  }
}

function startFileCrossfade(fromIndex, toIndex, durationMs) {
  clearFileCrossfadeTimer();
  const decks = ensureFileDecks();
  if (durationMs <= 0 || fromIndex === toIndex) {
    if (fromIndex >= 0 && fromIndex !== toIndex) {
      resetDeck(decks[fromIndex]);
    }
    if (toIndex >= 0) {
      decks[toIndex].deckGain = 1;
      applyDeckOutputGain(decks[toIndex]);
    }
    activeCrossfade = null;
    return;
  }

  const fromDeck = fromIndex >= 0 ? decks[fromIndex] : null;
  const toDeck = toIndex >= 0 ? decks[toIndex] : null;
  activeCrossfade = {
    fromIndex,
    toIndex,
    startMs: Date.now(),
    durationMs,
    fromStartGain: fromDeck ? fromDeck.deckGain : 0,
    toStartGain: toDeck ? toDeck.deckGain : 0,
  };
  fileCrossfadeTimerId = setInterval(stepFileCrossfade, FILE_CROSSFADE_STEP_MS);
}

function pauseFilePlaybackForMute() {
  clearFileCrossfadeTimer();
  clearFileMonitorTimer();
  activeCrossfade = null;
  filePausedByHidden = false;
  if (!fileDecks) return;

  for (const deck of fileDecks) {
    if (deck.index !== activeDeckIndex) {
      resetDeck(deck);
      continue;
    }
    deck.deckGain = 1;
    if (deck.audio) {
      try {
        deck.audio.muted = true;
      } catch {
        // Ignore readonly errors
      }
      try {
        if (typeof deck.audio.pause === 'function') {
          deck.audio.pause();
        }
      } catch {
        // Ignore pause errors
      }
      applyDeckOutputGain(deck);
    }
  }
}

function pauseFilePlaybackForHidden() {
  if (!fileDecks || activeDeckIndex < 0) return;
  clearFileCrossfadeTimer();
  activeCrossfade = null;
  filePausedByHidden = true;

  for (const deck of fileDecks) {
    if (deck.index !== activeDeckIndex) {
      resetDeck(deck);
      continue;
    }
    deck.deckGain = 1;
    applyDeckOutputGain(deck);
    if (deck.audio && typeof deck.audio.pause === 'function') {
      try {
        deck.audio.pause();
      } catch {
        // Ignore pause errors
      }
    }
  }
}

function resumeActiveDeck() {
  if (!fileDecks || activeDeckIndex < 0 || musicMuted) return false;
  const deck = fileDecks[activeDeckIndex];
  if (!deck || !deck.audio || !deck.track) return false;

  const graph = ensureAudioGraph({ resume: false });
  if (graph && !deck.routedToGraph) {
    attachDeckToAudioGraph(deck, graph);
  }

  deck.deckGain = 1;
  deck.isLoadingOrPlaying = true;
  const token = deck.playbackToken + 1;
  deck.playbackToken = token;
  applyBusGainsAndFilter({ smooth: false });
  applyDeckOutputGain(deck);

  ensureVisibilityListener();
  ensureFileMonitor();

  if (isDocumentHidden()) {
    filePausedByHidden = true;
    return true;
  }

  filePausedByHidden = false;
  try {
    const playPromise = typeof deck.audio.play === 'function' ? deck.audio.play() : null;
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err) => {
        handleDeckPlaybackFailure(deck, token, err);
      });
    }
  } catch (err) {
    return handleDeckPlaybackFailure(deck, token, err);
  }
  return true;
}

function resumeFilePlaybackFromHidden() {
  if (!filePausedByHidden || musicMuted || musicPlaybackMode !== 'file') return;
  filePausedByHidden = false;
  resumeActiveDeck();
}

function stopFilePlayback({ resetMode = true } = {}) {
  clearFileCrossfadeTimer();
  clearFileMonitorTimer();
  detachVisibilityListener();
  activeCrossfade = null;
  filePausedByHidden = false;
  if (fileDecks) {
    for (const deck of fileDecks) {
      resetDeck(deck);
    }
  }
  activeDeckIndex = -1;
  if (resetMode) {
    musicPlaybackMode = 'none';
  }
}

function startPlayableTrackForLocation(trackId, {
  incomingIndex = 0,
  crossfadeFromIndex = -1,
  crossfadeMs = 0,
} = {}) {
  const catalogCount = getMusicTracksForLocation(trackId, musicTrackCatalog).length;
  const maxAttempts = Math.max(1, catalogCount);

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (filePlaybackAutoplayBlocked) {
      return { ok: false, reason: 'autoplay_blocked' };
    }
    const playable = getPlayableTracksForLocation(trackId);
    if (playable.length === 0) {
      return { ok: false, reason: 'no_tracks' };
    }
    const nextTrack = pickNextLocationTrack(trackId, playable);
    if (!nextTrack) {
      return { ok: false, reason: 'no_tracks' };
    }
    const outcome = playTrackOnDeck(incomingIndex, nextTrack, trackId, {
      crossfadeFromIndex,
      crossfadeMs,
    });
    if (outcome === 'started') {
      return { ok: true, reason: 'started' };
    }
    if (outcome === 'autoplay_blocked') {
      filePlaybackAutoplayBlocked = true;
      return { ok: false, reason: 'autoplay_blocked' };
    }
    if (outcome === 'no_audio') {
      return { ok: false, reason: 'no_audio' };
    }
    failedTrackUrls.add(nextTrack.url);
  }

  return { ok: false, reason: 'no_tracks' };
}

function triggerNextTrackCrossfade(outgoingDeck, crossfadeMs) {
  const trackId = activeTrackId;
  if (!trackId || musicMuted || musicPlaybackMode !== 'file') return;
  const nextDeckIndex = outgoingDeck.index === 0 ? 1 : 0;
  const result = startPlayableTrackForLocation(trackId, {
    incomingIndex: nextDeckIndex,
    crossfadeFromIndex: outgoingDeck.index,
    crossfadeMs,
  });
  if (!result.ok) {
    stopFilePlayback({ resetMode: false });
    startMusicSchedulerFor(trackId);
  }
}

function monitorFilePlaybackTick() {
  if (musicMuted || musicPlaybackMode !== 'file' || !fileDecks || activeDeckIndex < 0) return;

  if (isDocumentHidden()) {
    if (!filePausedByHidden) {
      pauseFilePlaybackForHidden();
    }
    return;
  }
  if (filePausedByHidden) {
    resumeFilePlaybackFromHidden();
    return;
  }

  const deck = fileDecks[activeDeckIndex];
  if (!deck || !deck.audio || !deck.track || deck.crossfadeScheduled) return;

  const duration = deck.audio.duration;
  const currentTime = deck.audio.currentTime;
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(currentTime)) return;

  const crossfadeMs = computeSafeCrossfadeMs(duration, FILE_LOOP_CROSSFADE_MS);
  if (crossfadeMs <= 0) return;

  const remainingMs = (duration - currentTime) * 1000;
  if (remainingMs <= crossfadeMs) {
    deck.crossfadeScheduled = true;
    triggerNextTrackCrossfade(deck, crossfadeMs);
  }
}

function ensureFileMonitor() {
  if (fileMonitorTimerId !== null) return;
  fileMonitorTimerId = setInterval(monitorFilePlaybackTick, FILE_MONITOR_TICK_MS);
}

function handleDeckEnded(deck, token) {
  if (!deck || token !== deck.playbackToken || !deck.isLoadingOrPlaying) return;
  if (musicMuted || musicPlaybackMode !== 'file') return;

  if (deck.index !== activeDeckIndex) {
    resetDeck(deck);
    return;
  }
  if (deck.crossfadeScheduled) return;

  deck.crossfadeScheduled = true;
  triggerNextTrackCrossfade(deck, 0);
}

function handleDeckPlaybackFailure(deck, token, err) {
  if (!deck || token !== deck.playbackToken || !deck.isLoadingOrPlaying) return false;
  if (musicMuted || musicPlaybackMode !== 'file') return false;

  const errName = err && typeof err === 'object' ? err.name : '';
  if (deck.index !== activeDeckIndex) {
    if (errName !== 'AbortError') {
      resetDeck(deck);
      if (activeCrossfade && activeCrossfade.fromIndex === deck.index) {
        activeCrossfade.fromIndex = -1;
      }
    }
    return false;
  }

  // Autoplay policy block before user gesture: fall back cleanly without blacklisting the track
  if (errName === 'NotAllowedError') {
    filePlaybackAutoplayBlocked = true;
    const targetTrackId = activeTrackId || resolveTrackId(musicContext.locationId);
    stopFilePlayback({ resetMode: false });
    startMusicSchedulerFor(targetTrackId);
    return false;
  }

  // 404, decode failure, or unsupported media: blacklist bad URL & try another track or procedural fallback
  if (deck.track?.url) {
    failedTrackUrls.add(deck.track.url);
  }

  const targetTrackId = activeTrackId || resolveTrackId(musicContext.locationId);
  clearFileCrossfadeTimer();
  activeCrossfade = null;
  resetDeck(deck);

  const nextDeckIndex = deck.index === 0 ? 1 : 0;
  const recovery = startPlayableTrackForLocation(targetTrackId, {
    incomingIndex: nextDeckIndex,
    crossfadeFromIndex: -1,
    crossfadeMs: 0,
  });
  if (recovery.ok) {
    return true;
  }

  stopFilePlayback({ resetMode: false });
  startMusicSchedulerFor(targetTrackId);
  return false;
}

function playTrackOnDeck(deckIndex, track, trackId, { crossfadeFromIndex = -1, crossfadeMs = 0 } = {}) {
  const decks = ensureFileDecks();
  const deck = decks[deckIndex];
  if (!ensureDeckAudio(deck)) return 'no_audio';

  // Cleanly stop any previous playback on the incoming deck before loading new source
  if (deck.isLoadingOrPlaying) {
    resetDeck(deck);
  }

  const graph = ensureAudioGraph({ resume: false });
  if (graph && !deck.routedToGraph) {
    attachDeckToAudioGraph(deck, graph);
  }

  const prevPlaybackMode = musicPlaybackMode;
  const prevActiveDeckIndex = activeDeckIndex;
  const token = deck.playbackToken + 1;
  deck.playbackToken = token;
  deck.track = track;
  deck.locationId = trackId;
  deck.crossfadeScheduled = false;
  deck.isLoadingOrPlaying = true;
  deck.deckGain = crossfadeMs > 0 ? 0 : 1;

  if (deck.loadedUrl !== track.url) {
    try {
      deck.audio.src = track.url;
      deck.loadedUrl = track.url;
    } catch {
      deck.loadedUrl = null;
      resetDeck(deck);
      return 'track_error';
    }
  }
  try {
    deck.audio.currentTime = 0;
  } catch {
    // Ignore InvalidStateError before metadata load
  }

  if (isDocumentHidden()) {
    musicPlaybackMode = 'file';
    activeDeckIndex = deckIndex;
    filePausedByHidden = true;
    if (crossfadeFromIndex >= 0 && crossfadeFromIndex !== deckIndex) {
      resetDeck(decks[crossfadeFromIndex]);
    }
    clearFileCrossfadeTimer();
    activeCrossfade = null;
    deck.deckGain = 1;
    applyBusGainsAndFilter({ smooth: false });
    applyDeckOutputGain(deck);
    ensureVisibilityListener();
    ensureFileMonitor();
    return 'started';
  }

  musicPlaybackMode = 'file';
  activeDeckIndex = deckIndex;
  filePausedByHidden = false;
  applyBusGainsAndFilter({ smooth: crossfadeMs > 0 });
  applyDeckOutputGain(deck);

  try {
    const playPromise = typeof deck.audio.play === 'function' ? deck.audio.play() : null;
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err) => {
        handleDeckPlaybackFailure(deck, token, err);
      });
    }
  } catch (err) {
    const errName = err && typeof err === 'object' ? err.name : '';
    deck.loadedUrl = null;
    resetDeck(deck);
    musicPlaybackMode = prevPlaybackMode;
    activeDeckIndex = prevActiveDeckIndex;
    if (errName === 'NotAllowedError') {
      return 'autoplay_blocked';
    }
    return 'track_error';
  }

  ensureVisibilityListener();
  ensureFileMonitor();

  if (crossfadeMs > 0) {
    startFileCrossfade(crossfadeFromIndex, deckIndex, crossfadeMs);
  } else if (crossfadeFromIndex >= 0 && crossfadeFromIndex !== deckIndex) {
    clearFileCrossfadeTimer();
    activeCrossfade = null;
    resetDeck(decks[crossfadeFromIndex]);
  }

  return 'started';
}

function isFilePlaybackActive() {
  return (
    !musicMuted
    && musicPlaybackMode === 'file'
    && activeDeckIndex >= 0
    && Boolean(fileDecks?.[activeDeckIndex]?.isLoadingOrPlaying)
  );
}

function isAnyMusicPlaying() {
  return musicTimerId !== null || isFilePlaybackActive();
}

function startMusicForLocation(trackId, { isLocationTransition = false } = {}) {
  const nextTrackId = resolveTrackId(trackId);
  activeTrackId = nextTrackId;
  if (musicMuted) return false;

  const playableTracks = getPlayableTracksForLocation(nextTrackId);
  const liveFileOutgoingIndex = activeDeckIndex >= 0 && fileDecks?.[activeDeckIndex]?.isLoadingOrPlaying
    ? activeDeckIndex
    : (activeCrossfade && activeCrossfade.fromIndex >= 0 ? activeCrossfade.fromIndex : -1);
  const wasProcedural = musicPlaybackMode === 'procedural' && musicTimerId !== null;

  if (playableTracks.length > 0 && !filePlaybackAutoplayBlocked) {
    let incomingIndex = 0;
    let crossfadeFromIndex = -1;
    let crossfadeMs = 0;

    if (liveFileOutgoingIndex >= 0) {
      incomingIndex = liveFileOutgoingIndex === 0 ? 1 : 0;
      crossfadeFromIndex = liveFileOutgoingIndex;
      crossfadeMs = isLocationTransition ? FILE_LOCATION_CROSSFADE_MS : 0;
      if (fileDecks?.[incomingIndex]) {
        resetDeck(fileDecks[incomingIndex]);
      }
    } else if (wasProcedural) {
      stopMusicScheduler();
      if (audioGraph) {
        fadeOutProceduralTrackBus(audioGraph, FILE_LOCATION_CROSSFADE_MS / 1000);
      }
      incomingIndex = 0;
      crossfadeFromIndex = -1;
      crossfadeMs = FILE_LOCATION_CROSSFADE_MS;
    } else {
      stopMusicScheduler();
    }

    const result = startPlayableTrackForLocation(nextTrackId, {
      incomingIndex,
      crossfadeFromIndex,
      crossfadeMs,
    });
    if (result.ok) return true;
  }

  // Fallback to procedural lookahead sequencer (0 tracks, autoplay blocked, or missing HTMLAudioElement).
  // Title Screen intentionally stays silent when 0 title tracks exist (never forces battle/city synth).
  if (!supportsProceduralMusic(nextTrackId)) {
    if (liveFileOutgoingIndex >= 0 && isLocationTransition) {
      clearFileMonitorTimer();
      detachVisibilityListener();
      fileDecks[liveFileOutgoingIndex].crossfadeScheduled = true;
      activeDeckIndex = -1;
      musicPlaybackMode = 'none';
      startFileCrossfade(liveFileOutgoingIndex, -1, FILE_LOCATION_CROSSFADE_MS);
      return false;
    }
    if (wasProcedural && audioGraph) {
      fadeOutProceduralTrackBus(audioGraph, 0.35);
    }
    stopMusicScheduler();
    stopFilePlayback({ resetMode: true });
    return false;
  }

  if (liveFileOutgoingIndex >= 0 && isLocationTransition) {
    clearFileMonitorTimer();
    detachVisibilityListener();
    fileDecks[liveFileOutgoingIndex].crossfadeScheduled = true;
    activeDeckIndex = -1;
    startFileCrossfade(liveFileOutgoingIndex, -1, FILE_LOCATION_CROSSFADE_MS);
    return startMusicSchedulerFor(nextTrackId, { fadeInSec: 0.45 });
  }

  stopFilePlayback({ resetMode: false });
  return startMusicSchedulerFor(nextTrackId);
}

function resumeOrStartMusicFor(trackId) {
  const targetTrackId = resolveTrackId(trackId);
  const deck = activeDeckIndex >= 0 ? fileDecks?.[activeDeckIndex] : null;
  if (
    musicPlaybackMode === 'file'
    && deck
    && deck.audio
    && deck.track
    && deck.locationId === targetTrackId
    && !failedTrackUrls.has(deck.track.url)
    && !filePlaybackAutoplayBlocked
  ) {
    if (resumeActiveDeck()) {
      return true;
    }
  }
  return startMusicForLocation(targetTrackId, { isLocationTransition: false });
}

export function updateMusicContext({
  locationId = CITY_ID,
  isMiniBoss = false,
  isActBoss = false,
  isLowHp = false,
  isPaused = false,
  runOutcome = null,
} = {}) {
  const nextTrackId = resolveTrackId(locationId);
  const normalizedOutcome = (
    runOutcome === RUN_OUTCOMES.VICTORY
    || runOutcome === RUN_OUTCOMES.DEFEAT
    || runOutcome === RUN_OUTCOMES.RETREAT
  ) && !isAmbientTrackId(nextTrackId)
    ? runOutcome
    : null;

  const nextTension = computeMusicTension({
    locationId: nextTrackId,
    isMiniBoss,
    isActBoss,
    isLowHp,
  });

  const prevTrackId = activeTrackId;
  const trackChanged = prevTrackId !== nextTrackId;
  const prevOutcome = musicContext.runOutcome;

  musicContext = {
    locationId: nextTrackId,
    isMiniBoss: Boolean(isMiniBoss),
    isActBoss: Boolean(isActBoss),
    isLowHp: Boolean(isLowHp),
    isPaused: Boolean(isPaused),
    runOutcome: normalizedOutcome,
  };
  musicTensionLevel = nextTension;

  if (trackChanged) {
    musicStepIndex = 0;
    musicBarIndex = 0;
    resolvedOutcomeChordFor = null;
    filePlaybackAutoplayBlocked = false;
  } else if (!normalizedOutcome) {
    resolvedOutcomeChordFor = null;
  }

  if (musicMuted) {
    activeTrackId = nextTrackId;
    stopMusicScheduler();
    if (trackChanged) {
      stopFilePlayback({ resetMode: true });
    } else {
      pauseFilePlaybackForMute();
    }
    applyBusGainsAndFilter();
    return getMusicState();
  }

  const playableTracks = getPlayableTracksForLocation(nextTrackId);

  if (!supportsProceduralMusic(nextTrackId) && playableTracks.length === 0) {
    if (isAnyMusicPlaying() || activeCrossfade) {
      startMusicForLocation(nextTrackId, {
        isLocationTransition: trackChanged && prevTrackId !== null,
      });
    } else {
      activeTrackId = nextTrackId;
      musicPlaybackMode = 'none';
    }
    return getMusicState();
  }

  const graph = ensureAudioGraph({ resume: false });

  if (!graph && playableTracks.length === 0) {
    activeTrackId = nextTrackId;
    musicPlaybackMode = 'none';
    return getMusicState();
  }

  if (trackChanged || !isAnyMusicPlaying()) {
    startMusicForLocation(nextTrackId, {
      isLocationTransition: trackChanged && prevTrackId !== null,
    });
  } else {
    applyBusGainsAndFilter({ smooth: true });
  }

  if (
    graph
    && musicPlaybackMode === 'procedural'
    && normalizedOutcome === RUN_OUTCOMES.VICTORY
    && prevOutcome !== RUN_OUTCOMES.VICTORY
    && resolvedOutcomeChordFor !== nextTrackId
  ) {
    resolvedOutcomeChordFor = nextTrackId;
    scheduleVictoryResolutionChord(graph, MUSIC_PROFILES[nextTrackId]);
  }

  return getMusicState();
}

export function stopMusic() {
  stopMusicScheduler();
  stopFilePlayback({ resetMode: true });
  activeTrackId = null;
  musicPlaybackMode = 'none';
  musicStepIndex = 0;
  musicBarIndex = 0;
  musicTensionLevel = 0;
  resolvedOutcomeChordFor = null;
  filePlaybackAutoplayBlocked = false;
  filePausedByHidden = false;
  musicContext = {
    locationId: null,
    isMiniBoss: false,
    isActBoss: false,
    isLowHp: false,
    isPaused: false,
    runOutcome: null,
  };
}

export function getMusicState() {
  const profile = activeTrackId && supportsProceduralMusic(activeTrackId)
    ? MUSIC_PROFILES[activeTrackId]
    : null;
  const activeDeck = activeDeckIndex >= 0 ? fileDecks?.[activeDeckIndex] : null;
  const fileActive = isFilePlaybackActive();
  return {
    trackId: activeTrackId,
    bpm: profile ? getEffectiveBpm(profile, musicContext.runOutcome) : 0,
    baseBpm: profile ? profile.bpm : 0,
    tensionLevel: musicTensionLevel,
    isMiniBoss: musicContext.isMiniBoss,
    isActBoss: musicContext.isActBoss,
    isLowHp: musicContext.isLowHp,
    isPaused: musicContext.isPaused,
    runOutcome: musicContext.runOutcome,
    isPlaying: musicTimerId !== null || fileActive,
    playbackMode: musicTimerId !== null ? 'procedural' : (fileActive ? 'file' : 'none'),
    activeFileUrl: fileActive ? (activeDeck?.track?.url || null) : null,
    activeFileName: fileActive ? (activeDeck?.track?.filename || null) : null,
    isCrossfading: Boolean(activeCrossfade),
    routedToWebAudio: Boolean(fileActive && activeDeck?.routedToGraph),
    stepIndex: musicStepIndex,
    barIndex: musicBarIndex,
    activeVoices: activeMusicVoices.length,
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

/* --- Bandwidth-Aware Drop-In SFX Loader & Zero-Latency Playback ---------- */

function getNavigatorConnection() {
  if (typeof navigator === 'undefined' || !navigator) return null;
  return navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
}

export function isBandwidthSufficientForSfx(connectionOverride) {
  const conn = arguments.length > 0 ? connectionOverride : getNavigatorConnection();
  if (!conn || typeof conn !== 'object') {
    // Graceful fallback when Network Information API is unsupported (Safari / desktop)
    return true;
  }
  if (conn.saveData === true) return false;
  const effectiveType = typeof conn.effectiveType === 'string'
    ? conn.effectiveType.trim().toLowerCase()
    : '';
  if (effectiveType === 'slow-2g' || effectiveType === '2g') {
    return false;
  }
  if (
    typeof conn.downlink === 'number'
    && Number.isFinite(conn.downlink)
    && conn.downlink > 0
    && conn.downlink < SFX_MIN_DOWNLINK_MBPS
  ) {
    return false;
  }
  return true;
}

export function setSfxFileCatalog(catalog) {
  sfxFileCatalog = catalog && typeof catalog === 'object' ? catalog : SFX_FILES_BY_KEY;
  sfxBufferCache = new Map();
  sfxPendingFetches = new Map();
  sfxFailedUrls = new Set();
  sfxConsecutiveFailures = 0;
  sfxNetworkDegraded = false;
  sfxLastVariantByKey = new Map();
}

export function getSfxFileCatalog() {
  return sfxFileCatalog;
}

export function resetSfxCache() {
  sfxBufferCache = new Map();
  sfxPendingFetches = new Map();
  sfxFailedUrls = new Set();
  sfxConsecutiveFailures = 0;
  sfxNetworkDegraded = false;
  sfxLastVariantByKey = new Map();
  sfxGestureUnlocked = false;
}

export function getSfxLoaderState() {
  return {
    cachedCount: sfxBufferCache.size,
    cachedUrls: [...sfxBufferCache.keys()],
    pendingUrls: [...sfxPendingFetches.keys()],
    failedUrls: [...sfxFailedUrls],
    consecutiveFailures: sfxConsecutiveFailures,
    networkDegraded: sfxNetworkDegraded,
    bandwidthSufficient: isBandwidthSufficientForSfx(),
  };
}

export function selectNextSfxVariant(sfxKey, entries, rng = Math.random) {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  if (entries.length === 1) {
    sfxLastVariantByKey.set(sfxKey, entries[0].url);
    return entries[0];
  }
  const lastUrl = sfxLastVariantByKey.get(sfxKey) || null;
  const candidates = lastUrl
    ? entries.filter((item) => item && item.url !== lastUrl)
    : entries;
  const pool = candidates.length > 0 ? candidates : entries;
  const rawRand = Number(rng());
  const normalized = Number.isFinite(rawRand) ? Math.max(0, Math.min(0.999999, rawRand)) : 0;
  const picked = pool[Math.floor(normalized * pool.length)] || pool[0];
  if (picked?.url) {
    sfxLastVariantByKey.set(sfxKey, picked.url);
  }
  return picked;
}

function decodeSfxArrayBuffer(ctx, arrayBuffer) {
  return new Promise((resolve, reject) => {
    try {
      let settled = false;
      const onSuccess = (decoded) => {
        if (settled) return;
        settled = true;
        resolve(decoded);
      };
      const onError = (err) => {
        if (settled) return;
        settled = true;
        reject(err || new Error('SfxDecodeError'));
      };
      const maybePromise = ctx.decodeAudioData(arrayBuffer, onSuccess, onError);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(onSuccess, onError);
      }
    } catch (err) {
      reject(err);
    }
  });
}

function loadSfxEntry(ctx, entry) {
  const url = entry?.url;
  if (!url || sfxMuted || sfxNetworkDegraded || !isBandwidthSufficientForSfx()) {
    return null;
  }
  if (sfxBufferCache.has(url) || sfxFailedUrls.has(url)) {
    return null;
  }
  if (sfxPendingFetches.has(url)) {
    return sfxPendingFetches.get(url);
  }
  if (typeof fetch !== 'function' || !ctx || typeof ctx.decodeAudioData !== 'function') {
    return null;
  }

  let settled = false;
  let timeoutId = null;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;

  const markFailure = () => {
    if (settled) return;
    settled = true;
    sfxFailedUrls.add(url);
    sfxConsecutiveFailures += 1;
    if (sfxConsecutiveFailures >= SFX_MAX_CONSECUTIVE_FAILURES) {
      sfxNetworkDegraded = true;
    }
  };

  const fetchAndDecode = async () => {
    const fetchOpts = controller ? { signal: controller.signal } : undefined;
    const response = await fetch(url, fetchOpts);
    if (!response || !response.ok || typeof response.arrayBuffer !== 'function') {
      throw new Error('SfxFetchHttpError');
    }
    const rawBuffer = await response.arrayBuffer();
    if (!rawBuffer) {
      throw new Error('SfxEmptyBufferError');
    }
    const decoded = await decodeSfxArrayBuffer(ctx, rawBuffer);
    if (!decoded) {
      throw new Error('SfxNullDecodedBuffer');
    }
    return decoded;
  };

  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      if (controller) {
        try {
          controller.abort();
        } catch {
          // Ignore abort errors
        }
      }
      reject(new Error('SfxFetchTimeout'));
    }, SFX_FETCH_TIMEOUT_MS);
  });

  const workPromise = fetchAndDecode();
  // Prevent unhandled rejection if workPromise rejects after timeoutPromise already won
  workPromise.catch(() => {});

  const trackedPromise = Promise.race([workPromise, timeoutPromise])
    .then((decoded) => {
      if (!settled) {
        settled = true;
        sfxBufferCache.set(url, decoded);
        sfxConsecutiveFailures = 0;
      }
      return decoded;
    })
    .catch(() => {
      markFailure();
      return null;
    })
    .finally(() => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      sfxPendingFetches.delete(url);
    });

  sfxPendingFetches.set(url, trackedPromise);
  return trackedPromise;
}

export function preloadDiscoveredSfx() {
  if (sfxMuted || sfxNetworkDegraded || !isBandwidthSufficientForSfx()) {
    return 0;
  }
  const entries = getDiscoveredSfxEntries(sfxFileCatalog);
  if (entries.length === 0) return 0;

  const graph = ensureAudioGraph({ resume: false });
  if (!graph?.ctx) return 0;

  let startedCount = 0;
  for (const entry of entries) {
    if (!entry?.url || sfxBufferCache.has(entry.url) || sfxPendingFetches.has(entry.url) || sfxFailedUrls.has(entry.url)) {
      continue;
    }
    if (loadSfxEntry(graph.ctx, entry)) {
      startedCount += 1;
    }
  }
  return startedCount;
}

function playCachedSfxBuffer(graph, buffer, { rapid = false, playbackRate = 1, gain = 1 } = {}) {
  if (!graph || !graph.ctx || !graph.sfxGain || !buffer) return false;
  const { ctx, sfxGain } = graph;
  if (typeof ctx.createBufferSource !== 'function') return false;

  try {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const now = ctx.currentTime || 0;
    const baseRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
    const finalRate = rapid
      ? baseRate * (1 + ((Math.random() * 2) - 1) * SFX_RAPID_JITTER_RANGE)
      : baseRate;

    if (src.playbackRate) {
      if (typeof src.playbackRate.setValueAtTime === 'function') {
        safeSetParam(src.playbackRate, finalRate, now);
      } else if ('value' in src.playbackRate) {
        src.playbackRate.value = finalRate;
      }
    }

    const chain = [src];
    if (gain !== 1 && typeof ctx.createGain === 'function') {
      const amp = ctx.createGain();
      safeSetParam(amp.gain, Math.max(0, gain), now);
      src.connect(amp);
      amp.connect(sfxGain);
      chain.push(amp);
    } else {
      src.connect(sfxGain);
    }

    if ('onended' in src) {
      src.onended = () => {
        for (const node of chain) {
          if (node && typeof node.disconnect === 'function') {
            try {
              node.disconnect();
            } catch {
              // Ignore disconnect errors
            }
          }
        }
      };
    }

    src.start(now);
    return true;
  } catch {
    return false;
  }
}

/* Zero-latency drop-in SFX dispatcher:
 * Plays an already-decoded AudioBuffer through sfxGain ONLY if bandwidth is sufficient
 * and the buffer is ready in cache; otherwise returns false immediately so procedural SFX fires. */
function tryPlayDropInSfx(graph, keyOrKeys, options = {}) {
  if (!graph || sfxMuted) return false;
  if (!isBandwidthSufficientForSfx()) return false;

  const keys = Array.isArray(keyOrKeys) ? keyOrKeys : [keyOrKeys];
  for (const key of keys) {
    const files = getSfxFilesForKey(key, sfxFileCatalog);
    if (!files || files.length === 0) continue;

    const ready = files.filter((entry) => sfxBufferCache.has(entry.url));
    if (ready.length > 0) {
      const picked = selectNextSfxVariant(key, ready);
      const buffer = picked ? sfxBufferCache.get(picked.url) : null;
      if (buffer && playCachedSfxBuffer(graph, buffer, options)) {
        // Quietly warm remaining uncached sibling variants in background without blocking
        if (!sfxNetworkDegraded && ready.length < files.length) {
          for (const entry of files) {
            if (!sfxBufferCache.has(entry.url) && !sfxPendingFetches.has(entry.url) && !sfxFailedUrls.has(entry.url)) {
              loadSfxEntry(graph.ctx, entry);
            }
          }
        }
        return true;
      }
      return false;
    }

    // Discovered file(s) exist for this key but are not decoded yet: warm asynchronously and fall back immediately
    if (!sfxNetworkDegraded) {
      for (const entry of files) {
        if (!sfxPendingFetches.has(entry.url) && !sfxFailedUrls.has(entry.url)) {
          loadSfxEntry(graph.ctx, entry);
        }
      }
    }
    return false;
  }

  return false;
}

/* --- Combat & Lore Procedural SFX ---------------------------------------- */

/* Vanguard Heavy Charge: rising whoosh on hold start */
export function playChargeStartFeedback() {
  const graph = getSfxGraph();
  if (!graph) return;
  if (tryPlayDropInSfx(graph, 'charge_start')) return;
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
  if (graph && !tryPlayDropInSfx(graph, 'charge_ready')) {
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
  const sfxKeys = isCrit ? ['hit_heavy_crit', 'hit_heavy'] : 'hit_heavy';
  if (graph && !tryPlayDropInSfx(graph, sfxKeys, { rapid: true })) {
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
  if (tryPlayDropInSfx(graph, 'followup_spawn')) return;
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
    const followupKeys = isCrit ? ['hit_followup_crit', 'hit_followup'] : 'hit_followup';
    if (graph && !tryPlayDropInSfx(graph, followupKeys, { rapid: true })) {
      scheduleNoise(graph, graph.sfxGain, {
        duration: 0.055,
        gain: 0.16,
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
        gain: 0.18,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: 1318.51,
        endFreq: 1760,
        startOffset: 0.035,
        duration: 0.1,
        type: 'sine',
        gain: 0.13,
      });
    }
    vibrate([12, 14, 20]);
    return;
  }

  if (tier === 'perfect') {
    const perfectKeys = isCrit ? ['hit_perfect_crit', 'hit_perfect'] : 'hit_perfect';
    if (graph && !tryPlayDropInSfx(graph, perfectKeys, { rapid: true })) {
      // Crisp bright steel slash + golden harmonic ring
      scheduleNoise(graph, graph.sfxGain, {
        duration: 0.07,
        gain: 0.17,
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
        gain: 0.18,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: isCrit ? 1318.51 : 987.77,
        endFreq: isCrit ? 1760 : 1318.51,
        startOffset: 0.025,
        duration: 0.14,
        type: 'sine',
        gain: 0.13,
      });
    }
    vibrate(isCrit ? [18, 22, 32] : [14, 18, 22]);
  } else if (tier === 'counter') {
    if (graph && !tryPlayDropInSfx(graph, 'hit_counter', { rapid: true })) {
      scheduleNoise(graph, graph.sfxGain, {
        duration: 0.065,
        gain: 0.16,
        filterType: 'bandpass',
        filterFreq: 2600,
        filterEndFreq: 4800,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: 520,
        endFreq: 1040,
        duration: 0.16,
        type: 'sine',
        gain: 0.19,
      });
    }
    vibrate([15, 15, 25]);
  } else {
    // Good sword strike: clean metallic slash + crisp steel ring (cuts cleanly over 136-160 BPM music)
    const goodKeys = isCrit ? ['hit_good_crit', 'hit_good'] : 'hit_good';
    if (graph && !tryPlayDropInSfx(graph, goodKeys, { rapid: true })) {
      scheduleNoise(graph, graph.sfxGain, {
        duration: 0.06,
        gain: isCrit ? 0.17 : 0.145,
        filterType: 'bandpass',
        filterFreq: 2300,
        filterEndFreq: 4200,
        filterQ: 1.45,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: isCrit ? 620 : 490,
        endFreq: isCrit ? 980 : 740,
        duration: 0.11,
        type: 'triangle',
        gain: isCrit ? 0.165 : 0.14,
      });
      if (isCrit) {
        scheduleTone(graph, graph.sfxGain, {
          freq: 1046.5,
          endFreq: 1396.91,
          startOffset: 0.02,
          duration: 0.11,
          type: 'sine',
          gain: 0.12,
        });
      }
    }
    vibrate(isCrit ? [15, 15] : 10);
  }
}

/* Enemy hit landing on Hero: dull/heavy low-end thud (clearly distinct from hero slash) */
export function playEnemyHitFeedback(isCritOrHeavy = false, { blockedByShield = false } = {}) {
  const graph = getSfxGraph();
  const enemyHitKeys = blockedByShield
    ? ['enemy_hit_blocked', isCritOrHeavy ? 'enemy_hit_heavy' : 'enemy_hit']
    : (isCritOrHeavy ? ['enemy_hit_heavy', 'enemy_hit'] : 'enemy_hit');
  if (graph && !tryPlayDropInSfx(graph, enemyHitKeys, { rapid: true })) {
    // Low blunt punch
    scheduleTone(graph, graph.sfxGain, {
      freq: isCritOrHeavy ? 108 : 130,
      endFreq: isCritOrHeavy ? 32 : 44,
      duration: isCritOrHeavy ? 0.2 : 0.14,
      type: 'sine',
      gain: isCritOrHeavy ? 0.3 : 0.24,
      attack: 0.003,
    });
    // Dull lowpass impact noise
    scheduleNoise(graph, graph.sfxGain, {
      duration: isCritOrHeavy ? 0.12 : 0.085,
      gain: isCritOrHeavy ? 0.2 : 0.15,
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
        gain: 0.14,
      });
    }
  }
  vibrate(isCritOrHeavy ? 28 : 14);
}

/* Active Parry: Normal chime vs Tight (shrunken) higher/sharper crystalline chime */
export function playParryFeedback(isCritOrHeavy = false, { isTight = false } = {}) {
  const graph = getSfxGraph();
  const parryKey = isTight ? 'parry_tight' : 'parry_normal';
  if (graph && !tryPlayDropInSfx(graph, parryKey, { rapid: true })) {
    const baseFreq = isTight ? 880 : 587.33;
    const midFreq = isTight ? 1318.51 : 880;
    const peakFreq = isTight
      ? (isCritOrHeavy ? 2093 : 1760)
      : (isCritOrHeavy ? 1479.98 : 1174.66);

    scheduleNoise(graph, graph.sfxGain, {
      duration: isTight ? 0.05 : 0.06,
      gain: isTight ? 0.17 : 0.14,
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
      gain: 0.21,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: midFreq,
      endFreq: peakFreq,
      startOffset: 0.035,
      duration: isTight ? 0.17 : 0.15,
      type: 'sine',
      gain: isTight ? 0.2 : 0.16,
    });
    if (isTight) {
      // Sharp crystalline overtone unique to Tight Parry
      scheduleTone(graph, graph.sfxGain, {
        freq: 2637.02,
        endFreq: 2093,
        startOffset: 0.02,
        duration: 0.12,
        type: 'sine',
        gain: 0.1,
      });
    }
  }
  vibrate(isCritOrHeavy ? [18, 18, 30] : (isTight ? [14, 12, 26] : [16, 16, 24]));
}

/* Parry Lockout / early tap muted clack */
export function playParryWhiffFeedback({ isLockoutTap = false } = {}) {
  const graph = getSfxGraph();
  const whiffKey = isLockoutTap ? 'parry_lockout' : 'parry_whiff';
  if (graph && !tryPlayDropInSfx(graph, whiffKey)) {
    scheduleNoise(graph, graph.sfxGain, {
      duration: isLockoutTap ? 0.03 : 0.045,
      gain: isLockoutTap ? 0.09 : 0.13,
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
      gain: isLockoutTap ? 0.09 : 0.12,
      filterType: 'lowpass',
      filterFreq: 520,
    });
  }
  vibrate(isLockoutTap ? 8 : 18);
}

/* Miss feedback */
export function playMissFeedback() {
  const graph = getSfxGraph();
  if (graph && !tryPlayDropInSfx(graph, 'hero_miss')) {
    scheduleTone(graph, graph.sfxGain, {
      freq: 185,
      endFreq: 92,
      duration: 0.14,
      type: 'sawtooth',
      gain: 0.12,
      filterType: 'lowpass',
      filterFreq: 680,
    });
  }
  vibrate(32);
}

/* Legacy evade helper */
export function playEvadeFeedback() {
  const graph = getSfxGraph();
  if (graph && !tryPlayDropInSfx(graph, 'hero_evade')) {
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
  if (graph && !tryPlayDropInSfx(graph, 'shield_shatter')) {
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
  if (graph && !tryPlayDropInSfx(graph, 'enemy_enrage')) {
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
  if (tryPlayDropInSfx(graph, 'caster_cast')) return;
  scheduleTone(graph, graph.sfxGain, {
    freq: 340,
    endFreq: 540,
    duration: 0.18,
    type: 'sine',
    gain: 0.13,
  });
  scheduleTone(graph, graph.sfxGain, {
    freq: 510,
    endFreq: 455,
    startOffset: 0.11,
    duration: 0.16,
    type: 'triangle',
    gain: 0.11,
    detune: 14,
  });
}

/* Caster Hex landed vs Interrupted dispell */
export function playDisruptionFeedback(interrupted = false) {
  const graph = getSfxGraph();
  if (!graph) return;
  const disruptionKey = interrupted ? 'disruption_interrupted' : 'disruption_landed';
  if (tryPlayDropInSfx(graph, disruptionKey)) return;
  if (interrupted) {
    scheduleTone(graph, graph.sfxGain, {
      freq: 660,
      endFreq: 990,
      duration: 0.12,
      type: 'triangle',
      gain: 0.17,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 990,
      endFreq: 1380,
      startOffset: 0.055,
      duration: 0.14,
      type: 'sine',
      gain: 0.16,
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
    if (!tryPlayDropInSfx(graph, 'counter_stance_active')) {
      scheduleTone(graph, graph.sfxGain, {
        freq: 440,
        endFreq: 420,
        duration: 0.22,
        type: 'sawtooth',
        gain: 0.14,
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
        gain: 0.13,
      });
    }
    vibrate([12, 16, 12]);
  } else if (!tryPlayDropInSfx(graph, 'counter_stance_warn')) {
    scheduleNoise(graph, graph.sfxGain, {
      duration: 0.075,
      gain: 0.11,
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
      gain: 0.12,
    });
  }
}

/* Enchantment swap cues (Fire / Ice / Lightning / None) */
export function playEnchantmentSwapFeedback(enchantmentId) {
  const graph = getSfxGraph();
  if (!graph) return;
  if (enchantmentId === ID_FIRE) {
    if (!tryPlayDropInSfx(graph, 'enchant_fire')) {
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
    }
  } else if (enchantmentId === ID_ICE) {
    if (!tryPlayDropInSfx(graph, 'enchant_ice')) {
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
    }
  } else if (enchantmentId === ID_LIGHTNING) {
    if (!tryPlayDropInSfx(graph, 'enchant_lightning')) {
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
    }
  } else if (!tryPlayDropInSfx(graph, 'enchant_none')) {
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

/* Combo-Spending Skill cast stings:
 * - Tactical Surge: crisp cyan/white interrupt shockwave snap (+ heightened chime on interrupt)
 * - Blood Pact: deep resonant crimson heartbeat thrum + rising ruby harmonic shimmer
 * - No Mercy: fierce fiery detuned sawtooth power-fifth roar + rising crackle sweep */
export function playSkillFeedback(skillIdOrOptions = null, opts = {}) {
  const skillId = typeof skillIdOrOptions === 'string'
    ? skillIdOrOptions
    : (skillIdOrOptions?.skillId ?? opts?.skillId ?? null);
  const didInterrupt = Boolean(
    typeof skillIdOrOptions === 'object' && skillIdOrOptions !== null
      ? skillIdOrOptions.didInterrupt
      : opts?.didInterrupt,
  );
  const graph = getSfxGraph();

  if (skillId === SKILL_TACTICAL_SURGE) {
    const surgeKeys = didInterrupt
      ? ['skill_tactical_surge_interrupt', 'skill_tactical_surge']
      : 'skill_tactical_surge';
    if (graph && !tryPlayDropInSfx(graph, surgeKeys)) {
      // Punchy kinetic pulse + crisp cyan-white shockwave snap
      scheduleTone(graph, graph.sfxGain, {
        freq: 210,
        endFreq: 58,
        duration: 0.16,
        type: 'sine',
        gain: 0.24,
      });
      scheduleNoise(graph, graph.sfxGain, {
        duration: 0.14,
        gain: didInterrupt ? 0.19 : 0.13,
        filterType: 'bandpass',
        filterFreq: 2600,
        filterEndFreq: 5400,
        filterQ: 1.8,
      });
      const notes = didInterrupt
        ? [783.99, 1174.66, 1567.98, 2093.0]
        : [659.25, 987.77, 1318.51];
      notes.forEach((freq, idx) => {
        scheduleTone(graph, graph.sfxGain, {
          freq,
          endFreq: freq * 1.04,
          startOffset: idx * 0.032,
          duration: 0.15,
          type: idx % 2 === 0 ? 'triangle' : 'sine',
          gain: didInterrupt ? 0.15 : 0.12,
        });
      });
    }
    vibrate(didInterrupt ? [20, 14, 28] : [14, 14]);
    return;
  }

  if (skillId === SKILL_BLOOD_PACT) {
    if (graph && !tryPlayDropInSfx(graph, 'skill_blood_pact')) {
      // Deep double heartbeat pulse + velvety rising ruby harmonic shimmer
      scheduleTone(graph, graph.sfxGain, {
        freq: 112,
        endFreq: 56,
        duration: 0.18,
        type: 'sine',
        gain: 0.26,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: 146.83,
        endFreq: 73.42,
        startOffset: 0.095,
        duration: 0.2,
        type: 'triangle',
        gain: 0.2,
      });
      [293.66, 440.0, 587.33].forEach((freq, idx) => {
        scheduleTone(graph, graph.sfxGain, {
          freq,
          endFreq: freq * 1.02,
          startOffset: 0.04 + idx * 0.055,
          duration: 0.28,
          type: idx === 0 ? 'triangle' : 'sine',
          gain: 0.13,
          attack: 0.014,
          filterType: 'lowpass',
          filterFreq: 1850,
        });
      });
      scheduleNoise(graph, graph.sfxGain, {
        startOffset: 0.03,
        duration: 0.18,
        gain: 0.08,
        filterType: 'bandpass',
        filterFreq: 720,
        filterEndFreq: 1480,
        filterQ: 2.0,
      });
    }
    vibrate([18, 28, 22]);
    return;
  }

  if (skillId === SKILL_NO_MERCY) {
    if (graph && !tryPlayDropInSfx(graph, 'skill_no_mercy')) {
      // Aggressive fiery detuned sawtooth power-fifth roar + blazing crackle sweep
      scheduleTone(graph, graph.sfxGain, {
        freq: 220,
        endFreq: 246.94,
        duration: 0.3,
        type: 'sawtooth',
        gain: 0.16,
        detune: -9,
        filterType: 'lowpass',
        filterFreq: 920,
        filterEndFreq: 3400,
        filterQ: 2.2,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: 329.63,
        endFreq: 369.99,
        startOffset: 0.02,
        duration: 0.28,
        type: 'sawtooth',
        gain: 0.14,
        detune: 9,
        filterType: 'lowpass',
        filterFreq: 1200,
        filterEndFreq: 3800,
        filterQ: 2.0,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: 659.25,
        endFreq: 880,
        startOffset: 0.06,
        duration: 0.22,
        type: 'triangle',
        gain: 0.14,
      });
      scheduleNoise(graph, graph.sfxGain, {
        duration: 0.22,
        gain: 0.17,
        filterType: 'bandpass',
        filterFreq: 1500,
        filterEndFreq: 4600,
        filterQ: 1.5,
      });
    }
    vibrate([26, 14, 34]);
    return;
  }

  if (graph && !tryPlayDropInSfx(graph, 'skill_cast')) {
    scheduleTone(graph, graph.sfxGain, {
      freq: 440,
      endFreq: 880,
      duration: 0.2,
      type: 'triangle',
      gain: 0.16,
    });
  }
  vibrate([16, 16]);
}

const LOOT_RARITY_SFX_KEYS = Object.freeze({
  common: 'loot_drop_common',
  uncommon: 'loot_drop_uncommon',
  rare: 'loot_drop_rare',
  epic: 'loot_drop_epic',
  legendary: 'loot_drop_legendary',
  perfectLegendary: 'loot_drop_perfect_legendary',
});

/* Loot Drop: ascending pitch & harmonic richness by item rarity */
export function playLootDropFeedback(rarity = 'common') {
  const profile = LOOT_RARITY_PROFILES[rarity] || LOOT_RARITY_PROFILES.common;
  const sfxKey = LOOT_RARITY_SFX_KEYS[rarity] || LOOT_RARITY_SFX_KEYS.common;
  const graph = getSfxGraph();
  if (graph && !tryPlayDropInSfx(graph, sfxKey)) {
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
    if (graph && !tryPlayDropInSfx(graph, 'combo_milestone_50')) {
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
    if (graph && !tryPlayDropInSfx(graph, 'combo_milestone_25')) {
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
    if (graph && !tryPlayDropInSfx(graph, 'combo_milestone_15')) {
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

/* Run Outcomes: victory, defeat, retreat (triggers SFX sting + ducks/resolves or slows/filters active music) */
export function playRunOutcomeFeedback(outcome) {
  if (
    activeTrackId
    && !isAmbientTrackId(activeTrackId)
    && (
      outcome === RUN_OUTCOMES.VICTORY
      || outcome === RUN_OUTCOMES.DEFEAT
      || outcome === RUN_OUTCOMES.RETREAT
    )
  ) {
    const prevOutcome = musicContext.runOutcome;
    musicContext = { ...musicContext, runOutcome: outcome };
    applyBusGainsAndFilter({ smooth: true });
    if (outcome === RUN_OUTCOMES.VICTORY && prevOutcome !== RUN_OUTCOMES.VICTORY && !musicMuted) {
      const musicGraph = ensureAudioGraph({ resume: false });
      if (musicGraph && resolvedOutcomeChordFor !== activeTrackId) {
        resolvedOutcomeChordFor = activeTrackId;
        scheduleVictoryResolutionChord(musicGraph, MUSIC_PROFILES[activeTrackId]);
      }
    }
  }

  const graph = getSfxGraph();
  if (outcome === RUN_OUTCOMES.VICTORY) {
    if (graph && !tryPlayDropInSfx(graph, 'run_victory')) {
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
    if (graph && !tryPlayDropInSfx(graph, 'run_defeat')) {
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
    if (graph && !tryPlayDropInSfx(graph, 'run_retreat')) {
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
  if (graph && !tryPlayDropInSfx(graph, 'level_up')) {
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

export function playUpgradeConfirmFeedback({ tier = null, isEmpowered = false, isJackpot = false } = {}) {
  const graph = getSfxGraph();
  const isFiveX = tier === 'jackpot' || Boolean(isJackpot);
  const isThreeX = !isFiveX && (tier === 'pity' || Boolean(isEmpowered));

  if (isFiveX) {
    if (graph && !tryPlayDropInSfx(graph, 'upgrade_pick_jackpot')) {
      // Brighter radiant mythic ascending chime + sparkling overtone for 5x Jackpot pick
      const notes = [659.25, 880, 1108.73, 1318.51, 1760, 2217.46];
      notes.forEach((freq, idx) => {
        const startOffset = idx * 0.036;
        scheduleTone(graph, graph.sfxGain, {
          freq,
          startOffset,
          duration: idx === notes.length - 1 ? 0.36 : 0.17,
          type: idx % 2 === 0 ? 'triangle' : 'sine',
          gain: 0.155,
        });
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: 2637.02,
        startOffset: 0.16,
        duration: 0.32,
        type: 'sine',
        gain: 0.085,
      });
      scheduleNoise(graph, graph.sfxGain, {
        startOffset: 0.05,
        duration: 0.16,
        gain: 0.085,
        filterType: 'highpass',
        filterFreq: 6200,
      });
    }
    vibrate([16, 12, 20, 12, 28]);
    return;
  }

  if (isThreeX) {
    if (graph && !tryPlayDropInSfx(graph, 'upgrade_pick_pity')) {
      // Richer golden ascending major-9th arpeggio + harmonic shimmer for 3x Empowered pick
      const notes = [587.33, 739.99, 880, 1174.66, 1479.98];
      notes.forEach((freq, idx) => {
        const startOffset = idx * 0.042;
        scheduleTone(graph, graph.sfxGain, {
          freq,
          startOffset,
          duration: idx === notes.length - 1 ? 0.3 : 0.16,
          type: idx % 2 === 0 ? 'triangle' : 'sine',
          gain: 0.15,
        });
      });
      // Warm harmonic chord swell on top
      scheduleTone(graph, graph.sfxGain, {
        freq: 1760,
        startOffset: 0.14,
        duration: 0.28,
        type: 'sine',
        gain: 0.09,
      });
      scheduleNoise(graph, graph.sfxGain, {
        startOffset: 0.06,
        duration: 0.13,
        gain: 0.075,
        filterType: 'highpass',
        filterFreq: 5400,
      });
    }
    vibrate([16, 14, 24]);
    return;
  }

  if (graph && !tryPlayDropInSfx(graph, 'upgrade_pick_standard')) {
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

/* Mini-Boss Breather Heal: gentle emerald restorative triad + victory shimmer */
export function playMiniBossHealFeedback() {
  const graph = getSfxGraph();
  if (graph && !tryPlayDropInSfx(graph, 'miniboss_heal')) {
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((freq, idx) => {
      scheduleTone(graph, graph.sfxGain, {
        freq,
        startOffset: idx * 0.055,
        duration: idx === notes.length - 1 ? 0.34 : 0.2,
        type: idx % 2 === 0 ? 'sine' : 'triangle',
        gain: 0.13,
      });
    });
    scheduleNoise(graph, graph.sfxGain, {
      startOffset: 0.04,
      duration: 0.12,
      gain: 0.055,
      filterType: 'highpass',
      filterFreq: 4800,
    });
  }
  vibrate([12, 18, 18]);
}

/* Level-Up Reroll: crisp 3-beat card-shuffle / dice-tumble tactile cue */
export function playUpgradeRerollFeedback() {
  const graph = getSfxGraph();
  if (graph && !tryPlayDropInSfx(graph, 'upgrade_reroll')) {
    const shuffleFreqs = [440, 554.37, 659.25];
    shuffleFreqs.forEach((freq, idx) => {
      const startOffset = idx * 0.036;
      scheduleNoise(graph, graph.sfxGain, {
        startOffset,
        duration: 0.032,
        gain: 0.085 + idx * 0.015,
        filterType: 'bandpass',
        filterFreq: 1500 + idx * 850,
        filterEndFreq: 950 + idx * 400,
        filterQ: 2.4,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq,
        endFreq: freq * 1.12,
        startOffset: startOffset + 0.008,
        duration: 0.065,
        type: 'triangle',
        gain: 0.09,
      });
    });
  }
  vibrate([8, 18, 10]);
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
  if (!tryPlayDropInSfx(graph, 'low_hp_heartbeat')) {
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
  }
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
  if (graph && !tryPlayDropInSfx(graph, 'chest_tap', { playbackRate: 0.94 + ratio * 0.22 })) {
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
  const bossKey = isActBoss ? 'boss_entry_act' : 'boss_entry_miniboss';
  if (graph && !tryPlayDropInSfx(graph, bossKey)) {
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

/* Same-Slot Reforge: crisp metallic anvil ring + spark hiss (+ rising triad on rarity promotion, radiant shimmer on Perfect upgrade) */
export function playReforgeFeedback({ upgradedToPerfect = false, upgradedRarity = false } = {}) {
  const isRarityPromotion = Boolean(upgradedRarity && !upgradedToPerfect);
  const reforgeKey = upgradedToPerfect
    ? 'reforge_perfect'
    : (isRarityPromotion ? 'reforge_rarity_up' : 'reforge_standard');
  const graph = getSfxGraph();
  if (graph && !tryPlayDropInSfx(graph, reforgeKey)) {
    // Metallic anvil strike fundamental + inharmonic steel overtone
    scheduleTone(graph, graph.sfxGain, {
      freq: 220,
      endFreq: 138,
      startOffset: 0,
      duration: 0.11,
      type: 'triangle',
      gain: 0.2,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 1480,
      endFreq: 1290,
      startOffset: 0,
      duration: 0.22,
      type: 'sine',
      gain: 0.14,
      filterType: 'bandpass',
      filterFreq: 1800,
      filterQ: 4.5,
    });
    scheduleTone(graph, graph.sfxGain, {
      freq: 2490,
      endFreq: 2240,
      startOffset: 0.008,
      duration: 0.18,
      type: 'triangle',
      gain: 0.09,
    });
    // Hot forge spark burst
    scheduleNoise(graph, graph.sfxGain, {
      startOffset: 0,
      duration: 0.09,
      gain: 0.12,
      filterType: 'bandpass',
      filterFreq: 3400,
      filterEndFreq: 5800,
      filterQ: 1.8,
    });

    if (upgradedToPerfect) {
      // Upgraded celebratory golden/mythic arpeggio shimmer
      const notes = [659.25, 880, 1174.66, 1567.98, 2093, 2637.02];
      notes.forEach((freq, idx) => {
        scheduleTone(graph, graph.sfxGain, {
          freq,
          startOffset: 0.065 + idx * 0.04,
          duration: idx === notes.length - 1 ? 0.36 : 0.18,
          type: idx % 2 === 0 ? 'triangle' : 'sine',
          gain: 0.15,
        });
      });
      scheduleNoise(graph, graph.sfxGain, {
        startOffset: 0.12,
        duration: 0.18,
        gain: 0.085,
        filterType: 'highpass',
        filterFreq: 6200,
      });
    } else if (isRarityPromotion) {
      // Rising crystalline 4-note triad celebrating Normal Reforge rarity promotion
      const notes = [587.33, 739.99, 880, 1174.66];
      notes.forEach((freq, idx) => {
        scheduleTone(graph, graph.sfxGain, {
          freq,
          startOffset: 0.055 + idx * 0.042,
          duration: idx === notes.length - 1 ? 0.28 : 0.15,
          type: idx % 2 === 0 ? 'triangle' : 'sine',
          gain: 0.135,
        });
      });
    } else {
      // Crisp forged fifth confirmation chime
      scheduleTone(graph, graph.sfxGain, {
        freq: 587.33,
        endFreq: 659.25,
        startOffset: 0.055,
        duration: 0.12,
        type: 'triangle',
        gain: 0.12,
      });
      scheduleTone(graph, graph.sfxGain, {
        freq: 880,
        endFreq: 1046.5,
        startOffset: 0.095,
        duration: 0.16,
        type: 'sine',
        gain: 0.13,
      });
    }
  }
  vibrate(upgradedToPerfect ? [20, 14, 20, 14, 34] : (isRarityPromotion ? [18, 14, 22, 14] : [16, 14, 18]));
}

/* Salvage Essence gain: brief crystalline pickup chime scaled to amount & Normal vs Legendary currency */
export function playSalvageEssenceFeedback(essenceGained = 1, essenceType = 'legendary') {
  const amount = Math.max(0, Number(essenceGained) || 0);
  if (amount <= 0) return;
  const isNormal = essenceType === 'normal';
  const isHighYield = amount >= 3;
  const salvageKeys = isNormal
    ? 'salvage_essence_normal'
    : (isHighYield ? ['salvage_essence_perfect', 'salvage_essence_legendary'] : 'salvage_essence_legendary');
  const graph = getSfxGraph();
  if (graph && !tryPlayDropInSfx(graph, salvageKeys)) {
    const notes = isNormal
      ? (isHighYield ? [523.25, 659.25, 1046.5] : [523.25, 783.99])
      : (isHighYield ? [659.25, 880, 1318.51] : [587.33, 880]);
    notes.forEach((freq, idx) => {
      scheduleTone(graph, graph.sfxGain, {
        freq,
        startOffset: idx * 0.045,
        duration: idx === notes.length - 1 ? 0.22 : 0.12,
        type: 'sine',
        gain: isHighYield ? 0.13 : 0.11,
      });
    });
  }
  vibrate(isHighYield ? [12, 16, 18] : 10);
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
