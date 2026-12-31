/* Weapon enchantments: active tactical counters with 1-tap mid-combat switching.
 * Effects are computed purely from the hero's `current_enchantment` without mutating globals. */

export const ID_NONE = 'none';
export const ID_FIRE = 'Fire';
export const ID_ICE = 'Ice';
export const ID_LIGHTNING = 'Lightning';
export const DEFAULT_ENCHANTMENT = ID_FIRE;

export const ENCHANTMENT_RULES = Object.freeze({
  ELEMENTAL_BUILDUP_MAX_STACKS: 4,
  ELEMENTAL_PAYOFF_TRIGGER_STACKS: 5,
  ELEMENTAL_PAYOFF_DURATION_MS: 6000,
  ELEMENTAL_PAYOFF_DURATION_SEC: 6,
  FIRE_SHIELD_PIERCE_HP_RATIO: 0.30,
  FIRE_SHIELD_DAMAGE_RATIO: 0.75,
  FIRE_BURN_MAX_STACKS: 5,
  FIRE_BURN_DURATION_SEC: 4,
  FIRE_BURN_ATK_RATIO_PER_STACK: 0.24,
  FIRE_BURN_MAX_HP_RATIO_PER_STACK: 0.004,
  FIRE_SCORCHED_LIGHTNING_MULT: 1.45,
  ICE_CHILL_BASE_SLOW_PCT: 10,
  ICE_CHILL_SLOW_PCT_PER_STACK: 5,
  ICE_CHILL_MAX_STACKS: 4,
  ICE_CHILL_DURATION_MS: 4000,
  ICE_FROSTBIT_SLOW_PCT: 30,
  ICE_FROSTBIT_LIGHTNING_MULT: 1.45,
  LIGHTNING_STATIC_MAX_STACKS: 4,
  LIGHTNING_SHOCKED_FIRE_MULT: 1.40,
  LIGHTNING_ATTACK_SPEED_BONUS_MS: 150,
  LIGHTNING_PERFECT_COMBO_BONUS: 1,
});

export function getIceChillSlowPctForStacks(stacks, rules = ENCHANTMENT_RULES) {
  const maxStacks = rules?.ICE_CHILL_MAX_STACKS ?? ENCHANTMENT_RULES.ICE_CHILL_MAX_STACKS;
  const clamped = Math.min(maxStacks, Math.max(0, Math.floor(Number(stacks) || 0)));
  if (clamped <= 0) return 0;
  const basePct = rules?.ICE_CHILL_BASE_SLOW_PCT ?? ENCHANTMENT_RULES.ICE_CHILL_BASE_SLOW_PCT;
  const stepPct = rules?.ICE_CHILL_SLOW_PCT_PER_STACK ?? ENCHANTMENT_RULES.ICE_CHILL_SLOW_PCT_PER_STACK;
  const capPct = rules?.ICE_FROSTBIT_SLOW_PCT ?? ENCHANTMENT_RULES.ICE_FROSTBIT_SLOW_PCT;
  return Math.min(capPct, basePct + (clamped - 1) * stepPct);
}

const ICE_CHILL_MAX_BUILDUP_SLOW_PCT = getIceChillSlowPctForStacks(ENCHANTMENT_RULES.ICE_CHILL_MAX_STACKS);
const ICE_FROSTBIT_LIGHTNING_BONUS_PCT = Math.round((ENCHANTMENT_RULES.ICE_FROSTBIT_LIGHTNING_MULT - 1) * 100);

