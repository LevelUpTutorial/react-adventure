import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  AMULET_STAT_RANGES,
  ARMOR_STAT_RANGES,
  BOOTS_STAT_RANGES,
  HELM_STAT_RANGES,
  RING_STAT_RANGES,
  SWORD_STAT_RANGES,
} from '@/data/items.js';
import { RARITY_AFFIX_COUNT } from '@/data/affixes.js';
import { GENDER_MALE } from '@/data/constants.js';
import { createInitialGameState } from '@/engine/gameStateFactory.js';
import { equipItemOnHero, rollEnemyLoot } from '@/engine/loot.js';

describe('rollEnemyLoot', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns null loot and preserves pity when enemyLevel is below 1', () => {
    const result = rollEnemyLoot(0, { item: 3, legendary: 2 });
    expect(result).toEqual({
      loot: null,
      nextPity: { item: 3, legendary: 2 },
    });
  });

  it('increments item pity when drop roll misses', () => {
    Math.random.mockReturnValue(0.99);
    const result = rollEnemyLoot(1, { item: 0, legendary: 0 });
    expect(result).toEqual({
      loot: null,
      nextPity: { item: 1, legendary: 0 },
    });
  });

  it('guarantees drop when item pity reaches 10 even if random would miss', () => {
    // No drop roll executed when itemPity >= 10
    Math.random.mockReturnValue(0);
    const result = rollEnemyLoot(1, { item: 10, legendary: 0 });
    expect(result.loot).not.toBeNull();
    expect(result.nextPity.item).toBe(0);
  });

  it('uses default pity object when omitted', () => {
    Math.random.mockReturnValue(0.99);
    const result = rollEnemyLoot(10);
    expect(result).toEqual({
      loot: null,
      nextPity: { item: 1, legendary: 0 },
    });
  });

  it('rolls all 6 item types with accurate stat ranges, descriptions, and subRarity', () => {
    // ITEM_TYPE_CHANCES cumulative: Sword <= 0.18, Helm <= 0.32, Boots <= 0.50,
    // Armor <= 0.71, Amulet <= 0.86, Ring <= 1.0
    const cases = [
      {
        typeRoll: 0.05,
        expectedType: 'Sword',
        rarity: 'common',
        rarityRoll: 0.1,
        level: 1,
        statRolls: [0.0, 0.5, 1.0],
        check: (loot) => {
          const r = SWORD_STAT_RANGES.common;
          expect(loot.itemStats).toEqual({
            attack: r.attack.min,
            bonus_damage: 1,
            attack_speed: r.attack_speed.max,
          });
          expect(loot.subRarity).toBe('low');
          expect(loot.statDescriptions).toHaveLength(3);
          expect(loot.statDescriptions[0]).toBe('Attack 5 [5–10]');
          expect(loot.statDescriptions[1]).toBe('Bonus Damage 1% [0%–2%]');
          expect(loot.statDescriptions[2]).toBe('Cooldown -20ms [0–20ms]');
        },
      },
      {
        typeRoll: 0.25,
        expectedType: 'Helm',
        rarity: 'uncommon',
        rarityRoll: 0.95,
        level: 1,
        statRolls: [0.8],
        check: (loot) => {
          const r = HELM_STAT_RANGES.uncommon;
          expect(loot.itemStats.damage_reduction).toBe(4.4);
          expect(loot.subRarity).toBe('high');
          expect(loot.statDescriptions).toEqual([`Damage Reduction 4.4% [${r.min}%–${r.max}%]`]);
        },
      },
      {
        typeRoll: 0.4,
        expectedType: 'Boots',
        rarity: 'rare',
        rarityRoll: 0.99,
        level: 11,
        statRolls: [0.5],
        check: (loot) => {
          const r = BOOTS_STAT_RANGES.rare;
          expect(loot.itemStats.evade_chance).toBe(5.5);
          expect(loot.subRarity).toBe('high');
          expect(loot.statDescriptions).toEqual([`Parry Agility 5.5% [${r.min}%–${r.max}%]`]);
        },
      },
      {
        typeRoll: 0.6,
        expectedType: 'Armor',
        rarity: 'epic',
        rarityRoll: 0.98,
        level: 31,
        statRolls: [0.0],
        check: (loot) => {
          const r = ARMOR_STAT_RANGES.epic;
          expect(loot.itemStats.damage_reduction).toBe(r.min);
          expect(loot.subRarity).toBe('low');
          expect(loot.statDescriptions).toEqual([`Damage Reduction ${r.min}% [${r.min}%–${r.max}%]`]);
        },
      },
      {
        typeRoll: 0.8,
        expectedType: 'Amulet',
        rarity: 'legendary',
        rarityRoll: 0.98,
        level: 41,
        statRolls: [0.5, 0.5],
        check: (loot) => {
          const r = AMULET_STAT_RANGES.legendary;
          expect(loot.itemStats).toEqual({ bonus_damage: 18, damage_reduction: 8 });
          expect(loot.subRarity).toBe('high');
          expect(loot.statDescriptions).toEqual([
            `Bonus Damage 18% [${r.bonus_damage.min}%–${r.bonus_damage.max}%]`,
            `Damage Reduction 8% [${r.damage_reduction.min}%–${r.damage_reduction.max}%]`,
          ]);
        },
      },
      {
        typeRoll: 0.95,
        expectedType: 'Ring',
        rarity: 'perfectLegendary',
        rarityRoll: 0.995,
        level: 61,
        statRolls: [0.0, 0.0],
        check: (loot) => {
          const r = RING_STAT_RANGES.perfectLegendary;
          expect(loot.itemStats).toEqual({ crit_chance: 10, crit_damage: 49 });
          expect(loot.subRarity).toBe('high');
          expect(loot.statDescriptions).toEqual([
            `Crit Chance 10% [${r.crit_chance.min}%–${r.crit_chance.max}%]`,
            `Crit Damage 49% [${r.crit_damage.min}%–${r.crit_damage.max}%]`,
          ]);
        },
      },
    ];

    for (const c of cases) {
      const sequence = [0.01, c.typeRoll, c.rarityRoll, ...c.statRolls];
      let idx = 0;
      Math.random.mockImplementation(() => (idx < sequence.length ? sequence[idx++] : 0.5));

      const { loot } = rollEnemyLoot(c.level, { item: 0, legendary: 0 });
      expect(loot.itemType).toBe(c.expectedType);
      expect(loot.itemRarity).toBe(c.rarity);
      expect(loot.affixes).toHaveLength(RARITY_AFFIX_COUNT[c.rarity]);
      c.check(loot);
    }
  });

  it('tracks legendary pity whenever the active drop tier includes legendary drops (level 41+)', () => {
    // enemyLevel 40 (tier minLevel 31, no legendary): non-legendary roll does not increment legendary pity
    Math.random
      .mockReturnValueOnce(0.01) // drop succeeds
      .mockReturnValueOnce(0.05) // Sword
      .mockReturnValueOnce(0.1) // uncommon
      .mockReturnValue(0.5);
    const lv40 = rollEnemyLoot(40, { item: 0, legendary: 2 });
    expect(lv40.loot.itemRarity).toBe('uncommon');
    expect(lv40.nextPity.legendary).toBe(2);

    // enemyLevel 41 (tier minLevel 41, legendary: 0.05): non-legendary increments legendary pity
    Math.random
      .mockReturnValueOnce(0.01)
      .mockReturnValueOnce(0.05)
      .mockReturnValueOnce(0.1)
      .mockReturnValue(0.5);
    const lv41Inc = rollEnemyLoot(41, { item: 0, legendary: 2 });
    expect(lv41Inc.loot.itemRarity).toBe('rare');
    expect(lv41Inc.nextPity.legendary).toBe(3);

    // enemyLevel 41 with legendary pity >= 5 forces legendary and resets to 0
    Math.random
      .mockReturnValueOnce(0.01)
      .mockReturnValueOnce(0.05)
      .mockReturnValueOnce(0.1)
      .mockReturnValue(0.5);
    const lv41Forced = rollEnemyLoot(41, { item: 0, legendary: 5 });
    expect(lv41Forced.loot.itemRarity).toBe('legendary');
    expect(lv41Forced.nextPity.legendary).toBe(0);

    // enemyLevel 51 with natural legendary resets pity to 0
    Math.random
      .mockReturnValueOnce(0.01)
      .mockReturnValueOnce(0.05)
      .mockReturnValueOnce(0.95)
      .mockReturnValue(0.5);
    const lv51Natural = rollEnemyLoot(51, { item: 0, legendary: 4 });
    expect(lv51Natural.loot.itemRarity).toBe('legendary');
    expect(lv51Natural.nextPity.legendary).toBe(0);
  });

  it('respects trimmed Rare+ DROP_CHANCES boundaries across mid and endgame tiers', () => {
    // Level 31+ tier: dropRate 0.25, uncommon 0.64 / rare 0.32 / epic 0.04
    Math.random
      .mockReturnValueOnce(0.1) // drop succeeds
      .mockReturnValueOnce(0.05) // Sword
      .mockReturnValueOnce(0.60) // uncommon (<= 0.64; previously would have been rare)
      .mockReturnValue(0.5);
    const lv31Uncommon = rollEnemyLoot(31, { item: 0, legendary: 0 });
    expect(lv31Uncommon.loot.itemRarity).toBe('uncommon');

    // Level 41+ tier: dropRate trimmed from 0.30 -> 0.24
    Math.random.mockReturnValue(0.26);
    const lv41Miss = rollEnemyLoot(41, { item: 0, legendary: 0 });
    expect(lv41Miss.loot).toBeNull();
    expect(lv41Miss.nextPity.item).toBe(1);

    // Level 61+ tier: dropRate trimmed from 0.35 -> 0.28
    Math.random.mockReturnValue(0.30);
    const lv61Miss = rollEnemyLoot(61, { item: 0, legendary: 0 });
    expect(lv61Miss.loot).toBeNull();
    expect(lv61Miss.nextPity.item).toBe(1);
  });

  it('handles weighted fallback when Math.random returns 1', () => {
    // itemPity >= 10 bypasses drop roll; pickWeightedKey falls through to last entry
    Math.random.mockReturnValue(1);
    const { loot } = rollEnemyLoot(21, { item: 10, legendary: 0 });
    expect(loot.itemType).toBe('Ring');
    expect(loot.itemRarity).toBe('rare');
  });

  it('treats missing numeric fields on pity safely', () => {
    Math.random
      .mockReturnValueOnce(0.01)
      .mockReturnValueOnce(0.05)
      .mockReturnValueOnce(0.1)
      .mockReturnValue(0.5);
    const { loot, nextPity } = rollEnemyLoot(61, {});
    expect(loot.itemRarity).toBe('rare');
    expect(nextPity).toEqual({ item: 0, legendary: 1 });
  });
});

