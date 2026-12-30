/* Pure loot generation, pity tracking, Normal & Legendary Essence salvage, same-slot Reforge, and equipment swap logic. */
import {
  COMMON_SALVAGE_ESSENCE,
  EPIC_SALVAGE_ESSENCE,
  LEGENDARY_SALVAGE_ESSENCE,
  NORMAL_REFORGE_ESSENCE_COST,
  PERFECT_LEGENDARY_SALVAGE_ESSENCE,
  RARE_SALVAGE_ESSENCE,
  REFORGE_ESSENCE_COST,
  UNCOMMON_SALVAGE_ESSENCE,
} from '../data/constants.js';
import {
  DROP_CHANCES,
  ITEM_TYPE_CHANCES,
  ITEM_SLOT_KEYS,
  ARMOR_STAT_RANGES,
  HELM_STAT_RANGES,
  BOOTS_STAT_RANGES,
  AMULET_STAT_RANGES,
  RING_STAT_RANGES,
  SWORD_STAT_RANGES,
} from '../data/items.js';
import { rollItemAffixes } from '../data/affixes.js';
import { computeHeroStats } from './gameStateFactory.js';
import { isAssistedRun } from './modifiers.js';

export const NORMAL_RARITY_ORDER = Object.freeze(['common', 'uncommon', 'rare', 'epic']);

function rollStat(min, max) {
  return Math.round((Math.random() * (max - min) + min) * 100) / 100;
}

function pickWeightedKey(weightMap) {
  const entries = Object.entries(weightMap);
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let r = Math.random() * total;
  for (const [key, weight] of entries) {
    r -= weight;
    if (r <= 0) return key;
  }
  return entries[entries.length - 1][0];
}

function getPrimaryRange(itemType, rarity) {
  switch (itemType) {
    case 'Armor': return { key: 'damage_reduction', range: ARMOR_STAT_RANGES[rarity] };
    case 'Helm': return { key: 'damage_reduction', range: HELM_STAT_RANGES[rarity] };
    case 'Boots': return { key: 'evade_chance', range: BOOTS_STAT_RANGES[rarity] };
    case 'Ring': return { key: 'crit_chance', range: RING_STAT_RANGES[rarity].crit_chance };
    case 'Amulet': return { key: 'bonus_damage', range: AMULET_STAT_RANGES[rarity].bonus_damage };
    default: return { key: 'attack', range: SWORD_STAT_RANGES[rarity].attack };
  }
}

export function normalizeEssence(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : 0;
}

export function normalizeNormalEssence(value) {
  return normalizeEssence(value);
}

export function normalizeLegendaryEssence(value) {
  return normalizeEssence(value);
}

export function isNormalReforgeRarity(rarity) {
  return NORMAL_RARITY_ORDER.includes(rarity);
}

export function isLegendaryReforgeRarity(rarity) {
  return rarity === 'legendary' || rarity === 'perfectLegendary';
}

export function isReforgeableRarity(rarity) {
  return isNormalReforgeRarity(rarity) || isLegendaryReforgeRarity(rarity);
}

export function getReforgeCurrencyForRarity(rarity) {
  if (isNormalReforgeRarity(rarity)) return 'normal';
  if (isLegendaryReforgeRarity(rarity)) return 'legendary';
  return null;
}

export function getReforgeCostForRarity(rarity) {
  if (isNormalReforgeRarity(rarity)) return NORMAL_REFORGE_ESSENCE_COST;
  if (isLegendaryReforgeRarity(rarity)) return REFORGE_ESSENCE_COST;
  return 0;
}

