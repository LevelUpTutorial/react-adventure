import { describe, expect, it } from 'vitest';
import { ID_FIRE, ID_ICE, ID_LIGHTNING } from '@/data/enchantments.js';
import {
  STATUS_BADGE_PRIORITY,
  buildMirroredStatusBadges,
  computeDualBarSegments,
  getReadyPayoffElements,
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

describe('getReadyPayoffElements', () => {
  it('shows corner pip ONLY on inactive element button matching active 6s payoff and hides once equipped', () => {
    const empty = { status: { frostbitRemainingMs: 0, scorchedRemainingMs: 0, shockedRemainingMs: 0 } };
    expect(getReadyPayoffElements(null, ID_FIRE)).toEqual({
      [ID_FIRE]: false,
      [ID_ICE]: false,
      [ID_LIGHTNING]: false,
    });
    expect(getReadyPayoffElements(empty, ID_FIRE)).toEqual({
      [ID_FIRE]: false,
      [ID_ICE]: false,
      [ID_LIGHTNING]: false,
    });

    // Frostbit active -> Lightning pip shown while Ice or Fire equipped, hidden once Lightning equipped
    const frostbitEnemy = { status: { frostbitRemainingMs: 5000, scorchedRemainingMs: 0, shockedRemainingMs: 0 } };
    expect(getReadyPayoffElements(frostbitEnemy, ID_ICE)).toEqual({
      [ID_FIRE]: false,
      [ID_ICE]: false,
      [ID_LIGHTNING]: true,
    });
    expect(getReadyPayoffElements(frostbitEnemy, ID_FIRE)).toEqual({
      [ID_FIRE]: false,
      [ID_ICE]: false,
      [ID_LIGHTNING]: true,
    });
    expect(getReadyPayoffElements(frostbitEnemy, ID_LIGHTNING)).toEqual({
      [ID_FIRE]: false,
      [ID_ICE]: false,
      [ID_LIGHTNING]: false,
    });

    // Scorched active -> Lightning pip shown while Fire equipped, hidden once Lightning equipped
    const scorchedEnemy = { status: { frostbitRemainingMs: 0, scorchedRemainingMs: 4200, shockedRemainingMs: 0 } };
    expect(getReadyPayoffElements(scorchedEnemy, ID_FIRE)).toEqual({
      [ID_FIRE]: false,
      [ID_ICE]: false,
      [ID_LIGHTNING]: true,
    });
    expect(getReadyPayoffElements(scorchedEnemy, ID_LIGHTNING)).toEqual({
      [ID_FIRE]: false,
      [ID_ICE]: false,
      [ID_LIGHTNING]: false,
    });

    // Shocked active -> Fire pip shown while Lightning or Ice equipped, hidden once Fire equipped
    const shockedEnemy = { status: { frostbitRemainingMs: 0, scorchedRemainingMs: 0, shockedRemainingMs: 3100 } };
    expect(getReadyPayoffElements(shockedEnemy, ID_LIGHTNING)).toEqual({
      [ID_FIRE]: true,
      [ID_ICE]: false,
      [ID_LIGHTNING]: false,
    });
    expect(getReadyPayoffElements(shockedEnemy, ID_ICE)).toEqual({
      [ID_FIRE]: true,
      [ID_ICE]: false,
      [ID_LIGHTNING]: false,
    });
    expect(getReadyPayoffElements(shockedEnemy, ID_FIRE)).toEqual({
      [ID_FIRE]: false,
      [ID_ICE]: false,
      [ID_LIGHTNING]: false,
    });

    // Overlapping Frostbit + Shocked while Ice equipped -> both Fire and Lightning inactive pips active
    const dualEnemy = { status: { frostbitRemainingMs: 2000, scorchedRemainingMs: 0, shockedRemainingMs: 4000 } };
    expect(getReadyPayoffElements(dualEnemy, ID_ICE)).toEqual({
      [ID_FIRE]: true,
      [ID_ICE]: false,
      [ID_LIGHTNING]: true,
    });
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
    expect(enemyBadges.find((b) => b.type === 'slow').text).toBe('❄️ CHILL -15%');
    expect(enemyBadges.find((b) => b.type === 'burn').text).toBe('🔥 BURN ×4');
  });

  it('surfaces Blood Pact and No Mercy active hero buff chips cleanly inside the mirrored status rail', () => {
    const { heroBadges, enemyBadges } = buildMirroredStatusBadges({
      heroShield: 90,
      heroBloodPactRemainingMs: 14200,
      heroNoMercyRemainingMs: 8400,
      heroDisruption: 'shrink',
    });

    expect(enemyBadges).toEqual([]);
    // Hero reads left -> center: [hex, no_mercy, blood_pact, armor] (reversed from canonical priority)
    expect(heroBadges.map((b) => b.type)).toEqual(['hex', 'no_mercy', 'blood_pact', 'armor']);

    const blood = heroBadges.find((b) => b.type === 'blood_pact');
    expect(blood.text).toBe('🩸 BLOOD 15s');
    expect(blood.variant).toContain('chip-skill-buff');
    expect(blood.variant).toContain('chip-blood-pact');

    const mercy = heroBadges.find((b) => b.type === 'no_mercy');
    expect(mercy.text).toBe('💥 MERCY 9s');
    expect(mercy.variant).toContain('chip-skill-buff');
    expect(mercy.variant).toContain('chip-no-mercy');

    for (const badge of heroBadges) {
      expect(STATUS_BADGE_PRIORITY).toContain(badge.type);
    }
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

  it('visually distinguishes 6s payoffs (SCORCHED, FROSTBIT, SHOCKED) ahead of 1-4 buildup chips with zero arrows', () => {
    const { heroBadges, enemyBadges } = buildMirroredStatusBadges({
      heroShield: 120,
      heroDisruption: 'shrink',
      enemyShield: 200,
      enemyBurnStacks: 5,
      enemyBurnTicks: 5,
      enemyScorchedRemainingMs: 5200,
      enemyChillStacks: 5,
      enemyFrostbitRemainingMs: 3900,
      enemyStaticStacks: 3,
      enemyShockedRemainingMs: 0,
      enemyStanceState: 'active',
      enemyIsFlurry: true,
      enemyFlurryRemaining: 2,
      enemyFlurryMaxBeats: 3,
      enemyIsStunImmune: true,
    });

    expect(STATUS_BADGE_PRIORITY).not.toContain('aegis');
    expect(heroBadges.map((b) => b.type)).toEqual(['hex', 'armor']);
    expect(enemyBadges.map((b) => b.type)).toEqual([
      'armor',
      'scorched',
      'frostbit',
      'static',
      'stance',
      'flurry',
      'immune',
    ]);

    const scorched = enemyBadges.find((b) => b.type === 'scorched');
    expect(scorched.isPayoff).toBe(true);
    expect(scorched.variant).toContain('chip-payoff');
    expect(scorched.variant).toContain('chip-scorched');
    expect(scorched.text).toBe('🔥 SCORCHED 6s');

    const frostbit = enemyBadges.find((b) => b.type === 'frostbit');
    expect(frostbit.isPayoff).toBe(true);
    expect(frostbit.variant).toContain('chip-payoff');
    expect(frostbit.variant).toContain('chip-frostbit');
    expect(frostbit.text).toBe('❄️ FROSTBIT 4s');

    const staticChip = enemyBadges.find((b) => b.type === 'static');
    expect(staticChip.isPayoff).toBe(false);
    expect(staticChip.variant).toBe('chip-static');
    expect(staticChip.text).toBe('⚡ STATIC ×3');

    // Shocked payoff replaces Static buildup and shows countdown without any arrow
    const { enemyBadges: shockedBadges } = buildMirroredStatusBadges({
      enemyStaticStacks: 5,
      enemyShockedRemainingMs: 2400,
      enemyBurnStacks: 2,
      enemyBurnTicks: 3,
      enemyChillStacks: 3,
    });
    expect(shockedBadges.map((b) => b.type)).toEqual(['shocked', 'burn', 'slow']);
    expect(shockedBadges[0].isPayoff).toBe(true);
    expect(shockedBadges[0].variant).toContain('chip-shocked');
    expect(shockedBadges[0].text).toBe('⚡ SHOCKED 3s');
    expect(shockedBadges[1].text).toBe('🔥 BURN ×2');
    expect(shockedBadges[2].text).toBe('❄️ CHILL -20%');

    // Every emitted badge type exists in canonical STATUS_BADGE_PRIORITY and contains NO arrow cue
    for (const badge of [...heroBadges, ...enemyBadges, ...shockedBadges]) {
      expect(STATUS_BADGE_PRIORITY).toContain(badge.type);
      expect(badge.text).not.toContain('→');
      expect(badge.text).not.toContain('->');
    }
  });

  it('returns empty arrays when no statuses are active', () => {
    expect(buildMirroredStatusBadges()).toEqual({ heroBadges: [], enemyBadges: [] });
  });
});
