/* Pure progression engine: XP curve, level-up rolls, stat allocation/respec,
 * immutable enemy spawning, weighted encounter picking, and boss/story callbacks. */
import {
  CAUSE_OF_DEATH,
  MAX_HEALTH_INCREMENT,
  MAX_LEVEL,
  RUN_OUTCOMES,
  XP_TO_LEVEL2,
  XP_SCALING,
  OPTIONS_PER_LEVELUP,
  UPGRADE_LIMITS,
  UPGRADE_DAMAGE,
  UPGRADE_MAX_HEALTH,
  UPGRADE_CRIT_CHANCE,
  UPGRADE_CRIT_DAMAGE,
  UPGRADE_EVADE_CHANCE,
  UPGRADE_ATTACK_SPEED,
  ENEMY_SCALING,
  MIN_ENEMY_ATTACK_SPEED,
  TIMING,
} from '../data/constants.js';
import { normalizeCombatEnchantment } from '../data/enchantments.js';
import { ENEMIES } from '../data/enemies.js';
import {
  ARCHETYPE_ARMORED,
  ARCHETYPE_FLURRY,
  ENEMY_ARCHETYPE_TIMING,
  getEnemyArchetype,
} from '../data/enemyArchetypes.js';
import {
  ACT_ENCOUNTERS,
  ACT_GAUNTLET_META,
  GAUNTLET_MINIBOSS_INDEX,
  GAUNTLET_TOTAL_ENCOUNTERS,
  STORY_WEIGHT,
  getActGauntletMeta,
} from '../data/encounters.js';
import { ITEM_SLOT_KEYS, RARITY_META } from '../data/items.js';
import { CITY_ID, getLocationById } from '../data/locations.js';
import { computeHeroStats, createActiveRun } from './gameStateFactory.js';

export const UPGRADE_POOL = [
  { key: UPGRADE_DAMAGE, label: UPGRADE_DAMAGE, shortLabel: 'Attack', delta: '+5' },
  { key: UPGRADE_MAX_HEALTH, label: UPGRADE_MAX_HEALTH, shortLabel: 'Max HP', delta: `+${MAX_HEALTH_INCREMENT}` },
  { key: UPGRADE_CRIT_CHANCE, label: UPGRADE_CRIT_CHANCE, shortLabel: 'Crit Chance', delta: '+2%' },
  { key: UPGRADE_CRIT_DAMAGE, label: UPGRADE_CRIT_DAMAGE, shortLabel: 'Crit Damage', delta: '+10%' },
  { key: UPGRADE_EVADE_CHANCE, label: UPGRADE_EVADE_CHANCE, shortLabel: 'Parry Agility', delta: '+2%' },
  { key: UPGRADE_ATTACK_SPEED, label: UPGRADE_ATTACK_SPEED, shortLabel: 'Attack Speed', delta: '-20ms' },
];

export function calculateXpToLevelUp(currentLevel) {
  return Math.ceil(XP_TO_LEVEL2 * Math.pow(currentLevel, XP_SCALING));
}

export function rollLevelUpChoices(hero, count = OPTIONS_PER_LEVELUP) {
  const available = UPGRADE_POOL.filter(
    (opt) => (hero.upgradeCounts[opt.key] || 0) < UPGRADE_LIMITS[opt.key],
  );
  const shuffled = [...available];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, count);
}

export function applyStatUpgrade(hero, upgradeKey, spendUnspentPoint = false) {
  const currentCount = hero.upgradeCounts[upgradeKey] || 0;
  if (currentCount >= UPGRADE_LIMITS[upgradeKey]) return hero;
  if (spendUnspentPoint && hero.unspent_points <= 0) return hero;

  const prevStats = computeHeroStats(hero);
  const updatedHero = {
    ...hero,
    unspent_points: spendUnspentPoint ? hero.unspent_points - 1 : hero.unspent_points,
    upgradeCounts: {
      ...hero.upgradeCounts,
      [upgradeKey]: currentCount + 1,
    },
  };

  const stats = computeHeroStats(updatedHero);
  const hpGain = upgradeKey === UPGRADE_MAX_HEALTH ? Math.max(0, stats.health_full - prevStats.health_full) : 0;
  return {
    ...updatedHero,
    health: Math.min(stats.health_full, updatedHero.health + hpGain),
    attack_cooldown: Math.min(updatedHero.attack_cooldown, stats.attack_speed),
  };
}

