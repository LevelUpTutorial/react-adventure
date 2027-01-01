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

const PRELOADED_URLS = new Set();

export function preloadImages(urls) {
  if (typeof Image === 'undefined' || !Array.isArray(urls)) return;
  for (const url of urls) {
    if (!url || PRELOADED_URLS.has(url)) continue;
    PRELOADED_URLS.add(url);
    const loader = new Image();
    loader.decoding = 'async';
    loader.src = url;
  }
}

export function getHeroNeutralImage(gender) {
  const normalizedGender = String(gender || 'male').toLowerCase() === 'female' ? 'female' : 'male';
  return IMAGES[`hero/hero_${normalizedGender}_neutral.jpg`] || img(`hero/hero_${normalizedGender}_neutral.jpg`);
}

export function getHeroCombatImage(gender, armorRarity = 'common', enchantmentId = 'none') {
  const normalizedGender = String(gender || 'male').toLowerCase() === 'female' ? 'female' : 'male';
  const rawRarity = String(armorRarity || 'common');
  const rarity = rawRarity === 'perfectLegendary' ? 'legendary' : rawRarity.toLowerCase();
  const ench = String(enchantmentId || 'none').toLowerCase();

  const candidates = [
    `hero/${normalizedGender}_combat_${rarity}_${ench}.webp`,
    `hero/${normalizedGender}_combat_common_${ench}.webp`,
    `hero/${normalizedGender}_combat_${rarity}_none.webp`,
    `hero/${normalizedGender}_combat_common_none.webp`,
    `hero/hero_${normalizedGender}_neutral.jpg`,
  ];

  for (const key of candidates) {
    if (IMAGES[key]) {
      return IMAGES[key];
    }
  }
  return img(candidates[0]);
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

export {
  MUSIC_FILENAME_REGEX,
  MUSIC_LOCATION_IDS,
  MUSIC_TRACKS_BY_LOCATION,
  TITLE_MUSIC_ID,
  compareMusicFilenames,
  getMusicTracksForLocation,
  groupMusicTracksByLocation,
  parseMusicFilename,
} from './music.js';

export {
  SFX_FILES_BY_KEY,
  SFX_KEYS,
  SFX_SUPPORTED_EXTENSIONS,
  compareSfxFilenames,
  getDiscoveredSfxEntries,
  getSfxFilesForKey,
  groupSfxFilesByKey,
  parseSfxFilename,
} from './sounds.js';
