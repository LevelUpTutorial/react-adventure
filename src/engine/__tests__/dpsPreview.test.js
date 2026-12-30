import { describe, it, expect } from 'vitest';
import {
  GENDER_FEMALE,
  GENDER_MALE,
  MIN_ATTACK_SPEED,
  UPGRADE_ATTACK_SPEED,
  UPGRADE_CRIT_CHANCE,
  UPGRADE_CRIT_DAMAGE,
  UPGRADE_DAMAGE,
  UPGRADE_LIMITS,
} from '@/data/constants.js';
import { ID_LIGHTNING } from '@/data/enchantments.js';
import { computeHeroStats, createInitialGameState } from '@/engine/gameStateFactory.js';
import {
  OFFENSIVE_STAT_KEYS,
  computeBasicAttackMetrics,
  computeOffensiveDpsPreviews,
  formatDpsPctDelta,
  formatDpsSummaryValue,
  formatHitDelta,
} from '@/engine/dpsPreview.js';

describe('Basic-Attack Avg Hit & Est. DPS previews', () => {
  it('matches combat.js bonus crit-damage math (non-crit = 1x, crit = 1 + crit_damage/100) and ignores on-hit procs', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE, 'city');
    const heroWithProcs = {
      ...hero,
      sword: {
        itemType: 'Sword',
        itemRarity: 'legendary',
        itemStats: { attack: 45, bonus_damage: 20, attack_speed: 140 },
        affixes: [
          { id: 'COMBO_LIGHTNING', value: 125, label: '3rd hit bolt' },
          { id: 'PARRY_RIPOSTE', value: 75, label: 'Riposte' },
        ],
      },
      ring: {
        itemType: 'Ring',
        itemRarity: 'epic',
        itemStats: { crit_chance: 4, crit_damage: 25 },
        affixes: [],
      },
    };
    const stats = computeHeroStats(heroWithProcs);
    // attack = 5 + 45 = 50, bonus_damage = 20, crit_chance = 26 + 4 = 30%, crit_damage = 175 + 25 = 200%, speed = 1540 - 140 = 1400ms
    const metrics = computeBasicAttackMetrics(stats);
    const expectedCritMult = 1 + 0.3 * (200 / 100); // 1.6
    const expectedAvgHit = 50 * 1.2 * expectedCritMult; // 96
    const expectedDps = expectedAvgHit / 1.4; // 68.5714...

    expect(metrics.critChance).toBeCloseTo(0.3, 6);
    expect(metrics.critMult).toBeCloseTo(expectedCritMult, 6);
    expect(metrics.avgHit).toBeCloseTo(expectedAvgHit, 6);
    expect(metrics.dps).toBeCloseTo(expectedDps, 6);
  });

  it('scales deltas across +1 / +5 / +10 steps, clamps to remaining stat cap, and highlights the single highest +DPS%/pt stat', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE, 'city');

    const step1 = computeOffensiveDpsPreviews(hero, 1);
    const step5 = computeOffensiveDpsPreviews(hero, 5);
    const step10 = computeOffensiveDpsPreviews(hero, 10);

    // At Lv 1 (base Attack 5), +5 Attack doubles damage (+100% DPS for 1 pt) -> Attack is ★ best pick
    expect(step1.bestDpsStatKey).toBe(UPGRADE_DAMAGE);
    expect(step1.byStatKey[UPGRADE_DAMAGE].isBestDps).toBe(true);
    expect(step1.byStatKey[UPGRADE_DAMAGE].deltaDpsPct).toBeCloseTo(100, 4);
    expect(step5.byStatKey[UPGRADE_DAMAGE].deltaDpsPct).toBeCloseTo(500, 4);
    expect(step10.byStatKey[UPGRADE_DAMAGE].deltaDpsPct).toBeCloseTo(1000, 4);

    // Exactly 1 offensive stat receives isBestDps = true
    const starCount = OFFENSIVE_STAT_KEYS.filter((k) => step1.byStatKey[k].isBestDps).length;
    expect(starCount).toBe(1);

    // Cooldown delta scales cleanly and yields 0 Hit delta (only +% DPS)
    expect(step1.byStatKey[UPGRADE_ATTACK_SPEED].deltaHit).toBe(0);
    expect(step1.byStatKey[UPGRADE_ATTACK_SPEED].deltaDpsPct).toBeGreaterThan(0);
    expect(step5.byStatKey[UPGRADE_ATTACK_SPEED].deltaDpsPct).toBeGreaterThan(
      step1.byStatKey[UPGRADE_ATTACK_SPEED].deltaDpsPct,
    );

    // Near cap: if Crit Chance has only 2 upgrades left, step +10 simulates only effectiveStep = 2
    const nearCritCap = {
      ...hero,
      upgradeCounts: {
        ...hero.upgradeCounts,
        [UPGRADE_CRIT_CHANCE]: UPGRADE_LIMITS[UPGRADE_CRIT_CHANCE] - 2,
      },
    };
    const cappedPreview = computeOffensiveDpsPreviews(nearCritCap, 10);
    expect(cappedPreview.byStatKey[UPGRADE_CRIT_CHANCE].effectiveStep).toBe(2);
    expect(cappedPreview.byStatKey[UPGRADE_CRIT_CHANCE].isMaxed).toBe(false);
  });

  it('shifts ★ best-DPS marker dynamically to Cooldown/Crit when Attack is already heavily invested and reflects Crit overflow 1:1', () => {
    const { hero } = createInitialGameState('Lyra', GENDER_FEMALE, 'city');
    const highAttackHero = {
      ...hero,
      upgradeCounts: {
        ...hero.upgradeCounts,
        [UPGRADE_DAMAGE]: 100, // attack = 505 -> +5 Attack is < 1% DPS, while Cooldown/Crit yield > 1.5% DPS
      },
    };
    const preview = computeOffensiveDpsPreviews(highAttackHero, 1);
    expect(preview.bestDpsStatKey).not.toBe(UPGRADE_DAMAGE);
    expect(preview.byStatKey[preview.bestDpsStatKey].isBestDps).toBe(true);

    // At 100% Crit Chance with room left under UPGRADE_LIMITS (42), Crit Chance overflows 1:1 into Crit Damage!
    const overflowHero = {
      ...hero,
      upgradeCounts: {
        ...hero.upgradeCounts,
        [UPGRADE_DAMAGE]: 20,
        [UPGRADE_CRIT_CHANCE]: 40, // 22 + 80 = 102% -> already overflowing
      },
    };
    const overflowPreview = computeOffensiveDpsPreviews(overflowHero, 1);
    expect(overflowPreview.byStatKey[UPGRADE_CRIT_CHANCE].isMaxed).toBe(false);
    expect(overflowPreview.byStatKey[UPGRADE_CRIT_CHANCE].deltaHit).toBeGreaterThan(0);
    expect(overflowPreview.byStatKey[UPGRADE_CRIT_CHANCE].deltaDpsPct).toBeGreaterThan(0);
  });

  it('marks maxed stats and MIN_ATTACK_SPEED floor cleanly without awarding ★ to capped stats', () => {
    const { hero } = createInitialGameState('Lyra', GENDER_FEMALE, 'city');
    const maxedHero = {
      ...hero,
      current_enchantment: ID_LIGHTNING,
      sword: { itemType: 'Sword', itemRarity: 'perfectLegendary', itemStats: { attack: 100, bonus_damage: 25, attack_speed: 250 } },
      upgradeCounts: {
        ...hero.upgradeCounts,
        [UPGRADE_DAMAGE]: UPGRADE_LIMITS[UPGRADE_DAMAGE],
        [UPGRADE_CRIT_CHANCE]: UPGRADE_LIMITS[UPGRADE_CRIT_CHANCE],
        [UPGRADE_CRIT_DAMAGE]: UPGRADE_LIMITS[UPGRADE_CRIT_DAMAGE],
        [UPGRADE_ATTACK_SPEED]: UPGRADE_LIMITS[UPGRADE_ATTACK_SPEED],
      },
    };
    const allMaxed = computeOffensiveDpsPreviews(maxedHero, 5);
    expect(allMaxed.bestDpsStatKey).toBeNull();
    for (const key of OFFENSIVE_STAT_KEYS) {
      expect(allMaxed.byStatKey[key].isMaxed).toBe(true);
      expect(allMaxed.byStatKey[key].isBestDps).toBe(false);
    }

    // Cooldown hitting MIN_ATTACK_SPEED before upgrade limit is flagged isEffectiveCap
    const minCdHero = {
      ...hero,
      current_enchantment: ID_LIGHTNING,
      sword: { itemType: 'Sword', itemRarity: 'perfectLegendary', itemStats: { attack: 50, bonus_damage: 0, attack_speed: 800 } },
      upgradeCounts: {
        ...hero.upgradeCounts,
        [UPGRADE_ATTACK_SPEED]: 0,
      },
    };
    expect(computeHeroStats(minCdHero).attack_speed).toBe(MIN_ATTACK_SPEED);
    const minCdPreview = computeOffensiveDpsPreviews(minCdHero, 1);
    expect(minCdPreview.byStatKey[UPGRADE_ATTACK_SPEED].isEffectiveCap).toBe(true);
    expect(minCdPreview.byStatKey[UPGRADE_ATTACK_SPEED].deltaDpsPct).toBe(0);
  });

  it('formats DPS summary values, Hit deltas, and tiny percentages cleanly', () => {
    expect(formatDpsSummaryValue(7.275)).toBe('7.3');
    expect(formatDpsSummaryValue(1425.4)).toBe('1,425');
    expect(formatHitDelta(0.24)).toBe('0.2');
    expect(formatHitDelta(145.6)).toBe('146');
    expect(formatDpsPctDelta(0.02)).toBe('<0.1');
    expect(formatDpsPctDelta(2.44)).toBe('2.4');
    expect(formatDpsPctDelta(0)).toBe('0.0');
  });
});