export function refundStatUpgrade(hero, upgradeKey) {
  const currentCount = hero.upgradeCounts[upgradeKey] || 0;
  if (currentCount <= 0) return hero;

  const updatedHero = {
    ...hero,
    unspent_points: hero.unspent_points + 1,
    upgradeCounts: {
      ...hero.upgradeCounts,
      [upgradeKey]: currentCount - 1,
    },
  };

  const stats = computeHeroStats(updatedHero);
  return {
    ...updatedHero,
    health: Math.min(updatedHero.health, stats.health_full),
    attack_cooldown: Math.min(updatedHero.attack_cooldown, stats.attack_speed),
  };
}

export function awardExperience(hero, xpAmount) {
  let level = hero.level;
  let xp = hero.xp + xpAmount;
  let xp_to_levelup = hero.xp_to_levelup;
  let levelsGained = 0;

  while (level < MAX_LEVEL && xp >= xp_to_levelup) {
    xp -= xp_to_levelup;
    level += 1;
    levelsGained += 1;
    xp_to_levelup = calculateXpToLevelUp(level);
  }

  if (level >= MAX_LEVEL) {
    xp = xp_to_levelup;
  }

  const stats = computeHeroStats(hero);
  // Persistent HP across gauntlet fights: leveling up grants a +20% Max HP second-wind boost instead of erasing attrition
  const levelUpHeal = levelsGained > 0 ? Math.round(stats.health_full * 0.2 * levelsGained) : 0;
  return {
    hero: {
      ...hero,
      level,
      xp,
      xp_to_levelup,
      health: Math.min(stats.health_full, hero.health + levelUpHeal),
    },
    levelsGained,
  };
}

function weightedRoll(levelRange) {
  const weights = [];
  for (let i = 0; i <= levelRange; i += 1) {
    weights.push(Math.exp((-i * i) / 2));
  }
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  let r = Math.random() * totalWeight;
  for (let i = 0; i < weights.length; i += 1) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return levelRange;
}

function scaleValue(baseValue, changePerLevel, targetLevel, baseLevel) {
  const scaled = baseValue * (1 + changePerLevel * (targetLevel - baseLevel));
  return Math.max(5, Math.round(scaled / 5) * 5);
}

/* Always clones from the frozen enemy template so static data can never drift.
 * Strips Vite-resolved `image` URLs so persisted combat state remains strictly serializable. */
export function createActiveEnemy(enemyId) {
  const template = ENEMIES[enemyId];
  if (!template) {
    throw new Error(`[progression] Unknown enemyId: ${enemyId}`);
  }

  let level = template.level;
  let health = template.health;
  let xp_reward = template.xp_reward;
  let attack = template.attack;

  if (!template.isElite) {
    const direction = template.level > ENEMY_SCALING.LEVEL_RANGE
      ? (Math.random() < 0.5 ? 1 : -1)
      : 1;
    const roll = weightedRoll(ENEMY_SCALING.LEVEL_RANGE);
    const target = Math.max(1, template.level + roll * direction);
    level = target;
    health = scaleValue(template.health, ENEMY_SCALING.HEALTH_CHANGE, target, template.level);
    xp_reward = scaleValue(template.xp_reward, ENEMY_SCALING.XP_CHANGE, target, template.level);
    attack = scaleValue(template.attack, ENEMY_SCALING.ATTACK_CHANGE, target, template.level);
  }

  const archMeta = getEnemyArchetype(template.id, template.archetype);
  const archetype = archMeta.id;

  const minBaseSpeed = archetype === ARCHETYPE_FLURRY
    ? ENEMY_ARCHETYPE_TIMING.FLURRY_MIN_WINDUP_MS
    : MIN_ENEMY_ATTACK_SPEED;
  const baseAttackSpeed = Math.max(minBaseSpeed, template.attack_speed);

  const shieldFull = archetype === ARCHETYPE_ARMORED
    ? Math.max(20, Math.round(health * ENEMY_ARCHETYPE_TIMING.ARMOR_SHIELD_HP_RATIO))
    : 0;
  const flurryMaxBeats = archetype === ARCHETYPE_FLURRY ? (level >= 28 ? 3 : 2) : 1;

  const serializableTemplate = { ...template };
  delete serializableTemplate.image;

  return {
    ...serializableTemplate,
    enemyId: template.id,
    archetype,
    level,
    health,
    health_full: health,
    shield: shieldFull,
    shield_full: shieldFull,
    xp_reward,
    attack,
    attack_speed: baseAttackSpeed,
    attack_cooldown: baseAttackSpeed,
    current_max_cd: baseAttackSpeed,
    flurry_max_beats: flurryMaxBeats,
    flurry_beat: 0,
    casting: false,
    next_hex: 'shrink',
    stance_state: 'idle', // 'idle' | 'warn' | 'active'
    enraged: false,
    heavy_attack_next: false,
    burn_ticks: 0,
    burn_stacks: 0,
    stun_count: 0,
    stun_immune_cycles: 0,
    status: {
      slowed: 0,
      chillStacks: 0,
      chillRemainingMs: 0,
      brittle: false,
    },
  };
}

