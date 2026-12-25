/* Center-stage battle arena for mobile & tablet.
 * Renders Hero & Enemy portraits, HP & Shield bars, compact Enemy Archetype badges,
 * Counter-Stance / Caster / Enrage / Flurry telegraphs, and non-overlapping status banner. */
import { useEffect, useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { getHeroCombatImage, getHeroNeutralImage, preloadImages } from '../assets/index.js';
import { STUN_RULES } from '../data/constants.js';
import { ENCHANTMENT_LIST } from '../data/enchantments.js';
import { getEnemyImage } from '../data/enemies.js';
import { ARCHETYPE_FLURRY, getEnemyArchetype } from '../data/enemyArchetypes.js';

function restartElementAnimation(el) {
  if (!el) return;
  el.style.animation = 'none';
  // Force reflow so consecutive identical keyframes replay without remounting the DOM node
  void el.offsetWidth;
  el.style.animation = '';
}

export default function CombatArena({
  gameState,
  heroStats,
  enemyStageRef,
  fx,
}) {
  const arenaRef = useRef(null);
  const heroImgRef = useRef(null);
  const enemyImgRef = useRef(null);

  const { hero, active_enemy: enemy } = gameState;
  const heroHp = Math.ceil(Math.max(0, hero.health));
  const heroHpPct = Math.max(0, Math.min(100, (heroHp / heroStats.health_full) * 100));
  const heroShield = Math.round(Math.max(0, hero.shield || 0));
  const heroShieldPct = heroStats.shield_max > 0
    ? Math.max(0, Math.min(100, (heroShield / heroStats.shield_max) * 100))
    : 0;

  const heroArmorRarity = hero.armor?.itemRarity || 'common';
  const heroSprite = hero.isInCombat
    ? getHeroCombatImage(hero.gender, heroArmorRarity, hero.current_enchantment)
    : getHeroNeutralImage(hero.gender);

  // Resolve enemy portrait from static ENEMIES lookup by enemyId (never stored on active_enemy)
  const enemySprite = enemy ? getEnemyImage(enemy.enemyId || enemy.id) : '';

  // Preload all enchantment portraits for the active hero gender & armor tier plus the current enemy
  useEffect(() => {
    const urls = [
      getHeroNeutralImage(hero.gender),
      ...ENCHANTMENT_LIST.map((ench) => getHeroCombatImage(hero.gender, heroArmorRarity, ench.id)),
    ];
    if (enemySprite) {
      urls.push(enemySprite);
    }
    preloadImages(urls);
  }, [hero.gender, heroArmorRarity, enemySprite]);

  // Replay CSS keyframes in-place so <img> nodes are never unmounted or re-decoded mid-battle
  const shakeId = fx.screenShake?.id || 0;
  useLayoutEffect(() => {
    if (shakeId) restartElementAnimation(arenaRef.current);
  }, [shakeId]);

  const heroAnimId = fx.heroAnim?.id || 0;
  useLayoutEffect(() => {
    if (heroAnimId) restartElementAnimation(heroImgRef.current);
  }, [heroAnimId]);

  const enemyAnimId = fx.enemyAnim?.id || 0;
  useLayoutEffect(() => {
    if (enemyAnimId) restartElementAnimation(enemyImgRef.current);
  }, [enemyAnimId]);

  const enemyHp = enemy ? Math.ceil(Math.max(0, enemy.health)) : 0;
  const enemyHpPct = enemy && enemy.health_full > 0
    ? Math.max(0, Math.min(100, (enemyHp / enemy.health_full) * 100))
    : 0;
  const enemyShield = enemy ? Math.ceil(Math.max(0, enemy.shield || 0)) : 0;
  const enemyShieldFull = enemy ? Math.max(1, enemy.shield_full || 1) : 1;
  const enemyShieldPct = enemyShield > 0
    ? Math.max(0, Math.min(100, (enemyShield / enemyShieldFull) * 100))
    : 0;

  const isSlowed = Boolean(enemy && (enemy.status?.slowed || 0) > 0);
  const archMeta = enemy ? getEnemyArchetype(enemy.id, enemy.archetype) : null;

  const heroTexts = fx.floatingTexts.filter((t) => t.target === 'hero');
  const enemyTexts = fx.floatingTexts.filter((t) => t.target === 'enemy');
  const heroBursts = fx.bursts.filter((b) => b.target === 'hero');
  const enemyBursts = fx.bursts.filter((b) => b.target === 'enemy');

  const shakeClass = fx.screenShake ? `shake-${fx.screenShake.intensity}` : '';

  const enemyStateClasses = [
    enemy?.enraged ? 'is-enraged' : '',
    enemy?.stance_state === 'active' ? 'is-counter-stance' : '',
    enemy?.stance_state === 'warn' ? 'is-counter-warn' : '',
    enemy?.casting ? 'is-casting' : '',
  ].filter(Boolean).join(' ');

  return (
    <div ref={arenaRef} className={`battle-arena ${shakeClass}`}>
      {/* Hero Fighter Column */}
      <div className="fighter-card hero-side">
        <div className="fighter-header">
          <span className="fighter-name">{hero.name}</span>
          <span className="fighter-lvl">Lv {hero.level}</span>
        </div>

        <div className="hp-bar-track">
          <div className="hp-bar-fill hero-hp" style={{ width: `${heroHpPct}%` }} />
          {heroShield > 0 && (
            <div className="hp-bar-shield-overlay" style={{ width: `${heroShieldPct}%` }} />
          )}
          <span className="hp-bar-text">
            {heroHp}/{heroStats.health_full}
            {heroShield > 0 ? ` +🛡${heroShield}` : ''}
          </span>
        </div>

        <div className="hero-role-row">
          <span className="hero-role-pill">
            {heroStats.archetypeTitle}{heroStats.roleTag ? ` · ${heroStats.roleTag}` : ''}
          </span>
        </div>

        <div className="fighter-stage">
          <img
            ref={heroImgRef}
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
        {enemy && archMeta ? (
          <>
            <div className="fighter-header">
              <span className={`fighter-name ${enemy.isElite ? 'is-elite' : ''}`}>
                {enemy.name}
              </span>
              <span className="fighter-lvl">Lv {enemy.level}</span>
            </div>

            <div className="hp-bar-track">
              <div className="hp-bar-fill enemy-hp" style={{ width: `${enemyHpPct}%` }} />
              <span className="hp-bar-text">{enemyHp} / {enemy.health_full}</span>
            </div>

            {/* Armored Enemy Shield Bar */}
            {enemyShield > 0 && (
              <div className="enemy-shield-track" title="50% damage reduction until broken by Perfect or Heavy strikes">
                <div className="enemy-shield-fill" style={{ width: `${enemyShieldPct}%` }} />
                <span className="enemy-shield-text">🛡 {enemyShield} / {enemy.shield_full} (-50% DMG)</span>
              </div>
            )}

            {/* Compact Enemy Status & Archetype Row */}
            <div className="enemy-archetype-row">
              <div className="enemy-status-badges">
                {isSlowed && (
                  <span className="enemy-slow-badge">❄ SLOW</span>
                )}

                <span
                  className="enemy-archetype-badge"
                  style={{ '--arch-color': archMeta.color, '--arch-bg': archMeta.bg }}
                  title={archMeta.shortHint}
                >
                  {archMeta.badge}
                  {enemy.enraged ? ' · P2' : ''}
                </span>

                {(enemy.burn_ticks || 0) > 0 && (
                  <span className="enemy-burn-badge">🔥 {enemy.burn_ticks}s</span>
                )}

                {((enemy.stun_immune_cycles || 0) > 0 || (enemy.stun_count || 0) >= STUN_RULES.MAX_STUNS_PER_ENCOUNTER) && (
                  <span
                    className="enemy-stun-immune-badge"
                    title={(enemy.stun_count || 0) >= STUN_RULES.MAX_STUNS_PER_ENCOUNTER
                      ? 'Stun cap reached for this encounter'
                      : 'Stun immune until enemy finishes a swing'}
                  >
                    ⚡ IMMUNE
                  </span>
                )}

                {enemy.heavy_attack_next && (
                  <span className="enemy-heavy-warn">💥 HEAVY</span>
                )}
              </div>

              {enemy.archetype === ARCHETYPE_FLURRY && (
                <span className="flurry-pips" title="Rapid multi-beat flurry">
                  {Array.from({ length: enemy.flurry_max_beats || 2 }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`flurry-pip ${idx >= (enemy.flurry_beat || 0) ? 'is-live' : 'is-spent'}`}
                    />
                  ))}
                </span>
              )}
            </div>

            <div
              ref={enemyStageRef}
              className={`fighter-stage enemy-stage ${enemyStateClasses}`}
              data-parry="idle"
            >
              <div className="enemy-portrait-wrap">
                <img
                  ref={enemyImgRef}
                  src={enemySprite}
                  alt={enemy.name}
                  className={`fighter-sprite enemy-sprite ${fx.enemyAnim ? `anim-${fx.enemyAnim.type}` : ''}`}
                  draggable={false}
                />
                <span className="parry-flash-badge" aria-hidden="true">⚡ PARRY!</span>

                {enemy.stance_state === 'warn' && (
                  <span className="enemy-state-overlay is-warn">👁 STANCE READY…</span>
                )}
                {enemy.stance_state === 'active' && (
                  <span className="enemy-state-overlay is-counter">⚠ HOLD FIRE!</span>
                )}
                {enemy.casting && (
                  <span className="enemy-state-overlay is-casting">🔮 CASTING HEX…</span>
                )}
              </div>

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

      {/* Bottom-Stage Status Verdict Banner (never overlaps names or HP bars) */}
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
    </div>
  );
}

CombatArena.propTypes = {
  gameState: PropTypes.object.isRequired,
  heroStats: PropTypes.object.isRequired,
  enemyStageRef: PropTypes.shape({ current: PropTypes.any }),
  fx: PropTypes.object.isRequired,
};
