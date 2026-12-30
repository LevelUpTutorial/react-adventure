/* Hero Stats allocation panel for the tabbed Character Dialog:
 * - Level, Unspent Points, +1/+5/+10 step toggle with press-and-hold auto-repeat, Respec All (1 ↻)
 * - Committed vs. Draft floor (disables '-' at committed counts)
 * - Live Basic-Attack Avg Hit & Est. DPS summary + per-stat inline deltas + ★ optimal DPS highlight */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import {
  MAX_LEVEL,
  UPGRADE_LIMITS,
  UPGRADE_DAMAGE,
  UPGRADE_MAX_HEALTH,
  UPGRADE_CRIT_CHANCE,
  UPGRADE_CRIT_DAMAGE,
  UPGRADE_EVADE_CHANCE,
  UPGRADE_ATTACK_SPEED,
} from '../data/constants.js';
import {
  computeOffensiveDpsPreviews,
  formatDpsPctDelta,
  formatDpsSummaryValue,
  formatHitDelta,
} from '../engine/dpsPreview.js';

const STEP_OPTIONS = [1, 5, 10];
const REPEAT_INITIAL_DELAY_MS = 320;
const REPEAT_INTERVAL_MS = 95;

const STAT_ROWS = [
  { label: 'Attack', key: 'attack', suffix: '', upgradeKey: UPGRADE_DAMAGE, isOffensive: true },
  { label: 'Max Health', key: 'health_full', suffix: '', upgradeKey: UPGRADE_MAX_HEALTH, isOffensive: false },
  { label: 'Crit Chance', key: 'crit_chance', suffix: '%', upgradeKey: UPGRADE_CRIT_CHANCE, isOffensive: true },
  { label: 'Crit Damage', key: 'crit_damage', suffix: '%', upgradeKey: UPGRADE_CRIT_DAMAGE, isOffensive: true },
  { label: 'Parry Agility', key: 'evade_chance', suffix: '%', upgradeKey: UPGRADE_EVADE_CHANCE, isOffensive: false },
  { label: 'Cooldown', key: 'attack_speed', suffix: 'ms', upgradeKey: UPGRADE_ATTACK_SPEED, isOffensive: true },
];

