import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  CAUSE_OF_DEATH,
  GAME_MODES,
  GENDER_FEMALE,
  GENDER_MALE,
  RUN_OUTCOMES,
  SAVE_COMPATIBILITY,
  UPGRADE_DAMAGE,
} from '@/data/constants.js';
import { ID_FIRE, ID_ICE, ID_LIGHTNING, ID_NONE } from '@/data/enchantments.js';
import { AFFIX_COMBO_LIGHTNING, AFFIX_PERFECT_SHIELD } from '@/data/affixes.js';
import { computeHeroStats, createInitialGameState } from '@/engine/gameStateFactory.js';
import { createChestRevealState } from '@/engine/chestReveal.js';
import { equipItemOnHero } from '@/engine/loot.js';
import {
  applyStatUpgrade,
  createActiveEnemy,
  recordRunEquippedUpgrade,
  retreatWithRunSummary,
  returnToCity,
  rollLevelUpChoices,
  stageRunSummary,
  syncActiveRun,
} from '@/engine/progression.js';
import {
  AUDIO_PREFS_STORAGE_KEY,
  DEFAULT_AUDIO_PREFERENCES,
  clearSaveSlot,
  deleteGameState,
  getSaveKey,
  isHardcoreSaveDead,
  isSaveCompatible,
  isSaveLoadable,
  loadAllSaveSlots,
  loadAudioPreferences,
  loadGameState,
  migrateGameState,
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
      active_enemy: {
        ...createActiveEnemy('A1B2_THE_CULT_INFILTRATOR'),
        burn_ticks: 6,
        burn_stacks: 5,
        status: {
          slowed: 500,
          chillStacks: 5,
          chillRemainingMs: 0,
          frostbitRemainingMs: 5400,
          staticStacks: 3,
          shockedRemainingMs: 0,
          scorchedRemainingMs: 4200,
        },
      },
    };
    expect(midCombat.active_enemy.enemyId).toBe('A1B2_THE_CULT_INFILTRATOR');
    expect('image' in midCombat.active_enemy).toBe(false);

    let progressed = createInitialGameState('Alden', GENDER_MALE, 'act2');
    progressed.hero = applyStatUpgrade(progressed.hero, UPGRADE_DAMAGE, false);
    progressed.hero.current_enchantment = ID_FIRE;
    const perfectSword = {
      itemType: 'Sword',
      itemRarity: 'perfectLegendary',
      subRarity: 'high',
      statDescriptions: ['Attack 115 [90–120]', 'Bonus Damage 25% [24%–25%]', 'Cooldown -240ms [180–250ms]'],
      itemStats: { attack: 115, bonus_damage: 25, attack_speed: 240 },
      affixes: [
        { id: AFFIX_COMBO_LIGHTNING, value: 125, label: 'Every 3rd Combo hit triggers a free Lightning bolt (125% Atk)' },
        { id: AFFIX_PERFECT_SHIELD, value: 55, label: 'Perfect Strikes restore 55 Shield' },
        { id: 'PARRY_STAGGER', value: 600, label: 'Parrying staggers enemy by +600ms' },
      ],
    };
    progressed.normalEssence = 35;
    progressed.legendaryEssence = 12;
    progressed.hero = equipItemOnHero(progressed.hero, perfectSword);
    progressed = syncActiveRun(progressed, { encounterStep: 7, combo: 22 });
    progressed = recordRunEquippedUpgrade(progressed, perfectSword);
    expect(progressed.activeRun.equippedUpgradesBySlot.sword.affixCount).toBe(3);
    expect(progressed.activeRun.equippedUpgradesBySlot.sword.summaryTags).toContain('3 Affixes');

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
    expect(cityReset.normalEssence).toBe(35);
    expect(cityReset.legendaryEssence).toBe(12);

    const chestState = createChestRevealState(progressed.hero, perfectSword);
    const level5Hero = { ...progressed.hero, level: 5 };
    const rolledChoices = rollLevelUpChoices(level5Hero);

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
      rolledChoices,
    ]) {
      assertNoNonSerializableArtifacts(state);
      expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    }
  });

  it('migrates legacy v3 saves cleanly on loadGameState (none->Fire, gauntlet totals 10/15/20/25/30, strips legacy Aegis fields, missing rerolls/normalEssence/legendaryEssence->0, brittle->Frostbit, stat clamps)', () => {
    const legacyAct2 = createInitialGameState('Alden', GENDER_MALE, 'act2');
    legacyAct2.hero.current_enchantment = ID_NONE;
    legacyAct2.hero.health = 9999;
    legacyAct2.hero.shield = 9999;
    legacyAct2.hero.attack_cooldown = 9999;
    legacyAct2.combo_shield = true;
    legacyAct2.shield_charge = 42;
    legacyAct2.gauntlet = { actId: 'act2', step: 6, total: 10 };
    // Simulate older v3 save lacking levelupRerollsLeft, normalEssence, and legendaryEssence
    delete legacyAct2.activeRun.levelupRerollsLeft;
    delete legacyAct2.normalEssence;
    delete legacyAct2.legendaryEssence;
    legacyAct2.active_enemy = {
      ...createActiveEnemy('WILD_BOAR'),
      burn_ticks: 3,
      burn_stacks: undefined,
      status: { slowed: 600 },
    };

    mockStorage._store.set('react-adventure-male', JSON.stringify(legacyAct2));
    const loaded = loadGameState(GENDER_MALE);

    expect(loaded.hero.current_enchantment).toBe(ID_FIRE);
    expect(loaded.hero.health).toBe(416);
    expect(loaded.hero.shield).toBe(270);
    expect(loaded.hero.attack_cooldown).toBe(1540);
    expect('combo_shield' in loaded).toBe(false);
    expect('shield_charge' in loaded).toBe(false);
    expect(loaded.gauntlet).toEqual({ actId: 'act2', step: 6, total: 15 });
    expect(loaded.activeRun.levelupRerollsLeft).toBe(0);
    expect(loaded.normalEssence).toBe(0);
    expect(loaded.legendaryEssence).toBe(0);
    expect(loaded.active_enemy.burn_stacks).toBe(1);
    expect(loaded.active_enemy.status).toEqual({
      slowed: 600,
      chillStacks: 0,
      chillRemainingMs: 0,
      frostbitRemainingMs: 0,
      staticStacks: 0,
      shockedRemainingMs: 0,
      scorchedRemainingMs: 0,
    });
    expect('brittle' in loaded.active_enemy.status).toBe(false);
    assertNoNonSerializableArtifacts(loaded);

    // Clamps invalid/negative/fractional normalEssence & legendaryEssence while preserving valid banked Essence
    const negativeEssenceSave = {
      ...createInitialGameState('Alden', GENDER_MALE, 'city'),
      normalEssence: -15,
      legendaryEssence: -7,
    };
    const migratedNegative = migrateGameState(negativeEssenceSave);
    expect(migratedNegative.normalEssence).toBe(0);
    expect(migratedNegative.legendaryEssence).toBe(0);

    const fractionalEssenceSave = {
      ...createInitialGameState('Alden', GENDER_MALE, 'city'),
      normalEssence: 24.9,
      legendaryEssence: 9.8,
    };
    const migratedFractional = migrateGameState(fractionalEssenceSave);
    expect(migratedFractional.normalEssence).toBe(24);
    expect(migratedFractional.legendaryEssence).toBe(9);

    const nanEssenceSave = {
      ...createInitialGameState('Alden', GENDER_MALE, 'city'),
      normalEssence: Number.NaN,
      legendaryEssence: Infinity,
    };
    const migratedNan = migrateGameState(nanEssenceSave);
    expect(migratedNan.normalEssence).toBe(0);
    expect(migratedNan.legendaryEssence).toBe(0);

    // Preserves Ice enchantment, upgrades Act 8 total to 30 (clamping step > 30), strips legacy Aegis, preserves valid rerolls, and migrates brittle -> Frostbit cleanly
    const legacyAct8 = createInitialGameState('Lyra', GENDER_FEMALE, 'act8');
    legacyAct8.hero.current_enchantment = ID_ICE;
    legacyAct8.combo_shield = true;
    legacyAct8.shield_charge = 17;
    legacyAct8.gauntlet = { actId: 'act8', step: 35, total: 20 };
    legacyAct8.active_enemy = {
      ...createActiveEnemy('WILD_WOLF'),
      burn_ticks: 0,
      burn_stacks: 3,
      status: { slowed: 400, chillStacks: 6, chillRemainingMs: 3000, brittle: true },
    };
    const migratedAct8 = migrateGameState(legacyAct8);
    expect(migratedAct8.hero.current_enchantment).toBe(ID_ICE);
    expect('combo_shield' in migratedAct8).toBe(false);
    expect('shield_charge' in migratedAct8).toBe(false);
    expect(migratedAct8.gauntlet).toEqual({ actId: 'act8', step: 30, total: 30 });
    expect(migratedAct8.activeRun.levelupRerollsLeft).toBe(1);
    expect(migratedAct8.active_enemy.burn_stacks).toBe(0);
    expect(migratedAct8.active_enemy.status).toEqual({
      slowed: 400,
      chillStacks: 5,
      chillRemainingMs: 0,
      frostbitRemainingMs: 3000,
      staticStacks: 0,
      shockedRemainingMs: 0,
      scorchedRemainingMs: 0,
    });
    expect('brittle' in migratedAct8.active_enemy.status).toBe(false);

    // Clamps non-brittle Chill buildup stacks to 4 and clamps Shocked/Scorched timers safely to 6000ms
    const payoffSave = createInitialGameState('Lyra', GENDER_FEMALE, 'act3');
    payoffSave.active_enemy = {
      ...createActiveEnemy('WILD_WOLF'),
      burn_ticks: 0,
      burn_stacks: 2,
      status: {
        slowed: 200,
        chillStacks: 7,
        chillRemainingMs: 2500,
        staticStacks: 2,
        shockedRemainingMs: 9999,
        scorchedRemainingMs: 8500,
      },
    };
    const migratedPayoff = migrateGameState(payoffSave);
    expect(migratedPayoff.active_enemy.burn_stacks).toBe(5);
    expect(migratedPayoff.active_enemy.burn_ticks).toBe(6);
    expect(migratedPayoff.active_enemy.status).toEqual({
      slowed: 200,
      chillStacks: 4,
      chillRemainingMs: 2500,
      frostbitRemainingMs: 0,
      staticStacks: 5,
      shockedRemainingMs: 6000,
      scorchedRemainingMs: 6000,
    });

    // Preserves Lightning enchantment & leaves incompatible saves untouched
    const lightningSave = createInitialGameState('Lyra', GENDER_FEMALE, 'city');
    lightningSave.hero.current_enchantment = ID_LIGHTNING;
    expect(migrateGameState(lightningSave).hero.current_enchantment).toBe(ID_LIGHTNING);

    const oldVersion = { compatability: SAVE_COMPATIBILITY - 1, hero: { gender: GENDER_MALE } };
    expect(migrateGameState(oldVersion)).toBe(oldVersion);
    mockStorage._store.set('react-adventure-female', JSON.stringify(oldVersion));
    expect(loadGameState(GENDER_FEMALE)).toEqual(oldVersion);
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

  it('migrates legacy saves missing respecPoints, hasSeenAct8Ending, savedModifierPreset, challenges, and activeRun modifier fields safely', () => {
    const legacy = createInitialGameState('Alden', GENDER_MALE, 'act4');
    legacy.acts_progression = 4; // Acts 1-3 previously cleared
    delete legacy.respecPoints;
    delete legacy.hasSeenAct8Ending;
    delete legacy.savedModifierPreset;
    delete legacy.challenges;
    delete legacy.activeRun.mode;
    delete legacy.activeRun.heat;
    delete legacy.activeRun.modifiers;
    delete legacy.activeRun.respecEarnedThisRun;

    mockStorage._store.set('react-adventure-male', JSON.stringify(legacy));
    const loaded = loadGameState(GENDER_MALE);

    expect(loaded.respecPoints).toBe(0);
    expect(loaded.hasSeenAct8Ending).toBe(false);
    expect(loaded.savedModifierPreset).toEqual({
      enemyTempo: 0,
      enemyVitality: 0,
      precisionTrial: 0,
      enemyPower: 0,
    });
    expect(loaded.challenges.bestComboValid).toBe(0);
    expect(loaded.challenges.acts.act1).toEqual({ storyCleared: true, maxHeatCleared: 0 });
    expect(loaded.challenges.acts.act2).toEqual({ storyCleared: true, maxHeatCleared: 0 });
    expect(loaded.challenges.acts.act3).toEqual({ storyCleared: true, maxHeatCleared: 0 });
    expect(loaded.challenges.acts.act4).toEqual({ storyCleared: false, maxHeatCleared: 0 });
    expect(loaded.challenges.acts.act8).toEqual({ storyCleared: false, maxHeatCleared: 0 });
    expect(loaded.activeRun.mode).toBe('story');
    expect(loaded.activeRun.heat).toBe(0);
    expect(loaded.activeRun.modifiers).toEqual({
      enemyTempo: 0,
      enemyVitality: 0,
      precisionTrial: 0,
      enemyPower: 0,
    });
    expect(loaded.activeRun.respecEarnedThisRun).toBe(false);
    assertNoNonSerializableArtifacts(loaded);

    // Reloading a save with explicit storyCleared: false (e.g., Assisted clear) never flips it to true
    const assistedClearSave = {
      ...loaded,
      acts_progression: 5,
      challenges: {
        ...loaded.challenges,
        acts: {
          ...loaded.challenges.acts,
          act4: { storyCleared: false, maxHeatCleared: 0 },
        },
      },
    };
    expect(migrateGameState(assistedClearSave).challenges.acts.act4).toEqual({
      storyCleared: false,
      maxHeatCleared: 0,
    });
  });

  it('routes all 4 save slots independently via getSaveKey, loadAllSaveSlots, and deleteGameState/clearSaveSlot', () => {
    expect(getSaveKey(GENDER_MALE)).toBe('react-adventure-male');
    expect(getSaveKey(GENDER_FEMALE)).toBe('react-adventure-female');
    expect(getSaveKey(GENDER_MALE, GAME_MODES.SOFTCORE)).toBe('react-adventure-male');
    expect(getSaveKey(GENDER_FEMALE, GAME_MODES.SOFTCORE)).toBe('react-adventure-female');
    expect(getSaveKey(GENDER_MALE, GAME_MODES.HARDCORE)).toBe('react-adventure-male-hardcore');
    expect(getSaveKey(GENDER_FEMALE, GAME_MODES.HARDCORE)).toBe('react-adventure-female-hardcore');

    const scMale = createInitialGameState('Alden', GENDER_MALE, 'city', GAME_MODES.SOFTCORE);
    const scFemale = createInitialGameState('Lyra', GENDER_FEMALE, 'city', GAME_MODES.SOFTCORE);
    const hcMale = createInitialGameState('Grim', GENDER_MALE, 'city', GAME_MODES.HARDCORE);
    const hcFemale = createInitialGameState('Vex', GENDER_FEMALE, 'act2', GAME_MODES.HARDCORE);

    saveGameState(scMale);
    saveGameState(scFemale);
    saveGameState(hcMale);
    saveGameState(hcFemale);

    expect(mockStorage._store.has('react-adventure-male')).toBe(true);
    expect(mockStorage._store.has('react-adventure-female')).toBe(true);
    expect(mockStorage._store.has('react-adventure-male-hardcore')).toBe(true);
    expect(mockStorage._store.has('react-adventure-female-hardcore')).toBe(true);

    const allSlots = loadAllSaveSlots();
    expect(allSlots[GAME_MODES.SOFTCORE][GENDER_MALE].hero.name).toBe('Alden');
    expect(allSlots[GAME_MODES.SOFTCORE][GENDER_MALE].gameMode).toBe(GAME_MODES.SOFTCORE);
    expect(allSlots[GAME_MODES.SOFTCORE][GENDER_FEMALE].hero.name).toBe('Lyra');
    expect(allSlots[GAME_MODES.HARDCORE][GENDER_MALE].hero.name).toBe('Grim');
    expect(allSlots[GAME_MODES.HARDCORE][GENDER_MALE].gameMode).toBe(GAME_MODES.HARDCORE);
    expect(allSlots[GAME_MODES.HARDCORE][GENDER_FEMALE].hero.name).toBe('Vex');
    expect(allSlots[GAME_MODES.HARDCORE][GENDER_FEMALE].gameMode).toBe(GAME_MODES.HARDCORE);

    // Deleting one Hardcore slot leaves the other 3 slots intact
    deleteGameState(GENDER_MALE, GAME_MODES.HARDCORE);
    expect(loadGameState(GENDER_MALE, GAME_MODES.HARDCORE)).toBeNull();
    expect(loadGameState(GENDER_MALE, GAME_MODES.SOFTCORE)?.hero.name).toBe('Alden');
    expect(loadGameState(GENDER_FEMALE, GAME_MODES.HARDCORE)?.hero.name).toBe('Vex');

    clearSaveSlot(GENDER_FEMALE, GAME_MODES.HARDCORE);
    expect(loadGameState(GENDER_FEMALE, GAME_MODES.HARDCORE)).toBeNull();
    expect(loadGameState(GENDER_FEMALE, GAME_MODES.SOFTCORE)?.hero.name).toBe('Lyra');
  });

  it('defaults legacy v3 saves without gameMode to softcore while preserving hardcore saves', () => {
    const legacy = createInitialGameState('OldHero', GENDER_MALE, 'city');
    delete legacy.gameMode;
    mockStorage._store.set('react-adventure-male', JSON.stringify(legacy));

    const loadedSoftcore = loadGameState(GENDER_MALE);
    expect(loadedSoftcore.gameMode).toBe(GAME_MODES.SOFTCORE);
    expect(isSaveLoadable(loadedSoftcore)).toBe(true);

    const hc = createInitialGameState('IronHero', GENDER_FEMALE, 'city', GAME_MODES.HARDCORE);
    saveGameState(hc);
    const loadedHc = loadGameState(GENDER_FEMALE, GAME_MODES.HARDCORE);
    expect(loadedHc.gameMode).toBe(GAME_MODES.HARDCORE);
    expect(isSaveLoadable(loadedHc)).toBe(true);
    assertNoNonSerializableArtifacts(loadedHc);
  });

  it('immediately deletes Hardcore saves on death, blocks re-saving dead Hardcore state, and refuses loading dead Hardcore slots', () => {
    const hcMale = createInitialGameState('Grim', GENDER_MALE, 'act1', GAME_MODES.HARDCORE);
    const scMale = createInitialGameState('Alden', GENDER_MALE, 'act1', GAME_MODES.SOFTCORE);
    saveGameState(hcMale);
    saveGameState(scMale);

    expect(mockStorage._store.has('react-adventure-male-hardcore')).toBe(true);
    expect(mockStorage._store.has('react-adventure-male')).toBe(true);

    // Stage a Hardcore defeat (permadeath)
    const deadHc = stageRunSummary(
      {
        ...hcMale,
        hero: { ...hcMale.hero, health: 0 },
      },
      {
        outcome: RUN_OUTCOMES.DEFEAT,
        enemyName: 'Wild Boar',
        enemyId: 'WILD_BOAR',
        causeOfDeath: CAUSE_OF_DEATH.MISSED_NORMAL_PARRY,
      },
    );
    expect(deadHc.hardcoreDead).toBe(true);
    expect(isHardcoreSaveDead(deadHc)).toBe(true);
    expect(isSaveLoadable(deadHc)).toBe(false);
    assertNoNonSerializableArtifacts(deadHc);

    // Attempting to save a dead Hardcore hero immediately deletes its localStorage key instead of writing
    saveGameState(deadHc);
    expect(mockStorage._store.has('react-adventure-male-hardcore')).toBe(false);
    expect(loadGameState(GENDER_MALE, GAME_MODES.HARDCORE)).toBeNull();
    // Softcore save for the same class remains completely untouched
    expect(loadGameState(GENDER_MALE, GAME_MODES.SOFTCORE)?.hero.name).toBe('Alden');

    // Even if a dead Hardcore save (0 HP or defeat summary) is manually present in localStorage,
    // loadGameState purges it and returns null so dead Hardcore slots can never be loaded
    mockStorage._store.set('react-adventure-male-hardcore', JSON.stringify(deadHc));
    expect(loadGameState(GENDER_MALE, GAME_MODES.HARDCORE)).toBeNull();
    expect(mockStorage._store.has('react-adventure-male-hardcore')).toBe(false);

    const zeroHpHc = {
      ...hcMale,
      hero: { ...hcMale.hero, health: 0 },
    };
    mockStorage._store.set('react-adventure-male-hardcore', JSON.stringify(zeroHpHc));
    expect(loadGameState(GENDER_MALE, GAME_MODES.HARDCORE)).toBeNull();
    expect(mockStorage._store.has('react-adventure-male-hardcore')).toBe(false);

    // Softcore defeat still persists normally so Softcore heroes can recover in City
    const deadSc = stageRunSummary(
      {
        ...scMale,
        hero: { ...scMale.hero, health: 0 },
      },
      {
        outcome: RUN_OUTCOMES.DEFEAT,
        enemyName: 'Wild Boar',
        enemyId: 'WILD_BOAR',
        causeOfDeath: CAUSE_OF_DEATH.MISSED_NORMAL_PARRY,
      },
    );
    expect(isHardcoreSaveDead(deadSc)).toBe(false);
    expect(isSaveLoadable(deadSc)).toBe(true);
    saveGameState(deadSc);
    expect(loadGameState(GENDER_MALE, GAME_MODES.SOFTCORE)).not.toBeNull();
  });

  it('migrates legacy v3 saves missing skills timers cleanly and clamps out-of-range active/cooldown values as plain JSON', () => {
    const legacy = createInitialGameState('Alden', GENDER_MALE, 'act2');
    delete legacy.skills;
    mockStorage._store.set('react-adventure-male', JSON.stringify(legacy));

    const loaded = loadGameState(GENDER_MALE);
    expect(loaded.skills).toEqual({
      active: { TACTICAL_SURGE: 0, BLOOD_PACT: 0, NO_MERCY: 0 },
      cooldowns: { TACTICAL_SURGE: 0, BLOOD_PACT: 0, NO_MERCY: 0 },
    });
    assertNoNonSerializableArtifacts(loaded);

    const outOfRange = {
      ...createInitialGameState('Lyra', GENDER_FEMALE, 'act3'),
      skills: {
        active: { TACTICAL_SURGE: 5000, BLOOD_PACT: 99999, NO_MERCY: -500 },
        cooldowns: { TACTICAL_SURGE: 12000, BLOOD_PACT: 999, NO_MERCY: 'bad' },
      },
    };
    const migrated = migrateGameState(outOfRange);
    expect(migrated.skills).toEqual({
      active: { TACTICAL_SURGE: 0, BLOOD_PACT: 20000, NO_MERCY: 0 },
      cooldowns: { TACTICAL_SURGE: 5000, BLOOD_PACT: 0, NO_MERCY: 0 },
    });
    assertNoNonSerializableArtifacts(migrated);
    expect(JSON.parse(JSON.stringify(migrated))).toEqual(migrated);
  });

  it('hydrates existing v3 Duelist saves seamlessly with updated 277 base HP and 230ms Parry without wiping save compatibility', () => {
    const legacyDuelistSave = {
      ...createInitialGameState('Lyra', GENDER_FEMALE, 'act5'),
      compatability: SAVE_COMPATIBILITY,
      hero: {
        ...createInitialGameState('Lyra', GENDER_FEMALE, 'act5').hero,
        health: 264,
        attack_cooldown: 1260,
      },
    };
    saveGameState(legacyDuelistSave);

    const loaded = loadGameState(GENDER_FEMALE);
    expect(loaded.compatability).toBe(SAVE_COMPATIBILITY);
    expect(loaded.hero.health).toBe(264);
    const stats = computeHeroStats(loaded.hero);
    expect(stats.health_full).toBe(277);
    expect(stats.parry_window_ms).toBe(230);
    assertNoNonSerializableArtifacts(loaded);
  });
});
