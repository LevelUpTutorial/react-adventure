/* Pure loot generation, pity tracking, Legendary Essence salvage, same-slot Reforge, and equipment swap logic. */
import {
  LEGENDARY_SALVAGE_ESSENCE,
  PERFECT_LEGENDARY_SALVAGE_ESSENCE,
  REFORGE_ESSENCE_COST,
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

export function normalizeLegendaryEssence(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : 0;
}

export function isReforgeableRarity(rarity) {
  return rarity === 'legendary' || rarity === 'perfectLegendary';
}

export function getItemSalvageEssence(item) {
  const rarity = item?.itemRarity;
  if (rarity === 'perfectLegendary') return PERFECT_LEGENDARY_SALVAGE_ESSENCE;
  if (rarity === 'legendary') return LEGENDARY_SALVAGE_ESSENCE;
  return 0;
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
  if (!isReforgeableRarity(item.itemRarity)) return false;
  const assisted = isAssisted !== undefined ? Boolean(isAssisted) : isAssistedRun(state);
  if (assisted && item.itemRarity === 'perfectLegendary') return false;
  return normalizeLegendaryEssence(state.legendaryEssence) >= REFORGE_ESSENCE_COST;
}

export function reforgeLootItem(state, item, { dropChances = DROP_CHANCES, isAssisted } = {}) {
  const assisted = isAssisted !== undefined ? Boolean(isAssisted) : isAssistedRun(state);
  if (!canReforgeLootItem(state, item, { isAssisted: assisted })) {
    return {
      nextState: state,
      item,
      didReforge: false,
      upgradedToPerfect: false,
      essenceSpent: 0,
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

  return {
    nextState: {
      ...state,
      legendaryEssence: nextEssence,
    },
    item: reforgedItem,
    didReforge: true,
    upgradedToPerfect: !wasPerfect && nextRarity === 'perfectLegendary',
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
  const essenceGained = getItemSalvageEssence(droppedItem);
  if (!state || essenceGained <= 0) {
    return { nextState: state, essenceGained: 0 };
  }
  const currentEssence = normalizeLegendaryEssence(state.legendaryEssence);
  return {
    nextState: {
      ...state,
      legendaryEssence: currentEssence + essenceGained,
    },
    essenceGained,
  };
}

export function resolveEquipLoot(state, droppedItem) {
  if (!state?.hero || !droppedItem) {
    return { nextState: state, essenceGained: 0, equipped: false };
  }
  const slotKey = ITEM_SLOT_KEYS[droppedItem.itemType];
  const previousItem = slotKey ? state.hero[slotKey] : null;
  const updatedHero = equipItemOnHero(state.hero, droppedItem);
  if (updatedHero === state.hero) {
    return { nextState: state, essenceGained: 0, equipped: false };
  }

  const essenceGained = getItemSalvageEssence(previousItem);
  const currentEssence = normalizeLegendaryEssence(state.legendaryEssence);
  return {
    nextState: {
      ...state,
      hero: updatedHero,
      legendaryEssence: currentEssence + essenceGained,
    },
    essenceGained,
    equipped: true,
  };
}