export default function ListHeroStats({
  hero,
  heroStats,
  committedCounts = null,
  stepSize = 1,
  onStepSizeChange = null,
  respecPoints = 0,
  totalAllocated = 0,
  onRequestRespecAll = null,
  onUpgrade,
  onRefund,
  showButtons = false,
  showDerivedFooter = true,
}) {
  const holdDelayRef = useRef(null);
  const holdIntervalRef = useRef(null);
  const liveCallbacksRef = useRef({ onUpgrade, onRefund });
  liveCallbacksRef.current = { onUpgrade, onRefund };

  const stopAutoRepeat = useCallback(() => {
    if (holdDelayRef.current) {
      clearTimeout(holdDelayRef.current);
      holdDelayRef.current = null;
    }
    if (holdIntervalRef.current) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    window.addEventListener('pointerup', stopAutoRepeat);
    window.addEventListener('pointercancel', stopAutoRepeat);
    window.addEventListener('blur', stopAutoRepeat);
    return () => {
      stopAutoRepeat();
      window.removeEventListener('pointerup', stopAutoRepeat);
      window.removeEventListener('pointercancel', stopAutoRepeat);
      window.removeEventListener('blur', stopAutoRepeat);
    };
  }, [stopAutoRepeat]);

  const startAutoRepeat = useCallback((kind, upgradeKey) => {
    stopAutoRepeat();
    const invoke = () => {
      const fn = kind === 'plus' ? liveCallbacksRef.current.onUpgrade : liveCallbacksRef.current.onRefund;
      if (fn) fn(upgradeKey);
    };
    invoke();
    holdDelayRef.current = setTimeout(() => {
      holdDelayRef.current = null;
      holdIntervalRef.current = setInterval(invoke, REPEAT_INTERVAL_MS);
    }, REPEAT_INITIAL_DELAY_MS);
  }, [stopAutoRepeat]);

  const dpsPreview = useMemo(
    () => (hero ? computeOffensiveDpsPreviews(hero, stepSize) : null),
    [hero, stepSize],
  );

  if (!hero || !heroStats || !dpsPreview) return null;

  const canRespecAll = respecPoints > 0 && totalAllocated > 0;

  return (
    <div className="stats-panel">
      {/* Top Bar: Level + Unspent Points */}
      <div className="stats-summary-bar">
        <span>
          <strong>Level {hero.level}</strong>
          {hero.level >= MAX_LEVEL ? ' (MAX)' : ''}
        </span>
        <span className={`unspent-pill ${hero.unspent_points > 0 ? 'has-points' : ''}`}>
          Unspent Points: <strong>{hero.unspent_points}</strong>
        </span>
      </div>

      {/* Controls Row: Step-Size Toggle (+1 | +5 | +10) & Respec All (1 ↻) */}
      {showButtons && (
        <div className="stats-controls-row">
          <div className="stat-step-toggle" role="group" aria-label="Allocation step size">
            {STEP_OPTIONS.map((opt) => {
              const isSelected = stepSize === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  className={`step-size-btn ${isSelected ? 'is-active' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => onStepSizeChange && onStepSizeChange(opt)}
                >
                  +{opt}
                </button>
              );
            })}
          </div>

          {onRequestRespecAll && (
            <button
              type="button"
              className="btn-respec-all"
              disabled={!canRespecAll}
              onClick={onRequestRespecAll}
              title={canRespecAll
                ? 'Spend 1 Respec Point to refund all allocated stat points'
                : (respecPoints <= 0
                  ? 'Earn 1 Respec Point per run by reaching 50x Combo'
                  : 'No stat points allocated to reset')}
            >
              Respec All (1 ↻)
            </button>
          )}
        </div>
      )}

      {/* Live Basic-Attack DPS & Hit Summary */}
      <div className="dps-summary-strip" aria-live="polite">
        <span className="dps-summary-line">
          Avg Hit: <strong>{formatDpsSummaryValue(dpsPreview.avgHit)}</strong>
          <span className="dps-summary-sep" aria-hidden="true">·</span>
          Est. DPS: <strong>{formatDpsSummaryValue(dpsPreview.dps)}</strong>
        </span>
        <span className="dps-summary-note">Basic attacks · ★ best +DPS%/pt</span>
      </div>

      {/* 6 Stat Rows */}
      <div className="stats-list">
        {STAT_ROWS.map((stat) => {
          const count = hero.upgradeCounts?.[stat.upgradeKey] || 0;
          const limit = UPGRADE_LIMITS[stat.upgradeKey];
          const committedFloor = committedCounts ? Math.max(0, committedCounts[stat.upgradeKey] || 0) : 0;
          const value = Math.round((heroStats[stat.key] || 0) * 100) / 100;
          const critOverflow = stat.key === 'crit_chance' ? (heroStats.crit_overflow || 0) : 0;
          const critOverflowDmg = stat.key === 'crit_damage' ? (heroStats.crit_overflow_damage || 0) : 0;
          const canRefund = count > committedFloor;
          const canUpgrade = (hero.unspent_points || 0) > 0 && count < limit;

          const preview = stat.isOffensive ? dpsPreview.byStatKey[stat.upgradeKey] : null;
          const isBestDps = Boolean(preview?.isBestDps);

          let previewSubtext = null;
          let previewIsMaxed = false;
          if (preview) {
            if (preview.isMaxed || preview.isEffectiveCap) {
              previewSubtext = 'Maxed';
              previewIsMaxed = true;
            } else if (stat.upgradeKey === UPGRADE_ATTACK_SPEED) {
              previewSubtext = `+${formatDpsPctDelta(preview.deltaDpsPct)}% DPS`;
            } else {
              previewSubtext = `+${formatHitDelta(preview.deltaHit)} Hit · +${formatDpsPctDelta(preview.deltaDpsPct)}% DPS`;
            }
          }

          return (
            <div key={stat.upgradeKey} className={`stat-row ${isBestDps ? 'is-best-dps' : ''}`}>
              <div className="stat-row-info">
                <span className="stat-row-label">
                  {stat.label}
                  {isBestDps && (
                    <span
                      className="stat-best-star"
                      title="Highest +% DPS per 1 point"
                      aria-label="Best DPS per point"
                    >
                      ★
                    </span>
                  )}
                </span>
                <span className="stat-row-value">
                  {value}{stat.suffix}{' '}
                  <small className="stat-row-cap">({count}/{limit})</small>
                  {critOverflow > 0 && (
                    <span
                      className="stat-overflow-tag"
                      title={`Excess Crit Chance (+${critOverflow}%) converts 1:1 into +${heroStats.crit_overflow_damage || critOverflow}% Crit Damage`}
                    >
                      +{critOverflow}% → Crit Dmg
                    </span>
                  )}
                  {critOverflowDmg > 0 && (
                    <small
                      className="stat-overflow-note"
                      title="Bonus Crit Damage from Crit Chance above 100%"
                    >
                      (+{critOverflowDmg}% overflow)
                    </small>
                  )}
                </span>
                {previewSubtext && (
                  <span className={`stat-dps-delta ${previewIsMaxed ? 'is-maxed' : ''}`}>
                    {previewSubtext}
                  </span>
                )}
              </div>

              {showButtons && (
                <div className="stat-row-actions">
                  <button
                    type="button"
                    className="stat-step-btn is-minus"
                    disabled={!canRefund}
                    aria-label={`Undo ${stat.label} by ${stepSize}`}
                    title={canRefund
                      ? `Undo up to ${stepSize} uncommitted point${stepSize > 1 ? 's' : ''}`
                      : 'Committed points require Respec All'}
                    onPointerDown={(e) => {
                      if (!canRefund) return;
                      e.preventDefault();
                      startAutoRepeat('minus', stat.upgradeKey);
                    }}
                    onPointerUp={stopAutoRepeat}
                    onPointerCancel={stopAutoRepeat}
                    onPointerLeave={stopAutoRepeat}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={(e) => {
                      if (e.detail === 0 && canRefund && onRefund) {
                        onRefund(stat.upgradeKey);
                      }
                    }}
                  >
                    −
                  </button>
                  <button
                    type="button"
                    className="stat-step-btn is-plus"
                    disabled={!canUpgrade}
                    aria-label={`Upgrade ${stat.label} by ${stepSize}`}
                    onPointerDown={(e) => {
                      if (!canUpgrade) return;
                      e.preventDefault();
                      startAutoRepeat('plus', stat.upgradeKey);
                    }}
                    onPointerUp={stopAutoRepeat}
                    onPointerCancel={stopAutoRepeat}
                    onPointerLeave={stopAutoRepeat}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={(e) => {
                      if (e.detail === 0 && canUpgrade && onUpgrade) {
                        onUpgrade(stat.upgradeKey);
                      }
                    }}
                  >
                    +
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {showDerivedFooter && (
        <div className="secondary-stats">
          <span>Parry Window: <strong>{heroStats.parry_window_ms}ms</strong></span>
          <span>Bonus Dmg: <strong>{heroStats.bonus_damage}%</strong></span>
          <span>Dmg Reduction: <strong>{heroStats.damage_reduction}%</strong></span>
          <span>Reflect: <strong>{heroStats.reflect_damage}%</strong></span>
        </div>
      )}
    </div>
  );
}

ListHeroStats.propTypes = {
  hero: PropTypes.object.isRequired,
  heroStats: PropTypes.object.isRequired,
  committedCounts: PropTypes.object,
  stepSize: PropTypes.number,
  onStepSizeChange: PropTypes.func,
  respecPoints: PropTypes.number,
  totalAllocated: PropTypes.number,
  onRequestRespecAll: PropTypes.func,
  onUpgrade: PropTypes.func,
  onRefund: PropTypes.func,
  showButtons: PropTypes.bool,
  showDerivedFooter: PropTypes.bool,
};
