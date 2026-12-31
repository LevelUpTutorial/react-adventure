/* LocalStorage persistence with compatibility versioning, 4-slot Softcore/Hardcore routing,
 * immediate Hardcore permadeath deletion guards, and seamless save migration. */
import {
  DEFAULT_GAME_MODE,
  GAME_MODES,
  GENDER_FEMALE,
  GENDER_MALE,
  RUN_OUTCOMES,
  SAVE_COMPATIBILITY,
  normalizeGameMode,
} from '../data/constants.js';
import { ENCHANTMENT_RULES, normalizeCombatEnchantment } from '../data/enchantments.js';
import { getActGauntletMeta } from '../data/encounters.js';
import { SKILL_LIST, createCleanSkillState } from '../data/skills.js';
import { computeHeroStats } from './gameStateFactory.js';
import {
  evaluateRunModifiers,
  normalizeChallenges,
  normalizeModifiers,
} from './modifiers.js';

export function getSaveKey(heroClass, gameMode = DEFAULT_GAME_MODE) {
  const mode = normalizeGameMode(gameMode);
  return mode === GAME_MODES.HARDCORE
    ? `react-adventure-${heroClass}-hardcore`
    : `react-adventure-${heroClass}`;
}

export function isHardcoreSaveDead(saved) {
  if (!saved || normalizeGameMode(saved.gameMode) !== GAME_MODES.HARDCORE) {
    return false;
  }
  if (saved.hardcoreDead === true) return true;
  if (saved.lastRunSummary?.outcome === RUN_OUTCOMES.DEFEAT) return true;
  if (typeof saved.hero?.health === 'number' && saved.hero.health <= 0) return true;
  return false;
}

export function migrateGameState(saved) {
  if (!isSaveCompatible(saved)) return saved;

  const gameMode = normalizeGameMode(saved.gameMode);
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
    const maxPayoffMs = ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_MS;
    const rawChillRemainingMs = Math.min(
      ENCHANTMENT_RULES.ICE_CHILL_DURATION_MS,
      Math.max(0, prevStatus.chillRemainingMs || 0),
    );

    // Seamless v3 migration: convert legacy brittle saves cleanly into Frostbit without wiping saves
    let frostbitRemainingMs = Math.min(maxPayoffMs, Math.max(0, prevStatus.frostbitRemainingMs || 0));
    if (
      frostbitRemainingMs <= 0
      && prevStatus.brittle === true
      && rawChillRemainingMs > 0
    ) {
      frostbitRemainingMs = Math.min(maxPayoffMs, rawChillRemainingMs);
    }

    let chillStacks = 0;
    let chillRemainingMs = 0;
    if (frostbitRemainingMs > 0) {
      chillStacks = ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS;
      chillRemainingMs = 0;
    } else if (rawChillRemainingMs > 0) {
      chillStacks = Math.min(
        ENCHANTMENT_RULES.ICE_CHILL_MAX_STACKS,
        Math.max(0, prevStatus.chillStacks || 0),
      );
      chillRemainingMs = chillStacks > 0 ? rawChillRemainingMs : 0;
    }

    const shockedRemainingMs = Math.min(maxPayoffMs, Math.max(0, prevStatus.shockedRemainingMs || 0));
    const staticStacks = shockedRemainingMs > 0
      ? ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS
      : Math.min(
        ENCHANTMENT_RULES.LIGHTNING_STATIC_MAX_STACKS,
        Math.max(0, prevStatus.staticStacks || 0),
      );

    const scorchedRemainingMs = Math.min(maxPayoffMs, Math.max(0, prevStatus.scorchedRemainingMs || 0));
    let burnTicks = Math.max(0, saved.active_enemy.burn_ticks || 0);
    let burnStacks = 0;
    if (scorchedRemainingMs > 0) {
      burnStacks = ENCHANTMENT_RULES.FIRE_BURN_MAX_STACKS;
      burnTicks = Math.max(1, burnTicks || Math.ceil(scorchedRemainingMs / 1000));
    } else if (burnTicks > 0) {
      burnStacks = Math.min(
        ENCHANTMENT_RULES.ELEMENTAL_BUILDUP_MAX_STACKS,
        Math.max(1, saved.active_enemy.burn_stacks || 1),
      );
    }

    nextEnemy = {
      ...saved.active_enemy,
      burn_ticks: burnTicks,
      burn_stacks: burnStacks,
      status: {
        slowed: Math.max(0, prevStatus.slowed || 0),
        chillStacks,
        chillRemainingMs,
        frostbitRemainingMs,
        staticStacks,
        shockedRemainingMs,
        scorchedRemainingMs,
      },
    };
  }

  let nextActiveRun = saved.activeRun;
  if (saved.activeRun && typeof saved.activeRun === 'object') {
    const rawRerolls = saved.activeRun.levelupRerollsLeft;
    const normalizedRerolls = typeof rawRerolls === 'number' && Number.isFinite(rawRerolls)
      ? Math.max(0, Math.floor(rawRerolls))
      : 0;
    const evalMods = evaluateRunModifiers(saved.activeRun.modifiers);
    nextActiveRun = {
      ...saved.activeRun,
      levelupRerollsLeft: normalizedRerolls,
      mode: evalMods.mode,
      heat: evalMods.heat,
      modifiers: evalMods.modifiers,
      respecEarnedThisRun: Boolean(saved.activeRun.respecEarnedThisRun),
    };
  }

  const rawNormalEssence = saved.normalEssence;
  const normalEssence = typeof rawNormalEssence === 'number' && Number.isFinite(rawNormalEssence)
    ? Math.max(0, Math.floor(rawNormalEssence))
    : 0;

  const rawEssence = saved.legendaryEssence;
  const legendaryEssence = typeof rawEssence === 'number' && Number.isFinite(rawEssence)
    ? Math.max(0, Math.floor(rawEssence))
    : 0;

  const rawRespec = saved.respecPoints;
  const respecPoints = typeof rawRespec === 'number' && Number.isFinite(rawRespec)
    ? Math.max(0, Math.floor(rawRespec))
    : 0;

  const hasSeenAct8Ending = Boolean(saved.hasSeenAct8Ending);
  const savedModifierPreset = normalizeModifiers(saved.savedModifierPreset);
  const challenges = normalizeChallenges(saved.challenges, saved.acts_progression);

  const cleanSkills = createCleanSkillState();
  const savedActiveSkills = saved.skills?.active && typeof saved.skills.active === 'object'
    ? saved.skills.active
    : {};
  const savedCooldownSkills = saved.skills?.cooldowns && typeof saved.skills.cooldowns === 'object'
    ? saved.skills.cooldowns
    : {};
  for (const skill of SKILL_LIST) {
    const rawActive = Number(savedActiveSkills[skill.id]);
    const rawCd = Number(savedCooldownSkills[skill.id]);
    const maxDuration = Math.max(0, skill.durationMs || 0);
    const maxCd = Math.max(0, skill.cooldownMs || 0);
    cleanSkills.active[skill.id] = Number.isFinite(rawActive) && rawActive > 0
      ? Math.min(maxDuration, Math.max(0, Math.round(rawActive)))
      : 0;
    cleanSkills.cooldowns[skill.id] = Number.isFinite(rawCd) && rawCd > 0
      ? Math.min(maxCd, Math.max(0, Math.round(rawCd)))
      : 0;
  }

  const cleanedSaved = { ...saved };
  delete cleanedSaved.combo_shield;
  delete cleanedSaved.shield_charge;

  return {
    ...cleanedSaved,
    gameMode,
    skills: cleanSkills,
    normalEssence,
    legendaryEssence,
    respecPoints,
    hasSeenAct8Ending,
    savedModifierPreset,
    challenges,
    gauntlet: nextGauntlet,
    activeRun: nextActiveRun,
    hero: clampedHero,
    active_enemy: nextEnemy,
  };
}

