import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  ACT_DURABILITY_MULT,
  CAUSE_OF_DEATH,
  ENEMY_DURABILITY_MULT,
  ENEMY_XP_REWARD_MULT,
  GAME_MODES,
  GENDER_FEMALE,
  GENDER_MALE,
  LEVELUP_JACKPOT_CHANCE,
  LEVELUP_JACKPOT_MULT,
  LEVELUP_PITY_INTERVAL,
  LEVELUP_PITY_MULT,
  LEVELUP_REROLLS_PER_ACT,
  MAX_LEVEL,
  MIN_ENEMY_ATTACK_SPEED,
  OPTIONS_PER_LEVELUP,
  RUN_OUTCOMES,
  UPGRADE_ATTACK_SPEED,
  UPGRADE_CRIT_CHANCE,
  UPGRADE_CRIT_DAMAGE,
  UPGRADE_DAMAGE,
  UPGRADE_EVADE_CHANCE,
  UPGRADE_LIMITS,
  UPGRADE_MAX_HEALTH,
  XP_SCALING,
  XP_TO_LEVEL2,
} from '@/data/constants.js';
import { ID_FIRE, ID_ICE, ID_NONE } from '@/data/enchantments.js';
import { ENEMIES } from '@/data/enemies.js';
import { ARCHETYPE_ARMORED, ARCHETYPE_FLURRY, ENEMY_ARCHETYPE_TIMING } from '@/data/enemyArchetypes.js';
import {
  ACT_ENCOUNTERS,
  ACT_GAUNTLET_META,
  GAUNTLET_TOTAL_ENCOUNTERS,
  getActDurabilityMult,
  getEnemyActId,
} from '@/data/encounters.js';
import { CITY_ID } from '@/data/locations.js';
import { computeHeroStats, createInitialGameState } from '@/engine/gameStateFactory.js';
import {
  ON_CLOSE_STORY_REGISTRY,
  RUN_AFTER_ENEMY_REGISTRY,
  UPGRADE_POOL,
  applyStatUpgrade,
  awardExperience,
  buildRunSummary,
  calculateXpToLevelUp,
  canRerollLevelUpChoices,
  canRetreatFromRun,
  classifyEnemyStrikeCauseOfDeath,
  computeUpgradePreview,
  createActiveEnemy,
  createEquippedUpgradeSnapshot,
  deriveIsCombatPaused,
  enterAct,
  formatUpgradeDelta,
  getEligibleUpgradeCount,
  getEnemyTier,
  getLevelUpRerollsLeft,
  getTotalAllocatedStatPoints,
  isActBossEnemy,
  isMiniBossEnemy,
  mergeEncounterLists,
  pickWeightedEncounter,
  recordRunEquippedUpgrade,
  refundStatUpgrade,
  rerollLevelUpChoices,
  resolveInitialSessionState,
  resolveNextGauntletEncounter,
  respecAllHeroStats,
  retreatWithRunSummary,
  returnToCity,
  rollLevelUpChoices,
  runAfterEnemy,
  runOnCloseStory,
  saveModifierPreset,
  stageRunSummary,
  syncActiveRun,
} from '@/engine/progression.js';

describe('calculateXpToLevelUp', () => {
  it('follows unchanged ceil(XP_TO_LEVEL2 * level^XP_SCALING) thresholds', () => {
    expect(XP_TO_LEVEL2).toBe(100);
    expect(XP_SCALING).toBe(1.3);
    expect(calculateXpToLevelUp(1)).toBe(100);
    expect(calculateXpToLevelUp(2)).toBe(Math.ceil(100 * Math.pow(2, 1.3)));
    expect(calculateXpToLevelUp(10)).toBe(Math.ceil(100 * Math.pow(10, 1.3)));
  });
});

describe('rollLevelUpChoices', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns OPTIONS_PER_LEVELUP distinct JSON-safe choices with { statKey, amount, tier, isEmpowered, isJackpot }', () => {
    Math.random.mockReturnValue(0.5);
    const { hero } = createInitialGameState('Alden', GENDER_MALE);

    const choices = rollLevelUpChoices(hero);
    expect(choices).toHaveLength(OPTIONS_PER_LEVELUP);
    expect(new Set(choices.map((c) => c.key)).size).toBe(OPTIONS_PER_LEVELUP);
    for (const c of choices) {
      expect(c.statKey).toBe(c.key);
      expect(c.amount).toBe(1);
      expect(c.tier).toBe('normal');
      expect(c.isEmpowered).toBe(false);
      expect(c.isJackpot).toBe(false);
    }
    expect(JSON.parse(JSON.stringify(choices))).toEqual(choices);

    const allChoices = rollLevelUpChoices(hero, UPGRADE_POOL.length);
    expect(allChoices).toHaveLength(UPGRADE_POOL.length);
    expect(rollLevelUpChoices(hero, 0)).toEqual([]);
  });

  it('rolls independent 1% 5x Jackpot per pick instance across all 3 picks of a level-up and formats 5x deltas', () => {
    expect(LEVELUP_JACKPOT_CHANCE).toBe(0.01);
    expect(LEVELUP_JACKPOT_MULT).toBe(5);
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const level4Hero = { ...hero, level: 4 };

    // Low RNG (< 0.01) promotes exactly 1 randomly selected eligible pillar to 5x Jackpot per pick instance
    Math.random.mockReturnValue(0.005);
    for (let pickInstance = 1; pickInstance <= 3; pickInstance += 1) {
      const rolled = rollLevelUpChoices(level4Hero);
      const jackpots = rolled.filter((c) => c.tier === 'jackpot');
      expect(jackpots).toHaveLength(1);
      expect(jackpots[0].amount).toBe(5);
      expect(jackpots[0].isJackpot).toBe(true);
      expect(jackpots[0].isEmpowered).toBe(true);
      expect(jackpots[0].delta).toBe(formatUpgradeDelta(jackpots[0].statKey, 5));
      expect(rolled.filter((c) => c.tier === 'normal')).toHaveLength(2);
    }

    // Verify 5x delta formatting across all 6 stats + unknown fallback
    expect(formatUpgradeDelta(UPGRADE_DAMAGE, 5)).toBe('+25');
    expect(formatUpgradeDelta(UPGRADE_MAX_HEALTH, 5)).toBe('+400');
    expect(formatUpgradeDelta(UPGRADE_CRIT_CHANCE, 5)).toBe('+10%');
    expect(formatUpgradeDelta(UPGRADE_CRIT_DAMAGE, 5)).toBe('+50%');
    expect(formatUpgradeDelta(UPGRADE_EVADE_CHANCE, 5)).toBe('+10%');
    expect(formatUpgradeDelta(UPGRADE_ATTACK_SPEED, 5)).toBe('-100ms');
    expect(formatUpgradeDelta('UNKNOWN_KEY', 5)).toBe('+5');

    // Exact boundary RNG (=== 0.01) on non-milestone level produces zero Jackpots
    Math.random.mockReturnValue(0.01);
    const boundaryNormal = rollLevelUpChoices(level4Hero);
    expect(boundaryNormal.every((c) => c.tier === 'normal' && !c.isJackpot && !c.isEmpowered && c.amount === 1)).toBe(true);

    // Independent per-pick behavior: pick 1 misses (>= 0.01), pick 2 hits (< 0.01), pick 3 misses (>= 0.01)
    Math.random.mockReturnValue(0.5);
    const pick1 = rollLevelUpChoices(level4Hero);
    expect(pick1.some((c) => c.isJackpot)).toBe(false);

    Math.random.mockReturnValue(0.009);
    const pick2 = rollLevelUpChoices(level4Hero);
    expect(pick2.filter((c) => c.isJackpot)).toHaveLength(1);

    Math.random.mockReturnValue(0.95);
    const pick3 = rollLevelUpChoices(level4Hero);
    expect(pick3.some((c) => c.isJackpot)).toBe(false);
  });

  it('guarantees a 3x Pity pillar on all 3 pick instances every 5 hero levels whenever any rolled pillar has >= 3 remaining', () => {
    expect(LEVELUP_PITY_INTERVAL).toBe(5);
    expect(LEVELUP_PITY_MULT).toBe(3);
    const { hero } = createInitialGameState('Alden', GENDER_MALE);

    // Even when 1% Jackpot misses (>= 0.01), every 5th level guarantees 1x 3x Pity pillar on all 3 picks
    Math.random.mockReturnValue(0.99);
    for (const milestoneLevel of [5, 10, 15, 25]) {
      let currentHero = { ...hero, level: milestoneLevel };
      for (let pick = 1; pick <= 3; pick += 1) {
        const rolled = rollLevelUpChoices(currentHero);
        const pity = rolled.filter((c) => c.tier === 'pity');
        expect(pity).toHaveLength(1);
        expect(pity[0].amount).toBe(LEVELUP_PITY_MULT);
        expect(pity[0].isEmpowered).toBe(true);
        expect(pity[0].isJackpot).toBe(false);
        expect(pity[0].delta).toBe(formatUpgradeDelta(pity[0].statKey, 3));
        currentHero = applyStatUpgrade(currentHero, pity[0].statKey, false, pity[0].amount);
      }
    }

    // Non-milestone levels do not grant Pity
    const level6 = rollLevelUpChoices({ ...hero, level: 6 });
    expect(level6.every((c) => c.tier === 'normal' && c.amount === 1)).toBe(true);
  });

  it('never downgrades a 5x Jackpot when 1% Jackpot and every-5-level 3x Pity both trigger on the same pick', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const level5Hero = { ...hero, level: 5 };

    // Case A: Jackpot and Pity both select index 0 -> index 0 stays 5x Jackpot (never downgraded to 3x)
    Math.random.mockReturnValue(0.001);
    const samePillar = rollLevelUpChoices(level5Hero);
    const jackpotsA = samePillar.filter((c) => c.tier === 'jackpot');
    const pityA = samePillar.filter((c) => c.tier === 'pity');
    expect(jackpotsA).toHaveLength(1);
    expect(jackpotsA[0].amount).toBe(5);
    expect(pityA).toHaveLength(0);

    // Case B: Jackpot selects index 0, Pity selects index 2 -> both 5x Jackpot and 3x Pity coexist
    // shufflePool for 6 items consumes 5 randoms, then jackpot check (1), jackpot idx (1), pity idx (1)
    Math.random
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.005) // Jackpot roll hits (< 0.01)
      .mockReturnValueOnce(0.0)   // Jackpot picks eligible index 0
      .mockReturnValueOnce(0.9);  // Pity picks eligible index 2
    const splitPillars = rollLevelUpChoices(level5Hero);
    expect(splitPillars[0].tier).toBe('jackpot');
    expect(splitPillars[0].amount).toBe(5);
    expect(splitPillars[1].tier).toBe('normal');
    expect(splitPillars[1].amount).toBe(1);
    expect(splitPillars[2].tier).toBe('pity');
    expect(splitPillars[2].amount).toBe(3);
  });

  it('enforces remaining >= 5 guard for 5x Jackpot and remaining >= 3 guard for 3x Pity', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);

    // All 3 remaining stats have < 3 upgrades left -> ineligible for BOTH 5x Jackpot and 3x Pity
    Math.random.mockReturnValue(0.001);
    const underThreeHero = {
      ...hero,
      level: 10,
      upgradeCounts: {
        [UPGRADE_DAMAGE]: UPGRADE_LIMITS[UPGRADE_DAMAGE], // 0 left
        [UPGRADE_MAX_HEALTH]: UPGRADE_LIMITS[UPGRADE_MAX_HEALTH], // 0 left
        [UPGRADE_CRIT_CHANCE]: UPGRADE_LIMITS[UPGRADE_CRIT_CHANCE], // 0 left
        [UPGRADE_CRIT_DAMAGE]: UPGRADE_LIMITS[UPGRADE_CRIT_DAMAGE] - 1, // 1 left
        [UPGRADE_EVADE_CHANCE]: UPGRADE_LIMITS[UPGRADE_EVADE_CHANCE] - 2, // 2 left
        [UPGRADE_ATTACK_SPEED]: UPGRADE_LIMITS[UPGRADE_ATTACK_SPEED] - 2, // 2 left
      },
    };
    const noneEligible = rollLevelUpChoices(underThreeHero);
    expect(noneEligible).toHaveLength(3);
    expect(noneEligible.every((c) => c.tier === 'normal' && c.amount === 1)).toBe(true);

    // Stats with 3 or 4 left are ineligible for 5x Jackpot (on non-milestone level), but eligible for 3x Pity (on milestone level)
    const threeOrFourLeftHero = {
      ...underThreeHero,
      level: 4, // non-milestone
      upgradeCounts: {
        ...underThreeHero.upgradeCounts,
        [UPGRADE_CRIT_DAMAGE]: UPGRADE_LIMITS[UPGRADE_CRIT_DAMAGE] - 4, // 4 left -> ineligible for 5x
        [UPGRADE_EVADE_CHANCE]: UPGRADE_LIMITS[UPGRADE_EVADE_CHANCE] - 3, // 3 left -> ineligible for 5x
        [UPGRADE_ATTACK_SPEED]: UPGRADE_LIMITS[UPGRADE_ATTACK_SPEED] - 4, // 4 left -> ineligible for 5x
      },
    };
    Math.random.mockReturnValue(0.001);
    const noJackpotAtFourLeft = rollLevelUpChoices(threeOrFourLeftHero);
    expect(noJackpotAtFourLeft.every((c) => c.tier === 'normal' && c.amount === 1)).toBe(true);

    // Same counts on level 10 -> ineligible for 5x, promoted to 3x Pity!
    const pityAtThreeOrFourLeft = rollLevelUpChoices({ ...threeOrFourLeftHero, level: 10 });
    expect(pityAtThreeOrFourLeft.filter((c) => c.tier === 'jackpot')).toHaveLength(0);
    expect(pityAtThreeOrFourLeft.filter((c) => c.tier === 'pity')).toHaveLength(1);

    // If ONLY 1 pillar has >= 5 remaining, Jackpot promotes strictly that pillar
    const oneFiveLeftHero = {
      ...threeOrFourLeftHero,
      level: 4,
      upgradeCounts: {
        ...threeOrFourLeftHero.upgradeCounts,
        [UPGRADE_ATTACK_SPEED]: UPGRADE_LIMITS[UPGRADE_ATTACK_SPEED] - 5, // exactly 5 left -> eligible!
      },
    };
    Math.random.mockReturnValue(0.001);
    const onlySpeedJackpot = rollLevelUpChoices(oneFiveLeftHero);
    const jackpotHit = onlySpeedJackpot.filter((c) => c.tier === 'jackpot');
    expect(jackpotHit).toHaveLength(1);
    expect(jackpotHit[0].statKey).toBe(UPGRADE_ATTACK_SPEED);
    expect(jackpotHit[0].amount).toBe(5);
    expect(jackpotHit[0].delta).toBe('-100ms');
  });

  it('filters out maxed upgrades and returns empty array when all are maxed', () => {
    Math.random.mockReturnValue(0.5);
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const almostMaxed = {
      ...hero,
      upgradeCounts: {
        [UPGRADE_DAMAGE]: UPGRADE_LIMITS[UPGRADE_DAMAGE],
        [UPGRADE_MAX_HEALTH]: UPGRADE_LIMITS[UPGRADE_MAX_HEALTH],
        [UPGRADE_CRIT_CHANCE]: UPGRADE_LIMITS[UPGRADE_CRIT_CHANCE],
        [UPGRADE_CRIT_DAMAGE]: UPGRADE_LIMITS[UPGRADE_CRIT_DAMAGE],
        [UPGRADE_EVADE_CHANCE]: UPGRADE_LIMITS[UPGRADE_EVADE_CHANCE],
        [UPGRADE_ATTACK_SPEED]: 0,
      },
    };
    const oneLeft = rollLevelUpChoices(almostMaxed);
    expect(oneLeft.map((c) => c.key)).toEqual([UPGRADE_ATTACK_SPEED]);

    const allMaxed = {
      ...almostMaxed,
      upgradeCounts: {
        ...almostMaxed.upgradeCounts,
        [UPGRADE_ATTACK_SPEED]: UPGRADE_LIMITS[UPGRADE_ATTACK_SPEED],
      },
    };
    expect(rollLevelUpChoices(allMaxed)).toEqual([]);
  });
});

