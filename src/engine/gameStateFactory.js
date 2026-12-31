/* Initial GameState factory and pure derived-stat computation.
 * Keeping derived stats computed from (archetype + upgrades + equipment + enchantment)
 * eliminates floating-point drift, equip bugs, and enchantment-revert bugs. */
import {
  DEFAULT_GAME_MODE,
  DEFAULT_NAME,
  DEFAULT_GENDER,
  HERO_ARCHETYPES,
  LEVELUP_REROLLS_PER_ACT,
  SAVE_COMPATIBILITY,
  normalizeGameMode,
  XP_TO_LEVEL2,
  MIN_ATTACK_SPEED,
  MAX_DAMAGE_REDUCTION,
  MAX_EVADE_CHANCE,
  MAX_CRIT_CHANCE,
  CRIT_OVERFLOW_TO_DAMAGE_RATIO,
  DAMAGE_INCREMENT,
  MAX_HEALTH_INCREMENT,
  CRIT_CHANCE_INCREMENT,
  CRIT_DAMAGE_INCREMENT,
  EVADE_CHANCE_INCREMENT,
  ATTACK_SPEED_DECREASE,
  UPGRADE_DAMAGE,
  UPGRADE_MAX_HEALTH,
  UPGRADE_CRIT_CHANCE,
  UPGRADE_CRIT_DAMAGE,
  UPGRADE_EVADE_CHANCE,
  UPGRADE_ATTACK_SPEED,
  TIMING,
} from '../data/constants.js';
import { DEFAULT_ENCHANTMENT, ID_LIGHTNING, getEnchantment } from '../data/enchantments.js';
import { createStarterEquipment } from '../data/items.js';
import { aggregateEquippedAffixes } from '../data/affixes.js';
import { ACT_ENCOUNTERS, getActGauntletMeta } from '../data/encounters.js';
import { CITY_ID } from '../data/locations.js';
import { createCleanSkillState } from '../data/skills.js';
import {
  createDefaultModifiers,
  createInitialChallenges,
  evaluateRunModifiers,
} from './modifiers.js';

