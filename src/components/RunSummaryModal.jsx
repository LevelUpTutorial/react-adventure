/* Unified Run Summary modal shown for all three Act gauntlet endings:
 * Act Boss (10/15/20/25/30) Victory, Hero Defeat, and confirmed voluntary City Retreat.
 * Includes a brief ~600ms input guard on the primary action to prevent accidental dismissal. */
import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { getItemImage } from '../assets/index.js';
import { RUN_OUTCOMES, RUN_SUMMARY_INPUT_GUARD_MS } from '../data/constants.js';
import { RARITY_META } from '../data/items.js';

const OUTCOME_META = {
  [RUN_OUTCOMES.VICTORY]: {
    badge: 'Victory!',
    icon: '🏆',
    kicker: 'Act Gauntlet Cleared',
    variant: 'is-victory',
    statusLabel: 'Act Boss Cleared',
  },
  [RUN_OUTCOMES.DEFEAT]: {
    badge: 'Defeated',
    icon: '💀',
    kicker: 'Run Ended',
    variant: 'is-defeat',
    statusLabel: 'Defeated in Combat',
  },
  [RUN_OUTCOMES.RETREAT]: {
    badge: 'Retreated to City',
    icon: '🏰',
    kicker: 'Run Ended',
    variant: 'is-retreat',
    statusLabel: 'Voluntary Retreat',
  },
};

