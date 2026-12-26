import { describe, expect, it } from 'vitest';
import {
  STATUS_BADGE_PRIORITY,
  buildMirroredStatusBadges,
  computeDualBarSegments,
} from '../combatHud.js';

describe('computeDualBarSegments', () => {
  it('omits shield segment when shield is zero and computes standard HP fill', () => {
    const res = computeDualBarSegments(295, 1005, 0);
    expect(res.hasShield).toBe(false);
    expect(res.shieldPct).toBe(0);
    expect(res.hpPct).toBeCloseTo((295 / 1005) * 100, 5);
  });

  it('uses maxHp as pool when hp + shield <= maxHp so missing HP stays visible', () => {
    const res = computeDualBarSegments(295, 1005, 180);
    expect(res.hasShield).toBe(true);
    expect(res.hpPct).toBeCloseTo((295 / 1005) * 100, 5);
    expect(res.shieldPct).toBeCloseTo((180 / 1005) * 100, 5);
    expect(res.hpPct + res.shieldPct).toBeLessThan(100);
  });

  it('scales proportionally to 100% when hp + shield exceeds maxHp (full HP + shield)', () => {
    const res = computeDualBarSegments(896, 896, 558);
    expect(res.hasShield).toBe(true);
    expect(res.hpPct).toBeCloseTo((896 / (896 + 558)) * 100, 5);
    expect(res.shieldPct).toBeCloseTo((558 / (896 + 558)) * 100, 5);
    expect(res.hpPct + res.shieldPct).toBeCloseTo(100, 5);
  });

  it('clamps negative or missing inputs safely', () => {
    const res = computeDualBarSegments(-10, 0, -5);
    expect(res).toEqual({ hpPct: 0, shieldPct: 0, hasShield: false });
  });
});

describe('buildMirroredStatusBadges', () => {
  it('mirrors shared statuses around the center axis using STATUS_BADGE_PRIORITY', () => {
    const { heroBadges, enemyBadges } = buildMirroredStatusBadges({
      heroShield: 558,
      heroBurnStacks: 4,
      heroBurnTicks: 3,
      heroSlowPct: 20,
      enemyShield: 180,
      enemyBurnStacks: 4,
      enemyBurnTicks: 3,
      enemyChillStacks: 2,
      enemyIsSlowed: true,
    });

    // Hero reads left -> center: [slow, burn, armor]
    expect(heroBadges.map((b) => b.type)).toEqual(['slow', 'burn', 'armor']);
    // Enemy reads center -> right: [armor, burn, slow]
    expect(enemyBadges.map((b) => b.type)).toEqual(['armor', 'burn', 'slow']);
    expect(heroBadges.map((b) => b.type).reverse()).toEqual(enemyBadges.map((b) => b.type));
  });

  it('uses identical blue armor chip styling and numeric-only text without the word ARMOR on both sides', () => {
    const { heroBadges, enemyBadges } = buildMirroredStatusBadges({
      heroShield: 558,
      enemyShield: 180,
    });

    expect(heroBadges).toHaveLength(1);
    expect(enemyBadges).toHaveLength(1);
    expect(heroBadges[0].variant).toBe('chip-armor');
    expect(enemyBadges[0].variant).toBe('chip-armor');
    expect(heroBadges[0].hasShieldIcon).toBe(true);
    expect(enemyBadges[0].hasShieldIcon).toBe(true);
    expect(heroBadges[0].text).toBe('558');
    expect(enemyBadges[0].text).toBe('180');
    expect(heroBadges[0].text.toUpperCase()).not.toContain('ARMOR');
    expect(enemyBadges[0].text.toUpperCase()).not.toContain('ARMOR');
  });

  it('orders secondary hero and enemy tactical statuses consistently outward from core statuses', () => {
    const { heroBadges, enemyBadges } = buildMirroredStatusBadges({
      heroShield: 120,
      heroAegis: true,
      heroDisruption: 'shrink',
      enemyShield: 200,
      enemyBurnStacks: 3,
      enemyBurnTicks: 2,
      enemyChillStacks: 4,
      enemyIsSlowed: true,
      enemyIsBrittle: true,
      enemyStanceState: 'active',
      enemyIsFlurry: true,
      enemyFlurryRemaining: 2,
      enemyFlurryMaxBeats: 3,
      enemyIsStunImmune: true,
    });

    expect(heroBadges.map((b) => b.type)).toEqual(['hex', 'aegis', 'armor']);
    expect(enemyBadges.map((b) => b.type)).toEqual(['armor', 'burn', 'slow', 'stance', 'flurry', 'immune']);
    expect(enemyBadges.find((b) => b.type === 'slow').variant).toBe('chip-brittle');
    expect(enemyBadges.find((b) => b.type === 'burn').text).toBe('🔥 BURN ×3 2s');

    // Every emitted badge type exists in canonical STATUS_BADGE_PRIORITY
    for (const badge of [...heroBadges, ...enemyBadges]) {
      expect(STATUS_BADGE_PRIORITY).toContain(badge.type);
    }
  });

  it('returns empty arrays when no statuses are active', () => {
    expect(buildMirroredStatusBadges()).toEqual({ heroBadges: [], enemyBadges: [] });
  });
});