export const ENCHANTMENTS = Object.freeze({
  [ID_NONE]: Object.freeze({
    id: ID_NONE,
    label: 'None',
    icon: '⚪',
    shortDesc: 'No elemental bonus',
    accent: '#94a3b8',
    critDamage: 0,
    reflectDamage: 0,
    evadeChance: 0,
    attackSpeedBonus: 0,
    shieldPierceHpRatio: 0,
    shieldDamageRatio: 0,
    burnMaxStacks: 0,
    burnDurationSec: 0,
    scorchedLightningMult: 1,
    chillBaseSlowPct: 0,
    chillSlowPctPerStack: 0,
    chillMaxStacks: 0,
    chillDurationMs: 0,
    frostbitSlowPct: 0,
    frostbitLightningMult: 1,
    staticMaxStacks: 0,
    shockedFireMult: 1,
    payoffId: null,
    payoffTriggerStacks: 0,
    payoffDurationMs: 0,
    interruptsTelegraphs: false,
    perfectComboBonus: 0,
    stunChance: 0,
  }),
  [ID_FIRE]: Object.freeze({
    id: ID_FIRE,
    label: 'Fire',
    icon: '🔥',
    shortDesc: '30% Shield Pierce · 75% Shield Dmg · Burn 1–4× → 5th Scorched (6s, +45% Lightning Dmg)',
    accent: '#f97316',
    critDamage: 0,
    reflectDamage: 0,
    evadeChance: 0,
    attackSpeedBonus: 0,
    shieldPierceHpRatio: ENCHANTMENT_RULES.FIRE_SHIELD_PIERCE_HP_RATIO,
    shieldDamageRatio: ENCHANTMENT_RULES.FIRE_SHIELD_DAMAGE_RATIO,
    burnMaxStacks: ENCHANTMENT_RULES.FIRE_BURN_MAX_STACKS,
    burnDurationSec: ENCHANTMENT_RULES.FIRE_BURN_DURATION_SEC,
    scorchedLightningMult: ENCHANTMENT_RULES.FIRE_SCORCHED_LIGHTNING_MULT,
    chillBaseSlowPct: 0,
    chillSlowPctPerStack: 0,
    chillMaxStacks: 0,
    chillDurationMs: 0,
    frostbitSlowPct: 0,
    frostbitLightningMult: 1,
    staticMaxStacks: 0,
    shockedFireMult: 1,
    payoffId: 'scorched',
    payoffTriggerStacks: ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS,
    payoffDurationMs: ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_MS,
    interruptsTelegraphs: false,
    perfectComboBonus: 0,
    stunChance: 0,
  }),
  [ID_ICE]: Object.freeze({
    id: ID_ICE,
    label: 'Ice',
    icon: '❄️',
    shortDesc: `Chill -${ENCHANTMENT_RULES.ICE_CHILL_BASE_SLOW_PCT}% to -${ICE_CHILL_MAX_BUILDUP_SLOW_PCT}% (+${ENCHANTMENT_RULES.ICE_CHILL_SLOW_PCT_PER_STACK}%/hit) → ${ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS}th Frostbit (${ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_SEC}s, -${ENCHANTMENT_RULES.ICE_FROSTBIT_SLOW_PCT}% Slow, +${ICE_FROSTBIT_LIGHTNING_BONUS_PCT}% Lightning Dmg)`,
    accent: '#38bdf8',
    critDamage: 0,
    reflectDamage: 0,
    evadeChance: 0,
    attackSpeedBonus: 0,
    shieldPierceHpRatio: 0,
    shieldDamageRatio: 0,
    burnMaxStacks: 0,
    burnDurationSec: 0,
    scorchedLightningMult: 1,
    chillBaseSlowPct: ENCHANTMENT_RULES.ICE_CHILL_BASE_SLOW_PCT,
    chillSlowPctPerStack: ENCHANTMENT_RULES.ICE_CHILL_SLOW_PCT_PER_STACK,
    chillMaxStacks: ENCHANTMENT_RULES.ICE_CHILL_MAX_STACKS,
    chillDurationMs: ENCHANTMENT_RULES.ICE_CHILL_DURATION_MS,
    frostbitSlowPct: ENCHANTMENT_RULES.ICE_FROSTBIT_SLOW_PCT,
    frostbitLightningMult: ENCHANTMENT_RULES.ICE_FROSTBIT_LIGHTNING_MULT,
    staticMaxStacks: 0,
    shockedFireMult: 1,
    payoffId: 'frostbit',
    payoffTriggerStacks: ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS,
    payoffDurationMs: ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_MS,
    interruptsTelegraphs: false,
    perfectComboBonus: 0,
    stunChance: 0,
  }),
  [ID_LIGHTNING]: Object.freeze({
    id: ID_LIGHTNING,
    label: 'Lightning',
    icon: '⚡',
    shortDesc: 'Static 1–4× → 5th Shocked (6s, +40% Fire/Burn Dmg) · Interrupt · -150ms CD · +5% Good · Perfect +1 Combo',
    accent: '#facc15',
    critDamage: 0,
    reflectDamage: 0,
    evadeChance: 0,
    attackSpeedBonus: ENCHANTMENT_RULES.LIGHTNING_ATTACK_SPEED_BONUS_MS,
    shieldPierceHpRatio: 0,
    shieldDamageRatio: 0,
    burnMaxStacks: 0,
    burnDurationSec: 0,
    scorchedLightningMult: 1,
    chillBaseSlowPct: 0,
    chillSlowPctPerStack: 0,
    chillMaxStacks: 0,
    chillDurationMs: 0,
    frostbitSlowPct: 0,
    frostbitLightningMult: 1,
    staticMaxStacks: ENCHANTMENT_RULES.LIGHTNING_STATIC_MAX_STACKS,
    shockedFireMult: ENCHANTMENT_RULES.LIGHTNING_SHOCKED_FIRE_MULT,
    payoffId: 'shocked',
    payoffTriggerStacks: ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS,
    payoffDurationMs: ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_MS,
    interruptsTelegraphs: true,
    perfectComboBonus: ENCHANTMENT_RULES.LIGHTNING_PERFECT_COMBO_BONUS,
    stunChance: 0,
  }),
});

export const COMBAT_ENCHANTMENT_IDS = Object.freeze([ID_FIRE, ID_ICE, ID_LIGHTNING]);

export const COMBAT_ENCHANTMENT_LIST = Object.freeze([
  ENCHANTMENTS[ID_FIRE],
  ENCHANTMENTS[ID_ICE],
  ENCHANTMENTS[ID_LIGHTNING],
]);

export const ENCHANTMENT_LIST = COMBAT_ENCHANTMENT_LIST;

export function isCombatEnchantment(id) {
  return id === ID_FIRE || id === ID_ICE || id === ID_LIGHTNING;
}

export function normalizeCombatEnchantment(id) {
  return isCombatEnchantment(id) ? id : DEFAULT_ENCHANTMENT;
}

export function getEnchantment(id) {
  return ENCHANTMENTS[id] || ENCHANTMENTS[ID_NONE];
}