export function getItemSalvageReward(item) {
  const rarity = item?.itemRarity;
  if (rarity === 'common') {
    return {
      essenceType: 'normal',
      amount: COMMON_SALVAGE_ESSENCE,
      normalEssence: COMMON_SALVAGE_ESSENCE,
      legendaryEssence: 0,
    };
  }
  if (rarity === 'uncommon') {
    return {
      essenceType: 'normal',
      amount: UNCOMMON_SALVAGE_ESSENCE,
      normalEssence: UNCOMMON_SALVAGE_ESSENCE,
      legendaryEssence: 0,
    };
  }
  if (rarity === 'rare') {
    return {
      essenceType: 'normal',
      amount: RARE_SALVAGE_ESSENCE,
      normalEssence: RARE_SALVAGE_ESSENCE,
      legendaryEssence: 0,
    };
  }
  if (rarity === 'epic') {
    return {
      essenceType: 'normal',
      amount: EPIC_SALVAGE_ESSENCE,
      normalEssence: EPIC_SALVAGE_ESSENCE,
      legendaryEssence: 0,
    };
  }
  if (rarity === 'legendary') {
    return {
      essenceType: 'legendary',
      amount: LEGENDARY_SALVAGE_ESSENCE,
      normalEssence: 0,
      legendaryEssence: LEGENDARY_SALVAGE_ESSENCE,
    };
  }
  if (rarity === 'perfectLegendary') {
    return {
      essenceType: 'legendary',
      amount: PERFECT_LEGENDARY_SALVAGE_ESSENCE,
      normalEssence: 0,
      legendaryEssence: PERFECT_LEGENDARY_SALVAGE_ESSENCE,
    };
  }
  return {
    essenceType: null,
    amount: 0,
    normalEssence: 0,
    legendaryEssence: 0,
  };
}

export function getItemNormalSalvageEssence(item) {
  return getItemSalvageReward(item).normalEssence;
}

export function getItemLegendarySalvageEssence(item) {
  return getItemSalvageReward(item).legendaryEssence;
}

export function getItemSalvageEssence(item) {
  return getItemSalvageReward(item).amount;
}

/* Derives the conditional Perfect Legendary promotion rate directly from DROP_CHANCES:
 * perfectLegendary / (legendary + perfectLegendary). */
export function getReforgePerfectLegendaryChance(dropChances = DROP_CHANCES) {
  const tier = (dropChances || []).find(
    (entry) => (entry?.rarity?.perfectLegendary || 0) > 0,
  );
  if (!tier) return 0;
  const legendaryWeight = Math.max(0, Number(tier.rarity.legendary) || 0);
  const perfectWeight = Math.max(0, Number(tier.rarity.perfectLegendary) || 0);
  const total = legendaryWeight + perfectWeight;
  return total > 0 ? perfectWeight / total : 0;
}

/* Resolves the enemy loot level used to look up DROP_CHANCES during Normal Reforge. */
export function getReforgeDropLevel(state, enemyLevel) {
  if (typeof enemyLevel === 'number' && Number.isFinite(enemyLevel) && enemyLevel > 0) {
    return enemyLevel;
  }
  const activeEnemy = state?.active_enemy;
  if (activeEnemy && typeof activeEnemy.level === 'number' && Number.isFinite(activeEnemy.level) && activeEnemy.level > 0) {
    return activeEnemy.isElite ? activeEnemy.level + 5 : activeEnemy.level;
  }
  const heroLevel = state?.hero?.level;
  if (typeof heroLevel === 'number' && Number.isFinite(heroLevel) && heroLevel > 0) {
    return heroLevel;
  }
  return 1;
}

/* Derives normalized relative probabilities for [currentRarity .. epic] directly from DROP_CHANCES.
 * Strictly capped at 'epic' (never includes legendary/perfectLegendary) with safe zero-weight fallback. */
export function getNormalReforgeRarityChances(currentRarity, enemyLevel = 1, dropChances = DROP_CHANCES) {
  const minIndex = NORMAL_RARITY_ORDER.indexOf(currentRarity);
  if (minIndex === -1) return {};

  const allowedRarities = NORMAL_RARITY_ORDER.slice(minIndex);
  if (allowedRarities.length === 1) {
    return { [currentRarity]: 1 };
  }

  const level = typeof enemyLevel === 'number' && Number.isFinite(enemyLevel) ? enemyLevel : 1;
  const tier = (dropChances || []).find((entry) => level >= entry.minLevel);
  if (!tier?.rarity) {
    return { [currentRarity]: 1 };
  }

  const sliced = {};
  let total = 0;
  for (const rarity of allowedRarities) {
    const rawWeight = Number(tier.rarity[rarity]);
    if (Number.isFinite(rawWeight) && rawWeight > 0) {
      sliced[rarity] = rawWeight;
      total += rawWeight;
    }
  }

  if (total <= 0) {
    return { [currentRarity]: 1 };
  }

  const normalized = {};
  for (const [rarity, weight] of Object.entries(sliced)) {
    normalized[rarity] = weight / total;
  }
  return normalized;
}

