/* High-responsiveness requestAnimationFrame game engine hook.
 * Keeps 60/120fps cooldown, hold-charge, burn DoT, and enemy archetype timers in mutable refs
 * (zero React re-render churn) while updating React state on discrete combat events. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HITSTOP_MS, LOW_HP_THRESHOLD_RATIO, RUN_OUTCOMES, TIMING } from '../data/constants.js';
import {
  ARCHETYPE_COUNTER,
  ARCHETYPE_DISRUPTOR,
  ENEMY_ARCHETYPE_TIMING,
} from '../data/enemyArchetypes.js';
import { SKILL_LIST } from '../data/skills.js';
import { CITY_ID, getLocationById } from '../data/locations.js';
import { STORIES } from '../data/stories.js';
import { computeHeroStats, createInitialGameState } from '../engine/gameStateFactory.js';
import {
  evaluateTiming,
  getEffectiveAttackSpeed,
  getParryWindowMs,
  getTimingWindows,
  resolveEnemyBurnTick,
  resolveEnemyStrike,
  resolveHeroParry,
  resolveHeroSkill,
  resolveHeroStrike,
  resolveHeroTimeout,
  selectHeroEnchantment,
} from '../engine/combat.js';
import { equipItemOnHero } from '../engine/loot.js';
import {
  GAUNTLET_MINIBOSS_INDEX,
  GAUNTLET_TOTAL_ENCOUNTERS,
  applyStatUpgrade,
  createActiveEnemy,
  enterAct,
  recordRunEquippedUpgrade,
  refundStatUpgrade,
  resolveNextGauntletEncounter,
  retreatWithRunSummary,
  returnToCity,
  rollLevelUpChoices,
  runOnCloseStory,
  syncActiveRun,
} from '../engine/progression.js';
import { saveGameState } from '../engine/storage.js';
import {
  isMusicMuted,
  isSfxMuted,
  playAegisSavedFeedback,
  playAegisShatteredFeedback,
  playCasterCastFeedback,
  playChargeReadyFeedback,
  playChargeStartFeedback,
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
  playMissFeedback,
  playParryFeedback,
  playParryWhiffFeedback,
  playRunOutcomeFeedback,
  playShieldChargedFeedback,
  playShieldShatterFeedback,
  playSkillFeedback,
  playUpgradeConfirmFeedback,
  resetLowHpPulseCooldown,
  setMusicMuted,
  setSfxMuted,
  stopMusic,
  unlockAudio,
  updateMusicContext,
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
    ),
  );
  const enemyCooldownRef = useRef(gameState.active_enemy?.attack_cooldown || 0);
  const parryLockoutRef = useRef(0);
  const chargeStartRef = useRef(0);
  const chargeReadyChimedRef = useRef(false);
  const enemyArchetypeTimerRef = useRef(0);
  const disruptionRemainingRef = useRef(0);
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
  const [isInventoryOpen, setInventoryOpen] = useState(false);
  const [isEnchantmentOpen, setEnchantmentOpen] = useState(false);
  const [isSkillsOpen, setSkillsOpen] = useState(false);
  const [isCityConfirmOpen, setCityConfirmOpen] = useState(false);
  const [sfxMutedState, setSfxMutedState] = useState(() => isSfxMuted());
  const [musicMutedState, setMusicMutedState] = useState(() => isMusicMuted());

  // Combat juice & visual feedback state
  const [floatingTexts, setFloatingTexts] = useState([]);
  const [bursts, setBursts] = useState([]);
  const [heroAnim, setHeroAnim] = useState(null);
  const [enemyAnim, setEnemyAnim] = useState(null);
  const [screenShake, setScreenShake] = useState(null);
  const [timingBanner, setTimingBanner] = useState(null);

  const chestTimerRef = useRef(null);

  const hasQueuedVictoryStory = Boolean(
    gameState.lastRunSummary?.outcome === RUN_OUTCOMES.VICTORY
    && gameState.next_encounters?.[0]?.category === 'story',
  );

  const showRunSummary = Boolean(
    gameState.lastRunSummary
    && !activeStory
    && pendingUpgrades === 0
    && !chestReveal
    && !pendingLoot
    && !hasQueuedVictoryStory,
  );

  const isPaused = Boolean(
    activeStory
    || pendingUpgrades > 0
    || chestReveal
    || pendingLoot
    || isInventoryOpen
    || isEnchantmentOpen
    || isSkillsOpen
    || isCityConfirmOpen
    || Boolean(gameState.lastRunSummary),
  );
  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;

  const heroStats = useMemo(() => computeHeroStats(gameState.hero), [gameState.hero]);
  const heroMaxHpRef = useRef(heroStats.health_full);
  heroMaxHpRef.current = heroStats.health_full;
  const effectiveAttackSpeed = useMemo(
    () => getEffectiveAttackSpeed(
      heroStats.attack_speed,
      gameState.attack_combo,
      Boolean(gameState.followup_active),
    ),
    [heroStats.attack_speed, gameState.attack_combo, gameState.followup_active],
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
  const location = useMemo(() => getLocationById(gameState.locationId), [gameState.locationId]);

  const gauntletStep = gameState.gauntlet?.step || 0;
  const gauntletTotal = gameState.gauntlet?.total || GAUNTLET_TOTAL_ENCOUNTERS;
  const isMiniBoss = gameState.locationId !== CITY_ID && gauntletStep === GAUNTLET_MINIBOSS_INDEX;
  const isActBoss = gameState.locationId !== CITY_ID && gauntletStep >= gauntletTotal;
  const isLowHp = Boolean(
    gameState.locationId !== CITY_ID
    && gameState.hero.health > 0
    && heroStats.health_full > 0
    && gameState.hero.health / heroStats.health_full < LOW_HP_THRESHOLD_RATIO,
  );

  // Sync adaptive non-synced City / per-Act music grooves & boss/low-HP tension bed
  useEffect(() => {
    updateMusicContext({
      locationId: gameState.locationId,
      isMiniBoss,
      isActBoss,
      isLowHp,
      isPaused: isPaused && gameState.locationId !== CITY_ID,
    });
  }, [gameState.locationId, isMiniBoss, isActBoss, isLowHp, isPaused]);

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
      stopMusic();
      resetLowHpPulseCooldown();
    };
  }, []);

  const commitState = useCallback((nextState) => {
    stateRef.current = nextState;
    const nextStats = computeHeroStats(nextState.hero);
    heroAttackSpeedRef.current = getEffectiveAttackSpeed(
      nextStats.attack_speed,
      nextState.attack_combo,
      Boolean(nextState.followup_active),
    );
    heroCooldownRef.current = nextState.hero.attack_cooldown;
    enemyCooldownRef.current = nextState.active_enemy?.attack_cooldown || 0;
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
    setBursts((prev) => [...prev.slice(-5), { id, ...entry }]);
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
        playHitFeedback(ev.tier, ev.isCrit, {
          isHeavy: ev.isHeavy,
          isFollowup: ev.isFollowup,
        });
        if (ev.spawnedFollowup) playFollowupSpawnFeedback();
        if (ev.shieldBroken) playShieldShatterFeedback();
        if (ev.castInterrupted) {
          disruptionRemainingRef.current = 0;
          enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.DISRUPTOR_COOLDOWN_MS;
          playDisruptionFeedback(true);
        }
        if (ev.justEnraged) playEnrageFeedback();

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
          triggerHeroAnim('perfect-attack', 360);
          triggerEnemyAnim('heavy-hit', 380);
          triggerShake('heavy', 280);
          pushBurst({ target: 'enemy', variant: 'perfect', duration: 500 });
        } else if (ev.isFollowup) {
          triggerHeroAnim('counter-attack', 260);
          triggerEnemyAnim('heavy-hit', 280);
          triggerShake('medium', 190);
          pushBurst({ target: 'enemy', variant: 'counter', duration: 400 });
        } else if (ev.tier === 'perfect' || ev.isCrit) {
          triggerHeroAnim('perfect-attack', 320);
          triggerEnemyAnim('heavy-hit', 340);
          triggerShake(ev.tier === 'perfect' && ev.isCrit ? 'heavy' : 'medium', 240);
          pushBurst({
            target: 'enemy',
            variant: ev.tier === 'perfect' ? 'perfect' : 'crit',
            duration: 460,
          });
        } else {
          triggerHeroAnim('attack', 240);
          triggerEnemyAnim('hit', 240);
          pushBurst({ target: 'enemy', variant: 'good', duration: 340 });
        }

        if (ev.justEnraged) {
          triggerBanner('ENRAGED!', 'crit', 'PHASE 2 · HEAVY SLAMS');
        } else if (ev.castInterrupted) {
          triggerBanner('CAST INTERRUPTED!', 'counter', 'HEX SHATTERED');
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
          triggerBanner(
            ev.isCrit ? 'PERFECT CRIT!' : 'PERFECT!',
            'perfect',
            ev.spawnedFollowup ? 'TAP DOUBLE-BEAT!' : (ev.isCrit ? '+35% · CRIT' : '+35% DMG'),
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
        if (ev.shieldBreakComboBonus > 0) {
          pushFloatingText({
            target: 'hero',
            text: `+${ev.shieldBreakComboBonus}x COMBO`,
            variant: 'perfect',
            offsetY: -38,
            duration: 900,
          });
        }

        if (ev.shieldBroken) {
          pushFloatingText({ target: 'enemy', text: 'SHIELD BROKEN!', variant: 'perfect', offsetY: -32, duration: 950 });
        } else if (ev.castInterrupted) {
          pushFloatingText({ target: 'enemy', text: 'INTERRUPTED!', variant: 'stun', offsetY: -30, duration: 900 });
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

        if (ev.appliedStun && !ev.castInterrupted) {
          pushFloatingText({ target: 'enemy', text: 'STUNNED!', variant: 'stun', offsetY: -26, duration: 850 });
        } else if (ev.appliedSlow) {
          pushFloatingText({ target: 'enemy', text: 'SLOWED', variant: 'slow', offsetY: -26, duration: 800 });
        }

        if (ev.comboMilestone) {
          playComboMilestoneFeedback(ev.comboMilestone);
        }

        if (ev.shieldJustCharged) {
          playShieldChargedFeedback();
          pushFloatingText({ target: 'hero', text: 'AEGIS READY!', variant: 'shield', offsetY: -20, duration: 1100 });
        }
      } else if (ev.type === 'heroParry') {
        parryLockoutRef.current = 0;
        playParryFeedback(ev.isCrit || ev.parriedHeavy, { isTight: Boolean(ev.wasTightParry) });
        hitstopRemainingRef.current = ev.parriedHeavy ? HITSTOP_MS.heavy : HITSTOP_MS.parry;

        if (ev.shieldBroken) playShieldShatterFeedback();
        if (ev.castInterrupted) {
          disruptionRemainingRef.current = 0;
          enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.DISRUPTOR_COOLDOWN_MS;
          playDisruptionFeedback(true);
        }
        if (ev.justEnraged) playEnrageFeedback();
        if (ev.appliedBurnSec > 0) burnAccumulatorRef.current = 0;

        triggerHeroAnim('counter-attack', 300);
        triggerEnemyAnim('heavy-hit', 320);
        triggerShake(ev.parriedHeavy ? 'heavy' : 'medium', 220);
        pushBurst({ target: 'enemy', variant: 'counter', duration: 440 });
        pushBurst({ target: 'hero', variant: 'shield', duration: 360 });

        const parryTitle = ev.parriedHeavy
          ? 'HEAVY PARRY!'
          : (ev.isCrit ? 'PARRY CRIT!' : (ev.wasTightParry ? 'TIGHT PARRY!' : 'PARRIED!'));
        const parrySub = ev.flurryRemaining > 0
          ? `NEXT FLURRY BEAT (${ev.flurryRemaining} LEFT)!`
          : (ev.shieldGained > 0 ? `+${ev.shieldGained} SHIELD · ${ev.combo}x` : `RIPOSTE · ${ev.combo}x COMBO`);

        triggerBanner(parryTitle, 'counter', parrySub);

        pushFloatingText({
          target: 'hero',
          text: ev.shieldGained > 0 ? `PARRY +${ev.shieldGained}🛡` : 'PARRY!',
          variant: 'shield',
          duration: 840,
        });
        pushFloatingText({
          target: 'enemy',
          text: ev.isCrit || ev.parriedHeavy ? `${ev.damage}!` : `${ev.damage}`,
          tag: ev.parriedHeavy ? 'HEAVY RIPOSTE' : 'RIPOSTE',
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

        if (ev.appliedStun) {
          pushFloatingText({ target: 'enemy', text: 'STUNNED!', variant: 'stun', offsetY: -26, duration: 850 });
        } else if (ev.appliedSlow) {
          pushFloatingText({ target: 'enemy', text: 'SLOWED', variant: 'slow', offsetY: -26, duration: 800 });
        }

        if (ev.comboMilestone) {
          playComboMilestoneFeedback(ev.comboMilestone);
        }

        if (ev.shieldJustCharged) {
          playShieldChargedFeedback();
          pushFloatingText({ target: 'hero', text: 'AEGIS READY!', variant: 'shield', offsetY: -40, duration: 1100 });
        }
      } else if (ev.type === 'heroSkill') {
        playSkillFeedback(ev.isHeal, {
          skillId: ev.skillId,
          enchantmentId: nextState.hero.current_enchantment,
        });
        if (ev.isHeal) {
          const healedStats = computeHeroStats(nextState.hero);
          if (healedStats.health_full > 0 && nextState.hero.health / healedStats.health_full >= LOW_HP_THRESHOLD_RATIO) {
            resetLowHpPulseCooldown();
          }
          pushBurst({ target: 'hero', variant: 'shield', duration: 480 });
          triggerBanner(
            ev.skillName.toUpperCase(),
            'shield',
            `+${ev.healed} HP · +${ev.shieldGained} SHIELD`,
          );
          if (ev.healed > 0) {
            pushFloatingText({ target: 'hero', text: `+${ev.healed} HP`, variant: 'good', duration: 920 });
          }
          if (ev.shieldGained > 0) {
            pushFloatingText({ target: 'hero', text: `+${ev.shieldGained} 🛡`, variant: 'shield', offsetY: -24, duration: 920 });
          }
        } else {
          hitstopRemainingRef.current = HITSTOP_MS.heavy;
          if (ev.shieldBroken) playShieldShatterFeedback();
          if (ev.castInterrupted) {
            disruptionRemainingRef.current = 0;
            enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.DISRUPTOR_COOLDOWN_MS;
            playDisruptionFeedback(true);
          }
          if (ev.burnSeconds > 0) burnAccumulatorRef.current = 0;
          if (ev.justEnraged) playEnrageFeedback();

          triggerHeroAnim('perfect-attack', 360);
          triggerEnemyAnim('heavy-hit', 380);
          triggerShake('heavy', 280);
          pushBurst({ target: 'enemy', variant: 'perfect', duration: 520 });

          triggerBanner(
            `${ev.skillName.toUpperCase()}!`,
            'perfect',
            ev.shieldBroken
              ? 'SHIELD SHATTERED!'
              : (ev.appliedStun ? 'ENEMY STUNNED!' : (ev.stunResisted ? 'STUN RESISTED' : 'SKILL UNLEASHED')),
          );
          pushFloatingText({
            target: 'enemy',
            text: `${ev.damage}!`,
            tag: ev.skillName.toUpperCase(),
            variant: 'perfect-crit',
            duration: 980,
          });
          if (ev.appliedStun) {
            pushFloatingText({ target: 'enemy', text: 'STUNNED!', variant: 'stun', offsetY: -30, duration: 920 });
          } else if (ev.stunResisted) {
            pushFloatingText({ target: 'enemy', text: 'STUN IMMUNE', variant: 'miss', offsetY: -30, duration: 860 });
          }
          if (ev.burnSeconds > 0) {
            pushFloatingText({ target: 'enemy', text: `🔥 BURN ${ev.burnSeconds}s`, variant: 'reflect', offsetY: 24, duration: 880 });
          }
          if (ev.comboMilestone) {
            playComboMilestoneFeedback(ev.comboMilestone);
          }
          if (ev.shieldJustCharged) {
            playShieldChargedFeedback();
            pushFloatingText({ target: 'hero', text: 'AEGIS READY!', variant: 'shield', offsetY: -40, duration: 1100 });
          }
        }
        if (ev.refunded > 0) {
          pushFloatingText({ target: 'hero', text: `+${ev.refunded}x REFUND`, variant: 'counter', offsetY: 22, duration: 820 });
        }
      } else if (ev.type === 'burnTick') {
        if (ev.justEnraged) playEnrageFeedback();
        pushFloatingText({
          target: 'enemy',
          text: `🔥 ${ev.damage}`,
          tag: 'BURN',
          variant: 'reflect',
          offsetY: 18,
          duration: 740,
        });
      } else if (ev.type === 'heroParryWhiff') {
        parryLockoutRef.current = TIMING.PARRY_LOCKOUT_MS;
        playParryWhiffFeedback();
        triggerBanner('TOO EARLY!', 'miss', 'PARRY LOCKED');
        pushFloatingText({ target: 'hero', text: 'EARLY', variant: 'miss', duration: 640 });
      } else if (ev.type === 'heldFire') {
        triggerBanner('HELD FIRE', 'shield', 'COUNTER-STANCE AVOIDED');
        pushFloatingText({ target: 'hero', text: 'HELD FIRE', variant: 'shield', duration: 680 });
      } else if (ev.type === 'counterReflected') {
        chargeStartRef.current = 0;
        chargeReadyChimedRef.current = false;
        playEnemyHitFeedback(true, { blockedByShield: ev.shieldAbsorbed > 0 && ev.hpDamage === 0 });
        if (ev.shielded) playAegisSavedFeedback();
        const postReflectStats = computeHeroStats(nextState.hero);
        if (
          nextState.hero.health > 0
          && postReflectStats.health_full > 0
          && nextState.hero.health / postReflectStats.health_full < LOW_HP_THRESHOLD_RATIO
        ) {
          playLowHpPulse();
        }
        triggerEnemyAnim('heavy-attack', 300);
        triggerHeroAnim('heavy-hit', 300);
        triggerShake('medium', 240);
        pushBurst({ target: 'hero', variant: 'enemy-crit', duration: 400 });
        triggerBanner(
          'COUNTER-STANCE!',
          'miss',
          ev.shielded ? 'AEGIS SAVED COMBO!' : 'STRIKE REFLECTED · HOLD FIRE!',
        );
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
        playMissFeedback(ev.shielded);
        if (ev.shielded) {
          triggerBanner('AEGIS SAVED!', 'shield', `COMBO ${ev.combo}x KEPT`);
          pushFloatingText({ target: 'hero', text: 'AEGIS SAVED!', variant: 'shield', duration: 950 });
          pushBurst({ target: 'hero', variant: 'shield', duration: 480 });
        } else {
          triggerBanner(ev.reason === 'timeout' ? 'TOO SLOW' : 'MISS', 'miss', 'COMBO RESET');
          pushFloatingText({ target: 'hero', text: 'MISS', variant: 'miss', duration: 720 });
          triggerShake('light', 150);
        }
      } else if (ev.type === 'enemyHit') {
        parryLockoutRef.current = 0;
        chargeStartRef.current = 0;
        chargeReadyChimedRef.current = false;
        playEnemyHitFeedback(ev.isCrit || ev.isHeavySwing, {
          blockedByShield: ev.shieldAbsorbed > 0 && ev.hpDamage === 0,
        });
        if (ev.aegisBroken) {
          playAegisShatteredFeedback();
        } else if (ev.shielded) {
          playAegisSavedFeedback();
        }
        if (ev.justEnraged) playEnrageFeedback();
        const postHitStats = computeHeroStats(nextState.hero);
        if (
          nextState.hero.health > 0
          && postHitStats.health_full > 0
          && nextState.hero.health / postHitStats.health_full < LOW_HP_THRESHOLD_RATIO
        ) {
          playLowHpPulse();
        }
        triggerEnemyAnim(ev.isCrit || ev.isHeavySwing ? 'heavy-attack' : 'attack', 280);
        triggerHeroAnim(ev.isCrit || ev.isHeavySwing ? 'heavy-hit' : 'hit', 280);
        triggerShake(ev.isHeavySwing ? 'heavy' : (ev.isCrit ? 'medium' : 'light'), 210);
        pushBurst({
          target: 'hero',
          variant: ev.hpDamage === 0 ? 'shield' : (ev.isCrit || ev.isHeavySwing ? 'enemy-crit' : 'enemy-hit'),
          duration: 360,
        });

        if (ev.wasTightParry) {
          triggerBanner(
            'TIGHT PARRY MISSED',
            'miss',
            ev.aegisBroken ? 'AEGIS LOST · PARRY NORMAL' : 'COMBO KEPT · PARRY NORMAL',
          );
          if (ev.aegisBroken) {
            pushFloatingText({ target: 'hero', text: 'AEGIS LOST!', variant: 'miss', offsetY: -36, duration: 920 });
          }
        } else if (ev.shielded) {
          triggerBanner('AEGIS SAVED!', 'shield', `COMBO ${ev.combo}x KEPT`);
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
            variant: ev.isCrit || ev.isHeavySwing ? 'enemy-crit' : 'enemy-hit',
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
        parryLockoutRef.current = 0;
        chargeStartRef.current = 0;
        chargeReadyChimedRef.current = false;
        disruptionRemainingRef.current = 0;
        burnAccumulatorRef.current = 0;
        resetLowHpPulseCooldown();
        playRunOutcomeFeedback(RUN_OUTCOMES.DEFEAT);
        setSkillsOpen(false);
        setEnchantmentOpen(false);
        setCityConfirmOpen(false);
        triggerBanner('DEFEATED', 'miss', ev.causeOfDeath || 'RUN ENDED');
        saveGameState(nextState);
      } else if (ev.type === 'enemyDefeated') {
        parryLockoutRef.current = 0;
        chargeStartRef.current = 0;
        chargeReadyChimedRef.current = false;
        disruptionRemainingRef.current = 0;
        burnAccumulatorRef.current = 0;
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
          playLootDropFeedback(ev.loot.itemRarity);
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

  // Open any queued victory story (e.g. Act 8 Ending) cleanly after boss upgrades/loot finish,
  // before RunSummaryModal appears.
  useEffect(() => {
    if (
      !hasQueuedVictoryStory
      || activeStory
      || pendingUpgrades > 0
      || chestReveal
      || pendingLoot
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
  }, [hasQueuedVictoryStory, activeStory, pendingUpgrades, chestReveal, pendingLoot, commitState]);

  // Cleanup chest timer on unmount
  useEffect(() => () => {
    if (chestTimerRef.current) clearTimeout(chestTimerRef.current);
  }, []);

  // --- Spawn next encounter in the 10-fight Act Gauntlet --------------------
  const spawnNextEncounter = useCallback((currentState) => {
    const {
      encounter: rolledEncounter,
      nextQueue,
      nextGauntlet,
    } = resolveNextGauntletEncounter(currentState);

    if (!rolledEncounter) return currentState;

    const stats = computeHeroStats(currentState.hero);
    const effSpeed = getEffectiveAttackSpeed(stats.attack_speed, currentState.attack_combo, false);
    parryLockoutRef.current = 0;
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    disruptionRemainingRef.current = 0;
    burnAccumulatorRef.current = 0;

    if (rolledEncounter.category === 'combat') {
      const enemy = createActiveEnemy(rolledEncounter.enemyId);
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
      commitState(nextState);
      saveGameState(nextState);

      if (rolledEncounter.isActBoss) {
        triggerBanner('ACT BOSS!', 'crit', `ENCOUNTER ${nextGauntlet.step}/${nextGauntlet.total}`);
      } else if (rolledEncounter.isMiniBoss) {
        triggerBanner('MINI-BOSS!', 'perfect', `ENCOUNTER ${nextGauntlet.step}/${nextGauntlet.total}`);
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
  }, [commitState, triggerBanner]);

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

          // Tick active Burn DoT once per second
          if ((stateRef.current.active_enemy?.burn_ticks || 0) > 0) {
            burnAccumulatorRef.current += dt;
            if (burnAccumulatorRef.current >= 1000) {
              burnAccumulatorRef.current -= 1000;
              const syncedBurn = {
                ...stateRef.current,
                hero: { ...stateRef.current.hero, attack_cooldown: heroCooldownRef.current },
                active_enemy: { ...stateRef.current.active_enemy, attack_cooldown: enemyCooldownRef.current },
              };
              const burnRes = resolveEnemyBurnTick(syncedBurn);
              commitState(burnRes.nextState);
              processCombatEvents(burnRes.events, burnRes.nextState);
              if (!stateRef.current.hero.isInCombat) {
                rafId = requestAnimationFrame(frame);
                return;
              }
            }
          }

          // Tick active Disruptor Hex expiration cleanly on transition
          if (stateRef.current.disruption && disruptionRemainingRef.current > 0) {
            disruptionRemainingRef.current -= dt;
            if (disruptionRemainingRef.current <= 0) {
              disruptionRemainingRef.current = 0;
              const cleared = {
                ...stateRef.current,
                disruption: null,
                hero: { ...stateRef.current.hero, attack_cooldown: heroCooldownRef.current },
                active_enemy: { ...stateRef.current.active_enemy, attack_cooldown: enemyCooldownRef.current },
              };
              commitState(cleared);
            }
          }

          // Tick Enemy Archetype periodic behaviors (Disruptor Cast & Counter-Stance)
          const liveEnemy = stateRef.current.active_enemy;
          if (liveEnemy && liveEnemy.archetype === ARCHETYPE_DISRUPTOR) {
            enemyArchetypeTimerRef.current -= dt;
            if (enemyArchetypeTimerRef.current <= 0) {
              if (!liveEnemy.casting) {
                enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.DISRUPTOR_CAST_MS;
                playCasterCastFeedback();
                commitState({
                  ...stateRef.current,
                  hero: { ...stateRef.current.hero, attack_cooldown: heroCooldownRef.current },
                  active_enemy: {
                    ...liveEnemy,
                    casting: true,
                    attack_cooldown: enemyCooldownRef.current,
                  },
                });
                pushFloatingText({ target: 'enemy', text: '🔮 CASTING…', variant: 'slow', offsetY: -26, duration: 900 });
              } else {
                const hexType = 'shrink';
                enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.DISRUPTOR_COOLDOWN_MS;
                disruptionRemainingRef.current = ENEMY_ARCHETYPE_TIMING.DISRUPTOR_HEX_DURATION_MS;
                playDisruptionFeedback(false);
                commitState({
                  ...stateRef.current,
                  disruption: { type: hexType },
                  hero: { ...stateRef.current.hero, attack_cooldown: heroCooldownRef.current },
                  active_enemy: {
                    ...liveEnemy,
                    casting: false,
                    next_hex: hexType,
                    attack_cooldown: enemyCooldownRef.current,
                  },
                });
                triggerBanner(
                  'HEX: GOLD ZONE SHRUNK!',
                  'crit',
                  'LIGHTNING STUN CLEARS HEX',
                );
              }
            }
          } else if (liveEnemy && liveEnemy.archetype === ARCHETYPE_COUNTER) {
            enemyArchetypeTimerRef.current -= dt;
            if (enemyArchetypeTimerRef.current <= 0) {
              if (liveEnemy.stance_state === 'idle') {
                enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.COUNTER_WARN_MS;
                playCounterStanceTelegraphFeedback('warn');
                commitState({
                  ...stateRef.current,
                  hero: { ...stateRef.current.hero, attack_cooldown: heroCooldownRef.current },
                  active_enemy: {
                    ...liveEnemy,
                    stance_state: 'warn',
                    attack_cooldown: enemyCooldownRef.current,
                  },
                });
              } else if (liveEnemy.stance_state === 'warn') {
                chargeStartRef.current = 0;
                chargeReadyChimedRef.current = false;
                enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.COUNTER_ACTIVE_MS;
                playCounterStanceTelegraphFeedback('active');
                commitState({
                  ...stateRef.current,
                  hero: { ...stateRef.current.hero, attack_cooldown: heroCooldownRef.current },
                  active_enemy: {
                    ...liveEnemy,
                    stance_state: 'active',
                    attack_cooldown: enemyCooldownRef.current,
                  },
                });
                triggerBanner('COUNTER-STANCE!', 'miss', 'HOLD FIRE OR USE SKILL!');
              } else {
                enemyArchetypeTimerRef.current = ENEMY_ARCHETYPE_TIMING.COUNTER_COOLDOWN_MS;
                commitState({
                  ...stateRef.current,
                  hero: { ...stateRef.current.hero, attack_cooldown: heroCooldownRef.current },
                  active_enemy: {
                    ...liveEnemy,
                    stance_state: 'idle',
                    attack_cooldown: enemyCooldownRef.current,
                  },
                });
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

          // Advance hero cooldown
          heroCooldownRef.current -= dt;
          if (heroCooldownRef.current <= 0) {
            chargeStartRef.current = 0;
            chargeReadyChimedRef.current = false;
            const synced = {
              ...stateRef.current,
              hero: { ...stateRef.current.hero, attack_cooldown: 0 },
              active_enemy: {
                ...stateRef.current.active_enemy,
                attack_cooldown: enemyCooldownRef.current,
              },
            };
            const result = resolveHeroTimeout(synced);
            commitState(result.nextState);
            processCombatEvents(result.events, result.nextState);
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
  }, [commitState, processCombatEvents, pushFloatingText, spawnNextEncounter, triggerBanner]);

  // --- Player actions -------------------------------------------------------
  const executeStrike = useCallback(({ isHeavy = false } = {}) => {
    if (isPausedRef.current) return;
    const cur = stateRef.current;
    if (!cur.hero.isInCombat || !cur.active_enemy) return;

    const liveCooldown = Math.max(0, heroCooldownRef.current);
    const stats = computeHeroStats(cur.hero);
    const isFollowup = Boolean(cur.followup_active);
    const effSpeed = getEffectiveAttackSpeed(stats.attack_speed, cur.attack_combo, isFollowup);
    const disruptionType = cur.disruption?.type || null;
    const tier = evaluateTiming(liveCooldown, effSpeed, cur.timing_center, {
      isFollowup,
      disruptionType,
    });

    const synced = {
      ...cur,
      hero: { ...cur.hero, attack_cooldown: liveCooldown },
      active_enemy: { ...cur.active_enemy, attack_cooldown: enemyCooldownRef.current },
    };

    const { nextState, events } = resolveHeroStrike(synced, { timingTier: tier, isHeavy });
    commitState(nextState);
    processCombatEvents(events, nextState);
  }, [commitState, processCombatEvents]);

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
      const effSpeed = getEffectiveAttackSpeed(stats.attack_speed, cur.attack_combo, false);
      const windows = getTimingWindows(effSpeed, cur.timing_center, {
        isFollowup: false,
        disruptionType: cur.disruption?.type || null,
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
      return;
    }

    const stats = computeHeroStats(cur.hero);
    const liveEnemyCd = Math.max(0, enemyCooldownRef.current);
    const totalEnemySpd = cur.active_enemy.current_max_cd
      || (cur.active_enemy.attack_speed + (cur.active_enemy.status?.slowed || 0));
    const windowMs = getParryWindowMs(stats, totalEnemySpd, Boolean(cur.parry_tight_active));
    const inWindow = liveEnemyCd > 0 && liveEnemyCd <= windowMs;

    const synced = {
      ...cur,
      hero: { ...cur.hero, attack_cooldown: heroCooldownRef.current },
      active_enemy: { ...cur.active_enemy, attack_cooldown: liveEnemyCd },
    };

    const { nextState, events } = resolveHeroParry(synced, { inWindow });
    commitState(nextState);
    processCombatEvents(events, nextState);
  }, [commitState, processCombatEvents]);

  const handleUseSkill = useCallback((skillId) => {
    const cur = stateRef.current;
    if (!cur.hero.isInCombat || !cur.active_enemy) return;

    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;

    const synced = {
      ...cur,
      hero: { ...cur.hero, attack_cooldown: heroCooldownRef.current },
      active_enemy: { ...cur.active_enemy, attack_cooldown: enemyCooldownRef.current },
    };

    const { nextState, events } = resolveHeroSkill(synced, skillId);
    if (events.length === 0) return;

    setSkillsOpen(false);
    commitState(nextState);
    processCombatEvents(events, nextState);
  }, [commitState, processCombatEvents]);

  const handleSelectEnchantment = useCallback((enchantmentId) => {
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    const nextState = selectHeroEnchantment(stateRef.current, enchantmentId);
    playEnchantmentSwapFeedback(enchantmentId);
    commitState(nextState);
    setEnchantmentOpen(false);
    saveGameState(nextState);
  }, [commitState]);

  const handleTravelToAct = useCallback((actId) => {
    unlockAudio();
    resetLowHpPulseCooldown();
    const nextState = enterAct(stateRef.current, actId);
    encounterDelayRef.current = 0;
    parryLockoutRef.current = 0;
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    disruptionRemainingRef.current = 0;
    burnAccumulatorRef.current = 0;
    setCityConfirmOpen(false);
    commitState(nextState);
  }, [commitState]);

  const handleRequestCityRetreat = useCallback(() => {
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    setSkillsOpen(false);
    setEnchantmentOpen(false);
    setCityConfirmOpen(true);
  }, []);

  const handleCancelCityRetreat = useCallback(() => {
    setCityConfirmOpen(false);
  }, []);

  const handleConfirmCityRetreat = useCallback(() => {
    parryLockoutRef.current = 0;
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    disruptionRemainingRef.current = 0;
    burnAccumulatorRef.current = 0;
    resetLowHpPulseCooldown();
    playRunOutcomeFeedback(RUN_OUTCOMES.RETREAT);
    setCityConfirmOpen(false);
    setSkillsOpen(false);
    setEnchantmentOpen(false);
    const nextState = retreatWithRunSummary(stateRef.current);
    commitState(nextState);
    saveGameState(nextState);
  }, [commitState]);

  const handleFinalizeReturnToCity = useCallback(() => {
    const nextState = returnToCity(stateRef.current);
    parryLockoutRef.current = 0;
    chargeStartRef.current = 0;
    chargeReadyChimedRef.current = false;
    disruptionRemainingRef.current = 0;
    burnAccumulatorRef.current = 0;
    resetLowHpPulseCooldown();
    setCityConfirmOpen(false);
    setSkillsOpen(false);
    setEnchantmentOpen(false);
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
    playUpgradeConfirmFeedback();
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
    if (updatedHero !== cur.hero) {
      playUpgradeConfirmFeedback();
    }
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
    const nextState = recordRunEquippedUpgrade({ ...cur, hero: updatedHero }, pendingLoot);
    playUpgradeConfirmFeedback();
    commitState(nextState);
    setPendingLoot(null);
    saveGameState(nextState);
  }, [commitState, pendingLoot]);

  const handleKeepLoot = useCallback(() => {
    setPendingLoot(null);
  }, []);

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

  // Optional desktop keyboard shortcuts (Space = Strike, C/Shift = Parry, 1-4 = Skills)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.repeat || isPausedRef.current) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleStrikePress();
      } else if (e.code === 'KeyC' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        e.preventDefault();
        handleCounter();
      } else if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3' || e.code === 'Digit4') {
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
  }, [handleCounter, handleStrikePress, handleStrikeRelease, handleUseSkill]);

  return {
    gameState,
    heroStats,
    effectiveAttackSpeed,
    parryWindowMs,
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
      isSkillsOpen,
      isCityConfirmOpen,
      showRunSummary,
      runSummary: gameState.lastRunSummary,
    },
    actions: {
      handleStrikePress,
      handleStrikeRelease,
      handleCounter,
      handleUseSkill,
      handleSelectEnchantment,
      handleTravelToAct,
      handleRequestCityRetreat,
      handleCancelCityRetreat,
      handleConfirmCityRetreat,
      handleFinalizeReturnToCity,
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
      setSkillsOpen,
    },
  };
}
