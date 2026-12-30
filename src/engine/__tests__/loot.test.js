import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  AMULET_STAT_RANGES,
  ARMOR_STAT_RANGES,
  BOOTS_STAT_RANGES,
  DROP_CHANCES,
  HELM_STAT_RANGES,
  RING_STAT_RANGES,
  SWORD_STAT_RANGES,
} from '@/data/items.js';
import { RARITY_AFFIX_COUNT } from '@/data/affixes.js';
import {
  COMMON_SALVAGE_ESSENCE,
  EPIC_SALVAGE_ESSENCE,
  GENDER_MALE,
  LEGENDARY_SALVAGE_ESSENCE,
  NORMAL_REFORGE_ESSENCE_COST,
  PERFECT_LEGENDARY_AFFIX_COUNT,
  PERFECT_LEGENDARY_SALVAGE_ESSENCE,
  RARE_SALVAGE_ESSENCE,
  REFORGE_ESSENCE_COST,
  UNCOMMON_SALVAGE_ESSENCE,
} from '@/data/constants.js';
import { isLootUpgrade } from '@/engine/chestReveal.js';
import { createInitialGameState } from '@/engine/gameStateFactory.js';
import {
  canReforgeLootItem,
  equipItemOnHero,
  generateLootItem,
  getItemLegendarySalvageEssence,
  getItemNormalSalvageEssence,
  getItemSalvageEssence,
  getItemSalvageReward,
  getNormalReforgeRarityChances,
  getReforgeCostForRarity,
  getReforgeCurrencyForRarity,
  getReforgeDropLevel,
  getReforgePerfectLegendaryChance,
  isLegendaryReforgeRarity,
  isNormalReforgeRarity,
  isReforgeableRarity,
  normalizeLegendaryEssence,
  normalizeNormalEssence,
  reforgeLootItem,
  resolveEquipLoot,
  resolveKeepLoot,
  rollEnemyLoot,
} from '@/engine/loot.js';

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

  it('rolls all 6 item types with accurate stat ranges, descriptions, subRarity, and unique affixes (3 on Perfect Legendary)', () => {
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
      expect(new Set(loot.affixes.map((a) => a.id)).size).toBe(loot.affixes.length);
      if (c.rarity === 'perfectLegendary') {
        expect(loot.affixes).toHaveLength(PERFECT_LEGENDARY_AFFIX_COUNT);
        expect(loot.affixes).toHaveLength(3);
      }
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

describe('Normal & Legendary Essence salvage & Same-Slot Reforge', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('computes separated Normal (+1/+2/+3/+4) and Legendary (+1/+3) salvage rewards and reforge metadata across all rarities', () => {
    expect(COMMON_SALVAGE_ESSENCE).toBe(1);
    expect(UNCOMMON_SALVAGE_ESSENCE).toBe(2);
    expect(RARE_SALVAGE_ESSENCE).toBe(3);
    expect(EPIC_SALVAGE_ESSENCE).toBe(4);
    expect(NORMAL_REFORGE_ESSENCE_COST).toBe(20);
    expect(LEGENDARY_SALVAGE_ESSENCE).toBe(1);
    expect(PERFECT_LEGENDARY_SALVAGE_ESSENCE).toBe(3);
    expect(REFORGE_ESSENCE_COST).toBe(5);

    expect(getItemSalvageReward(null)).toEqual({
      essenceType: null,
      amount: 0,
      normalEssence: 0,
      legendaryEssence: 0,
    });
    expect(getItemSalvageReward({})).toEqual({
      essenceType: null,
      amount: 0,
      normalEssence: 0,
      legendaryEssence: 0,
    });
    expect(getItemSalvageReward({ itemRarity: 'common' })).toEqual({
      essenceType: 'normal',
      amount: 1,
      normalEssence: 1,
      legendaryEssence: 0,
    });
    expect(getItemSalvageReward({ itemRarity: 'uncommon' })).toEqual({
      essenceType: 'normal',
      amount: 2,
      normalEssence: 2,
      legendaryEssence: 0,
    });
    expect(getItemSalvageReward({ itemRarity: 'rare' })).toEqual({
      essenceType: 'normal',
      amount: 3,
      normalEssence: 3,
      legendaryEssence: 0,
    });
    expect(getItemSalvageReward({ itemRarity: 'epic' })).toEqual({
      essenceType: 'normal',
      amount: 4,
      normalEssence: 4,
      legendaryEssence: 0,
    });
    expect(getItemSalvageReward({ itemRarity: 'legendary' })).toEqual({
      essenceType: 'legendary',
      amount: 1,
      normalEssence: 0,
      legendaryEssence: 1,
    });
    expect(getItemSalvageReward({ itemRarity: 'perfectLegendary' })).toEqual({
      essenceType: 'legendary',
      amount: 3,
      normalEssence: 0,
      legendaryEssence: 3,
    });

    expect(getItemNormalSalvageEssence({ itemRarity: 'common' })).toBe(1);
    expect(getItemNormalSalvageEssence({ itemRarity: 'uncommon' })).toBe(2);
    expect(getItemNormalSalvageEssence({ itemRarity: 'rare' })).toBe(3);
    expect(getItemNormalSalvageEssence({ itemRarity: 'epic' })).toBe(4);
    expect(getItemNormalSalvageEssence({ itemRarity: 'legendary' })).toBe(0);
    expect(getItemNormalSalvageEssence({ itemRarity: 'perfectLegendary' })).toBe(0);

    expect(getItemLegendarySalvageEssence({ itemRarity: 'common' })).toBe(0);
    expect(getItemLegendarySalvageEssence({ itemRarity: 'epic' })).toBe(0);
    expect(getItemLegendarySalvageEssence({ itemRarity: 'legendary' })).toBe(1);
    expect(getItemLegendarySalvageEssence({ itemRarity: 'perfectLegendary' })).toBe(3);

    expect(getItemSalvageEssence(null)).toBe(0);
    expect(getItemSalvageEssence({ itemRarity: 'common' })).toBe(1);
    expect(getItemSalvageEssence({ itemRarity: 'uncommon' })).toBe(2);
    expect(getItemSalvageEssence({ itemRarity: 'rare' })).toBe(3);
    expect(getItemSalvageEssence({ itemRarity: 'epic' })).toBe(4);
    expect(getItemSalvageEssence({ itemRarity: 'legendary' })).toBe(1);
    expect(getItemSalvageEssence({ itemRarity: 'perfectLegendary' })).toBe(3);

    expect(normalizeNormalEssence(undefined)).toBe(0);
    expect(normalizeNormalEssence(-5)).toBe(0);
    expect(normalizeNormalEssence(Number.NaN)).toBe(0);
    expect(normalizeNormalEssence(23.8)).toBe(23);
    expect(normalizeLegendaryEssence(undefined)).toBe(0);
    expect(normalizeLegendaryEssence(-4)).toBe(0);
    expect(normalizeLegendaryEssence(Number.NaN)).toBe(0);
    expect(normalizeLegendaryEssence(7.9)).toBe(7);

    expect(isNormalReforgeRarity('common')).toBe(true);
    expect(isNormalReforgeRarity('uncommon')).toBe(true);
    expect(isNormalReforgeRarity('rare')).toBe(true);
    expect(isNormalReforgeRarity('epic')).toBe(true);
    expect(isNormalReforgeRarity('legendary')).toBe(false);
    expect(isNormalReforgeRarity('perfectLegendary')).toBe(false);

    expect(isLegendaryReforgeRarity('epic')).toBe(false);
    expect(isLegendaryReforgeRarity('legendary')).toBe(true);
    expect(isLegendaryReforgeRarity('perfectLegendary')).toBe(true);

    expect(isReforgeableRarity('common')).toBe(true);
    expect(isReforgeableRarity('uncommon')).toBe(true);
    expect(isReforgeableRarity('rare')).toBe(true);
    expect(isReforgeableRarity('epic')).toBe(true);
    expect(isReforgeableRarity('legendary')).toBe(true);
    expect(isReforgeableRarity('perfectLegendary')).toBe(true);
    expect(isReforgeableRarity('mythic')).toBe(false);

    expect(getReforgeCurrencyForRarity('common')).toBe('normal');
    expect(getReforgeCurrencyForRarity('epic')).toBe('normal');
    expect(getReforgeCurrencyForRarity('legendary')).toBe('legendary');
    expect(getReforgeCurrencyForRarity('perfectLegendary')).toBe('legendary');
    expect(getReforgeCurrencyForRarity('unknown')).toBeNull();

    expect(getReforgeCostForRarity('common')).toBe(NORMAL_REFORGE_ESSENCE_COST);
    expect(getReforgeCostForRarity('epic')).toBe(NORMAL_REFORGE_ESSENCE_COST);
    expect(getReforgeCostForRarity('legendary')).toBe(REFORGE_ESSENCE_COST);
    expect(getReforgeCostForRarity('perfectLegendary')).toBe(REFORGE_ESSENCE_COST);
    expect(getReforgeCostForRarity('unknown')).toBe(0);
  });

  it('resolveKeepLoot awards Normal Essence (+1/+2/+3/+4) for Common–Epic and Legendary Essence (+1/+3) for Legendary+ without cross-contamination', () => {
    const base = createInitialGameState('Alden', GENDER_MALE, 'act8');
    expect(base.normalEssence).toBe(0);
    expect(base.legendaryEssence).toBe(0);

    const kCommon = resolveKeepLoot(base, generateLootItem('Sword', 'common'));
    expect(kCommon.essenceGained).toBe(1);
    expect(kCommon.essenceType).toBe('normal');
    expect(kCommon.normalEssenceGained).toBe(1);
    expect(kCommon.legendaryEssenceGained).toBe(0);
    expect(kCommon.nextState.normalEssence).toBe(1);
    expect(kCommon.nextState.legendaryEssence).toBe(0);

    const kUncommon = resolveKeepLoot(kCommon.nextState, generateLootItem('Helm', 'uncommon'));
    expect(kUncommon.essenceGained).toBe(2);
    expect(kUncommon.essenceType).toBe('normal');
    expect(kUncommon.nextState.normalEssence).toBe(3);
    expect(kUncommon.nextState.legendaryEssence).toBe(0);

    const kRare = resolveKeepLoot(kUncommon.nextState, generateLootItem('Boots', 'rare'));
    expect(kRare.essenceGained).toBe(3);
    expect(kRare.essenceType).toBe('normal');
    expect(kRare.nextState.normalEssence).toBe(6);
    expect(kRare.nextState.legendaryEssence).toBe(0);

    const kEpic = resolveKeepLoot(kRare.nextState, generateLootItem('Armor', 'epic'));
    expect(kEpic.essenceGained).toBe(4);
    expect(kEpic.essenceType).toBe('normal');
    expect(kEpic.nextState.normalEssence).toBe(10);
    expect(kEpic.nextState.legendaryEssence).toBe(0);

    const kLeg = resolveKeepLoot(kEpic.nextState, generateLootItem('Sword', 'legendary'));
    expect(kLeg.essenceGained).toBe(1);
    expect(kLeg.essenceType).toBe('legendary');
    expect(kLeg.normalEssenceGained).toBe(0);
    expect(kLeg.legendaryEssenceGained).toBe(1);
    expect(kLeg.nextState.normalEssence).toBe(10);
    expect(kLeg.nextState.legendaryEssence).toBe(1);

    const kPerfect = resolveKeepLoot(kLeg.nextState, generateLootItem('Ring', 'perfectLegendary'));
    expect(kPerfect.essenceGained).toBe(3);
    expect(kPerfect.essenceType).toBe('legendary');
    expect(kPerfect.nextState.normalEssence).toBe(10);
    expect(kPerfect.nextState.legendaryEssence).toBe(4);

    expect(resolveKeepLoot(null, generateLootItem('Ring', 'perfectLegendary'))).toEqual({
      nextState: null,
      essenceGained: 0,
      essenceType: null,
      normalEssenceGained: 0,
      legendaryEssenceGained: 0,
    });
  });

  it('resolveEquipLoot awards Normal Essence (+1/+2/+3/+4) or Legendary Essence (+1/+3) based on the replaced equipped item', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const base = createInitialGameState('Alden', GENDER_MALE, 'act8');

    // Starter Sword is Common -> replacing it with Uncommon awards +1 Normal Essence
    const uncommonSword = generateLootItem('Sword', 'uncommon');
    const equip1 = resolveEquipLoot(base, uncommonSword);
    expect(equip1.equipped).toBe(true);
    expect(equip1.essenceGained).toBe(1);
    expect(equip1.essenceType).toBe('normal');
    expect(equip1.nextState.normalEssence).toBe(1);
    expect(equip1.nextState.legendaryEssence).toBe(0);
    expect(equip1.nextState.hero.sword).toBe(uncommonSword);

    // Replace Uncommon with Rare -> +2 Normal Essence (total 3)
    const rareSword = generateLootItem('Sword', 'rare');
    const equip2 = resolveEquipLoot(equip1.nextState, rareSword);
    expect(equip2.essenceGained).toBe(2);
    expect(equip2.essenceType).toBe('normal');
    expect(equip2.nextState.normalEssence).toBe(3);
    expect(equip2.nextState.legendaryEssence).toBe(0);

    // Replace Rare with Epic -> +3 Normal Essence (total 6)
    const epicSword = generateLootItem('Sword', 'epic');
    const equip3 = resolveEquipLoot(equip2.nextState, epicSword);
    expect(equip3.essenceGained).toBe(3);
    expect(equip3.essenceType).toBe('normal');
    expect(equip3.nextState.normalEssence).toBe(6);
    expect(equip3.nextState.legendaryEssence).toBe(0);

    // Replace Epic with Legendary -> +4 Normal Essence (total 10), 0 Legendary Essence
    const legSword = generateLootItem('Sword', 'legendary');
    const equip4 = resolveEquipLoot(equip3.nextState, legSword);
    expect(equip4.essenceGained).toBe(4);
    expect(equip4.essenceType).toBe('normal');
    expect(equip4.nextState.normalEssence).toBe(10);
    expect(equip4.nextState.legendaryEssence).toBe(0);

    // Replace Legendary with Perfect Legendary -> +1 Legendary Essence, Normal unchanged
    const perfectSword = generateLootItem('Sword', 'perfectLegendary');
    const equip5 = resolveEquipLoot(equip4.nextState, perfectSword);
    expect(equip5.essenceGained).toBe(1);
    expect(equip5.essenceType).toBe('legendary');
    expect(equip5.nextState.normalEssence).toBe(10);
    expect(equip5.nextState.legendaryEssence).toBe(1);

    // Replace Perfect Legendary with another Sword -> +3 Legendary Essence (total 4)
    const replacementSword = generateLootItem('Sword', 'legendary');
    const equip6 = resolveEquipLoot(equip5.nextState, replacementSword);
    expect(equip6.essenceGained).toBe(3);
    expect(equip6.essenceType).toBe('legendary');
    expect(equip6.nextState.normalEssence).toBe(10);
    expect(equip6.nextState.legendaryEssence).toBe(4);

    // Invalid item / missing state handled safely
    expect(resolveEquipLoot(null, legSword)).toEqual({
      nextState: null,
      essenceGained: 0,
      essenceType: null,
      normalEssenceGained: 0,
      legendaryEssenceGained: 0,
      equipped: false,
    });
    expect(resolveEquipLoot(base, { itemType: 'UnknownSlot', itemRarity: 'legendary' })).toEqual({
      nextState: base,
      essenceGained: 0,
      essenceType: null,
      normalEssenceGained: 0,
      legendaryEssenceGained: 0,
      equipped: false,
    });
    expect(errSpy).toHaveBeenCalledTimes(1);
  });

  it('derives the exact conditional Perfect Legendary Reforge chance dynamically from DROP_CHANCES', () => {
    const expectedTier = DROP_CHANCES.find((entry) => (entry.rarity?.perfectLegendary || 0) > 0);
    const expectedRate = expectedTier.rarity.perfectLegendary
      / (expectedTier.rarity.legendary + expectedTier.rarity.perfectLegendary);

    expect(getReforgePerfectLegendaryChance()).toBeCloseTo(expectedRate, 10);
    expect(getReforgePerfectLegendaryChance()).toBeCloseTo(0.02 / 0.22, 10);

    // Custom drop table verifies zero hardcoding
    expect(
      getReforgePerfectLegendaryChance([
        { minLevel: 61, dropRate: 0.3, rarity: { legendary: 0.15, perfectLegendary: 0.05 } },
      ]),
    ).toBeCloseTo(0.25, 10);
    expect(getReforgePerfectLegendaryChance([{ minLevel: 1, dropRate: 0.1, rarity: { common: 1 } }])).toBe(0);
    expect(getReforgePerfectLegendaryChance([])).toBe(0);
  });

  it('derives Normal Reforge relative probabilities from DROP_CHANCES sliced to [currentRarity .. epic] with safe zero-weight fallback', () => {
    // Lv 35 tier: { uncommon: 0.64, rare: 0.32, epic: 0.04 }
    const lv35Uncommon = getNormalReforgeRarityChances('uncommon', 35);
    expect(Object.keys(lv35Uncommon)).toEqual(['uncommon', 'rare', 'epic']);
    expect(lv35Uncommon.uncommon).toBeCloseTo(0.64, 10);
    expect(lv35Uncommon.rare).toBeCloseTo(0.32, 10);
    expect(lv35Uncommon.epic).toBeCloseTo(0.04, 10);

    const lv35Rare = getNormalReforgeRarityChances('rare', 35);
    expect(Object.keys(lv35Rare)).toEqual(['rare', 'epic']);
    expect(lv35Rare.rare).toBeCloseTo(0.32 / 0.36, 10);
    expect(lv35Rare.epic).toBeCloseTo(0.04 / 0.36, 10);

    // Lv 65 tier: { rare: 0.10, epic: 0.68, legendary: 0.20, perfectLegendary: 0.02 } -> NEVER includes legendary/perfectLegendary
    const lv65Rare = getNormalReforgeRarityChances('rare', 65);
    expect(Object.keys(lv65Rare)).toEqual(['rare', 'epic']);
    expect(lv65Rare.rare).toBeCloseTo(0.10 / 0.78, 10);
    expect(lv65Rare.epic).toBeCloseTo(0.68 / 0.78, 10);
    expect(lv65Rare.legendary).toBeUndefined();
    expect(lv65Rare.perfectLegendary).toBeUndefined();

    // Epic always stays strictly Epic regardless of level or table
    expect(getNormalReforgeRarityChances('epic', 65)).toEqual({ epic: 1 });
    expect(getNormalReforgeRarityChances('epic', 1)).toEqual({ epic: 1 });

    // Safe zero-weight fallbacks return { [currentRarity]: 1 }
    // Rare at Lv 1 tier (only common/uncommon weights) -> zero weight in [rare..epic] -> fallback to rare
    expect(getNormalReforgeRarityChances('rare', 1)).toEqual({ rare: 1 });
    // Empty dropChances or table with only legendary weights -> fallback to currentRarity
    expect(getNormalReforgeRarityChances('uncommon', 65, [])).toEqual({ uncommon: 1 });
    expect(
      getNormalReforgeRarityChances('rare', 65, [
        { minLevel: 61, dropRate: 0.3, rarity: { legendary: 0.9, perfectLegendary: 0.1 } },
      ]),
    ).toEqual({ rare: 1 });
    expect(getNormalReforgeRarityChances('legendary', 65)).toEqual({});

    // Drop level resolution priority: explicit enemyLevel > active_enemy (with +5 elite bonus) > hero.level > 1
    const baseState = createInitialGameState('Alden', GENDER_MALE, 'act4');
    expect(getReforgeDropLevel(baseState, 42)).toBe(42);
    expect(getReforgeDropLevel({ ...baseState, active_enemy: { level: 32, isElite: false } })).toBe(32);
    expect(getReforgeDropLevel({ ...baseState, active_enemy: { level: 32, isElite: true } })).toBe(37);
    expect(getReforgeDropLevel({ ...baseState, hero: { ...baseState.hero, level: 25 } })).toBe(25);
    expect(getReforgeDropLevel(null)).toBe(1);
  });

  it('enforces strict currency separation and blocks Reforge when currency is insufficient or item/slot is invalid', () => {
    const shortLegState = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act8'),
      normalEssence: 100, // Plenty of Normal Essence cannot pay for Legendary Reforge
      legendaryEssence: REFORGE_ESSENCE_COST - 1,
    };
    const shortNormalState = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act8'),
      normalEssence: NORMAL_REFORGE_ESSENCE_COST - 1,
      legendaryEssence: 50, // Plenty of Legendary Essence cannot pay for Normal Reforge
    };
    const richBothState = {
      ...shortLegState,
      normalEssence: 40,
      legendaryEssence: 20,
    };

    const legHelm = generateLootItem('Helm', 'legendary');
    const epicHelm = generateLootItem('Helm', 'epic');
    const commonHelm = generateLootItem('Helm', 'common');
    const badItem = { itemType: 'Shield', itemRarity: 'legendary' };
    const badRarityItem = { itemType: 'Helm', itemRarity: 'mythic' };

    expect(canReforgeLootItem(shortLegState, legHelm)).toBe(false);
    expect(canReforgeLootItem(shortLegState, epicHelm)).toBe(true);
    expect(canReforgeLootItem(shortNormalState, epicHelm)).toBe(false);
    expect(canReforgeLootItem(shortNormalState, commonHelm)).toBe(false);
    expect(canReforgeLootItem(shortNormalState, legHelm)).toBe(true);
    expect(canReforgeLootItem(richBothState, badItem)).toBe(false);
    expect(canReforgeLootItem(richBothState, badRarityItem)).toBe(false);
    expect(canReforgeLootItem(null, legHelm)).toBe(false);
    expect(canReforgeLootItem(richBothState, null)).toBe(false);

    const blockedShortLeg = reforgeLootItem(shortLegState, legHelm);
    expect(blockedShortLeg).toEqual({
      nextState: shortLegState,
      item: legHelm,
      didReforge: false,
      upgradedRarity: false,
      upgradedToPerfect: false,
      essenceType: null,
      essenceSpent: 0,
    });

    const blockedShortNormal = reforgeLootItem(shortNormalState, epicHelm);
    expect(blockedShortNormal).toEqual({
      nextState: shortNormalState,
      item: epicHelm,
      didReforge: false,
      upgradedRarity: false,
      upgradedToPerfect: false,
      essenceType: null,
      essenceSpent: 0,
    });
  });

  it('reforges Common, Uncommon, Rare, and Epic items for 20 Normal Essence with rarity floor, Epic hard ceiling, full affixes, and repeatable promotions', () => {
    const slots = ['Helm', 'Amulet', 'Sword', 'Armor', 'Ring', 'Boots'];

    for (const itemType of slots) {
      const startState = {
        ...createInitialGameState('Alden', GENDER_MALE, 'act4'),
        normalEssence: 65,
        legendaryEssence: 7,
        active_enemy: { level: 35, isElite: false }, // Lv 31+ tier: { uncommon: 0.64, rare: 0.32, epic: 0.04 }
      };
      const initialCommon = generateLootItem(itemType, 'common');
      expect(initialCommon.affixes).toHaveLength(0);

      // Reforge #1: Common at Lv 35 slices [common..epic] -> { uncommon: 0.64, rare: 0.32, epic: 0.04 }.
      // Roll 0.70 -> promotes to Rare (1 affix), spends 20 Normal Essence (65 -> 45), Legendary untouched (7).
      Math.random.mockReturnValueOnce(0.70).mockReturnValue(0.5);
      const r1 = reforgeLootItem(startState, initialCommon);
      expect(r1.didReforge).toBe(true);
      expect(r1.upgradedRarity).toBe(true);
      expect(r1.upgradedToPerfect).toBe(false);
      expect(r1.essenceType).toBe('normal');
      expect(r1.essenceSpent).toBe(NORMAL_REFORGE_ESSENCE_COST);
      expect(r1.nextState.normalEssence).toBe(45);
      expect(r1.nextState.legendaryEssence).toBe(7);
      expect(r1.item.itemType).toBe(itemType);
      expect(r1.item.itemRarity).toBe('rare');
      expect(r1.item.affixes).toHaveLength(1);

      // Reforge #2: Rare is now the minimum floor! Roll 0.001 stays Rare (cannot downgrade to Uncommon/Common).
      // Roll 0.99 promotes Rare -> Epic (2 strictly unique affixes), spends 20 Normal Essence (45 -> 25).
      Math.random.mockReturnValueOnce(0.99).mockReturnValue(0.4);
      const r2 = reforgeLootItem(r1.nextState, r1.item);
      expect(r2.didReforge).toBe(true);
      expect(r2.upgradedRarity).toBe(true);
      expect(r2.upgradedToPerfect).toBe(false);
      expect(r2.essenceType).toBe('normal');
      expect(r2.essenceSpent).toBe(NORMAL_REFORGE_ESSENCE_COST);
      expect(r2.nextState.normalEssence).toBe(25);
      expect(r2.nextState.legendaryEssence).toBe(7);
      expect(r2.item.itemType).toBe(itemType);
      expect(r2.item.itemRarity).toBe('epic');
      expect(r2.item.affixes).toHaveLength(2);
      expect(new Set(r2.item.affixes.map((a) => a.id)).size).toBe(2);

      // Reforge #3: Epic-to-Epic even at Lv 65 (where Legendary/Perfect exist) MUST stay Epic!
      const lv65State = { ...r2.nextState, active_enemy: { level: 65, isElite: true } };
      Math.random.mockReturnValue(0.999999);
      const r3 = reforgeLootItem(lv65State, r2.item);
      expect(r3.didReforge).toBe(true);
      expect(r3.upgradedRarity).toBe(false);
      expect(r3.upgradedToPerfect).toBe(false);
      expect(r3.essenceType).toBe('normal');
      expect(r3.essenceSpent).toBe(NORMAL_REFORGE_ESSENCE_COST);
      expect(r3.nextState.normalEssence).toBe(5);
      expect(r3.nextState.legendaryEssence).toBe(7);
      expect(r3.item.itemType).toBe(itemType);
      expect(r3.item.itemRarity).toBe('epic');
      expect(r3.item.affixes).toHaveLength(2);
      expect(new Set(r3.item.affixes.map((a) => a.id)).size).toBe(2);

      // Reforge #4: Only 5 Normal Essence left -> blocked cleanly
      const r4 = reforgeLootItem(r3.nextState, r3.item);
      expect(r4.didReforge).toBe(false);
      expect(r4.nextState.normalEssence).toBe(5);
      expect(r4.item).toBe(r3.item);
    }
  });

  it('never promotes Common/Uncommon/Rare/Epic into Legendary+ at Lv 61+ and uses zero-weight fallback safely', () => {
    const lv65State = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act8'),
      normalEssence: 100,
      active_enemy: { level: 68, isElite: true },
    };

    for (const rarity of ['common', 'uncommon', 'rare', 'epic']) {
      const item = generateLootItem('Sword', rarity);
      for (const roll of [0, 0.001, 0.5, 0.999999]) {
        Math.random.mockReturnValue(roll);
        const res = reforgeLootItem(lv65State, item);
        expect(res.didReforge).toBe(true);
        expect(['common', 'uncommon', 'rare', 'epic']).toContain(res.item.itemRarity);
        expect(res.item.itemRarity).not.toBe('legendary');
        expect(res.item.itemRarity).not.toBe('perfectLegendary');
      }
    }

    // Zero-weight fallback: Rare item reforged with a drop table that has zero weight for rare/epic
    const fallbackRes = reforgeLootItem(lv65State, generateLootItem('Ring', 'rare'), {
      dropChances: [{ minLevel: 1, dropRate: 0.2, rarity: { common: 0.5, uncommon: 0.5 } }],
      enemyLevel: 10,
    });
    expect(fallbackRes.didReforge).toBe(true);
    expect(fallbackRes.upgradedRarity).toBe(false);
    expect(fallbackRes.item.itemType).toBe('Ring');
    expect(fallbackRes.item.itemRarity).toBe('rare');
    expect(fallbackRes.item.affixes).toHaveLength(1);
    expect(fallbackRes.nextState.normalEssence).toBe(80);
  });

  it('preserves exact gear slot across all 6 slots, stays >= Legendary, promotes to Perfect at DROP_CHANCES rate, and stays locked to Perfect once Perfect', () => {
    const slots = ['Helm', 'Amulet', 'Sword', 'Armor', 'Ring', 'Boots'];
    const rate = getReforgePerfectLegendaryChance();

    for (const itemType of slots) {
      const startState = {
        ...createInitialGameState('Alden', GENDER_MALE, 'act8'),
        normalEssence: 19,
        legendaryEssence: 16,
      };
      const initialLeg = generateLootItem(itemType, 'legendary');

      // Reforge #1: roll >= rate -> stays Legendary (2 unique affixes), spends 5 Legendary Essence
      Math.random.mockReturnValueOnce(rate + 0.01).mockReturnValue(0.35);
      const r1 = reforgeLootItem(startState, initialLeg);
      expect(r1.didReforge).toBe(true);
      expect(r1.upgradedRarity).toBe(false);
      expect(r1.upgradedToPerfect).toBe(false);
      expect(r1.essenceType).toBe('legendary');
      expect(r1.essenceSpent).toBe(REFORGE_ESSENCE_COST);
      expect(r1.nextState.legendaryEssence).toBe(11);
      expect(r1.nextState.normalEssence).toBe(19);
      expect(r1.item.itemType).toBe(itemType);
      expect(r1.item.itemRarity).toBe('legendary');
      expect(r1.item.affixes).toHaveLength(2);
      expect(new Set(r1.item.affixes.map((a) => a.id)).size).toBe(2);

      // Reforge #2: roll < rate -> upgrades to Perfect Legendary (3 strictly unique affixes), spends 5 Legendary Essence
      Math.random.mockReturnValueOnce(rate - 0.001).mockReturnValue(0.65);
      const r2 = reforgeLootItem(r1.nextState, r1.item);
      expect(r2.didReforge).toBe(true);
      expect(r2.upgradedRarity).toBe(true);
      expect(r2.upgradedToPerfect).toBe(true);
      expect(r2.essenceType).toBe('legendary');
      expect(r2.essenceSpent).toBe(REFORGE_ESSENCE_COST);
      expect(r2.nextState.legendaryEssence).toBe(6);
      expect(r2.nextState.normalEssence).toBe(19);
      expect(r2.item.itemType).toBe(itemType);
      expect(r2.item.itemRarity).toBe('perfectLegendary');
      expect(r2.item.affixes).toHaveLength(3);
      expect(new Set(r2.item.affixes.map((a) => a.id)).size).toBe(3);

      // Reforge #3: reforging a Perfect Legendary stays strictly Perfect Legendary even if Math.random returns 0.999
      Math.random.mockReturnValue(0.999);
      const r3 = reforgeLootItem(r2.nextState, r2.item);
      expect(r3.didReforge).toBe(true);
      expect(r3.upgradedRarity).toBe(false);
      expect(r3.upgradedToPerfect).toBe(false);
      expect(r3.nextState.legendaryEssence).toBe(1);
      expect(r3.item.itemType).toBe(itemType);
      expect(r3.item.itemRarity).toBe('perfectLegendary');
      expect(r3.item.affixes).toHaveLength(3);
      expect(new Set(r3.item.affixes.map((a) => a.id)).size).toBe(3);

      // Reforge #4: only 1 Legendary Essence left -> blocked cleanly
      const r4 = reforgeLootItem(r3.nextState, r3.item);
      expect(r4.didReforge).toBe(false);
      expect(r4.nextState.legendaryEssence).toBe(1);
      expect(r4.item).toBe(r3.item);
    }
  });

  it('refreshes recommended Keep vs Equip upgrade evaluation after reforging stats/rarity', () => {
    let state = { ...createInitialGameState('Alden', GENDER_MALE, 'act8'), legendaryEssence: 10 };
    // Equip a high-roll Legendary Armor (48% DR, 2 affixes)
    const equippedArmor = {
      itemType: 'Armor',
      itemRarity: 'legendary',
      subRarity: 'high',
      statDescriptions: ['Damage Reduction 48% [34%–49%]'],
      itemStats: { damage_reduction: 48 },
      affixes: [
        { id: 'PERFECT_SHIELD', value: 42, label: 'Perfect Strikes restore 42 Shield' },
        { id: 'PARRY_BURN', value: 5, label: 'Parrying applies Burn for 5s' },
      ],
    };
    state = { ...state, hero: equipItemOnHero(state.hero, equippedArmor) };

    // Low-roll Legendary Armor drop is NOT an upgrade (Keep recommended)
    const lowLegArmor = {
      itemType: 'Armor',
      itemRarity: 'legendary',
      subRarity: 'low',
      statDescriptions: ['Damage Reduction 35% [34%–49%]'],
      itemStats: { damage_reduction: 35 },
      affixes: [
        { id: 'PERFECT_HEAL', value: 32, label: 'Perfect Strikes restore 32 HP' },
        { id: 'PARRY_STAGGER', value: 480, label: 'Parrying staggers enemy by +480ms' },
      ],
    };
    expect(isLootUpgrade(state.hero, lowLegArmor)).toBe(false);

    // Reforge promotes to Perfect Legendary (49–50% DR, 3 affixes) -> flips to Upgrade (Equip recommended)
    Math.random.mockReturnValueOnce(0.01).mockReturnValue(0.8);
    const reforged = reforgeLootItem(state, lowLegArmor);
    expect(reforged.didReforge).toBe(true);
    expect(reforged.upgradedToPerfect).toBe(true);
    expect(reforged.item.affixes).toHaveLength(3);
    expect(isLootUpgrade(reforged.nextState.hero, reforged.item)).toBe(true);
  });

  it('strictly blocks Legendary & Perfect Legendary drops and Perfect Legendary rerolls during Assisted Mode while allowing Normal Reforge up to Epic', () => {
    // High-level drop roll with legendary pity >= 5 and max rarity roll still cannot drop Legendary or Perfect Legendary
    Math.random
      .mockReturnValueOnce(0.01) // drop succeeds
      .mockReturnValueOnce(0.05) // Sword
      .mockReturnValueOnce(0.999) // top of allowed table (Epic)
      .mockReturnValue(0.5);
    const assistedDrop = rollEnemyLoot(70, { item: 0, legendary: 5 }, { isAssisted: true });
    expect(assistedDrop.loot).not.toBeNull();
    expect(assistedDrop.loot.itemRarity).not.toBe('legendary');
    expect(assistedDrop.loot.itemRarity).not.toBe('perfectLegendary');
    expect(assistedDrop.loot.itemRarity).toBe('epic');
    // Legendary pity is neither consumed nor incremented during Assisted Mode
    expect(assistedDrop.nextPity.legendary).toBe(5);

    // Reforge in Assisted Mode can NEVER promote a Legendary into a Perfect Legendary
    const assistedState = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act8'),
      normalEssence: 40,
      legendaryEssence: 15,
      active_enemy: { level: 65, isElite: false },
      activeRun: {
        actId: 'act8',
        mode: 'assisted',
        heat: 0,
        modifiers: { enemyTempo: -1, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 },
        respecEarnedThisRun: false,
      },
    };
    const legSword = generateLootItem('Sword', 'legendary');
    Math.random.mockReturnValue(0.0001); // Would normally guarantee Perfect promotion
    const assistedReforge = reforgeLootItem(assistedState, legSword);
    expect(assistedReforge.didReforge).toBe(true);
    expect(assistedReforge.upgradedToPerfect).toBe(false);
    expect(assistedReforge.item.itemRarity).toBe('legendary');

    // Reforging an existing Perfect Legendary is blocked during Assisted Mode so it can never roll a Perfect Legendary
    const perfectSword = generateLootItem('Sword', 'perfectLegendary');
    expect(canReforgeLootItem(assistedState, perfectSword)).toBe(false);
    const blockedPerfect = reforgeLootItem(assistedState, perfectSword);
    expect(blockedPerfect.didReforge).toBe(false);
    expect(blockedPerfect.nextState.legendaryEssence).toBe(15);

    // Normal Reforge on Rare/Epic still works in Assisted Mode and stays capped at Epic
    const rareSword = generateLootItem('Sword', 'rare');
    Math.random.mockReturnValue(0.99);
    const assistedNormalReforge = reforgeLootItem(assistedState, rareSword);
    expect(assistedNormalReforge.didReforge).toBe(true);
    expect(assistedNormalReforge.item.itemRarity).toBe('epic');
    expect(assistedNormalReforge.nextState.normalEssence).toBe(20);
  });
});
