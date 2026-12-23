/* High-responsiveness requestAnimationFrame game engine hook.
 * Keeps 60/120fps cooldown timers in mutable refs (zero React re-render churn per frame)
 * while updating React state on discrete combat events, hits, spawns, and modals. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HITSTOP_MS } from '../data/constants.js';
import { CITY_ID, getLocationById } from '../data/locations.js';
import { STORIES } from '../data/stories.js';
import { computeHeroStats, createInitialGameState } from '../engine/gameStateFactory.js';
import {
  evaluateTiming,
  resolveEnemyStrike,
  resolveHeroMiss,
  resolveHeroStrike,
  selectHeroEnchantment,
} from '../engine/combat.js';
import { equipItemOnHero } from '../engine/loot.js';
import {
  applyStatUpgrade,
  createActiveEnemy,
  enterAct,
  pickWeightedEncounter,
  refundStatUpgrade,
  returnToCity,
  rollLevelUpChoices,
  runOnCloseStory,
} from '../engine/progression.js';
import { saveGameState } from '../engine/storage.js';
import {
  isAudioMuted,
  playConfettiFirework,
  playEnemyHitFeedback,
  playEvadeFeedback,
  playHitFeedback,
  playMissFeedback,
  playShieldChargedFeedback,
  setAudioMuted,
} from '../engine/audio.js';

const MAX_DT_MS = 80;
const CHEST_REVEAL_MS = 1050;
const ENCOUNTER_TRANSITION_MS = 380;

let fxIdCounter = 1;
function nextFxId() {
  fxIdCounter += 1;
  return fxIdCounter;
}

export function useGameEngine({ heroName, gender, savedGameState }) {
  const [gameState, setGameState] = useState(() => {
    if (savedGameState) {
      return returnToCity(savedGameState);
    }
    return createInitialGameState(heroName, gender, 'act1');
  });

  // Keep a live mirror ref so rAF loop and pointerDown handlers always see the latest state immediately
  const stateRef = useRef(gameState);
  stateRef.current = gameState;

  // High-frequency live timers (read at 60/120fps by timing bar & enemy bar without React re-renders)
  const heroCooldownRef = useRef(gameState.hero.attack_cooldown);
  const enemyCooldownRef = useRef(gameState.active_enemy?.attack_cooldown || 0);
  const hitstopRemainingRef = useRef(0);
  const encounterDelayRef = useRef(0);
  const playtimeAccumulatorRef = useRef(0);

  // Modal & pause states (declarative — eliminates legacy isInDialog pause race)
  const [activeStory, setActiveStory] = useState(null);
  const [pendingUpgrades, setPendingUpgrades] = useState(0);
  const [upgradeOptions, setUpgradeOptions] = useState([]);
  const [chestReveal, setChestReveal] = useState(null);
  const [pendingLoot, setPendingLoot] = useState(null);
  const [isInventoryOpen, setInventoryOpen] = useState(false);
  const [isEnchantmentOpen, setEnchantmentOpen] = useState(false);
  const [isMuted, setMutedState] = useState(() => isAudioMuted());

  // Combat juice & visual feedback state
  const [floatingTexts, setFloatingTexts] = useState([]);
  const [bursts, setBursts] = useState([]);
  const [heroAnim, setHeroAnim] = useState(null);
  const [enemyAnim, setEnemyAnim] = useState(null);
  const [screenShake, setScreenShake] = useState(null);
  const [timingBanner, setTimingBanner] = useState(null);

  const chestTimerRef = useRef(null);

  const isPaused = Boolean(
    activeStory
    || pendingUpgrades > 0
    || chestReveal
    || pendingLoot
    || isInventoryOpen
    || isEnchantmentOpen,
  );
  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;

  const heroStats = useMemo(() => computeHeroStats(gameState.hero), [gameState.hero]);
  const location = useMemo(() => getLocationById(gameState.locationId), [gameState.locationId]);

  const commitState = useCallback((nextState) => {
    stateRef.current = nextState;
    heroCooldownRef.current = nextState.hero.attack_cooldown;
    enemyCooldownRef.current = nextState.active_enemy?.attack_cooldown || 0;
    setGameState(nextState);
  }, []);

  // --- FX helpers -----------------------------------------------------------
  const pushFloatingText = useCallback((entry) => {
    const id = nextFxId();
    setFloatingTexts((prev) => [...prev.slice(-8), { id, ...entry }]);
    setTimeout(() => {
      setFloatingTexts((prev) => prev.filter((item) => item.id !== id));
    }, entry.duration || 820);
  }, []);

  const pushBurst = useCallback((entry) => {
    const id = nextFxId();
    setBursts((prev) => [...prev.slice(-4), { id, ...entry }]);
    setTimeout(() => {
      setBursts((prev) => prev.filter((item) => item.id !== id));
    }, entry.duration || 460);
  }, []);

  const triggerHeroAnim = useCallback((type, duration = 280) => {
    const id = nextFxId();
    setHeroAnim({ id, type });
    setTimeout(() => {
      setHeroAnim((prev) => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  const triggerEnemyAnim = useCallback((type, duration = 280) => {
    const id = nextFxId();
    setEnemyAnim({ id, type });
    setTimeout(() => {
      setEnemyAnim((prev) => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  const triggerShake = useCallback((intensity = 'light', duration = 220) => {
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

  // --- Process pure engine events into tactile FX & modals ------------------
  const processCombatEvents = useCallback((events, nextState) => {
    for (const ev of events) {
      if (ev.type === 'heroHit') {
        playHitFeedback(ev.tier, ev.isCrit);

        // Hitstop scaled by hit quality
        if (ev.tier === 'perfect' && ev.isCrit) {
          hitstopRemainingRef.current = HITSTOP_MS.perfectCrit;
        } else if (ev.isCrit) {
          hitstopRemainingRef.current = HITSTOP_MS.crit;
        } else if (ev.tier === 'counter') {
          hitstopRemainingRef.current = HITSTOP_MS.counter;
        } else if (ev.tier === 'perfect') {
          hitstopRemainingRef.current = HITSTOP_MS.perfect;
        }

        // Animations & bursts scaled by tier + crit
        if (ev.tier === 'perfect' || ev.isCrit) {
          triggerHeroAnim('perfect-attack', 320);
          triggerEnemyAnim('heavy-hit', 340);
          triggerShake(ev.tier === 'perfect' && ev.isCrit ? 'heavy' : 'medium', 240);
          pushBurst({
            target: 'enemy',
            variant: ev.tier === 'perfect' ? 'perfect' : 'crit',
            duration: 460,
          });
        } else if (ev.tier === 'counter') {
          triggerHeroAnim('counter-attack', 300);
          triggerEnemyAnim('heavy-hit', 320);
          triggerShake('medium', 200);
          pushBurst({ target: 'enemy', variant: 'counter', duration: 420 });
        } else {
          triggerHeroAnim('attack', 240);
          triggerEnemyAnim('hit', 240);
          pushBurst({ target: 'enemy', variant: 'good', duration: 340 });
        }

        // Timing banner
        if (ev.tier === 'perfect') {
          triggerBanner(
            ev.isCrit ? 'PERFECT CRIT!' : 'PERFECT!',
            'perfect',
            ev.isCrit ? '+35% · CRIT' : '+35% DMG',
          );
        } else if (ev.tier === 'counter') {
          triggerBanner(ev.isCrit ? 'COUNTER CRIT!' : 'COUNTER!', 'counter', '+25% DMG');
        } else {
          triggerBanner(ev.isCrit ? 'GOOD CRIT!' : 'GOOD!', ev.isCrit ? 'crit' : 'good');
        }

        // Floating damage number on enemy
        pushFloatingText({
          target: 'enemy',
          text: ev.isCrit ? `${ev.damage}!` : `${ev.damage}`,
          tag: ev.tier === 'perfect' ? 'PERFECT' : ev.tier === 'counter' ? 'COUNTER' : (ev.isCrit ? 'CRIT' : ''),
          variant: ev.tier === 'perfect'
            ? (ev.isCrit ? 'perfect-crit' : 'perfect')
            : ev.tier === 'counter'
              ? 'counter'
              : (ev.isCrit ? 'crit' : 'good'),
          duration: ev.isCrit || ev.tier === 'perfect' ? 920 : 760,
        });

        if (ev.appliedStun) {
          pushFloatingText({ target: 'enemy', text: 'STUNNED!', variant: 'stun', offsetY: -26, duration: 850 });
        } else if (ev.appliedSlow) {
          pushFloatingText({ target: 'enemy', text: 'SLOWED', variant: 'slow', offsetY: -26, duration: 800 });
        }

        if (ev.shieldJustCharged) {
          playShieldChargedFeedback();
          pushFloatingText({ target: 'hero', text: 'SHIELD READY!', variant: 'shield', offsetY: -20, duration: 1100 });
        }
      } else if (ev.type === 'heroMiss') {
        playMissFeedback(ev.shielded);
        if (ev.shielded) {
          triggerBanner('SHIELD SAVED!', 'shield', `COMBO ${ev.combo}x KEPT`);
          pushFloatingText({ target: 'hero', text: 'SHIELD SAVED!', variant: 'shield', duration: 950 });
          pushBurst({ target: 'hero', variant: 'shield', duration: 480 });
        } else {
          triggerBanner(ev.reason === 'timeout' ? 'TOO SLOW' : 'MISS', 'miss', 'COMBO RESET');
          pushFloatingText({ target: 'hero', text: 'MISS', variant: 'miss', duration: 720 });
          triggerShake('light', 150);
        }
      } else if (ev.type === 'heroEvaded') {
        playEvadeFeedback();
        triggerHeroAnim('evade', 260);
        triggerBanner('EVADED!', 'counter', 'TAP COUNTER!');
        pushFloatingText({ target: 'hero', text: 'EVADE!', variant: 'evade', duration: 820 });
      } else if (ev.type === 'enemyHit') {
        playEnemyHitFeedback(ev.isCrit);
        triggerEnemyAnim(ev.isCrit ? 'heavy-attack' : 'attack', 280);
        triggerHeroAnim(ev.isCrit ? 'heavy-hit' : 'hit', 280);
        triggerShake(ev.isCrit ? 'medium' : 'light', 200);
        pushBurst({ target: 'hero', variant: ev.isCrit ? 'enemy-crit' : 'enemy-hit', duration: 360 });
        pushFloatingText({
          target: 'hero',
          text: `-${ev.damage}`,
          tag: ev.isCrit ? 'CRIT' : '',
          variant: ev.isCrit ? 'enemy-crit' : 'enemy-hit',
          duration: 820,
        });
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
      } else if (ev.type === 'heroDefeated') {
        triggerBanner('DEFEATED', 'miss', 'RETURNED TO CITY');
        saveGameState(nextState);
      } else if (ev.type === 'enemyDefeated') {
        hitstopRemainingRef.current = HITSTOP_MS.enemyDeath;
        triggerEnemyAnim('death', 420);
        encounterDelayRef.current = ENCOUNTER_TRANSITION_MS;

        pushFloatingText({
          target: 'enemy',
          text: `+${ev.xpGained} XP`,
          variant: 'xp',
          offsetY: 24,
          duration: 950,
        });

        if (ev.levelsGained > 0) {
          playConfettiFirework();
          setPendingUpgrades((prev) => prev + ev.upgradesEarned);
        }

        if (ev.loot) {
          setChestReveal(ev.loot);
          if (chestTimerRef.current) clearTimeout(chestTimerRef.current);
          chestTimerRef.current = setTimeout(() => {
            setChestReveal(null);
            setPendingLoot(ev.loot);
          }, CHEST_REVEAL_MS);
        }

        saveGameState(nextState);
      }
    }
  }, [pushBurst, pushFloatingText, triggerBanner, triggerEnemyAnim, triggerHeroAnim, triggerShake]);

  // Roll level-up choices whenever pendingUpgrades becomes > 0 and no options are open yet
  useEffect(() => {
    if (pendingUpgrades > 0 && upgradeOptions.length === 0) {
      setUpgradeOptions(rollLevelUpChoices(stateRef.current.hero));
    }
  }, [pendingUpgrades, upgradeOptions.length]);

  // Cleanup chest timer on unmount
  useEffect(() => () => {
    if (chestTimerRef.current) clearTimeout(chestTimerRef.current);
  }, []);

  // --- Spawn next encounter when in an Act and not in combat ----------------
  const spawnNextEncounter = useCallback((currentState) => {
    let queue = currentState.next_encounters;
    let rolledEncounter = null;

    if (queue.length > 0) {
      rolledEncounter = queue[0];
      queue = queue.slice(1);
    } else {
      saveGameState(currentState);
      const table = currentState.random_encounters[currentState.locationId];
      rolledEncounter = pickWeightedEncounter(table);
    }

    if (!rolledEncounter) return currentState;

    const stats = computeHeroStats(currentState.hero);

    if (rolledEncounter.category === 'combat') {
      const enemy = createActiveEnemy(rolledEncounter.enemyId);
      const nextState = {
        ...currentState,
        next_encounters: queue,
        active_enemy: enemy,
        counter_available: false,
        hero: {
          ...currentState.hero,
          isInCombat: true,
          attack_cooldown: stats.attack_speed,
        },
      };
      commitState(nextState);
      return nextState;
    }

    if (rolledEncounter.category === 'story') {
      const story = STORIES[rolledEncounter.storyId];
      const nextState = {
        ...currentState,
        next_encounters: queue,
        active_enemy: null,
        counter_available: false,
        hero: {
          ...currentState.hero,
          isInCombat: false,
          attack_cooldown: stats.attack_speed,
        },
      };
      commitState(nextState);
      if (story) {
        setActiveStory(story);
      }
      return nextState;
    }

    return currentState;
  }, [commitState]);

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
        // Only trigger state update for playtime in City (where Run Time is shown)
        if (withPlaytime.locationId === CITY_ID) {
          setGameState(withPlaytime);
        }
      }

      if (!isPausedRef.current && cur.locationId !== CITY_ID) {
        // Hitstop micro-freeze for crunchy impact feel
        if (hitstopRemainingRef.current > 0) {
          hitstopRemainingRef.current = Math.max(0, hitstopRemainingRef.current - dt);
        } else if (cur.hero.isInCombat && cur.active_enemy) {
          // Advance hero cooldown
          heroCooldownRef.current -= dt;
          if (heroCooldownRef.current <= 0) {
            const synced = {
              ...stateRef.current,
              hero: { ...stateRef.current.hero, attack_cooldown: 0 },
              active_enemy: {
                ...stateRef.current.active_enemy,
                attack_cooldown: enemyCooldownRef.current,
              },
            };
            const { nextState, events } = resolveHeroMiss(synced, 'timeout');
            commitState(nextState);
            processCombatEvents(events, nextState);
          } else {
            // Advance enemy cooldown
            enemyCooldownRef.current -= dt;
            if (enemyCooldownRef.current <= 0) {
              const synced = {
                ...stateRef.current,
                hero: { ...stateRef.current.hero, attack_cooldown: heroCooldownRef.current },
                active_enemy: { ...stateRef.current.active_enemy, attack_cooldown: 0 },
              };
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
  }, [commitState, processCombatEvents, spawnNextEncounter]);

  // --- Player actions -------------------------------------------------------
  const handleStrike = useCallback(() => {
    if (isPausedRef.current) return;
    const cur = stateRef.current;
    if (!cur.hero.isInCombat || !cur.active_enemy) return;

    const liveCooldown = Math.max(0, heroCooldownRef.current);
    const stats = computeHeroStats(cur.hero);
    const tier = evaluateTiming(liveCooldown, stats.attack_speed);

    const synced = {
      ...cur,
      hero: { ...cur.hero, attack_cooldown: liveCooldown },
      active_enemy: { ...cur.active_enemy, attack_cooldown: enemyCooldownRef.current },
    };

    const { nextState, events } = resolveHeroStrike(synced, { timingTier: tier, isCounter: false });
    commitState(nextState);
    processCombatEvents(events, nextState);
  }, [commitState, processCombatEvents]);

  const handleCounter = useCallback(() => {
    if (isPausedRef.current) return;
    const cur = stateRef.current;
    if (!cur.hero.isInCombat || !cur.active_enemy || !cur.counter_available) return;

    const synced = {
      ...cur,
      hero: { ...cur.hero, attack_cooldown: heroCooldownRef.current },
      active_enemy: { ...cur.active_enemy, attack_cooldown: enemyCooldownRef.current },
    };

    const { nextState, events } = resolveHeroStrike(synced, { timingTier: 'counter', isCounter: true });
    commitState(nextState);
    processCombatEvents(events, nextState);
  }, [commitState, processCombatEvents]);

  const handleSelectEnchantment = useCallback((enchantmentId) => {
    const nextState = selectHeroEnchantment(stateRef.current, enchantmentId);
    commitState(nextState);
    setEnchantmentOpen(false);
    saveGameState(nextState);
  }, [commitState]);

  const handleTravelToAct = useCallback((actId) => {
    const nextState = enterAct(stateRef.current, actId);
    encounterDelayRef.current = 0;
    commitState(nextState);
  }, [commitState]);

  const handleReturnToCity = useCallback(() => {
    const nextState = returnToCity(stateRef.current);
    commitState(nextState);
    saveGameState(nextState);
  }, [commitState]);

  const handleCloseStory = useCallback(() => {
    if (!activeStory) return;
    const nextState = runOnCloseStory(stateRef.current, activeStory.onCloseKey);
    setActiveStory(null);
    commitState(nextState);
    saveGameState(nextState);
  }, [activeStory, commitState]);

  const handleChooseUpgrade = useCallback((upgradeKey) => {
    const cur = stateRef.current;
    const updatedHero = applyStatUpgrade(cur.hero, upgradeKey, false);
    const nextState = { ...cur, hero: updatedHero };
    commitState(nextState);

    setPendingUpgrades((prev) => {
      const remaining = Math.max(0, prev - 1);
      if (remaining > 0) {
        setUpgradeOptions(rollLevelUpChoices(updatedHero));
      } else {
        setUpgradeOptions([]);
        saveGameState(nextState);
      }
      return remaining;
    });
  }, [commitState]);

  const handleAllocateStat = useCallback((upgradeKey) => {
    const cur = stateRef.current;
    const updatedHero = applyStatUpgrade(cur.hero, upgradeKey, true);
    const nextState = { ...cur, hero: updatedHero };
    commitState(nextState);
  }, [commitState]);

  const handleRefundStat = useCallback((upgradeKey) => {
    const cur = stateRef.current;
    const updatedHero = refundStatUpgrade(cur.hero, upgradeKey);
    const nextState = { ...cur, hero: updatedHero };
    commitState(nextState);
  }, [commitState]);

  const handleCloseInventory = useCallback(() => {
    setInventoryOpen(false);
    saveGameState(stateRef.current);
  }, []);

  const handleSkipChest = useCallback(() => {
    if (!chestReveal) return;
    if (chestTimerRef.current) clearTimeout(chestTimerRef.current);
    const loot = chestReveal;
    setChestReveal(null);
    setPendingLoot(loot);
  }, [chestReveal]);

  const handleEquipLoot = useCallback(() => {
    if (!pendingLoot) return;
    const cur = stateRef.current;
    const updatedHero = equipItemOnHero(cur.hero, pendingLoot);
    const nextState = { ...cur, hero: updatedHero };
    commitState(nextState);
    setPendingLoot(null);
    saveGameState(nextState);
  }, [commitState, pendingLoot]);

  const handleKeepLoot = useCallback(() => {
    setPendingLoot(null);
  }, []);

  const toggleMute = useCallback(() => {
    setMutedState((prev) => {
      const next = !prev;
      setAudioMuted(next);
      return next;
    });
  }, []);

  // Optional desktop keyboard shortcuts (Space = Strike, C/Shift = Counter) for playtesting
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.repeat || isPausedRef.current) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleStrike();
      } else if (e.code === 'KeyC' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        handleCounter();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCounter, handleStrike]);

  return {
    gameState,
    heroStats,
    location,
    isPaused,
    isMuted,
    toggleMute,
    heroCooldownRef,
    enemyCooldownRef,
    fx: {
      floatingTexts,
      bursts,
      heroAnim,
      enemyAnim,
      screenShake,
      timingBanner,
    },
    modals: {
      activeStory,
      pendingUpgrades,
      upgradeOptions,
      chestReveal,
      pendingLoot,
      isInventoryOpen,
      isEnchantmentOpen,
    },
    actions: {
      handleStrike,
      handleCounter,
      handleSelectEnchantment,
      handleTravelToAct,
      handleReturnToCity,
      handleCloseStory,
      handleChooseUpgrade,
      handleAllocateStat,
      handleRefundStat,
      handleCloseInventory,
      handleSkipChest,
      handleEquipLoot,
      handleKeepLoot,
      setInventoryOpen,
      setEnchantmentOpen,
    },
  };
}