describe('applyStatUpgrade & refundStatUpgrade', () => {
  it('increments upgrade count, handles spendUnspentPoint, HP gain, and attack speed clamping', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const heroDamaged = { ...hero, health: 200, unspent_points: 2 };

    // Normal level-up pick (does not spend unspent_points)
    const upDmg = applyStatUpgrade(heroDamaged, UPGRADE_DAMAGE, false);
    expect(upDmg.upgradeCounts[UPGRADE_DAMAGE]).toBe(1);
    expect(upDmg.unspent_points).toBe(2);

    // Spend unspent point on Max Health -> adds +80 HP
    const upHp = applyStatUpgrade(upDmg, UPGRADE_MAX_HEALTH, true);
    expect(upHp.upgradeCounts[UPGRADE_MAX_HEALTH]).toBe(1);
    expect(upHp.unspent_points).toBe(1);
    expect(upHp.health).toBe(280);

    // Spend unspent point on Attack Speed -> reduces attack_cooldown
    const upAspd = applyStatUpgrade(upHp, UPGRADE_ATTACK_SPEED, true);
    expect(upAspd.upgradeCounts[UPGRADE_ATTACK_SPEED]).toBe(1);
    expect(upAspd.unspent_points).toBe(0);
    expect(upAspd.attack_cooldown).toBe(1520);

    // Attempting to spend with 0 unspent_points or unknown key is a no-op
    expect(applyStatUpgrade(upAspd, UPGRADE_DAMAGE, true)).toBe(upAspd);
    expect(applyStatUpgrade(upAspd, 'NO_SUCH_STAT', false)).toBe(upAspd);

    // Attempting to exceed UPGRADE_LIMITS is a no-op
    const maxedEvade = {
      ...hero,
      unspent_points: 5,
      upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_EVADE_CHANCE]: UPGRADE_LIMITS[UPGRADE_EVADE_CHANCE] },
    };
    expect(applyStatUpgrade(maxedEvade, UPGRADE_EVADE_CHANCE, true)).toBe(maxedEvade);
  });

  it('applies 3x Pity and 5x Jackpot upgrades cleanly, clamps near cap, and round-trips 100% with City refundStatUpgrade', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const damaged = { ...hero, health: 200, unspent_points: 0 };

    // Pick a 3x Pity Max Health boon -> +3 upgrade points, +240 Max HP & current HP
    const pityHp = applyStatUpgrade(damaged, UPGRADE_MAX_HEALTH, false, LEVELUP_PITY_MULT);
    expect(pityHp.upgradeCounts[UPGRADE_MAX_HEALTH]).toBe(3);
    expect(pityHp.unspent_points).toBe(0);
    expect(computeHeroStats(pityHp).health_full).toBe(416 + 240);
    expect(pityHp.health).toBe(440);

    // Refund all 3 points in City -> restores 0 count & yields 3 unspent_points
    let refunded = pityHp;
    for (let i = 0; i < 3; i += 1) {
      refunded = refundStatUpgrade(refunded, UPGRADE_MAX_HEALTH);
    }
    expect(refunded.upgradeCounts[UPGRADE_MAX_HEALTH]).toBe(0);
    expect(refunded.unspent_points).toBe(3);
    expect(computeHeroStats(refunded).health_full).toBe(416);

    // Pick a 5x Jackpot Damage boon -> +5 upgrade points (+25 Attack), round-trips cleanly via 5 refunds
    const jackpotDmg = applyStatUpgrade(hero, UPGRADE_DAMAGE, false, LEVELUP_JACKPOT_MULT);
    expect(jackpotDmg.upgradeCounts[UPGRADE_DAMAGE]).toBe(5);
    expect(computeHeroStats(jackpotDmg).attack).toBe(5 + 25);
    let refundedJackpot = jackpotDmg;
    for (let i = 0; i < 5; i += 1) {
      refundedJackpot = refundStatUpgrade(refundedJackpot, UPGRADE_DAMAGE);
    }
    expect(refundedJackpot.upgradeCounts[UPGRADE_DAMAGE]).toBe(0);
    expect(refundedJackpot.unspent_points).toBe(5);
    expect(computeHeroStats(refundedJackpot).attack).toBe(5);

    // Reallocate those 5 unspent points onto Attack Speed in City
    const reallocated = applyStatUpgrade(refundedJackpot, UPGRADE_ATTACK_SPEED, true, 5);
    expect(reallocated.upgradeCounts[UPGRADE_ATTACK_SPEED]).toBe(5);
    expect(reallocated.unspent_points).toBe(0);
    expect(computeHeroStats(reallocated).attack_speed).toBe(1440);

    // Clamps cleanly if amount = 5 is applied at 27/30 (3 remaining)
    const nearSpeedCap = {
      ...hero,
      upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_ATTACK_SPEED]: UPGRADE_LIMITS[UPGRADE_ATTACK_SPEED] - 3 },
    };
    const clamped = applyStatUpgrade(nearSpeedCap, UPGRADE_ATTACK_SPEED, false, 5);
    expect(clamped.upgradeCounts[UPGRADE_ATTACK_SPEED]).toBe(UPGRADE_LIMITS[UPGRADE_ATTACK_SPEED]);
  });

  it('refunds upgrades, increments unspent_points, clamps HP down, and no-ops at 0', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    expect(refundStatUpgrade(hero, UPGRADE_DAMAGE)).toBe(hero);

    const upgraded = applyStatUpgrade(hero, UPGRADE_MAX_HEALTH, false);
    expect(upgraded.health).toBe(496);

    const refunded = refundStatUpgrade(upgraded, UPGRADE_MAX_HEALTH);
    expect(refunded.upgradeCounts[UPGRADE_MAX_HEALTH]).toBe(0);
    expect(refunded.unspent_points).toBe(1);
    expect(refunded.health).toBe(416);
  });
});

