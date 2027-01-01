import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  SFX_FILES_BY_KEY,
  SFX_KEYS,
  SFX_SUPPORTED_EXTENSIONS,
  compareSfxFilenames,
  getDiscoveredSfxEntries,
  getSfxFilesForKey,
  groupSfxFilesByKey,
  parseSfxFilename,
} from '@/assets/sounds.js';
import * as assetsIndex from '@/assets/index.js';

describe('drop-in SFX discovery & filename parsing (src/assets/sounds.js)', () => {
  it('re-exports drop-in SFX helpers cleanly from src/assets/index.js while preserving legacy SND_SWORD_* exports', () => {
    expect(assetsIndex.SFX_KEYS).toBe(SFX_KEYS);
    expect(assetsIndex.SFX_FILES_BY_KEY).toBe(SFX_FILES_BY_KEY);
    expect(assetsIndex.SFX_SUPPORTED_EXTENSIONS).toBe(SFX_SUPPORTED_EXTENSIONS);
    expect(assetsIndex.parseSfxFilename).toBe(parseSfxFilename);
    expect(assetsIndex.groupSfxFilesByKey).toBe(groupSfxFilesByKey);
    expect(assetsIndex.getSfxFilesForKey).toBe(getSfxFilesForKey);
    expect(assetsIndex.getDiscoveredSfxEntries).toBe(getDiscoveredSfxEntries);
    expect(assetsIndex.compareSfxFilenames).toBe(compareSfxFilenames);

    // Legacy exports must remain intact
    expect(typeof assetsIndex.SND_SWORD_HIT).toBe('string');
    expect(assetsIndex.SND_SWORD_HIT.length).toBeGreaterThan(0);
    expect(typeof assetsIndex.SND_SWORD_HIT_ARMOR).toBe('string');
    expect(assetsIndex.SND_SWORD_HIT_ARMOR.length).toBeGreaterThan(0);

    // Every SFX key is unique, lowercase snake_case, and initialized in SFX_FILES_BY_KEY
    const unique = new Set(SFX_KEYS);
    expect(unique.size).toBe(SFX_KEYS.length);
    for (const key of SFX_KEYS) {
      expect(key).toMatch(/^[a-z0-9]+(?:_[a-z0-9]+)*$/);
      expect(Array.isArray(SFX_FILES_BY_KEY[key])).toBe(true);
    }

    // Legacy sword-hit.ogg and sword-hit-armor.wav are ignored by drop-in discovery
    expect(getDiscoveredSfxEntries()).toEqual([]);
    expect(getSfxFilesForKey('unknown_key')).toEqual([]);
    expect(getSfxFilesForKey(null)).toEqual([]);
    expect(getSfxFilesForKey('parry_tight', null)).toEqual([]);
  });

  it('parses exact filenames, numbered/named variants, longest-prefix keys, and ignores unrecognized/legacy files', () => {
    expect(parseSfxFilename('./sounds/parry_tight.ogg')).toEqual({
      key: 'parry_tight',
      variant: null,
      filename: 'parry_tight.ogg',
      extension: 'ogg',
    });
    expect(parseSfxFilename('./sounds/parry_tight_01.ogg')).toEqual({
      key: 'parry_tight',
      variant: '01',
      filename: 'parry_tight_01.ogg',
      extension: 'ogg',
    });
    expect(parseSfxFilename('./sounds/PARRY_TIGHT_Crystal.M4A')).toEqual({
      key: 'parry_tight',
      variant: 'crystal',
      filename: 'PARRY_TIGHT_Crystal.M4A',
      extension: 'm4a',
    });

    // Longest-prefix disambiguation: hit_good_crit must beat hit_good
    expect(parseSfxFilename('./sounds/hit_good_crit.wav')).toEqual({
      key: 'hit_good_crit',
      variant: null,
      filename: 'hit_good_crit.wav',
      extension: 'wav',
    });
    expect(parseSfxFilename('./sounds/hit_good_crit_02.opus')).toEqual({
      key: 'hit_good_crit',
      variant: '02',
      filename: 'hit_good_crit_02.opus',
      extension: 'opus',
    });
    expect(parseSfxFilename('./sounds/hit_good_01.mp3')).toEqual({
      key: 'hit_good',
      variant: '01',
      filename: 'hit_good_01.mp3',
      extension: 'mp3',
    });
    expect(parseSfxFilename('sounds\\skill_tactical_surge_interrupt_alt.ogg')).toEqual({
      key: 'skill_tactical_surge_interrupt',
      variant: 'alt',
      filename: 'skill_tactical_surge_interrupt_alt.ogg',
      extension: 'ogg',
    });

    // Unrecognized, legacy, malformed, and unsupported files must return null
    const invalidInputs = [
      '',
      null,
      undefined,
      './sounds/README.md',
      './sounds/sword-hit.ogg',
      './sounds/sword-hit-armor.wav',
      './sounds/unknown_sound.ogg',
      './sounds/parry_tight_.ogg',
      './sounds/parry_tight__01.ogg',
      './sounds/parry_tight-01.ogg',
      './sounds/parry_tight.flac',
      './sounds/parry_tight.txt',
      './sounds/parry_tight_bad name.ogg',
    ];
    for (const bad of invalidInputs) {
      expect(parseSfxFilename(bad)).toBeNull();
    }
  });

  it('groups single and multi-variant SFX files naturally, ignores invalid entries, and lists only discovered files', () => {
    const mockGlob = {
      './sounds/README.md': '/assets/README.md',
      './sounds/sword-hit.ogg': '/assets/sword-hit.ogg',
      './sounds/sword-hit-armor.wav': '/assets/sword-hit-armor.wav',
      './sounds/unrecognized_fx.ogg': '/assets/unrecognized_fx.ogg',
      './sounds/parry_normal_empty.ogg': '',
      './sounds/parry_normal_null.ogg': null,
      // Single file
      './sounds/level_up.m4a': '/assets/level_up.m4a',
      // Multiple variants (unsorted numeric order)
      './sounds/parry_tight_10.ogg': '/assets/parry_tight_10.ogg',
      './sounds/parry_tight_2.ogg': '/assets/parry_tight_2.ogg',
      './sounds/parry_tight_1.ogg': '/assets/parry_tight_1.ogg',
      './sounds/parry_tight.ogg': '/assets/parry_tight.ogg',
      // Longest-prefix sibling keys
      './sounds/hit_good.ogg': '/assets/hit_good.ogg',
      './sounds/hit_good_crit_01.ogg': '/assets/hit_good_crit_01.ogg',
    };

    const grouped = groupSfxFilesByKey(mockGlob);

    expect(grouped.level_up).toHaveLength(1);
    expect(grouped.level_up[0]).toEqual({
      id: 'level_up.m4a',
      key: 'level_up',
      variant: null,
      filename: 'level_up.m4a',
      extension: 'm4a',
      url: '/assets/level_up.m4a',
    });

    expect(grouped.parry_tight.map((e) => e.filename)).toEqual([
      'parry_tight.ogg',
      'parry_tight_1.ogg',
      'parry_tight_2.ogg',
      'parry_tight_10.ogg',
    ]);
    expect(grouped.hit_good.map((e) => e.filename)).toEqual(['hit_good.ogg']);
    expect(grouped.hit_good_crit.map((e) => e.filename)).toEqual(['hit_good_crit_01.ogg']);
    expect(grouped.parry_normal).toEqual([]);

    const discovered = getDiscoveredSfxEntries(grouped);
    expect(discovered).toHaveLength(7);
    expect(discovered.every((item) => item.url.startsWith('/assets/'))).toBe(true);
    expect(compareSfxFilenames('parry_tight_2.ogg', 'parry_tight_10.ogg')).toBeLessThan(0);
    expect(getDiscoveredSfxEntries(null)).toEqual([]);
  });

  it('documents every canonical SFX key in src/assets/sounds/README.md', () => {
    const readmePath = path.resolve(process.cwd(), 'src/assets/sounds/README.md');
    const readmeText = fs.readFileSync(readmePath, 'utf8');

    for (const key of SFX_KEYS) {
      expect(readmeText).toContain(`\`${key}\``);
    }
    expect(readmeText).toContain('sword-hit.ogg');
    expect(readmeText).toContain('sword-hit-armor.wav');
  });
});
