/* Declarative Trigger-Based Gear Affixes for Uncommon+ items.
 * Stored on items as plain JSON `{ id, value, label }` (zero functions in save state). */

import { AFFIX_CAPS, PERFECT_LEGENDARY_AFFIX_COUNT } from './constants.js';

export const AFFIX_PERFECT_SHIELD = 'PERFECT_SHIELD';
export const AFFIX_PARRY_BURN = 'PARRY_BURN';
export const AFFIX_PARRY_CHILL = 'PARRY_CHILL';
export const AFFIX_PARRY_STATIC = 'PARRY_STATIC';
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
  perfectLegendary: PERFECT_LEGENDARY_AFFIX_COUNT,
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
    id: AFFIX_PARRY_CHILL,
    values: { uncommon: 3, rare: 3, epic: 4, legendary: 5, perfectLegendary: 6 },
    format: (v) => `Parrying applies Chill for ${v}s`,
  },
  {
    id: AFFIX_PARRY_STATIC,
    values: { uncommon: 1, rare: 1, epic: 1, legendary: 2, perfectLegendary: 2 },
    format: (v) => `Parrying applies ${v} Static stack${v === 1 ? '' : 's'}`,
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

const AFFIX_BY_ID = Object.freeze(
  Object.fromEntries(AFFIX_POOL.map((def) => [def.id, def])),
);

export function getEffectiveSkillRefund(skillRefund, comboCost) {
  const maxRefund = Math.floor(Math.max(0, comboCost || 0) * AFFIX_CAPS.SKILL_REFUND_COST_RATIO);
  return Math.min(maxRefund, Math.max(0, skillRefund || 0));
}

export function rollItemAffixes(rarity, pool = AFFIX_POOL) {
  const requested = RARITY_AFFIX_COUNT[rarity] || 0;
  if (requested <= 0 || !Array.isArray(pool) || pool.length === 0) return [];

  const seen = new Set();
  const eligible = [];
  for (const def of pool) {
    if (!def?.id || seen.has(def.id)) continue;
    if (def.values?.[rarity] === undefined) continue;
    seen.add(def.id);
    eligible.push(def);
  }

  const count = Math.min(requested, eligible.length);
  if (count <= 0) return [];

  const shuffled = [...eligible];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  return shuffled.slice(0, count).map((def) => {
    const val = def.values[rarity];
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
    parryChillSec: 0,
    parryStaticStacks: 0,
    comboLightningPct: 0,
    shieldBreakCombo: 0,
    perfectHeal: 0,
    parryRipostePct: 0,
    skillRefund: 0,
    parryStaggerMs: 0,
  };

  let maxBurnBase = 0;
  let burnPieces = 0;
  let maxChillBase = 0;
  let chillPieces = 0;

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
          maxBurnBase = Math.max(maxBurnBase, val);
          burnPieces += 1;
          break;
        case AFFIX_PARRY_CHILL:
          maxChillBase = Math.max(maxChillBase, val);
          chillPieces += 1;
          break;
        case AFFIX_PARRY_STATIC:
          totals.parryStaticStacks += val;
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

  if (burnPieces > 0) {
    totals.parryBurnSec = Math.min(AFFIX_CAPS.PARRY_BURN_SEC, maxBurnBase + (burnPieces - 1));
  }
  if (chillPieces > 0) {
    totals.parryChillSec = Math.min(AFFIX_CAPS.PARRY_CHILL_SEC, maxChillBase + (chillPieces - 1));
  }
  totals.parryStaticStacks = Math.min(AFFIX_CAPS.PARRY_STATIC_STACKS, totals.parryStaticStacks);
  totals.comboLightningPct = Math.min(AFFIX_CAPS.COMBO_LIGHTNING_PCT, totals.comboLightningPct);
  totals.parryStaggerMs = Math.min(AFFIX_CAPS.PARRY_STAGGER_MS, totals.parryStaggerMs);

  return totals;
}

const SUMMARY_SPEC = Object.freeze([
  { id: AFFIX_PERFECT_SHIELD, field: 'perfectShield', cap: null },
  { id: AFFIX_PERFECT_HEAL, field: 'perfectHeal', cap: null },
  { id: AFFIX_PARRY_RIPOSTE, field: 'parryRipostePct', cap: null },
  { id: AFFIX_PARRY_BURN, field: 'parryBurnSec', cap: AFFIX_CAPS.PARRY_BURN_SEC },
  { id: AFFIX_PARRY_CHILL, field: 'parryChillSec', cap: AFFIX_CAPS.PARRY_CHILL_SEC },
  { id: AFFIX_PARRY_STATIC, field: 'parryStaticStacks', cap: AFFIX_CAPS.PARRY_STATIC_STACKS },
  { id: AFFIX_PARRY_STAGGER, field: 'parryStaggerMs', cap: AFFIX_CAPS.PARRY_STAGGER_MS },
  { id: AFFIX_COMBO_LIGHTNING, field: 'comboLightningPct', cap: AFFIX_CAPS.COMBO_LIGHTNING_PCT },
  { id: AFFIX_SHIELD_BREAK_COMBO, field: 'shieldBreakCombo', cap: null },
  { id: AFFIX_SKILL_REFUND, field: 'skillRefund', cap: AFFIX_CAPS.MAX_SKILL_REFUND_DISPLAY },
]);

export function summarizeEquippedAffixes(hero) {
  const totals = aggregateEquippedAffixes(hero);
  const pieceCounts = {};
  const slots = ['helm', 'armor', 'boots', 'amulet', 'ring', 'sword'];
  for (const slot of slots) {
    const affixes = hero?.[slot]?.affixes;
    if (!Array.isArray(affixes)) continue;
    for (const affix of affixes) {
      const val = Number(affix?.value) || 0;
      if (val <= 0 || !affix?.id) continue;
      pieceCounts[affix.id] = (pieceCounts[affix.id] || 0) + 1;
    }
  }

  const summaries = [];

  for (const spec of SUMMARY_SPEC) {
    const rawValue = totals[spec.field];
    if (rawValue <= 0) continue;
    const isCapped = spec.cap !== null && rawValue >= spec.cap;
    const displayValue = spec.cap !== null ? Math.min(spec.cap, rawValue) : rawValue;
    const count = pieceCounts[spec.id] || 1;
    const baseLabel = AFFIX_BY_ID[spec.id].format(displayValue);
    const label = spec.id === AFFIX_SKILL_REFUND
      ? `${baseLabel} (max 50% cost)`
      : baseLabel;

    summaries.push({
      id: spec.id,
      value: displayValue,
      count,
      isCapped,
      label,
    });
  }

  return summaries;
}