export function mergeEncounterLists(currentList, updates) {
  const replaceIds = new Set(updates.map((item) => item.id));
  const kept = currentList.filter((item) => !replaceIds.has(item.id));
  return [...kept, ...updates.map((item) => ({ ...item }))];
}

export function pickWeightedEncounter(entries) {
  const eligible = (entries || []).filter((e) => (e.weight || 0) > 0);
  if (eligible.length === 0) return null;
  const totalWeight = eligible.reduce((sum, e) => sum + e.weight, 0);
  let r = Math.random() * totalWeight;
  for (const entry of eligible) {
    r -= entry.weight;
    if (r < 0) return { ...entry };
  }
  return { ...eligible[eligible.length - 1] };
}

function buildFreshActEncounterTable(state, actId) {
  const basePhase1 = (ACT_ENCOUNTERS[actId]?.phase1 || []).map((entry) => ({ ...entry }));
  // Preserve already-completed story dialogs so narrative beats don't repeat endlessly
  const existingStories = (state.random_encounters?.[actId] || []).filter((e) => e.category === 'story');
  if (existingStories.length === 0) {
    return basePhase1;
  }
  const nonStoryPhase1 = basePhase1.filter((e) => e.category !== 'story');
  return [...nonStoryPhase1, ...existingStories.map((e) => ({ ...e }))];
}

/* Selects the next encounter in an Act's dynamic Gauntlet (10 / 15 / 20 fights):
 * - Queued tutorial/ending stories fire without advancing the combat step counter.
 * - Phase 1 steps roll non-elite Phase 1 foes (or rare uncompleted lore stories).
 * - Mini-Boss step (5/10, 8/15, 10/20) guarantees the Act's Mini-Boss.
 * - Phase 2 steps roll non-elite Phase 2 foes.
 * - Final step (10/10, 15/15, 20/20) guarantees the Act Boss. */
export function resolveNextGauntletEncounter(state) {
  const actId = state.locationId;
  const meta = ACT_GAUNTLET_META[actId];
  const expectedTotal = getActGauntletMeta(actId).total;
  const currentGauntlet = state.gauntlet && state.gauntlet.actId === actId
    ? { ...state.gauntlet, total: expectedTotal }
    : { actId, step: 0, total: expectedTotal };

  let queue = state.next_encounters || [];
  if (queue.length > 0) {
    const queued = queue[0];
    queue = queue.slice(1);
    if (queued.category === 'story') {
      return {
        encounter: queued,
        nextQueue: queue,
        nextGauntlet: currentGauntlet,
      };
    }
    const nextStep = Math.min(currentGauntlet.total, currentGauntlet.step + 1);
    return {
      encounter: queued,
      nextQueue: queue,
      nextGauntlet: { ...currentGauntlet, step: nextStep },
    };
  }

  const nextCombatStep = Math.min(currentGauntlet.total, currentGauntlet.step + 1);

  if (meta && nextCombatStep === meta.miniBossIndex) {
    return {
      encounter: {
        category: 'combat',
        id: meta.miniBossEnemyId,
        enemyId: meta.miniBossEnemyId,
        isMiniBoss: true,
      },
      nextQueue: queue,
      nextGauntlet: { ...currentGauntlet, step: nextCombatStep },
    };
  }

  if (meta && nextCombatStep >= currentGauntlet.total) {
    return {
      encounter: {
        category: 'combat',
        id: meta.bossEnemyId,
        enemyId: meta.bossEnemyId,
        isActBoss: true,
      },
      nextQueue: queue,
      nextGauntlet: { ...currentGauntlet, step: currentGauntlet.total },
    };
  }

  // Filter out Mini-Boss & Act Boss from normal gauntlet steps 1–4 and 6–9
  const table = state.random_encounters?.[actId] || [];
  const filteredPool = table.filter((entry) => {
    if (entry.category !== 'combat') return true;
    const tmpl = ENEMIES[entry.enemyId];
    return Boolean(tmpl && !tmpl.isElite);
  });

  const picked = pickWeightedEncounter(filteredPool);
  if (!picked) {
    return { encounter: null, nextQueue: queue, nextGauntlet: currentGauntlet };
  }

  if (picked.category === 'story') {
    return {
      encounter: picked,
      nextQueue: queue,
      nextGauntlet: currentGauntlet,
    };
  }

  return {
    encounter: picked,
    nextQueue: queue,
    nextGauntlet: { ...currentGauntlet, step: nextCombatStep },
  };
}