describe('equipItemOnHero', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('equips items in each valid slot without mutating the original hero', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const items = [
      { itemType: 'Helm', itemRarity: 'rare', itemStats: { damage_reduction: 8 }, affixes: [] },
      { itemType: 'Armor', itemRarity: 'epic', itemStats: { damage_reduction: 30 }, affixes: [] },
      { itemType: 'Boots', itemRarity: 'uncommon', itemStats: { evade_chance: 3 }, affixes: [] },
      { itemType: 'Amulet', itemRarity: 'rare', itemStats: { bonus_damage: 7, damage_reduction: 3 }, affixes: [] },
      { itemType: 'Ring', itemRarity: 'epic', itemStats: { crit_chance: 5, crit_damage: 30 }, affixes: [] },
      { itemType: 'Sword', itemRarity: 'legendary', itemStats: { attack: 80, bonus_damage: 20, attack_speed: 150 }, affixes: [] },
    ];

    let current = hero;
    for (const item of items) {
      const prev = current;
      current = equipItemOnHero(current, item);
      expect(current).not.toBe(prev);
      expect(current[item.itemType.toLowerCase()]).toBe(item);
      expect(prev[item.itemType.toLowerCase()]).not.toBe(item);
    }

    expect(current.attack_cooldown).toBe(1390); // 1540 - 150
    expect(current.health).toBe(416);
  });

  it('clamps attack_cooldown and health to newly computed stats', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const overCappedHero = { ...hero, health: 999, attack_cooldown: 2000 };
    const sword = {
      itemType: 'Sword',
      itemRarity: 'rare',
      itemStats: { attack: 20, bonus_damage: 5, attack_speed: 60 },
      affixes: [],
    };
    const updated = equipItemOnHero(overCappedHero, sword);
    expect(updated.attack_cooldown).toBe(1480); // 1540 - 60
    expect(updated.health).toBe(416);
  });

  it('logs an error and returns the original hero on unknown item type', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { hero } = createInitialGameState('Alden', GENDER_MALE);

    expect(equipItemOnHero(hero, { itemType: 'Shield' })).toBe(hero);
    expect(equipItemOnHero(hero, null)).toBe(hero);
    expect(errSpy).toHaveBeenCalledTimes(2);
  });
});
