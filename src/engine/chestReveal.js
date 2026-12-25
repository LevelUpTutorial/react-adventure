/* Pure, DOM-free Interactive Rarity Loot Chest Reveal state machine & upgrade detection.
 * Decouples chest gating, upgrade evaluation, rarity tap targets, auto-open rules,
 * and LootPopup handoff from React/DOM so logic stays deterministic and testable.
 * Never stores asset URLs, DOM nodes, or functions. */
import {
  AMULET_STAT_RANGES,
  ARMOR_STAT_RANGES,
  BOOTS_STAT_RANGES,
  HELM_STAT_RANGES,
  ITEM_SLOT_KEYS,
  RING_STAT_RANGES,
  SWORD_STAT_RANGES,
} from '../data/items.js';

export const RARITY_RANK = Object.freeze({
  common: 0,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
  perfectLegendary: 5,
});

export const CHEST_REVEAL_PHASE = Object.freeze({
  IDLE: 'idle',
  SHAKING: 'shaking',
  OPENING: 'opening',
  REVEALED: 'revealed',
});

export const CHEST_TIMING = Object.freeze({
  MOUNT_GUARD_MS: 220,
  AUTO_OPEN_COMMON_MS: 950,
  AUTO_OPEN_UNCOMMON_MS: 1100,
  OPEN_BURST_MS: Object.freeze({
    common: 320,
    uncommon: 340,
    rare: 400,
    epic: 460,
    legendary: 520,
    perfectLegendary: 580,
  }),
});

const STAT_SCALE_BY_TYPE = Object.freeze({
  Armor: Object.freeze({ damage_reduction: ARMOR_STAT_RANGES.perfectLegendary.max }),
  Helm: Object.freeze({ damage_reduction: HELM_STAT_RANGES.perfectLegendary.max }),
  Boots: Object.freeze({ evade_chance: BOOTS_STAT_RANGES.perfectLegendary.max }),
  Amulet: Object.freeze({
    bonus_damage: AMULET_STAT_RANGES.perfectLegendary.bonus_damage.max,
    damage_reduction: AMULET_STAT_RANGES.perfectLegendary.damage_reduction.max,
  }),
  Ring: Object.freeze({
    crit_chance: RING_STAT_RANGES.perfectLegendary.crit_chance.max,
    crit_damage: RING_STAT_RANGES.perfectLegendary.crit_damage.max,
  }),
  Sword: Object.freeze({
    attack: SWORD_STAT_RANGES.perfectLegendary.attack.max,
    bonus_damage: SWORD_STAT_RANGES.perfectLegendary.bonus_damage.max,
    attack_speed: SWORD_STAT_RANGES.perfectLegendary.attack_speed.max,
  }),
});

export function getRarityRank(rarity) {
  return Object.prototype.hasOwnProperty.call(RARITY_RANK, rarity)
    ? RARITY_RANK[rarity]
    : 0;
}

function computeNormalizedItemScore(itemType, itemStats) {
  const stats = itemStats || {};
  const scales = STAT_SCALE_BY_TYPE[itemType];
  let score = 0;
  for (const [key, maxVal] of Object.entries(scales)) {
    const value = Number(stats[key]) || 0;
    score += value / maxVal;
  }
  return score;
}

/* Evaluates whether a dropped item is an upgrade over the hero's currently equipped slot item. */
export function isLootUpgrade(hero, newItem) {
  if (!newItem || !newItem.itemType) return false;
  const slotKey = ITEM_SLOT_KEYS[newItem.itemType];
  if (!slotKey) return false;

  const currentItem = hero?.[slotKey];
  if (!currentItem) return true;

  const newRank = getRarityRank(newItem.itemRarity);
  const oldRank = getRarityRank(currentItem.itemRarity);

  if (newRank > oldRank) return true;

  const newStats = newItem.itemStats || {};
  const oldStats = currentItem.itemStats || {};
  const statKeys = Object.keys(newStats);

  if (newRank < oldRank) {
    if (statKeys.length === 0) return false;
    let strictlyBetterCount = 0;
    for (const key of statKeys) {
      const nv = Number(newStats[key]) || 0;
      const ov = Number(oldStats[key]) || 0;
      if (nv < ov) return false;
      if (nv > ov) strictlyBetterCount += 1;
    }
    return strictlyBetterCount > 0;
  }

  const newScore = computeNormalizedItemScore(newItem.itemType, newStats);
  const oldScore = computeNormalizedItemScore(newItem.itemType, oldStats);
  if (newScore > oldScore + 1e-6) return true;

  const newAffixCount = Array.isArray(newItem.affixes) ? newItem.affixes.length : 0;
  const oldAffixCount = Array.isArray(currentItem.affixes) ? currentItem.affixes.length : 0;
  return newScore >= oldScore - 1e-6 && newAffixCount > oldAffixCount;
}

/* Returns interactive tap count required to crack open a chest before revealing stats.
 * - Rare+ always requires 2–4 taps regardless of upgrade status (prevents spoiling borderline drops).
 * - Common/Uncommon upgrades require 2 taps; low-rarity non-upgrades open briskly in 1 tap. */
