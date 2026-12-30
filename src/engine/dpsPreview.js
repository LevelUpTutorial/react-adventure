/* Pure Basic-Attack Avg Hit & Est. DPS preview calculator for the Character Stats tab.
 * Matches combat.js damage math directly (stats.crit_damage is stored as a bonus multiplier:
 * non-crit = 1x, crit = 1 + crit_damage / 100) and ignores on-hit gear procs.
 * Simulates delta upgrades via computeHeroStats() + applyStatUpgrade() so gear bonuses,
 * Crit overflow (1:1 above 100%), and caps (MIN_ATTACK_SPEED / UPGRADE_LIMITS) stay exact. */
import {
  MIN_ATTACK_SPEED,
  UPGRADE_ATTACK_SPEED,
  UPGRADE_CRIT_CHANCE,
  UPGRADE_CRIT_DAMAGE,
  UPGRADE_DAMAGE,
  UPGRADE_LIMITS,
} from '../data/constants.js';
import { computeHeroStats } from './gameStateFactory.js';

export const OFFENSIVE_STAT_KEYS = Object.freeze([
  UPGRADE_DAMAGE,
  UPGRADE_CRIT_CHANCE,
  UPGRADE_CRIT_DAMAGE,
  UPGRADE_ATTACK_SPEED,
]);

export function computeBasicAttackMetrics(stats) {
  const attack = Math.max(0, Number(stats?.attack) || 0);
  const bonusDmgPct = Math.max(0, Number(stats?.bonus_damage) || 0);
  const critChance = Math.min(1, Math.max(0, (Number(stats?.crit_chance) || 0) / 100));
  // Matches combat.js: isCrit ? baseDamage * (1 + stats.crit_damage / 100) : baseDamage
  const critBonusMult = Math.max(0, Number(stats?.crit_damage) || 0) / 100;
  const critMult = 1 + critChance * critBonusMult;
  const avgHit = attack * (1 + bonusDmgPct / 100) * critMult;
  const cooldownMs = Math.max(MIN_ATTACK_SPEED, Number(stats?.attack_speed) || 1000);
  const dps = avgHit / (cooldownMs / 1000);

  return {
    avgHit,
    dps,
    critChance,
    critMult,
    cooldownMs,
  };
}

function simulateStatStep(hero, statKey, pointsToAdd) {
  const current = hero?.upgradeCounts?.[statKey] || 0;
  const limit = UPGRADE_LIMITS[statKey] || 0;
  const applied = Math.min(Math.max(0, pointsToAdd), Math.max(0, limit - current));
  if (applied <= 0) {
    return {
      stats: computeHeroStats(hero),
      applied: 0,
    };
  }
  const simHero = {
    ...hero,
    upgradeCounts: {
      ...(hero.upgradeCounts || {}),
      [statKey]: current + applied,
    },
  };
  return {
    stats: computeHeroStats(simHero),
    applied,
  };
}

export function computeOffensiveDpsPreviews(hero, stepSize = 1) {
  const safeStep = Math.max(1, Math.floor(Number(stepSize) || 1));
  const baseStats = computeHeroStats(hero);
  const base = computeBasicAttackMetrics(baseStats);

  const byStatKey = {};
  let bestDpsStatKey = null;
  let bestDpsPctPerPoint = 0;

  for (const statKey of OFFENSIVE_STAT_KEYS) {
    const currentCount = hero?.upgradeCounts?.[statKey] || 0;
    const limit = UPGRADE_LIMITS[statKey] || 0;
    const remaining = Math.max(0, limit - currentCount);
    const isMaxed = remaining <= 0;

    if (isMaxed) {
      byStatKey[statKey] = {
        statKey,
        isMaxed: true,
        isEffectiveCap: true,
        effectiveStep: 0,
        deltaHit: 0,
        deltaDps: 0,
        deltaDpsPct: 0,
        deltaDpsPctPerPoint: 0,
        isBestDps: false,
      };
      continue;
    }

    const effectiveStep = Math.min(safeStep, remaining);
    const stepSim = simulateStatStep(hero, statKey, effectiveStep);
    const stepMetrics = computeBasicAttackMetrics(stepSim.stats);
    const deltaHit = Math.max(0, stepMetrics.avgHit - base.avgHit);
    const deltaDps = Math.max(0, stepMetrics.dps - base.dps);
    const deltaDpsPct = base.dps > 0 ? (deltaDps / base.dps) * 100 : 0;

    const onePtSim = effectiveStep === 1 ? stepSim : simulateStatStep(hero, statKey, 1);
    const onePtMetrics = effectiveStep === 1 ? stepMetrics : computeBasicAttackMetrics(onePtSim.stats);
    const deltaDps1Pt = Math.max(0, onePtMetrics.dps - base.dps);
    const deltaDpsPctPerPoint = base.dps > 0 ? (deltaDps1Pt / base.dps) * 100 : 0;

    const isEffectiveCap = statKey === UPGRADE_ATTACK_SPEED && deltaDps <= 0;

    byStatKey[statKey] = {
      statKey,
      isMaxed: false,
      isEffectiveCap,
      effectiveStep,
      deltaHit,
      deltaDps,
      deltaDpsPct,
      deltaDpsPctPerPoint,
      isBestDps: false,
    };

    if (deltaDpsPctPerPoint > bestDpsPctPerPoint + 1e-9) {
      bestDpsPctPerPoint = deltaDpsPctPerPoint;
      bestDpsStatKey = statKey;
    }
  }

  if (bestDpsStatKey && byStatKey[bestDpsStatKey]) {
    byStatKey[bestDpsStatKey].isBestDps = true;
  }

  return {
    avgHit: base.avgHit,
    dps: base.dps,
    bestDpsStatKey,
    byStatKey,
  };
}

export function formatDpsSummaryValue(value) {
  const num = Number(value) || 0;
  if (num >= 1000) {
    return Math.round(num).toLocaleString('en-US');
  }
  return num.toFixed(1);
}

export function formatHitDelta(value) {
  const num = Math.max(0, Number(value) || 0);
  if (num >= 100) {
    return Math.round(num).toLocaleString('en-US');
  }
  return num.toFixed(1);
}

export function formatDpsPctDelta(value) {
  const num = Math.max(0, Number(value) || 0);
  if (num > 0 && num < 0.05) {
    return '<0.1';
  }
  return num.toFixed(1);
}
