/* High-responsiveness requestAnimationFrame game engine hook.
 * Keeps 60/120fps cooldown, hold-charge, burn DoT, and enemy archetype timers in mutable refs
 * (zero React re-render churn) while updating React state on discrete combat events. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_GAME_MODE,
  GAME_MODES,
  HITSTOP_MS,
  LOW_HP_THRESHOLD_RATIO,
  MINI_BOSS_HEAL_PCT,
  RUN_OUTCOMES,
  TIMING,
  isHardcoreMode,
} from '../data/constants.js';
import {
  ID_FIRE,
  ID_ICE,
  ID_LIGHTNING,
  ID_NONE,
  getIceChillSlowPctForStacks,
} from '../data/enchantments.js';
import {
  ARCHETYPE_COUNTER,
  ARCHETYPE_DISRUPTOR,
  ENEMY_ARCHETYPE_TIMING,
} from '../data/enemyArchetypes.js';
import {
  SKILL_BLOOD_PACT,
  SKILL_IDS,
  SKILL_LIST,
  SKILL_NO_MERCY,
  SKILL_RULES,
  SKILL_TACTICAL_SURGE,
  createCleanSkillState,
} from '../data/skills.js';
import { CITY_ID, getLocationById } from '../data/locations.js';
import { STORIES } from '../data/stories.js';
import { computeHeroStats } from '../engine/gameStateFactory.js';
import {
  CHEST_REVEAL_PHASE,
  advanceChestTap,
  canDisplayChestReveal,
  canDisplayLootPopup,
  completeChestOpenBurst,
  createChestRevealState,
  skipChestReveal,
  triggerChestAutoOpen,
} from '../engine/chestReveal.js';
import {
  advanceEnemyElementalTimers,
  advanceHeroSkillTimers,
  evaluateTiming,
  getEffectiveAttackSpeed,
  getParryWindowMs,
  getTimingWindows,
  isBloodPactActive,
  normalizeSkillState,
  resolveCounterStanceEnd,
  resolveEnemyBurnTick,
  resolveEnemyStrike,
  resolveHeroParry,
  resolveHeroSkill,
  resolveHeroStrike,
  resolveHeroTimeout,
  selectHeroEnchantment,
} from '../engine/combat.js';
import {
  reforgeLootItem,
  resolveEquipLoot,
  resolveKeepLoot,
} from '../engine/loot.js';
import {
  getActiveRunModifiers,
  getPrecisionWindowMult,
  getRunHeat,
  getRunMode,
  isAssistedRun,
} from '../engine/modifiers.js';
import {
  applyStatUpgrade,
  canRerollLevelUpChoices,
  canRetreatFromRun,
  createActiveEnemy,
  deriveIsCombatPaused,
  enterAct,
  getActGauntletMeta,
  getLevelUpRerollsLeft,
  recordRunEquippedUpgrade,
  refundStatUpgrade,
  rerollLevelUpChoices,
  resolveInitialSessionState,
  resolveNextGauntletEncounter,
  respecAllHeroStats,
  retreatWithRunSummary,
  returnToCity,
  rollLevelUpChoices,
  runOnCloseStory,
  saveModifierPreset,
  syncActiveRun,
} from '../engine/progression.js';
import { deleteGameState, saveGameState } from '../engine/storage.js';
import {
  isMusicMuted,
  isSfxMuted,
  playBossEntryFeedback,
  playCasterCastFeedback,
  playChargeReadyFeedback,
  playChargeStartFeedback,
  playChestTapFeedback,
  playComboMilestoneFeedback,
  playConfettiFirework,
  playCounterStanceTelegraphFeedback,
  playDisruptionFeedback,
  playEnchantmentSwapFeedback,
  playEnemyHitFeedback,
  playEnrageFeedback,
  playFollowupSpawnFeedback,
  playHitFeedback,
  playLevelUpFeedback,
  playLootDropFeedback,
  playLowHpPulse,
  playMiniBossHealFeedback,
  playMissFeedback,
  playParryFeedback,
  playParryWhiffFeedback,
  playRarityConfetti,
  playReforgeFeedback,
  playRunOutcomeFeedback,
  playSalvageEssenceFeedback,
  playShieldShatterFeedback,
  playSkillFeedback,
  playUpgradeConfirmFeedback,
  playUpgradeRerollFeedback,
  resetLowHpPulseCooldown,
  setMusicMuted,
  setSfxMuted,
  stopMusic,
  unlockAudio,
  updateMusicContext,
} from '../engine/audio.js';

const MAX_DT_MS = 80;
const ENCOUNTER_TRANSITION_MS = 270;
const BOSS_DEATH_TRANSITION_MS = 680;
const HERO_DEFEAT_TRANSITION_MS = 460;

let fxIdCounter = 1;
function nextFxId() {
  fxIdCounter += 1;
  return fxIdCounter;
}

export function useGameEngine({
  heroName,
  gender,
  gameMode = DEFAULT_GAME_MODE,
  savedGameState,
  onExitToTitle,
}) {
  const initialSessionRef = useRef(null);
  if (initialSessionRef.current === null) {
    initialSessionRef.current = resolveInitialSessionState({
      heroName,
      gender,
      gameMode,
      savedGameState,
    });
  }

  const [gameState, setGameState] = useState(() => initialSessionRef.current.initialState);

  // Live mirror ref so rAF loop and pointer handlers always see latest state immediately
  const stateRef = useRef(gameState);
  stateRef.current = gameState;

  // High-frequency live timers (read at 60/120fps without React re-renders)
  const heroCooldownRef = useRef(gameState.hero.attack_cooldown);
  const heroAttackSpeedRef = useRef(
    getEffectiveAttackSpeed(
      computeHeroStats(gameState.hero).attack_speed,
      gameState.attack_combo,
      Boolean(gameState.followup_active),
      { bloodPactActive: isBloodPactActive(gameState) },
    ),
  );
  const enemyCooldownRef = useRef(gameState.active_enemy?.attack_cooldown || 0);
  const parryLockoutRef = useRef(0);
  const chargeStartRef = useRef(0);
  const chargeReadyChimedRef = useRef(false);
  const enemyArchetypeTimerRef = useRef(
    gameState.active_enemy?.archetype === ARCHETYPE_DISRUPTOR
      ? ENEMY_ARCHETYPE_TIMING.DISRUPTOR_COOLDOWN_MS
      : (gameState.active_enemy?.archetype === ARCHETYPE_COUNTER
        ? ENEMY_ARCHETYPE_TIMING.COUNTER_COOLDOWN_MS
        : 0),
  );
  const disruptionRemainingRef = useRef(0);
  const chillRemainingRef = useRef(gameState.active_enemy?.status?.chillRemainingMs || 0);
  const frostbitRemainingRef = useRef(gameState.active_enemy?.status?.frostbitRemainingMs || 0);
  const shockedRemainingRef = useRef(gameState.active_enemy?.status?.shockedRemainingMs || 0);
  const scorchedRemainingRef = useRef(gameState.active_enemy?.status?.scorchedRemainingMs || 0);
  const initialNormalizedSkills = normalizeSkillState(gameState.skills);
  const skillActiveRefs = useRef({ ...initialNormalizedSkills.active });
  const skillCooldownRefs = useRef({ ...initialNormalizedSkills.cooldowns });
  const burnAccumulatorRef = useRef(0);
  const hitstopRemainingRef = useRef(0);
  const encounterDelayRef = useRef(0);
  const playtimeAccumulatorRef = useRef(0);

  // Modal & pause states
  const [activeStory, setActiveStory] = useState(null);
  const [pendingUpgrades, setPendingUpgrades] = useState(0);
  const [upgradeOptions, setUpgradeOptions] = useState([]);
  const [chestReveal, setChestReveal] = useState(null);
  const [pendingLoot, setPendingLoot] = useState(null);
  const [isDeathAnimating, setIsDeathAnimating] = useState(false);
  const [isInventoryOpen, setInventoryOpen] = useState(false);
  const [isSkillsOpen, setSkillsOpen] = useState(false);
  const [isCityConfirmOpen, setCityConfirmOpen] = useState(false);
  const [isPauseOpen, setPauseOpen] = useState(() => Boolean(initialSessionRef.current.startPaused));
  const [isGuideOpen, setGuideOpen] = useState(false);
  const [sfxMutedState, setSfxMutedState] = useState(() => isSfxMuted());
  const [musicMutedState, setMusicMutedState] = useState(() => isMusicMuted());

  // Combat juice & visual feedback state
  const [floatingTexts, setFloatingTexts] = useState([]);
  const [bursts, setBursts] = useState([]);
  const [heroAnim, setHeroAnim] = useState(null);
  const [heroFlash, setHeroFlash] = useState(null);
  const [enemyAnim, setEnemyAnim] = useState(null);
  const [enemyFlash, setEnemyFlash] = useState(null);
  const [shieldBreakFx, setShieldBreakFx] = useState(null);
  const [deathFx, setDeathFx] = useState(null);
  const [enchantBurst, setEnchantBurst] = useState(null);
  const [comboMilestoneFx, setComboMilestoneFx] = useState(null);
  const [edgeJolt, setEdgeJolt] = useState(null);
  const [screenShake, setScreenShake] = useState(null);
  const [timingBanner, setTimingBanner] = useState(null);
  const [essenceToast, setEssenceToast] = useState(null);
  const [respecToast, setRespecToast] = useState(null);

  const upgradeOptionsRef = useRef(upgradeOptions);
  upgradeOptionsRef.current = upgradeOptions;
  const chestRevealRef = useRef(chestReveal);
  chestRevealRef.current = chestReveal;
  const chestAutoOpenTimerRef = useRef(null);
  const chestBurstTimerRef = useRef(null);
  const deathTimerRef = useRef(null);
  const essenceToastTimerRef = useRef(null);
  const respecToastTimerRef = useRef(null);

  const hasQueuedVictoryStory = Boolean(
    gameState.lastRunSummary?.outcome === RUN_OUTCOMES.VICTORY
    && gameState.next_encounters?.[0]?.category === 'story',
  );

  const showUpgradeModal = Boolean(pendingUpgrades > 0 && !activeStory && !isDeathAnimating);
  const levelupRerollsLeft = getLevelUpRerollsLeft(gameState);
  const canRerollUpgrades = canRerollLevelUpChoices(gameState);
  const showChestReveal = canDisplayChestReveal({
    chestReveal,
    activeStory,
    pendingUpgrades,
    isDeathAnimating,
  });
  const showLootPopup = canDisplayLootPopup({
    pendingLoot,
    chestReveal,
    activeStory,
    pendingUpgrades,
  });

  const showRunSummary = Boolean(
    gameState.lastRunSummary
    && !activeStory
    && pendingUpgrades === 0
    && !chestReveal
    && !pendingLoot
    && !hasQueuedVictoryStory
    && !isDeathAnimating,
  );

  const isPaused = deriveIsCombatPaused({
    activeStory,
    pendingUpgrades,
    chestReveal,
    pendingLoot,
    isInventoryOpen,
    isSkillsOpen,
    isCityConfirmOpen,
    isPauseOpen,
    isGuideOpen,
    hasRunSummary: Boolean(gameState.lastRunSummary),
  });
  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;

  const heroStats = useMemo(() => computeHeroStats(gameState.hero), [gameState.hero]);
  const heroMaxHpRef = useRef(heroStats.health_full);
  heroMaxHpRef.current = heroStats.health_full;
  const bloodPactActive = isBloodPactActive(gameState);
  const effectiveAttackSpeed = useMemo(
    () => getEffectiveAttackSpeed(
      heroStats.attack_speed,
      gameState.attack_combo,
      Boolean(gameState.followup_active),
      { bloodPactActive },
    ),
    [heroStats.attack_speed, gameState.attack_combo, gameState.followup_active, bloodPactActive],
  );
  heroAttackSpeedRef.current = effectiveAttackSpeed;
  const enemyTotalSpeed = gameState.active_enemy
    ? (gameState.active_enemy.current_max_cd
      || (gameState.active_enemy.attack_speed + (gameState.active_enemy.status?.slowed || 0)))
    : 1200;
  const parryWindowMs = useMemo(
    () => getParryWindowMs(heroStats, enemyTotalSpeed, Boolean(gameState.parry_tight_active)),
    [heroStats, enemyTotalSpeed, gameState.parry_tight_active],
  );
  const runModifiers = useMemo(
    () => getActiveRunModifiers(gameState),
    [gameState],
  );
  const precisionWindowMult = useMemo(
    () => getPrecisionWindowMult(runModifiers),
    [runModifiers],
  );
  const runMode = getRunMode(gameState);
  const runHeat = getRunHeat(gameState);
  const isAssisted = isAssistedRun(gameState);
  const location = useMemo(() => getLocationById(gameState.locationId), [gameState.locationId]);

  const gauntletMeta = getActGauntletMeta(gameState.locationId);
  const gauntletStep = gameState.gauntlet?.step || 0;
  const gauntletTotal = gameState.gauntlet?.total || gauntletMeta.total;
  const isMiniBoss = gameState.locationId !== CITY_ID && gauntletStep === gauntletMeta.miniBossIndex;
  const isActBoss = gameState.locationId !== CITY_ID && gauntletStep >= gauntletTotal;
  const isLowHp = Boolean(
    gameState.locationId !== CITY_ID
    && gameState.hero.health > 0
    && heroStats.health_full > 0
    && gameState.hero.health / heroStats.health_full < LOW_HP_THRESHOLD_RATIO,
  );

  const runOutcome = gameState.lastRunSummary?.outcome || null;
  let lowHpMode = 'off';
  if (gameState.locationId !== CITY_ID) {
    if (runOutcome === RUN_OUTCOMES.VICTORY) {
      lowHpMode = 'off';
    } else if (runOutcome === RUN_OUTCOMES.DEFEAT || runOutcome === RUN_OUTCOMES.RETREAT) {
      lowHpMode = isLowHp || gameState.hero.health <= 0 ? 'calming' : 'off';
    } else if (isLowHp) {
      lowHpMode = 'active';
    }
  }

  // Sync adaptive non-synced City / per-Act music grooves, boss/low-HP tension & run-ending resolution
  useEffect(() => {
    updateMusicContext({
      locationId: gameState.locationId,
      isMiniBoss,
      isActBoss,
      isLowHp,
      isPaused: isPaused && gameState.locationId !== CITY_ID,
      runOutcome,
    });
  }, [gameState.locationId, isMiniBoss, isActBoss, isLowHp, isPaused, runOutcome]);

  // Resume suspended Web Audio context cleanly on first user gesture and stop grooves on unmount
  useEffect(() => {
    const handleGestureUnlock = () => {
      unlockAudio();
    };
    window.addEventListener('pointerdown', handleGestureUnlock, { passive: true });
    window.addEventListener('keydown', handleGestureUnlock);
    return () => {
      window.removeEventListener('pointerdown', handleGestureUnlock);
      window.removeEventListener('keydown', handleGestureUnlock);
      if (essenceToastTimerRef.current) {
        clearTimeout(essenceToastTimerRef.current);
        essenceToastTimerRef.current = null;
      }
      if (respecToastTimerRef.current) {
        clearTimeout(respecToastTimerRef.current);
        respecToastTimerRef.current = null;
      }
      stopMusic();
      resetLowHpPulseCooldown();
    };
  }, []);

  const resetSkillTimerRefs = useCallback(() => {
    const clean = createCleanSkillState();
    skillActiveRefs.current = { ...clean.active };
    skillCooldownRefs.current = { ...clean.cooldowns };
  }, []);

  const syncLiveTimers = useCallback((baseState, {
    heroCd,
    enemyCd,
    statusOverrides,
    skillOverrides,
  } = {}) => {
    const nextHeroCd = heroCd !== undefined ? heroCd : heroCooldownRef.current;
    const nextEnemyCd = enemyCd !== undefined ? enemyCd : enemyCooldownRef.current;
    const nextSkills = createCleanSkillState();
    for (const id of SKILL_IDS) {
      nextSkills.active[id] = Math.max(0, skillActiveRefs.current[id] || 0);
      nextSkills.cooldowns[id] = Math.max(0, skillCooldownRefs.current[id] || 0);
    }
    if (skillOverrides?.active) {
      Object.assign(nextSkills.active, skillOverrides.active);
    }
    if (skillOverrides?.cooldowns) {
      Object.assign(nextSkills.cooldowns, skillOverrides.cooldowns);
    }
    return {
      ...baseState,
      skills: nextSkills,
      hero: {
        ...baseState.hero,
        attack_cooldown: nextHeroCd,
      },
      active_enemy: baseState.active_enemy
        ? {
          ...baseState.active_enemy,
          attack_cooldown: nextEnemyCd,
          status: {
            ...(baseState.active_enemy.status || {}),
            chillRemainingMs: Math.max(0, chillRemainingRef.current),
            frostbitRemainingMs: Math.max(0, frostbitRemainingRef.current),
            shockedRemainingMs: Math.max(0, shockedRemainingRef.current),
            scorchedRemainingMs: Math.max(0, scorchedRemainingRef.current),
            ...(statusOverrides || {}),
          },
        }
        : null,
    };
  }, []);

  const commitState = useCallback((nextState) => {
    stateRef.current = nextState;
    const nextStats = computeHeroStats(nextState.hero);
    heroAttackSpeedRef.current = getEffectiveAttackSpeed(
      nextStats.attack_speed,
      nextState.attack_combo,
      Boolean(nextState.followup_active),
      { bloodPactActive: isBloodPactActive(nextState) },
    );
    heroCooldownRef.current = nextState.hero.attack_cooldown;
    enemyCooldownRef.current = nextState.active_enemy?.attack_cooldown || 0;
    chillRemainingRef.current = nextState.active_enemy?.status?.chillRemainingMs || 0;
    frostbitRemainingRef.current = nextState.active_enemy?.status?.frostbitRemainingMs || 0;
    shockedRemainingRef.current = nextState.active_enemy?.status?.shockedRemainingMs || 0;
    scorchedRemainingRef.current = nextState.active_enemy?.status?.scorchedRemainingMs || 0;
    const normalizedSkills = normalizeSkillState(nextState.skills);
    skillActiveRefs.current = { ...normalizedSkills.active };
    skillCooldownRefs.current = { ...normalizedSkills.cooldowns };
    setGameState(nextState);
  }, []);

  // --- FX helpers -----------------------------------------------------------
  const pushFloatingText = useCallback((entry) => {
    const id = nextFxId();
    setFloatingTexts((prev) => [...prev.slice(-10), { id, ...entry }]);
    setTimeout(() => {
      setFloatingTexts((prev) => prev.filter((item) => item.id !== id));
    }, entry.duration || 820);
  }, []);

  const pushBurst = useCallback((entry) => {
    const id = nextFxId();
    setBursts((prev) => [...prev.slice(-6), { id, ...entry }]);
    setTimeout(() => {
      setBursts((prev) => prev.filter((item) => item.id !== id));
    }, entry.duration || 420);
  }, []);

  const triggerHeroAnim = useCallback((type, duration = 220) => {
    const id = nextFxId();
    setHeroAnim({ id, type });
    setTimeout(() => {
      setHeroAnim((prev) => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  const triggerHeroFlash = useCallback((variant, duration = 220) => {
    const id = nextFxId();
    setHeroFlash({ id, variant });
    setTimeout(() => {
      setHeroFlash((prev) => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  const triggerEnemyAnim = useCallback((type, duration = 220) => {
    const id = nextFxId();
    setEnemyAnim({ id, type });
    setTimeout(() => {
      setEnemyAnim((prev) => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  const triggerEnemyFlash = useCallback((variant, duration = 220) => {
    const id = nextFxId();
    setEnemyFlash({ id, variant });
    setTimeout(() => {
      setEnemyFlash((prev) => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  const triggerShieldBreakFx = useCallback((duration = 420) => {
    const id = nextFxId();
    setShieldBreakFx({ id });
    setTimeout(() => {
      setShieldBreakFx((prev) => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  const triggerDeathFx = useCallback((isBoss = false, duration = 300) => {
    const id = nextFxId();
    setDeathFx({ id, isBoss });
    setTimeout(() => {
      setDeathFx((prev) => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  const triggerEnchantBurst = useCallback((element, duration = 380) => {
    const id = nextFxId();
    setEnchantBurst({ id, element });
    setTimeout(() => {
      setEnchantBurst((prev) => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  const triggerComboMilestoneFx = useCallback((milestone, duration = 680) => {
    const id = nextFxId();
    setComboMilestoneFx({ id, milestone });
    setTimeout(() => {
      setComboMilestoneFx((prev) => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  const triggerEdgeJolt = useCallback((intensity = 'light', duration = 240) => {
    const id = nextFxId();
    setEdgeJolt({ id, intensity });
    setTimeout(() => {
      setEdgeJolt((prev) => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  const triggerShake = useCallback((intensity = 'light', duration = 200) => {
    const id = nextFxId();
    setScreenShake({ id, intensity });
    setTimeout(() => {
      setScreenShake((prev) => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  const triggerBanner = useCallback((label, variant, sublabel = '') => {
    const id = nextFxId();
    setTimingBanner({ id, label, variant, sublabel });
    setTimeout(() => {
      setTimingBanner((prev) => (prev?.id === id ? null : prev));
    }, 620);
  }, []);

  const triggerEssenceToast = useCallback((amount, essenceType = 'legendary') => {
    if (!amount || amount <= 0) return;
    if (essenceToastTimerRef.current) {
      clearTimeout(essenceToastTimerRef.current);
    }
    const id = nextFxId();
    setEssenceToast({ id, amount, essenceType });
    essenceToastTimerRef.current = setTimeout(() => {
      essenceToastTimerRef.current = null;
      setEssenceToast((prev) => (prev?.id === id ? null : prev));
    }, 1350);
  }, []);

  const triggerRespecToast = useCallback(() => {
    if (respecToastTimerRef.current) {
      clearTimeout(respecToastTimerRef.current);
    }
    const id = nextFxId();
    setRespecToast({ id, text: '50x Combo! +1 Respec Point' });
    respecToastTimerRef.current = setTimeout(() => {
      respecToastTimerRef.current = null;
      setRespecToast((prev) => (prev?.id === id ? null : prev));
    }, 2400);
  }, []);

  const clearChestTimers = useCallback(() => {
    if (chestAutoOpenTimerRef.current) {
      clearTimeout(chestAutoOpenTimerRef.current);
      chestAutoOpenTimerRef.current = null;
    }
    if (chestBurstTimerRef.current) {
      clearTimeout(chestBurstTimerRef.current);
      chestBurstTimerRef.current = null;
    }
  }, []);

  const startDeathWindow = useCallback((durationMs) => {
    if (deathTimerRef.current) {
      clearTimeout(deathTimerRef.current);
    }
    setIsDeathAnimating(true);
    deathTimerRef.current = setTimeout(() => {
      deathTimerRef.current = null;
      setIsDeathAnimating(false);
    }, durationMs);
  }, []);

  // --- Interactive Chest Reveal open burst scheduler -----------------------
  const scheduleChestOpenBurst = useCallback((rarity, openBurstMs) => {
    clearChestTimers();
    playLootDropFeedback(rarity);
    playRarityConfetti(rarity);
    chestBurstTimerRef.current = setTimeout(() => {
      chestBurstTimerRef.current = null;
      const { loot } = completeChestOpenBurst(chestRevealRef.current);
      chestRevealRef.current = null;
      setChestReveal(null);
      if (loot) {
        setPendingLoot(loot);
      }
    }, openBurstMs);
  }, [clearChestTimers]);

  // --- Process pure engine events into tactile FX & modals ------------------
  const processCombatEvents = useCallback((events, nextState) => {
    for (const ev of events) {
      if (ev.type === 'heroHit') {
        playHitFeedback(ev.tier, ev.isCrit, {
          isHeavy: ev.isHeavy,
          isFollowup: ev.isFollowup,
        });
        if (ev.spawnedFollowup) playFollowupSpawnFeedback();
        if (ev.shieldBroken) {
          playShieldShatterFeedback();
          triggerShieldBreakFx(420);
        }
        if (ev.castInterrupted) {
          disruptionRemainingRef.current = 0;
          enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.DISRUPTOR_COOLDOWN_MS;
          playDisruptionFeedback(true);
        }
        if (ev.justEnraged) {
          playEnrageFeedback();
          pushBurst({ target: 'enemy', variant: 'enrage', duration: 460 });
        }

        if (ev.isHeavy) {
          hitstopRemainingRef.current = HITSTOP_MS.heavy;
        } else if (ev.isFollowup) {
          hitstopRemainingRef.current = HITSTOP_MS.followup;
        } else if (ev.tier === 'perfect' && ev.isCrit) {
          hitstopRemainingRef.current = HITSTOP_MS.perfectCrit;
        } else if (ev.isCrit) {
          hitstopRemainingRef.current = HITSTOP_MS.crit;
        } else if (ev.tier === 'perfect') {
          hitstopRemainingRef.current = HITSTOP_MS.perfect;
        }

        if (ev.isHeavy) {
          triggerHeroAnim('strike-heavy', 250);
          triggerEnemyAnim(ev.justEnraged ? 'enrage-burst' : 'heavy-hit', ev.justEnraged ? 340 : 250);
          triggerEnemyFlash(ev.shieldBroken ? 'shield-break' : 'heavy', 240);
          triggerShake('heavy', 240);
          pushBurst({ target: 'enemy', variant: 'heavy', duration: 400 });
        } else if (ev.isFollowup) {
          triggerHeroAnim('strike-followup', 165);
          triggerEnemyAnim(ev.justEnraged ? 'enrage-burst' : 'hit-followup', ev.justEnraged ? 340 : 185);
          triggerEnemyFlash(ev.shieldBroken ? 'shield-break' : 'parry', 180);
          triggerShake('medium', 160);
          pushBurst({ target: 'enemy', variant: 'followup', duration: 320 });
        } else if (ev.tier === 'perfect' || ev.isCrit) {
          triggerHeroAnim('strike-perfect', 220);
          triggerEnemyAnim(ev.justEnraged ? 'enrage-burst' : 'heavy-hit', ev.justEnraged ? 340 : 230);
          triggerEnemyFlash(ev.shieldBroken ? 'shield-break' : (ev.tier === 'perfect' ? 'perfect' : 'heavy'), 210);
          triggerShake(ev.tier === 'perfect' && ev.isCrit ? 'heavy' : 'medium', 200);
          pushBurst({
            target: 'enemy',
            variant: ev.tier === 'perfect' ? 'perfect' : 'crit',
            duration: 360,
          });
        } else {
          triggerHeroAnim('strike-good', 175);
          triggerEnemyAnim(ev.justEnraged ? 'enrage-burst' : 'hit', ev.justEnraged ? 340 : 185);
          triggerEnemyFlash(ev.shieldBroken ? 'shield-break' : 'hit', 170);
          pushBurst({ target: 'enemy', variant: 'good', duration: 280 });
        }

        if (ev.justEnraged) {
          triggerBanner('ENRAGED!', 'crit', 'PHASE 2 · HEAVY SLAMS');
        } else if (ev.heavyInterrupted) {
          playDisruptionFeedback(true);
          triggerBanner('SLAM INTERRUPTED!', 'counter', '⚡ STUNNED');
        } else if (ev.castInterrupted) {
          triggerBanner('CAST INTERRUPTED!', 'counter', '⚡ HEX SHATTERED');
        } else if (ev.shieldBroken) {
          triggerBanner(
            'SHIELD BROKEN!',
            'perfect',
            ev.shieldBreakComboBonus > 0 ? `+${ev.shieldBreakComboBonus}x BONUS COMBO` : 'FULL DAMAGE UNLOCKED',
          );
        } else if (ev.isHeavy) {
          triggerBanner(
            ev.tier === 'perfect' ? 'HEAVY PERFECT!' : 'HEAVY BREAKER!',
            'perfect',
            'STAGGER + BURST',
          );
        } else if (ev.isFollowup) {
          triggerBanner(
            ev.isCrit ? 'DOUBLE-BEAT CRIT!' : 'DOUBLE-BEAT!',
            'counter',
            `RAPID FOLLOW-UP · ${ev.combo}x`,
          );
        } else if (ev.tier === 'perfect') {
          const perfSub = ev.spawnedFollowup
            ? 'TAP DOUBLE-BEAT!'
            : ev.lightningComboBonus > 0
              ? `+35% · +${1 + ev.lightningComboBonus}x COMBO ⚡`
              : (ev.isCrit ? '+35% · CRIT' : '+35% DMG');
          triggerBanner(
            ev.isCrit ? 'PERFECT CRIT!' : 'PERFECT!',
            'perfect',
            perfSub,
          );
        } else {
          triggerBanner(ev.isCrit ? 'GOOD CRIT!' : 'GOOD!', ev.isCrit ? 'crit' : 'good');
        }

        const floatTag = ev.isHeavy
          ? 'HEAVY'
          : ev.isFollowup
            ? '2ND BEAT'
            : (ev.tier === 'perfect' ? 'PERFECT' : (ev.isCrit ? 'CRIT' : ''));

        pushFloatingText({
          target: 'enemy',
          text: ev.isCrit || ev.isHeavy ? `${ev.damage}!` : `${ev.damage}`,
          tag: floatTag,
          variant: ev.isHeavy || ev.tier === 'perfect'
            ? (ev.isCrit ? 'perfect-crit' : 'perfect')
            : ev.isFollowup
              ? 'counter'
              : (ev.isCrit ? 'crit' : 'good'),
          duration: ev.isHeavy || ev.isCrit || ev.tier === 'perfect' ? 940 : 760,
        });

        if (ev.lightningBoltDmg > 0) {
          pushFloatingText({
            target: 'enemy',
            text: `⚡ ${ev.lightningBoltDmg}`,
            tag: '3RD HIT BOLT',
            variant: 'stun',
            offsetY: 22,
            duration: 880,
          });
        }

        if (ev.affixShieldGained > 0) {
          pushFloatingText({
            target: 'hero',
            text: `+${ev.affixShieldGained}🛡`,
            variant: 'shield',
            offsetY: 16,
            duration: 820,
          });
        }
        if (ev.affixHpHealed > 0) {
          pushFloatingText({
            target: 'hero',
            text: `+${ev.affixHpHealed}❤`,
            variant: 'good',
            offsetY: 32,
            duration: 820,
          });
        }
        if (ev.bloodPactHpHealed > 0 || ev.bloodPactShieldGained > 0) {
          const postBloodStats = computeHeroStats(nextState.hero);
          if (
            postBloodStats.health_full > 0
            && nextState.hero.health / postBloodStats.health_full >= LOW_HP_THRESHOLD_RATIO
          ) {
            resetLowHpPulseCooldown();
          }
          if (ev.bloodPactHpHealed > 0) {
            pushFloatingText({
              target: 'hero',
              text: `+${ev.bloodPactHpHealed}🩸`,
              variant: 'good',
              offsetY: 18,
              duration: 740,
            });
          }
          if (ev.bloodPactShieldGained > 0) {
            pushFloatingText({
              target: 'hero',
              text: `+${ev.bloodPactShieldGained}🛡`,
              variant: 'shield',
              offsetY: ev.bloodPactHpHealed > 0 ? 34 : 18,
              duration: 740,
            });
          }
        }
        if (ev.shieldBreakComboBonus > 0) {
          pushFloatingText({
            target: 'hero',
            text: `+${ev.shieldBreakComboBonus}x COMBO`,
            variant: 'perfect',
            offsetY: -38,
            duration: 900,
          });
        } else if (ev.lightningComboBonus > 0) {
          pushFloatingText({
            target: 'hero',
            text: `+${ev.lightningComboBonus}⚡ COMBO`,
            variant: 'stun',
            offsetY: -36,
            duration: 820,
          });
        }

        if (ev.shieldBroken) {
          pushFloatingText({ target: 'enemy', text: 'SHIELD BROKEN!', variant: 'perfect', offsetY: -32, duration: 950 });
        } else if (ev.heavyInterrupted) {
          pushFloatingText({ target: 'enemy', text: '⚡ SLAM INTERRUPTED!', variant: 'stun', offsetY: -32, duration: 920 });
        } else if (ev.castInterrupted) {
          pushFloatingText({ target: 'enemy', text: '⚡ INTERRUPTED!', variant: 'stun', offsetY: -30, duration: 900 });
        } else if (ev.staggered) {
          pushFloatingText({ target: 'enemy', text: 'STAGGER!', variant: 'stun', offsetY: -26, duration: 820 });
        }

        if (ev.justEnraged) {
          pushFloatingText({ target: 'enemy', text: '🔥 ENRAGED!', variant: 'crit', offsetY: 24, duration: 980 });
        }

        if (ev.tierUp > 0) {
          pushFloatingText({
            target: 'hero',
            text: `TIER ${ev.tierUp}! +${ev.tierUp * TIMING.ESCALATION_DMG_PER_TIER}%`,
            variant: 'perfect',
            offsetY: -24,
            duration: 940,
          });
        }

        if (ev.appliedFrostbit) {
          pushFloatingText({ target: 'enemy', text: '❄️ FROSTBIT!', variant: 'slow', offsetY: -30, duration: 940 });
        } else if (ev.appliedShocked) {
          pushFloatingText({ target: 'enemy', text: '⚡ SHOCKED!', variant: 'stun', offsetY: -30, duration: 940 });
        } else if (ev.appliedScorched) {
          pushFloatingText({ target: 'enemy', text: '🔥 SCORCHED!', variant: 'reflect', offsetY: -30, duration: 940 });
        } else if (ev.appliedStun && !ev.castInterrupted && !ev.heavyInterrupted) {
          pushFloatingText({ target: 'enemy', text: 'STUNNED!', variant: 'stun', offsetY: -26, duration: 850 });
        } else if (ev.stunResisted) {
          pushFloatingText({ target: 'enemy', text: 'STUN IMMUNE', variant: 'miss', offsetY: -26, duration: 820 });
        } else if (ev.appliedSlow) {
          pushFloatingText({
            target: 'enemy',
            text: `❄️ CHILL -${ev.chillSlowPct || getIceChillSlowPctForStacks(ev.chillStacks || 1)}%`,
            variant: 'slow',
            offsetY: -26,
            duration: 800,
          });
        }

        if (ev.comboMilestone) {
          playComboMilestoneFeedback(ev.comboMilestone);
          triggerComboMilestoneFx(ev.comboMilestone, ev.comboMilestone >= 50 ? 820 : 640);
        }
      } else if (ev.type === 'heroParry') {
        parryLockoutRef.current = 0;
        const isTight = Boolean(ev.wasTightParry);
        playParryFeedback(ev.isCrit || ev.parriedHeavy, { isTight });
        hitstopRemainingRef.current = ev.parriedHeavy ? HITSTOP_MS.heavy : HITSTOP_MS.parry;

        if (ev.shieldBroken) {
          playShieldShatterFeedback();
          triggerShieldBreakFx(420);
        }
        if (ev.castInterrupted) {
          disruptionRemainingRef.current = 0;
          enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.DISRUPTOR_COOLDOWN_MS;
          playDisruptionFeedback(true);
        }
        if (ev.justEnraged) {
          playEnrageFeedback();
          pushBurst({ target: 'enemy', variant: 'enrage', duration: 460 });
        }

        triggerHeroAnim(isTight ? 'parry-tight' : 'parry-normal', isTight ? 225 : 195);
        triggerHeroFlash(isTight ? 'parry-tight' : 'parry-normal', isTight ? 230 : 185);
        triggerEnemyAnim(
          ev.justEnraged ? 'enrage-burst' : (isTight ? 'parry-tight-knockback' : 'parry-knockback'),
          ev.justEnraged ? 340 : (isTight ? 255 : 215),
        );
        triggerEnemyFlash(
          ev.shieldBroken ? 'shield-break' : (isTight ? 'parry-tight' : 'parry'),
          isTight ? 240 : 190,
        );
        triggerShake(ev.parriedHeavy || isTight ? 'heavy' : 'medium', isTight ? 230 : 195);
        pushBurst({
          target: 'hero',
          variant: isTight ? 'parry-tight' : 'parry-normal',
          duration: isTight ? 380 : 320,
        });
        pushBurst({
          target: 'enemy',
          variant: isTight ? 'parry-tight' : 'parry-normal',
          duration: isTight ? 420 : 360,
        });

        const parryTitle = ev.parriedHeavy
          ? 'HEAVY PARRY!'
          : (ev.isCrit ? 'PARRY CRIT!' : (isTight ? 'TIGHT PARRY!' : 'PARRIED!'));
        const parrySub = ev.flurryRemaining > 0
          ? `NEXT FLURRY BEAT (${ev.flurryRemaining} LEFT)!`
          : (ev.shieldGained > 0 ? `+${ev.shieldGained} SHIELD · ${ev.combo}x` : `RIPOSTE · ${ev.combo}x COMBO`);

        triggerBanner(parryTitle, 'counter', parrySub);

        pushFloatingText({
          target: 'hero',
          text: ev.shieldGained > 0 ? `PARRY +${ev.shieldGained}🛡` : (isTight ? 'TIGHT PARRY!' : 'PARRY!'),
          variant: 'shield',
          duration: 840,
        });
        if (ev.bloodPactHpHealed > 0 || ev.bloodPactShieldGained > 0) {
          const postBloodStats = computeHeroStats(nextState.hero);
          if (
            postBloodStats.health_full > 0
            && nextState.hero.health / postBloodStats.health_full >= LOW_HP_THRESHOLD_RATIO
          ) {
            resetLowHpPulseCooldown();
          }
          if (ev.bloodPactHpHealed > 0) {
            pushFloatingText({
              target: 'hero',
              text: `+${ev.bloodPactHpHealed}🩸`,
              variant: 'good',
              offsetY: 22,
              duration: 740,
            });
          }
          if (ev.bloodPactShieldGained > 0) {
            pushFloatingText({
              target: 'hero',
              text: `+${ev.bloodPactShieldGained}🛡`,
              variant: 'shield',
              offsetY: ev.bloodPactHpHealed > 0 ? 38 : 22,
              duration: 740,
            });
          }
        }
        pushFloatingText({
          target: 'enemy',
          text: ev.isCrit || ev.parriedHeavy ? `${ev.damage}!` : `${ev.damage}`,
          tag: ev.parriedHeavy ? 'HEAVY RIPOSTE' : (isTight ? 'TIGHT RIPOSTE' : 'RIPOSTE'),
          variant: 'counter',
          duration: 880,
        });

        if (ev.appliedBurnSec > 0) {
          pushFloatingText({
            target: 'enemy',
            text: `🔥 BURN ${ev.appliedBurnSec}s`,
            variant: 'reflect',
            offsetY: -28,
            duration: 860,
          });
        }
        if (
          ev.appliedChillSec > 0
          && !ev.appliedFrostbit
          && (!ev.appliedSlow || ev.appliedShocked || ev.appliedScorched || ev.appliedStun)
        ) {
          pushFloatingText({
            target: 'enemy',
            text: `❄️ CHILL ${ev.appliedChillSec}s`,
            variant: 'slow',
            offsetY: -18,
            duration: 860,
          });
        }
        if (ev.appliedStaticStacks > 0 && !ev.appliedShocked) {
          pushFloatingText({
            target: 'enemy',
            text: `⚡ STATIC ×${ev.staticStacks || ev.appliedStaticStacks}`,
            variant: 'stun',
            offsetY: -10,
            duration: 860,
          });
        }
        if (ev.lightningBoltDmg > 0) {
          pushFloatingText({
            target: 'enemy',
            text: `⚡ ${ev.lightningBoltDmg}`,
            tag: '3RD HIT BOLT',
            variant: 'stun',
            offsetY: 22,
            duration: 880,
          });
        }
        if (ev.shieldBreakComboBonus > 0) {
          pushFloatingText({
            target: 'hero',
            text: `+${ev.shieldBreakComboBonus}x COMBO`,
            variant: 'perfect',
            offsetY: -38,
            duration: 900,
          });
        }

        if (ev.justEnraged) {
          pushFloatingText({ target: 'enemy', text: '🔥 ENRAGED!', variant: 'crit', offsetY: 24, duration: 980 });
        }

        if (ev.tierUp > 0) {
          pushFloatingText({
            target: 'hero',
            text: `TIER ${ev.tierUp}! +${ev.tierUp * TIMING.ESCALATION_DMG_PER_TIER}%`,
            variant: 'perfect',
            offsetY: -26,
            duration: 940,
          });
        }

        if (ev.appliedFrostbit) {
          pushFloatingText({ target: 'enemy', text: '❄️ FROSTBIT!', variant: 'slow', offsetY: -30, duration: 940 });
        } else if (ev.appliedShocked) {
          pushFloatingText({ target: 'enemy', text: '⚡ SHOCKED!', variant: 'stun', offsetY: -30, duration: 940 });
        } else if (ev.appliedScorched) {
          pushFloatingText({ target: 'enemy', text: '🔥 SCORCHED!', variant: 'reflect', offsetY: -30, duration: 940 });
        } else if (ev.appliedStun) {
          pushFloatingText({ target: 'enemy', text: 'STUNNED!', variant: 'stun', offsetY: -26, duration: 850 });
        } else if (ev.appliedSlow) {
          pushFloatingText({
            target: 'enemy',
            text: `❄️ CHILL -${ev.chillSlowPct || getIceChillSlowPctForStacks(ev.chillStacks || 1)}%`,
            variant: 'slow',
            offsetY: -26,
            duration: 800,
          });
        }

        if (ev.comboMilestone) {
          playComboMilestoneFeedback(ev.comboMilestone);
          triggerComboMilestoneFx(ev.comboMilestone, ev.comboMilestone >= 50 ? 820 : 640);
        }
      } else if (ev.type === 'heroSkill') {
        playSkillFeedback(ev.skillId, { didInterrupt: Boolean(ev.didInterrupt) });

        if (ev.skillId === SKILL_TACTICAL_SURGE) {
          if (ev.castInterrupted || ev.hexCleansed) {
            disruptionRemainingRef.current = 0;
          }
          if (ev.castInterrupted) {
            enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.DISRUPTOR_COOLDOWN_MS;
          }
          if (ev.stanceBroken) {
            enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.COUNTER_COOLDOWN_MS;
            chargeStartRef.current = 0;
            chargeReadyChimedRef.current = false;
          }

          triggerHeroAnim('skill-surge', 225);
          triggerHeroFlash('skill-surge', 260);
          pushBurst({ target: 'hero', variant: 'skill-surge', duration: 420 });

          if (ev.didInterrupt) {
            hitstopRemainingRef.current = HITSTOP_MS.parry;
            triggerEnemyAnim('heavy-hit', 235);
            triggerEnemyFlash('skill-surge', 270);
            pushBurst({ target: 'enemy', variant: 'skill-surge', duration: 460 });
            triggerShake('medium', 210);
          }

          const cdSec = Math.round((ev.cooldownMs || SKILL_RULES.TACTICAL_SURGE_COOLDOWN_MS) / 1000);
          let bannerTitle = 'TACTICAL SURGE!';
          let bannerSub = `SHOCKWAVE · ${cdSec}S CD`;
          if ((ev.interruptedTypes?.length || 0) > 1) {
            const labels = ev.interruptedTypes.map((t) => (
              t === 'hex' ? 'HEX' : (t === 'heavy' ? 'HEAVY' : 'STANCE')
            ));
            bannerTitle = 'SURGE INTERRUPT!';
            bannerSub = `${labels.join(' + ')} BROKEN · ${cdSec}S CD`;
          } else if (ev.heavyInterrupted) {
            bannerTitle = 'HEAVY INTERRUPTED!';
            bannerSub = `TACTICAL SURGE · ${cdSec}S CD`;
          } else if (ev.stanceBroken) {
            bannerTitle = 'STANCE BROKEN!';
            bannerSub = `STRIKE RESET · ${cdSec}S CD`;
          } else if (ev.castInterrupted || ev.hexCleansed) {
            bannerTitle = 'HEX INTERRUPTED!';
            bannerSub = `TACTICAL SURGE · ${cdSec}S CD`;
          }

          triggerBanner(bannerTitle, 'counter', bannerSub);
          if (ev.didInterrupt) {
            pushFloatingText({
              target: 'enemy',
              text: '💠 INTERRUPTED!',
              tag: 'TACTICAL SURGE',
              variant: 'counter',
              offsetY: -26,
              duration: 920,
            });
          } else {
            pushFloatingText({
              target: 'hero',
              text: '💠 SURGE',
              variant: 'counter',
              offsetY: -22,
              duration: 800,
            });
          }
        } else if (ev.skillId === SKILL_BLOOD_PACT) {
          const durSec = Math.round((ev.durationMs || SKILL_RULES.BLOOD_PACT_DURATION_MS) / 1000);
          triggerHeroAnim('skill-buff', 250);
          triggerHeroFlash('skill-blood', 300);
          pushBurst({ target: 'hero', variant: 'skill-blood', duration: 480 });
          triggerBanner(
            'BLOOD PACT!',
            'crit',
            `+${SKILL_RULES.BLOOD_PACT_LIFESTEAL_PCT}% LIFESTEAL · +${SKILL_RULES.BLOOD_PACT_ATTACK_SPEED_PCT}% SPEED · ${durSec}S`,
          );
          pushFloatingText({
            target: 'hero',
            text: '🩸 BLOOD PACT',
            tag: `${durSec}S BUFF`,
            variant: 'reflect',
            offsetY: -24,
            duration: 940,
          });
        } else if (ev.skillId === SKILL_NO_MERCY) {
          const durSec = Math.round((ev.durationMs || SKILL_RULES.NO_MERCY_DURATION_MS) / 1000);
          triggerHeroAnim('skill-buff', 250);
          triggerHeroFlash('skill-mercy', 300);
          pushBurst({ target: 'hero', variant: 'skill-mercy', duration: 480 });
          triggerShake('light', 180);
          triggerBanner(
            'NO MERCY!',
            'perfect',
            `+${SKILL_RULES.NO_MERCY_DAMAGE_DEALT_PCT}% DMG DEALT · +${SKILL_RULES.NO_MERCY_DAMAGE_TAKEN_PCT}% TAKEN · ${durSec}S`,
          );
          pushFloatingText({
            target: 'hero',
            text: '💥 NO MERCY',
            tag: `${durSec}S BUFF`,
            variant: 'perfect',
            offsetY: -24,
            duration: 940,
          });
        }

        if (ev.refunded > 0) {
          pushFloatingText({ target: 'hero', text: `+${ev.refunded}x REFUND`, variant: 'counter', offsetY: 22, duration: 820 });
        }
      } else if (ev.type === 'burnTick') {
        if (ev.justEnraged) {
          playEnrageFeedback();
          triggerEnemyAnim('enrage-burst', 340);
          triggerEnemyFlash('enrage', 260);
          pushBurst({ target: 'enemy', variant: 'enrage', duration: 460 });
        }
        pushFloatingText({
          target: 'enemy',
          text: `🔥 ${ev.damage}`,
          tag: ev.shockedBonusApplied
            ? `BURN ×${ev.burnStacks || 1} · +${ev.payoffBonusPct || 40}%`
            : `BURN ×${ev.burnStacks || 1}`,
          variant: 'reflect',
          offsetY: 18,
          duration: 740,
        });
      } else if (ev.type === 'heroParryWhiff') {
        parryLockoutRef.current = TIMING.PARRY_LOCKOUT_MS;
        playParryWhiffFeedback();
        triggerHeroAnim('parry-lockout', 190);
        triggerHeroFlash('parry-lockout', 220);
        pushBurst({ target: 'hero', variant: 'parry-lockout', duration: 240 });
        triggerBanner('TOO EARLY!', 'miss', 'PARRY LOCKED');
        pushFloatingText({ target: 'hero', text: 'EARLY', variant: 'miss', duration: 640 });
      } else if (ev.type === 'heldFire') {
        triggerBanner('HELD FIRE', 'shield', 'COUNTER-STANCE AVOIDED');
        pushFloatingText({ target: 'hero', text: 'HELD FIRE', variant: 'shield', duration: 680 });
      } else if (ev.type === 'counterReflected') {
        chargeStartRef.current = 0;
        chargeReadyChimedRef.current = false;
        playEnemyHitFeedback(true, { blockedByShield: ev.shieldAbsorbed > 0 && ev.hpDamage === 0 });
        const postReflectStats = computeHeroStats(nextState.hero);
        if (
          nextState.hero.health > 0
          && postReflectStats.health_full > 0
          && nextState.hero.health / postReflectStats.health_full < LOW_HP_THRESHOLD_RATIO
        ) {
          playLowHpPulse();
        }
        triggerEnemyAnim('heavy-attack', 240);
        triggerHeroAnim('heavy-hit', 240);
        triggerHeroFlash('heavy-hit', 230);
        triggerShake('medium', 220);
        if (ev.hpDamage > 0) {
          triggerEdgeJolt('heavy', 250);
        }
        pushBurst({ target: 'hero', variant: 'enemy-crit', duration: 360 });
        triggerBanner('COUNTER-STANCE!', 'miss', 'STRIKE REFLECTED · HOLD FIRE!');
        if (ev.hpDamage > 0) {
          pushFloatingText({
            target: 'hero',
            text: `-${ev.hpDamage}`,
            tag: 'REFLECTED',
            variant: 'enemy-crit',
            duration: 880,
          });
        }
        if (ev.shieldAbsorbed > 0) {
          pushFloatingText({
            target: 'hero',
            text: `🛡 -${ev.shieldAbsorbed}`,
            variant: 'shield',
            offsetY: ev.hpDamage > 0 ? -24 : 0,
            duration: 840,
          });
        }
      } else if (ev.type === 'heroMiss') {
        playMissFeedback();
        triggerBanner(ev.reason === 'timeout' ? 'TOO SLOW' : 'MISS', 'miss', 'COMBO RESET');
        pushFloatingText({ target: 'hero', text: 'MISS', variant: 'miss', duration: 720 });
        triggerShake('light', 150);
      } else if (ev.type === 'enemyHit') {
        parryLockoutRef.current = 0;
        chargeStartRef.current = 0;
        chargeReadyChimedRef.current = false;
        playEnemyHitFeedback(ev.isCrit || ev.isHeavySwing, {
          blockedByShield: ev.shieldAbsorbed > 0 && ev.hpDamage === 0,
        });
        if (ev.justEnraged) {
          playEnrageFeedback();
          pushBurst({ target: 'enemy', variant: 'enrage', duration: 460 });
        }
        const postHitStats = computeHeroStats(nextState.hero);
        if (
          nextState.hero.health > 0
          && postHitStats.health_full > 0
          && nextState.hero.health / postHitStats.health_full < LOW_HP_THRESHOLD_RATIO
        ) {
          playLowHpPulse();
        }
        const isHeavyIncoming = Boolean(ev.isCrit || ev.isHeavySwing);
        triggerEnemyAnim(isHeavyIncoming ? 'heavy-attack' : 'attack', isHeavyIncoming ? 245 : 200);
        triggerHeroAnim(isHeavyIncoming ? 'heavy-hit' : 'hit', isHeavyIncoming ? 240 : 190);
        triggerHeroFlash(ev.hpDamage === 0 ? 'shield' : (isHeavyIncoming ? 'heavy-hit' : 'hit'), isHeavyIncoming ? 230 : 185);
        triggerShake(ev.isHeavySwing ? 'heavy' : (ev.isCrit ? 'medium' : 'light'), isHeavyIncoming ? 220 : 175);
        if (ev.hpDamage > 0) {
          triggerEdgeJolt(isHeavyIncoming ? 'heavy' : 'light', isHeavyIncoming ? 250 : 200);
        }
        pushBurst({
          target: 'hero',
          variant: ev.hpDamage === 0 ? 'shield' : (isHeavyIncoming ? 'enemy-crit' : 'enemy-hit'),
          duration: 340,
        });

        if (ev.wasTightParry) {
          triggerBanner('TIGHT PARRY MISSED', 'miss', 'COMBO KEPT · PARRY NORMAL');
        } else if (ev.isHeavySwing) {
          triggerBanner('HEAVY SLAM!', 'miss', ev.comboReset ? 'COMBO RESET' : 'BRACE FOR NEXT!');
        } else if (ev.comboReset) {
          triggerBanner('UNPARRIED HIT', 'miss', 'COMBO RESET');
        } else if (ev.justEnraged) {
          triggerBanner('ENRAGED!', 'crit', 'PHASE 2 · HEAVY SLAMS');
        }

        if (ev.hpDamage > 0) {
          pushFloatingText({
            target: 'hero',
            text: `-${ev.hpDamage}`,
            tag: ev.isHeavySwing ? 'HEAVY' : (ev.isCrit ? 'CRIT' : ''),
            variant: isHeavyIncoming ? 'enemy-crit' : 'enemy-hit',
            duration: 820,
          });
        }
        if (ev.shieldAbsorbed > 0) {
          pushFloatingText({
            target: 'hero',
            text: `🛡 -${ev.shieldAbsorbed}`,
            tag: ev.hpDamage === 0 ? 'BLOCKED' : '',
            variant: 'shield',
            offsetY: ev.hpDamage > 0 ? -24 : 0,
            duration: 840,
          });
        }
        if (ev.reflected > 0) {
          pushFloatingText({
            target: 'enemy',
            text: `${ev.reflected}`,
            tag: 'REFLECT',
            variant: 'reflect',
            offsetY: 22,
            duration: 820,
          });
        }
        if (ev.justEnraged) {
          pushFloatingText({ target: 'enemy', text: '🔥 ENRAGED!', variant: 'crit', offsetY: 24, duration: 980 });
        }
      } else if (ev.type === 'heroDefeated') {
        const isHardcoreDefeat = isHardcoreMode(nextState);
        if (isHardcoreDefeat) {
          deleteGameState(nextState.hero.gender, GAME_MODES.HARDCORE);
        }
        parryLockoutRef.current = 0;
        chargeStartRef.current = 0;
        chargeReadyChimedRef.current = false;
        disruptionRemainingRef.current = 0;
        chillRemainingRef.current = 0;
        frostbitRemainingRef.current = 0;
        shockedRemainingRef.current = 0;
        scorchedRemainingRef.current = 0;
        resetSkillTimerRefs();
        burnAccumulatorRef.current = 0;
        resetLowHpPulseCooldown();
        playRunOutcomeFeedback(RUN_OUTCOMES.DEFEAT);
        setSkillsOpen(false);
        setCityConfirmOpen(false);
        setPauseOpen(false);
        setGuideOpen(false);
        triggerHeroAnim('defeat', HERO_DEFEAT_TRANSITION_MS + 100);
        triggerHeroFlash('heavy-hit', 300);
        triggerEdgeJolt('heavy', 320);
        triggerShake('heavy', 260);
        startDeathWindow(HERO_DEFEAT_TRANSITION_MS);
        triggerBanner(
          isHardcoreDefeat ? 'HARDCORE DEATH' : 'DEFEATED',
          'miss',
          ev.causeOfDeath || 'RUN ENDED',
        );
        if (!isHardcoreDefeat) {
          saveGameState(nextState);
        }
      } else if (ev.type === 'enemyDefeated') {
        parryLockoutRef.current = 0;
        chargeStartRef.current = 0;
        chargeReadyChimedRef.current = false;
        disruptionRemainingRef.current = 0;
        chillRemainingRef.current = 0;
        frostbitRemainingRef.current = 0;
        shockedRemainingRef.current = 0;
        scorchedRemainingRef.current = 0;
        burnAccumulatorRef.current = 0;

        const isActBossKill = Boolean(ev.actBossDefeated);
        if (isActBossKill) {
          resetSkillTimerRefs();
        }
        const deathMs = isActBossKill ? BOSS_DEATH_TRANSITION_MS : ENCOUNTER_TRANSITION_MS;

        hitstopRemainingRef.current = isActBossKill ? 120 : HITSTOP_MS.enemyDeath;
        triggerEnemyAnim(isActBossKill ? 'boss-death' : 'death', deathMs + 80);
        triggerEnemyFlash(isActBossKill ? 'boss-death' : 'heavy', isActBossKill ? 520 : 210);
        triggerDeathFx(isActBossKill, deathMs + 80);
        if (isActBossKill) {
          triggerShake('boss', 340);
        }
        encounterDelayRef.current = deathMs;

        const hasPostKillModal = Boolean(ev.loot || ev.levelsGained > 0 || isActBossKill);
        if (hasPostKillModal) {
          startDeathWindow(deathMs);
        }

        pushFloatingText({
          target: 'enemy',
          text: `+${ev.xpGained} XP`,
          variant: 'xp',
          offsetY: 24,
          duration: 950,
        });

        if (ev.miniBossDefeated) {
          const postHealStats = computeHeroStats(nextState.hero);
          if (
            postHealStats.health_full > 0
            && nextState.hero.health / postHealStats.health_full >= LOW_HP_THRESHOLD_RATIO
          ) {
            resetLowHpPulseCooldown();
          }
          const healPct = Math.round(MINI_BOSS_HEAL_PCT * 100);
          playMiniBossHealFeedback();
          triggerHeroFlash('heal', 340);
          pushBurst({ target: 'hero', variant: 'skill-heal', duration: 480 });
          triggerBanner(
            `💚 MINI-BOSS CLEARED · +${healPct}% HP`,
            'good',
            ev.miniBossHealed > 0 ? `+${ev.miniBossHealed} HP BREATHER` : 'FULL HP RESTORED',
          );
          pushFloatingText({
            target: 'hero',
            text: ev.miniBossHealed > 0 ? `💚 +${ev.miniBossHealed} HP` : `💚 +${healPct}% HP`,
            tag: 'MINI-BOSS BREATHER',
            variant: 'good',
            offsetY: -18,
            duration: 1150,
          });
        }

        if (ev.actBossDefeated || ev.actChanged) {
          playRunOutcomeFeedback(RUN_OUTCOMES.VICTORY);
          playConfettiFirework();
          triggerBanner(
            'GAUNTLET CLEARED!',
            'perfect',
            ev.nextActUnlocked ? 'NEXT ACT UNLOCKED' : 'ACT BOSS DEFEATED',
          );
        }

        if (ev.levelsGained > 0) {
          playLevelUpFeedback();
          if (!ev.actBossDefeated && !ev.actChanged) {
            playConfettiFirework();
          }
          setPendingUpgrades((prev) => prev + ev.upgradesEarned);
        }

        if (ev.loot) {
          clearChestTimers();
          setChestReveal(createChestRevealState(nextState.hero, ev.loot));
        }

        saveGameState(nextState);
      } else if (ev.type === 'respecEarned') {
        triggerRespecToast();
        saveGameState(nextState);
      }
    }
  }, [
    clearChestTimers,
    pushBurst,
    pushFloatingText,
    resetSkillTimerRefs,
    startDeathWindow,
    triggerBanner,
    triggerComboMilestoneFx,
    triggerDeathFx,
    triggerEdgeJolt,
    triggerEnemyAnim,
    triggerEnemyFlash,
    triggerHeroAnim,
    triggerHeroFlash,
    triggerRespecToast,
    triggerShake,
    triggerShieldBreakFx,
  ]);

  // Roll level-up choices whenever pendingUpgrades becomes > 0 and no options are open yet
  useEffect(() => {
    if (pendingUpgrades > 0 && upgradeOptions.length === 0) {
      const rolled = rollLevelUpChoices(stateRef.current.hero);
      if (rolled.length > 0) {
        upgradeOptionsRef.current = rolled;
        setUpgradeOptions(rolled);
      } else {
        setPendingUpgrades(0);
      }
    }
  }, [pendingUpgrades, upgradeOptions.length]);

  // Brisk auto-open timer for low-rarity non-upgrade chests ONLY once ChestRevealOverlay is actually visible
  const chestPhase = chestReveal?.phase || null;
  const chestAutoDelay = chestReveal?.autoOpenDelayMs ?? null;
  useEffect(() => {
    if (!showChestReveal || chestPhase !== CHEST_REVEAL_PHASE.IDLE || chestAutoDelay === null) {
      return undefined;
    }
    chestAutoOpenTimerRef.current = setTimeout(() => {
      chestAutoOpenTimerRef.current = null;
      const { nextState, didOpen } = triggerChestAutoOpen(chestRevealRef.current);
      if (!didOpen || !nextState) return;
      chestRevealRef.current = nextState;
      setChestReveal(nextState);
      scheduleChestOpenBurst(nextState.rarity, nextState.openBurstMs);
    }, chestAutoDelay);

    return () => {
      if (chestAutoOpenTimerRef.current) {
        clearTimeout(chestAutoOpenTimerRef.current);
        chestAutoOpenTimerRef.current = null;
      }
    };
  }, [showChestReveal, chestPhase, chestAutoDelay, scheduleChestOpenBurst]);

  // Open any queued victory story (e.g. Act 8 Ending) cleanly after boss shatter/upgrades/loot finish,
  // before RunSummaryModal appears.
  useEffect(() => {
    if (
      !hasQueuedVictoryStory
      || activeStory
      || pendingUpgrades > 0
      || chestReveal
      || pendingLoot
      || isDeathAnimating
    ) {
      return;
    }
    const cur = stateRef.current;
    const queued = cur.next_encounters?.[0];
    if (!queued || queued.category !== 'story') return;
    const story = STORIES[queued.storyId];
    const nextState = {
      ...cur,
      next_encounters: cur.next_encounters.slice(1),
    };
    commitState(nextState);
    if (story) {
      setActiveStory(story);
    }
  }, [
    hasQueuedVictoryStory,
    activeStory,
    pendingUpgrades,
    chestReveal,
    pendingLoot,
    isDeathAnimating,
    commitState,
  ]);

  // Cleanup chest & death timers on unmount
  useEffect(() => () => {
    clearChestTimers();
    if (deathTimerRef.current) {
      clearTimeout(deathTimerRef.current);
      deathTimerRef.current = null;
    }
  }, [clearChestTimers]);

  // --- Spawn next encounter in the dynamic Act Gauntlet (10 / 15 / 20 / 25 / 30) -
  const spawnNextEncounter = useCallback((currentState) => {
    const {
      encounter: rolledEncounter,
      nextQueue,
      nextGauntlet,
    } = resolveNextGauntletEncounter(currentState);

    if (!rolledEncounter) return currentState;

    const stats = computeHeroStats(currentState.hero);
    const effSpeed = getEffectiveAttackSpeed(stats.attack_speed, currentState.attack_combo, false, {
      bloodPactActive: isBloodPactActive(currentState),
    });
    parryLockoutRef.current = 0;
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    disruptionRemainingRef.current = 0;
    chillRemainingRef.current = 0;
    frostbitRemainingRef.current = 0;
    shockedRemainingRef.current = 0;
    scorchedRemainingRef.current = 0;
    burnAccumulatorRef.current = 0;

    if (rolledEncounter.category === 'combat') {
      const enemy = createActiveEnemy(rolledEncounter.enemyId, getActiveRunModifiers(currentState));
      if (enemy.archetype === ARCHETYPE_DISRUPTOR) {
        enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.DISRUPTOR_COOLDOWN_MS;
      } else if (enemy.archetype === ARCHETYPE_COUNTER) {
        enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.COUNTER_COOLDOWN_MS;
      } else {
        enemyArchetypeTimerRef.current = 0;
      }

      const nextState = syncActiveRun(
        {
          ...currentState,
          next_encounters: nextQueue,
          gauntlet: nextGauntlet,
          parry_tight_active: false,
          followup_active: false,
          disruption: null,
          active_enemy: enemy,
          hero: {
            ...currentState.hero,
            isInCombat: true,
            attack_cooldown: effSpeed,
          },
        },
        { encounterStep: nextGauntlet.step, combo: currentState.attack_combo },
      );
      setDeathFx(null);
      commitState(nextState);
      saveGameState(nextState);

      if (rolledEncounter.isActBoss) {
        playBossEntryFeedback(true);
        triggerEnemyAnim('boss-enter', 580);
        triggerShake('boss', 300);
        pushBurst({ target: 'enemy', variant: 'boss-enter', duration: 580 });
        triggerBanner('ACT BOSS!', 'crit', `ENCOUNTER ${nextGauntlet.step}/${nextGauntlet.total}`);
      } else if (rolledEncounter.isMiniBoss) {
        playBossEntryFeedback(false);
        triggerEnemyAnim('miniboss-enter', 360);
        triggerShake('medium', 200);
        triggerBanner('MINI-BOSS!', 'perfect', `ENCOUNTER ${nextGauntlet.step}/${nextGauntlet.total}`);
      } else {
        triggerEnemyAnim('enter', 220);
      }

      return nextState;
    }

    if (rolledEncounter.category === 'story') {
      const story = STORIES[rolledEncounter.storyId];
      const nextState = {
        ...currentState,
        next_encounters: nextQueue,
        gauntlet: nextGauntlet,
        parry_tight_active: false,
        followup_active: false,
        disruption: null,
        active_enemy: null,
        hero: {
          ...currentState.hero,
          isInCombat: false,
          attack_cooldown: effSpeed,
        },
      };
      commitState(nextState);
      if (story) {
        setActiveStory(story);
      }
      return nextState;
    }

    return currentState;
  }, [commitState, pushBurst, triggerBanner, triggerEnemyAnim, triggerShake]);

  // --- Main requestAnimationFrame loop --------------------------------------
  useEffect(() => {
    let rafId = null;
    let lastTime = performance.now();

    const frame = (now) => {
      const dt = Math.min(now - lastTime, MAX_DT_MS);
      lastTime = now;

      const cur = stateRef.current;

      // Track total playtime (sync to React state every 1s to avoid unnecessary renders)
      playtimeAccumulatorRef.current += dt;
      if (playtimeAccumulatorRef.current >= 1000) {
        const deltaMs = Math.floor(playtimeAccumulatorRef.current);
        playtimeAccumulatorRef.current -= deltaMs;
        const withPlaytime = {
          ...stateRef.current,
          playtime: stateRef.current.playtime + deltaMs,
        };
        stateRef.current = withPlaytime;
        if (withPlaytime.locationId === CITY_ID) {
          setGameState(withPlaytime);
        }
      }

      if (!isPausedRef.current && cur.locationId !== CITY_ID) {
        if (chargeStartRef.current > 0 && !chargeReadyChimedRef.current) {
          if (now - chargeStartRef.current >= TIMING.HEAVY_CHARGE_MS) {
            chargeReadyChimedRef.current = true;
            playChargeReadyFeedback();
          }
        }

        if (hitstopRemainingRef.current > 0) {
          hitstopRemainingRef.current = Math.max(0, hitstopRemainingRef.current - dt);
        } else if (cur.hero.isInCombat && cur.active_enemy) {
          if (parryLockoutRef.current > 0) {
            parryLockoutRef.current = Math.max(0, parryLockoutRef.current - dt);
          }

          // Tick active Burn DoT once per second (ignores shields & ticks safely during Counter-Stance)
          if ((stateRef.current.active_enemy?.burn_ticks || 0) > 0) {
            burnAccumulatorRef.current += dt;
            if (burnAccumulatorRef.current >= 1000) {
              burnAccumulatorRef.current -= 1000;
              const syncedBurn = syncLiveTimers(stateRef.current);
              const burnRes = resolveEnemyBurnTick(syncedBurn);
              commitState(burnRes.nextState);
              processCombatEvents(burnRes.events, burnRes.nextState);
              if (!stateRef.current.hero.isInCombat) {
                rafId = requestAnimationFrame(frame);
                return;
              }
            }
          } else {
            burnAccumulatorRef.current = 0;
          }

          // Tick active Hero Combo Skill buffs & cooldowns (freeze automatically whenever isPaused is true)
          // Commits React state ONLY on expiry or 1Hz integer-second boundary (zero 60/120fps React churn)
          let anySkillActiveOrCd = false;
          let anySkillExpired = false;
          let anySkillSecondTicked = false;
          const prevSkillActive = {};
          const prevSkillCd = {};
          for (const id of SKILL_IDS) {
            const pa = skillActiveRefs.current[id] || 0;
            const pc = skillCooldownRefs.current[id] || 0;
            prevSkillActive[id] = pa;
            prevSkillCd[id] = pc;
            if (pa > 0 || pc > 0) {
              anySkillActiveOrCd = true;
              const na = pa > 0 ? Math.max(0, pa - dt) : 0;
              const nc = pc > 0 ? Math.max(0, pc - dt) : 0;
              skillActiveRefs.current[id] = na;
              skillCooldownRefs.current[id] = nc;
              if ((pa > 0 && na <= 0) || (pc > 0 && nc <= 0)) {
                anySkillExpired = true;
              }
              if (
                (pa > 0 && Math.ceil(pa / 1000) !== Math.ceil(na / 1000))
                || (pc > 0 && Math.ceil(pc / 1000) !== Math.ceil(nc / 1000))
              ) {
                anySkillSecondTicked = true;
              }
            }
          }
          if (anySkillActiveOrCd) {
            if (anySkillExpired) {
              const preSkillState = syncLiveTimers(stateRef.current, {
                skillOverrides: {
                  active: prevSkillActive,
                  cooldowns: prevSkillCd,
                },
              });
              const skillTimerRes = advanceHeroSkillTimers(preSkillState, dt);
              commitState(skillTimerRes.nextState);
            } else if (anySkillSecondTicked) {
              commitState(syncLiveTimers(stateRef.current));
            }
          }

          // Tick active Elemental timers (Chill buildup + Frostbit/Shocked/Scorched 6s payoffs)
          // Commits React state ONLY on expiry or when a payoff countdown integer second ticks (<= 1Hz)
          const prevChillMs = chillRemainingRef.current;
          const prevFrostbitMs = frostbitRemainingRef.current;
          const prevShockedMs = shockedRemainingRef.current;
          const prevScorchedMs = scorchedRemainingRef.current;
          if (prevChillMs > 0 || prevFrostbitMs > 0 || prevShockedMs > 0 || prevScorchedMs > 0) {
            const nextChillMs = prevChillMs > 0 ? Math.max(0, prevChillMs - dt) : 0;
            const nextFrostbitMs = prevFrostbitMs > 0 ? Math.max(0, prevFrostbitMs - dt) : 0;
            const nextShockedMs = prevShockedMs > 0 ? Math.max(0, prevShockedMs - dt) : 0;
            const nextScorchedMs = prevScorchedMs > 0 ? Math.max(0, prevScorchedMs - dt) : 0;

            chillRemainingRef.current = nextChillMs;
            frostbitRemainingRef.current = nextFrostbitMs;
            shockedRemainingRef.current = nextShockedMs;
            scorchedRemainingRef.current = nextScorchedMs;

            const anyExpired = (prevChillMs > 0 && nextChillMs <= 0)
              || (prevFrostbitMs > 0 && nextFrostbitMs <= 0)
              || (prevShockedMs > 0 && nextShockedMs <= 0)
              || (prevScorchedMs > 0 && nextScorchedMs <= 0);
            const secondTicked = (
              prevFrostbitMs > 0 && Math.ceil(prevFrostbitMs / 1000) !== Math.ceil(nextFrostbitMs / 1000)
            ) || (
              prevShockedMs > 0 && Math.ceil(prevShockedMs / 1000) !== Math.ceil(nextShockedMs / 1000)
            ) || (
              prevScorchedMs > 0 && Math.ceil(prevScorchedMs / 1000) !== Math.ceil(nextScorchedMs / 1000)
            );

            if (anyExpired) {
              const preExpiryState = syncLiveTimers(stateRef.current, {
                statusOverrides: {
                  chillRemainingMs: prevChillMs,
                  frostbitRemainingMs: prevFrostbitMs,
                  shockedRemainingMs: prevShockedMs,
                  scorchedRemainingMs: prevScorchedMs,
                },
              });
              const timerRes = advanceEnemyElementalTimers(preExpiryState, dt);
              if (timerRes.events.some((ev) => ev.type === 'scorchedExpired')) {
                burnAccumulatorRef.current = 0;
              }
              commitState(timerRes.nextState);
            } else if (secondTicked) {
              commitState(syncLiveTimers(stateRef.current));
            }
          }

          // Tick active Disruptor Hex expiration cleanly on transition
          if (stateRef.current.disruption && disruptionRemainingRef.current > 0) {
            disruptionRemainingRef.current -= dt;
            if (disruptionRemainingRef.current <= 0) {
              disruptionRemainingRef.current = 0;
              const syncedClear = syncLiveTimers(stateRef.current);
              commitState({
                ...syncedClear,
                disruption: null,
              });
            }
          }

          // Tick Enemy Archetype periodic behaviors (Disruptor Cast & Counter-Stance)
          let heroTimerResetThisFrame = false;
          const liveEnemy = stateRef.current.active_enemy;
          if (liveEnemy && liveEnemy.archetype === ARCHETYPE_DISRUPTOR) {
            enemyArchetypeTimerRef.current -= dt;
            if (enemyArchetypeTimerRef.current <= 0) {
              if (!liveEnemy.casting) {
                enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.DISRUPTOR_CAST_MS;
                playCasterCastFeedback();
                const syncedCast = syncLiveTimers(stateRef.current);
                commitState({
                  ...syncedCast,
                  active_enemy: {
                    ...syncedCast.active_enemy,
                    casting: true,
                  },
                });
                pushFloatingText({ target: 'enemy', text: '🔮 CASTING…', variant: 'slow', offsetY: -26, duration: 900 });
              } else {
                const hexType = 'shrink';
                enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.DISRUPTOR_COOLDOWN_MS;
                disruptionRemainingRef.current = ENEMY_ARCHETYPE_TIMING.DISRUPTOR_HEX_DURATION_MS;
                playDisruptionFeedback(false);
                pushBurst({ target: 'enemy', variant: 'disruptor-hex', duration: 420 });
                const syncedHex = syncLiveTimers(stateRef.current);
                commitState({
                  ...syncedHex,
                  disruption: { type: hexType },
                  active_enemy: {
                    ...syncedHex.active_enemy,
                    casting: false,
                    next_hex: hexType,
                  },
                });
                triggerBanner(
                  'HEX: GOLD ZONE SHRUNK!',
                  'crit',
                  '⚡ LIGHTNING OR 💠 SURGE INTERRUPTS',
                );
              }
            }
          } else if (liveEnemy && liveEnemy.archetype === ARCHETYPE_COUNTER) {
            enemyArchetypeTimerRef.current -= dt;
            if (enemyArchetypeTimerRef.current <= 0) {
              if (liveEnemy.stance_state === 'idle') {
                enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.COUNTER_WARN_MS;
                playCounterStanceTelegraphFeedback('warn');
                const syncedWarn = syncLiveTimers(stateRef.current);
                commitState({
                  ...syncedWarn,
                  active_enemy: {
                    ...syncedWarn.active_enemy,
                    stance_state: 'warn',
                  },
                });
              } else if (liveEnemy.stance_state === 'warn') {
                chargeStartRef.current = 0;
                chargeReadyChimedRef.current = false;
                enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.COUNTER_ACTIVE_MS;
                playCounterStanceTelegraphFeedback('active');
                pushBurst({ target: 'enemy', variant: 'counter-activate', duration: 420 });
                const syncedActive = syncLiveTimers(stateRef.current);
                commitState({
                  ...syncedActive,
                  active_enemy: {
                    ...syncedActive.active_enemy,
                    stance_state: 'active',
                  },
                });
                triggerBanner('COUNTER-STANCE!', 'miss', 'HOLD FIRE · BURN OR 💠 SURGE BREAKS');
              } else {
                enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.COUNTER_COOLDOWN_MS;
                chargeStartRef.current = 0;
                chargeReadyChimedRef.current = false;
                const syncedIdle = syncLiveTimers(stateRef.current);
                const stanceEndRes = resolveCounterStanceEnd(syncedIdle);
                commitState(stanceEndRes.nextState);
                heroTimerResetThisFrame = true;
              }
            }
          }

          // Subtle rate-limited heartbeat cue while actively fighting below 35% HP
          const liveHero = stateRef.current.hero;
          const liveMaxHp = heroMaxHpRef.current;
          if (
            liveHero.health > 0
            && liveMaxHp > 0
            && liveHero.health / liveMaxHp < LOW_HP_THRESHOLD_RATIO
          ) {
            playLowHpPulse();
          }

          // Advance hero cooldown (skip decrement on the frame Counter-Stance resets progress to 0)
          if (!heroTimerResetThisFrame) {
            heroCooldownRef.current -= dt;
          }
          if (!heroTimerResetThisFrame && heroCooldownRef.current <= 0) {
            chargeStartRef.current = 0;
            chargeReadyChimedRef.current = false;
            const synced = syncLiveTimers(stateRef.current, { heroCd: 0 });
            const result = resolveHeroTimeout(synced);
            commitState(result.nextState);
            processCombatEvents(result.events, result.nextState);
          } else {
            // Advance enemy cooldown
            enemyCooldownRef.current -= dt;
            if (enemyCooldownRef.current <= 0) {
              const synced = syncLiveTimers(stateRef.current, { enemyCd: 0 });
              const { nextState, events } = resolveEnemyStrike(synced);
              commitState(nextState);
              processCombatEvents(events, nextState);
            }
          }
        } else if (encounterDelayRef.current > 0) {
          encounterDelayRef.current = Math.max(0, encounterDelayRef.current - dt);
        } else {
          spawnNextEncounter(stateRef.current);
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [commitState, processCombatEvents, pushBurst, pushFloatingText, spawnNextEncounter, syncLiveTimers, triggerBanner]);

  // --- Player actions -------------------------------------------------------
  const executeStrike = useCallback(({ isHeavy = false } = {}) => {
    if (isPausedRef.current) return;
    const cur = stateRef.current;
    if (!cur.hero.isInCombat || !cur.active_enemy) return;

    const liveCooldown = Math.max(0, heroCooldownRef.current);
    const stats = computeHeroStats(cur.hero);
    const isFollowup = Boolean(cur.followup_active);
    const synced = syncLiveTimers(cur, { heroCd: liveCooldown });
    const effSpeed = getEffectiveAttackSpeed(stats.attack_speed, cur.attack_combo, isFollowup, {
      bloodPactActive: isBloodPactActive(synced),
    });
    const disruptionType = cur.disruption?.type || null;
    const activePrecisionMult = getPrecisionWindowMult(getActiveRunModifiers(cur));
    const tier = evaluateTiming(liveCooldown, effSpeed, cur.timing_center, {
      isFollowup,
      disruptionType,
      enchantmentId: cur.hero.current_enchantment,
      precisionWindowMult: activePrecisionMult,
    });

    const { nextState, events } = resolveHeroStrike(synced, { timingTier: tier, isHeavy });
    commitState(nextState);
    processCombatEvents(events, nextState);
  }, [commitState, processCombatEvents, syncLiveTimers]);

  const handleStrikePress = useCallback(() => {
    if (isPausedRef.current) return;
    const cur = stateRef.current;
    if (!cur.hero.isInCombat || !cur.active_enemy) return;

    if (cur.active_enemy.stance_state === 'active') {
      chargeStartRef.current = 0;
      chargeReadyChimedRef.current = false;
      executeStrike({ isHeavy: false });
      return;
    }

    const stats = computeHeroStats(cur.hero);
    if (stats.mechanicId === 'heavy_charge' && !cur.followup_active) {
      const effSpeed = getEffectiveAttackSpeed(stats.attack_speed, cur.attack_combo, false, {
        bloodPactActive: (skillActiveRefs.current[SKILL_BLOOD_PACT] || 0) > 0,
      });
      const windows = getTimingWindows(effSpeed, cur.timing_center, {
        isFollowup: false,
        disruptionType: cur.disruption?.type || null,
        enchantmentId: cur.hero.current_enchantment,
        precisionWindowMult: getPrecisionWindowMult(getActiveRunModifiers(cur)),
      });
      const liveCd = Math.max(0, heroCooldownRef.current);

      if (liveCd > windows.goodMax) {
        chargeStartRef.current = performance.now();
        chargeReadyChimedRef.current = false;
        playChargeStartFeedback();
        return;
      }
    }

    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    executeStrike({ isHeavy: false });
  }, [executeStrike]);

  const handleStrikeRelease = useCallback(() => {
    if (chargeStartRef.current <= 0) return;
    const heldMs = performance.now() - chargeStartRef.current;
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;

    if (isPausedRef.current) return;
    const isHeavy = heldMs >= TIMING.HEAVY_CHARGE_MS;
    executeStrike({ isHeavy });
  }, [executeStrike]);

  const handleCounter = useCallback(() => {
    if (isPausedRef.current) return;
    const cur = stateRef.current;
    if (!cur.hero.isInCombat || !cur.active_enemy) return;
    if (parryLockoutRef.current > 0) {
      playParryWhiffFeedback({ isLockoutTap: true });
      triggerHeroAnim('parry-lockout', 175);
      triggerHeroFlash('parry-lockout', 190);
      return;
    }

    const stats = computeHeroStats(cur.hero);
    const liveEnemyCd = Math.max(0, enemyCooldownRef.current);
    const totalEnemySpd = cur.active_enemy.current_max_cd
      || (cur.active_enemy.attack_speed + (cur.active_enemy.status?.slowed || 0));
    const windowMs = getParryWindowMs(stats, totalEnemySpd, Boolean(cur.parry_tight_active));
    const inWindow = liveEnemyCd > 0 && liveEnemyCd <= windowMs;

    const synced = syncLiveTimers(cur, { enemyCd: liveEnemyCd });

    const { nextState, events } = resolveHeroParry(synced, { inWindow });
    commitState(nextState);
    processCombatEvents(events, nextState);
  }, [commitState, processCombatEvents, syncLiveTimers, triggerHeroAnim, triggerHeroFlash]);

  const handleOpenSkills = useCallback(() => {
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    commitState(syncLiveTimers(stateRef.current));
    setSkillsOpen(true);
  }, [commitState, syncLiveTimers]);

  const handleUseSkill = useCallback((skillId) => {
    const cur = stateRef.current;
    if (!cur.hero.isInCombat || !cur.active_enemy) return;

    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;

    const synced = syncLiveTimers(cur);

    const { nextState, events } = resolveHeroSkill(synced, skillId);
    if (events.length === 0) return;

    setSkillsOpen(false);
    commitState(nextState);
    processCombatEvents(events, nextState);
  }, [commitState, processCombatEvents, syncLiveTimers]);

  // 1-Tap Mid-Combat Enchantment Switcher (Zero Modal Pause, preserves live Clash Bar timers)
  const handleSelectEnchantment = useCallback((enchantmentId) => {
    const cur = stateRef.current;
    const prevEnchantment = cur.hero.current_enchantment;
    if (!enchantmentId || enchantmentId === prevEnchantment) return;

    unlockAudio();
    const synced = syncLiveTimers(cur);
    const nextState = selectHeroEnchantment(synced, enchantmentId, { preserveCooldown: true });
    playEnchantmentSwapFeedback(enchantmentId);
    commitState(nextState);
    if (enchantmentId !== ID_NONE) {
      const elemKey = enchantmentId.toLowerCase();
      triggerEnchantBurst(elemKey, 400);
      triggerHeroFlash(elemKey, 280);
    }
    saveGameState(nextState);
  }, [commitState, syncLiveTimers, triggerEnchantBurst, triggerHeroFlash]);

  const clearTransientOverlays = useCallback(() => {
    clearChestTimers();
    if (deathTimerRef.current) {
      clearTimeout(deathTimerRef.current);
      deathTimerRef.current = null;
    }
    setIsDeathAnimating(false);
    setChestReveal(null);
    setPendingLoot(null);
    setDeathFx(null);
    setShieldBreakFx(null);
    setEnchantBurst(null);
    setComboMilestoneFx(null);
    setEdgeJolt(null);
  }, [clearChestTimers]);

  const handleTravelToAct = useCallback((actId, { modifiers = null, savePreset = false } = {}) => {
    unlockAudio();
    resetLowHpPulseCooldown();
    clearTransientOverlays();
    const nextState = enterAct(stateRef.current, actId, { modifiers, savePreset });
    encounterDelayRef.current = 0;
    parryLockoutRef.current = 0;
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    disruptionRemainingRef.current = 0;
    chillRemainingRef.current = 0;
    frostbitRemainingRef.current = 0;
    shockedRemainingRef.current = 0;
    scorchedRemainingRef.current = 0;
    resetSkillTimerRefs();
    burnAccumulatorRef.current = 0;
    setCityConfirmOpen(false);
    setPauseOpen(false);
    setGuideOpen(false);
    commitState(nextState);
    if (savePreset || isHardcoreMode(nextState)) {
      saveGameState(nextState);
    }
  }, [clearTransientOverlays, commitState, resetSkillTimerRefs]);

  const handleSaveModifierPreset = useCallback((modifiers) => {
    const nextState = saveModifierPreset(stateRef.current, modifiers);
    commitState(nextState);
    saveGameState(nextState);
  }, [commitState]);

  const handleRequestCityRetreat = useCallback(() => {
    if (!canRetreatFromRun(stateRef.current)) return;
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    setSkillsOpen(false);
    setGuideOpen(false);
    setPauseOpen(false);
    setCityConfirmOpen(true);
  }, []);

  const handleCancelCityRetreat = useCallback(() => {
    setCityConfirmOpen(false);
  }, []);

  const handleConfirmCityRetreat = useCallback(() => {
    if (!canRetreatFromRun(stateRef.current)) return;
    parryLockoutRef.current = 0;
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    disruptionRemainingRef.current = 0;
    chillRemainingRef.current = 0;
    frostbitRemainingRef.current = 0;
    shockedRemainingRef.current = 0;
    scorchedRemainingRef.current = 0;
    resetSkillTimerRefs();
    burnAccumulatorRef.current = 0;
    resetLowHpPulseCooldown();
    clearTransientOverlays();
    playRunOutcomeFeedback(RUN_OUTCOMES.RETREAT);
    setCityConfirmOpen(false);
    setPauseOpen(false);
    setSkillsOpen(false);
    setGuideOpen(false);
    const nextState = retreatWithRunSummary(stateRef.current);
    commitState(nextState);
    saveGameState(nextState);
  }, [clearTransientOverlays, commitState, resetSkillTimerRefs]);

  const handleOpenPause = useCallback(() => {
    if (stateRef.current.locationId === CITY_ID) return;
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    setSkillsOpen(false);
    setGuideOpen(false);
    setCityConfirmOpen(false);
    setPauseOpen(true);
  }, []);

  const handleClosePause = useCallback(() => {
    setPauseOpen(false);
  }, []);

  const handleHardcoreDeathExit = useCallback(() => {
    const cur = stateRef.current;
    if (cur?.hero?.gender) {
      deleteGameState(cur.hero.gender, GAME_MODES.HARDCORE);
    }
    parryLockoutRef.current = 0;
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    disruptionRemainingRef.current = 0;
    chillRemainingRef.current = 0;
    frostbitRemainingRef.current = 0;
    shockedRemainingRef.current = 0;
    scorchedRemainingRef.current = 0;
    resetSkillTimerRefs();
    burnAccumulatorRef.current = 0;
    resetLowHpPulseCooldown();
    clearTransientOverlays();
    stopMusic();
    setCityConfirmOpen(false);
    setPauseOpen(false);
    setSkillsOpen(false);
    setGuideOpen(false);
    setInventoryOpen(false);
    setActiveStory(null);
    setPendingUpgrades(0);
    setUpgradeOptions([]);
    if (onExitToTitle) {
      onExitToTitle();
    }
  }, [clearTransientOverlays, onExitToTitle, resetSkillTimerRefs]);

  const handleFinalizeReturnToCity = useCallback(() => {
    const cur = stateRef.current;
    if (
      isHardcoreMode(cur)
      && (cur.lastRunSummary?.outcome === RUN_OUTCOMES.DEFEAT || cur.hardcoreDead || cur.hero.health <= 0)
    ) {
      handleHardcoreDeathExit();
      return;
    }
    const nextState = returnToCity(cur);
    parryLockoutRef.current = 0;
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    disruptionRemainingRef.current = 0;
    chillRemainingRef.current = 0;
    frostbitRemainingRef.current = 0;
    shockedRemainingRef.current = 0;
    scorchedRemainingRef.current = 0;
    resetSkillTimerRefs();
    burnAccumulatorRef.current = 0;
    resetLowHpPulseCooldown();
    clearTransientOverlays();
    setCityConfirmOpen(false);
    setPauseOpen(false);
    setSkillsOpen(false);
    setGuideOpen(false);
    commitState(nextState);
    saveGameState(nextState);
  }, [clearTransientOverlays, commitState, handleHardcoreDeathExit, resetSkillTimerRefs]);

  const handleCloseStory = useCallback(() => {
    if (!activeStory) return;
    const nextState = runOnCloseStory(stateRef.current, activeStory.onCloseKey);
    setActiveStory(null);
    commitState(nextState);
    saveGameState(nextState);
  }, [activeStory, commitState]);

  const handleUpgradePickStart = useCallback((choice) => {
    playUpgradeConfirmFeedback({
      tier: choice?.tier,
      isEmpowered: Boolean(choice?.isEmpowered),
      isJackpot: Boolean(choice?.isJackpot),
    });
  }, []);

  const handleChooseUpgrade = useCallback((choiceOrKey, { audioPlayed = false } = {}) => {
    const upgradeKey = typeof choiceOrKey === 'string'
      ? choiceOrKey
      : (choiceOrKey?.statKey || choiceOrKey?.key);
    const amount = typeof choiceOrKey === 'object' ? (choiceOrKey?.amount || 1) : 1;
    const tier = typeof choiceOrKey === 'object' ? choiceOrKey?.tier : null;
    const isEmpowered = typeof choiceOrKey === 'object' ? Boolean(choiceOrKey?.isEmpowered) : false;
    const isJackpot = typeof choiceOrKey === 'object' ? Boolean(choiceOrKey?.isJackpot) : false;

    const cur = stateRef.current;
    const updatedHero = applyStatUpgrade(cur.hero, upgradeKey, false, amount);
    const nextState = { ...cur, hero: updatedHero };
    if (!audioPlayed) {
      playUpgradeConfirmFeedback({ tier, isEmpowered, isJackpot });
    }
    commitState(nextState);

    setPendingUpgrades((prev) => {
      const remaining = Math.max(0, prev - 1);
      if (remaining > 0) {
        const nextChoices = rollLevelUpChoices(updatedHero);
        if (nextChoices.length > 0) {
          upgradeOptionsRef.current = nextChoices;
          setUpgradeOptions(nextChoices);
          return remaining;
        }
      }
      upgradeOptionsRef.current = [];
      setUpgradeOptions([]);
      saveGameState(nextState);
      return 0;
    });
  }, [commitState]);

  const handleUpgradeRerollStart = useCallback(() => {
    playUpgradeRerollFeedback();
  }, []);

  const handleRerollUpgrades = useCallback(({ audioPlayed = false } = {}) => {
    const cur = stateRef.current;
    const { nextState, choices, didReroll } = rerollLevelUpChoices(cur, upgradeOptionsRef.current);
    if (!didReroll) return false;
    if (!audioPlayed) {
      playUpgradeRerollFeedback();
    }
    upgradeOptionsRef.current = choices;
    setUpgradeOptions(choices);
    commitState(nextState);
    saveGameState(nextState);
    return true;
  }, [commitState]);

  const handleAllocateStat = useCallback((upgradeKey, amount = 1) => {
    const cur = stateRef.current;
    const updatedHero = applyStatUpgrade(cur.hero, upgradeKey, true, amount);
    if (updatedHero !== cur.hero) {
      playUpgradeConfirmFeedback();
    }
    const nextState = { ...cur, hero: updatedHero };
    commitState(nextState);
  }, [commitState]);

  const handleRefundStat = useCallback((upgradeKey, amount = 1, minCount = 0) => {
    const cur = stateRef.current;
    const updatedHero = refundStatUpgrade(cur.hero, upgradeKey, amount, minCount);
    const nextState = { ...cur, hero: updatedHero };
    commitState(nextState);
  }, [commitState]);

  const handleRespecAllStats = useCallback(() => {
    const cur = stateRef.current;
    const result = respecAllHeroStats(cur);
    if (!result.didRespec) {
      return result;
    }
    unlockAudio();
    playUpgradeRerollFeedback();
    commitState(result.nextState);
    saveGameState(result.nextState);
    return result;
  }, [commitState]);

  const handleCloseInventory = useCallback(() => {
    setInventoryOpen(false);
    saveGameState(stateRef.current);
  }, []);

  const handleTapChest = useCallback(() => {
    const cur = chestRevealRef.current;
    if (!cur) return;
    const { nextState, didTap, didOpen } = advanceChestTap(cur);
    if (!didTap || !nextState) return;
    if (chestAutoOpenTimerRef.current) {
      clearTimeout(chestAutoOpenTimerRef.current);
      chestAutoOpenTimerRef.current = null;
    }
    chestRevealRef.current = nextState;
    setChestReveal(nextState);
    if (didOpen) {
      scheduleChestOpenBurst(nextState.rarity, nextState.openBurstMs);
    } else {
      playChestTapFeedback(nextState.rarity, nextState.taps, nextState.requiredTaps);
    }
  }, [scheduleChestOpenBurst]);

  const handleSkipChest = useCallback(() => {
    const cur = chestRevealRef.current;
    if (!cur) return;
    clearChestTimers();
    const { loot, shouldPlayAudio } = skipChestReveal(cur);
    if (loot && shouldPlayAudio) {
      playLootDropFeedback(loot.itemRarity);
    }
    chestRevealRef.current = null;
    setChestReveal(null);
    if (loot) {
      setPendingLoot(loot);
    }
  }, [clearChestTimers]);

  const handleEquipLoot = useCallback(() => {
    if (!pendingLoot) return;
    const cur = stateRef.current;
    const {
      nextState: equippedState,
      essenceGained,
      essenceType,
      equipped,
    } = resolveEquipLoot(cur, pendingLoot);
    if (!equipped) return;
    const nextState = recordRunEquippedUpgrade(equippedState, pendingLoot);
    playUpgradeConfirmFeedback();
    if (essenceGained > 0) {
      playSalvageEssenceFeedback(essenceGained, essenceType || 'legendary');
      triggerEssenceToast(essenceGained, essenceType || 'legendary');
    }
    commitState(nextState);
    setPendingLoot(null);
    saveGameState(nextState);
  }, [commitState, pendingLoot, triggerEssenceToast]);

  const handleKeepLoot = useCallback(() => {
    if (!pendingLoot) return;
    const cur = stateRef.current;
    const { nextState, essenceGained, essenceType } = resolveKeepLoot(cur, pendingLoot);
    if (essenceGained > 0) {
      playSalvageEssenceFeedback(essenceGained, essenceType || 'legendary');
      triggerEssenceToast(essenceGained, essenceType || 'legendary');
      commitState(nextState);
      saveGameState(nextState);
    }
    setPendingLoot(null);
  }, [commitState, pendingLoot, triggerEssenceToast]);

  const handleReforgeLoot = useCallback(() => {
    if (!pendingLoot) {
      return {
        didReforge: false,
        upgradedRarity: false,
        upgradedToPerfect: false,
        essenceType: null,
        item: null,
      };
    }
    const cur = stateRef.current;
    const result = reforgeLootItem(cur, pendingLoot);
    if (!result.didReforge) {
      return {
        didReforge: false,
        upgradedRarity: false,
        upgradedToPerfect: false,
        essenceType: null,
        item: pendingLoot,
      };
    }
    unlockAudio();
    playReforgeFeedback({
      upgradedToPerfect: result.upgradedToPerfect,
      upgradedRarity: result.upgradedRarity,
    });
    if (result.upgradedToPerfect) {
      playRarityConfetti('perfectLegendary');
    } else if (result.upgradedRarity && result.item?.itemRarity) {
      playRarityConfetti(result.item.itemRarity);
    }
    commitState(result.nextState);
    setPendingLoot(result.item);
    saveGameState(result.nextState);
    return {
      didReforge: true,
      upgradedRarity: result.upgradedRarity,
      upgradedToPerfect: result.upgradedToPerfect,
      essenceType: result.essenceType,
      item: result.item,
    };
  }, [commitState, pendingLoot]);

  const toggleSfxMute = useCallback(() => {
    unlockAudio();
    setSfxMutedState((prev) => {
      const next = !prev;
      setSfxMuted(next);
      return next;
    });
  }, []);

  const toggleMusicMute = useCallback(() => {
    unlockAudio();
    setMusicMutedState((prev) => {
      const next = !prev;
      setMusicMuted(next);
      return next;
    });
  }, []);

  const handleToggleGuide = useCallback(() => {
    setGuideOpen((prev) => {
      const next = !prev;
      if (next) {
        chargeStartRef.current = 0;
        chargeReadyChimedRef.current = false;
      }
      return next;
    });
  }, []);

  // Optional desktop keyboard shortcuts (Space = Strike, C/Shift = Parry, Q/W/E = Fire/Ice/Lightning, 1-3 = Skills)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.repeat || isPausedRef.current) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleStrikePress();
      } else if (e.code === 'KeyC' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        e.preventDefault();
        handleCounter();
      } else if (e.code === 'KeyQ') {
        e.preventDefault();
        handleSelectEnchantment(ID_FIRE);
      } else if (e.code === 'KeyW') {
        e.preventDefault();
        handleSelectEnchantment(ID_ICE);
      } else if (e.code === 'KeyE') {
        e.preventDefault();
        handleSelectEnchantment(ID_LIGHTNING);
      } else if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
        const idx = Number(e.code.replace('Digit', '')) - 1;
        const skill = SKILL_LIST[idx];
        if (skill) {
          e.preventDefault();
          handleUseSkill(skill.id);
        }
      }
    };
    const onKeyUp = (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        handleStrikeRelease();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleCounter, handleSelectEnchantment, handleStrikePress, handleStrikeRelease, handleUseSkill]);

  return {
    gameState,
    heroStats,
    effectiveAttackSpeed,
    parryWindowMs,
    precisionWindowMult,
    runMode,
    runHeat,
    isAssisted,
    location,
    isPaused,
    isSfxMuted: sfxMutedState,
    isMusicMuted: musicMutedState,
    toggleSfxMute,
    toggleMusicMute,
    heroCooldownRef,
    heroAttackSpeedRef,
    enemyCooldownRef,
    parryLockoutRef,
    chargeStartRef,
    skillActiveRefs,
    skillCooldownRefs,
    fx: {
      floatingTexts,
      bursts,
      heroAnim,
      heroFlash,
      enemyAnim,
      enemyFlash,
      shieldBreakFx,
      deathFx,
      enchantBurst,
      comboMilestoneFx,
      edgeJolt,
      lowHpMode,
      screenShake,
      timingBanner,
      essenceToast,
      respecToast,
    },
    modals: {
      activeStory,
      pendingUpgrades,
      upgradeOptions,
      showUpgradeModal,
      levelupRerollsLeft,
      canRerollUpgrades,
      chestReveal,
      showChestReveal,
      pendingLoot,
      showLootPopup,
      isInventoryOpen,
      isSkillsOpen,
      isCityConfirmOpen,
      isPauseOpen,
      isGuideOpen,
      showRunSummary,
      runSummary: gameState.lastRunSummary,
    },
    actions: {
      handleStrikePress,
      handleStrikeRelease,
      handleCounter,
      handleOpenSkills,
      handleUseSkill,
      handleSelectEnchantment,
      handleTravelToAct,
      handleSaveModifierPreset,
      handleRequestCityRetreat,
      handleCancelCityRetreat,
      handleConfirmCityRetreat,
      handleOpenPause,
      handleClosePause,
      handleHardcoreDeathExit,
      handleFinalizeReturnToCity,
      handleCloseStory,
      handleChooseUpgrade,
      handleUpgradePickStart,
      handleRerollUpgrades,
      handleUpgradeRerollStart,
      handleAllocateStat,
      handleRefundStat,
      handleRespecAllStats,
      handleCloseInventory,
      handleTapChest,
      handleSkipChest,
      handleEquipLoot,
      handleKeepLoot,
      handleReforgeLoot,
      setInventoryOpen,
      setSkillsOpen,
      setGuideOpen,
      handleToggleGuide,
    },
  };
}
