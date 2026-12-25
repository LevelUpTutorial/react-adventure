import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  CAUSE_OF_DEATH,
  GENDER_FEMALE,
  GENDER_MALE,
  RUN_OUTCOMES,
  SAVE_COMPATIBILITY,
  UPGRADE_DAMAGE,
} from '@/data/constants.js';
import { ID_FIRE } from '@/data/enchantments.js';
import { AFFIX_COMBO_LIGHTNING, AFFIX_PERFECT_SHIELD } from '@/data/affixes.js';
import { createInitialGameState } from '@/engine/gameStateFactory.js';
import { createChestRevealState } from '@/engine/chestReveal.js';
import { equipItemOnHero } from '@/engine/loot.js';
import {
  applyStatUpgrade,
  createActiveEnemy,
  recordRunEquippedUpgrade,
  retreatWithRunSummary,
  returnToCity,
  stageRunSummary,
  syncActiveRun,
} from '@/engine/progression.js';
import {
  AUDIO_PREFS_STORAGE_KEY,
  DEFAULT_AUDIO_PREFERENCES,
  isSaveCompatible,
  loadAudioPreferences,
  loadGameState,
  saveAudioPreferences,
  saveGameState,
} from '@/engine/storage.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: vi.fn((key) => (store.has(key) ? store.get(key) : null)),
    setItem: vi.fn((key, value) => {
      store.set(key, String(value));
    }),
    removeItem: vi.fn((key) => store.delete(key)),
    clear: vi.fn(() => store.clear()),
    _store: store,
  };
}

