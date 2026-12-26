/* Displays derived hero stats, upgrade caps, and touch-friendly +/- stat respec controls. */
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

import { getEnchantment, normalizeCombatEnchantment } from '../data/enchantments.js';

const STAT_ROWS = [
  { label: 'Attack', key: 'attack', suffix: '', upgradeKey: UPGRADE_DAMAGE },
  { label: 'Max Health', key: 'health_full', suffix: '', upgradeKey: UPGRADE_MAX_HEALTH },
  { label: 'Crit Chance', key: 'crit_chance', suffix: '%', upgradeKey: UPGRADE_CRIT_CHANCE },
  { label: 'Crit Damage', key: 'crit_damage', suffix: '%', upgradeKey: UPGRADE_CRIT_DAMAGE },
  { label: 'Parry Agility', key: 'evade_chance', suffix: '%', upgradeKey: UPGRADE_EVADE_CHANCE },
  { label: 'Cooldown', key: 'attack_speed', suffix: 'ms', upgradeKey: UPGRADE_ATTACK_SPEED },
];

export default function ListHeroStats({
  hero,
  heroStats,
  onUpgrade,
  onRefund,
  showButtons = false,
}) {
  if (!hero || !heroStats) return null;
  const activeEnch = getEnchantment(normalizeCombatEnchantment(hero.current_enchantment));

  return (
    <div className="stats-panel">
      <div className="stats-summary-bar">
        <span>
          <strong>Level {hero.level}</strong>
          {hero.level >= MAX_LEVEL ? ' (MAX)' : ''}
        </span>
        <span className={`unspent-pill ${hero.unspent_points > 0 ? 'has-points' : ''}`}>
          Unspent Points: <strong>{hero.unspent_points}</strong>
        </span>
      </div>

      <div className="stats-list">
        {STAT_ROWS.map((stat) => {
          const count = hero.upgradeCounts?.[stat.upgradeKey] || 0;
          const limit = UPGRADE_LIMITS[stat.upgradeKey];
          const value = Math.round((heroStats[stat.key] || 0) * 100) / 100;
          const critOverflow = stat.key === 'crit_chance' ? (heroStats.crit_overflow || 0) : 0;
          const critOverflowDmg = stat.key === 'crit_damage' ? (heroStats.crit_overflow_damage || 0) : 0;

          return (
            <div key={stat.upgradeKey} className="stat-row">
              <div className="stat-row-info">
                <span className="stat-row-label">{stat.label}</span>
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
              </div>

              {showButtons && (
                <div className="stat-row-actions">
                  <button
                    type="button"
                    className="stat-step-btn is-minus"
                    onClick={() => onRefund(stat.upgradeKey)}
                    disabled={count <= 0}
                    aria-label={`Refund ${stat.label}`}
                  >
                    −
                  </button>
                  <button
                    type="button"
                    className="stat-step-btn is-plus"
                    onClick={() => onUpgrade(stat.upgradeKey)}
                    disabled={hero.unspent_points <= 0 || count >= limit}
                    aria-label={`Upgrade ${stat.label}`}
                  >
                    +
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="secondary-stats">
        <span>Parry Window: <strong>{heroStats.parry_window_ms}ms</strong></span>
        <span>Bonus Dmg: <strong>{heroStats.bonus_damage}%</strong></span>
        <span>Dmg Reduction: <strong>{heroStats.damage_reduction}%</strong></span>
        <span>Element: <strong>{activeEnch.icon} {activeEnch.label}</strong></span>
      </div>
    </div>
  );
}

ListHeroStats.propTypes = {
  hero: PropTypes.object.isRequired,
  heroStats: PropTypes.object.isRequired,
  onUpgrade: PropTypes.func,
  onRefund: PropTypes.func,
  showButtons: PropTypes.bool,
};