export function generateLootItem(itemType, itemRarity) {
  let itemStats = {};
  const statDescriptions = [];

  if (itemType === 'Armor' || itemType === 'Helm') {
    const r = itemType === 'Armor' ? ARMOR_STAT_RANGES[itemRarity] : HELM_STAT_RANGES[itemRarity];
    const dr = rollStat(r.min, r.max);
    itemStats = { damage_reduction: dr };
    statDescriptions.push(`Damage Reduction ${dr}% [${r.min}%–${r.max}%]`);
  } else if (itemType === 'Boots') {
    const r = BOOTS_STAT_RANGES[itemRarity];
    const evade = rollStat(r.min, r.max);
    itemStats = { evade_chance: evade };
    statDescriptions.push(`Parry Agility ${evade}% [${r.min}%–${r.max}%]`);
  } else if (itemType === 'Ring') {
    const r = RING_STAT_RANGES[itemRarity];
    const cc = rollStat(r.crit_chance.min, r.crit_chance.max);
    const cd = rollStat(r.crit_damage.min, r.crit_damage.max);
    itemStats = { crit_chance: cc, crit_damage: cd };
    statDescriptions.push(
      `Crit Chance ${cc}% [${r.crit_chance.min}%–${r.crit_chance.max}%]`,
      `Crit Damage ${cd}% [${r.crit_damage.min}%–${r.crit_damage.max}%]`,
    );
  } else if (itemType === 'Amulet') {
    const r = AMULET_STAT_RANGES[itemRarity];
    const bd = rollStat(r.bonus_damage.min, r.bonus_damage.max);
    const dr = rollStat(r.damage_reduction.min, r.damage_reduction.max);
    itemStats = { bonus_damage: bd, damage_reduction: dr };
    statDescriptions.push(
      `Bonus Damage ${bd}% [${r.bonus_damage.min}%–${r.bonus_damage.max}%]`,
      `Damage Reduction ${dr}% [${r.damage_reduction.min}%–${r.damage_reduction.max}%]`,
    );
  } else {
    const r = SWORD_STAT_RANGES[itemRarity];
    const atk = rollStat(r.attack.min, r.attack.max);
    const bd = rollStat(r.bonus_damage.min, r.bonus_damage.max);
    const aspd = rollStat(r.attack_speed.min, r.attack_speed.max);
    itemStats = { attack: atk, bonus_damage: bd, attack_speed: aspd };
    statDescriptions.push(
      `Attack ${atk} [${r.attack.min}–${r.attack.max}]`,
      `Bonus Damage ${bd}% [${r.bonus_damage.min}%–${r.bonus_damage.max}%]`,
      `Cooldown -${aspd}ms [${r.attack_speed.min}–${r.attack_speed.max}ms]`,
    );
  }

  const { key: primaryKey, range: primaryRange } = getPrimaryRange(itemType, itemRarity);
  const midPoint = primaryRange.min + (primaryRange.max - primaryRange.min) / 2;
  const subRarity = itemRarity === 'perfectLegendary'
    ? 'high'
    : (itemStats[primaryKey] >= midPoint ? 'high' : 'low');

  const affixes = rollItemAffixes(itemRarity);

  return {
    itemType,
    itemRarity,
    subRarity,
    statDescriptions,
    itemStats,
    affixes,
  };
}