function assertNoNonSerializableArtifacts(value, path = 'root') {
  const type = typeof value;
  expect(type, `Unexpected function at ${path}`).not.toBe('function');
  expect(type, `Unexpected symbol at ${path}`).not.toBe('symbol');
  expect(type, `Unexpected bigint at ${path}`).not.toBe('bigint');

  if (value === null || value === undefined) return;

  if (type === 'string') {
    expect(value, `Unexpected asset URL at ${path}`).not.toMatch(
      /\.(webp|png|jpg|jpeg|ogg|wav)(\?|$)/i,
    );
    expect(value, `Unexpected /assets/ path at ${path}`).not.toContain('/assets/');
    expect(value, `Unexpected data URL at ${path}`).not.toMatch(/^data:image/i);
    expect(value, `Unexpected HTTP URL at ${path}`).not.toMatch(/^https?:\/\//i);
    return;
  }

  if (type !== 'object') return;

  expect(
    typeof value.nodeType === 'number' && typeof value.tagName === 'string',
    `Unexpected DOM node at ${path}`,
  ).toBe(false);

  if (Array.isArray(value)) {
    value.forEach((entry, idx) => assertNoNonSerializableArtifacts(entry, `${path}[${idx}]`));
    return;
  }

  for (const [key, entry] of Object.entries(value)) {
    assertNoNonSerializableArtifacts(entry, `${path}.${key}`);
  }
}

describe('storage', () => {
  let mockStorage;

  beforeEach(() => {
    mockStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', mockStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('saves and loads game state round-trip for male and female slots', () => {
    const male = createInitialGameState('Alden', GENDER_MALE);
    const female = createInitialGameState('Lyra', GENDER_FEMALE);

    saveGameState(male);
    saveGameState(female);

    expect(mockStorage.setItem).toHaveBeenCalledWith('react-adventure-male', expect.any(String));
    expect(mockStorage.setItem).toHaveBeenCalledWith('react-adventure-female', expect.any(String));

    expect(loadGameState(GENDER_MALE)).toEqual(male);
    expect(loadGameState(GENDER_FEMALE)).toEqual(female);
  });

  it('returns null when no saved state exists for gender', () => {
    expect(loadGameState(GENDER_MALE)).toBeNull();
  });

  it('ignores saveGameState calls when hero.gender is missing', () => {
    saveGameState(null);
    saveGameState({});
    saveGameState({ hero: {} });
    expect(mockStorage.setItem).not.toHaveBeenCalled();
  });

  it('logs and swallows errors when localStorage.setItem throws', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockStorage.setItem.mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    saveGameState(createInitialGameState('Alden', GENDER_MALE));
    expect(errSpy).toHaveBeenCalledOnce();
  });

  it('logs and returns null on corrupted JSON or getItem errors', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockStorage._store.set('react-adventure-male', '{not valid json');

    expect(loadGameState(GENDER_MALE)).toBeNull();
    expect(errSpy).toHaveBeenCalledTimes(1);

    mockStorage.getItem.mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(loadGameState(GENDER_FEMALE)).toBeNull();
    expect(errSpy).toHaveBeenCalledTimes(2);
  });

  it('validates save compatibility strictly', () => {
    const valid = createInitialGameState();
    expect(isSaveCompatible(valid)).toBe(true);
    expect(isSaveCompatible({ ...valid, compatability: SAVE_COMPATIBILITY - 1 })).toBe(false);
    expect(isSaveCompatible({ compatability: SAVE_COMPATIBILITY })).toBe(false);
    expect(isSaveCompatible(null)).toBe(false);
  });

  it('persists zero functions, DOM nodes, or asset URLs across initial, mid-combat, and progressed states', () => {
    const male = createInitialGameState('Alden', GENDER_MALE);
    const female = createInitialGameState('Lyra', GENDER_FEMALE, 'city');

    const midCombat = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act1'),
      active_enemy: createActiveEnemy('A1B2_THE_CULT_INFILTRATOR'),
    };
    expect(midCombat.active_enemy.enemyId).toBe('A1B2_THE_CULT_INFILTRATOR');
    expect('image' in midCombat.active_enemy).toBe(false);

    let progressed = createInitialGameState('Alden', GENDER_MALE, 'act2');
    progressed.hero = applyStatUpgrade(progressed.hero, UPGRADE_DAMAGE, false);
    progressed.hero.current_enchantment = ID_FIRE;
    const epicSword = {
      itemType: 'Sword',
      itemRarity: 'epic',
      subRarity: 'high',
      statDescriptions: ['Attack 50 [40–60]'],
      itemStats: { attack: 50, bonus_damage: 10, attack_speed: 90 },
      affixes: [
        { id: AFFIX_COMBO_LIGHTNING, value: 85, label: 'Every 3rd Combo hit triggers a free Lightning bolt (85% Atk)' },
        { id: AFFIX_PERFECT_SHIELD, value: 30, label: 'Perfect Strikes restore 30 Shield' },
      ],
    };
    progressed.hero = equipItemOnHero(progressed.hero, epicSword);
    progressed = syncActiveRun(progressed, { encounterStep: 7, combo: 22 });
    progressed = recordRunEquippedUpgrade(progressed, epicSword);

    const defeatSummaryState = stageRunSummary(progressed, {
      outcome: RUN_OUTCOMES.DEFEAT,
      enemyName: 'Dune Wraith',
      enemyId: 'DUNE_WRAITH',
      causeOfDeath: CAUSE_OF_DEATH.MISSED_TIGHT_PARRY,
    });
    const victorySummaryState = stageRunSummary(progressed, {
      outcome: RUN_OUTCOMES.VICTORY,
      enemyName: 'The Ashbinder Priestess',
      enemyId: 'A2B2_THE_ASHBINDER_PRIESTESS',
      causeOfDeath: null,
    });
    const retreatSummaryState = retreatWithRunSummary(progressed);
    const cityReset = returnToCity(defeatSummaryState);

    const chestState = createChestRevealState(progressed.hero, epicSword);

    for (const state of [
      male,
      female,
      midCombat,
      progressed,
      defeatSummaryState,
      victorySummaryState,
      retreatSummaryState,
      cityReset,
      chestState,
    ]) {
      assertNoNonSerializableArtifacts(state);
      expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    }
  });

  it('persists and loads split SFX/Music audio preferences without touching hero save slots', () => {
    expect(loadAudioPreferences()).toEqual(DEFAULT_AUDIO_PREFERENCES);

    saveAudioPreferences({ sfxMuted: true, musicMuted: false });
    expect(mockStorage.setItem).toHaveBeenCalledWith(
      AUDIO_PREFS_STORAGE_KEY,
      JSON.stringify({ sfxMuted: true, musicMuted: false }),
    );
    expect(loadAudioPreferences()).toEqual({ sfxMuted: true, musicMuted: false });

    saveAudioPreferences({ sfxMuted: false, musicMuted: true });
    expect(loadAudioPreferences()).toEqual({ sfxMuted: false, musicMuted: true });

    // Hero save slots remain untouched and compatible with SAVE_COMPATIBILITY = 3
    expect(SAVE_COMPATIBILITY).toBe(3);
    expect(loadGameState(GENDER_MALE)).toBeNull();
    expect(loadGameState(GENDER_FEMALE)).toBeNull();
  });

  it('handles missing localStorage, corrupted audio prefs JSON, and storage errors safely', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    mockStorage._store.set(AUDIO_PREFS_STORAGE_KEY, '{bad-json');
    expect(loadAudioPreferences()).toEqual(DEFAULT_AUDIO_PREFERENCES);
    expect(errSpy).toHaveBeenCalledTimes(1);

    mockStorage.setItem.mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    saveAudioPreferences({ sfxMuted: true, musicMuted: true });
    expect(errSpy).toHaveBeenCalledTimes(2);

    vi.stubGlobal('localStorage', undefined);
    expect(loadAudioPreferences()).toEqual(DEFAULT_AUDIO_PREFERENCES);
    expect(() => saveAudioPreferences({ sfxMuted: true, musicMuted: false })).not.toThrow();
  });
});