describe('computeUpgradePreview', () => {
  it('computes exact Current -> New transitions via computeHeroStats for all 6 stats (1x, 3x, and 5x)', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);

    expect(computeUpgradePreview(hero, { statKey: UPGRADE_DAMAGE, amount: 1 })).toMatchObject({
      transitionText: '5 → 10',
      hitsCap: false,
      capText: null,
      overflowHint: null,
    });
    expect(computeUpgradePreview(hero, { statKey: UPGRADE_DAMAGE, amount: 3 })).toMatchObject({
      transitionText: '5 → 20',
      hitsCap: false,
    });
    expect(computeUpgradePreview(hero, { statKey: UPGRADE_DAMAGE, amount: 5 })).toMatchObject({
      transitionText: '5 → 30',
      hitsCap: false,
    });
    expect(computeUpgradePreview(hero, { statKey: UPGRADE_MAX_HEALTH, amount: 5 })).toMatchObject({
      transitionText: '416 → 816',
      hitsCap: false,
    });
    expect(computeUpgradePreview(hero, { statKey: UPGRADE_CRIT_CHANCE, amount: 1 })).toMatchObject({
      transitionText: '26% → 28%',
      overflowHint: null,
    });
    expect(computeUpgradePreview(hero, { statKey: UPGRADE_CRIT_DAMAGE, amount: 3 })).toMatchObject({
      transitionText: '175% → 205%',
    });
    expect(computeUpgradePreview(hero, { statKey: UPGRADE_EVADE_CHANCE, amount: 5 })).toMatchObject({
      transitionText: '10% → 20%',
    });
    expect(computeUpgradePreview(hero, { statKey: UPGRADE_ATTACK_SPEED, amount: 5 })).toMatchObject({
      transitionText: '1540 → 1440ms',
      hitsCap: false,
    });
    expect(computeUpgradePreview(hero, 'UNKNOWN_KEY').transitionText).toBe('');
  });

  it('flags MAX! cap hits and computes Crit Chance overflow -> Crit Damage conversion accurately', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);

    // 29/30 Cooldown hits cap
    const nearCdCap = {
      ...hero,
      upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_ATTACK_SPEED]: 29 },
    };
    const cdCapPreview = computeUpgradePreview(nearCdCap, UPGRADE_ATTACK_SPEED, 1);
    expect(cdCapPreview.hitsCap).toBe(true);
    expect(cdCapPreview.capText).toBe('29/30 → MAX!');

    // 25/30 Cooldown + 5x Jackpot hits cap
    const jackpotCdCap = computeUpgradePreview(
      { ...hero, upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_ATTACK_SPEED]: 25 } },
      { statKey: UPGRADE_ATTACK_SPEED, amount: 5 },
    );
    expect(jackpotCdCap.hitsCap).toBe(true);
    expect(jackpotCdCap.capText).toBe('25/30 → MAX!');

    // Crit Chance crossing 100% (98% -> 100% + +8% Crit Dmg on 5x Jackpot +10%)
    const crossingCritHero = {
      ...hero,
      upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_CRIT_CHANCE]: 36 }, // 26 + 72 = 98%
    };
    const crossPreview = computeUpgradePreview(crossingCritHero, { statKey: UPGRADE_CRIT_CHANCE, amount: 5 });
    expect(crossPreview.transitionText).toBe('98% → 100%');
    expect(crossPreview.critOverflowGain).toBe(8);
    expect(crossPreview.overflowHint).toBe('+8% Crit Dmg');

    // Crit Chance already at 100% converts 100% into Crit Damage
    const overCritHero = {
      ...hero,
      upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_CRIT_CHANCE]: 38 }, // 26 + 76 = 102% (+2 overflow)
    };
    const overPreview = computeUpgradePreview(overCritHero, { statKey: UPGRADE_CRIT_CHANCE, amount: 3 });
    expect(overPreview.transitionText).toBe('177% → 183%');
    expect(overPreview.critOverflowGain).toBe(6);
    expect(overPreview.overflowHint).toBe('+6% Crit Dmg');
  });
});

describe('Act Run levelupRerollsLeft & rerollLevelUpChoices', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts at 1 on enterAct, decrements to 0 on reroll, prefers a different combo, blocks when 0, and resets on new run', () => {
    expect(LEVELUP_REROLLS_PER_ACT).toBe(1);
    Math.random.mockReturnValue(0.5); // deterministic fixed RNG exercises forced-different combo branch too

    let state = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act1');
    expect(getLevelUpRerollsLeft(state)).toBe(1);
    expect(canRerollLevelUpChoices(state)).toBe(true);
    expect(getEligibleUpgradeCount(state.hero)).toBe(UPGRADE_POOL.length);

    const initialChoices = rollLevelUpChoices(state.hero);
    const initialSig = initialChoices.map((c) => c.statKey).sort().join('|');

    const firstReroll = rerollLevelUpChoices(state, initialChoices);
    expect(firstReroll.didReroll).toBe(true);
    expect(firstReroll.choices).toHaveLength(OPTIONS_PER_LEVELUP);
    expect(getLevelUpRerollsLeft(firstReroll.nextState)).toBe(0);
    expect(canRerollLevelUpChoices(firstReroll.nextState)).toBe(false);
    // Combination must differ when > 3 eligible stats exist
    const rerolledSig = firstReroll.choices.map((c) => c.statKey).sort().join('|');
    expect(rerolledSig).not.toBe(initialSig);
    // Reroll never mutates hero stats or upgradeCounts
    expect(firstReroll.nextState.hero).toBe(state.hero);
    expect(JSON.parse(JSON.stringify(firstReroll.choices))).toEqual(firstReroll.choices);

    // Second reroll in the same Act run is blocked cleanly
    const blockedReroll = rerollLevelUpChoices(firstReroll.nextState, firstReroll.choices);
    expect(blockedReroll.didReroll).toBe(false);
    expect(blockedReroll.nextState).toBe(firstReroll.nextState);
    expect(blockedReroll.choices).toBe(firstReroll.choices);

    // Returning to City clears activeRun (0 rerolls), and entering a new Act resets to 1
    const inCity = returnToCity(firstReroll.nextState);
    expect(inCity.activeRun).toBeNull();
    expect(getLevelUpRerollsLeft(inCity)).toBe(0);

    const nextAct = enterAct(inCity, 'act2');
    expect(getLevelUpRerollsLeft(nextAct)).toBe(1);
    expect(canRerollLevelUpChoices(nextAct)).toBe(true);

    // Natural fresh-roll path (RNG yields a different combination on attempt 0)
    Math.random.mockReturnValue(0.95);
    const naturalReroll = rerollLevelUpChoices(nextAct, initialChoices);
    expect(naturalReroll.didReroll).toBe(true);
    expect(getLevelUpRerollsLeft(naturalReroll.nextState)).toBe(0);
    expect(naturalReroll.choices.map((c) => c.statKey).sort().join('|')).not.toBe(initialSig);
  });

  it('disables and blocks reroll cleanly when <= 3 eligible upgrades remain or activeRun lacks rerolls', () => {
    Math.random.mockReturnValue(0.3);
    const state = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act1');
    const threeEligibleState = {
      ...state,
      hero: {
        ...state.hero,
        upgradeCounts: {
          [UPGRADE_DAMAGE]: UPGRADE_LIMITS[UPGRADE_DAMAGE],
          [UPGRADE_MAX_HEALTH]: UPGRADE_LIMITS[UPGRADE_MAX_HEALTH],
          [UPGRADE_CRIT_CHANCE]: UPGRADE_LIMITS[UPGRADE_CRIT_CHANCE],
          [UPGRADE_CRIT_DAMAGE]: 0,
          [UPGRADE_EVADE_CHANCE]: 0,
          [UPGRADE_ATTACK_SPEED]: 0,
        },
      },
    };

    expect(getEligibleUpgradeCount(threeEligibleState.hero)).toBe(3);
    expect(canRerollLevelUpChoices(threeEligibleState)).toBe(false);
    const currentChoices = rollLevelUpChoices(threeEligibleState.hero);
    const res = rerollLevelUpChoices(threeEligibleState, currentChoices);
    expect(res.didReroll).toBe(false);
    expect(res.nextState).toBe(threeEligibleState);
    expect(getLevelUpRerollsLeft(res.nextState)).toBe(1);

    // Older hydrated state missing activeRun.levelupRerollsLeft defaults safely to 0
    const legacyState = {
      ...state,
      activeRun: { actId: 'act1', highestEncounter: 2, peakCombo: 4, equippedUpgradesBySlot: {} },
    };
    expect(getLevelUpRerollsLeft(legacyState)).toBe(0);
    expect(canRerollLevelUpChoices(legacyState)).toBe(false);
  });
});

describe('awardExperience', () => {
  it('adds XP without leveling up when below threshold', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const res = awardExperience(hero, 40);
    expect(res.levelsGained).toBe(0);
    expect(res.hero.level).toBe(1);
    expect(res.hero.xp).toBe(40);
    expect(res.hero.health).toBe(416);
  });

  it('levels up once and grants +20% Max HP second-wind clamped to health_full', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const hurtHero = { ...hero, health: 100 };

    const res = awardExperience(hurtHero, 120);
    expect(res.levelsGained).toBe(1);
    expect(res.hero.level).toBe(2);
    expect(res.hero.xp).toBe(20);
    expect(res.hero.xp_to_levelup).toBe(calculateXpToLevelUp(2));
    expect(res.hero.health).toBe(100 + Math.round(416 * 0.2));
  });

  it('handles multi-level-up and clamps XP at MAX_LEVEL', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const hurtHero = { ...hero, health: 50 };

    const multi = awardExperience(hurtHero, 100 + calculateXpToLevelUp(2) + 10);
    expect(multi.levelsGained).toBe(2);
    expect(multi.hero.level).toBe(3);
    expect(multi.hero.xp).toBe(10);
    expect(multi.hero.health).toBe(50 + Math.round(416 * 0.4));

    const maxCap = awardExperience(hero, 1e9);
    expect(maxCap.hero.level).toBe(MAX_LEVEL);
    expect(maxCap.hero.xp).toBe(maxCap.hero.xp_to_levelup);
    expect(maxCap.levelsGained).toBe(MAX_LEVEL - 1);

    const alreadyMax = awardExperience(maxCap.hero, 500);
    expect(alreadyMax.levelsGained).toBe(0);
    expect(alreadyMax.hero.level).toBe(MAX_LEVEL);
    expect(alreadyMax.hero.xp).toBe(maxCap.hero.xp_to_levelup);
  });
});

