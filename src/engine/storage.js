/* LocalStorage persistence with compatibility versioning. */
import { SAVE_COMPATIBILITY } from '../data/constants.js';

function getStorageKey(gender) {
  return `react-adventure-${gender}`;
}

export function saveGameState(state) {
  if (!state?.hero?.gender) return;
  try {
    const key = getStorageKey(state.hero.gender);
    localStorage.setItem(key, JSON.stringify(state));
  } catch (error) {
    console.error('[storage] Failed to save game state:', error);
  }
}

export function loadGameState(gender) {
  try {
    const raw = localStorage.getItem(getStorageKey(gender));
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (error) {
    console.error('[storage] Failed to load game state:', error);
    return null;
  }
}

export const AUDIO_PREFS_STORAGE_KEY = 'react-adventure-audio-prefs';

export const DEFAULT_AUDIO_PREFERENCES = Object.freeze({
  sfxMuted: false,
  musicMuted: false,
});

export function isSaveCompatible(saved) {
  return Boolean(saved && saved.compatability === SAVE_COMPATIBILITY && saved.hero);
}

export function loadAudioPreferences() {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_AUDIO_PREFERENCES };
  }
  try {
    const raw = localStorage.getItem(AUDIO_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_PREFERENCES };
    const parsed = JSON.parse(raw);
    return {
      sfxMuted: Boolean(parsed?.sfxMuted),
      musicMuted: Boolean(parsed?.musicMuted),
    };
  } catch (error) {
    console.error('[storage] Failed to load audio preferences:', error);
    return { ...DEFAULT_AUDIO_PREFERENCES };
  }
}

export function saveAudioPreferences(prefs) {
  if (typeof localStorage === 'undefined') return;
  try {
    const payload = {
      sfxMuted: Boolean(prefs?.sfxMuted),
      musicMuted: Boolean(prefs?.musicMuted),
    };
    localStorage.setItem(AUDIO_PREFS_STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.error('[storage] Failed to save audio preferences:', error);
  }
}
