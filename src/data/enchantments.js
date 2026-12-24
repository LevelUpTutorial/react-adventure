/* Weapon enchantments. Effects are computed purely from the hero's `current_enchantment`
 * instead of mutating module-level global arrays. */

export const ID_NONE = 'none';
export const ID_FIRE = 'Fire';
export const ID_ICE = 'Ice';
export const ID_LIGHTNING = 'Lightning';

export const ENCHANTMENTS = {
  [ID_NONE]: {
    id: ID_NONE,
    label: 'None',
    shortDesc: 'No bonus (challenge)',
    accent: '#94a3b8',
    critDamage: 0,
    reflectDamage: 0,
    evadeChance: 0,
    attackSpeedBonus: 0, // subtracted from attack_speed
    iceSlowMs: 0,
    stunChance: 0,
  },
  [ID_FIRE]: {
    id: ID_FIRE,
    label: 'Fire',
    shortDesc: '+100% Crit Dmg · 10% Reflect',
    accent: '#f97316',
    critDamage: 100,
    reflectDamage: 10,
    evadeChance: 0,
    attackSpeedBonus: 0,
    iceSlowMs: 0,
    stunChance: 0,
  },
  [ID_ICE]: {
    id: ID_ICE,
    label: 'Ice',
    shortDesc: 'Wider Parry · Slows enemy',
    accent: '#38bdf8',
    critDamage: 0,
    reflectDamage: 0,
    evadeChance: 10,
    attackSpeedBonus: 0,
    iceSlowMs: 600,
    stunChance: 0,
  },
  [ID_LIGHTNING]: {
    id: ID_LIGHTNING,
    label: 'Lightning',
    shortDesc: '-0.3s Cooldown · 30% Stun',
    accent: '#facc15',
    critDamage: 0,
    reflectDamage: 0,
    evadeChance: 0,
    attackSpeedBonus: 300,
    iceSlowMs: 0,
    stunChance: 30,
  },
};

export const ENCHANTMENT_LIST = [
  ENCHANTMENTS[ID_NONE],
  ENCHANTMENTS[ID_FIRE],
  ENCHANTMENTS[ID_ICE],
  ENCHANTMENTS[ID_LIGHTNING],
];

export function getEnchantment(id) {
  return ENCHANTMENTS[id] || ENCHANTMENTS[ID_NONE];
}