function transitionToPhase2(state, actId) {
  const current = state.random_encounters[actId] || [];
  const phase2 = ACT_ENCOUNTERS[actId]?.phase2 || [];
  return {
    ...state,
    random_encounters: {
      ...state.random_encounters,
      [actId]: mergeEncounterLists(current, phase2),
    },
  };
}

export const GEAR_SLOT_ORDER = Object.freeze(['helm', 'amulet', 'sword', 'armor', 'ring', 'boots']);

const ACT_BOSS_ENEMY_IDS = new Set(
  Object.values(ACT_GAUNTLET_META).map((meta) => meta.bossEnemyId),
);

export function isActBossEnemy(enemyId) {
  return Boolean(enemyId && ACT_BOSS_ENEMY_IDS.has(enemyId));
}

export function createEquippedUpgradeSnapshot(item) {
  const slot = ITEM_SLOT_KEYS[item?.itemType];
  if (!slot) return null;
  const rarity = item.itemRarity || 'common';
  const rarityMeta = RARITY_META[rarity] || RARITY_META.common;
  const subRarity = item.subRarity || 'low';
  const affixes = Array.isArray(item.affixes) ? item.affixes : [];
  const rawFirstStat = Array.isArray(item.statDescriptions) && item.statDescriptions.length > 0
    ? String(item.statDescriptions[0])
    : '';
  const primaryStat = rawFirstStat.replace(/\s*\[[^\]]*\]$/, '').trim();
  const summaryTags = [];
  if (primaryStat) summaryTags.push(primaryStat);
  if (affixes.length > 0) {
    summaryTags.push(affixes.length === 1 ? '1 Affix' : `${affixes.length} Affixes`);
  }

  return {
    slot,
    itemType: item.itemType,
    rarity,
    rarityLabel: rarityMeta.label,
    subRarity,
    label: `${rarityMeta.label} ${item.itemType}`,
    affixCount: affixes.length,
    summaryTags,
  };
}

function getOrderedUpgrades(upgradesMap) {
  const source = upgradesMap || {};
  return GEAR_SLOT_ORDER
    .filter((slot) => Boolean(source[slot]))
    .map((slot) => ({
      ...source[slot],
      summaryTags: [...(source[slot].summaryTags || [])],
    }));
}

export function syncActiveRun(state, { encounterStep, combo } = {}) {
  const actId = state.activeRun?.actId
    || state.gauntlet?.actId
    || (state.locationId && state.locationId !== CITY_ID ? state.locationId : null);
  if (!actId) return state;

  const meta = ACT_GAUNTLET_META[actId];
  const total = meta?.total || state.gauntlet?.total || GAUNTLET_TOTAL_ENCOUNTERS;
  const baseRun = state.activeRun && state.activeRun.actId === actId
    ? state.activeRun
    : createActiveRun(actId, state.gauntlet?.step || 0);

  const stepCandidate = encounterStep !== undefined ? encounterStep : (state.gauntlet?.step || 0);
  const nextHighest = Math.min(total, Math.max(baseRun.highestEncounter || 0, stepCandidate || 0));
  const comboCandidate = combo !== undefined ? combo : (state.attack_combo || 0);
  const nextPeakCombo = Math.max(baseRun.peakCombo || 0, comboCandidate || 0);

  return {
    ...state,
    activeRun: {
      ...baseRun,
      highestEncounter: nextHighest,
      peakCombo: nextPeakCombo,
    },
  };
}

