/* Weighted encounter tables & dynamic Act Gauntlet structure (10 / 15 / 20 / 25 / 30 fights).
 * Act 1: 10 encounters (Mini-Boss 5/10, Act Boss 10/10) — brief introduction.
 * Acts 2–3: 15 encounters (Mini-Boss 8/15, Act Boss 15/15).
 * Acts 4–5: 20 encounters (Mini-Boss 10/20, Act Boss 20/20).
 * Acts 6–7: 25 encounters (Mini-Boss 13/25, Act Boss 25/25).
 * Act 8: 30 encounters (Mini-Boss 15/30, Act Boss 30/30). */

import { ACT_DURABILITY_MULT } from './constants.js';

export const STORY_WEIGHT = 5;
export const GAUNTLET_TOTAL_ENCOUNTERS = 10;
export const GAUNTLET_MINIBOSS_INDEX = 5;

export const ACT_GAUNTLET_META = Object.freeze({
  act1: Object.freeze({
    total: 10,
    miniBossIndex: Math.ceil(10 / 2),
    miniBossEnemyId: 'A1B1_THE_CORRUPTED_CHIEFTAIN',
    bossEnemyId: 'A1B2_THE_CULT_INFILTRATOR',
    durabilityMult: ACT_DURABILITY_MULT.act1,
  }),
  act2: Object.freeze({
    total: 15,
    miniBossIndex: Math.ceil(15 / 2),
    miniBossEnemyId: 'A2B1_THE_SCORCHSCALE_BEHEMOTH',
    bossEnemyId: 'A2B2_THE_ASHBINDER_PRIESTESS',
    durabilityMult: ACT_DURABILITY_MULT.act2,
  }),
  act3: Object.freeze({
    total: 15,
    miniBossIndex: Math.ceil(15 / 2),
    miniBossEnemyId: 'A3B1_FROSTCLAW_ALPHA',
    bossEnemyId: 'A3B2_THE_BOUND_MONK',
    durabilityMult: ACT_DURABILITY_MULT.act3,
  }),
  act4: Object.freeze({
    total: 20,
    miniBossIndex: Math.ceil(20 / 2),
    miniBossEnemyId: 'A4B1_THE_WHISPERING_ELDERTREE',
    bossEnemyId: 'A4B2_KAELITHS_NIGHTMARE',
    durabilityMult: ACT_DURABILITY_MULT.act4,
  }),
  act5: Object.freeze({
    total: 20,
    miniBossIndex: Math.ceil(20 / 2),
    miniBossEnemyId: 'A5B1_THE_OBSIDIAN_MAW',
    bossEnemyId: 'A5B2_THE_KEEPER_OF_THE_ABYSS',
    durabilityMult: ACT_DURABILITY_MULT.act5,
  }),
  act6: Object.freeze({
    total: 25,
    miniBossIndex: Math.ceil(25 / 2),
    miniBossEnemyId: 'A6B1_THE_SHARDBOUND_ORACLE',
    bossEnemyId: 'A6B2_THE_TYRANT_KING',
    durabilityMult: ACT_DURABILITY_MULT.act6,
  }),
  act7: Object.freeze({
    total: 25,
    miniBossIndex: Math.ceil(25 / 2),
    miniBossEnemyId: 'A7B1_THE_STEPPE_TITAN',
    bossEnemyId: 'A7B2_THE_SHROUDBOUND_HIGH_PRIEST',
    durabilityMult: ACT_DURABILITY_MULT.act7,
  }),
  act8: Object.freeze({
    total: 30,
    miniBossIndex: Math.ceil(30 / 2),
    miniBossEnemyId: 'A8B1_THE_RIFTBORN_DEVOURER',
    bossEnemyId: 'A8B2_THE_ECLIPSE_AVATAR',
    durabilityMult: ACT_DURABILITY_MULT.act8,
  }),
});

