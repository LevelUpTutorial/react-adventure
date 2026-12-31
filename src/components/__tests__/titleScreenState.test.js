import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NAME,
  GAME_MODES,
  GENDER_FEMALE,
  GENDER_MALE,
  SAVE_COMPATIBILITY,
} from '../../data/constants.js';
import {
  getActionDockModel,
  getModeSlotCount,
  getSlotSummary,
  sanitizeHeroName,
} from '../titleScreenState.js';

function makeSave({
  name = DEFAULT_NAME,
  gender = GENDER_MALE,
  gameMode = GAME_MODES.SOFTCORE,
  level = 10,
  act = 3,
  health = 320,
  hardcoreDead = false,
  compatability = SAVE_COMPATIBILITY,
} = {}) {
  return {
    compatability,
    gameMode,
    hardcoreDead,
    acts_progression: act,
    hero: {
      name,
      gender,
      level,
      health,
    },
  };
}

describe('titleScreenState', () => {
  it('sanitizes blank or non-string hero names to DEFAULT_NAME', () => {
    expect(sanitizeHeroName('  Aldric  ')).toBe('Aldric');
    expect(sanitizeHeroName('   ')).toBe(DEFAULT_NAME);
    expect(sanitizeHeroName('')).toBe(DEFAULT_NAME);
    expect(sanitizeHeroName(null)).toBe(DEFAULT_NAME);
  });

  it('counts only loadable save slots independently per mode', () => {
    const savedGames = {
      [GAME_MODES.SOFTCORE]: {
        [GENDER_MALE]: makeSave({ gender: GENDER_MALE, gameMode: GAME_MODES.SOFTCORE }),
        [GENDER_FEMALE]: makeSave({
          gender: GENDER_FEMALE,
          gameMode: GAME_MODES.SOFTCORE,
          compatability: SAVE_COMPATIBILITY - 1,
        }),
      },
      [GAME_MODES.HARDCORE]: {
        [GENDER_MALE]: makeSave({
          gender: GENDER_MALE,
          gameMode: GAME_MODES.HARDCORE,
          hardcoreDead: true,
        }),
        [GENDER_FEMALE]: makeSave({
          gender: GENDER_FEMALE,
          gameMode: GAME_MODES.HARDCORE,
          level: 14,
          act: 4,
        }),
      },
    };

    expect(getModeSlotCount(savedGames, GAME_MODES.SOFTCORE)).toBe(1);
    expect(getModeSlotCount(savedGames, GAME_MODES.HARDCORE)).toBe(1);
  });

  it('formats occupied and empty slot summaries for Softcore and Hardcore', () => {
    const scSave = makeSave({ name: 'Aldric', level: 10, act: 3, gameMode: GAME_MODES.SOFTCORE });
    const hcSave = makeSave({ name: 'Lyra', level: 14, act: 4, gameMode: GAME_MODES.HARDCORE });

    expect(getSlotSummary(scSave, GAME_MODES.SOFTCORE)).toEqual({
      isOccupied: true,
      heroName: 'Aldric',
      level: 10,
      actNumber: 3,
      statusPillLabel: 'SC Lv 10 · Act 3',
    });

    expect(getSlotSummary(null, GAME_MODES.SOFTCORE)).toEqual({
      isOccupied: false,
      heroName: null,
      level: null,
      actNumber: null,
      statusPillLabel: 'SC Empty',
    });

    expect(getSlotSummary(hcSave, GAME_MODES.HARDCORE)).toEqual({
      isOccupied: true,
      heroName: 'Lyra',
      level: 14,
      actNumber: 4,
      statusPillLabel: 'HC Lv 14 · Act 4',
    });

    expect(
      getSlotSummary(
        makeSave({ gameMode: GAME_MODES.HARDCORE, health: 0 }),
        GAME_MODES.HARDCORE,
      ),
    ).toEqual({
      isOccupied: false,
      heroName: null,
      level: null,
      actNumber: null,
      statusPillLabel: 'HC Empty',
    });
  });

  it('builds context-aware Action Dock models across all 4 mode × occupancy states', () => {
    const savedGames = {
      [GAME_MODES.SOFTCORE]: {
        [GENDER_MALE]: makeSave({
          name: 'Aldric',
          gender: GENDER_MALE,
          gameMode: GAME_MODES.SOFTCORE,
          level: 10,
          act: 3,
        }),
        [GENDER_FEMALE]: null,
      },
      [GAME_MODES.HARDCORE]: {
        [GENDER_MALE]: null,
        [GENDER_FEMALE]: makeSave({
          name: 'Lyra',
          gender: GENDER_FEMALE,
          gameMode: GAME_MODES.HARDCORE,
          level: 14,
          act: 4,
        }),
      },
    };

    // 1. Softcore + occupied slot
    const scOccupied = getActionDockModel({
      gameMode: GAME_MODES.SOFTCORE,
      gender: GENDER_MALE,
      savedGames,
    });
    expect(scOccupied.hasSave).toBe(true);
    expect(scOccupied.isHardcore).toBe(false);
    expect(scOccupied.requiresOverwriteConfirm).toBe(true);
    expect(scOccupied.eyebrow).toBe('SELECTED: Vanguard (Level 10 · Act 3)');
    expect(scOccupied.primaryLabel).toBe('CONTINUE EXPEDITION');
    expect(scOccupied.primarySubLabel).toBe('Play Aldric · Act 3');
    expect(scOccupied.secondaryLabel).toBe('Start New Adventure');
    expect(scOccupied.secondarySubLabel).toBe('Replaces current Softcore Vanguard save');
    expect(scOccupied.overwriteWarning).toBe('Replaces Aldric · Lv 10 · Act 3');

    // 2. Softcore + empty slot
    const scEmpty = getActionDockModel({
      gameMode: GAME_MODES.SOFTCORE,
      gender: GENDER_FEMALE,
      savedGames,
    });
    expect(scEmpty.hasSave).toBe(false);
    expect(scEmpty.isHardcore).toBe(false);
    expect(scEmpty.requiresOverwriteConfirm).toBe(false);
    expect(scEmpty.eyebrow).toBeNull();
    expect(scEmpty.primaryLabel).toBe('START NEW ADVENTURE');
    expect(scEmpty.primarySubLabel).toBe('Creates a new Softcore Duelist save');

    // 3. Hardcore + empty slot
    const hcEmpty = getActionDockModel({
      gameMode: GAME_MODES.HARDCORE,
      gender: GENDER_MALE,
      savedGames,
    });
    expect(hcEmpty.hasSave).toBe(false);
    expect(hcEmpty.isHardcore).toBe(true);
    expect(hcEmpty.requiresOverwriteConfirm).toBe(false);
    expect(hcEmpty.primaryLabel).toBe('START NEW HARDCORE ADVENTURE');
    expect(hcEmpty.primarySubLabel).toBe('Creates a new Hardcore Vanguard save');

    // 4. Hardcore + occupied slot
    const hcOccupied = getActionDockModel({
      gameMode: GAME_MODES.HARDCORE,
      gender: GENDER_FEMALE,
      savedGames,
    });
    expect(hcOccupied.hasSave).toBe(true);
    expect(hcOccupied.isHardcore).toBe(true);
    expect(hcOccupied.requiresOverwriteConfirm).toBe(true);
    expect(hcOccupied.eyebrow).toBe('SELECTED: Duelist (Level 14 · Act 4)');
    expect(hcOccupied.primaryLabel).toBe('CONTINUE EXPEDITION');
    expect(hcOccupied.primarySubLabel).toBe('Play Lyra · Act 4');
    expect(hcOccupied.secondaryLabel).toBe('Start New Adventure');
    expect(hcOccupied.secondarySubLabel).toBe('Replaces current Hardcore Duelist save');
    expect(hcOccupied.overwriteWarning).toBe('Replaces Lyra · Lv 14 · Act 4');
  });
});