export function recordRunEquippedUpgrade(state, item) {
  const snapshot = createEquippedUpgradeSnapshot(item);
  if (!snapshot) return state;

  const actId = state.activeRun?.actId
    || state.gauntlet?.actId
    || (state.locationId && state.locationId !== CITY_ID ? state.locationId : null);
  if (!actId) return state;

  const baseRun = state.activeRun && state.activeRun.actId === actId
    ? state.activeRun
    : createActiveRun(actId, state.gauntlet?.step || 0);

  const nextUpgradesBySlot = {
    ...(baseRun.equippedUpgradesBySlot || {}),
    [snapshot.slot]: snapshot,
  };

  const nextRun = {
    ...baseRun,
    equippedUpgradesBySlot: nextUpgradesBySlot,
  };

  const nextLastRunSummary = state.lastRunSummary
    ? {
      ...state.lastRunSummary,
      equippedUpgrades: getOrderedUpgrades(nextUpgradesBySlot),
    }
    : state.lastRunSummary;

  return {
    ...state,
    activeRun: nextRun,
    lastRunSummary: nextLastRunSummary,
  };
}

export function classifyEnemyStrikeCauseOfDeath({
  isHeavySwing = false,
  wasTightParry,
  isParryable = true,
} = {}) {
  if (isHeavySwing) return CAUSE_OF_DEATH.UNPARRIED_HEAVY_SLAM;
  if (!isParryable) return CAUSE_OF_DEATH.ENEMY_STRIKE;
  if (wasTightParry === true) return CAUSE_OF_DEATH.MISSED_TIGHT_PARRY;
  if (wasTightParry === false) return CAUSE_OF_DEATH.MISSED_NORMAL_PARRY;
  return CAUSE_OF_DEATH.ENEMY_STRIKE;
}

export function buildRunSummary(
  state,
  { outcome = RUN_OUTCOMES.RETREAT, enemyName = null, enemyId = null, causeOfDeath = null } = {},
) {
  const run = state?.activeRun || null;
  const actId = run?.actId
    || state?.gauntlet?.actId
    || (state?.locationId && state.locationId !== CITY_ID ? state.locationId : 'act1');
  const actLocation = getLocationById(actId);
  const meta = ACT_GAUNTLET_META[actId];
  const totalEncounters = meta?.total || state?.gauntlet?.total || GAUNTLET_TOTAL_ENCOUNTERS;
  const rawHighest = Math.max(run?.highestEncounter || 0, state?.gauntlet?.step || 0);
  const reachedEncounter = outcome === RUN_OUTCOMES.VICTORY
    ? totalEncounters
    : Math.min(totalEncounters, Math.max(1, rawHighest));
  const peakCombo = Math.max(run?.peakCombo || 0, state?.attack_combo || 0);
  const equippedUpgrades = getOrderedUpgrades(run?.equippedUpgradesBySlot);

  const actNumber = actLocation?.actNumber || 0;
  const actLabel = actNumber > 0 ? `Act ${actNumber}` : (actLocation?.shortName || actId);
  const encounterContext = `${actLabel} · Encounter ${reachedEncounter}/${totalEncounters}`;
  const normalizedCause = outcome === RUN_OUTCOMES.DEFEAT
    ? (causeOfDeath || CAUSE_OF_DEATH.ENEMY_STRIKE)
    : null;

  return {
    outcome,
    actId,
    actNumber,
    actName: actLocation?.name || actId,
    actShortName: actLocation?.shortName || actLocation?.name || actId,
    reachedEncounter,
    totalEncounters,
    encounterContext,
    peakCombo,
    enemyName: enemyName || null,
    enemyId: enemyId || null,
    causeOfDeath: normalizedCause,
    equippedUpgrades,
  };
}

export function stageRunSummary(state, summaryOptions) {
  const summary = buildRunSummary(state, summaryOptions);
  return {
    ...state,
    parry_tight_active: false,
    followup_active: false,
    disruption: null,
    lastRunSummary: summary,
    hero: {
      ...state.hero,
      isInCombat: false,
    },
  };
}