const MINI_BOSS_ENEMY_IDS = new Set(
  Object.values(ACT_GAUNTLET_META).map((meta) => meta.miniBossEnemyId),
);

const ACT_BOSS_ENEMY_IDS = new Set(
  Object.values(ACT_GAUNTLET_META).map((meta) => meta.bossEnemyId),
);

export function isMiniBossEnemy(enemyId) {
  return Boolean(enemyId && MINI_BOSS_ENEMY_IDS.has(enemyId));
}

export function isActBossEnemy(enemyId) {
  return Boolean(enemyId && ACT_BOSS_ENEMY_IDS.has(enemyId));
}

export function getEnemyTier(enemyId) {
  if (isActBossEnemy(enemyId)) return 'actBoss';
  if (isMiniBossEnemy(enemyId)) return 'miniBoss';
  return 'regular';
}

export function getActDurabilityMult(actId) {
  const mult = actId ? ACT_DURABILITY_MULT[actId] : undefined;
  return typeof mult === 'number' && Number.isFinite(mult) && mult > 0 ? mult : 1;
}

export function getActGauntletMeta(actId) {
  return ACT_GAUNTLET_META[actId] || {
    total: GAUNTLET_TOTAL_ENCOUNTERS,
    miniBossIndex: GAUNTLET_MINIBOSS_INDEX,
    miniBossEnemyId: null,
    bossEnemyId: null,
    durabilityMult: 1,
  };
}

