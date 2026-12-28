/* Pure, DOM-free helpers for Combat HUD layout & mirrored status ordering.
 * Keeps dual HP+Shield/Armor bar segmentation, center-outward status mirroring,
 * buildup vs. 6s payoff chip distinction, and inactive element corner-pip cues
 * deterministic and unit-testable across all hero/enemy combat states. */
import { ENCHANTMENT_RULES, ID_FIRE, ID_ICE, ID_LIGHTNING } from '../data/enchantments.js';
import { isEnemyFrostbit, isEnemyScorched, isEnemyShocked } from './combat.js';

/**
 * Canonical center-outward status priority order.
 * Index 0 sits closest to the center axis; higher indices extend outward.
 * Active 6s payoffs sit ahead of 1-4 buildup chips so narrow phones always show active payoffs first.
 * Shared hero/enemy buildup statuses (armor, burn, slow) still mirror identically around center.
 */
export const STATUS_BADGE_PRIORITY = Object.freeze([
  'armor',
  'scorched',
  'frostbit',
  'shocked',
  'burn',
  'slow',
  'static',
  'aegis',
  'hex',
  'stance',
  'flurry',
  'immune',
]);

const PRIORITY_RANK = Object.freeze(
  STATUS_BADGE_PRIORITY.reduce((acc, type, idx) => {
    acc[type] = idx;
    return acc;
  }, {}),
);

/**
 * Compute proportional fill percentages for an integrated dual HP + Shield/Armor bar.
 * When (hp + shield) <= maxHp, the denominator is maxHp so missing HP remains visible.
 * When (hp + shield) > maxHp (e.g. full HP + active shield), the denominator expands to
 * (hp + shield) so both segments stay strictly inside 100% width with accurate proportions.
 */
export function computeDualBarSegments(hp, maxHp, shield = 0) {
  const safeHp = Math.max(0, Number(hp) || 0);
  const safeMaxHp = Math.max(1, Number(maxHp) || 1);
  const safeShield = Math.max(0, Number(shield) || 0);
  const total = safeHp + safeShield;
  const denom = Math.max(safeMaxHp, total);

  const hpPct = Math.max(0, Math.min(100, (safeHp / denom) * 100));
  const shieldPct = safeShield > 0
    ? Math.max(0, Math.min(100 - hpPct, (safeShield / denom) * 100))
    : 0;

  return {
    hpPct,
    shieldPct,
    hasShield: safeShield > 0,
  };
}

/**
 * Determines which INACTIVE element buttons should show a subtle pulsing corner pip
 * when the active enemy currently has that element's matching 6s payoff debuff:
 * - Lightning pip: active Frostbit or Scorched (hidden once Lightning is equipped)
 * - Fire pip: active Shocked (hidden once Fire is equipped)
 */
export function getReadyPayoffElements(enemy, activeEnchantmentId) {
  const frostbitActive = isEnemyFrostbit(enemy);
  const scorchedActive = isEnemyScorched(enemy);
  const shockedActive = isEnemyShocked(enemy);
  return {
    [ID_FIRE]: Boolean(shockedActive && activeEnchantmentId !== ID_FIRE),
    [ID_ICE]: false,
    [ID_LIGHTNING]: Boolean((frostbitActive || scorchedActive) && activeEnchantmentId !== ID_LIGHTNING),
  };
}

function getPriorityRank(type) {
  return Object.prototype.hasOwnProperty.call(PRIORITY_RANK, type)
    ? PRIORITY_RANK[type]
    : STATUS_BADGE_PRIORITY.length;
}

function formatCountdownSec(ms) {
  return `${Math.max(1, Math.ceil(ms / 1000))}s`;
}

/**
 * Build mirrored Hero (left) and Enemy (right) status badge descriptors anchored
 * to the center axis using STATUS_BADGE_PRIORITY.
 *
 * Hero badges are returned in DOM left-to-right order (outermost -> innermost),
 * so right-aligning them (`justify-content: flex-end`) mirrors Enemy badges
 * (innermost -> outermost, left-aligned with `justify-content: flex-start`).
 */
