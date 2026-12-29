/* Mobile-first City Hub screen: Hero summary, Gear/Stats respec trigger, and Acts 1-8 selector. */
import PropTypes from 'prop-types';
import { MINI_BOSS_HEAL_PCT } from '../data/constants.js';
import { getActGauntletMeta } from '../data/encounters.js';
import { ACTS } from '../data/locations.js';
import { getHeroNeutralImage } from '../assets/index.js';
import PlaytimeDisplay from './PlaytimeDisplay.jsx';

export default function CityHub({
  gameState,
  heroStats,
  onOpenInventory,
  onTravelToAct,
}) {
  const { hero } = gameState;
  const heroSprite = getHeroNeutralImage(hero.gender);
  const actTotals = ACTS.map((act) => getActGauntletMeta(act.id).total);
  const minFights = Math.min(...actTotals);
  const maxFights = Math.max(...actTotals);
  const miniBossHealPct = Math.round(MINI_BOSS_HEAL_PCT * 100);
  const legendaryEssence = Math.max(0, Math.floor(Number(gameState.legendaryEssence) || 0));

  return (
    <div className="city-hub">
      {/* Hero Summary Card */}
      <div className="city-hero-card">
        <img src={heroSprite} alt={hero.name} className="city-hero-portrait" draggable={false} />
        <div className="city-hero-info">
          <div className="city-hero-top">
            <h2 className="city-hero-name">{hero.name}</h2>
            <div className="city-hero-badges">
              <span
                className="city-essence-pill"
                aria-label={`${legendaryEssence} Legendary Essence`}
                title="Legendary Essence · Salvage Legendaries (+1) or Perfects (+3) to Reforge drops (5 Essence)"
              >
                ✨ {legendaryEssence}
              </span>
              <span className="city-lvl-pill">Lv {hero.level}</span>
            </div>
          </div>
          <div className="city-stat-chips">
            <span>⚔ {heroStats.attack}</span>
            <span>❤ {heroStats.health_full}</span>
            <span>🎯 {heroStats.crit_chance}%</span>
            <span>🛡 {heroStats.parry_window_ms}ms</span>
          </div>
          <div className="city-meta-row">
            <PlaytimeDisplay playtime={gameState.playtime} />
            <span className="best-combo-badge">Best Combo: {gameState.best_combo || 0}x</span>
          </div>
          <button
            type="button"
            className="btn-inventory-open"
            onClick={onOpenInventory}
          >
            🎒 Stats &amp; Inventory
            {hero.unspent_points > 0 && (
              <span className="unspent-dot">+{hero.unspent_points}</span>
            )}
          </button>
        </div>
      </div>

      {/* Acts 1–8 Grid (1 col on phone, 2 cols on tablet) */}
      <div className="acts-section">
        <div className="acts-section-head">
          <h3 className="acts-heading">Choose Act Gauntlet</h3>
          <span className="acts-subnote">
            ❤ Full HP · {minFights}–{maxFights} Fights/Act · 💚 +{miniBossHealPct}% Mini-Boss Heal
          </span>
        </div>
        <div className="acts-grid">
          {ACTS.map((act) => {
            const unlocked = gameState.acts_progression >= act.actNumber;
            const cleared = gameState.acts_progression > act.actNumber;
            const actTotal = getActGauntletMeta(act.id).total;
            return (
              <button
                key={act.id}
                type="button"
                className={`act-card ${unlocked ? 'is-unlocked' : 'is-locked'} ${cleared ? 'is-cleared' : ''}`}
                disabled={!unlocked}
                onClick={() => onTravelToAct(act.id)}
              >
                <div className="act-card-left">
                  <span className="act-num">Act {act.actNumber} · {actTotal} Fights</span>
                  <span className="act-title">{act.shortName}</span>
                </div>
                <div className="act-card-right">
                  <span className="act-lvl">{act.levelRange}</span>
                  <span className="act-status">
                    {cleared ? '✓ Cleared' : unlocked ? `Start 1/${actTotal} →` : '🔒'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

CityHub.propTypes = {
  gameState: PropTypes.object.isRequired,
  heroStats: PropTypes.object.isRequired,
  onOpenInventory: PropTypes.func.isRequired,
  onTravelToAct: PropTypes.func.isRequired,
};
