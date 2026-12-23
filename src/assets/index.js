/* Centralized Vite asset loader using import.meta.glob so all ~213 assets are resolved
 * without manual import lists or typo risks (fixes the legacy `amuletareHigh` crash). */
import swordHitSound from './sounds/sword-hit.ogg';
import swordHitArmorSound from './sounds/sword-hit-armor.wav';

const imageModules = import.meta.glob('./images/**/*.{webp,jpg,jpeg,png}', {
  eager: true,
  import: 'default',
});

const IMAGES = {};
for (const [path, url] of Object.entries(imageModules)) {
  const key = path.replace('./images/', '');
  IMAGES[key] = url;
}

export const SND_SWORD_HIT = swordHitSound;
export const SND_SWORD_HIT_ARMOR = swordHitArmorSound;

export function img(relativePath) {
  const asset = IMAGES[relativePath];
  if (!asset) {
    console.warn(`[assets] Missing image: ${relativePath}`);
    return '';
  }
  return asset;
}

export function getHeroNeutralImage(gender) {
  return img(`hero/hero_${gender}_neutral.jpg`);
}

export function getHeroCombatImage(gender, armorRarity = 'common', enchantmentId = 'none') {
  const rarity = armorRarity === 'perfectLegendary' ? 'legendary' : armorRarity;
  const ench = (enchantmentId || 'none').toLowerCase();
  return img(`hero/${gender}_combat_${rarity}_${ench}.webp`);
}

export function getItemImage(item) {
  if (!item) return '';
  if (item.itemType === 'Chest') {
    return getChestImage(item.itemRarity);
  }
  const type = item.itemType.toLowerCase();
  const rarity = item.itemRarity;
  const sub = rarity === 'perfectLegendary' ? 'high' : (item.subRarity || 'low');
  return img(`items/${type}_${rarity}_${sub}.webp`);
}

export function getChestImage(rarity = 'common') {
  return img(`items/chest_${rarity}.webp`);
}
