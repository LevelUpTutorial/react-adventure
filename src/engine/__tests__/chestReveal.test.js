import { describe, it, expect } from 'vitest';
import { GENDER_MALE } from '@/data/constants.js';
import { createInitialGameState } from '@/engine/gameStateFactory.js';
import { equipItemOnHero } from '@/engine/loot.js';
import {
  CHEST_REVEAL_PHASE,
  CHEST_TIMING,
  RARITY_RANK,
  advanceChestTap,
  canDisplayChestReveal,
  canDisplayLootPopup,
  completeChestOpenBurst,
  createChestRevealState,
  getChestAutoOpenDelayMs,
  getChestOpenBurstMs,
  getChestTapTarget,
  getRarityRank,
  isLootUpgrade,
  shouldAutoOpenChest,
  skipChestReveal,
  triggerChestAutoOpen,
} from '@/engine/chestReveal.js';

function assertNoAssetUrls(value, path = 'root') {
  if (value === null || value === undefined) return;
  if (typeof value === 'string') {
    expect(value, `Unexpected image URL at ${path}`).not.toMatch(/\.(webp|png|jpg|jpeg|ogg|wav)(\?|$)/i);
    expect(value, `Unexpected /assets/ path at ${path}`).not.toContain('/assets/');
    expect(value, `Unexpected data URL at ${path}`).not.toMatch(/^data:image/i);
    return;
  }
  if (typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((v, i) => assertNoAssetUrls(v, `${path}[${i}]`));
    return;
  }
  for (const [k, v] of Object.entries(value)) {
    assertNoAssetUrls(v, `${path}.${k}`);
  }
}