export function retreatWithRunSummary(state) {
  return stageRunSummary(state, {
    outcome: RUN_OUTCOMES.RETREAT,
    enemyName: null,
    enemyId: null,
    causeOfDeath: null,
  });
}

function completeActBoss(state, actId, bossEncounterId, nextActNum, nextActId) {
  const current = state.random_encounters[actId] || [];
  const updatedList = current.map((e) => (e.id === bossEncounterId ? { ...e, weight: 0 } : e));
  const stateWithNextTable = {
    ...state,
    random_encounters: {
      ...state.random_encounters,
      [actId]: updatedList,
    },
  };
  return {
    ...stateWithNextTable,
    acts_progression: Math.max(state.acts_progression, nextActNum),
    random_encounters: {
      ...stateWithNextTable.random_encounters,
      [nextActId]: buildFreshActEncounterTable(stateWithNextTable, nextActId),
    },
  };
}

/* Fixed Act 2 boss encounter id casing ('THE ASHBINDER PRIESTESS'). */
export const RUN_AFTER_ENEMY_REGISTRY = {
  runAfterEnemyA1B1TheCorruptedChieftain: (s) => transitionToPhase2(s, 'act1'),
  runAfterEnemyA1B2TheCultInfiltrator: (s) => completeActBoss(s, 'act1', 'The Cult Infiltrator', 2, 'act2'),
  runAfterEnemyA2B1TheScorchscaleBehemoth: (s) => transitionToPhase2(s, 'act2'),
  runAfterEnemyA2B2TheAshbinderPriestess: (s) => completeActBoss(s, 'act2', 'THE ASHBINDER PRIESTESS', 3, 'act3'),
  runAfterEnemyA3B1FrostclawAlpha: (s) => transitionToPhase2(s, 'act3'),
  runAfterEnemyA3B2TheBoundMonk: (s) => completeActBoss(s, 'act3', 'THE BOUND MONK', 4, 'act4'),
  runAfterEnemyA4B1TheWhisperingEldertree: (s) => transitionToPhase2(s, 'act4'),
  runAfterEnemyA4B2KaelithsNightmare: (s) => completeActBoss(s, 'act4', 'Kaelith s NIGHTMARE', 5, 'act5'),
  runAfterEnemyA5B1TheObsidianMaw: (s) => transitionToPhase2(s, 'act5'),
  runAfterEnemyA5B2TheKeeperOfTheAbyss: (s) => completeActBoss(s, 'act5', 'KEEPER OF THE ABYSS', 6, 'act6'),
  runAfterEnemyA6B1TheShardboundOracle: (s) => transitionToPhase2(s, 'act6'),
  runAfterEnemyA6B2TheTyrantKing: (s) => completeActBoss(s, 'act6', 'TYRANT KING', 7, 'act7'),
  runAfterEnemyA7B1TheSteppeTitan: (s) => transitionToPhase2(s, 'act7'),
  runAfterEnemyA7B2TheShroudboundHighPriest: (s) => completeActBoss(s, 'act7', 'SHROUDBOUND HIGH PRIEST', 8, 'act8'),
  runAfterEnemyA8B1TheRiftbornDevourer: (s) => transitionToPhase2(s, 'act8'),
  runAfterEnemyA8B2TheEclipseAvatar: (s) => ({
    ...s,
    acts_progression: Math.max(s.acts_progression, 9),
    next_encounters: [
      ...s.next_encounters,
      { category: 'story', id: 'STORY_ACT8_ENDING', storyId: 'ACT8_ENDING', weight: STORY_WEIGHT },
    ],
  }),
};

export function runAfterEnemy(state, key) {
  const fn = RUN_AFTER_ENEMY_REGISTRY[key];
  return fn ? fn(state) : state;
}

function completeStoryAndChain(state, actId, completedId, nextStory) {
  const current = state.random_encounters[actId] || [];
  const updated = current.map((e) => (e.id === completedId ? { ...e, weight: 0, completed: true } : e));
  if (nextStory) {
    updated.push({
      category: 'story',
      id: nextStory.id,
      storyId: nextStory.storyId,
      weight: STORY_WEIGHT,
    });
  }
  return {
    ...state,
    random_encounters: {
      ...state.random_encounters,
      [actId]: updated,
    },
  };
}