export function rollEnemyLoot(
  enemyLevel,
  pity = { item: 0, legendary: 0 },
  { isAssisted = false } = {},
) {
  const tier = DROP_CHANCES.find((entry) => enemyLevel >= entry.minLevel);
  if (!tier) return { loot: null, nextPity: { ...pity } };

  const itemPity = pity.item || 0;
  let legendaryPity = pity.legendary || 0;

  if (itemPity < 10 && Math.random() > tier.dropRate) {
    return {
      loot: null,
      nextPity: { item: itemPity + 1, legendary: legendaryPity },
    };
  }

  const itemType = pickWeightedKey(ITEM_TYPE_CHANCES);
  let itemRarity;

  if (isAssisted) {
    // Assisted Mode: strictly block Legendary and Perfect Legendary drops and do not advance legendary pity
    const allowedRarities = Object.fromEntries(
      Object.entries(tier.rarity).filter(
        ([rarity, weight]) => rarity !== 'legendary' && rarity !== 'perfectLegendary' && weight > 0,
      ),
    );
    itemRarity = Object.keys(allowedRarities).length > 0
      ? pickWeightedKey(allowedRarities)
      : 'epic';
    if (itemRarity === 'legendary' || itemRarity === 'perfectLegendary') {
      itemRarity = 'epic';
    }
  } else {
    itemRarity = pickWeightedKey(tier.rarity);

    const hasLegendaryTier = (tier.rarity.legendary || 0) > 0 || (tier.rarity.perfectLegendary || 0) > 0;
    if (hasLegendaryTier) {
      if (itemRarity !== 'legendary' && itemRarity !== 'perfectLegendary') {
        if (legendaryPity >= 5) {
          itemRarity = 'legendary';
          legendaryPity = 0;
        } else {
          legendaryPity += 1;
        }
      } else {
        legendaryPity = 0;
      }
    }
  }

  const loot = generateLootItem(itemType, itemRarity);

  return {
    loot,
    nextPity: { item: 0, legendary: legendaryPity },
  };
}

export function canReforgeLootItem(state, item, { isAssisted } = {}) {
  if (!state || !item) return false;
  if (!ITEM_SLOT_KEYS[item.itemType]) return false;

  if (isNormalReforgeRarity(item.itemRarity)) {
    return normalizeNormalEssence(state.normalEssence) >= NORMAL_REFORGE_ESSENCE_COST;
  }

  if (isLegendaryReforgeRarity(item.itemRarity)) {
    const assisted = isAssisted !== undefined ? Boolean(isAssisted) : isAssistedRun(state);
    if (assisted && item.itemRarity === 'perfectLegendary') return false;
    return normalizeLegendaryEssence(state.legendaryEssence) >= REFORGE_ESSENCE_COST;
  }

  return false;
}

export function reforgeLootItem(
  state,
  item,
  { dropChances = DROP_CHANCES, enemyLevel, isAssisted } = {},
) {
  const assisted = isAssisted !== undefined ? Boolean(isAssisted) : isAssistedRun(state);
  if (!canReforgeLootItem(state, item, { isAssisted: assisted })) {
    return {
      nextState: state,
      item,
      didReforge: false,
      upgradedRarity: false,
      upgradedToPerfect: false,
      essenceType: null,
      essenceSpent: 0,
    };
  }

  if (isNormalReforgeRarity(item.itemRarity)) {
    const minIndex = NORMAL_RARITY_ORDER.indexOf(item.itemRarity);
    const level = getReforgeDropLevel(state, enemyLevel);
    const chances = getNormalReforgeRarityChances(item.itemRarity, level, dropChances);
    const candidateKeys = Object.keys(chances);
    let nextRarity = candidateKeys.length === 1 ? candidateKeys[0] : pickWeightedKey(chances);
    const rolledIndex = NORMAL_RARITY_ORDER.indexOf(nextRarity);
    if (rolledIndex < minIndex || rolledIndex === -1) {
      nextRarity = item.itemRarity;
    }

    const reforgedItem = generateLootItem(item.itemType, nextRarity);
    const nextNormalEssence = normalizeNormalEssence(state.normalEssence) - NORMAL_REFORGE_ESSENCE_COST;

    return {
      nextState: {
        ...state,
        normalEssence: nextNormalEssence,
      },
      item: reforgedItem,
      didReforge: true,
      upgradedRarity: nextRarity !== item.itemRarity,
      upgradedToPerfect: false,
      essenceType: 'normal',
      essenceSpent: NORMAL_REFORGE_ESSENCE_COST,
    };
  }

  const wasPerfect = item.itemRarity === 'perfectLegendary';
  const nextRarity = assisted
    ? 'legendary'
    : (wasPerfect
      ? 'perfectLegendary'
      : (Math.random() < getReforgePerfectLegendaryChance(dropChances) ? 'perfectLegendary' : 'legendary'));

  const reforgedItem = generateLootItem(item.itemType, nextRarity);
  const nextEssence = normalizeLegendaryEssence(state.legendaryEssence) - REFORGE_ESSENCE_COST;
  const upgradedToPerfect = !wasPerfect && nextRarity === 'perfectLegendary';

  return {
    nextState: {
      ...state,
      legendaryEssence: nextEssence,
    },
    item: reforgedItem,
    didReforge: true,
    upgradedRarity: upgradedToPerfect,
    upgradedToPerfect,
    essenceType: 'legendary',
    essenceSpent: REFORGE_ESSENCE_COST,
  };
}