describe('createActiveEnemy', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws on unknown enemyId', () => {
    expect(() => createActiveEnemy('NO_SUCH_ENEMY')).toThrow('Unknown enemyId: NO_SUCH_ENEMY');
  });

  it('applies exact non-compounded XP (0.50x/0.70x/0.90x) and HP/Shield (1.20x/1.50x) multipliers across all tiers', () => {
    expect(ENEMY_XP_REWARD_MULT).toEqual({ REGULAR: 0.5, MINI_BOSS: 0.7, ACT_BOSS: 0.9 });
    expect(ENEMY_DURABILITY_MULT).toEqual({ REGULAR: 1.2, MINI_BOSS: 1.5, ACT_BOSS: 1.5 });

    // Regular armored enemies (roll = 0 -> base template level)
    // WILD_BOAR: base template hp=70 (70->84), xp=18 (baseline scaleValue rounds to 20 -> 0.50x = 10)
    Math.random.mockReturnValue(0.0);
    const boarTemplate = ENEMIES.WILD_BOAR;
    const boar = createActiveEnemy('WILD_BOAR');
    expect(getEnemyTier('WILD_BOAR')).toBe('regular');
    expect(boar.health).toBe(Math.round(boarTemplate.health * 1.2)); // 70 -> 84
    expect(boar.health_full).toBe(84);
    const boarBaselineXp = Math.max(5, Math.round(boarTemplate.xp_reward / 5) * 5); // 20
    expect(boar.xp_reward).toBe(Math.round(boarBaselineXp * 0.5)); // 20 -> 10
    expect(boar.shield_full).toBe(Math.round(84 * ENEMY_ARCHETYPE_TIMING.ARMOR_SHIELD_HP_RATIO)); // 35 (1.20x of 29)
    expect(boar.shield).toBe(boar.shield_full);

    // FRAGMENTED_SENTINEL (lv 14 armored regular, multiple-of-5 template values: 1700 HP, 260 XP)
    const sentTemplate = ENEMIES.FRAGMENTED_SENTINEL;
    const sentinel = createActiveEnemy('FRAGMENTED_SENTINEL');
    expect(sentinel.health).toBe(Math.round(sentTemplate.health * 1.2)); // 1700 -> 2040
    expect(sentinel.xp_reward).toBe(Math.round(sentTemplate.xp_reward * 0.5)); // 260 -> 130
    expect(sentinel.shield_full).toBe(Math.round(2040 * ENEMY_ARCHETYPE_TIMING.ARMOR_SHIELD_HP_RATIO)); // 857 (1.20x of 714)

    // Every Mini-Boss and Act Boss across Acts 1–8: exact 0.70x/0.90x XP and exact 1.50x * ACT_DURABILITY_MULT HP/Shield (no double-multiplication)
    for (const [actId, meta] of Object.entries(ACT_GAUNTLET_META)) {
      const actMult = getActDurabilityMult(actId);
      const miniTpl = ENEMIES[meta.miniBossEnemyId];
      const mini = createActiveEnemy(meta.miniBossEnemyId);
      expect(getEnemyTier(meta.miniBossEnemyId)).toBe('miniBoss');
      expect(mini.health).toBe(Math.round(miniTpl.health * 1.5 * actMult));
      expect(mini.health).not.toBe(Math.round(miniTpl.health * 1.8 * actMult));
      expect(mini.xp_reward).toBe(Math.round(miniTpl.xp_reward * 0.7));
      if (mini.archetype === ARCHETYPE_ARMORED) {
        expect(mini.shield_full).toBe(
          Math.max(20, Math.round(mini.health * ENEMY_ARCHETYPE_TIMING.ARMOR_SHIELD_HP_RATIO)),
        );
      }

      const bossTpl = ENEMIES[meta.bossEnemyId];
      const boss = createActiveEnemy(meta.bossEnemyId);
      expect(getEnemyTier(meta.bossEnemyId)).toBe('actBoss');
      expect(boss.health).toBe(Math.round(bossTpl.health * 1.5 * actMult));
      expect(boss.health).not.toBe(Math.round(bossTpl.health * 1.8 * actMult));
      expect(boss.xp_reward).toBe(Math.round(bossTpl.xp_reward * 0.9));
      if (boss.archetype === ARCHETYPE_ARMORED) {
        expect(boss.shield_full).toBe(
          Math.max(20, Math.round(boss.health * ENEMY_ARCHETYPE_TIMING.ARMOR_SHIELD_HP_RATIO)),
        );
      }
    }
  });

  it('keeps Acts 1–4 enemy HP/Shield unchanged (1.00x) and scales Acts 5–8 progressively (1.20x/1.50x/1.85x/2.25x) once across regular, Mini-Boss, and Act Boss encounters', () => {
    Math.random.mockReturnValue(0.0); // level variance roll = 0 -> baseline template level

    // Acts 1–4 regular armored enemies: strictly 1.00x Act mult (1.20x regular tier only)
    const acts1To4RegularArmored = [
      { actId: 'act1', id: 'WILD_BOAR' },
      { actId: 'act2', id: 'FRAGMENTED_SENTINEL' },
      { actId: 'act3', id: 'ICEBOUND_CONSTRUCT' },
      { actId: 'act4', id: 'ECHOED_GUARDIAN' },
    ];
    for (const { actId, id } of acts1To4RegularArmored) {
      expect(getEnemyActId(id)).toBe(actId);
      expect(ACT_DURABILITY_MULT[actId]).toBe(1);
      const tpl = ENEMIES[id];
      const baselineHp = Math.max(5, Math.round(tpl.health / 5) * 5);
      const spawned = createActiveEnemy(id);
      const expectedHp = Math.round(baselineHp * ENEMY_DURABILITY_MULT.REGULAR);
      expect(spawned.health).toBe(expectedHp);
      expect(spawned.health_full).toBe(expectedHp);
      if (spawned.archetype === ARCHETYPE_ARMORED) {
        const expectedShield = Math.max(20, Math.round(expectedHp * ENEMY_ARCHETYPE_TIMING.ARMOR_SHIELD_HP_RATIO));
        expect(spawned.shield_full).toBe(expectedShield);
      }
    }

    // Acts 5–8 progressive ramp: regular (armored), Mini-Boss, and Act Boss
    const acts5To8Cases = [
      {
        actId: 'act5',
        mult: 1.2,
        regularArmoredId: 'ANCIENT_SENTINEL',
        miniBossId: ACT_GAUNTLET_META.act5.miniBossEnemyId,
        actBossId: ACT_GAUNTLET_META.act5.bossEnemyId,
      },
      {
        actId: 'act6',
        mult: 1.5,
        regularArmoredId: 'SUNSTONE_CONSTRUCT',
        miniBossId: ACT_GAUNTLET_META.act6.miniBossEnemyId,
        actBossId: ACT_GAUNTLET_META.act6.bossEnemyId,
      },
      {
        actId: 'act7',
        mult: 1.85,
        regularArmoredId: 'STEPPE_CRAWLER',
        miniBossId: ACT_GAUNTLET_META.act7.miniBossEnemyId,
        actBossId: ACT_GAUNTLET_META.act7.bossEnemyId,
      },
      {
        actId: 'act8',
        mult: 2.25,
        regularArmoredId: 'COSMIC_SENTINEL',
        miniBossId: ACT_GAUNTLET_META.act8.miniBossEnemyId,
        actBossId: ACT_GAUNTLET_META.act8.bossEnemyId,
      },
    ];

    for (const { actId, mult, regularArmoredId, miniBossId, actBossId } of acts5To8Cases) {
      expect(ACT_DURABILITY_MULT[actId]).toBe(mult);

      // Regular enemy (Armored): single application of REGULAR * actMult to HP; shield scales proportionally once
      const regTpl = ENEMIES[regularArmoredId];
      const regBaseHp = Math.max(5, Math.round(regTpl.health / 5) * 5);
      const reg = createActiveEnemy(regularArmoredId);
      const expectedRegHp = Math.round(regBaseHp * ENEMY_DURABILITY_MULT.REGULAR * mult);
      expect(reg.health).toBe(expectedRegHp);
      expect(reg.health_full).toBe(expectedRegHp);
      expect(reg.archetype).toBe(ARCHETYPE_ARMORED);
      const expectedRegShield = Math.max(20, Math.round(expectedRegHp * ENEMY_ARCHETYPE_TIMING.ARMOR_SHIELD_HP_RATIO));
      expect(reg.shield_full).toBe(expectedRegShield);
      // Guard against double-multiplying shield by actMult
      expect(reg.shield_full).not.toBe(Math.round(expectedRegShield * mult));

      // Mini-Boss: single application of MINI_BOSS (1.50x) * actMult
      const miniTpl = ENEMIES[miniBossId];
      const mini = createActiveEnemy(miniBossId);
      const expectedMiniHp = Math.round(miniTpl.health * ENEMY_DURABILITY_MULT.MINI_BOSS * mult);
      expect(mini.health).toBe(expectedMiniHp);
      expect(mini.health).not.toBe(Math.round(expectedMiniHp * mult));

      // Act Boss: single application of ACT_BOSS (1.50x) * actMult
      const bossTpl = ENEMIES[actBossId];
      const boss = createActiveEnemy(actBossId);
      const expectedBossHp = Math.round(bossTpl.health * ENEMY_DURABILITY_MULT.ACT_BOSS * mult);
      expect(boss.health).toBe(expectedBossHp);
      expect(boss.health).not.toBe(Math.round(expectedBossHp * mult));
    }
  });

  it('spawns elites without level scaling, applies 1.50x HP & 0.70x XP, and leaves static template frozen', () => {
    const template = ENEMIES.A1B1_THE_CORRUPTED_CHIEFTAIN;
    const spawned = createActiveEnemy('A1B1_THE_CORRUPTED_CHIEFTAIN');

    expect(spawned.enemyId).toBe('A1B1_THE_CORRUPTED_CHIEFTAIN');
    expect('image' in spawned).toBe(false);
    expect(spawned.level).toBe(template.level);
    expect(spawned.health).toBe(Math.round(template.health * ENEMY_DURABILITY_MULT.MINI_BOSS));
    expect(spawned.health_full).toBe(Math.round(template.health * ENEMY_DURABILITY_MULT.MINI_BOSS));
    expect(spawned.xp_reward).toBe(Math.round(template.xp_reward * ENEMY_XP_REWARD_MULT.MINI_BOSS));
    expect(spawned.attack).toBe(template.attack);
    expect(spawned.shield).toBe(0);
    expect(spawned.burn_ticks).toBe(0);
    expect(spawned.burn_stacks).toBe(0);
    expect(spawned.status).toEqual({
      slowed: 0,
      chillStacks: 0,
      chillRemainingMs: 0,
      frostbitRemainingMs: 0,
      staticStacks: 0,
      shockedRemainingMs: 0,
      scorchedRemainingMs: 0,
    });
    expect(spawned.stance_state).toBe('idle');
    expect(spawned.enraged).toBe(false);
    expect(spawned.heavy_attack_next).toBe(false);
    expect(spawned.stun_count).toBe(0);
    expect(spawned.stun_immune_cycles).toBe(0);
    expect(Object.isFrozen(template)).toBe(true);
    expect(Object.isFrozen(spawned)).toBe(false);
  });

  it('scales non-elite level <= 3 only upward and builds Armored shield from 1.20x HP', () => {
    Math.random.mockReturnValue(0.0); // roll = 0, direction forced +1
    const boar = createActiveEnemy('WILD_BOAR');
    expect(boar.archetype).toBe(ARCHETYPE_ARMORED);
    expect(boar.level).toBe(ENEMIES.WILD_BOAR.level);
    expect(boar.health).toBe(Math.round(ENEMIES.WILD_BOAR.health * ENEMY_DURABILITY_MULT.REGULAR));
    expect(boar.shield_full).toBe(
      Math.max(20, Math.round(boar.health * ENEMY_ARCHETYPE_TIMING.ARMOR_SHIELD_HP_RATIO)),
    );
    expect(boar.shield).toBe(boar.shield_full);
  });

  it('scales non-elite level > 3 upward and downward and exercises weightedRoll fallback', () => {
    // Direction = +1 (0.1 < 0.5), weightedRoll hits fallback at 1.0 -> levelRange = 3
    Math.random
      .mockReturnValueOnce(0.1)
      .mockReturnValueOnce(1.0);
    const up = createActiveEnemy('GOBLIN_SCOUT'); // base level 4
    expect(up.level).toBe(7);
    expect(up.health).toBeGreaterThan(ENEMIES.GOBLIN_SCOUT.health);
    expect(up.attack % 5).toBe(0);

    // Direction = -1 (0.9 >= 0.5), weightedRoll returns 2
    Math.random
      .mockReturnValueOnce(0.9)
      .mockReturnValueOnce(0.95);
    const down = createActiveEnemy('GOBLIN_SCOUT');
    expect(down.level).toBeLessThanOrEqual(4);
    expect(down.attack).toBeGreaterThanOrEqual(5);
  });

  it('applies Flurry min windup clamp and beat counts (2 below lv28, 3 at lv28+)', () => {
    Math.random.mockReturnValue(0.0);
    const crow = createActiveEnemy('PLAGUE_CROW'); // lv 2, speed 500
    expect(crow.archetype).toBe(ARCHETYPE_FLURRY);
    expect(crow.attack_speed).toBe(ENEMY_ARCHETYPE_TIMING.FLURRY_MIN_WINDUP_MS);
    expect(crow.flurry_max_beats).toBe(2);

    const shardlings = createActiveEnemy('ECLIPSE_SHARDLINGS'); // lv 62
    expect(shardlings.archetype).toBe(ARCHETYPE_FLURRY);
    expect(shardlings.attack_speed).toBe(ENEMY_ARCHETYPE_TIMING.FLURRY_MIN_WINDUP_MS);
    expect(shardlings.flurry_max_beats).toBe(3);

    // Non-flurry speed clamp (Wild Wolf base speed 700 -> clamped to 1200)
    const wolf = createActiveEnemy('WILD_WOLF');
    expect(wolf.attack_speed).toBe(MIN_ENEMY_ATTACK_SPEED);
  });
});

