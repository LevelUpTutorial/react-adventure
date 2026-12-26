/* LocalStorage persistence with compatibility versioning and seamless save migration. */
import { SAVE_COMPATIBILITY } from '../data/constants.js';
import { ENCHANTMENT_RULES, normalizeCombatEnchantment } from '../data/enchantments.js';
import { getActGauntletMeta } from '../data/encounters.js';
import { computeHeroStats } from './gameStateFactory.js';

function getStorageKey(gender) {
  return `react-adventure-${gender}`;
}

export function migrateGameState(saved) {
  if (!isSaveCompatible(saved)) return saved;

  const normalizedEnchantment = normalizeCombatEnchantment(saved.hero.current_enchantment);
  const heroWithEnchant = normalizedEnchantment !== saved.hero.current_enchantment
    ? { ...saved.hero, current_enchantment: normalizedEnchantment }
    : saved.hero;

  const stats = computeHeroStats(heroWithEnchant);
  const clampedHero = {
    ...heroWithEnchant,
    health: Math.min(stats.health_full, Math.max(0, heroWithEnchant.health ?? stats.health_full)),
    shield: Math.min(stats.shield_max, Math.max(0, heroWithEnchant.shield || 0)),
    attack_cooldown: Math.min(stats.attack_speed, Math.max(0, heroWithEnchant.attack_cooldown ?? stats.attack_speed)),
  };

  let nextGauntlet = saved.gauntlet;
  if (saved.gauntlet && saved.gauntlet.actId) {
    const expectedTotal = getActGauntletMeta(saved.gauntlet.actId).total;
    const clampedStep = Math.min(expectedTotal, Math.max(0, saved.gauntlet.step || 0));
    if (saved.gauntlet.total !== expectedTotal || saved.gauntlet.step !== clampedStep) {
      nextGauntlet = {
        ...saved.gauntlet,
        step: clampedStep,
        total: expectedTotal,
      };
    }
  }

  let nextEnemy = saved.active_enemy;
  if (saved.active_enemy) {
    const prevStatus = saved.active_enemy.status || {};
    const chillStacks = Math.min(
      ENCHANTMENT_RULES.ICE_CHILL_MAX_STACKS,
      Math.max(0, prevStatus.chillStacks || 0),
    );
    const chillRemainingMs = Math.max(0, prevStatus.chillRemainingMs || 0);
    const burnTicks = Math.max(0, saved.active_enemy.burn_ticks || 0);
    const burnStacks = burnTicks > 0
      ? Math.min(
        ENCHANTMENT_RULES.FIRE_BURN_MAX_STACKS,
        Math.max(1, saved.active_enemy.burn_stacks || 1),
      )
      : 0;
    nextEnemy = {
      ...saved.active_enemy,
      burn_ticks: burnTicks,
      burn_stacks: burnStacks,
      status: {
        slowed: Math.max(0, prevStatus.slowed || 0),
        chillStacks,
        chillRemainingMs,
        brittle: chillStacks >= ENCHANTMENT_RULES.ICE_CHILL_MAX_STACKS && chillRemainingMs > 0,
      },
    };
  }

  let nextActiveRun = saved.activeRun;
  if (saved.activeRun && typeof saved.activeRun === 'object') {
    const rawRerolls = saved.activeRun.levelupRerollsLeft;
    const normalizedRerolls = typeof rawRerolls === 'number' && Number.isFinite(rawRerolls)
      ? Math.max(0, Math.floor(rawRerolls))
      : 0;
    if (saved.activeRun.levelupRerollsLeft !== normalizedRerolls) {
      nextActiveRun = {
        ...saved.activeRun,
        levelupRerollsLeft: normalizedRerolls,
      };
    }
  }

  return {
    ...saved,
    gauntlet: nextGauntlet,
    activeRun: nextActiveRun,
    hero: clampedHero,
    active_enemy: nextEnemy,
  };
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
    const parsed = JSON.parse(raw);
    return isSaveCompatible(parsed) ? migrateGameState(parsed) : parsed;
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