export default function RunSummaryModal({
  show,
  summary,
  onReturnToCity,
  guardMs = RUN_SUMMARY_INPUT_GUARD_MS,
}) {
  const [isGuarded, setIsGuarded] = useState(true);

  useEffect(() => {
    if (!show || !summary) {
      setIsGuarded(true);
      return undefined;
    }
    setIsGuarded(true);
    const timer = setTimeout(() => {
      setIsGuarded(false);
    }, guardMs);
    return () => clearTimeout(timer);
  }, [show, summary, guardMs]);

  if (!show || !summary) return null;

  const meta = OUTCOME_META[summary.outcome] || OUTCOME_META[RUN_OUTCOMES.RETREAT];
  const isDefeat = summary.outcome === RUN_OUTCOMES.DEFEAT;
  const isVictory = summary.outcome === RUN_OUTCOMES.VICTORY;
  const upgrades = Array.isArray(summary.equippedUpgrades) ? summary.equippedUpgrades : [];
  const modeSuffix = summary.mode === 'challenge' && (summary.heat || 0) > 0
    ? ` · 🔥 Heat ${summary.heat}`
    : (summary.mode === 'assisted' ? ' · Assisted' : '');

  return (
    <div className={`rpg-modal-backdrop run-summary-backdrop ${meta.variant}`}>
      <div
        className={`rpg-modal run-summary-modal ${meta.variant}`}
        role="dialog"
        aria-modal="true"
        aria-label={`Run Summary — ${meta.badge}`}
      >
        <div className={`rpg-modal-header run-summary-header ${meta.variant}`}>
          {isVictory && <span className="run-summary-shimmer" aria-hidden="true" />}
          <div>
            <span className="run-summary-kicker">{meta.kicker}{modeSuffix}</span>
            <h3 className="rpg-modal-title">{summary.actName}</h3>
          </div>
          <span className={`run-outcome-badge ${meta.variant}`}>
            {meta.icon} {meta.badge}
          </span>
        </div>

        <div className="rpg-modal-body run-summary-body">
          {/* Core Run Stats */}
          <div className="run-summary-metrics">
            <div className="run-metric-card">
              <span className="run-metric-label">Reached Encounter</span>
              <strong className="run-metric-value">
                {summary.reachedEncounter}/{summary.totalEncounters}
              </strong>
              <span className="run-metric-sub">{summary.encounterContext}</span>
            </div>

            <div className="run-metric-card">
              <span className="run-metric-label">Highest Combo Streak</span>
              <strong className="run-metric-value is-combo">{summary.peakCombo}x</strong>
              <span className="run-metric-sub">Peak this run</span>
            </div>
          </div>

          {/* Outcome / Cause of Death Panel */}
          <div className={`run-cause-card ${meta.variant}`}>
            <span className="run-cause-label">
              {isDefeat ? 'Cause of Death' : 'Run Outcome'}
            </span>
            <strong className="run-cause-value">
              {isDefeat ? summary.causeOfDeath : meta.statusLabel}
            </strong>
            {isDefeat && summary.enemyName && (
              <span className="run-cause-detail">
                Felled by <strong>{summary.enemyName}</strong> · {summary.encounterContext}
              </span>
            )}
            {isVictory && summary.enemyName && (
              <span className="run-cause-detail">
                Defeated <strong>{summary.enemyName}</strong> · {summary.encounterContext}
              </span>
            )}
            {!isDefeat && !isVictory && (
              <span className="run-cause-detail">
                Withdrew cleanly · {summary.encounterContext}
              </span>
            )}
          </div>

          {/* Equipped Upgrades (omitted if none equipped this run) */}
          {upgrades.length > 0 && (
            <section className="run-upgrades-section" aria-label="Equipped Upgrades">
              <div className="run-upgrades-head">
                <span className="run-upgrades-title">Equipped Upgrades</span>
                <span className="run-upgrades-count">
                  {upgrades.length} {upgrades.length === 1 ? 'Slot' : 'Slots'}
                </span>
              </div>
              <ul className="run-upgrades-list">
                {upgrades.map((item) => {
                  const rarityMeta = RARITY_META[item.rarity] || RARITY_META.common;
                  const sprite = getItemImage({
                    itemType: item.itemType,
                    itemRarity: item.rarity,
                    subRarity: item.subRarity,
                  });
                  return (
                    <li key={item.slot} className="run-upgrade-row">
                      <div
                        className="run-upgrade-icon"
                        style={{
                          borderColor: rarityMeta.color,
                          boxShadow: `0 0 10px ${rarityMeta.glow}`,
                        }}
                      >
                        <img src={sprite} alt={item.label} draggable={false} />
                      </div>
                      <div className="run-upgrade-info">
                        <div className="run-upgrade-top">
                          <strong style={{ color: rarityMeta.color }}>{item.label}</strong>
                          <span className="run-upgrade-slot">{item.slot}</span>
                        </div>
                        {Array.isArray(item.summaryTags) && item.summaryTags.length > 0 && (
                          <div className="run-upgrade-tags">
                            {item.summaryTags.map((tag, idx) => (
                              <span key={idx} className="run-upgrade-tag">
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        <div className="rpg-modal-footer run-summary-footer">
          <button
            type="button"
            className={`rpg-btn rpg-btn-primary run-summary-cta ${isGuarded ? 'is-guarded' : ''}`}
            disabled={isGuarded}
            onClick={onReturnToCity}
          >
            {isGuarded ? 'Return to City…' : 'Return to City'}
          </button>
        </div>
      </div>
    </div>
  );
}

RunSummaryModal.propTypes = {
  show: PropTypes.bool.isRequired,
  summary: PropTypes.shape({
    outcome: PropTypes.oneOf([
      RUN_OUTCOMES.VICTORY,
      RUN_OUTCOMES.DEFEAT,
      RUN_OUTCOMES.RETREAT,
    ]).isRequired,
    actId: PropTypes.string.isRequired,
    actNumber: PropTypes.number,
    actName: PropTypes.string.isRequired,
    actShortName: PropTypes.string,
    mode: PropTypes.string,
    heat: PropTypes.number,
    reachedEncounter: PropTypes.number.isRequired,
    totalEncounters: PropTypes.number.isRequired,
    encounterContext: PropTypes.string.isRequired,
    peakCombo: PropTypes.number.isRequired,
    enemyName: PropTypes.string,
    enemyId: PropTypes.string,
    causeOfDeath: PropTypes.string,
    equippedUpgrades: PropTypes.arrayOf(
      PropTypes.shape({
        slot: PropTypes.string.isRequired,
        itemType: PropTypes.string.isRequired,
        rarity: PropTypes.string.isRequired,
        rarityLabel: PropTypes.string,
        subRarity: PropTypes.string,
        label: PropTypes.string.isRequired,
        affixCount: PropTypes.number,
        summaryTags: PropTypes.arrayOf(PropTypes.string),
      }),
    ),
  }),
  onReturnToCity: PropTypes.func.isRequired,
  guardMs: PropTypes.number,
};
