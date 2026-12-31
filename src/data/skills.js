/* Declarative Combo-Spending Active Skills.
 * Spending Combo creates a tactical trade-off between maintaining high 5x Escalation
 * DPS tiers vs. triggering reactive interrupts or timed combat stances.
 * Different skills may run in parallel; self-stacking/refresh while active or on cooldown is blocked. */

export const SKILL_TACTICAL_SURGE = 'TACTICAL_SURGE';
export const SKILL_BLOOD_PACT = 'BLOOD_PACT';
export const SKILL_NO_MERCY = 'NO_MERCY';

export const SKILL_RULES = Object.freeze({
  TACTICAL_SURGE_COST: 5,
  TACTICAL_SURGE_COOLDOWN_MS: 5000,
  BLOOD_PACT_COST: 15,
  BLOOD_PACT_DURATION_MS: 20000,
  BLOOD_PACT_LIFESTEAL_RATIO: 0.005,
  BLOOD_PACT_LIFESTEAL_PCT: 0.5,
  BLOOD_PACT_ATTACK_SPEED_PCT: 5,
  NO_MERCY_COST: 15,
  NO_MERCY_DURATION_MS: 20000,
  NO_MERCY_DAMAGE_DEALT_PCT: 10,
  NO_MERCY_DAMAGE_TAKEN_PCT: 10,
});

function formatDurationSec(ms) {
  return `${Math.round(ms / 1000)}s`;
}

export const SKILLS = Object.freeze({
  [SKILL_TACTICAL_SURGE]: Object.freeze({
    id: SKILL_TACTICAL_SURGE,
    hotkey: '1',
    name: 'Tactical Surge',
    shortLabel: 'SURGE',
    icon: '💠',
    theme: 'surge',
    comboCost: SKILL_RULES.TACTICAL_SURGE_COST,
    cooldownMs: SKILL_RULES.TACTICAL_SURGE_COOLDOWN_MS,
    durationMs: 0,
    accent: '#38bdf8',
    baseDesc: `Interrupts active Caster Hex, Heavy Slam, and Counter-Stance (${formatDurationSec(SKILL_RULES.TACTICAL_SURGE_COOLDOWN_MS)} CD).`,
  }),
  [SKILL_BLOOD_PACT]: Object.freeze({
    id: SKILL_BLOOD_PACT,
    hotkey: '2',
    name: 'Blood Pact',
    shortLabel: 'BLOOD',
    icon: '🩸',
    theme: 'blood',
    comboCost: SKILL_RULES.BLOOD_PACT_COST,
    cooldownMs: 0,
    durationMs: SKILL_RULES.BLOOD_PACT_DURATION_MS,
    lifestealRatio: SKILL_RULES.BLOOD_PACT_LIFESTEAL_RATIO,
    lifestealPct: SKILL_RULES.BLOOD_PACT_LIFESTEAL_PCT,
    attackSpeedBonusPct: SKILL_RULES.BLOOD_PACT_ATTACK_SPEED_PCT,
    accent: '#f43f5e',
    baseDesc: `${formatDurationSec(SKILL_RULES.BLOOD_PACT_DURATION_MS)}: +${SKILL_RULES.BLOOD_PACT_LIFESTEAL_PCT}% Lifesteal (overheal converts to Shield) & +${SKILL_RULES.BLOOD_PACT_ATTACK_SPEED_PCT}% Attack Speed.`,
  }),
  [SKILL_NO_MERCY]: Object.freeze({
    id: SKILL_NO_MERCY,
    hotkey: '3',
    name: 'No Mercy',
    shortLabel: 'MERCY',
    icon: '💥',
    theme: 'mercy',
    comboCost: SKILL_RULES.NO_MERCY_COST,
    cooldownMs: 0,
    durationMs: SKILL_RULES.NO_MERCY_DURATION_MS,
    damageDealtBonusPct: SKILL_RULES.NO_MERCY_DAMAGE_DEALT_PCT,
    damageTakenPenaltyPct: SKILL_RULES.NO_MERCY_DAMAGE_TAKEN_PCT,
    accent: '#f97316',
    baseDesc: `${formatDurationSec(SKILL_RULES.NO_MERCY_DURATION_MS)}: +${SKILL_RULES.NO_MERCY_DAMAGE_DEALT_PCT}% Damage Dealt and +${SKILL_RULES.NO_MERCY_DAMAGE_TAKEN_PCT}% Damage Taken.`,
  }),
});

export const SKILL_IDS = Object.freeze([
  SKILL_TACTICAL_SURGE,
  SKILL_BLOOD_PACT,
  SKILL_NO_MERCY,
]);

export const SKILL_LIST = Object.freeze([
  SKILLS[SKILL_TACTICAL_SURGE],
  SKILLS[SKILL_BLOOD_PACT],
  SKILLS[SKILL_NO_MERCY],
]);

/* Plain JSON initial / clean skill timer container (strictly serializable). */
export function createCleanSkillState() {
  return {
    active: {
      [SKILL_TACTICAL_SURGE]: 0,
      [SKILL_BLOOD_PACT]: 0,
      [SKILL_NO_MERCY]: 0,
    },
    cooldowns: {
      [SKILL_TACTICAL_SURGE]: 0,
      [SKILL_BLOOD_PACT]: 0,
      [SKILL_NO_MERCY]: 0,
    },
  };
}
