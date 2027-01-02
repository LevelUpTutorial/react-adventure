/* Core game constants, upgrade config, timing window tiers, and combo escalation settings. */

export const SAVE_COMPATIBILITY = 3;

export const GAME_MODES = Object.freeze({
  SOFTCORE: 'softcore',
  HARDCORE: 'hardcore',
});
export const DEFAULT_GAME_MODE = GAME_MODES.SOFTCORE;

export const GAME_MODE_META = Object.freeze({
  [GAME_MODES.SOFTCORE]: Object.freeze({
    id: GAME_MODES.SOFTCORE,
    label: 'Softcore',
    shortLabel: 'SC',
    icon: '🛡',
    tagline: 'Keep hero on death · City retreat enabled',
  }),
  [GAME_MODES.HARDCORE]: Object.freeze({
    id: GAME_MODES.HARDCORE,
    label: 'Hardcore',
    shortLabel: 'HC',
    icon: '💀',
    tagline: 'True permadeath · Save erased on death · No mid-run retreat',
  }),
});

export function normalizeGameMode(gameMode) {
  return gameMode === GAME_MODES.HARDCORE ? GAME_MODES.HARDCORE : GAME_MODES.SOFTCORE;
}

export function isHardcoreMode(stateOrMode) {
  if (typeof stateOrMode === 'string') {
    return stateOrMode === GAME_MODES.HARDCORE;
  }
  return stateOrMode?.gameMode === GAME_MODES.HARDCORE;
}

export const DEFAULT_NAME = 'Unnamed Hero';
export const GENDER_MALE = 'male';
export const GENDER_FEMALE = 'female';
export const DEFAULT_GENDER = GENDER_MALE;

export const MAX_LEVEL = 70;
export const XP_TO_LEVEL2 = 100;
export const XP_SCALING = 1.3;

/* Enemy XP reward multipliers (applied to defeated enemy rewards; level XP thresholds unchanged) */
export const ENEMY_XP_REWARD_MULT = Object.freeze({
  REGULAR: 0.5,
  MINI_BOSS: 0.7,
  ACT_BOSS: 0.9,
});

/* Non-compounded Enemy HP & Armored Shield durability multipliers */
export const ENEMY_DURABILITY_MULT = Object.freeze({
  REGULAR: 1.2,
  MINI_BOSS: 1.5,
  ACT_BOSS: 1.5,
});

/* Progressive Act durability multipliers applied once to Enemy HP & Armored Shield (Acts 1–4 unchanged) */
export const ACT_DURABILITY_MULT = Object.freeze({
  act1: 1,
  act2: 1,
  act3: 1,
  act4: 1,
  act5: 1.2,
  act6: 1.5,
  act7: 1.85,
  act8: 2.25,
});

/* Mini-Boss Breather Heal restored immediately on Mini-Boss defeat */
export const MINI_BOSS_HEAL_PCT = 0.4;

/* Hero stat safety clamps & overflow conversion */
export const MIN_ATTACK_SPEED = 350;
export const MIN_ENEMY_ATTACK_SPEED = 1200;
export const MAX_DAMAGE_REDUCTION = 85;
export const MAX_EVADE_CHANCE = 50;
export const MAX_CRIT_CHANCE = 100;
export const CRIT_OVERFLOW_TO_DAMAGE_RATIO = 1; // +1% Crit Damage per +1% Crit Chance above 100%

/* Aggregated trigger-affix stacking caps */
export const AFFIX_CAPS = Object.freeze({
  SKILL_REFUND_COST_RATIO: 0.5, // Cap effective refund per skill use at Math.floor(comboCost * 0.5)
  PARRY_STAGGER_MS: 1000,       // Max aggregated parry stagger bonus across gear slots
  COMBO_LIGHTNING_PCT: 250,     // Max aggregated 3rd-hit lightning proc % Attack
  PARRY_BURN_SEC: 8,            // Max aggregated parry burn duration (highest base + 1s per extra piece)
  PARRY_CHILL_SEC: 8,           // Max aggregated parry chill duration (highest base + 1s per extra piece)
  PARRY_STATIC_STACKS: 2,       // Max aggregated parry static stacks applied per parry
  MAX_SKILL_REFUND_DISPLAY: 7,  // Max effective refund on highest-cost (15x) skill
});