describe('chestReveal upgrade detection & rarity tap targets', () => {
  it('ranks rarities monotonically and falls back safely for unknown rarities', () => {
    expect(getRarityRank('common')).toBe(RARITY_RANK.common);
    expect(getRarityRank('uncommon')).toBe(1);
    expect(getRarityRank('rare')).toBe(2);
    expect(getRarityRank('epic')).toBe(3);
    expect(getRarityRank('legendary')).toBe(4);
    expect(getRarityRank('perfectLegendary')).toBe(5);
    expect(getRarityRank('mythic')).toBe(0);
  });

  it('detects upgrades accurately across single-stat, multi-stat, affix, rarity, and edge cases', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);

    // Invalid inputs
    expect(isLootUpgrade(hero, null)).toBe(false);
    expect(isLootUpgrade(hero, { itemType: 'UnknownSlot', itemRarity: 'epic' })).toBe(false);

    // Missing equipped slot counts as upgrade
    expect(isLootUpgrade({ ...hero, helm: null }, {
      itemType: 'Helm',
      itemRarity: 'common',
      itemStats: { damage_reduction: 1 },
      affixes: [],
    })).toBe(true);

    // Any real Common drop beats 0-stat starter gear
    const starterUpgradeArmor = {
      itemType: 'Armor',
      itemRarity: 'common',
      itemStats: { damage_reduction: 3 },
      affixes: [],
    };
    expect(isLootUpgrade(hero, starterUpgradeArmor)).toBe(true);

    const equippedHero = equipItemOnHero(hero, {
      itemType: 'Armor',
      itemRarity: 'common',
      itemStats: { damage_reduction: 4 },
      affixes: [],
    });

    // Lower stat same rarity = downgrade
    expect(isLootUpgrade(equippedHero, {
      itemType: 'Armor',
      itemRarity: 'common',
      itemStats: { damage_reduction: 2 },
      affixes: [],
    })).toBe(false);

    // Equal stat same rarity with extra affix = upgrade
    expect(isLootUpgrade(equippedHero, {
      itemType: 'Armor',
      itemRarity: 'common',
      itemStats: { damage_reduction: 4 },
      affixes: [{ id: 'AFFIX_PERFECT_SHIELD', value: 12, label: 'Shield' }],
    })).toBe(true);

    // Higher rarity always counts as upgrade
    expect(isLootUpgrade(equippedHero, {
      itemType: 'Armor',
      itemRarity: 'uncommon',
      itemStats: { damage_reduction: 4 },
      affixes: [],
    })).toBe(true);

    // Lower rarity generally counts as non-upgrade unless strictly dominating every stat
    const rareHero = equipItemOnHero(hero, {
      itemType: 'Armor',
      itemRarity: 'rare',
      itemStats: { damage_reduction: 12 },
      affixes: [{ id: 'AFFIX_PERFECT_SHIELD', value: 18, label: 'Shield' }],
    });
    expect(isLootUpgrade(rareHero, {
      itemType: 'Armor',
      itemRarity: 'uncommon',
      itemStats: { damage_reduction: 10 },
      affixes: [],
    })).toBe(false);
    expect(isLootUpgrade(rareHero, {
      itemType: 'Armor',
      itemRarity: 'uncommon',
      itemStats: {},
      affixes: [],
    })).toBe(false);
    // Strict dominance near overlapping stat boundary
    const lowRareHero = equipItemOnHero(hero, {
      itemType: 'Armor',
      itemRarity: 'rare',
      itemStats: { damage_reduction: 11 },
      affixes: [],
    });
    expect(isLootUpgrade(lowRareHero, {
      itemType: 'Armor',
      itemRarity: 'uncommon',
      itemStats: { damage_reduction: 12 },
      affixes: [],
    })).toBe(true);

    // Multi-stat Sword comparison via normalized stat scales
    const swordHero = equipItemOnHero(hero, {
      itemType: 'Sword',
      itemRarity: 'rare',
      itemStats: { attack: 25, bonus_damage: 6, attack_speed: 50 },
      affixes: [],
    });
    expect(isLootUpgrade(swordHero, {
      itemType: 'Sword',
      itemRarity: 'rare',
      itemStats: { attack: 38, bonus_damage: 7, attack_speed: 70 },
      affixes: [],
    })).toBe(true);
    expect(isLootUpgrade(swordHero, {
      itemType: 'Sword',
      itemRarity: 'rare',
      itemStats: { attack: 20, bonus_damage: 5, attack_speed: 45 },
      affixes: [],
    })).toBe(false);
  });

  it('assigns 1 tap + brisk auto-open for low-rarity non-upgrades, and 2–4 interactive taps for upgrades & Rare+', () => {
    // Common / Uncommon downgrades open briskly on 1 tap or auto-finish
    expect(getChestTapTarget('common', false)).toBe(1);
    expect(shouldAutoOpenChest('common', false)).toBe(true);
    expect(getChestAutoOpenDelayMs('common', false)).toBe(CHEST_TIMING.AUTO_OPEN_COMMON_MS);

    expect(getChestTapTarget('uncommon', false)).toBe(1);
    expect(shouldAutoOpenChest('uncommon', false)).toBe(true);
    expect(getChestAutoOpenDelayMs('uncommon', false)).toBe(CHEST_TIMING.AUTO_OPEN_UNCOMMON_MS);

    // Common / Uncommon upgrades require 2 interactive taps (no auto-open)
    expect(getChestTapTarget('common', true)).toBe(2);
    expect(shouldAutoOpenChest('common', true)).toBe(false);
    expect(getChestAutoOpenDelayMs('common', true)).toBeNull();

    expect(getChestTapTarget('uncommon', true)).toBe(2);
    expect(shouldAutoOpenChest('uncommon', true)).toBe(false);

    // Rare+ always require 2–4 taps whether upgrade or downgrade (anti-spoiler)
    expect(getChestTapTarget('rare', false)).toBe(2);
    expect(getChestTapTarget('rare', true)).toBe(2);
    expect(getChestAutoOpenDelayMs('rare', false)).toBeNull();

    expect(getChestTapTarget('epic', false)).toBe(3);
    expect(getChestTapTarget('epic', true)).toBe(3);
    expect(getChestAutoOpenDelayMs('epic', false)).toBeNull();

    expect(getChestTapTarget('legendary', false)).toBe(4);
    expect(getChestTapTarget('legendary', true)).toBe(4);
    expect(getChestTapTarget('perfectLegendary', false)).toBe(4);
    expect(getChestTapTarget('perfectLegendary', true)).toBe(4);
    expect(getChestAutoOpenDelayMs('legendary', false)).toBeNull();

    // Fallbacks for unknown rarity
    expect(getChestTapTarget('unknown', false)).toBe(1);
    expect(getChestOpenBurstMs('perfectLegendary')).toBe(CHEST_TIMING.OPEN_BURST_MS.perfectLegendary);
    expect(getChestOpenBurstMs('unknown')).toBe(CHEST_TIMING.OPEN_BURST_MS.common);
  });
});