export function buildMirroredStatusBadges({
  heroShield = 0,
  heroBurnStacks = 0,
  heroBurnTicks = 0,
  heroSlowPct = 0,
  heroAegis = false,
  heroDisruption = null,
  enemyShield = 0,
  enemyBurnStacks = 0,
  enemyBurnTicks = 0,
  enemyScorchedRemainingMs = 0,
  enemyChillStacks = 0,
  enemyIsSlowed = false,
  enemyFrostbitRemainingMs = 0,
  enemyStaticStacks = 0,
  enemyShockedRemainingMs = 0,
  enemyStanceState = 'idle',
  enemyIsFlurry = false,
  enemyFlurryRemaining = 1,
  enemyFlurryMaxBeats = 1,
  enemyIsStunImmune = false,
} = {}) {
  const heroCenterOut = [];
  const enemyCenterOut = [];

  // 1. Armor / Shield (identical blue color coding & numeric-only shield formatting on both sides)
  const cleanHeroShield = Math.round(Math.max(0, heroShield || 0));
  if (cleanHeroShield > 0) {
    heroCenterOut.push({
      id: 'hero-armor',
      type: 'armor',
      variant: 'chip-armor',
      text: `${cleanHeroShield}`,
      hasShieldIcon: true,
      isPayoff: false,
      title: `Active Hero Shield: absorbs ${cleanHeroShield} incoming damage`,
    });
  }

  const cleanEnemyShield = Math.ceil(Math.max(0, enemyShield || 0));
  if (cleanEnemyShield > 0) {
    enemyCenterOut.push({
      id: 'enemy-armor',
      type: 'armor',
      variant: 'chip-armor',
      text: `${cleanEnemyShield}`,
      hasShieldIcon: true,
      isPayoff: false,
      title: `Enemy Armor (${cleanEnemyShield}): 50% damage reduction until broken — Fire pierces 30% HP & deals 75% to armor`,
    });
  }

  // 2. Fire: Burn buildup (1-4x) vs Scorched 6s payoff
  const cleanHeroBurnTicks = Math.max(0, Math.ceil(heroBurnTicks || 0));
  const cleanHeroBurnStacks = cleanHeroBurnTicks > 0 ? Math.max(1, Math.round(heroBurnStacks || 1)) : 0;
  if (cleanHeroBurnStacks > 0) {
    heroCenterOut.push({
      id: 'hero-burn',
      type: 'burn',
      variant: 'chip-burn',
      text: `🔥 BURN ×${cleanHeroBurnStacks}`,
      hasShieldIcon: false,
      isPayoff: false,
      title: `Hero Burning: ${cleanHeroBurnStacks} stacks (${cleanHeroBurnTicks}s)`,
    });
  }

  const cleanScorchedMs = Math.max(0, Number(enemyScorchedRemainingMs) || 0);
  const cleanEnemyBurnTicks = Math.max(0, Math.ceil(enemyBurnTicks || 0));
  const cleanEnemyBurnStacks = cleanEnemyBurnTicks > 0
    ? Math.min(ENCHANTMENT_RULES.ELEMENTAL_BUILDUP_MAX_STACKS, Math.max(1, Math.round(enemyBurnStacks || 1)))
    : 0;

  if (cleanScorchedMs > 0) {
    const secLabel = formatCountdownSec(cleanScorchedMs);
    const bonusPct = Math.round((ENCHANTMENT_RULES.FIRE_SCORCHED_LIGHTNING_MULT - 1) * 100);
    enemyCenterOut.push({
      id: 'enemy-scorched',
      type: 'scorched',
      variant: 'chip-payoff chip-scorched',
      text: `🔥 SCORCHED ${secLabel}`,
      hasShieldIcon: false,
      isPayoff: true,
      title: `Scorched (${secLabel}): full Burn DoT & +${bonusPct}% Lightning damage`,
    });
  } else if (cleanEnemyBurnStacks > 0) {
    enemyCenterOut.push({
      id: 'enemy-burn',
      type: 'burn',
      variant: 'chip-burn',
      text: `🔥 BURN ×${cleanEnemyBurnStacks}`,
      hasShieldIcon: false,
      isPayoff: false,
      title: `Burn buildup: ${cleanEnemyBurnStacks}/${ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS} stacks (${cleanEnemyBurnTicks}s), ignores armor`,
    });
  }

  // 3. Ice: Chill buildup (1-4x, -5% to -20%) vs Frostbit 6s payoff (-25% slow cap)
  const cleanHeroSlowPct = Math.max(0, Math.round(heroSlowPct || 0));
  if (cleanHeroSlowPct > 0) {
    heroCenterOut.push({
      id: 'hero-slow',
      type: 'slow',
      variant: 'chip-slow',
      text: `❄️ -${cleanHeroSlowPct}%`,
      hasShieldIcon: false,
      isPayoff: false,
      title: `Slowed: -${cleanHeroSlowPct}% attack speed`,
    });
  }

  const cleanFrostbitMs = Math.max(0, Number(enemyFrostbitRemainingMs) || 0);
  const cleanChillStacks = Math.min(
    ENCHANTMENT_RULES.ICE_CHILL_MAX_STACKS,
    Math.max(0, Math.round(enemyChillStacks || 0)),
  );
  const chillPct = cleanChillStacks * ENCHANTMENT_RULES.ICE_CHILL_SLOW_PCT_PER_STACK;

  if (cleanFrostbitMs > 0) {
    const secLabel = formatCountdownSec(cleanFrostbitMs);
    const bonusPct = Math.round((ENCHANTMENT_RULES.ICE_FROSTBIT_LIGHTNING_MULT - 1) * 100);
    enemyCenterOut.push({
      id: 'enemy-frostbit',
      type: 'frostbit',
      variant: 'chip-payoff chip-frostbit',
      text: `❄️ FROSTBIT ${secLabel}`,
      hasShieldIcon: false,
      isPayoff: true,
      title: `Frostbit (${secLabel}): -${ENCHANTMENT_RULES.ICE_FROSTBIT_SLOW_PCT}% speed & +${bonusPct}% Lightning damage`,
    });
  } else if (cleanChillStacks > 0 || enemyIsSlowed) {
    enemyCenterOut.push({
      id: 'enemy-slow',
      type: 'slow',
      variant: 'chip-chill',
      text: chillPct > 0 ? `❄️ CHILL -${chillPct}%` : '❄️ SLOW',
      hasShieldIcon: false,
      isPayoff: false,
      title: chillPct > 0
        ? `Chilled (${cleanChillStacks}/${ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS}): -${chillPct}% enemy attack speed`
        : 'Slowed enemy attack speed',
    });
  }

  // 4. Lightning: Static buildup (1-4x) vs Shocked 6s payoff
  const cleanShockedMs = Math.max(0, Number(enemyShockedRemainingMs) || 0);
  const cleanStaticStacks = Math.min(
    ENCHANTMENT_RULES.LIGHTNING_STATIC_MAX_STACKS,
    Math.max(0, Math.round(enemyStaticStacks || 0)),
  );

  if (cleanShockedMs > 0) {
    const secLabel = formatCountdownSec(cleanShockedMs);
    const bonusPct = Math.round((ENCHANTMENT_RULES.LIGHTNING_SHOCKED_FIRE_MULT - 1) * 100);
    enemyCenterOut.push({
      id: 'enemy-shocked',
      type: 'shocked',
      variant: 'chip-payoff chip-shocked',
      text: `⚡ SHOCKED ${secLabel}`,
      hasShieldIcon: false,
      isPayoff: true,
      title: `Shocked (${secLabel}): +${bonusPct}% Fire strike & Burn DoT damage`,
    });
  } else if (cleanStaticStacks > 0) {
    enemyCenterOut.push({
      id: 'enemy-static',
      type: 'static',
      variant: 'chip-static',
      text: `⚡ STATIC ×${cleanStaticStacks}`,
      hasShieldIcon: false,
      isPayoff: false,
      title: `Static buildup: ${cleanStaticStacks}/${ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS} stacks`,
    });
  }

  // 5. Hero-specific active buffs / debuffs (Combo Aegis & Disruptor Hex)
  if (heroAegis) {
    heroCenterOut.push({
      id: 'hero-aegis',
      type: 'aegis',
      variant: 'chip-aegis',
      text: '✦ AEGIS',
      hasShieldIcon: false,
      isPayoff: false,
      title: '50-Hit Combo Aegis ready: blocks one Combo reset',
    });
  }

  if (heroDisruption) {
    heroCenterOut.push({
      id: 'hero-hex',
      type: 'hex',
      variant: 'chip-hex',
      text: '🔮 HEXED',
      hasShieldIcon: false,
      isPayoff: false,
      title: 'Caster Hex active: Strike sweet spot narrowed',
    });
  }

  // 6. Enemy tactical state indicators (Counter-Stance, Flurry beats, Stun Immunity)
  if (enemyStanceState === 'active') {
    enemyCenterOut.push({
      id: 'enemy-stance',
      type: 'stance',
      variant: 'chip-counter',
      text: '👁 HOLD',
      hasShieldIcon: false,
      isPayoff: false,
      title: 'Counter-Stance active — Hold fire! Burn & Skills pierce safely',
    });
  } else if (enemyStanceState === 'warn') {
    enemyCenterOut.push({
      id: 'enemy-stance',
      type: 'stance',
      variant: 'chip-counter-warn',
      text: '👁 STANCE',
      hasShieldIcon: false,
      isPayoff: false,
      title: 'Counter-Stance priming',
    });
  }

  if (enemyIsFlurry && enemyFlurryMaxBeats > 1) {
    const remaining = Math.max(1, Math.round(enemyFlurryRemaining || 1));
    enemyCenterOut.push({
      id: 'enemy-flurry',
      type: 'flurry',
      variant: 'chip-flurry',
      text: `⚔ ×${remaining}`,
      hasShieldIcon: false,
      isPayoff: false,
      title: 'Multi-beat Flurry incoming — Ice Chill slows',
    });
  }

  if (enemyIsStunImmune) {
    enemyCenterOut.push({
      id: 'enemy-immune',
      type: 'immune',
      variant: 'chip-immune',
      text: '⚡ IMMUNE',
      hasShieldIcon: false,
      isPayoff: false,
      title: 'Temporarily immune to Stun',
    });
  }

  // Sort strictly by canonical center-outward priority, then reverse hero side for left->center DOM flow
  enemyCenterOut.sort((a, b) => getPriorityRank(a.type) - getPriorityRank(b.type));
  heroCenterOut.sort((a, b) => getPriorityRank(b.type) - getPriorityRank(a.type));

  return {
    heroBadges: heroCenterOut,
    enemyBadges: enemyCenterOut,
  };
}