describe('mergeEncounterLists & pickWeightedEncounter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('merges encounter lists by replacing matching IDs without mutating inputs', () => {
    const current = [
      { id: 'A', weight: 10 },
      { id: 'B', weight: 20 },
    ];
    const updates = [
      { id: 'B', weight: 0 },
      { id: 'C', weight: 30 },
    ];
    const merged = mergeEncounterLists(current, updates);
    expect(merged).toEqual([
      { id: 'A', weight: 10 },
      { id: 'B', weight: 0 },
      { id: 'C', weight: 30 },
    ]);
    expect(current).toHaveLength(2);
    expect(merged[2]).not.toBe(updates[1]);
  });

  it('returns null on empty/null/zero-weight pools and picks weighted entries cleanly', () => {
    expect(pickWeightedEncounter(null)).toBeNull();
    expect(pickWeightedEncounter([])).toBeNull();
    expect(pickWeightedEncounter([{ id: 'A', weight: 0 }])).toBeNull();

    vi.spyOn(Math, 'random').mockReturnValueOnce(0.1).mockReturnValueOnce(1.0);
    const pool = [
      { id: 'A', weight: 25 },
      { id: 'B', weight: 75 },
    ];
    expect(pickWeightedEncounter(pool)).toEqual({ id: 'A', weight: 25 });
    expect(pickWeightedEncounter(pool)).toEqual({ id: 'B', weight: 75 });
  });
});

describe('resolveNextGauntletEncounter', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('consumes queued story without advancing step, and queued combat advancing step', () => {
    const state = createInitialGameState('Alden', GENDER_MALE, 'act1');

    const first = resolveNextGauntletEncounter(state);
    expect(first.encounter.id).toBe('TUTORIAL_1');
    expect(first.nextGauntlet.step).toBe(0);
    expect(first.nextQueue).toHaveLength(3);

    const second = resolveNextGauntletEncounter({
      ...state,
      next_encounters: first.nextQueue,
      gauntlet: first.nextGauntlet,
    });
    expect(second.encounter.id).toBe('WILD_BOAR');
    expect(second.nextGauntlet.step).toBe(1);
    expect(second.nextQueue).toHaveLength(2);
  });

  it('initializes missing or mismatched gauntlet and serves dynamic 10/15/15/20/20/25/25/30 Mini-Boss and Act Boss steps', () => {
    const state = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act1'),
      next_encounters: [],
      gauntlet: { actId: 'act2', step: 8, total: 10 },
    };
    Math.random.mockReturnValue(0.0);

    const step1 = resolveNextGauntletEncounter(state);
    expect(step1.nextGauntlet).toEqual({ actId: 'act1', step: 1, total: 10 });
    expect(step1.encounter.category).toBe('combat');
    expect(ENEMIES[step1.encounter.enemyId].isElite).toBeFalsy();

    // Missing gauntlet and unknown act fallback
    const unknownAct = resolveNextGauntletEncounter({
      ...state,
      locationId: 'unknown',
      gauntlet: null,
      random_encounters: {},
    });
    expect(unknownAct.encounter).toBeNull();
    expect(unknownAct.nextGauntlet).toEqual({ actId: 'unknown', step: 0, total: GAUNTLET_TOTAL_ENCOUNTERS });

    // Verify all 8 Acts' exact totals (10/15/15/20/20/25/25/30) and Mini-Boss steps (5/8/8/10/10/13/13/15)
    const expectedCurve = [
      ['act1', 10, 5],
      ['act2', 15, 8],
      ['act3', 15, 8],
      ['act4', 20, 10],
      ['act5', 20, 10],
      ['act6', 25, 13],
      ['act7', 25, 13],
      ['act8', 30, 15],
    ];

    for (const [actId, total, miniStep] of expectedCurve) {
      const actBase = {
        ...createInitialGameState('Alden', GENDER_MALE, actId),
        next_encounters: [],
      };
      const miniRes = resolveNextGauntletEncounter({
        ...actBase,
        gauntlet: { actId, step: miniStep - 1, total: 10 }, // also verifies legacy total self-heals
      });
      expect(miniRes.encounter).toEqual({
        category: 'combat',
        id: ACT_GAUNTLET_META[actId].miniBossEnemyId,
        enemyId: ACT_GAUNTLET_META[actId].miniBossEnemyId,
        isMiniBoss: true,
      });
      expect(miniRes.nextGauntlet).toEqual({ actId, step: miniStep, total });

      const bossRes = resolveNextGauntletEncounter({
        ...actBase,
        gauntlet: { actId, step: total - 1, total },
      });
      expect(bossRes.encounter).toEqual({
        category: 'combat',
        id: ACT_GAUNTLET_META[actId].bossEnemyId,
        enemyId: ACT_GAUNTLET_META[actId].bossEnemyId,
        isActBoss: true,
      });
      expect(bossRes.nextGauntlet).toEqual({ actId, step: total, total });
    }
  });

  it('does not advance combat step when rolling a random story encounter', () => {
    const state = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act1'),
      next_encounters: [],
      random_encounters: {
        act1: [
          { category: 'story', id: 'STORY_ACT1_1', storyId: 'ACT1_1', weight: 100 },
        ],
      },
    };
    Math.random.mockReturnValue(0.1);
    const res = resolveNextGauntletEncounter(state);
    expect(res.encounter.category).toBe('story');
    expect(res.nextGauntlet.step).toBe(0);
  });

  it('filters elites out of normal steps even if present in random_encounters', () => {
    const state = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act1'),
      next_encounters: [],
      random_encounters: {
        act1: [
          { category: 'combat', id: 'ELITE', enemyId: 'A1B1_THE_CORRUPTED_CHIEFTAIN', weight: 100 },
        ],
      },
    };
    expect(resolveNextGauntletEncounter(state).encounter).toBeNull();
  });
});

describe('RUN_AFTER_ENEMY_REGISTRY & ON_CLOSE_STORY_REGISTRY', () => {
  it('returns state unchanged for unknown keys', () => {
    const state = createInitialGameState();
    expect(runAfterEnemy(state, 'missingKey')).toBe(state);
    expect(runOnCloseStory(state, 'missingKey')).toBe(state);
  });

  it('executes all 16 enemy callbacks accurately (Acts 1–8 mini-bosses & bosses)', () => {
    const base = createInitialGameState('Alden', GENDER_MALE, 'act1');

    const transitions = [
      ['runAfterEnemyA1B1TheCorruptedChieftain', 'act1', 'CORRUPTED_FOREST_GUARDIAN'],
      ['runAfterEnemyA2B1TheScorchscaleBehemoth', 'act2', 'DUNE WRAITH'],
      ['runAfterEnemyA3B1FrostclawAlpha', 'act3', 'CHILLREND COLOSSUS'],
      ['runAfterEnemyA4B1TheWhisperingEldertree', 'act4', 'ECHOED GUARDIAN'],
      ['runAfterEnemyA5B1TheObsidianMaw', 'act5', 'RUNE-WROUGHT TITAN'],
      ['runAfterEnemyA6B1TheShardboundOracle', 'act6', 'SUNLIT PHANTOM'],
      ['runAfterEnemyA7B1TheSteppeTitan', 'act7', 'HERALD OF DESPAIR'],
      ['runAfterEnemyA8B1TheRiftbornDevourer', 'act8', 'VOID REVENANT'],
    ];

    for (const [key, actId, phase2Id] of transitions) {
      const next = runAfterEnemy(base, key);
      expect(next.random_encounters[actId].some((e) => e.id === phase2Id)).toBe(true);
    }

    // transitionToPhase2 with missing act table
    const emptyAct = runAfterEnemy({ ...base, random_encounters: {} }, 'runAfterEnemyA1B1TheCorruptedChieftain');
    expect(emptyAct.random_encounters.act1.length).toBe(ACT_ENCOUNTERS.act1.phase2.length);

    const bossCompletes = [
      ['runAfterEnemyA1B2TheCultInfiltrator', 'act1', 'The Cult Infiltrator', 2, 'act2'],
      ['runAfterEnemyA2B2TheAshbinderPriestess', 'act2', 'THE ASHBINDER PRIESTESS', 3, 'act3'],
      ['runAfterEnemyA3B2TheBoundMonk', 'act3', 'THE BOUND MONK', 4, 'act4'],
      ['runAfterEnemyA4B2KaelithsNightmare', 'act4', 'Kaelith s NIGHTMARE', 5, 'act5'],
      ['runAfterEnemyA5B2TheKeeperOfTheAbyss', 'act5', 'KEEPER OF THE ABYSS', 6, 'act6'],
      ['runAfterEnemyA6B2TheTyrantKing', 'act6', 'TYRANT KING', 7, 'act7'],
      ['runAfterEnemyA7B2TheShroudboundHighPriest', 'act7', 'SHROUDBOUND HIGH PRIEST', 8, 'act8'],
    ];

    for (const [key, actId, bossId, nextProg, nextActId] of bossCompletes) {
      const withBoss = {
        ...base,
        locationId: actId,
        random_encounters: {
          ...base.random_encounters,
          [actId]: [{ category: 'combat', id: bossId, enemyId: 'WILD_BOAR', weight: 5 }],
        },
      };
      const next = runAfterEnemy(withBoss, key);
      expect(next.acts_progression).toBe(nextProg);
      // Stays on cleared act until RunSummaryModal finalizes transition to CityHub
      expect(next.locationId).toBe(actId);
      expect(next.random_encounters[actId].find((e) => e.id === bossId).weight).toBe(0);
      expect(next.random_encounters[nextActId].length).toBeGreaterThan(0);
    }

    // completeActBoss with missing current table
    const bossMissing = runAfterEnemy(
      { ...base, random_encounters: {} },
      'runAfterEnemyA1B2TheCultInfiltrator',
    );
    expect(bossMissing.acts_progression).toBe(2);
    expect(bossMissing.locationId).toBe('act1');
    expect(bossMissing.random_encounters.act1).toEqual([]);
    expect(bossMissing.random_encounters.act2.length).toBeGreaterThan(0);

    // Act 8 final boss queues STORY_ACT8_ENDING and sets progression >= 9
    const act8Done = runAfterEnemy({ ...base, next_encounters: [] }, 'runAfterEnemyA8B2TheEclipseAvatar');
    expect(act8Done.acts_progression).toBe(9);
    expect(act8Done.next_encounters).toEqual([
      expect.objectContaining({ category: 'story', id: 'STORY_ACT8_ENDING', storyId: 'ACT8_ENDING' }),
    ]);

    expect(Object.keys(RUN_AFTER_ENEMY_REGISTRY)).toHaveLength(16);
  });

  it('executes all 10 story close callbacks accurately', () => {
    const base = createInitialGameState('Alden', GENDER_MALE, 'act1');

    expect(runOnCloseStory(base, 'onClose_STORY_DIALOG_TUTORIAL1')).toBe(base);
    expect(runOnCloseStory(base, 'onClose_STORY_DIALOG_TUTORIAL2')).toBe(base);

    const chain = [
      ['onClose_STORY_DIALOG_ACT1_1', 'STORY_ACT1_1', 'STORY_ACT1_2'],
      ['onClose_STORY_DIALOG_ACT1_2', 'STORY_ACT1_2', 'STORY_ACT1_3'],
      ['onClose_STORY_DIALOG_ACT1_3', 'STORY_ACT1_3', 'STORY_ACT1_4'],
      ['onClose_STORY_DIALOG_ACT1_4', 'STORY_ACT1_4', 'STORY_ACT1_5'],
      ['onClose_STORY_DIALOG_ACT1_5', 'STORY_ACT1_5', 'STORY_ACT1_6'],
      ['onClose_STORY_DIALOG_ACT1_6', 'STORY_ACT1_6', null],
      ['onClose_STORY_DIALOG_ACT1_SECRET', 'STORY_ACT1_SECRET', null],
    ];

    let cur = base;
    for (const [key, completedId, nextId] of chain) {
      cur = runOnCloseStory(cur, key);
      const completed = cur.random_encounters.act1.find((e) => e.id === completedId);
      expect(completed.completed).toBe(true);
      expect(completed.weight).toBe(0);
      if (nextId) {
        expect(cur.random_encounters.act1.some((e) => e.id === nextId)).toBe(true);
      }
    }

    // Missing act table in completeStoryAndChain
    const missingTable = runOnCloseStory({ ...base, random_encounters: {} }, 'onClose_STORY_DIALOG_ACT1_1');
    expect(missingTable.random_encounters.act1).toHaveLength(1);

    // Act 8 ending returns directly to city when closing the one-time Return to City ending dialog
    const ending = runOnCloseStory({ ...base, locationId: 'act8' }, 'onClose_STORY_DIALOG_ACT8_ENDING');
    expect(ending.locationId).toBe(CITY_ID);
    expect(ending.gauntlet).toBeNull();
    expect(ending.hero.health).toBe(416);

    const stagedAct8 = stageRunSummary(
      { ...base, locationId: 'act8', activeRun: { actId: 'act8', highestEncounter: 30, peakCombo: 25, equippedUpgradesBySlot: {} } },
      { outcome: RUN_OUTCOMES.VICTORY, enemyName: 'The Eclipse Avatar', enemyId: 'A8B2_THE_ECLIPSE_AVATAR' },
    );
    const afterStory = runOnCloseStory(stagedAct8, 'onClose_STORY_DIALOG_ACT8_ENDING');
    expect(afterStory.locationId).toBe(CITY_ID);
    expect(afterStory.lastRunSummary).toBeNull();
    expect(afterStory.gauntlet).toBeNull();

    // One-time Act 8 ending: queues once on non-Assisted clear, sets hasSeenAct8Ending = true,
    // skips on repeat clears and skips completely on Assisted clears
    const firstAct8Clear = runAfterEnemy(
      { ...base, next_encounters: [], hasSeenAct8Ending: false },
      'runAfterEnemyA8B2TheEclipseAvatar',
    );
    expect(firstAct8Clear.hasSeenAct8Ending).toBe(true);
    expect(firstAct8Clear.next_encounters).toEqual([
      expect.objectContaining({ category: 'story', id: 'STORY_ACT8_ENDING', storyId: 'ACT8_ENDING' }),
    ]);

    const secondAct8Clear = runAfterEnemy(
      { ...firstAct8Clear, next_encounters: [] },
      'runAfterEnemyA8B2TheEclipseAvatar',
    );
    expect(secondAct8Clear.hasSeenAct8Ending).toBe(true);
    expect(secondAct8Clear.next_encounters).toEqual([]);

    const assistedAct8Clear = runAfterEnemy(
      {
        ...base,
        next_encounters: [],
        hasSeenAct8Ending: false,
        activeRun: {
          actId: 'act8',
          mode: 'assisted',
          heat: 0,
          modifiers: { enemyTempo: -1, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 },
          respecEarnedThisRun: false,
        },
      },
      'runAfterEnemyA8B2TheEclipseAvatar',
    );
    expect(assistedAct8Clear.hasSeenAct8Ending).toBe(false);
    expect(assistedAct8Clear.next_encounters).toEqual([]);

    expect(Object.keys(ON_CLOSE_STORY_REGISTRY)).toHaveLength(10);
  });
});

