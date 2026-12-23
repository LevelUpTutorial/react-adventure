/* Pure progression engine: XP curve, level-up rolls, stat allocation/respec,
 * immutable enemy spawning, weighted encounter picking, and boss/story callbacks. */
import {
  MAX_LEVEL,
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
} from '../data/constants.js';
import { ENEMIES } from '../data/enemies.js';
import { ACT_ENCOUNTERS, STORY_WEIGHT } from '../data/encounters.js';
import { CITY_ID } from '../data/locations.js';
import { computeHeroStats } from './gameStateFactory.js';

export const UPGRADE_POOL = [
  { key: UPGRADE_DAMAGE, label: UPGRADE_DAMAGE, shortLabel: 'Attack', delta: '+5' },
  { key: UPGRADE_MAX_HEALTH, label: UPGRADE_MAX_HEALTH, shortLabel: 'Max HP', delta: '+50' },
  { key: UPGRADE_CRIT_CHANCE, label: UPGRADE_CRIT_CHANCE, shortLabel: 'Crit Chance', delta: '+2%' },
  { key: UPGRADE_CRIT_DAMAGE, label: UPGRADE_CRIT_DAMAGE, shortLabel: 'Crit Damage', delta: '+10%' },
  { key: UPGRADE_EVADE_CHANCE, label: UPGRADE_EVADE_CHANCE, shortLabel: 'Evade Chance', delta: '+2%' },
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

  const updatedHero = {
    ...hero,
    unspent_points: spendUnspentPoint ? hero.unspent_points - 1 : hero.unspent_points,
    upgradeCounts: {
      ...hero.upgradeCounts,
      [upgradeKey]: currentCount + 1,
    },
  };

  const stats = computeHeroStats(updatedHero);
  return {
    ...updatedHero,
    health: upgradeKey === UPGRADE_MAX_HEALTH ? stats.health_full : Math.min(updatedHero.health, stats.health_full),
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
  return {
    hero: {
      ...hero,
      level,
      xp,
      xp_to_levelup,
      health: levelsGained > 0 ? stats.health_full : hero.health,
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
    if (r <= 0) return i;
  }
  return levelRange;
}

function scaleValue(baseValue, changePerLevel, targetLevel, baseLevel) {
  const scaled = baseValue * (1 + changePerLevel * (targetLevel - baseLevel));
  return Math.max(5, Math.round(scaled / 5) * 5);
}

/* Always clones from the frozen enemy template so static data can never drift. */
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

  return {
    ...template,
    level,
    health,
    health_full: health,
    xp_reward,
    attack,
    attack_cooldown: template.attack_speed,
    status: { slowed: 0 },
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

function completeActBoss(state, actId, bossEncounterId, nextActNum, nextActId) {
  const current = state.random_encounters[actId] || [];
  const updatedList = current.map((e) => (e.id === bossEncounterId ? { ...e, weight: 0 } : e));
  return {
    ...state,
    acts_progression: Math.max(state.acts_progression, nextActNum),
    locationId: nextActId,
    random_encounters: {
      ...state.random_encounters,
      [actId]: updatedList,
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
  onClose_STORY_DIALOG_ACT8_ENDING: (s) => returnToCity(s),
};

export function runOnCloseStory(state, key) {
  const fn = ON_CLOSE_STORY_REGISTRY[key];
  return fn ? fn(state) : state;
}

export function returnToCity(state) {
  const stats = computeHeroStats(state.hero);
  return {
    ...state,
    locationId: CITY_ID,
    active_enemy: null,
    counter_available: false,
    hero: {
      ...state.hero,
      isInCombat: false,
      health: stats.health_full,
      attack_cooldown: stats.attack_speed,
    },
  };
}

export function enterAct(state, actId) {
  const stats = computeHeroStats(state.hero);
  return {
    ...state,
    locationId: actId,
    active_enemy: null,
    counter_available: false,
    hero: {
      ...state.hero,
      isInCombat: false,
      attack_cooldown: stats.attack_speed,
    },
  };
}
