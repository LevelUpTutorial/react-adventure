/* Mobile thumb-zone combat dock.
 * Layout order:
 *   1. Mirrored Status Row + Split Clash Timing Bar
 *   2. Utility Row: [🔥 | ❄️ | ⚡] Enchantment Switcher · [City] · [✨ Skills {combo}x]
 *   3. Tall Primary Touch Action Row: [STRIKE] · [COUNTER]
 *   4. Bottom XP Progress Strip */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { STUN_RULES, isHardcoreMode } from '../data/constants.js';
import { COMBAT_ENCHANTMENT_LIST, getEnchantment, normalizeCombatEnchantment } from '../data/enchantments.js';
import { ARCHETYPE_FLURRY, ENEMY_ARCHETYPE_TIMING } from '../data/enemyArchetypes.js';
import {
  SKILL_BLOOD_PACT,
  SKILL_LIST,
  SKILL_NO_MERCY,
  SKILLS,
} from '../data/skills.js';
import {
  canActivateSkill,
  getComboEscalation,
  getEnemyChillCooldownMult,
  isEnemyFrostbit,
} from '../engine/combat.js';
import { getReadyPayoffElements } from '../engine/combatHud.js';
import ClashTimingBar from './ClashTimingBar.jsx';
import ShieldIcon from './ShieldIcon.jsx';

function restartElementAnimation(el) {
  if (!el) return;
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
}

