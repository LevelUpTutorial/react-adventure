/* Center-stage battle arena for mobile & tablet.
 * Renders Hero & Enemy portraits, HP bars, enemy telegraph bar, floating numbers,
 * impact burst VFX, timing verdict banner, and arena screen shake. */
import PropTypes from 'prop-types';
import { getHeroCombatImage, getHeroNeutralImage } from '../assets/index.js';
import EnemyAttackBar from './EnemyAttackBar.jsx';

export default function CombatArena({
  gameState,
  heroStats,
  enemyCooldownRef,
  fx,
}) {
  const { hero, active_enemy: enemy } = gameState;
  const heroHp = Math.ceil(Math.max(0, hero.health));
  const heroHpPct = Math.max(0, Math.min(100, (heroHp / heroStats.health_full) * 100));

  const heroSprite = hero.isInCombat
    ? getHeroCombatImage(hero.gender, hero.armor?.itemRarity, hero.current_enchantment)
    : getHeroNeutralImage(hero.gender);

  const enemyHp = enemy ? Math.ceil(Math.max(0, enemy.health)) : 0;
  const enemyHpPct = enemy && enemy.health_full > 0
    ? Math.max(0, Math.min(100, (enemyHp / enemy.health_full) * 100))
    : 0;
  const enemyTotalSpeed = enemy ? enemy.attack_speed + (enemy.status?.slowed || 0) : 1000;
  const isSlowed = Boolean(enemy && (enemy.status?.slowed || 0) > 0);

  const heroTexts = fx.floatingTexts.filter((t) => t.target === 'hero');
  const enemyTexts = fx.floatingTexts.filter((t) => t.target === 'enemy');
  const heroBursts = fx.bursts.filter((b) => b.target === 'hero');
  const enemyBursts = fx.bursts.filter((b) => b.target === 'enemy');

  const shakeClass = fx.screenShake ? `shake-${fx.screenShake.intensity}` : '';

  return (
    <div key={fx.screenShake ? `s-${fx.screenShake.id}` : 'arena'} className={`battle-arena ${shakeClass}`}>
      {/* Center Timing Verdict Banner */}
      {fx.timingBanner && (
        <div
          key={fx.timingBanner.id}
          className={`timing-banner banner-${fx.timingBanner.variant}`}
        >
          <span className="timing-banner-main">{fx.timingBanner.label}</span>
          {fx.timingBanner.sublabel && (
            <span className="timing-banner-sub">{fx.timingBanner.sublabel}</span>
          )}
        </div>
      )}

      {/* Hero Fighter Column */}
      <div className="fighter-card hero-side">
        <div className="fighter-header">
          <span className="fighter-name">{hero.name}</span>
          <span className="fighter-lvl">Lv {hero.level}</span>
        </div>

        <div className="hp-bar-track">
          <div className="hp-bar-fill hero-hp" style={{ width: `${heroHpPct}%` }} />
          <span className="hp-bar-text">{heroHp} / {heroStats.health_full}</span>
        </div>

        <div className="fighter-stage">
          <img
            key={fx.heroAnim ? `ha-${fx.heroAnim.id}` : 'hero-idle'}
            src={heroSprite}
            alt="Hero"
            className={`fighter-sprite hero-sprite ${fx.heroAnim ? `anim-${fx.heroAnim.type}` : ''}`}
            draggable={false}
          />

          {/* Impact bursts on hero */}
          {heroBursts.map((burst) => (
            <div key={burst.id} className={`impact-burst burst-${burst.variant}`} />
          ))}

          {/* Floating texts on hero */}
          <div className="floating-layer">
            {heroTexts.map((ft) => (
              <div
                key={ft.id}
                className={`float-text float-${ft.variant}`}
                style={{ '--offset-y': `${ft.offsetY || 0}px` }}
              >
                {ft.tag && <span className="float-tag">{ft.tag}</span>}
                <span>{ft.text}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* VS Divider */}
      <div className="vs-badge" aria-hidden="true">VS</div>

      {/* Enemy Fighter Column */}
      <div className="fighter-card enemy-side">
        {enemy ? (
          <>
            <div className="fighter-header">
              <span className={`fighter-name ${enemy.isElite ? 'is-elite' : ''}`}>
                {enemy.name}
              </span>
              <span className={`fighter-lvl ${isSlowed ? 'is-slowed' : ''}`}>
                {isSlowed ? '❄ SLOW' : `Lv ${enemy.level}`}
              </span>
            </div>

            <div className="hp-bar-track">
              <div className="hp-bar-fill enemy-hp" style={{ width: `${enemyHpPct}%` }} />
              <span className="hp-bar-text">{enemyHp} / {enemy.health_full}</span>
            </div>

            <EnemyAttackBar
              enemyCooldownRef={enemyCooldownRef}
              totalSpeed={enemyTotalSpeed}
              isSlowed={isSlowed}
            />

            <div className="fighter-stage">
              <img
                key={fx.enemyAnim ? `ea-${fx.enemyAnim.id}` : `enemy-${enemy.id}`}
                src={enemy.image}
                alt={enemy.name}
                className={`fighter-sprite enemy-sprite ${fx.enemyAnim ? `anim-${fx.enemyAnim.type}` : ''}`}
                draggable={false}
              />

              {/* Impact bursts on enemy */}
              {enemyBursts.map((burst) => (
                <div key={burst.id} className={`impact-burst burst-${burst.variant}`}>
                  {(burst.variant === 'perfect' || burst.variant === 'crit' || burst.variant === 'counter') && (
                    <span className="slash-arc" />
                  )}
                </div>
              ))}

              {/* Floating texts on enemy */}
              <div className="floating-layer">
                {enemyTexts.map((ft) => (
                  <div
                    key={ft.id}
                    className={`float-text float-${ft.variant}`}
                    style={{ '--offset-y': `${ft.offsetY || 0}px` }}
                  >
                    {ft.tag && <span className="float-tag">{ft.tag}</span>}
                    <span>{ft.text}</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="enemy-searching">
            <span>Searching for foe…</span>
          </div>
        )}
      </div>
    </div>
  );
}

CombatArena.propTypes = {
  gameState: PropTypes.object.isRequired,
  heroStats: PropTypes.object.isRequired,
  enemyCooldownRef: PropTypes.shape({ current: PropTypes.number }).isRequired,
  fx: PropTypes.object.isRequired,
};