export function equipItemOnHero(hero, newItem) {
  const slotKey = ITEM_SLOT_KEYS[newItem?.itemType];
  if (!slotKey) {
    console.error(`[loot] Unknown item type: ${newItem?.itemType}`);
    return hero;
  }
  const updatedHero = {
    ...hero,
    [slotKey]: newItem,
  };
  const stats = computeHeroStats(updatedHero);
  return {
    ...updatedHero,
    attack_cooldown: Math.min(updatedHero.attack_cooldown, stats.attack_speed),
    health: Math.min(updatedHero.health, stats.health_full),
  };
}

export function resolveKeepLoot(state, droppedItem) {
  const reward = getItemSalvageReward(droppedItem);
  if (!state || reward.amount <= 0) {
    return {
      nextState: state,
      essenceGained: 0,
      essenceType: null,
      normalEssenceGained: 0,
      legendaryEssenceGained: 0,
    };
  }
  const nextState = reward.essenceType === 'normal'
    ? {
      ...state,
      normalEssence: normalizeNormalEssence(state.normalEssence) + reward.normalEssence,
    }
    : {
      ...state,
      legendaryEssence: normalizeLegendaryEssence(state.legendaryEssence) + reward.legendaryEssence,
    };
  return {
    nextState,
    essenceGained: reward.amount,
    essenceType: reward.essenceType,
    normalEssenceGained: reward.normalEssence,
    legendaryEssenceGained: reward.legendaryEssence,
  };
}

export function resolveEquipLoot(state, droppedItem) {
  if (!state?.hero || !droppedItem) {
    return {
      nextState: state,
      essenceGained: 0,
      essenceType: null,
      normalEssenceGained: 0,
      legendaryEssenceGained: 0,
      equipped: false,
    };
  }
  const slotKey = ITEM_SLOT_KEYS[droppedItem.itemType];
  const previousItem = slotKey ? state.hero[slotKey] : null;
  const updatedHero = equipItemOnHero(state.hero, droppedItem);
  if (updatedHero === state.hero) {
    return {
      nextState: state,
      essenceGained: 0,
      essenceType: null,
      normalEssenceGained: 0,
      legendaryEssenceGained: 0,
      equipped: false,
    };
  }

  const reward = getItemSalvageReward(previousItem);
  const nextState = {
    ...state,
    hero: updatedHero,
    normalEssence: normalizeNormalEssence(state.normalEssence) + reward.normalEssence,
    legendaryEssence: normalizeLegendaryEssence(state.legendaryEssence) + reward.legendaryEssence,
  };
  return {
    nextState,
    essenceGained: reward.amount,
    essenceType: reward.essenceType,
    normalEssenceGained: reward.normalEssence,
    legendaryEssenceGained: reward.legendaryEssence,
    equipped: true,
  };
}
