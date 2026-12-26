/* Pure, DOM-free helpers for Combat HUD layout & mirrored status ordering.
 * Keeps dual HP+Shield/Armor bar segmentation and center-outward status mirroring
 * deterministic and unit-testable across all hero/enemy combat states. */
import { ENCHANTMENT_RULES } from '../data/enchantments.js';

/**
 * Canonical center-outward status priority order.
 * Index 0 sits closest to the center axis; higher indices extend outward.
 * - Enemy (right half, center -> right): ascending priority [armor, burn, slow, ...]
 * - Hero  (left half,  left -> center):  descending priority [..., slow, burn, armor]
 */
export const STATUS_BADGE_PRIORITY = Object.freeze([
  'armor',
  'burn',
  'slow',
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

function getPriorityRank(type) {
  return Object.prototype.hasOwnProperty.call(PRIORITY_RANK, type)
    ? PRIORITY_RANK[type]
    : STATUS_BADGE_PRIORITY.length;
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
  enemyChillStacks = 0,
  enemyIsSlowed = false,
  enemyIsBrittle = false,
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
      title: `Enemy Armor (${cleanEnemyShield}): 50% damage reduction until broken — Fire pierces 30% HP & deals 75% to armor`,
    });
  }

  // 2. Burn
  const cleanHeroBurnTicks = Math.max(0, Math.ceil(heroBurnTicks || 0));
  const cleanHeroBurnStacks = cleanHeroBurnTicks > 0 ? Math.max(1, Math.round(heroBurnStacks || 1)) : 0;
  if (cleanHeroBurnStacks > 0) {
    heroCenterOut.push({
      id: 'hero-burn',
      type: 'burn',
      variant: 'chip-burn',
      text: `🔥 BURN ×${cleanHeroBurnStacks} ${cleanHeroBurnTicks}s`,
      hasShieldIcon: false,
      title: `Hero Burning: ${cleanHeroBurnStacks} stacks (${cleanHeroBurnTicks}s)`,
    });
  }

  const cleanEnemyBurnTicks = Math.max(0, Math.ceil(enemyBurnTicks || 0));
  const cleanEnemyBurnStacks = cleanEnemyBurnTicks > 0 ? Math.max(1, Math.round(enemyBurnStacks || 1)) : 0;
  if (cleanEnemyBurnStacks > 0) {
    enemyCenterOut.push({
      id: 'enemy-burn',
      type: 'burn',
      variant: 'chip-burn',
      text: `🔥 BURN ×${cleanEnemyBurnStacks} ${cleanEnemyBurnTicks}s`,
      hasShieldIcon: false,
      title: `Burning: ${cleanEnemyBurnStacks} stacks (${cleanEnemyBurnTicks}s), ignores armor`,
    });
  }

  // 3. Slow / Chill / Brittle
  const cleanHeroSlowPct = Math.max(0, Math.round(heroSlowPct || 0));
  if (cleanHeroSlowPct > 0) {
    heroCenterOut.push({
      id: 'hero-slow',
      type: 'slow',
      variant: 'chip-slow',
      text: `❄️ -${cleanHeroSlowPct}%`,
      hasShieldIcon: false,
      title: `Slowed: -${cleanHeroSlowPct}% attack speed`,
    });
  }

  const cleanChillStacks = Math.max(0, Math.round(enemyChillStacks || 0));
  const chillPct = Math.min(
    ENCHANTMENT_RULES.ICE_CHILL_MAX_STACKS * ENCHANTMENT_RULES.ICE_CHILL_SLOW_PCT_PER_STACK,
    cleanChillStacks * ENCHANTMENT_RULES.ICE_CHILL_SLOW_PCT_PER_STACK,
  );
  if (cleanChillStacks > 0 || enemyIsSlowed) {
    enemyCenterOut.push({
      id: 'enemy-slow',
      type: 'slow',
      variant: enemyIsBrittle ? 'chip-brittle' : 'chip-chill',
      text: enemyIsBrittle
        ? '❄️ BRITTLE'
        : chillPct > 0
          ? `❄️ -${chillPct}%`
          : '❄️ SLOW',
      hasShieldIcon: false,
      title: enemyIsBrittle
        ? 'Brittle: -40% enemy speed & +20% bonus damage from all sources'
        : chillPct > 0
          ? `Chilled: -${chillPct}% enemy attack speed`
          : 'Slowed enemy attack speed',
    });
  }

  // 4. Hero-specific active buffs / debuffs (Combo Aegis & Disruptor Hex)
  if (heroAegis) {
    heroCenterOut.push({
      id: 'hero-aegis',
      type: 'aegis',
      variant: 'chip-aegis',
      text: '✦ AEGIS',
      hasShieldIcon: false,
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
      title: 'Caster Hex active: Strike sweet spot narrowed',
    });
  }

  // 5. Enemy tactical state indicators (Counter-Stance, Flurry beats, Stun Immunity)
  if (enemyStanceState === 'active') {
    enemyCenterOut.push({
      id: 'enemy-stance',
      type: 'stance',
      variant: 'chip-counter',
      text: '👁 HOLD',
      hasShieldIcon: false,
      title: 'Counter-Stance active — Hold fire! Burn & Skills pierce safely',
    });
  } else if (enemyStanceState === 'warn') {
    enemyCenterOut.push({
      id: 'enemy-stance',
      type: 'stance',
      variant: 'chip-counter-warn',
      text: '👁 STANCE',
      hasShieldIcon: false,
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