export function deleteGameState(heroClass, gameMode = DEFAULT_GAME_MODE) {
  if (!heroClass || typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(getSaveKey(heroClass, gameMode));
  } catch (error) {
    console.error('[storage] Failed to delete game state:', error);
  }
}

export const clearSaveSlot = deleteGameState;

export function saveGameState(state) {
  if (!state?.hero?.gender) return;
  const mode = normalizeGameMode(state.gameMode);
  if (mode === GAME_MODES.HARDCORE && isHardcoreSaveDead(state)) {
    deleteGameState(state.hero.gender, GAME_MODES.HARDCORE);
    return;
  }
  try {
    const key = getSaveKey(state.hero.gender, mode);
    localStorage.setItem(key, JSON.stringify({ ...state, gameMode: mode }));
  } catch (error) {
    console.error('[storage] Failed to save game state:', error);
  }
}

export function loadGameState(heroClass, gameMode = DEFAULT_GAME_MODE) {
  const mode = normalizeGameMode(gameMode);
  try {
    const raw = localStorage.getItem(getSaveKey(heroClass, mode));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!isSaveCompatible(parsed)) {
      return parsed;
    }
    const migrated = migrateGameState(
      mode === GAME_MODES.HARDCORE ? { ...parsed, gameMode: GAME_MODES.HARDCORE } : parsed,
    );
    if (mode === GAME_MODES.HARDCORE && isHardcoreSaveDead(migrated)) {
      deleteGameState(heroClass, GAME_MODES.HARDCORE);
      return null;
    }
    return migrated;
  } catch (error) {
    console.error('[storage] Failed to load game state:', error);
    return null;
  }
}

export function loadAllSaveSlots() {
  return {
    [GAME_MODES.SOFTCORE]: {
      [GENDER_MALE]: loadGameState(GENDER_MALE, GAME_MODES.SOFTCORE),
      [GENDER_FEMALE]: loadGameState(GENDER_FEMALE, GAME_MODES.SOFTCORE),
    },
    [GAME_MODES.HARDCORE]: {
      [GENDER_MALE]: loadGameState(GENDER_MALE, GAME_MODES.HARDCORE),
      [GENDER_FEMALE]: loadGameState(GENDER_FEMALE, GAME_MODES.HARDCORE),
    },
  };
}

export const AUDIO_PREFS_STORAGE_KEY = 'react-adventure-audio-prefs';

export const DEFAULT_AUDIO_PREFERENCES = Object.freeze({
  sfxMuted: false,
  musicMuted: false,
});

export function isSaveCompatible(saved) {
  return Boolean(saved && saved.compatability === SAVE_COMPATIBILITY && saved.hero);
}

export function isSaveLoadable(saved) {
  return Boolean(isSaveCompatible(saved) && !isHardcoreSaveDead(saved));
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
