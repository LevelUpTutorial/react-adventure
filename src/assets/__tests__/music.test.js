import { describe, it, expect } from 'vitest';
import {
  MUSIC_FILENAME_REGEX,
  MUSIC_LOCATION_IDS,
  MUSIC_TRACKS_BY_LOCATION,
  TITLE_MUSIC_ID,
  compareMusicFilenames,
  getMusicTracksForLocation,
  groupMusicTracksByLocation,
  parseMusicFilename,
} from '@/assets/music.js';
import * as assetsIndex from '@/assets/index.js';

describe('drop-in background music discovery & grouping (src/assets/music.js)', () => {
  it('re-exports music discovery API cleanly from src/assets/index.js and initializes all 10 locations (title + city + act1..act8)', () => {
    expect(assetsIndex.TITLE_MUSIC_ID).toBe(TITLE_MUSIC_ID);
    expect(assetsIndex.MUSIC_LOCATION_IDS).toBe(MUSIC_LOCATION_IDS);
    expect(assetsIndex.MUSIC_FILENAME_REGEX).toBe(MUSIC_FILENAME_REGEX);
    expect(assetsIndex.MUSIC_TRACKS_BY_LOCATION).toBe(MUSIC_TRACKS_BY_LOCATION);
    expect(assetsIndex.parseMusicFilename).toBe(parseMusicFilename);
    expect(assetsIndex.groupMusicTracksByLocation).toBe(groupMusicTracksByLocation);
    expect(assetsIndex.getMusicTracksForLocation).toBe(getMusicTracksForLocation);

    expect(TITLE_MUSIC_ID).toBe('title');
    expect(MUSIC_LOCATION_IDS).toEqual([
      'title',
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

    for (const locId of MUSIC_LOCATION_IDS) {
      expect(Array.isArray(MUSIC_TRACKS_BY_LOCATION[locId])).toBe(true);
      expect(getMusicTracksForLocation(locId)).toBe(MUSIC_TRACKS_BY_LOCATION[locId]);
    }
    expect(getMusicTracksForLocation('unknown')).toEqual([]);
    expect(getMusicTracksForLocation(null)).toEqual([]);
    expect(getMusicTracksForLocation('act1', null)).toEqual([]);
  });

  it('parses valid title, city, and act1..act8 filenames across all supported formats (case-insensitive) and rejects invalid names', () => {
    expect(parseMusicFilename('./music/title.mp3')).toEqual({
      locationId: 'title',
      filename: 'title.mp3',
      extension: 'mp3',
    });
    expect(parseMusicFilename('./music/title_overture_01.m4a')).toEqual({
      locationId: 'title',
      filename: 'title_overture_01.m4a',
      extension: 'm4a',
    });
    expect(parseMusicFilename('./music/TITLE-Eclipse.OPUS')).toEqual({
      locationId: 'title',
      filename: 'TITLE-Eclipse.OPUS',
      extension: 'opus',
    });
    expect(parseMusicFilename('./music/city.mp3')).toEqual({
      locationId: 'city',
      filename: 'city.mp3',
      extension: 'mp3',
    });
    expect(parseMusicFilename('./music/city_hearthvale_01.ogg')).toEqual({
      locationId: 'city',
      filename: 'city_hearthvale_01.ogg',
      extension: 'ogg',
    });
    expect(parseMusicFilename('./music/CITY-Night.M4A')).toEqual({
      locationId: 'city',
      filename: 'CITY-Night.M4A',
      extension: 'm4a',
    });
    expect(parseMusicFilename('./music/act1.opus')).toEqual({
      locationId: 'act1',
      filename: 'act1.opus',
      extension: 'opus',
    });
    expect(parseMusicFilename('music\\ACT8-eclipse_gate.WAV')).toEqual({
      locationId: 'act8',
      filename: 'ACT8-eclipse_gate.WAV',
      extension: 'wav',
    });
    expect(parseMusicFilename('act4_dark-woods_2.mp3')).toEqual({
      locationId: 'act4',
      filename: 'act4_dark-woods_2.mp3',
      extension: 'mp3',
    });

    // Invalid filenames and unsupported extensions must return null
    const invalidInputs = [
      '',
      null,
      undefined,
      './music/README.txt',
      './music/.gitkeep',
      './music/title_.mp3',
      './music/title-.ogg',
      './music/title2.mp3',
      './music/my_title.mp3',
      './music/title.flac',
      './music/act0.mp3',
      './music/act9.mp3',
      './music/act10.mp3',
      './music/act11_extra.mp3',
      './music/city2.mp3',
      './music/city_.mp3',
      './music/act1-.ogg',
      './music/boss_act1.mp3',
      './music/theme.mp3',
      './music/act1.flac',
      './music/act2.mp4',
      './music/city.txt',
    ];
    for (const bad of invalidInputs) {
      expect(parseMusicFilename(bad)).toBeNull();
    }
  });

  it('groups 0, 1, and 2+ tracks deterministically per location (including title) with natural sorting and ignores invalid entries', () => {
    const mockGlob = {
      './music/README.txt': '/assets/README.txt',
      './music/act0_invalid.mp3': '/assets/act0_invalid.mp3',
      './music/act9_invalid.mp3': '/assets/act9_invalid.mp3',
      './music/act10_invalid.mp3': '/assets/act10_invalid.mp3',
      './music/random_song.mp3': '/assets/random_song.mp3',
      './music/act2_empty_url.mp3': '',
      './music/act2_non_string.mp3': null,
      // 2+ tracks for title (unsorted numeric order to verify natural sort)
      './music/title_10.m4a': '/assets/title_10.m4a',
      './music/title_2.ogg': '/assets/title_2.ogg',
      './music/title_1.mp3': '/assets/title_1.mp3',
      './music/title.opus': '/assets/title.opus',
      // 1 track for city
      './music/city.mp3': '/assets/city.mp3',
      // 0 tracks for act2, act4, act5, act6, act7
      // 2+ tracks for act1 (unsorted numeric order to verify natural sort)
      './music/act1_10.mp3': '/assets/act1_10.mp3',
      './music/act1_2.mp3': '/assets/act1_2.mp3',
      './music/act1_1.ogg': '/assets/act1_1.ogg',
      './music/act1.mp3': '/assets/act1.mp3',
      // 2 tracks for act3
      './music/act3-wind.opus': '/assets/act3-wind.opus',
      './music/act3-crystal.m4a': '/assets/act3-crystal.m4a',
      // 1 track for act8 with uppercase prefix
      './music/ACT8_Eclipse.wav': '/assets/ACT8_Eclipse.wav',
    };

    const grouped = groupMusicTracksByLocation(mockGlob);

    // Every location key exists
    expect(Object.keys(grouped)).toEqual([...MUSIC_LOCATION_IDS]);

    // 2+-track title bucket sorted naturally
    expect(grouped.title.map((t) => t.filename)).toEqual([
      'title.opus',
      'title_1.mp3',
      'title_2.ogg',
      'title_10.m4a',
    ]);

    // 1-track title bucket
    const singleTitle = groupMusicTracksByLocation({
      './music/title_main.m4a': '/assets/title_main.m4a',
    });
    expect(singleTitle.title).toHaveLength(1);
    expect(singleTitle.title[0]).toEqual({
      id: 'title_main.m4a',
      locationId: 'title',
      filename: 'title_main.m4a',
      extension: 'm4a',
      url: '/assets/title_main.m4a',
    });

    // 1-track locations
    expect(grouped.city).toHaveLength(1);
    expect(grouped.city[0]).toEqual({
      id: 'city.mp3',
      locationId: 'city',
      filename: 'city.mp3',
      extension: 'mp3',
      url: '/assets/city.mp3',
    });
    expect(grouped.act8).toHaveLength(1);
    expect(grouped.act8[0].url).toBe('/assets/ACT8_Eclipse.wav');

    // 0-track locations
    for (const emptyLoc of ['act2', 'act4', 'act5', 'act6', 'act7']) {
      expect(grouped[emptyLoc]).toEqual([]);
    }

    // 2+-track locations sorted naturally
    expect(grouped.act1.map((t) => t.filename)).toEqual([
      'act1.mp3',
      'act1_1.ogg',
      'act1_2.mp3',
      'act1_10.mp3',
    ]);
    expect(grouped.act3.map((t) => t.filename)).toEqual([
      'act3-crystal.m4a',
      'act3-wind.opus',
    ]);

    // Natural sort tie-breakers are deterministic
    expect(compareMusicFilenames('act1_2.mp3', 'act1_10.mp3')).toBeLessThan(0);
    expect(compareMusicFilenames('act1_a.mp3', 'act1_a.mp3')).toBe(0);
    expect(compareMusicFilenames('act1_A.mp3', 'act1_a.mp3')).not.toBe(0);

    // Empty/null map produces clean 0-track catalog (including 0 title tracks)
    const emptyCatalog = groupMusicTracksByLocation(null);
    for (const locId of MUSIC_LOCATION_IDS) {
      expect(emptyCatalog[locId]).toEqual([]);
    }
  });
});
