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

export function isSaveCompatible(saved) {
  return Boolean(saved && saved.compatability === SAVE_COMPATIBILITY && saved.hero);
}