export default function CombatControls({
  gameState,
  heroStats,
  effectiveAttackSpeed,
  parryWindowMs,
  precisionWindowMult = 1,
  heroCooldownRef,
  heroAttackSpeedRef,
  enemyCooldownRef,
  parryLockoutRef,
  chargeStartRef,
  skillActiveRefs = null,
  skillCooldownRefs = null,
  isPaused,
  comboMilestoneFx = null,
  onParryStateChange,
  onStrikePress,
  onStrikeRelease,
  onCounter,
  onSelectEnchantment,
  onOpenSkills,
  onReturnToCity,
  onPause,
}) {
  const strikeBtnRef = useRef(null);
  const strikeSubRef = useRef(null);
  const strikeChargeFillRef = useRef(null);
  const counterBtnRef = useRef(null);
  const counterSubRef = useRef(null);
  const skillsBtnRef = useRef(null);
  const skillsCdBarRef = useRef(null);
  const skillsCdTagRef = useRef(null);

  const enemy = gameState.active_enemy;
  const combo = Math.max(0, Math.floor(gameState.attack_combo || 0));
  const { damageBonusPct } = getComboEscalation(combo);
  const comboHeatTier = combo >= 25 ? 'blazing' : combo >= 10 ? 'hot' : combo >= 5 ? 'warm' : 'cool';
  const activeEnchantId = normalizeCombatEnchantment(gameState.hero.current_enchantment);
  const ench = getEnchantment(activeEnchantId);
  const bloodPactRemainingMs = gameState.skills?.active?.[SKILL_BLOOD_PACT] || 0;
  const noMercyRemainingMs = gameState.skills?.active?.[SKILL_NO_MERCY] || 0;
  const isBloodPactActive = bloodPactRemainingMs > 0;
  const isNoMercyActive = noMercyRemainingMs > 0;
  const hasAnySkillCooldown = SKILL_LIST.some(
    (s) => (gameState.skills?.cooldowns?.[s.id] || 0) > 0,
  );
  const readySkillsCount = SKILL_LIST.filter((s) => canActivateSkill(gameState, s.id)).length;
  const xpPct = Math.max(0, Math.min(100, (gameState.hero.xp / gameState.hero.xp_to_levelup) * 100));
  const isCombatActive = Boolean(gameState.hero.isInCombat && enemy && !isPaused);
  const isHeavyClass = heroStats.mechanicId === 'heavy_charge';
  const isFollowup = Boolean(gameState.followup_active);
  const isCounterStance = enemy?.stance_state === 'active';
  const disruptionType = gameState.disruption?.type || null;
  const enemyTotalSpeed = enemy
    ? (enemy.current_max_cd || (enemy.attack_speed + (enemy.status?.slowed || 0)))
    : 1200;
  const chillStacks = enemy?.status?.chillStacks || 0;
  const frostbitRemainingMs = enemy?.status?.frostbitRemainingMs || 0;
  const staticStacks = enemy?.status?.staticStacks || 0;
  const shockedRemainingMs = enemy?.status?.shockedRemainingMs || 0;
  const scorchedRemainingMs = enemy?.status?.scorchedRemainingMs || 0;
  const isFrostbit = isEnemyFrostbit(enemy);
  const isEnemySlowed = Boolean(enemy && (chillStacks > 0 || isFrostbit || (enemy.status?.slowed || 0) > 0));
  const readyPayoffElements = getReadyPayoffElements(enemy, activeEnchantId);
  const isParryTight = Boolean(gameState.parry_tight_active);
  const heroShield = Math.round(Math.max(0, gameState.hero.shield || 0));
  const heroBurnTicks = gameState.hero.burn_ticks || 0;
  const heroBurnStacks = heroBurnTicks > 0 ? Math.max(1, gameState.hero.burn_stacks || 1) : 0;
  const heroSlowPct = gameState.hero.status?.slowPct || 0;
  const enemyShield = enemy ? Math.ceil(Math.max(0, enemy.shield || 0)) : 0;
  const burnTicks = enemy?.burn_ticks || 0;
  const burnStacks = burnTicks > 0 ? Math.max(1, enemy?.burn_stacks || 1) : 0;
  const isStunImmune = Boolean(
    enemy && (
      (enemy.stun_immune_cycles || 0) > 0
      || (enemy.stun_count || 0) >= STUN_RULES.MAX_STUNS_PER_ENCOUNTER
    ),
  );
  const isFlurry = enemy?.archetype === ARCHETYPE_FLURRY;
  const flurryGapMs = Math.round(
    ENEMY_ARCHETYPE_TIMING.FLURRY_GAP_MS * getEnemyChillCooldownMult(chillStacks, isFrostbit),
  );

  // Smooth 60fps sweeping cooldown indicator on the [Skills] button without React re-renders
  useEffect(() => {
    const syncCooldownDom = () => {
      const cdMap = skillCooldownRefs?.current || gameState.skills?.cooldowns || {};
      let maxRatio = 0;
      let maxRemainingMs = 0;
      for (const s of SKILL_LIST) {
        const rem = Math.max(0, Number(cdMap[s.id]) || 0);
        if (rem > 0) {
          const total = SKILLS[s.id]?.cooldownMs || 1;
          const ratio = Math.max(0, Math.min(1, rem / total));
          if (ratio > maxRatio) maxRatio = ratio;
          if (rem > maxRemainingMs) maxRemainingMs = rem;
        }
      }

      if (skillsCdBarRef.current) {
        skillsCdBarRef.current.style.transform = `scaleX(${maxRatio})`;
        skillsCdBarRef.current.style.opacity = maxRatio > 0 ? '1' : '0';
      }
      if (skillsCdTagRef.current) {
        if (maxRemainingMs > 0) {
          skillsCdTagRef.current.textContent = `⏳${Math.max(0.1, maxRemainingMs / 1000).toFixed(1)}s`;
          skillsCdTagRef.current.style.opacity = '1';
        } else {
          skillsCdTagRef.current.textContent = '';
          skillsCdTagRef.current.style.opacity = '0';
        }
      }
    };

    syncCooldownDom();

    if (!hasAnySkillCooldown || !isCombatActive) {
      return undefined;
    }

    let rafId = null;
    const tick = () => {
      syncCooldownDom();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [gameState.skills?.cooldowns, hasAnySkillCooldown, isCombatActive, skillActiveRefs, skillCooldownRefs]);

  const milestoneId = comboMilestoneFx?.id || 0;
  useLayoutEffect(() => {
    if (milestoneId) {
      restartElementAnimation(skillsBtnRef.current);
    }
  }, [milestoneId]);

  const milestoneClass = comboMilestoneFx ? `skills-pop-m${comboMilestoneFx.milestone}` : '';

  const defaultStrikeHint = isCounterStance
    ? '⚠ HOLD FIRE! (REFLECTS)'
    : isHeavyClass
      ? 'Tap Zone · Hold = Heavy'
      : (isFollowup ? '⚡ TAP DOUBLE-BEAT!' : 'Gold Spawns Double-Beat');

  // Sync live zone highlight directly onto the Strike button DOM dataset (no React re-renders)
  const handleZoneChange = useCallback((zone) => {
    if (strikeBtnRef.current) {
      strikeBtnRef.current.dataset.zone = zone;
    }
  }, []);

  // Sync live Male Vanguard Hold-to-Charge progress onto Strike button DOM
  const handleChargeUpdate = useCallback((progress, active) => {
    if (strikeChargeFillRef.current) {
      strikeChargeFillRef.current.style.transform = `scaleX(${active ? progress : 0})`;
    }
    if (strikeBtnRef.current) {
      if (!active) {
        strikeBtnRef.current.dataset.charge = 'idle';
      } else {
        strikeBtnRef.current.dataset.charge = progress >= 1 ? 'ready' : 'charging';
      }
    }
    if (strikeSubRef.current) {
      if (!active) {
        strikeSubRef.current.textContent = defaultStrikeHint;
      } else if (progress >= 1) {
        strikeSubRef.current.textContent = '💥 RELEASE IN ZONE!';
      } else {
        strikeSubRef.current.textContent = '⚡ CHARGING HEAVY…';
      }
    }
  }, [defaultStrikeHint]);

  // Sync live Parry telegraph directly onto the Counter button DOM & enemy portrait (no React re-renders)
  const handleParryStateChange = useCallback((parryState) => {
    if (counterBtnRef.current) {
      counterBtnRef.current.dataset.parry = parryState;
    }
    if (counterSubRef.current) {
      if (parryState === 'ready') {
        counterSubRef.current.textContent = isParryTight ? 'TIGHT PARRY NOW!' : 'PARRY NOW!';
      } else if (parryState === 'locked') {
        counterSubRef.current.textContent = 'GUARD LOCKED';
      } else {
        counterSubRef.current.textContent = isHeavyClass ? 'Parry (+Shield)' : 'Parry on Flash';
      }
    }
    if (onParryStateChange) {
      onParryStateChange(parryState);
    }
  }, [isHeavyClass, isParryTight, onParryStateChange]);

  const handleStrikePointerDown = (e) => {
    e.preventDefault();
    if (e.currentTarget.setPointerCapture && e.pointerId !== undefined) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore pointer capture errors on synthetic events
      }
    }
    onStrikePress();
  };

  const handleStrikePointerUp = (e) => {
    e.preventDefault();
    onStrikeRelease();
  };

  const handleCounterPointerDown = (e) => {
    e.preventDefault();
    onCounter();
  };

  const skillsBtnClasses = [
    'btn-utility',
    'btn-skills',
    readySkillsCount > 0 ? 'is-ready' : '',
    isBloodPactActive || isNoMercyActive ? 'has-active-buff' : '',
    hasAnySkillCooldown ? 'has-cooldown' : '',
    `heat-${comboHeatTier}`,
    milestoneClass,
  ].filter(Boolean).join(' ');

  return (
    <div className="combat-dock" onContextMenu={(e) => e.preventDefault()}>
      {/* 1. Mirrored Status Badge Row + Split Clash Timing Bar */}
      <ClashTimingBar
        heroCooldownRef={heroCooldownRef}
        heroAttackSpeedRef={heroAttackSpeedRef}
        attackSpeed={effectiveAttackSpeed}
        timingCenter={gameState.timing_center}
        enchantmentId={activeEnchantId}
        precisionWindowMult={precisionWindowMult}
        isFollowup={isFollowup}
        disruptionType={disruptionType}
        isActive={isCombatActive}
        onZoneChange={handleZoneChange}
        chargeStartRef={chargeStartRef}
        onChargeUpdate={handleChargeUpdate}
        enemyCooldownRef={enemyCooldownRef}
        enemyTotalSpeed={enemyTotalSpeed}
        parryWindowMs={parryWindowMs}
        isParryTight={isParryTight}
        parryLockoutRef={parryLockoutRef}
        heroShield={heroShield}
        heroBloodPactRemainingMs={bloodPactRemainingMs}
        heroNoMercyRemainingMs={noMercyRemainingMs}
        heroBurnStacks={heroBurnStacks}
        heroBurnTicks={heroBurnTicks}
        heroSlowPct={heroSlowPct}
        isEnemySlowed={isEnemySlowed}
        enemyShield={enemyShield}
        burnTicks={burnTicks}
        burnStacks={burnStacks}
        scorchedRemainingMs={scorchedRemainingMs}
        chillStacks={chillStacks}
        frostbitRemainingMs={frostbitRemainingMs}
        staticStacks={staticStacks}
        shockedRemainingMs={shockedRemainingMs}
        stanceState={enemy?.stance_state || 'idle'}
        isHeavySlam={Boolean(enemy?.heavy_attack_next)}
        isCasterChanneling={Boolean(enemy?.casting)}
        isStunImmune={isStunImmune}
        isFlurry={isFlurry}
        flurryBeat={enemy?.flurry_beat || 0}
        flurryMaxBeats={enemy?.flurry_max_beats || 1}
        flurryGapMs={flurryGapMs}
        onParryStateChange={handleParryStateChange}
      />

      {/* 2. Utility Row directly below Clash Zone: Enchant Switcher · City · Skills {combo}x */}
      <div className="utility-row">
        <div
          className="enchant-quick-toggle"
          role="group"
          aria-label="Weapon enchantment quick-switch"
          style={{ '--ench-accent': ench.accent }}
        >
          {COMBAT_ENCHANTMENT_LIST.map((item) => {
            const isSelected = ench.id === item.id;
            const showPayoffPip = !isSelected && Boolean(readyPayoffElements[item.id]);
            return (
              <button
                key={item.id}
                type="button"
                className={`enchant-seg-btn is-${item.id.toLowerCase()} ${isSelected ? 'is-active' : ''}`}
                style={{ '--seg-accent': item.accent }}
                aria-pressed={isSelected}
                aria-label={`${item.label} enchantment — ${item.shortDesc}`}
                title={`${item.label}: ${item.shortDesc}`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  onSelectEnchantment(item.id);
                }}
                onClick={(e) => {
                  if (e.detail === 0) {
                    onSelectEnchantment(item.id);
                  }
                }}
                onContextMenu={(e) => e.preventDefault()}
              >
                <span className="enchant-seg-icon" aria-hidden="true">{item.icon}</span>
                {showPayoffPip && (
                  <span className="enchant-payoff-pip" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>

        {isHardcoreMode(gameState) ? (
          <button
            type="button"
            className="btn-utility btn-hardcore-pause"
            title="Pause combat (mid-run City retreat is disabled in Hardcore)"
            onClick={onPause}
          >
            <span aria-hidden="true">⏸</span>
            <span>Pause</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn-utility btn-city-retreat"
            title="Return to City (restores full HP, resets current Act gauntlet)"
            onClick={onReturnToCity}
          >
            <span aria-hidden="true">🏰</span>
            <span>City</span>
          </button>
        )}

        <button
          ref={skillsBtnRef}
          type="button"
          className={skillsBtnClasses}
          title={damageBonusPct > 0
            ? `Combo ${combo}x (+${damageBonusPct}% DMG) · Tap to open Combo Skills`
            : `Combo ${combo}x · Build 5x Combo for Tactical Surge or 15x for Stances`}
          onClick={onOpenSkills}
        >
          <span ref={skillsCdTagRef} className="skills-btn-cd-tag" aria-hidden="true" />
          {(isBloodPactActive || isNoMercyActive) && (
            <span className="skills-btn-pips" aria-hidden="true">
              {isBloodPactActive && <span className="skills-btn-pip is-blood" />}
              {isNoMercyActive && <span className="skills-btn-pip is-mercy" />}
            </span>
          )}
          <span className="btn-skills-label">✨ Skills</span>{' '}
          <span className="skills-combo-count">{combo}x</span>
          <span ref={skillsCdBarRef} className="skills-btn-cd-bar" aria-hidden="true" />
        </button>
      </div>

      {/* 3. Taller Primary Touch Action Row */}
      <div className="action-buttons-row">
        <button
          ref={strikeBtnRef}
          type="button"
          className={`btn-strike ${isFollowup ? 'is-followup' : ''} ${isCounterStance ? 'is-counter-stance' : ''}`}
          data-zone="idle"
          data-charge="idle"
          disabled={!isCombatActive}
          onPointerDown={handleStrikePointerDown}
          onPointerUp={handleStrikePointerUp}
          onPointerCancel={handleStrikePointerUp}
          onContextMenu={(e) => e.preventDefault()}
        >
          <span ref={strikeChargeFillRef} className="btn-strike-charge-fill" aria-hidden="true" />
          <span className="btn-strike-title">
            {isCounterStance ? '⚠ HOLD FIRE' : (isFollowup ? '⚡ FOLLOW-UP' : '⚔ STRIKE')}
          </span>
          <span ref={strikeSubRef} className="btn-strike-sub">
            {defaultStrikeHint}
          </span>
        </button>

        <button
          ref={counterBtnRef}
          type="button"
          className={`btn-counter ${isParryTight ? 'is-parry-tight' : ''}`}
          data-parry="idle"
          disabled={!isCombatActive}
          onPointerDown={handleCounterPointerDown}
          onContextMenu={(e) => e.preventDefault()}
        >
          <span className="btn-counter-title">
            <ShieldIcon className="btn-counter-shield-icon" variant="classic" />
            <span>COUNTER</span>
          </span>
          <span className={`parry-state-badge ${isParryTight ? 'is-tight' : 'is-normal'}`}>
            {isParryTight ? 'TIGHT' : 'NORMAL'}
          </span>
          <span ref={counterSubRef} className="btn-counter-sub">
            {isHeavyClass ? 'Parry (+Shield)' : 'Parry on Flash'}
          </span>
        </button>
      </div>

      {/* 4. Slim XP Progress Strip anchored at bottom */}
      <div className="xp-bar-track">
        <div className="xp-bar-fill" style={{ width: `${xpPct}%` }} />
        <span className="xp-bar-text">
          Lv {gameState.hero.level} · {Math.floor(gameState.hero.xp)} / {Math.ceil(gameState.hero.xp_to_levelup)} XP
        </span>
      </div>
    </div>
  );
}

CombatControls.propTypes = {
  gameState: PropTypes.object.isRequired,
  heroStats: PropTypes.object.isRequired,
  effectiveAttackSpeed: PropTypes.number.isRequired,
  parryWindowMs: PropTypes.number.isRequired,
  precisionWindowMult: PropTypes.number,
  heroCooldownRef: PropTypes.shape({ current: PropTypes.number }).isRequired,
  heroAttackSpeedRef: PropTypes.shape({ current: PropTypes.number }),
  enemyCooldownRef: PropTypes.shape({ current: PropTypes.number }).isRequired,
  parryLockoutRef: PropTypes.shape({ current: PropTypes.number }),
  chargeStartRef: PropTypes.shape({ current: PropTypes.number }),
  skillActiveRefs: PropTypes.shape({ current: PropTypes.object }),
  skillCooldownRefs: PropTypes.shape({ current: PropTypes.object }),
  isPaused: PropTypes.bool.isRequired,
  comboMilestoneFx: PropTypes.shape({
    id: PropTypes.number.isRequired,
    milestone: PropTypes.number.isRequired,
  }),
  onParryStateChange: PropTypes.func,
  onStrikePress: PropTypes.func.isRequired,
  onStrikeRelease: PropTypes.func.isRequired,
  onCounter: PropTypes.func.isRequired,
  onSelectEnchantment: PropTypes.func.isRequired,
  onOpenSkills: PropTypes.func.isRequired,
  onReturnToCity: PropTypes.func.isRequired,
  onPause: PropTypes.func,
};