describe('returnToCity & enterAct', () => {
  it('heals hero, resets gauntlet/activeRun/lastRunSummary/combo/Tight Parry without Aegis fields, and preserves completed stories', () => {
    let state = createInitialGameState('Alden', GENDER_MALE, 'act1');
    state = runOnCloseStory(state, 'onClose_STORY_DIALOG_ACT1_1');
    state = {
      ...state,
      attack_combo: 12,
      parry_tight_active: true,
      followup_active: true,
      disruption: { type: 'shrink' },
      active_enemy: createActiveEnemy('WILD_BOAR'),
      activeRun: { actId: 'act1', highestEncounter: 6, peakCombo: 19, equippedUpgradesBySlot: {} },
      lastRunSummary: buildRunSummary(state, { outcome: RUN_OUTCOMES.RETREAT }),
      hero: { ...state.hero, isInCombat: true, health: 42, shield: 80 },
    };

    const city = returnToCity(state);
    expect(city.locationId).toBe(CITY_ID);
    expect(city.active_enemy).toBeNull();
    expect(city.gauntlet).toBeNull();
    expect(city.activeRun).toBeNull();
    expect(city.lastRunSummary).toBeNull();
    expect(city.next_encounters).toEqual([]);
    expect(city.attack_combo).toBe(0);
    expect('combo_shield' in city).toBe(false);
    expect('shield_charge' in city).toBe(false);
    expect(city.parry_tight_active).toBe(false);
    expect(city.followup_active).toBe(false);
    expect(city.disruption).toBeNull();
    expect(city.hero.isInCombat).toBe(false);
    expect(city.hero.health).toBe(416);
    expect(city.hero.shield).toBe(0);
    expect(city.random_encounters.act1.find((e) => e.id === 'STORY_ACT1_1').completed).toBe(true);
    expect(city.random_encounters.act1.some((e) => e.id === 'STORY_ACT1_2')).toBe(true);

    // Calling returnToCity when already in city keeps random_encounters reference
    const alreadyCity = returnToCity(city);
    expect(alreadyCity.random_encounters).toBe(city.random_encounters);
  });

  it('enters acts with dynamic 10/15/15/20/20/25/25/30 gauntlets, normalizes none->Fire, preserves Ice, and clamps shield', () => {
    let state = createInitialGameState('Alden', GENDER_MALE, 'city');
    state = {
      ...state,
      parry_tight_active: true,
      lastRunSummary: { outcome: RUN_OUTCOMES.RETREAT },
      hero: { ...state.hero, current_enchantment: ID_NONE, shield: 999 },
    };
    const entered = enterAct(state, 'act2');
    expect(entered.locationId).toBe('act2');
    expect(entered.parry_tight_active).toBe(false);
    expect(entered.gauntlet).toEqual({ actId: 'act2', step: 0, total: 15 });
    expect(entered.activeRun).toEqual({
      actId: 'act2',
      highestEncounter: 0,
      peakCombo: 0,
      equippedUpgradesBySlot: {},
      levelupRerollsLeft: 1,
      mode: 'story',
      heat: 0,
      modifiers: { enemyTempo: 0, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 },
      respecEarnedThisRun: false,
    });
    expect(entered.lastRunSummary).toBeNull();
    expect(entered.hero.current_enchantment).toBe(ID_FIRE);
    expect(entered.hero.shield).toBe(270);
    expect(entered.hero.isInCombat).toBe(false);

    // Verify all 8 acts' gauntlet lengths on enterAct
    const expectedTotals = { act1: 10, act2: 15, act3: 15, act4: 20, act5: 20, act6: 25, act7: 25, act8: 30 };
    for (const [actId, total] of Object.entries(expectedTotals)) {
      const enteredAct = enterAct({ ...state, hero: { ...state.hero, current_enchantment: ID_ICE } }, actId);
      expect(enteredAct.gauntlet).toEqual({ actId, step: 0, total });
      expect(enteredAct.hero.current_enchantment).toBe(ID_ICE);
    }

    // Unknown act falls back gracefully to default total (10)
    const unknown = enterAct(state, 'act99');
    expect(unknown.gauntlet).toEqual({ actId: 'act99', step: 0, total: GAUNTLET_TOTAL_ENCOUNTERS });
    expect(unknown.activeRun).toEqual({
      actId: 'act99',
      highestEncounter: 0,
      peakCombo: 0,
      equippedUpgradesBySlot: {},
      levelupRerollsLeft: 1,
      mode: 'story',
      heat: 0,
      modifiers: { enemyTempo: 0, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 },
      respecEarnedThisRun: false,
    });
    expect(unknown.random_encounters.act99).toEqual([]);
  });

  it('launches Story vs Challenge vs Assisted runs and preserves savedModifierPreset on Story launch', () => {
    let state = createInitialGameState('Alden', GENDER_MALE, 'city');
    const customPreset = { enemyTempo: 2, enemyVitality: 1, precisionTrial: 3, enemyPower: 0 };
    state = saveModifierPreset(state, customPreset);
    expect(state.savedModifierPreset).toEqual(customPreset);

    // Story Run forces all 4 modifiers to 0 while keeping savedModifierPreset intact
    const storyRun = enterAct(state, 'act1', { modifiers: null, savePreset: false });
    expect(storyRun.activeRun.mode).toBe('story');
    expect(storyRun.activeRun.heat).toBe(0);
    expect(storyRun.activeRun.modifiers).toEqual({
      enemyTempo: 0,
      enemyVitality: 0,
      precisionTrial: 0,
      enemyPower: 0,
    });
    expect(storyRun.savedModifierPreset).toEqual(customPreset);

    // Challenge Run sets heat = 6 and saves preset when savePreset: true
    const challengeRun = enterAct(state, 'act2', { modifiers: customPreset, savePreset: true });
    expect(challengeRun.activeRun.mode).toBe('challenge');
    expect(challengeRun.activeRun.heat).toBe(6);
    expect(challengeRun.activeRun.modifiers).toEqual(customPreset);

    // Assisted Run forces heat = 0 even with positive steps
    const assistedMods = { enemyTempo: 3, enemyVitality: 0, precisionTrial: -1, enemyPower: 2 };
    const assistedRun = enterAct(state, 'act2', { modifiers: assistedMods, savePreset: true });
    expect(assistedRun.activeRun.mode).toBe('assisted');
    expect(assistedRun.activeRun.heat).toBe(0);
    expect(assistedRun.savedModifierPreset).toEqual(assistedMods);
  });
});

