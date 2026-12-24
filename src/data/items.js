/* Loot drop tables, item stat ranges, rarity display metadata, and starter equipment. */

export const DROP_CHANCES = [
  { minLevel: 61, dropRate: 0.35, rarity: { rare: 0.10, epic: 0.68, legendary: 0.20, perfectLegendary: 0.02 } },
  { minLevel: 51, dropRate: 0.35, rarity: { rare: 0.48, epic: 0.35, legendary: 0.17 } },
  { minLevel: 41, dropRate: 0.30, rarity: { rare: 0.65, epic: 0.30, legendary: 0.05 } },
  { minLevel: 31, dropRate: 0.25, rarity: { uncommon: 0.55, rare: 0.40, epic: 0.05 } },
  { minLevel: 21, dropRate: 0.20, rarity: { uncommon: 0.75, rare: 0.25 } },
  { minLevel: 11, dropRate: 0.15, rarity: { common: 0.65, uncommon: 0.30, rare: 0.05 } },
  { minLevel: 1, dropRate: 0.10, rarity: { common: 0.90, uncommon: 0.10 } },
];

export const ITEM_TYPE_CHANCES = {
  Sword: 0.18,
  Helm: 0.14,
  Boots: 0.18,
  Armor: 0.21,
  Amulet: 0.15,
  Ring: 0.14,
};

export const ITEM_SLOT_KEYS = {
  Helm: 'helm',
  Armor: 'armor',
  Boots: 'boots',
  Sword: 'sword',
  Amulet: 'amulet',
  Ring: 'ring',
};

export const RARITY_META = {
  common: { label: 'Common', color: '#9ca3af', bg: '#4b5563', glow: 'rgba(156, 163, 175, 0.35)' },
  uncommon: { label: 'Uncommon', color: '#22c55e', bg: '#15803d', glow: 'rgba(34, 197, 94, 0.4)' },
  rare: { label: 'Rare', color: '#3b82f6', bg: '#1d4ed8', glow: 'rgba(59, 130, 246, 0.45)' },
  epic: { label: 'Epic', color: '#c084fc', bg: '#7e22ce', glow: 'rgba(192, 132, 252, 0.5)' },
  legendary: { label: 'Legendary', color: '#fb923c', bg: '#c2410c', glow: 'rgba(251, 146, 60, 0.55)' },
  perfectLegendary: { label: 'Perfect Legendary', color: '#facc15', bg: '#b45309', glow: 'rgba(250, 204, 21, 0.7)' },
};

export const ARMOR_STAT_RANGES = {
  common: { min: 1, max: 5 },
  uncommon: { min: 4, max: 12 },
  rare: { min: 11, max: 25 },
  epic: { min: 24, max: 35 },
  legendary: { min: 34, max: 49 },
  perfectLegendary: { min: 49, max: 50 },
};

export const HELM_STAT_RANGES = {
  common: { min: 1, max: 2 },
  uncommon: { min: 2, max: 5 },
  rare: { min: 5, max: 10 },
  epic: { min: 9, max: 20 },
  legendary: { min: 19, max: 29 },
  perfectLegendary: { min: 29, max: 30 },
};

export const BOOTS_STAT_RANGES = {
  common: { min: 1, max: 2 },
  uncommon: { min: 2, max: 4 },
  rare: { min: 4, max: 7 },
  epic: { min: 7, max: 13 },
  legendary: { min: 13, max: 24 },
  perfectLegendary: { min: 24, max: 25 },
};

export const AMULET_STAT_RANGES = {
  common: { bonus_damage: { min: 0, max: 2 }, damage_reduction: { min: 0, max: 1 } },
  uncommon: { bonus_damage: { min: 2, max: 5 }, damage_reduction: { min: 1, max: 2 } },
  rare: { bonus_damage: { min: 5, max: 8 }, damage_reduction: { min: 2, max: 4 } },
  epic: { bonus_damage: { min: 8, max: 12 }, damage_reduction: { min: 4, max: 6 } },
  legendary: { bonus_damage: { min: 12, max: 24 }, damage_reduction: { min: 6, max: 10 } },
  perfectLegendary: { bonus_damage: { min: 24, max: 25 }, damage_reduction: { min: 10, max: 10 } },
};

export const RING_STAT_RANGES = {
  common: { crit_chance: { min: 0, max: 1 }, crit_damage: { min: 1, max: 5 } },
  uncommon: { crit_chance: { min: 1, max: 2 }, crit_damage: { min: 4, max: 12 } },
  rare: { crit_chance: { min: 2, max: 4 }, crit_damage: { min: 11, max: 25 } },
  epic: { crit_chance: { min: 4, max: 6 }, crit_damage: { min: 24, max: 35 } },
  legendary: { crit_chance: { min: 6, max: 10 }, crit_damage: { min: 34, max: 49 } },
  perfectLegendary: { crit_chance: { min: 10, max: 10 }, crit_damage: { min: 49, max: 50 } },
};

export const SWORD_STAT_RANGES = {
  common: { attack: { min: 5, max: 10 }, bonus_damage: { min: 0, max: 2 }, attack_speed: { min: 0, max: 20 } },
  uncommon: { attack: { min: 10, max: 20 }, bonus_damage: { min: 2, max: 5 }, attack_speed: { min: 20, max: 40 } },
  rare: { attack: { min: 20, max: 40 }, bonus_damage: { min: 5, max: 8 }, attack_speed: { min: 40, max: 80 } },
  epic: { attack: { min: 40, max: 60 }, bonus_damage: { min: 8, max: 12 }, attack_speed: { min: 80, max: 120 } },
  legendary: { attack: { min: 60, max: 90 }, bonus_damage: { min: 12, max: 24 }, attack_speed: { min: 120, max: 180 } },
  perfectLegendary: { attack: { min: 90, max: 120 }, bonus_damage: { min: 24, max: 25 }, attack_speed: { min: 180, max: 250 } },
};

export function createStarterEquipment() {
  return {
    helm: {
      itemType: 'Helm',
      itemRarity: 'common',
      subRarity: 'low',
      statDescriptions: ['Damage Reduction 0%'],
      itemStats: { damage_reduction: 0 },
      affixes: [],
    },
    armor: {
      itemType: 'Armor',
      itemRarity: 'common',
      subRarity: 'low',
      statDescriptions: ['Damage Reduction 0%'],
      itemStats: { damage_reduction: 0 },
      affixes: [],
    },
    boots: {
      itemType: 'Boots',
      itemRarity: 'common',
      subRarity: 'low',
      statDescriptions: ['Parry Agility 0%'],
      itemStats: { evade_chance: 0 },
      affixes: [],
    },
    amulet: {
      itemType: 'Amulet',
      itemRarity: 'common',
      subRarity: 'low',
      statDescriptions: ['Bonus Damage 0%', 'Damage Reduction 0%'],
      itemStats: { bonus_damage: 0, damage_reduction: 0 },
      affixes: [],
    },
    ring: {
      itemType: 'Ring',
      itemRarity: 'common',
      subRarity: 'low',
      statDescriptions: ['Crit Chance 0%', 'Crit Damage 0%'],
      itemStats: { crit_chance: 0, crit_damage: 0 },
      affixes: [],
    },
    sword: {
      itemType: 'Sword',
      itemRarity: 'common',
      subRarity: 'low',
      statDescriptions: ['Attack 0', 'Bonus Damage 0%', 'Attack Cooldown -0ms'],
      itemStats: { attack: 0, bonus_damage: 0, attack_speed: 0 },
      affixes: [],
    },
  };
}
