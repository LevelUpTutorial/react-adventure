/* Mobile thumb-zone combat dock.
 * Supports zero-latency taps AND pointer-captured Hold-to-Charge Heavy Strikes
 * without triggering mobile browser text selection or context menus. */
import { useCallback, useRef } from 'react';
import PropTypes from 'prop-types';
import { getEnchantment } from '../data/enchantments.js';
import { SKILL_LIST } from '../data/skills.js';
import { getComboEscalation } from '../engine/combat.js';
import TimingBar from './TimingBar.jsx';

export default function CombatControls({
  gameState,
  heroStats,
  effectiveAttackSpeed,
  parryWindowMs,
  heroCooldownRef,
  enemyCooldownRef,
  parryLockoutRef,
  chargeStartRef,
  isPaused,
  onStrikePress,
  onStrikeRelease,
  onCounter,
  onOpenEnchantments,
  onOpenSkills,
  onReturnToCity,
}) {
  const strikeBtnRef = useRef(null);
  const strikeSubRef = useRef(null);
  const strikeChargeFillRef = useRef(null);
  const counterBtnRef = useRef(null);
  const counterSubRef = useRef(null);

  const ench = getEnchantment(gameState.hero.current_enchantment);
  const escalation = getComboEscalation(gameState.attack_combo);
  const readySkillsCount = SKILL_LIST.filter((s) => gameState.attack_combo >= s.comboCost).length;
  const xpPct = Math.max(0, Math.min(100, (gameState.hero.xp / gameState.hero.xp_to_levelup) * 100));
  const isCombatActive = Boolean(gameState.hero.isInCombat && gameState.active_enemy && !isPaused);
  const isHeavyClass = heroStats.mechanicId === 'heavy_charge';
  const isFollowup = Boolean(gameState.followup_active);
  const isCounterStance = gameState.active_enemy?.stance_state === 'active';
  const disruptionType = gameState.disruption?.type || null;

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

  // Sync live Parry telegraph directly onto the Counter button DOM dataset (no React re-renders)
  const handleParryStateChange = useCallback((parryState) => {
    if (counterBtnRef.current) {
      counterBtnRef.current.dataset.parry = parryState;
    }
    if (counterSubRef.current) {
      if (parryState === 'ready') {
        counterSubRef.current.textContent = 'PARRY NOW!';
      } else if (parryState === 'locked') {
        counterSubRef.current.textContent = 'GUARD LOCKED';
      } else {
        counterSubRef.current.textContent = isHeavyClass ? 'Parry (+Shield)' : 'Parry on Flash';
      }
    }
  }, [isHeavyClass]);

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

  return (
    <div className="combat-dock" onContextMenu={(e) => e.preventDefault()}>
      {/* Live Timing Gauge right above the thumb buttons */}
      <TimingBar
        heroCooldownRef={heroCooldownRef}
        attackSpeed={effectiveAttackSpeed}
        timingCenter={gameState.timing_center}
        isFollowup={isFollowup}
        disruptionType={disruptionType}
        speedMultiplier={escalation.speedMultiplier}
        isActive={isCombatActive}
        onZoneChange={handleZoneChange}
        chargeStartRef={chargeStartRef}
        onChargeUpdate={handleChargeUpdate}
        enemyCooldownRef={enemyCooldownRef}
        parryWindowMs={parryWindowMs}
        parryLockoutRef={parryLockoutRef}
        onParryStateChange={handleParryStateChange}
      />

      {/* Primary Touch Action Row */}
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
          className="btn-counter"
          data-parry="idle"
          disabled={!isCombatActive}
          onPointerDown={handleCounterPointerDown}
          onContextMenu={(e) => e.preventDefault()}
        >
          <span className="btn-counter-title">🛡 COUNTER</span>
          <span ref={counterSubRef} className="btn-counter-sub">
            {isHeavyClass ? 'Parry (+Shield)' : 'Parry on Flash'}
          </span>
        </button>
      </div>

      {/* Secondary Utility Row */}
      <div className="utility-row">
        <button
          type="button"
          className="btn-utility btn-enchant"
          style={{ '--ench-accent': ench.accent }}
          onClick={onOpenEnchantments}
        >
          <span className="ench-dot" />
          <span>Enchant: <strong>{ench.label}</strong></span>
        </button>

        <button
          type="button"
          className={`btn-utility btn-skills ${readySkillsCount > 0 ? 'is-ready' : ''}`}
          onClick={onOpenSkills}
        >
          <span>✨ Skills</span>
          {readySkillsCount > 0 ? (
            <span className="skills-ready-pip">{readySkillsCount}</span>
          ) : (
            <span className="skills-cost-hint">5x+</span>
          )}
        </button>

        <button
          type="button"
          className="btn-utility btn-city-retreat"
          title="Return to City (restores full HP, resets current Act gauntlet)"
          onClick={onReturnToCity}
        >
          🏰 City
        </button>
      </div>

      {/* Slim XP Progress Strip */}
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
  heroCooldownRef: PropTypes.shape({ current: PropTypes.number }).isRequired,
  enemyCooldownRef: PropTypes.shape({ current: PropTypes.number }).isRequired,
  parryLockoutRef: PropTypes.shape({ current: PropTypes.number }),
  chargeStartRef: PropTypes.shape({ current: PropTypes.number }),
  isPaused: PropTypes.bool.isRequired,
  onStrikePress: PropTypes.func.isRequired,
  onStrikeRelease: PropTypes.func.isRequired,
  onCounter: PropTypes.func.isRequired,
  onOpenEnchantments: PropTypes.func.isRequired,
  onOpenSkills: PropTypes.func.isRequired,
  onReturnToCity: PropTypes.func.isRequired,
};