export function getChestTapTarget(rarity, isUpgrade = false) {
  switch (rarity) {
    case 'perfectLegendary':
    case 'legendary':
      return 4;
    case 'epic':
      return 3;
    case 'rare':
      return 2;
    case 'uncommon':
    case 'common':
      return isUpgrade ? 2 : 1;
    default:
      return 1;
  }
}

/* Low-rarity non-upgrades can briskly auto-open so drops stay fun without feeling tedious. */
export function shouldAutoOpenChest(rarity, isUpgrade = false) {
  return !isUpgrade && (rarity === 'common' || rarity === 'uncommon');
}

export function getChestAutoOpenDelayMs(rarity, isUpgrade = false) {
  if (!shouldAutoOpenChest(rarity, isUpgrade)) return null;
  return rarity === 'uncommon'
    ? CHEST_TIMING.AUTO_OPEN_UNCOMMON_MS
    : CHEST_TIMING.AUTO_OPEN_COMMON_MS;
}

export function getChestOpenBurstMs(rarity = 'common') {
  return CHEST_TIMING.OPEN_BURST_MS[rarity] || CHEST_TIMING.OPEN_BURST_MS.common;
}

/* Creates a strictly serializable transient chest reveal state (zero asset URLs or DOM nodes). */
export function createChestRevealState(hero, loot) {
  if (!loot) return null;
  const rarity = loot.itemRarity || 'common';
  const upgrade = isLootUpgrade(hero, loot);
  const requiredTaps = getChestTapTarget(rarity, upgrade);
  const autoOpenDelayMs = getChestAutoOpenDelayMs(rarity, upgrade);
  const openBurstMs = getChestOpenBurstMs(rarity);

  return {
    loot,
    rarity,
    isUpgrade: upgrade,
    requiredTaps,
    taps: 0,
    intensity: 0,
    phase: CHEST_REVEAL_PHASE.IDLE,
    autoOpenDelayMs,
    openBurstMs,
    audioPlayed: false,
  };
}

/* Modal queue gating: ChestRevealOverlay waits cleanly for stories, level-up picks,
 * and enemy death shatter so it is never hidden behind UpgradeModal or StoryDialog. */
export function canDisplayChestReveal({
  chestReveal,
  activeStory = null,
  pendingUpgrades = 0,
  isDeathAnimating = false,
} = {}) {
  return Boolean(
    chestReveal
    && !activeStory
    && (pendingUpgrades || 0) === 0
    && !isDeathAnimating,
  );
}

/* LootPopup only mounts once the chest reveal finishes handing off `pendingLoot`. */
export function canDisplayLootPopup({
  pendingLoot = null,
  chestReveal = null,
  activeStory = null,
  pendingUpgrades = 0,
} = {}) {
  return Boolean(
    pendingLoot
    && !chestReveal
    && !activeStory
    && (pendingUpgrades || 0) === 0,
  );
}

/* Advances the chest state by one player tap. Transitions to OPENING when requiredTaps is reached. */
export function advanceChestTap(chestState) {
  if (
    !chestState
    || chestState.phase === CHEST_REVEAL_PHASE.OPENING
    || chestState.phase === CHEST_REVEAL_PHASE.REVEALED
  ) {
    return {
      nextState: chestState,
      didTap: false,
      didOpen: false,
      shouldPlayAudio: false,
    };
  }

  const required = Math.max(1, chestState.requiredTaps || 1);
  const nextTaps = Math.min(required, (chestState.taps || 0) + 1);
  const didOpen = nextTaps >= required;

  return {
    nextState: {
      ...chestState,
      taps: nextTaps,
      intensity: didOpen ? 1 : Number((nextTaps / required).toFixed(3)),
      phase: didOpen ? CHEST_REVEAL_PHASE.OPENING : CHEST_REVEAL_PHASE.SHAKING,
      audioPlayed: didOpen ? true : Boolean(chestState.audioPlayed),
    },
    didTap: true,
    didOpen,
    shouldPlayAudio: didOpen && !chestState.audioPlayed,
  };
}

/* Auto-opens eligible low-rarity non-upgrade chests after their brisk timer expires. */
export function triggerChestAutoOpen(chestState) {
  if (
    !chestState
    || chestState.autoOpenDelayMs === null
    || chestState.phase === CHEST_REVEAL_PHASE.OPENING
    || chestState.phase === CHEST_REVEAL_PHASE.REVEALED
  ) {
    return {
      nextState: chestState,
      didOpen: false,
      shouldPlayAudio: false,
    };
  }

  return {
    nextState: {
      ...chestState,
      taps: Math.max(1, chestState.requiredTaps || 1),
      intensity: 1,
      phase: CHEST_REVEAL_PHASE.OPENING,
      audioPlayed: true,
    },
    didOpen: true,
    shouldPlayAudio: !chestState.audioPlayed,
  };
}

/* Completes the opening burst and returns the loot payload to hand off to LootPopup. */
export function completeChestOpenBurst(chestState) {
  if (!chestState || !chestState.loot) {
    return { loot: null };
  }
  return { loot: chestState.loot };
}

/* Immediately skips remaining taps / open animation and hands off loot directly to LootPopup. */
export function skipChestReveal(chestState) {
  if (!chestState || !chestState.loot) {
    return { loot: null, shouldPlayAudio: false };
  }
  return {
    loot: chestState.loot,
    shouldPlayAudio: !chestState.audioPlayed,
  };
}