export const ON_CLOSE_STORY_REGISTRY = {
  onClose_STORY_DIALOG_TUTORIAL1: (s) => s,
  onClose_STORY_DIALOG_TUTORIAL2: (s) => s,
  onClose_STORY_DIALOG_ACT1_1: (s) => completeStoryAndChain(s, 'act1', 'STORY_ACT1_1', { id: 'STORY_ACT1_2', storyId: 'ACT1_2' }),
  onClose_STORY_DIALOG_ACT1_2: (s) => completeStoryAndChain(s, 'act1', 'STORY_ACT1_2', { id: 'STORY_ACT1_3', storyId: 'ACT1_3' }),
  onClose_STORY_DIALOG_ACT1_3: (s) => completeStoryAndChain(s, 'act1', 'STORY_ACT1_3', { id: 'STORY_ACT1_4', storyId: 'ACT1_4' }),
  onClose_STORY_DIALOG_ACT1_4: (s) => completeStoryAndChain(s, 'act1', 'STORY_ACT1_4', { id: 'STORY_ACT1_5', storyId: 'ACT1_5' }),
  onClose_STORY_DIALOG_ACT1_5: (s) => completeStoryAndChain(s, 'act1', 'STORY_ACT1_5', { id: 'STORY_ACT1_6', storyId: 'ACT1_6' }),
  onClose_STORY_DIALOG_ACT1_6: (s) => completeStoryAndChain(s, 'act1', 'STORY_ACT1_6', null),
  onClose_STORY_DIALOG_ACT1_SECRET: (s) => completeStoryAndChain(s, 'act1', 'STORY_ACT1_SECRET', null),
  onClose_STORY_DIALOG_ACT8_ENDING: (s) => (s.lastRunSummary ? s : returnToCity(s)),
};

export function runOnCloseStory(state, key) {
  const fn = ON_CLOSE_STORY_REGISTRY[key];
  return fn ? fn(state) : state;
}

/* Returning to City restores 100% HP and allows free stat/gear management,
 * while resetting the current Act gauntlet, run tracking, 50-hit Combo Aegis, and Run Summary state. */
export function returnToCity(state) {
  const stats = computeHeroStats(state.hero);
  const prevActId = state.locationId && state.locationId !== CITY_ID ? state.locationId : null;
  const resetTables = prevActId
    ? {
      ...state.random_encounters,
      [prevActId]: buildFreshActEncounterTable(state, prevActId),
    }
    : state.random_encounters;

  return {
    ...state,
    locationId: CITY_ID,
    active_enemy: null,
    gauntlet: null,
    activeRun: null,
    lastRunSummary: null,
    next_encounters: [],
    random_encounters: resetTables,
    attack_combo: 0,
    combo_shield: false,
    shield_charge: 0,
    parry_tight_active: false,
    followup_active: false,
    disruption: null,
    timing_center: TIMING.DEFAULT_CENTER_RATIO,
    hero: {
      ...state.hero,
      isInCombat: false,
      health: stats.health_full,
      shield: 0,
      attack_cooldown: stats.attack_speed,
    },
  };
}

export function enterAct(state, actId) {
  const normalizedHero = {
    ...state.hero,
    current_enchantment: normalizeCombatEnchantment(state.hero.current_enchantment),
  };
  const stats = computeHeroStats(normalizedHero);
  const total = getActGauntletMeta(actId).total;
  return {
    ...state,
    locationId: actId,
    active_enemy: null,
    gauntlet: {
      actId,
      step: 0,
      total,
    },
    activeRun: createActiveRun(actId, 0),
    lastRunSummary: null,
    random_encounters: {
      ...state.random_encounters,
      [actId]: buildFreshActEncounterTable(state, actId),
    },
    parry_tight_active: false,
    followup_active: false,
    disruption: null,
    timing_center: TIMING.DEFAULT_CENTER_RATIO,
    hero: {
      ...normalizedHero,
      isInCombat: false,
      shield: Math.min(normalizedHero.shield || 0, stats.shield_max),
      attack_cooldown: stats.attack_speed,
    },
  };
}

export { createActiveRun, getActGauntletMeta, GAUNTLET_MINIBOSS_INDEX, GAUNTLET_TOTAL_ENCOUNTERS };