/* Normal Essence salvage & same-slot Reforge (Common–Epic, strictly separate from Legendary Essence) */
export const COMMON_SALVAGE_ESSENCE = 1;
export const UNCOMMON_SALVAGE_ESSENCE = 2;
export const RARE_SALVAGE_ESSENCE = 3;
export const EPIC_SALVAGE_ESSENCE = 4;
export const NORMAL_REFORGE_ESSENCE_COST = 20;

/* Endgame loot: Perfect Legendary affixes, Legendary Essence salvage & same-slot Reforge */
export const PERFECT_LEGENDARY_AFFIX_COUNT = 3;
export const LEGENDARY_SALVAGE_ESSENCE = 1;
export const PERFECT_LEGENDARY_SALVAGE_ESSENCE = 3;
export const REFORGE_ESSENCE_COST = 5;

/* Anti-stunlock diminishing returns & encounter cap */
export const STUN_RULES = Object.freeze({
  MAX_STUNS_PER_ENCOUNTER: 3,    // Hard cap on stuns per enemy encounter
  IMMUNITY_TURNS_AFTER_STUN: 1,  // Enemy must complete 1 full swing cycle before another stun applies
  DR_DURATION_MULT_PER_STUN: 0.5, // Bonus stun delay halves after each stun (100% -> 50% -> 25%)
  INTERRUPT_STUN_BONUS_MS: 750,  // Extra cooldown delay from Lightning Telegraph Interrupt
});

/* Level-up upgrades */
export const UPGRADE_PER_LEVELUP = 3;
export const OPTIONS_PER_LEVELUP = 3;
export const LEVELUP_JACKPOT_CHANCE = 0.01;
export const LEVELUP_JACKPOT_MULT = 5;
export const LEVELUP_PITY_INTERVAL = 5;
export const LEVELUP_PITY_MULT = 3;
export const LEVELUP_REROLLS_PER_ACT = 1;
export const LEVELUP_HEAL_RATIO = 0.2;

export const DAMAGE_INCREMENT = 5;
export const MAX_HEALTH_INCREMENT = 80;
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
    roleTag: 'Breaker',
    mechanicId: 'heavy_charge',
    summary: 'Hold-to-Charge Heavy · Parry Shield · High HP',
    base_health: 416,
    attack_speed: 1540,
    parry_window_ms: 265,
    parry_shield_flat: 18,
    parry_shield_pct: 10,
    evade_chance: 10,
    crit_chance: 26,
    crit_damage: 175,
  },
  [GENDER_FEMALE]: {
    gender: GENDER_FEMALE,
    title: 'Duelist',
    roleTag: 'Striker',
    mechanicId: 'double_beat',
    summary: 'Double-Beat Follow-Up · Fast Tempo · Precision',
    base_health: 277,
    attack_speed: 1260,
    parry_window_ms: 230,
    parry_shield_flat: 0,
    parry_shield_pct: 0,
    evade_chance: 12,
    crit_chance: 22,
    crit_damage: 140,
  },
};

export const COMBO_MILESTONES = Object.freeze([15, 25, 50]);
export const LOW_HP_THRESHOLD_RATIO = 0.35;