export const ACT_ENCOUNTERS = {
  act1: {
    phase1: [
      { category: 'combat', id: 'WILD_BOAR', enemyId: 'WILD_BOAR', weight: 50 },
      { category: 'combat', id: 'PLAGUE_CROW', enemyId: 'PLAGUE_CROW', weight: 50 },
      { category: 'combat', id: 'GOBLIN_SCOUT', enemyId: 'GOBLIN_SCOUT', weight: 50 },
      { category: 'combat', id: 'WILD_WOLF', enemyId: 'WILD_WOLF', weight: 40 },
      { category: 'combat', id: 'MISCHIEVOUS_FAERIE', enemyId: 'MISCHIEVOUS_FAERIE', weight: 40 },
      { category: 'combat', id: 'The Corrupted Chieftain', enemyId: 'A1B1_THE_CORRUPTED_CHIEFTAIN', weight: 10 },
      { category: 'story', id: 'STORY_ACT1_1', storyId: 'ACT1_1', weight: STORY_WEIGHT },
      { category: 'story', id: 'STORY_ACT1_SECRET', storyId: 'ACT1_SECRET', weight: STORY_WEIGHT }
    ],
    phase2: [
      { category: 'combat', id: 'WILD_BOAR', enemyId: 'WILD_BOAR', weight: 5 },
      { category: 'combat', id: 'PLAGUE_CROW', enemyId: 'PLAGUE_CROW', weight: 5 },
      { category: 'combat', id: 'GOBLIN_SCOUT', enemyId: 'GOBLIN_SCOUT', weight: 5 },
      { category: 'combat', id: 'WILD_WOLF', enemyId: 'WILD_WOLF', weight: 15 },
      { category: 'combat', id: 'MISCHIEVOUS_FAERIE', enemyId: 'MISCHIEVOUS_FAERIE', weight: 25 },
      { category: 'combat', id: 'The Corrupted Chieftain', enemyId: 'A1B1_THE_CORRUPTED_CHIEFTAIN', weight: 0 },
      { category: 'combat', id: 'CORRUPTED_FOREST_GUARDIAN', enemyId: 'CORRUPTED_FOREST_GUARDIAN', weight: 20 },
      { category: 'combat', id: 'BANDIT CAPTIAN', enemyId: 'BANDIT_CAPTAIN', weight: 15 },
      { category: 'combat', id: 'DARK_ACOLYTE', enemyId: 'DARK_ACOLYTE', weight: 15 },
      { category: 'combat', id: 'The Cult Infiltrator', enemyId: 'A1B2_THE_CULT_INFILTRATOR', weight: 5 },
    ],
  },
  act2: {
    phase1: [
      { category: 'combat', id: 'SANDSHARD STALKER', enemyId: 'SANDSHARD_STALKER', weight: 50 },
      { category: 'combat', id: 'GLASSFANG VULTURE', enemyId: 'GLASSFANG_VULTURE', weight: 50 },
      { category: 'combat', id: 'FRAGMENTED SENTINEL', enemyId: 'FRAGMENTED_SENTINEL', weight: 30 },
      { category: 'combat', id: 'CINDERHOUND', enemyId: 'CINDERHOUND', weight: 30 },
      { category: 'combat', id: 'THE SCORCHSCALE BEHEMOTH', enemyId: 'A2B1_THE_SCORCHSCALE_BEHEMOTH', weight: 5 },
    ],
    phase2: [
      { category: 'combat', id: 'SANDSHARD STALKER', enemyId: 'SANDSHARD_STALKER', weight: 5 },
      { category: 'combat', id: 'GLASSFANG VULTURE', enemyId: 'GLASSFANG_VULTURE', weight: 5 },
      { category: 'combat', id: 'FRAGMENTED SENTINEL', enemyId: 'FRAGMENTED_SENTINEL', weight: 10 },
      { category: 'combat', id: 'CINDERHOUND', enemyId: 'CINDERHOUND', weight: 15 },
      { category: 'combat', id: 'DUNE WRAITH', enemyId: 'DUNE_WRAITH', weight: 20 },
      { category: 'combat', id: 'ECLIPSED REVENANT', enemyId: 'ECLIPSED_REVENANT', weight: 20 },
      { category: 'combat', id: 'DARK ACOLYTE 2', enemyId: 'DARK_ACOLYTE2', weight: 20 },
      { category: 'combat', id: 'THE SCORCHSCALE BEHEMOTH', enemyId: 'A2B1_THE_SCORCHSCALE_BEHEMOTH', weight: 0 },
      { category: 'combat', id: 'THE ASHBINDER PRIESTESS', enemyId: 'A2B2_THE_ASHBINDER_PRIESTESS', weight: 5 },
    ],
  },
  act3: {
    phase1: [
      { category: 'combat', id: 'SNOW WARG', enemyId: 'SNOW_WARG', weight: 50 },
      { category: 'combat', id: 'ICEBOUND CONSTRUC', enemyId: 'ICEBOUND_CONSTRUCT', weight: 50 },
      { category: 'combat', id: 'SHROUDBOUND HERALD', enemyId: 'SHROUDBOUND_HERALD', weight: 45 },
      { category: 'combat', id: 'DARK ACOLYTE 3', enemyId: 'DARK_ACOLYTE3', weight: 45 },
      { category: 'combat', id: 'FROST ELEMENTAL', enemyId: 'FROST_ELEMENTAL', weight: 30 },
      { category: 'combat', id: 'AVALANCHE BEHEMOUTH', enemyId: 'AVALANCHE_BEHEMOTH', weight: 30 },
      { category: 'combat', id: 'FROSTCLAW ALPHA', enemyId: 'A3B1_FROSTCLAW_ALPHA', weight: 10 },
    ],
    phase2: [
      { category: 'combat', id: 'SNOW WARG', enemyId: 'SNOW_WARG', weight: 5 },
      { category: 'combat', id: 'ICEBOUND CONSTRUC', enemyId: 'ICEBOUND_CONSTRUCT', weight: 5 },
      { category: 'combat', id: 'SHROUDBOUND HERALD', enemyId: 'SHROUDBOUND_HERALD', weight: 5 },
      { category: 'combat', id: 'DARK ACOLYTE 3', enemyId: 'DARK_ACOLYTE3', weight: 15 },
      { category: 'combat', id: 'FROST ELEMENTAL', enemyId: 'FROST_ELEMENTAL', weight: 25 },
      { category: 'combat', id: 'AVALANCHE BEHEMOUTH', enemyId: 'AVALANCHE_BEHEMOTH', weight: 25 },
      { category: 'combat', id: 'FROSTCLAW ALPHA', enemyId: 'A3B1_FROSTCLAW_ALPHA', weight: 0 },
      { category: 'combat', id: 'ECLIPSED FROSTGUARD', enemyId: 'ECLIPSED_FROSTGUARD', weight: 30 },
      { category: 'combat', id: 'KAELITHS WRAITH', enemyId: 'KAELITHS_WRAITH', weight: 30 },
      { category: 'combat', id: 'CHILLREND COLOSSUS', enemyId: 'CHILLREND_COLOSSUS', weight: 20 },
      { category: 'combat', id: 'THE BOUND MONK', enemyId: 'A3B2_THE_BOUND_MONK', weight: 10 },
    ],
  },
  act4: {
    phase1: [
      { category: 'combat', id: 'SHADOW SPRITE', enemyId: 'SHADOW_SPRITE', weight: 50 },
      { category: 'combat', id: 'CREEPING VINE', enemyId: 'CREEPING_VINE', weight: 50 },
      { category: 'combat', id: 'PHANTOM STALKER', enemyId: 'PHANTOM_STALKER', weight: 40 },
      { category: 'combat', id: 'TWISTED BEAST', enemyId: 'TWISTED_BEAST', weight: 35 },
      { category: 'combat', id: 'ENEMY_DARK_AKOLYTE 4', enemyId: 'DARK_ACOLYTE4', weight: 25 },
      { category: 'combat', id: 'THE WHISPERING ELDERTREE', enemyId: 'A4B1_THE_WHISPERING_ELDERTREE', weight: 10 },
    ],
    phase2: [
      { category: 'combat', id: 'SHADOW SPRITE', enemyId: 'SHADOW_SPRITE', weight: 5 },
      { category: 'combat', id: 'CREEPING VINE', enemyId: 'CREEPING_VINE', weight: 5 },
      { category: 'combat', id: 'PHANTOM STALKER', enemyId: 'PHANTOM_STALKER', weight: 10 },
      { category: 'combat', id: 'TWISTED BEAST', enemyId: 'TWISTED_BEAST', weight: 15 },
      { category: 'combat', id: 'ENEMY_DARK_AKOLYTE 4', enemyId: 'DARK_ACOLYTE4', weight: 15 },
      { category: 'combat', id: 'THE WHISPERING ELDERTREE', enemyId: 'A4B1_THE_WHISPERING_ELDERTREE', weight: 0 },
      { category: 'combat', id: 'ECHOED GUARDIAN', enemyId: 'ECHOED_GUARDIAN', weight: 25 },
      { category: 'combat', id: "Kaelith's Shadow", enemyId: 'KAELITHS_SHADOW', weight: 25 },
      { category: 'combat', id: 'Kaelith s NIGHTMARE', enemyId: 'A4B2_KAELITHS_NIGHTMARE', weight: 5 },
    ],
  },
  act5: {
    phase1: [
      { category: 'combat', id: 'ANCIENT SENTINEL', enemyId: 'ANCIENT_SENTINEL', weight: 50 },
      { category: 'combat', id: 'COLLAPSED PHANTOM', enemyId: 'COLLAPSED_PHANTOM', weight: 50 },
      { category: 'combat', id: 'SHADOW SPIDER', enemyId: 'SHADOW_SPIDER', weight: 40 },
      { category: 'combat', id: 'CULT EXCAVATOR', enemyId: 'CULT_EXCAVATOR', weight: 35 },
      { category: 'combat', id: 'OBSIDIAN MAW', enemyId: 'A5B1_THE_OBSIDIAN_MAW', weight: 10 },
    ],
    phase2: [
      { category: 'combat', id: 'ANCIENT SENTINEL', enemyId: 'ANCIENT_SENTINEL', weight: 5 },
      { category: 'combat', id: 'COLLAPSED PHANTOM', enemyId: 'COLLAPSED_PHANTOM', weight: 5 },
      { category: 'combat', id: 'SHADOW SPIDER', enemyId: 'SHADOW_SPIDER', weight: 15 },
      { category: 'combat', id: 'CULT EXCAVATOR', enemyId: 'CULT_EXCAVATOR', weight: 25 },
      { category: 'combat', id: 'OBSIDIAN MAW', enemyId: 'A5B1_THE_OBSIDIAN_MAW', weight: 0 },
      { category: 'combat', id: 'RUNE-WROUGHT TITAN', enemyId: 'RUNE_WROUGHT_TITAN', weight: 35 },
      { category: 'combat', id: 'FORSAKEN ARCHIVIST', enemyId: 'THE_FORSAKEN_ARCHIVIST', weight: 35 },
      { category: 'combat', id: 'KEEPER OF THE ABYSS', enemyId: 'A5B2_THE_KEEPER_OF_THE_ABYSS', weight: 5 },
    ],
  },
  act6: {
    phase1: [
      { category: 'combat', id: 'GILDED WRETCH', enemyId: 'GILDED_WRETCH', weight: 50 },
      { category: 'combat', id: 'SUNSTONE CONSTRUCT', enemyId: 'SUNSTONE_CONSTRUCT', weight: 50 },
      { category: 'combat', id: 'SKYBORN HARBINGER', enemyId: 'SKYBORN_HARBINGER', weight: 35 },
      { category: 'combat', id: 'SHARDBOUND ORACLE', enemyId: 'A6B1_THE_SHARDBOUND_ORACLE', weight: 10 },
      { category: 'combat', id: "TYRANT'S ENFORCER", enemyId: 'TYRANTS_ENFORCER', weight: 5 },
    ],
    phase2: [
      { category: 'combat', id: 'GILDED WRETCH', enemyId: 'GILDED_WRETCH', weight: 5 },
      { category: 'combat', id: 'SUNSTONE CONSTRUCT', enemyId: 'SUNSTONE_CONSTRUCT', weight: 5 },
      { category: 'combat', id: 'SKYBORN HARBINGER', enemyId: 'SKYBORN_HARBINGER', weight: 15 },
      { category: 'combat', id: 'SHARDBOUND ORACLE', enemyId: 'A6B1_THE_SHARDBOUND_ORACLE', weight: 0 },
      { category: 'combat', id: "TYRANT'S ENFORCER", enemyId: 'TYRANTS_ENFORCER', weight: 30 },
      { category: 'combat', id: 'ECLIPSED CULT OPERATIVE', enemyId: 'ECLIPSED_CULT_OPERATIVE', weight: 25 },
      { category: 'combat', id: 'SUNLIT PHANTOM', enemyId: 'SUNLIT_PHANTOM', weight: 25 },
      { category: 'combat', id: 'TYRANT KING', enemyId: 'A6B2_THE_TYRANT_KING', weight: 5 },
    ],
  },
  act7: {
    phase1: [
      { category: 'combat', id: 'STORMBOUND FIEND', enemyId: 'STORMBOUND_FIEND', weight: 50 },
      { category: 'combat', id: 'STEPPE CRAWLER', enemyId: 'STEPPE_CRAWLER', weight: 50 },
      { category: 'combat', id: 'ASH WRAITH', enemyId: 'ASH_WRAITH', weight: 40 },
      { category: 'combat', id: 'STEPPE TITAN', enemyId: 'A7B1_THE_STEPPE_TITAN', weight: 10 },
      { category: 'combat', id: 'CULT PYROMANCER', enemyId: 'CULT_PYROMANCER', weight: 15 },
    ],
    phase2: [
      { category: 'combat', id: 'STORMBOUND FIEND', enemyId: 'STORMBOUND_FIEND', weight: 5 },
      { category: 'combat', id: 'STEPPE CRAWLER', enemyId: 'STEPPE_CRAWLER', weight: 5 },
      { category: 'combat', id: 'ASH WRAITH', enemyId: 'ASH_WRAITH', weight: 15 },
      { category: 'combat', id: 'STEPPE TITAN', enemyId: 'A7B1_THE_STEPPE_TITAN', weight: 0 },
      { category: 'combat', id: 'CULT PYROMANCER', enemyId: 'CULT_PYROMANCER', weight: 35 },
      { category: 'combat', id: 'ECLIPSED MARAUDER', enemyId: 'ECLIPSED_MARAUDER', weight: 35 },
      { category: 'combat', id: 'HERALD OF DESPAIR', enemyId: 'THE_HERALD_OF_DESPAIR', weight: 25 },
      { category: 'combat', id: 'SHROUDBOUND HIGH PRIEST', enemyId: 'A7B2_THE_SHROUDBOUND_HIGH_PRIEST', weight: 5 },
    ],
  },
  act8: {
    phase1: [
      { category: 'combat', id: 'REALITY FRAGMENTS', enemyId: 'REALITY_FRAGMENTS', weight: 50 },
      { category: 'combat', id: 'ABYSSAL WISPS', enemyId: 'ABYSSAL_WISPS', weight: 50 },
      { category: 'combat', id: 'COSMIC SENTINEL', enemyId: 'COSMIC_SENTINEL', weight: 35 },
      { category: 'combat', id: 'ECLIPSE SHARDLINGS', enemyId: 'ECLIPSE_SHARDLINGS', weight: 25 },
      { category: 'combat', id: 'RIFTBORN DEVOURER', enemyId: 'A8B1_THE_RIFTBORN_DEVOURER', weight: 10 },
      { category: 'combat', id: 'VOID REVENANT', enemyId: 'VOID_REVENANT', weight: 5 },
    ],
    phase2: [
      { category: 'combat', id: 'REALITY FRAGMENTS', enemyId: 'REALITY_FRAGMENTS', weight: 10 },
      { category: 'combat', id: 'ABYSSAL WISPS', enemyId: 'ABYSSAL_WISPS', weight: 10 },
      { category: 'combat', id: 'COSMIC SENTINEL', enemyId: 'COSMIC_SENTINEL', weight: 35 },
      { category: 'combat', id: 'ECLIPSE SHARDLINGS', enemyId: 'ECLIPSE_SHARDLINGS', weight: 35 },
      { category: 'combat', id: 'RIFTBORN DEVOURER', enemyId: 'A8B1_THE_RIFTBORN_DEVOURER', weight: 0 },
      { category: 'combat', id: 'VOID REVENANT', enemyId: 'VOID_REVENANT', weight: 35 },
      { category: 'combat', id: 'THE ECLIPSE AVATAR', enemyId: 'A8B2_THE_ECLIPSE_AVATAR', weight: 5 },
    ],
  },
};

const ENEMY_ACT_ID_MAP = (() => {
  const map = new Map();
  for (const [actId, meta] of Object.entries(ACT_GAUNTLET_META)) {
    if (meta.miniBossEnemyId) map.set(meta.miniBossEnemyId, actId);
    if (meta.bossEnemyId) map.set(meta.bossEnemyId, actId);
  }
  for (const [actId, tables] of Object.entries(ACT_ENCOUNTERS)) {
    for (const phase of [tables.phase1, tables.phase2]) {
      for (const entry of phase || []) {
        if (entry.category === 'combat' && entry.enemyId && !map.has(entry.enemyId)) {
          map.set(entry.enemyId, actId);
        }
      }
    }
  }
  return map;
})();

export function getEnemyActId(enemyId) {
  return enemyId ? (ENEMY_ACT_ID_MAP.get(enemyId) || null) : null;
}