describe('Respec Economy, Committed Floor & Enemy Modifier Scaling', () => {
  it('prevents refundStatUpgrade from dropping below the committed floor and supports multi-point steps', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE, 'city');
    const withCommitted = {
      ...hero,
      unspent_points: 10,
      upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_DAMAGE]: 6 },
    };
    const committedFloor = 6;

    // Cannot undo committed points
    expect(refundStatUpgrade(withCommitted, UPGRADE_DAMAGE, 1, committedFloor)).toBe(withCommitted);

    // Add 5 draft points (+5 step), then undo by +10 -> stops cleanly at committedFloor (6)
    const afterDraft = applyStatUpgrade(withCommitted, UPGRADE_DAMAGE, true, 5);
    expect(afterDraft.upgradeCounts[UPGRADE_DAMAGE]).toBe(11);
    expect(afterDraft.unspent_points).toBe(5);

    const afterUndo = refundStatUpgrade(afterDraft, UPGRADE_DAMAGE, 10, committedFloor);
    expect(afterUndo.upgradeCounts[UPGRADE_DAMAGE]).toBe(6);
    expect(afterUndo.unspent_points).toBe(10);
  });

  it('respecAllHeroStats costs 1 Respec Point, refunds all allocated points, and blocks when 0 points or 0 allocated', () => {
    let state = createInitialGameState('Alden', GENDER_MALE, 'city');
    state = {
      ...state,
      respecPoints: 0,
      hero: {
        ...state.hero,
        unspent_points: 2,
        upgradeCounts: {
          ...state.hero.upgradeCounts,
          [UPGRADE_DAMAGE]: 5,
          [UPGRADE_MAX_HEALTH]: 3,
          [UPGRADE_ATTACK_SPEED]: 2,
        },
      },
    };
    expect(getTotalAllocatedStatPoints(state.hero)).toBe(10);

    // Blocked when respecPoints === 0
    const blockedNoRespec = respecAllHeroStats(state);
    expect(blockedNoRespec.didRespec).toBe(false);
    expect(blockedNoRespec.nextState).toBe(state);

    // Succeeds when respecPoints >= 1
    const respecRes = respecAllHeroStats({ ...state, respecPoints: 2 });
    expect(respecRes.didRespec).toBe(true);
    expect(respecRes.pointsRefunded).toBe(10);
    expect(respecRes.nextState.respecPoints).toBe(1);
    expect(respecRes.nextState.hero.unspent_points).toBe(12);
    expect(getTotalAllocatedStatPoints(respecRes.nextState.hero)).toBe(0);
    expect(respecRes.nextState.hero.health).toBe(computeHeroStats(respecRes.nextState.hero).health_full);

    // Blocked when 0 stat points are allocated
    const blockedNoneAllocated = respecAllHeroStats(respecRes.nextState);
    expect(blockedNoneAllocated.didRespec).toBe(false);
    expect(blockedNoneAllocated.nextState.respecPoints).toBe(1);
  });

  it('scales spawned enemy Max HP (Enemy Vitality) and Attack Speed (Enemy Tempo) accurately', () => {
    const baseBoss = createActiveEnemy('A1B2_THE_CULT_INFILTRATOR');
    const boostedBoss = createActiveEnemy('A1B2_THE_CULT_INFILTRATOR', {
      enemyTempo: 3, // +15% Attack Speed -> faster (shorter cooldown)
      enemyVitality: 3, // +15% Max HP
      precisionTrial: 0,
      enemyPower: 0,
    });
    const assistedBoss = createActiveEnemy('A1B2_THE_CULT_INFILTRATOR', {
      enemyTempo: -3, // -15% Attack Speed -> slower (longer cooldown)
      enemyVitality: -3, // -15% Max HP
      precisionTrial: 0,
      enemyPower: 0,
    });

    expect(boostedBoss.health_full).toBe(Math.round(baseBoss.health_full * 1.15));
    expect(assistedBoss.health_full).toBe(Math.round(baseBoss.health_full * 0.85));
    expect(boostedBoss.attack_speed).toBe(Math.max(750, Math.round(baseBoss.attack_speed / 1.15)));
    expect(assistedBoss.attack_speed).toBe(Math.round(baseBoss.attack_speed / 0.85));
    expect(boostedBoss.attack_speed).toBeLessThan(baseBoss.attack_speed);
    expect(assistedBoss.attack_speed).toBeGreaterThan(baseBoss.attack_speed);
  });
});

