/* Core game constants, upgrade config, timing window tiers, and combo shield settings. */

export const SAVE_COMPATIBILITY = 2;

export const DEFAULT_NAME = 'Unnamed Hero';
export const GENDER_MALE = 'male';
export const GENDER_FEMALE = 'female';
export const DEFAULT_GENDER = GENDER_MALE;

export const MAX_LEVEL = 70;
export const XP_TO_LEVEL2 = 100;
export const XP_SCALING = 1.3;

/* Hero stat safety clamps */
export const MIN_ATTACK_SPEED = 350;
export const MAX_DAMAGE_REDUCTION = 85;
export const MAX_EVADE_CHANCE = 75;

/* Level-up upgrades */
export const UPGRADE_PER_LEVELUP = 3;
export const OPTIONS_PER_LEVELUP = 3;

export const DAMAGE_INCREMENT = 5;
export const MAX_HEALTH_INCREMENT = 50;
export const CRIT_CHANCE_INCREMENT = 2;
export const CRIT_DAMAGE_INCREMENT = 10;
export const EVADE_CHANCE_INCREMENT = 2;
export const ATTACK_SPEED_DECREASE = 20;

export const UPGRADE_DAMAGE = `Damage +${DAMAGE_INCREMENT}`;
export const UPGRADE_MAX_HEALTH = `Max Health +${MAX_HEALTH_INCREMENT}`;
export const UPGRADE_CRIT_CHANCE = `Crit Chance +${CRIT_CHANCE_INCREMENT}%`;
export const UPGRADE_CRIT_DAMAGE = `Crit Damage +${CRIT_DAMAGE_INCREMENT}%`;
export const UPGRADE_EVADE_CHANCE = `Evade Chance +${EVADE_CHANCE_INCREMENT}%`;
export const UPGRADE_ATTACK_SPEED = `Attack Cooldown -${ATTACK_SPEED_DECREASE}ms`;

export const UPGRADE_LIMITS = {
  [UPGRADE_DAMAGE]: 999,
  [UPGRADE_MAX_HEALTH]: 999,
  [UPGRADE_CRIT_CHANCE]: 42,
  [UPGRADE_CRIT_DAMAGE]: 999,
  [UPGRADE_EVADE_CHANCE]: 10,
  [UPGRADE_ATTACK_SPEED]: 30,
};

export const HERO_ARCHETYPES = {
  [GENDER_MALE]: {
    gender: GENDER_MALE,
    title: 'Vanguard',
    summary: 'High Crit Chance & Crit Damage',
    attack_speed: 1875,
    evade_chance: 10,
    crit_chance: 36,
    crit_damage: 200,
  },
  [GENDER_FEMALE]: {
    gender: GENDER_FEMALE,
    title: 'Blade Dancer',
    summary: 'Fast Attacks & High Evade',
    attack_speed: 1475,
    evade_chance: 20,
    crit_chance: 16,
    crit_damage: 100,
  },
};

/* Active timing combat & combo shield */
export const TIMING = {
  TARGET_CENTER_MS: 160,
  PERFECT_HALF_MS: 45,
  GOOD_HALF_MS: 135,
  PERFECT_DAMAGE_MULT: 1.35,
  PERFECT_CRIT_BONUS: 15,
  GOOD_DAMAGE_MULT: 1.0,
  COUNTER_DAMAGE_MULT: 1.25,
  COMBO_BONUS_PER_STACK: 2, // +2% per stack above 1
  MAX_COMBO_BONUS_STACKS: 150,
  SHIELD_CHARGE_HITS: 100, // 100 consecutive hits = 1 stored Combo Shield (max 1)
};

/* Hitstop (brief combat freeze in ms for snappy tactile feel) */
export const HITSTOP_MS = {
  good: 0,
  perfect: 45,
  crit: 75,
  perfectCrit: 105,
  counter: 65,
  enemyDeath: 90,
};

/* Enemy level-variance scaling */
export const ENEMY_SCALING = {
  HEALTH_CHANGE: 0.08,
  XP_CHANGE: 0.08,
  ATTACK_CHANGE: 0.08,
  LEVEL_RANGE: 3,
};