/* Active timing combat, dynamic sweet-spot, parry, combo escalation & hero mechanics */
export const TIMING = {
  DEFAULT_CENTER_RATIO: 0.28,
  CENTER_MIN_RATIO: 0.20,
  CENTER_MAX_RATIO: 0.48,
  CENTER_SHIFT_MIN: 0.07,
  CENTER_SHIFT_MAX: 0.15,
  PERFECT_HALF_MS: 46, // -5% relative from 48ms (92ms vs 96ms total)
  PERFECT_SPEED_RATIO: 0.057, // -5% relative from 0.06
  MIN_PERFECT_HALF_MS: 20, // Safe readable floor on mobile
  GOOD_HALF_MS: 135,
  GOOD_SPEED_RATIO: 0.16,
  MIN_GOOD_HALF_MS: 36,
  LIGHTNING_GOOD_ZONE_MULT: 1.05, // +5% relative Good zone width while Lightning is active
  PERFECT_DAMAGE_MULT: 1.35,
  PERFECT_CRIT_BONUS: 15,
  GOOD_DAMAGE_MULT: 1.0,
  COUNTER_DAMAGE_MULT: 1.3,
  // Male Vanguard: Hold-to-Charge Heavy Strike
  HEAVY_CHARGE_MS: 240,
  HEAVY_PERFECT_MULT: 2.15,
  HEAVY_GOOD_MULT: 1.7,
  HEAVY_CRIT_BONUS: 20,
  HEAVY_STAGGER_MS: 480,
  // Female Duelist: Double-Beat Follow-Up after Perfect Strike
  FOLLOWUP_DURATION_MS: 680,
  FOLLOWUP_CENTER_RATIO: 0.34,
  FOLLOWUP_GOOD_HALF_MS: 112,
  FOLLOWUP_PERFECT_HALF_MS: 44, // -5% relative from 46ms (88ms vs 92ms total)
  FOLLOWUP_MIN_PERFECT_HALF_MS: 21,
  FOLLOWUP_PERFECT_MULT: 1.15,
  FOLLOWUP_GOOD_MULT: 0.85,
  // Combo Escalation
  ESCALATION_STEP_COMBO: 5, // Every 5x Combo increases speed & grants +25% dmg
  ESCALATION_DMG_PER_TIER: 25,
  ESCALATION_SPEED_PER_TIER: 0.07, // +7% cursor speed per 5x tier
  MAX_ESCALATION_SPEED_TIERS: 10,
  MAX_ESCALATION_DMG_TIERS: 16,
  BASE_PARRY_WINDOW_MS: 240,
  PARRY_BONUS_PER_AGILITY: 1.5, // Slight parry window widening from agility/evade stat
  MIN_PARRY_WINDOW_MS: 130,
  MAX_PARRY_WINDOW_MS: 420,
  TIGHT_PARRY_WINDOW_MULT: 0.6, // Two-state Parry: landing a Parry narrows the next window to 60% (single step)
  PARRY_LOCKOUT_MS: 550,
};

/* Hitstop (brief combat freeze in ms for snappy tactile feel) */
export const HITSTOP_MS = {
  good: 0,
  perfect: 45,
  followup: 38,
  crit: 75,
  perfectCrit: 105,
  heavy: 115,
  counter: 75,
  parry: 80,
  enemyDeath: 90,
};

/* Enemy level-variance scaling */
export const ENEMY_SCALING = {
  HEALTH_CHANGE: 0.08,
  XP_CHANGE: 0.08,
  ATTACK_CHANGE: 0.08,
  LEVEL_RANGE: 3,
};

/* Unified Run Summary outcomes, causes of death, and modal input guard */
export const RUN_OUTCOMES = Object.freeze({
  VICTORY: 'victory',
  DEFEAT: 'defeat',
  RETREAT: 'retreat',
});

export const CAUSE_OF_DEATH = Object.freeze({
  MISSED_NORMAL_PARRY: 'Missed Normal Parry',
  MISSED_TIGHT_PARRY: 'Missed Tight Parry',
  UNPARRIED_HEAVY_SLAM: 'Unparried Heavy Slam',
  COUNTER_STANCE_REFLECT: 'Counter-Stance Reflect',
  ENEMY_STRIKE: 'Enemy Strike',
});

export const RUN_SUMMARY_INPUT_GUARD_MS = 600;