describe('Unified Run Summary & Run Tracking', () => {
  it('identifies Mini-Boss, Act Boss, and regular enemy tiers accurately across all 8 acts', () => {
    for (const meta of Object.values(ACT_GAUNTLET_META)) {
      expect(isActBossEnemy(meta.bossEnemyId)).toBe(true);
      expect(isActBossEnemy(meta.miniBossEnemyId)).toBe(false);
      expect(isMiniBossEnemy(meta.miniBossEnemyId)).toBe(true);
      expect(isMiniBossEnemy(meta.bossEnemyId)).toBe(false);
      expect(getEnemyTier(meta.bossEnemyId)).toBe('actBoss');
      expect(getEnemyTier(meta.miniBossEnemyId)).toBe('miniBoss');
    }
    expect(isActBossEnemy('WILD_BOAR')).toBe(false);
    expect(isMiniBossEnemy('WILD_BOAR')).toBe(false);
    expect(getEnemyTier('WILD_BOAR')).toBe('regular');
    expect(isActBossEnemy(null)).toBe(false);
    expect(isMiniBossEnemy(null)).toBe(false);
    expect(getEnemyTier(null)).toBe('regular');
  });

  it('tracks highestEncounter (capped at dynamic Act total) and monotonic peakCombo across a run', () => {
    let state = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act1');
    expect(state.activeRun.highestEncounter).toBe(0);
    expect(state.activeRun.peakCombo).toBe(0);

    state = syncActiveRun(state, { encounterStep: 3, combo: 14 });
    expect(state.activeRun.highestEncounter).toBe(3);
    expect(state.activeRun.peakCombo).toBe(14);

    // Lower encounter or combo never reduces recorded highs
    state = syncActiveRun(state, { encounterStep: 2, combo: 0 });
    expect(state.activeRun.highestEncounter).toBe(3);
    expect(state.activeRun.peakCombo).toBe(14);

    // Encounter clamps at Act 1 total (10)
    state = syncActiveRun(state, { encounterStep: 15, combo: 31 });
    expect(state.activeRun.highestEncounter).toBe(10);
    expect(state.activeRun.peakCombo).toBe(31);

    // Act 8 clamps at 30
    let act8State = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act8');
    act8State = syncActiveRun(act8State, { encounterStep: 24, combo: 12 });
    expect(act8State.activeRun.highestEncounter).toBe(24);
    act8State = syncActiveRun(act8State, { encounterStep: 38, combo: 12 });
    expect(act8State.activeRun.highestEncounter).toBe(30);

    // Handles legacy state without activeRun (defaults levelupRerollsLeft safely to 0) and no-ops in City
    const legacy = syncActiveRun(
      { ...createInitialGameState('Alden', GENDER_MALE, 'act2'), activeRun: null, gauntlet: { actId: 'act2', step: 4, total: 15 }, attack_combo: 9 },
    );
    expect(legacy.activeRun).toEqual({
      actId: 'act2',
      highestEncounter: 4,
      peakCombo: 9,
      equippedUpgradesBySlot: {},
      levelupRerollsLeft: 0,
      mode: 'story',
      heat: 0,
      modifiers: { enemyTempo: 0, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 },
      respecEarnedThisRun: false,
    });

    const inCity = createInitialGameState('Alden', GENDER_MALE, 'city');
    expect(syncActiveRun(inCity, { encounterStep: 2, combo: 5 })).toBe(inCity);
  });

  it('records only the latest equipped upgrade per slot, ignores invalid/kept items, and updates staged summaries', () => {
    let state = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act3');

    const uncommonSword = {
      itemType: 'Sword',
      itemRarity: 'uncommon',
      subRarity: 'low',
      statDescriptions: ['Attack 16 [10–20]', 'Bonus Damage 3% [2%–5%]'],
      affixes: [{ id: 'PERFECT_SHIELD', value: 15, label: 'Perfect Strikes restore 15 Shield' }],
    };
    const epicSword = {
      itemType: 'Sword',
      itemRarity: 'epic',
      subRarity: 'high',
      statDescriptions: ['Attack 54 [40–60]'],
      affixes: [
        { id: 'PERFECT_SHIELD', value: 30, label: 'Perfect Strikes restore 30 Shield' },
        { id: 'PARRY_BURN', value: 4, label: 'Parrying applies Burn for 4s' },
      ],
    };
    const rareHelm = {
      itemType: 'Helm',
      itemRarity: 'rare',
      subRarity: 'high',
      statDescriptions: ['Damage Reduction 9% [5%–10%]'],
      affixes: [],
    };

    // Equip first sword -> recorded under sword
    state = recordRunEquippedUpgrade(state, uncommonSword);
    expect(state.activeRun.equippedUpgradesBySlot.sword).toEqual({
      slot: 'sword',
      itemType: 'Sword',
      rarity: 'uncommon',
      rarityLabel: 'Uncommon',
      subRarity: 'low',
      label: 'Uncommon Sword',
      affixCount: 1,
      summaryTags: ['Attack 16', '1 Affix'],
    });

    // Equip second sword -> overwrites sword slot (only latest kept)
    state = recordRunEquippedUpgrade(state, epicSword);
    expect(Object.keys(state.activeRun.equippedUpgradesBySlot)).toEqual(['sword']);
    expect(state.activeRun.equippedUpgradesBySlot.sword).toMatchObject({
      slot: 'sword',
      rarity: 'epic',
      label: 'Epic Sword',
      affixCount: 2,
      summaryTags: ['Attack 54', '2 Affixes'],
    });

    // Equip helm -> recorded under helm; declining a drop ("Keep") does not call recordRunEquippedUpgrade
    state = recordRunEquippedUpgrade(state, rareHelm);
    expect(Object.keys(state.activeRun.equippedUpgradesBySlot).sort()).toEqual(['helm', 'sword']);

    // Invalid item or City state no-ops safely
    expect(createEquippedUpgradeSnapshot({ itemType: 'Unknown' })).toBeNull();
    expect(recordRunEquippedUpgrade(state, { itemType: 'Unknown' })).toBe(state);
    const cityState = createInitialGameState('Alden', GENDER_MALE, 'city');
    expect(recordRunEquippedUpgrade(cityState, rareHelm)).toBe(cityState);

    // Equipping Act Boss loot after victory summary is staged refreshes summary.equippedUpgrades
    const stagedVictory = stageRunSummary(state, {
      outcome: RUN_OUTCOMES.VICTORY,
      enemyName: 'The Bound Monk',
      enemyId: 'A3B2_THE_BOUND_MONK',
    });
    const bossBoots = {
      itemType: 'Boots',
      itemRarity: 'legendary',
      subRarity: 'high',
      statDescriptions: ['Parry Agility 21% [13%–24%]'],
      affixes: [{ id: 'PARRY_STAGGER', value: 480, label: 'Parrying staggers enemy by +480ms' }],
    };
    const withBossLoot = recordRunEquippedUpgrade(stagedVictory, bossBoots);
    expect(withBossLoot.lastRunSummary.equippedUpgrades.map((u) => u.slot)).toEqual(['helm', 'sword', 'boots']);
    expect(withBossLoot.lastRunSummary.equippedUpgrades[2].label).toBe('Legendary Boots');

    // Legacy state without activeRun still records cleanly during an Act
    const legacyNoRun = recordRunEquippedUpgrade(
      { ...createInitialGameState('Alden', GENDER_MALE, 'act1'), activeRun: null },
      { itemType: 'Ring', itemRarity: 'unknownRarity' },
    );
    expect(legacyNoRun.activeRun.equippedUpgradesBySlot.ring).toMatchObject({
      slot: 'ring',
      rarity: 'unknownRarity',
      rarityLabel: 'Common',
      affixCount: 0,
      summaryTags: [],
    });
  });

  it('builds unified Run Summaries cleanly for victory, defeat, and retreat with dynamic 10/15/20/25/30 totals', () => {
    let state = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act2');
    state = syncActiveRun(state, { encounterStep: 6, combo: 24 });
    state = recordRunEquippedUpgrade(state, {
      itemType: 'Boots',
      itemRarity: 'rare',
      subRarity: 'low',
      statDescriptions: ['Parry Agility 5% [4%–7%]'],
      affixes: [],
    });
    state = recordRunEquippedUpgrade(state, {
      itemType: 'Helm',
      itemRarity: 'epic',
      subRarity: 'high',
      statDescriptions: ['Damage Reduction 16% [9%–20%]'],
      affixes: [{ id: 'PERFECT_HEAL', value: 22, label: 'Perfect Strikes restore 22 HP' }],
    });

    // 1. Victory on Act 2 always reports reachedEncounter = 15/15 and causeOfDeath = null
    const victory = buildRunSummary(state, {
      outcome: RUN_OUTCOMES.VICTORY,
      enemyName: 'The Ashbinder Priestess',
      enemyId: 'A2B2_THE_ASHBINDER_PRIESTESS',
      causeOfDeath: CAUSE_OF_DEATH.ENEMY_STRIKE, // ignored on victory
    });
    expect(victory).toEqual({
      outcome: RUN_OUTCOMES.VICTORY,
      gameMode: GAME_MODES.SOFTCORE,
      isHardcore: false,
      heroName: 'Alden',
      heroLevel: 1,
      actId: 'act2',
      actNumber: 2,
      actName: 'Act 2: The Crimson Dunes',
      actShortName: 'The Crimson Dunes',
      mode: 'story',
      heat: 0,
      reachedEncounter: 15,
      totalEncounters: 15,
      encounterContext: 'Act 2 · Encounter 15/15',
      peakCombo: 24,
      enemyName: 'The Ashbinder Priestess',
      enemyId: 'A2B2_THE_ASHBINDER_PRIESTESS',
      causeOfDeath: null,
      equippedUpgrades: [
        expect.objectContaining({ slot: 'helm', label: 'Epic Helm' }),
        expect.objectContaining({ slot: 'boots', label: 'Rare Boots' }),
      ],
    });
    expect('levelsGained' in victory).toBe(false);
    expect('xpGained' in victory).toBe(false);

    // 2. Defeat records structured causeOfDeath (with Enemy Strike fallback) and dynamic totalEncounters
    const defeat = buildRunSummary(state, {
      outcome: RUN_OUTCOMES.DEFEAT,
      enemyName: 'Dune Wraith',
      enemyId: 'DUNE_WRAITH',
      causeOfDeath: CAUSE_OF_DEATH.MISSED_TIGHT_PARRY,
    });
    expect(defeat.outcome).toBe(RUN_OUTCOMES.DEFEAT);
    expect(defeat.reachedEncounter).toBe(6);
    expect(defeat.totalEncounters).toBe(15);
    expect(defeat.encounterContext).toBe('Act 2 · Encounter 6/15');
    expect(defeat.causeOfDeath).toBe(CAUSE_OF_DEATH.MISSED_TIGHT_PARRY);
    expect(defeat.enemyName).toBe('Dune Wraith');
    expect(defeat.enemyId).toBe('DUNE_WRAITH');

    const fallbackDefeat = buildRunSummary(state, { outcome: RUN_OUTCOMES.DEFEAT });
    expect(fallbackDefeat.causeOfDeath).toBe(CAUSE_OF_DEATH.ENEMY_STRIKE);

    // 3. Retreat uses shared retreatWithRunSummary staging helper
    const retreated = retreatWithRunSummary({
      ...state,
      parry_tight_active: true,
      followup_active: true,
      disruption: { type: 'shrink' },
      hero: { ...state.hero, isInCombat: true },
    });
    expect(retreated.hero.isInCombat).toBe(false);
    expect(retreated.parry_tight_active).toBe(false);
    expect(retreated.followup_active).toBe(false);
    expect(retreated.disruption).toBeNull();
    expect(retreated.lastRunSummary).toMatchObject({
      outcome: RUN_OUTCOMES.RETREAT,
      actId: 'act2',
      reachedEncounter: 6,
      totalEncounters: 15,
      peakCombo: 24,
      causeOfDeath: null,
      enemyName: null,
      enemyId: null,
    });

    // 4. Act 6 victory reports 25/25 and Act 8 victory reports 30/30
    const act6State = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act6');
    const act6Victory = buildRunSummary(act6State, {
      outcome: RUN_OUTCOMES.VICTORY,
      enemyName: 'The Tyrant King',
      enemyId: 'A6B2_THE_TYRANT_KING',
    });
    expect(act6Victory.reachedEncounter).toBe(25);
    expect(act6Victory.totalEncounters).toBe(25);
    expect(act6Victory.encounterContext).toBe('Act 6 · Encounter 25/25');

    const act8State = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act8');
    const act8Victory = buildRunSummary(act8State, {
      outcome: RUN_OUTCOMES.VICTORY,
      enemyName: 'The Eclipse Avatar',
      enemyId: 'A8B2_THE_ECLIPSE_AVATAR',
    });
    expect(act8Victory.reachedEncounter).toBe(30);
    expect(act8Victory.totalEncounters).toBe(30);
    expect(act8Victory.encounterContext).toBe('Act 8 · Encounter 30/30');

    // Edge fallback when called on empty/unknown act state
    const minimal = buildRunSummary({});
    expect(minimal.outcome).toBe(RUN_OUTCOMES.RETREAT);
    expect(minimal.actId).toBe('act1');
    expect(minimal.reachedEncounter).toBe(1);
    expect(minimal.totalEncounters).toBe(10);
    expect(minimal.equippedUpgrades).toEqual([]);
  });

  it('classifies all enemy-strike causes of death accurately', () => {
    expect(classifyEnemyStrikeCauseOfDeath({ isHeavySwing: true, wasTightParry: true }))
      .toBe(CAUSE_OF_DEATH.UNPARRIED_HEAVY_SLAM);
    expect(classifyEnemyStrikeCauseOfDeath({ isHeavySwing: true, wasTightParry: false }))
      .toBe(CAUSE_OF_DEATH.UNPARRIED_HEAVY_SLAM);
    expect(classifyEnemyStrikeCauseOfDeath({ isHeavySwing: false, wasTightParry: true }))
      .toBe(CAUSE_OF_DEATH.MISSED_TIGHT_PARRY);
    expect(classifyEnemyStrikeCauseOfDeath({ isHeavySwing: false, wasTightParry: false }))
      .toBe(CAUSE_OF_DEATH.MISSED_NORMAL_PARRY);
    expect(classifyEnemyStrikeCauseOfDeath({ isHeavySwing: false, isParryable: false }))
      .toBe(CAUSE_OF_DEATH.ENEMY_STRIKE);
    expect(classifyEnemyStrikeCauseOfDeath()).toBe(CAUSE_OF_DEATH.ENEMY_STRIKE);
  });

  it('blocks mid-run City retreat in Hardcore while allowing Victory returns and Pause state', () => {
    const hcCombat = {
      ...enterAct(createInitialGameState('Grim', GENDER_MALE, CITY_ID, GAME_MODES.HARDCORE), 'act2'),
      active_enemy: createActiveEnemy('DUNE_WRAITH'),
      gauntlet: { actId: 'act2', step: 5, total: 15 },
      attack_combo: 12,
    };
    hcCombat.hero = { ...hcCombat.hero, isInCombat: true, health: 120 };

    expect(canRetreatFromRun(hcCombat)).toBe(false);
    expect(canRetreatFromRun(createInitialGameState('Alden', GENDER_MALE, 'act2', GAME_MODES.SOFTCORE))).toBe(true);

    // retreatWithRunSummary is strictly blocked in Hardcore
    const blockedRetreat = retreatWithRunSummary(hcCombat);
    expect(blockedRetreat).toBe(hcCombat);
    expect(blockedRetreat.lastRunSummary).toBeNull();
    expect(blockedRetreat.hero.isInCombat).toBe(true);

    // Act Boss Victory in Hardcore stages victory summary (not dead) and returns cleanly to CityHub preserving gameMode
    const hcVictory = stageRunSummary(hcCombat, {
      outcome: RUN_OUTCOMES.VICTORY,
      enemyName: 'The Ashbinder Priestess',
      enemyId: 'A2B2_THE_ASHBINDER_PRIESTESS',
    });
    expect(hcVictory.hardcoreDead).toBeUndefined();
    expect(hcVictory.lastRunSummary.isHardcore).toBe(true);
    expect(hcVictory.lastRunSummary.gameMode).toBe(GAME_MODES.HARDCORE);
    const backInCity = returnToCity(hcVictory);
    expect(backInCity.locationId).toBe(CITY_ID);
    expect(backInCity.gameMode).toBe(GAME_MODES.HARDCORE);
    expect(backInCity.lastRunSummary).toBeNull();

    // Pause state toggles declarative combat pause cleanly
    expect(deriveIsCombatPaused()).toBe(false);
    expect(deriveIsCombatPaused({ isPauseOpen: false })).toBe(false);
    expect(deriveIsCombatPaused({ isPauseOpen: true })).toBe(true);
    expect(deriveIsCombatPaused({ isGuideOpen: true })).toBe(true);
    expect(deriveIsCombatPaused({ hasRunSummary: true })).toBe(true);

    // Session initialization prevents refresh-to-City escape on mid-run Hardcore saves while starting paused
    const resumedHc = resolveInitialSessionState({
      heroName: 'Grim',
      gender: GENDER_MALE,
      gameMode: GAME_MODES.HARDCORE,
      savedGameState: hcCombat,
    });
    expect(resumedHc.initialState.locationId).toBe('act2');
    expect(resumedHc.initialState.hero.health).toBe(120);
    expect(resumedHc.startPaused).toBe(true);

    // Hardcore victory or City save returns cleanly to City with startPaused: false
    const resumedHcVictory = resolveInitialSessionState({
      heroName: 'Grim',
      gender: GENDER_MALE,
      gameMode: GAME_MODES.HARDCORE,
      savedGameState: hcVictory,
    });
    expect(resumedHcVictory.initialState.locationId).toBe(CITY_ID);
    expect(resumedHcVictory.startPaused).toBe(false);

    // Softcore mid-run save still returns to City with startPaused: false
    const scMidRun = enterAct(createInitialGameState('Alden', GENDER_MALE, CITY_ID, GAME_MODES.SOFTCORE), 'act2');
    const resumedSc = resolveInitialSessionState({
      heroName: 'Alden',
      gender: GENDER_MALE,
      gameMode: GAME_MODES.SOFTCORE,
      savedGameState: scMidRun,
    });
    expect(resumedSc.initialState.locationId).toBe(CITY_ID);
    expect(resumedSc.startPaused).toBe(false);

    // New Hardcore character starts in Act 1 with hardcore gameMode and startPaused: false
    const freshHc = resolveInitialSessionState({
      heroName: 'Vex',
      gender: GENDER_FEMALE,
      gameMode: GAME_MODES.HARDCORE,
      savedGameState: null,
    });
    expect(freshHc.initialState.gameMode).toBe(GAME_MODES.HARDCORE);
    expect(freshHc.initialState.hero.gender).toBe(GENDER_FEMALE);
    expect(freshHc.initialState.locationId).toBe('act1');
    expect(freshHc.startPaused).toBe(false);
  });
});