describe('chestReveal gating & state machine transitions', () => {
  it('creates serializable chest state with zero asset URLs and returns null for empty loot', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    expect(createChestRevealState(hero, null)).toBeNull();

    const epicRing = {
      itemType: 'Ring',
      itemRarity: 'epic',
      subRarity: 'high',
      statDescriptions: ['Crit Chance 6% [4%–6%]', 'Crit Damage 34% [24%–35%]'],
      itemStats: { crit_chance: 6, crit_damage: 34 },
      affixes: [{ id: 'AFFIX_SKILL_REFUND', value: 2, label: 'Refund' }],
    };

    const chest = createChestRevealState(hero, epicRing);
    expect(chest).toMatchObject({
      loot: epicRing,
      rarity: 'epic',
      isUpgrade: true,
      requiredTaps: 3,
      taps: 0,
      intensity: 0,
      phase: CHEST_REVEAL_PHASE.IDLE,
      autoOpenDelayMs: null,
      openBurstMs: CHEST_TIMING.OPEN_BURST_MS.epic,
      audioPlayed: false,
    });
    assertNoAssetUrls(chest);
    expect(JSON.parse(JSON.stringify(chest))).toEqual(chest);
  });

  it('gates ChestRevealOverlay behind StoryDialog, UpgradeModal, and enemy death shatter, then hands off cleanly to LootPopup', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const loot = {
      itemType: 'Boots',
      itemRarity: 'rare',
      subRarity: 'high',
      statDescriptions: ['Parry Agility 6% [4%–7%]'],
      itemStats: { evade_chance: 6 },
      affixes: [],
    };
    const chest = createChestRevealState(hero, loot);

    // Blocked while enemy death shatter plays
    expect(canDisplayChestReveal({ chestReveal: chest, isDeathAnimating: true })).toBe(false);
    // Blocked while UpgradeModal (level-up picks) is active (regression for hidden chest bug!)
    expect(canDisplayChestReveal({ chestReveal: chest, pendingUpgrades: 3 })).toBe(false);
    // Blocked while StoryDialog is active
    expect(canDisplayChestReveal({ chestReveal: chest, activeStory: { title: 'Lore' } })).toBe(false);
    // Blocked when no chest is staged
    expect(canDisplayChestReveal({ chestReveal: null })).toBe(false);

    // Visible once story, upgrades, and death shatter are clear
    expect(canDisplayChestReveal({
      chestReveal: chest,
      activeStory: null,
      pendingUpgrades: 0,
      isDeathAnimating: false,
    })).toBe(true);

    // LootPopup stays closed while chestReveal is still active
    expect(canDisplayLootPopup({
      pendingLoot: loot,
      chestReveal: chest,
      activeStory: null,
      pendingUpgrades: 0,
    })).toBe(false);

    // LootPopup opens cleanly once chestReveal completes and clears
    expect(canDisplayLootPopup({
      pendingLoot: loot,
      chestReveal: null,
      activeStory: null,
      pendingUpgrades: 0,
    })).toBe(true);
    expect(canDisplayLootPopup({
      pendingLoot: loot,
      chestReveal: null,
      activeStory: null,
      pendingUpgrades: 1,
    })).toBe(false);
  });

  it('escalates intensity across 4 taps for Legendary chests, opens on final tap, and hands off to LootPopup', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const legSword = {
      itemType: 'Sword',
      itemRarity: 'legendary',
      subRarity: 'high',
      statDescriptions: ['Attack 88 [60–90]'],
      itemStats: { attack: 88, bonus_damage: 20, attack_speed: 160 },
      affixes: [],
    };

    let state = createChestRevealState(hero, legSword);
    expect(state.requiredTaps).toBe(4);

    // Tap 1 -> SHAKING (intensity 0.25)
    let step = advanceChestTap(state);
    expect(step.didTap).toBe(true);
    expect(step.didOpen).toBe(false);
    expect(step.shouldPlayAudio).toBe(false);
    expect(step.nextState.taps).toBe(1);
    expect(step.nextState.intensity).toBe(0.25);
    expect(step.nextState.phase).toBe(CHEST_REVEAL_PHASE.SHAKING);
    state = step.nextState;

    // Tap 2 -> SHAKING (intensity 0.5)
    step = advanceChestTap(state);
    expect(step.didOpen).toBe(false);
    expect(step.nextState.taps).toBe(2);
    expect(step.nextState.intensity).toBe(0.5);
    state = step.nextState;

    // Tap 3 -> SHAKING (intensity 0.75)
    step = advanceChestTap(state);
    expect(step.didOpen).toBe(false);
    expect(step.nextState.taps).toBe(3);
    expect(step.nextState.intensity).toBe(0.75);
    state = step.nextState;

    // Tap 4 -> OPENING (intensity 1, plays loot chime)
    step = advanceChestTap(state);
    expect(step.didTap).toBe(true);
    expect(step.didOpen).toBe(true);
    expect(step.shouldPlayAudio).toBe(true);
    expect(step.nextState.taps).toBe(4);
    expect(step.nextState.intensity).toBe(1);
    expect(step.nextState.phase).toBe(CHEST_REVEAL_PHASE.OPENING);
    expect(step.nextState.audioPlayed).toBe(true);
    state = step.nextState;

    // Further taps while OPENING are ignored
    const extraTap = advanceChestTap(state);
    expect(extraTap.didTap).toBe(false);
    expect(extraTap.didOpen).toBe(false);
    expect(extraTap.nextState).toBe(state);

    // Burst completion hands off loot to LootPopup
    expect(completeChestOpenBurst(state)).toEqual({ loot: legSword });
    expect(completeChestOpenBurst(null)).toEqual({ loot: null });
  });

  it('supports brisk auto-open for low-rarity non-upgrades only, and safe skip without double audio', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const equippedHero = equipItemOnHero(hero, {
      itemType: 'Helm',
      itemRarity: 'common',
      itemStats: { damage_reduction: 2 },
      affixes: [],
    });

    const commonDowngrade = {
      itemType: 'Helm',
      itemRarity: 'common',
      itemStats: { damage_reduction: 1 },
      affixes: [],
    };
    const briskChest = createChestRevealState(equippedHero, commonDowngrade);
    expect(briskChest.requiredTaps).toBe(1);
    expect(briskChest.autoOpenDelayMs).toBe(CHEST_TIMING.AUTO_OPEN_COMMON_MS);

    // Auto-open transitions brisk chest into OPENING and requests audio
    const autoRes = triggerChestAutoOpen(briskChest);
    expect(autoRes.didOpen).toBe(true);
    expect(autoRes.shouldPlayAudio).toBe(true);
    expect(autoRes.nextState.phase).toBe(CHEST_REVEAL_PHASE.OPENING);

    // Triggering auto-open again while already OPENING is a no-op
    const autoAgain = triggerChestAutoOpen(autoRes.nextState);
    expect(autoAgain.didOpen).toBe(false);

    // Skipping while OPENING hands off loot immediately WITHOUT double-playing audio
    const skipWhileOpening = skipChestReveal(autoRes.nextState);
    expect(skipWhileOpening).toEqual({ loot: commonDowngrade, shouldPlayAudio: false });

    // Skipping before OPENING plays loot audio once and hands off immediately
    const rareChest = createChestRevealState(equippedHero, {
      itemType: 'Helm',
      itemRarity: 'rare',
      itemStats: { damage_reduction: 8 },
      affixes: [],
    });
    expect(triggerChestAutoOpen(rareChest).didOpen).toBe(false);
    expect(skipChestReveal(rareChest)).toEqual({
      loot: rareChest.loot,
      shouldPlayAudio: true,
    });

    // Null guards
    expect(advanceChestTap(null).didTap).toBe(false);
    expect(triggerChestAutoOpen(null).didOpen).toBe(false);
    expect(skipChestReveal(null)).toEqual({ loot: null, shouldPlayAudio: false });
  });
});
