/* Automatic drop-in SFX file discovery & deterministic key/variant grouping.
 * Uses Vite URL-only globbing so audio bytes stay out of the main JS bundle
 * and are fetched on demand only when bandwidth is sufficient. */

export const SFX_SUPPORTED_EXTENSIONS = Object.freeze([
  'mp3',
  'm4a',
  'ogg',
  'opus',
  'wav',
]);

/* Canonical lowercase snake_case keys covering every distinct SFX branch in src/engine/audio.js */
export const SFX_KEYS = Object.freeze([
  // Hero strikes & class rhythm mechanics
  'hit_good',
  'hit_good_crit',
  'hit_perfect',
  'hit_perfect_crit',
  'hit_counter',
  'charge_start',
  'charge_ready',
  'hit_heavy',
  'hit_heavy_crit',
  'followup_spawn',
  'hit_followup',
  'hit_followup_crit',
  'hero_miss',
  'hero_evade',

  // Enemy hits, Active Parry & shield break
  'enemy_hit',
  'enemy_hit_heavy',
  'enemy_hit_blocked',
  'parry_normal',
  'parry_tight',
  'parry_whiff',
  'parry_lockout',
  'shield_shatter',

  // Enemy archetype telegraphs & boss entrances
  'enemy_enrage',
  'caster_cast',
  'disruption_landed',
  'disruption_interrupted',
  'counter_stance_warn',
  'counter_stance_active',
  'boss_entry_miniboss',
  'boss_entry_act',

  // Weapon enchantment swaps
  'enchant_fire',
  'enchant_ice',
  'enchant_lightning',
  'enchant_none',

  // Combo-spending skills
  'skill_tactical_surge',
  'skill_tactical_surge_interrupt',
  'skill_blood_pact',
  'skill_no_mercy',
  'skill_cast',

  // Combo milestones, low-HP heartbeat & breather heal
  'combo_milestone_15',
  'combo_milestone_25',
  'combo_milestone_50',
  'low_hp_heartbeat',
  'miniboss_heal',

  // Level-up, upgrade picks & rerolls
  'level_up',
  'upgrade_pick_standard',
  'upgrade_pick_pity',
  'upgrade_pick_jackpot',
  'upgrade_reroll',

  // Chest reveal, rarity loot drops, salvage & reforge
  'chest_tap',
  'loot_drop_common',
  'loot_drop_uncommon',
  'loot_drop_rare',
  'loot_drop_epic',
  'loot_drop_legendary',
  'loot_drop_perfect_legendary',
  'salvage_essence_normal',
  'salvage_essence_legendary',
  'salvage_essence_perfect',
  'reforge_standard',
  'reforge_rarity_up',
  'reforge_perfect',

  // Run outcome stings
  'run_victory',
  'run_defeat',
  'run_retreat',
]);

const SFX_KEY_SET = new Set(SFX_KEYS);
/* Longest keys first so e.g. `hit_good_crit_01.ogg` matches `hit_good_crit` instead of `hit_good`. */
const SFX_KEYS_BY_LENGTH_DESC = Object.freeze(
  [...SFX_KEYS].sort((a, b) => b.length - a.length),
);

const SFX_FILENAME_EXT_REGEX = /^(.+)\.(mp3|m4a|ogg|opus|wav)$/i;
const SFX_VARIANT_REGEX = /^[a-z0-9][a-z0-9_-]*$/i;

const EMPTY_SFX_LIST = Object.freeze([]);

const discoveredSfxModules = import.meta.glob('./sounds/*.{mp3,m4a,ogg,opus,wav}', {
  query: '?url',
  import: 'default',
  eager: true,
});

function extractFilename(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) return '';
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || '';
}

function splitStem(filename) {
  const dot = filename.lastIndexOf('.');
  return dot > 0 ? filename.slice(0, dot) : filename;
}

export function compareSfxFilenames(a, b) {
  const left = String(a || '');
  const right = String(b || '');
  const leftStem = splitStem(left);
  const rightStem = splitStem(right);
  const stemPrimary = leftStem.localeCompare(rightStem, 'en', { numeric: true, sensitivity: 'base' });
  if (stemPrimary !== 0) return stemPrimary;
  const primary = left.localeCompare(right, 'en', { numeric: true, sensitivity: 'base' });
  if (primary !== 0) return primary;
  const secondary = left.localeCompare(right, 'en', { numeric: true });
  if (secondary !== 0) return secondary;
  return left < right ? -1 : (left > right ? 1 : 0);
}

/* Parses exact `<sfx_key>.<ext>` or variant `<sfx_key>_<variant>.<ext>` filenames (case-insensitive).
 * Unrecognized files (e.g. legacy `sword-hit.ogg`, `sword-hit-armor.wav`, `README.md`) return null. */
export function parseSfxFilename(filePath) {
  const filename = extractFilename(filePath);
  if (!filename) return null;
  const extMatch = SFX_FILENAME_EXT_REGEX.exec(filename);
  if (!extMatch) return null;

  const rawStem = extMatch[1];
  const stem = rawStem.toLowerCase();
  const extension = extMatch[2].toLowerCase();

  if (SFX_KEY_SET.has(stem)) {
    return Object.freeze({
      key: stem,
      variant: null,
      filename,
      extension,
    });
  }

  for (const key of SFX_KEYS_BY_LENGTH_DESC) {
    const prefix = `${key}_`;
    if (stem.startsWith(prefix)) {
      const variant = rawStem.slice(prefix.length);
      if (!variant || !SFX_VARIANT_REGEX.test(variant)) {
        return null;
      }
      return Object.freeze({
        key,
        variant: variant.toLowerCase(),
        filename,
        extension,
      });
    }
  }

  return null;
}

export function groupSfxFilesByKey(moduleMap) {
  const buckets = {};
  for (const key of SFX_KEYS) {
    buckets[key] = [];
  }

  if (moduleMap && typeof moduleMap === 'object') {
    for (const [filePath, url] of Object.entries(moduleMap)) {
      if (typeof url !== 'string' || url.length === 0) continue;
      const parsed = parseSfxFilename(filePath);
      if (!parsed || !buckets[parsed.key]) continue;
      buckets[parsed.key].push(Object.freeze({
        id: parsed.filename,
        key: parsed.key,
        variant: parsed.variant,
        filename: parsed.filename,
        extension: parsed.extension,
        url,
      }));
    }
  }

  const catalog = {};
  for (const key of SFX_KEYS) {
    buckets[key].sort((a, b) => compareSfxFilenames(a.filename, b.filename));
    catalog[key] = Object.freeze(buckets[key]);
  }
  return Object.freeze(catalog);
}

export const SFX_FILES_BY_KEY = groupSfxFilesByKey(discoveredSfxModules);

export function getSfxFilesForKey(sfxKey, catalog = SFX_FILES_BY_KEY) {
  if (!sfxKey || !catalog || typeof catalog !== 'object') {
    return EMPTY_SFX_LIST;
  }
  const files = catalog[sfxKey];
  return Array.isArray(files) ? files : EMPTY_SFX_LIST;
}

export function getDiscoveredSfxEntries(catalog = SFX_FILES_BY_KEY) {
  if (!catalog || typeof catalog !== 'object') {
    return EMPTY_SFX_LIST;
  }
  const entries = [];
  const seenUrls = new Set();
  for (const list of Object.values(catalog)) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || typeof item.url !== 'string' || item.url.length === 0) continue;
      if (seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      entries.push(item);
    }
  }
  return Object.freeze(entries);
}
