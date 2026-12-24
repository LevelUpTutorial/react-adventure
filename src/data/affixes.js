/* Declarative Trigger-Based Gear Affixes for Uncommon+ items.
 * Stored on items as plain JSON `{ id, value, label }` (zero functions in save state). */

export const AFFIX_PERFECT_SHIELD = 'PERFECT_SHIELD';
export const AFFIX_PARRY_BURN = 'PARRY_BURN';
export const AFFIX_COMBO_LIGHTNING = 'COMBO_LIGHTNING';
export const AFFIX_SHIELD_BREAK_COMBO = 'SHIELD_BREAK_COMBO';
export const AFFIX_PERFECT_HEAL = 'PERFECT_HEAL';
export const AFFIX_PARRY_RIPOSTE = 'PARRY_RIPOSTE';
export const AFFIX_SKILL_REFUND = 'SKILL_REFUND';
export const AFFIX_PARRY_STAGGER = 'PARRY_STAGGER';

export const RARITY_AFFIX_COUNT = Object.freeze({
  common: 0,
  uncommon: 1,
  rare: 1,
  epic: 2,
  legendary: 2,
  perfectLegendary: 2,
});

export const AFFIX_POOL = Object.freeze([
  {
    id: AFFIX_PERFECT_SHIELD,
    values: { uncommon: 15, rare: 22, epic: 30, legendary: 42, perfectLegendary: 55 },
    format: (v) => `Perfect Strikes restore ${v} Shield`,
  },
  {
    id: AFFIX_PARRY_BURN,
    values: { uncommon: 3, rare: 3, epic: 4, legendary: 5, perfectLegendary: 6 },
    format: (v) => `Parrying applies Burn for ${v}s`,
  },
  {
    id: AFFIX_COMBO_LIGHTNING,
    values: { uncommon: 55, rare: 70, epic: 85, legendary: 105, perfectLegendary: 125 },
    format: (v) => `Every 3rd Combo hit triggers a free Lightning bolt (${v}% Atk)`,
  },
  {
    id: AFFIX_SHIELD_BREAK_COMBO,
    values: { uncommon: 3, rare: 4, epic: 5, legendary: 6, perfectLegendary: 8 },
    format: (v) => `Breaking an enemy shield grants +${v} Combo`,
  },
  {
    id: AFFIX_PERFECT_HEAL,
    values: { uncommon: 8, rare: 14, epic: 22, legendary: 32, perfectLegendary: 45 },
    format: (v) => `Perfect Strikes restore ${v} HP`,
  },
  {
    id: AFFIX_PARRY_RIPOSTE,
    values: { uncommon: 25, rare: 35, epic: 45, legendary: 60, perfectLegendary: 75 },
    format: (v) => `Parrying deals +${v}% Riposte damage`,
  },
  {
    id: AFFIX_SKILL_REFUND,
    values: { uncommon: 1, rare: 2, epic: 2, legendary: 3, perfectLegendary: 4 },
    format: (v) => `Using a Combo Skill refunds +${v} Combo`,
  },
  {
    id: AFFIX_PARRY_STAGGER,
    values: { uncommon: 240, rare: 320, epic: 400, legendary: 480, perfectLegendary: 600 },
    format: (v) => `Parrying staggers enemy by +${v}ms`,
  },
]);

export function rollItemAffixes(rarity) {
  const count = RARITY_AFFIX_COUNT[rarity] || 0;
  if (count <= 0) return [];

  const shuffled = [...AFFIX_POOL];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  return shuffled.slice(0, count).map((def) => {
    const val = def.values[rarity] ?? def.values.uncommon;
    return {
      id: def.id,
      value: val,
      label: def.format(val),
    };
  });
}

export function aggregateEquippedAffixes(hero) {
  const totals = {
    perfectShield: 0,
    parryBurnSec: 0,
    comboLightningPct: 0,
    shieldBreakCombo: 0,
    perfectHeal: 0,
    parryRipostePct: 0,
    skillRefund: 0,
    parryStaggerMs: 0,
  };

  const slots = ['helm', 'armor', 'boots', 'amulet', 'ring', 'sword'];
  for (const slot of slots) {
    const affixes = hero?.[slot]?.affixes;
    if (!Array.isArray(affixes)) continue;
    for (const affix of affixes) {
      const val = Number(affix?.value) || 0;
      if (val <= 0) continue;
      switch (affix.id) {
        case AFFIX_PERFECT_SHIELD:
          totals.perfectShield += val;
          break;
        case AFFIX_PARRY_BURN:
          totals.parryBurnSec = Math.max(totals.parryBurnSec, val);
          break;
        case AFFIX_COMBO_LIGHTNING:
          totals.comboLightningPct += val;
          break;
        case AFFIX_SHIELD_BREAK_COMBO:
          totals.shieldBreakCombo += val;
          break;
        case AFFIX_PERFECT_HEAL:
          totals.perfectHeal += val;
          break;
        case AFFIX_PARRY_RIPOSTE:
          totals.parryRipostePct += val;
          break;
        case AFFIX_SKILL_REFUND:
          totals.skillRefund += val;
          break;
        case AFFIX_PARRY_STAGGER:
          totals.parryStaggerMs += val;
          break;
        default:
          break;
      }
    }
  }

  return totals;
}
