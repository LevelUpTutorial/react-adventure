/* Automatic drop-in background music discovery & deterministic location grouping.
 * Uses Vite URL-only globbing so audio bytes stay as standalone streamed assets
 * instead of being inlined into the JavaScript bundle. */

export const TITLE_MUSIC_ID = 'title';

export const MUSIC_LOCATION_IDS = Object.freeze([
  TITLE_MUSIC_ID,
  'city',
  'act1',
  'act2',
  'act3',
  'act4',
  'act5',
  'act6',
  'act7',
  'act8',
]);

export const MUSIC_FILENAME_REGEX = /^(title|city|act[1-8])(?:[_-].+)?\.(mp3|m4a|ogg|opus|wav)$/i;

const EMPTY_TRACK_LIST = Object.freeze([]);

const discoveredMusicModules = import.meta.glob('./music/*.{mp3,m4a,ogg,opus,wav}', {
  query: '?url',
  import: 'default',
  eager: true,
});

function extractFilename(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) return '';
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || '';
}

export function parseMusicFilename(filePath) {
  const filename = extractFilename(filePath);
  if (!filename) return null;
  const match = MUSIC_FILENAME_REGEX.exec(filename);
  if (!match) return null;
  return Object.freeze({
    locationId: match[1].toLowerCase(),
    filename,
    extension: match[2].toLowerCase(),
  });
}

function splitStem(filename) {
  const dot = filename.lastIndexOf('.');
  return dot > 0 ? filename.slice(0, dot) : filename;
}

export function compareMusicFilenames(a, b) {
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

export function groupMusicTracksByLocation(moduleMap) {
  const buckets = {};
  for (const locationId of MUSIC_LOCATION_IDS) {
    buckets[locationId] = [];
  }

  if (moduleMap && typeof moduleMap === 'object') {
    for (const [filePath, url] of Object.entries(moduleMap)) {
      if (typeof url !== 'string' || url.length === 0) continue;
      const parsed = parseMusicFilename(filePath);
      if (!parsed || !buckets[parsed.locationId]) continue;
      buckets[parsed.locationId].push(Object.freeze({
        id: parsed.filename,
        locationId: parsed.locationId,
        filename: parsed.filename,
        extension: parsed.extension,
        url,
      }));
    }
  }

  const catalog = {};
  for (const locationId of MUSIC_LOCATION_IDS) {
    buckets[locationId].sort((a, b) => compareMusicFilenames(a.filename, b.filename));
    catalog[locationId] = Object.freeze(buckets[locationId]);
  }
  return Object.freeze(catalog);
}

export const MUSIC_TRACKS_BY_LOCATION = groupMusicTracksByLocation(discoveredMusicModules);

export function getMusicTracksForLocation(locationId, catalog = MUSIC_TRACKS_BY_LOCATION) {
  if (!locationId || !catalog || typeof catalog !== 'object') {
    return EMPTY_TRACK_LIST;
  }
  const tracks = catalog[locationId];
  return Array.isArray(tracks) ? tracks : EMPTY_TRACK_LIST;
}
