/* Split 60/120fps Center-Converging Clash Bar with Mirrored Center-Anchored Status Row.
 * Left bar (STRIKE) flows left-to-right toward the center clash reticle.
 * Right bar (PARRY) flows right-to-left toward the center clash reticle.
 * Mirrored status row sits directly above the clash bar:
 *   - Hero (left half): right-aligned toward center ([Slow] [Burn] [Armor])
 *   - Enemy (right half): left-aligned from center ([Armor] [Burn] [Slow]) */
import { useEffect, useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import { TIMING } from '../data/constants.js';
import { getTimingWindows } from '../engine/combat.js';
import { buildMirroredStatusBadges } from '../engine/combatHud.js';
import ShieldIcon from './ShieldIcon.jsx';

export default function ClashTimingBar({
  heroCooldownRef,
  heroAttackSpeedRef,
  attackSpeed,
  timingCenter,
  enchantmentId = null,
  precisionWindowMult = 1,
  isFollowup,
  disruptionType,
  isActive,
  onZoneChange,
  chargeStartRef,
  onChargeUpdate,
  enemyCooldownRef,
  enemyTotalSpeed,
  parryWindowMs,
  isParryTight = false,
  parryLockoutRef,
  heroShield = 0,
  heroBloodPactRemainingMs = 0,
  heroNoMercyRemainingMs = 0,
  heroBurnStacks = 0,
  heroBurnTicks = 0,
  heroSlowPct = 0,
  isEnemySlowed = false,
  enemyShield = 0,
  burnTicks = 0,
  burnStacks = 0,
  scorchedRemainingMs = 0,
  chillStacks = 0,
  frostbitRemainingMs = 0,
  staticStacks = 0,
  shockedRemainingMs = 0,
  stanceState = 'idle',
  isHeavySlam = false,
  isCasterChanneling = false,
  isStunImmune = false,
  isFlurry = false,
  flurryBeat = 0,
  flurryMaxBeats = 1,
  flurryGapMs = 540,
  onParryStateChange,
}) {
  const barRef = useRef(null);
  const strikeLaneRef = useRef(null);
  const strikeMarkerRef = useRef(null);
  const parryLaneRef = useRef(null);
  const parryMarkerRef = useRef(null);
  const flurryEcho1Ref = useRef(null);
  const flurryEcho2Ref = useRef(null);
  const reticleRef = useRef(null);
  const lastZoneRef = useRef('idle');
  const lastParryRef = useRef('idle');
  const wasChargingRef = useRef(false);

  const windows = useMemo(
    () => getTimingWindows(attackSpeed, timingCenter, {
      isFollowup,
      disruptionType,
      enchantmentId,
      precisionWindowMult,
    }),
    [attackSpeed, disruptionType, enchantmentId, isFollowup, precisionWindowMult, timingCenter],
  );

  /* Hero cooldown counts down from attackSpeed -> 0.
   * Progress p = 1 - cd / attackSpeed always flows 0.0 (far left) -> 1.0 (center clash point)
   * across normal taps, heavy holds, Double-Beat follow-ups, and Caster hexes. */
  const goodWidthPct = attackSpeed > 0
    ? ((windows.goodMax - windows.goodMin) / attackSpeed) * 100
    : 0;
  const perfectWidthPct = attackSpeed > 0
    ? ((windows.perfectMax - windows.perfectMin) / attackSpeed) * 100
    : 0;

  const goodLeftPct = attackSpeed > 0
    ? Math.max(0, (1 - windows.goodMax / attackSpeed) * 100)
    : 0;
  const perfectLeftPct = attackSpeed > 0
    ? Math.max(0, (1 - windows.perfectMax / attackSpeed) * 100)
    : 0;

  /* Enemy cooldown counts down from enemyTotalSpeed -> 0.
   * Progress q = 1 - enemyCd / enemyTotalSpeed flows 0.0 (far right) -> 1.0 (center clash point).
   * The Parry window (0 < enemyCd <= parryWindowMs) sits flush against the center clash node. */
  const parryWidthPct = enemyTotalSpeed > 0
    ? Math.min(65, Math.max(8, (parryWindowMs / enemyTotalSpeed) * 100))
    : 22;

  const flurryRemaining = isFlurry ? Math.max(1, flurryMaxBeats - flurryBeat) : 1;
  const isCounterActive = stanceState === 'active';
  const isCounterWarn = stanceState === 'warn';
  const isFrostbit = frostbitRemainingMs > 0;

  const { heroBadges, enemyBadges } = useMemo(
    () => buildMirroredStatusBadges({
      heroShield,
      heroBloodPactRemainingMs,
      heroNoMercyRemainingMs,
      heroBurnStacks,
      heroBurnTicks,
      heroSlowPct,
      heroDisruption: disruptionType,
      enemyShield,
      enemyBurnStacks: burnStacks,
      enemyBurnTicks: burnTicks,
      enemyScorchedRemainingMs: scorchedRemainingMs,
      enemyChillStacks: chillStacks,
      enemyIsSlowed: isEnemySlowed,
      enemyFrostbitRemainingMs: frostbitRemainingMs,
      enemyStaticStacks: staticStacks,
      enemyShockedRemainingMs: shockedRemainingMs,
      enemyStanceState: stanceState,
      enemyIsFlurry: isFlurry,
      enemyFlurryRemaining: flurryRemaining,
      enemyFlurryMaxBeats: flurryMaxBeats,
      enemyIsStunImmune: isStunImmune,
    }),
    [
      heroShield,
      heroBloodPactRemainingMs,
      heroNoMercyRemainingMs,
      heroBurnStacks,
      heroBurnTicks,
      heroSlowPct,
      disruptionType,
      enemyShield,
      burnStacks,
      burnTicks,
      scorchedRemainingMs,
      chillStacks,
      isEnemySlowed,
      frostbitRemainingMs,
      staticStacks,
      shockedRemainingMs,
      stanceState,
      isFlurry,
      flurryRemaining,
      flurryMaxBeats,
      isStunImmune,
    ],
  );

  useEffect(() => {
    let rafId = null;

    const syncReticle = (zone, parryState) => {
      if (!reticleRef.current) return;
      const strikeHot = zone === 'perfect' || zone === 'good';
      const parryHot = parryState === 'ready';
      let clashState = 'idle';
      if (strikeHot && parryHot) clashState = 'both';
      else if (parryHot) clashState = 'parry';
      else if (zone === 'perfect') clashState = 'perfect';
      else if (zone === 'good') clashState = 'good';
      reticleRef.current.dataset.clash = clashState;
    };

    const update = (now) => {
      // 1. Hero Strike lane (always 0.0 left -> 1.0 center)
      const liveAttackSpeed = heroAttackSpeedRef?.current || attackSpeed;
      const heroCd = Math.max(0, Math.min(heroCooldownRef.current || 0, liveAttackSpeed));
      const heroProgress = liveAttackSpeed > 0 ? 1 - heroCd / liveAttackSpeed : 0;
      const strikePct = heroProgress * 100;

      if (strikeMarkerRef.current) {
        strikeMarkerRef.current.style.left = `${strikePct}%`;
      }

      let zone = 'idle';
      if (isActive) {
        if (heroCd >= windows.perfectMin && heroCd <= windows.perfectMax) {
          zone = 'perfect';
        } else if (heroCd >= windows.goodMin && heroCd <= windows.goodMax) {
          zone = 'good';
        }
      }

      if (zone !== lastZoneRef.current) {
        lastZoneRef.current = zone;
        if (strikeLaneRef.current) {
          strikeLaneRef.current.dataset.zone = zone;
        }
        if (onZoneChange) {
          onZoneChange(zone);
        }
        syncReticle(zone, lastParryRef.current);
      }

      // 2. Male Vanguard Hold-to-Charge progress
      if (onChargeUpdate && chargeStartRef) {
        const start = chargeStartRef.current || 0;
        if (start > 0 && isActive) {
          wasChargingRef.current = true;
          const progress = Math.min(1, Math.max(0, (now - start) / TIMING.HEAVY_CHARGE_MS));
          onChargeUpdate(progress, true);
        } else if (wasChargingRef.current) {
          wasChargingRef.current = false;
          onChargeUpdate(0, false);
        }
      }

      // 3. Enemy Parry lane (0.0 far right -> 1.0 center) + Flurry multi-pulse formation
      const enemyCd = Math.max(0, Math.min(enemyCooldownRef.current || 0, enemyTotalSpeed));
      const parryMarkerLeftPct = enemyTotalSpeed > 0 ? (enemyCd / enemyTotalSpeed) * 100 : 100;

      if (parryMarkerRef.current) {
        parryMarkerRef.current.style.left = `${parryMarkerLeftPct}%`;
      }

      const gapPct = enemyTotalSpeed > 0
        ? Math.max(18, Math.min(28, (flurryGapMs / enemyTotalSpeed) * 100))
        : 22;
      const echoRefs = [flurryEcho1Ref.current, flurryEcho2Ref.current];
      for (let i = 0; i < echoRefs.length; i += 1) {
        const el = echoRefs[i];
        if (!el) continue;
        const beatOffset = i + 1;
        if (isFlurry && beatOffset < flurryRemaining) {
          const echoPct = parryMarkerLeftPct + beatOffset * gapPct;
          if (echoPct <= 104) {
            el.style.left = `${echoPct}%`;
            el.style.opacity = beatOffset === 1 ? '0.92' : '0.78';
          } else {
            el.style.opacity = '0';
          }
        } else {
          el.style.opacity = '0';
        }
      }

      let parryState = 'idle';
      if (isActive) {
        if ((parryLockoutRef?.current || 0) > 0) {
          parryState = 'locked';
        } else if (enemyCd > 0 && enemyCd <= parryWindowMs) {
          parryState = 'ready';
        }
      }

      if (parryState !== lastParryRef.current) {
        lastParryRef.current = parryState;
        if (parryLaneRef.current) {
          parryLaneRef.current.dataset.parry = parryState;
        }
        if (onParryStateChange) {
          onParryStateChange(parryState);
        }
        syncReticle(lastZoneRef.current, parryState);
      }

      rafId = requestAnimationFrame(update);
    };

    rafId = requestAnimationFrame(update);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (lastParryRef.current !== 'idle') {
        lastParryRef.current = 'idle';
        if (onParryStateChange) onParryStateChange('idle');
      }
      if (lastZoneRef.current !== 'idle') {
        lastZoneRef.current = 'idle';
        if (onZoneChange) onZoneChange('idle');
      }
    };
  }, [
    attackSpeed,
    chargeStartRef,
    enemyCooldownRef,
    enemyTotalSpeed,
    flurryGapMs,
    flurryRemaining,
    heroAttackSpeedRef,
    heroCooldownRef,
    isActive,
    isFlurry,
    onChargeUpdate,
    onParryStateChange,
    onZoneChange,
    parryLockoutRef,
    parryWindowMs,
    windows,
  ]);

  let strikeLaneLabel = 'STRIKE';
  if (isCounterActive) {
    strikeLaneLabel = '👁 HOLD FIRE';
  } else if (isCounterWarn) {
    strikeLaneLabel = '👁 STANCE…';
  }

  let parrySpecialLabel = '';
  let parryLabelStateClass = isParryTight ? 'is-tight' : '';
  if (isCasterChanneling) {
    parrySpecialLabel = isStunImmune ? '🔮 HEX · IMMUNE' : '🔮 HEX · ⚡ STUN';
    parryLabelStateClass = 'is-hex';
  } else if (isHeavySlam) {
    parrySpecialLabel = isStunImmune ? '💥 HEAVY · PARRY' : '💥 HEAVY · ⚡ STUN';
    parryLabelStateClass = 'is-heavy';
  }

  const barClasses = [
    'clash-bar',
    isFollowup ? 'is-followup' : '',
    disruptionType ? 'is-disrupted' : '',
    isEnemySlowed || chillStacks > 0 ? 'is-enemy-slowed' : '',
    isFrostbit ? 'is-enemy-frostbit' : '',
    isParryTight ? 'is-parry-tight' : '',
    isCounterActive ? 'is-counter-stance' : '',
    isCounterWarn ? 'is-counter-warn' : '',
    isHeavySlam ? 'is-heavy-slam' : '',
    isCasterChanneling ? 'is-caster-channel' : '',
    isFlurry ? 'is-flurry' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className="clash-bar-wrap">
      {/* Mirrored Two-Half Status Badge Row anchored to the center axis */}
      <div className="clash-status-rail" aria-label="Active combat statuses">
        <div className="clash-status-half is-hero" aria-label="Hero statuses">
          {heroBadges.map((badge) => (
            <span
              key={badge.id}
              className={`clash-chip ${badge.variant}`}
              title={badge.title}
            >
              {badge.hasShieldIcon && (
                <ShieldIcon className="clash-chip-shield-icon" variant="blue" />
              )}
              <span className="clash-chip-text">{badge.text}</span>
            </span>
          ))}
        </div>

        <div className="clash-status-half is-enemy" aria-label="Enemy statuses">
          {enemyBadges.map((badge) => (
            <span
              key={badge.id}
              className={`clash-chip ${badge.variant}`}
              title={badge.title}
            >
              {badge.hasShieldIcon && (
                <ShieldIcon className="clash-chip-shield-icon" variant="blue" />
              )}
              <span className="clash-chip-text">{badge.text}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Split Rounded-Corner Clash Zone Bars + Center Crosshair Reticle */}
      <div
        ref={barRef}
        className={barClasses}
        role="group"
        aria-label="Combat timing clash bar"
      >
        {/* Left Bar: Hero STRIKE (Left -> Center, Cyan/Blue Glow) */}
        <div
          ref={strikeLaneRef}
          className="clash-lane clash-lane-strike"
          data-zone="idle"
        >
          <div
            className="clash-zone-good"
            style={{ left: `${goodLeftPct}%`, width: `${goodWidthPct}%` }}
          />
          <div
            className="clash-zone-perfect"
            style={{ left: `${perfectLeftPct}%`, width: `${perfectWidthPct}%` }}
          />
          {isCounterActive && (
            <div className="clash-counter-sheen" aria-hidden="true" />
          )}
          <div ref={strikeMarkerRef} className="clash-marker clash-marker-strike">
            <span className="clash-marker-trail" aria-hidden="true" />
            <span className="clash-marker-beam" aria-hidden="true" />
            <span className="clash-marker-orb" aria-hidden="true" />
          </div>
          <span className={`clash-lane-label clash-label-left ${isCounterActive ? 'is-counter-active' : ''}`}>
            {strikeLaneLabel}
          </span>
        </div>

        {/* Right Bar: Enemy PARRY (Right -> Center, Amber/Orange Glow) */}
        <div
          ref={parryLaneRef}
          className="clash-lane clash-lane-parry"
          data-parry="idle"
        >
          {/* Violet crackling sweep across PARRY lane during Caster Hex channel */}
          {isCasterChanneling && (
            <div className="clash-hex-sweep" aria-hidden="true" />
          )}

          <div
            className="clash-zone-parry"
            style={{ width: `${parryWidthPct}%` }}
          >
            <span className="clash-zone-parry-core" aria-hidden="true" />
          </div>

          {/* Trailing Flurry Pulses (beats 2 & 3 marching in formation behind lead pulse) */}
          <div ref={flurryEcho1Ref} className="clash-marker clash-marker-parry clash-marker-flurry-echo" aria-hidden="true">
            <span className="clash-marker-trail" />
            <span className="clash-marker-beam" />
            <span className="clash-marker-orb" />
          </div>
          <div ref={flurryEcho2Ref} className="clash-marker clash-marker-parry clash-marker-flurry-echo" aria-hidden="true">
            <span className="clash-marker-trail" />
            <span className="clash-marker-beam" />
            <span className="clash-marker-orb" />
          </div>

          {/* Primary Enemy Attack / Heavy Slam Pulse */}
          <div ref={parryMarkerRef} className={`clash-marker clash-marker-parry ${isHeavySlam ? 'is-heavy-orb' : ''}`}>
            <span className="clash-marker-trail" aria-hidden="true" />
            <span className="clash-marker-beam" aria-hidden="true" />
            <span className="clash-marker-orb" aria-hidden="true" />
          </div>

          <span className={`clash-lane-label clash-label-right ${parryLabelStateClass}`}>
            {parrySpecialLabel || (
              <>
                <span className="clash-parry-word">PARRY</span>
                <span className={`clash-parry-mode ${isParryTight ? 'is-tight' : 'is-normal'}`}>
                  {isParryTight ? 'TIGHT' : 'NORMAL'}
                </span>
              </>
            )}
          </span>
        </div>

        {/* Center Clash / Impact Crosshair Reticle over the tight center gap */}
        <div
          ref={reticleRef}
          className="clash-reticle"
          data-clash="idle"
          aria-hidden="true"
        >
          <svg viewBox="0 0 40 40" className="clash-reticle-svg">
            <circle cx="20" cy="20" r="12.5" className="reticle-ring" />
            <circle cx="20" cy="20" r="3.2" className="reticle-dot" />
            <line x1="20" y1="2" x2="20" y2="13" className="reticle-tick" />
            <line x1="20" y1="27" x2="20" y2="38" className="reticle-tick" />
            <line x1="2" y1="20" x2="13" y2="20" className="reticle-tick" />
            <line x1="27" y1="20" x2="38" y2="20" className="reticle-tick" />
          </svg>
        </div>
      </div>
    </div>
  );
}

ClashTimingBar.propTypes = {
  heroCooldownRef: PropTypes.shape({ current: PropTypes.number }).isRequired,
  heroAttackSpeedRef: PropTypes.shape({ current: PropTypes.number }),
  attackSpeed: PropTypes.number.isRequired,
  timingCenter: PropTypes.number,
  enchantmentId: PropTypes.string,
  precisionWindowMult: PropTypes.number,
  isFollowup: PropTypes.bool,
  disruptionType: PropTypes.string,
  isActive: PropTypes.bool.isRequired,
  onZoneChange: PropTypes.func,
  chargeStartRef: PropTypes.shape({ current: PropTypes.number }),
  onChargeUpdate: PropTypes.func,
  enemyCooldownRef: PropTypes.shape({ current: PropTypes.number }).isRequired,
  enemyTotalSpeed: PropTypes.number.isRequired,
  parryWindowMs: PropTypes.number.isRequired,
  isParryTight: PropTypes.bool,
  parryLockoutRef: PropTypes.shape({ current: PropTypes.number }),
  heroShield: PropTypes.number,
  heroBloodPactRemainingMs: PropTypes.number,
  heroNoMercyRemainingMs: PropTypes.number,
  heroBurnStacks: PropTypes.number,
  heroBurnTicks: PropTypes.number,
  heroSlowPct: PropTypes.number,
  isEnemySlowed: PropTypes.bool,
  enemyShield: PropTypes.number,
  burnTicks: PropTypes.number,
  burnStacks: PropTypes.number,
  scorchedRemainingMs: PropTypes.number,
  chillStacks: PropTypes.number,
  frostbitRemainingMs: PropTypes.number,
  staticStacks: PropTypes.number,
  shockedRemainingMs: PropTypes.number,
  stanceState: PropTypes.string,
  isHeavySlam: PropTypes.bool,
  isCasterChanneling: PropTypes.bool,
  isStunImmune: PropTypes.bool,
  isFlurry: PropTypes.bool,
  flurryBeat: PropTypes.number,
  flurryMaxBeats: PropTypes.number,
  flurryGapMs: PropTypes.number,
  onParryStateChange: PropTypes.func,
};