export function createActiveRun(
  actId,
  initialStep = 0,
  {
    levelupRerollsLeft = LEVELUP_REROLLS_PER_ACT,
    modifiers = null,
    respecEarnedThisRun = false,
  } = {},
) {
  if (!actId || actId === CITY_ID) return null;
  const total = getActGauntletMeta(actId).total;
  const highestEncounter = Math.min(total, Math.max(0, Number(initialStep) || 0));
  const rerolls = typeof levelupRerollsLeft === 'number' && Number.isFinite(levelupRerollsLeft)
    ? Math.max(0, Math.floor(levelupRerollsLeft))
    : 0;
  const evalMods = evaluateRunModifiers(modifiers);
  return {
    actId,
    highestEncounter,
    peakCombo: 0,
    equippedUpgradesBySlot: {},
    levelupRerollsLeft: rerolls,
    mode: evalMods.mode,
    heat: evalMods.heat,
    modifiers: evalMods.modifiers,
    respecEarnedThisRun: Boolean(respecEarnedThisRun),
  };
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

export function computeHeroStats(hero) {
  const archetype = HERO_ARCHETYPES[hero.gender] || HERO_ARCHETYPES[DEFAULT_GENDER];
  const counts = hero.upgradeCounts || {};
  const ench = getEnchantment(hero.current_enchantment);

  const helm = hero.helm?.itemStats || {};
  const armor = hero.armor?.itemStats || {};
  const boots = hero.boots?.itemStats || {};
  const amulet = hero.amulet?.itemStats || {};
  const ring = hero.ring?.itemStats || {};
  const sword = hero.sword?.itemStats || {};

  const attack = round2(
    5
    + (counts[UPGRADE_DAMAGE] || 0) * DAMAGE_INCREMENT
    + (sword.attack || 0)
  );

  const baseHealth = archetype.base_health;
  const health_full = Math.round(
    baseHealth + (counts[UPGRADE_MAX_HEALTH] || 0) * MAX_HEALTH_INCREMENT
  );

  const rawCritChance = round2(
    archetype.crit_chance
    + (counts[UPGRADE_CRIT_CHANCE] || 0) * CRIT_CHANCE_INCREMENT
    + (ring.crit_chance || 0)
  );
  const crit_chance = round2(Math.min(MAX_CRIT_CHANCE, rawCritChance));
  const crit_overflow = round2(Math.max(0, rawCritChance - MAX_CRIT_CHANCE));
  const crit_overflow_damage = round2(crit_overflow * CRIT_OVERFLOW_TO_DAMAGE_RATIO);

  const crit_damage = round2(
    archetype.crit_damage
    + (counts[UPGRADE_CRIT_DAMAGE] || 0) * CRIT_DAMAGE_INCREMENT
    + (ring.crit_damage || 0)
    + ench.critDamage
    + crit_overflow_damage
  );

  const evade_chance = round2(
    Math.min(
      MAX_EVADE_CHANCE,
      archetype.evade_chance
      + (counts[UPGRADE_EVADE_CHANCE] || 0) * EVADE_CHANCE_INCREMENT
      + (boots.evade_chance || 0)
      + ench.evadeChance
    )
  );

  const baseParryWindow = archetype.parry_window_ms;
  const agilityBonusMs = Math.max(0, evade_chance - archetype.evade_chance) * TIMING.PARRY_BONUS_PER_AGILITY;
  const parry_window_ms = Math.round(
    Math.min(
      TIMING.MAX_PARRY_WINDOW_MS,
      Math.max(TIMING.MIN_PARRY_WINDOW_MS, baseParryWindow + agilityBonusMs),
    )
  );

  const rawAttackSpeed = round2(
    archetype.attack_speed
    - (counts[UPGRADE_ATTACK_SPEED] || 0) * ATTACK_SPEED_DECREASE
    - (sword.attack_speed || 0)
    - ench.attackSpeedBonus
  );
  const attack_speed = Math.max(MIN_ATTACK_SPEED, rawAttackSpeed);
  const good_zone_mult = ench.id === ID_LIGHTNING ? TIMING.LIGHTNING_GOOD_ZONE_MULT : 1;

  const damage_reduction = round2(
    Math.min(
      MAX_DAMAGE_REDUCTION,
      (armor.damage_reduction || 0)
      + (helm.damage_reduction || 0)
      + (amulet.damage_reduction || 0)
    )
  );

  const bonus_damage = round2(
    (amulet.bonus_damage || 0) + (sword.bonus_damage || 0)
  );

  const reflect_damage = round2(ench.reflectDamage);

  const shield_max = Math.round(health_full * 0.65);
  const parry_shield_gain = archetype.parry_shield_flat > 0 || archetype.parry_shield_pct > 0
    ? Math.round(archetype.parry_shield_flat + (health_full * archetype.parry_shield_pct) / 100)
    : 0;
  const affixTotals = aggregateEquippedAffixes(hero);

  return {
    mechanicId: archetype.mechanicId,
    archetypeTitle: archetype.title,
    roleTag: archetype.roleTag,
    attack,
    health_full,
    shield_max,
    parry_shield_gain,
    crit_chance,
    crit_overflow,
    crit_overflow_damage,
    crit_damage,
    evade_chance,
    parry_window_ms,
    attack_speed,
    good_zone_mult,
    damage_reduction,
    bonus_damage,
    reflect_damage,
    affixTotals,
  };
}

function cloneActEncounters() {
  const cloned = {};
  for (const [actId, tables] of Object.entries(ACT_ENCOUNTERS)) {
    cloned[actId] = tables.phase1.map((entry) => ({ ...entry }));
  }
  return cloned;
}

export function createInitialGameState(
  heroName = DEFAULT_NAME,
  gender = DEFAULT_GENDER,
  startLocationId = 'act1',
  gameMode = DEFAULT_GAME_MODE,
) {
  const equipment = createStarterEquipment();
  const baseHero = {
    name: heroName || DEFAULT_NAME,
    gender,
    level: 1,
    xp: 0,
    xp_to_levelup: XP_TO_LEVEL2,
    health: 200,
    shield: 0,
    current_enchantment: DEFAULT_ENCHANTMENT,
    upgradeCounts: {
      [UPGRADE_DAMAGE]: 0,
      [UPGRADE_MAX_HEALTH]: 0,
      [UPGRADE_CRIT_CHANCE]: 0,
      [UPGRADE_CRIT_DAMAGE]: 0,
      [UPGRADE_EVADE_CHANCE]: 0,
      [UPGRADE_ATTACK_SPEED]: 0,
    },
    unspent_points: 0,
    ...equipment,
  };

  const stats = computeHeroStats(baseHero);
  const isActStart = Boolean(startLocationId && startLocationId !== CITY_ID);
  const actTotal = isActStart ? getActGauntletMeta(startLocationId).total : 0;

  return {
    compatability: SAVE_COMPATIBILITY,
    gameMode: normalizeGameMode(gameMode),
    locationId: startLocationId,
    acts_progression: 1,
    playtime: 0,
    attack_combo: 0,
    best_combo: 0,
    parry_tight_active: false,
    timing_center: TIMING.DEFAULT_CENTER_RATIO,
    followup_active: false,
    disruption: null,
    skills: createCleanSkillState(),
    gauntlet: isActStart
      ? { actId: startLocationId, step: 0, total: actTotal }
      : null,
    activeRun: isActStart ? createActiveRun(startLocationId, 0) : null,
    lastRunSummary: null,
    normalEssence: 0,
    legendaryEssence: 0,
    respecPoints: 0,
    hasSeenAct8Ending: false,
    savedModifierPreset: createDefaultModifiers(),
    challenges: createInitialChallenges(1),
    pity: {
      item: 0,
      legendary: 0,
    },
    hero: {
      ...baseHero,
      health: stats.health_full,
      shield: 0,
      attack_cooldown: stats.attack_speed,
      isInCombat: false,
    },
    active_enemy: null,
    next_encounters: [
      { category: 'story', id: 'TUTORIAL_1', storyId: 'TUTORIAL1', weight: 100 },
      { category: 'combat', id: 'WILD_BOAR', enemyId: 'WILD_BOAR', weight: 50 },
      { category: 'story', id: 'TUTORIAL_2', storyId: 'TUTORIAL2', weight: 100 },
      { category: 'combat', id: 'PLAGUE_CROW', enemyId: 'PLAGUE_CROW', weight: 50 },
    ],
    random_encounters: cloneActEncounters(),
  };
}
