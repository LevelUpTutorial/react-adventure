/* Center-stage battle arena for mobile & tablet.
 * Enforces strict 50/50 Hero/Enemy symmetry with aligned portraits, integrated dual
 * HP + Shield/Armor bars, top-left enemy archetype overlay, conflict-free GPU layers,
 * Shield Break & Death Shatter FX, and non-overlapping bottom status banner. */
import { useEffect, useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import {
  getChestImage,
  getHeroCombatImage,
  getHeroNeutralImage,
  preloadImages,
} from '../assets/index.js';
import { STUN_RULES } from '../data/constants.js';
import { ENCHANTMENT_LIST } from '../data/enchantments.js';
import { getEnemyImage } from '../data/enemies.js';
import { getEnemyArchetype } from '../data/enemyArchetypes.js';
import { RARITY_META } from '../data/items.js';
import { computeDualBarSegments } from '../engine/combatHud.js';
import ShieldIcon from './ShieldIcon.jsx';

const SHIELD_SHARDS = Object.freeze([
  { id: 0, angle: '-150deg', dist: '64px', rot: '-42deg', delay: '0ms' },
  { id: 1, angle: '-105deg', dist: '72px', rot: '26deg', delay: '18ms' },
  { id: 2, angle: '-55deg', dist: '68px', rot: '-30deg', delay: '10ms' },
  { id: 3, angle: '-12deg', dist: '74px', rot: '38deg', delay: '24ms' },
  { id: 4, angle: '32deg', dist: '66px', rot: '-25deg', delay: '12ms' },
  { id: 5, angle: '80deg', dist: '70px', rot: '44deg', delay: '20ms' },
  { id: 6, angle: '132deg', dist: '62px', rot: '-36deg', delay: '8ms' },
  { id: 7, angle: '175deg', dist: '68px', rot: '28deg', delay: '16ms' },
]);

const DEATH_SHARDS = Object.freeze([
  { id: 0, angle: '0deg', dist: '72px', delay: '0ms' },
  { id: 1, angle: '45deg', dist: '82px', delay: '22ms' },
  { id: 2, angle: '90deg', dist: '70px', delay: '10ms' },
  { id: 3, angle: '135deg', dist: '84px', delay: '28ms' },
  { id: 4, angle: '180deg', dist: '74px', delay: '14ms' },
  { id: 5, angle: '225deg', dist: '80px', delay: '26ms' },
  { id: 6, angle: '270deg', dist: '72px', delay: '12ms' },
  { id: 7, angle: '315deg', dist: '86px', delay: '20ms' },
]);

const RADIAL_SPARKS = Object.freeze([
  { id: 0, angle: '0deg' },
  { id: 1, angle: '60deg' },
  { id: 2, angle: '120deg' },
  { id: 3, angle: '180deg' },
  { id: 4, angle: '240deg' },
  { id: 5, angle: '300deg' },
]);

function restartElementAnimation(el) {
  if (!el) return;
  el.style.animation = 'none';
  // Force reflow so consecutive identical keyframes replay cleanly without remounting nodes
  void el.offsetWidth;
  el.style.animation = '';
}

function renderBurstAccent(variant) {
  if (variant === 'followup') {
    return (
      <>
        <span className="slash-arc slash-primary" />
        <span className="slash-arc slash-echo" />
      </>
    );
  }
  if (variant === 'parry-tight') {
    return (
      <>
        <span className="parry-ring-secondary" />
        {RADIAL_SPARKS.map((s) => (
          <span key={s.id} className="radial-spark" style={{ '--spark-angle': s.angle }} />
        ))}
      </>
    );
  }
  if (variant === 'skill-astral') {
    return (
      <>
        <span className="slash-arc slash-primary" />
        <span className="slash-arc slash-cross" />
      </>
    );
  }
  if (
    variant === 'perfect'
    || variant === 'crit'
    || variant === 'heavy'
    || variant === 'counter'
    || variant === 'skill-fire'
    || variant === 'skill-ice'
    || variant === 'skill-lightning'
    || variant === 'skill-kinetic'
    || variant === 'skill-shatter'
  ) {
    return <span className="slash-arc" />;
  }
  return null;
}

export default function CombatArena({
  gameState,
  heroStats,
  enemyStageRef,
  fx,
}) {
  const arenaRef = useRef(null);
  const heroMotionRef = useRef(null);
  const enemyMotionRef = useRef(null);

  const { hero, active_enemy: enemy } = gameState;
  const heroHp = Math.ceil(Math.max(0, hero.health));
  const heroShield = Math.round(Math.max(0, hero.shield || 0));
  const heroBar = computeDualBarSegments(heroHp, heroStats.health_full, heroShield);

  const heroArmorRarity = hero.armor?.itemRarity || 'common';
  const heroSprite = hero.isInCombat
    ? getHeroCombatImage(hero.gender, heroArmorRarity, hero.current_enchantment)
    : getHeroNeutralImage(hero.gender);

  // Resolve enemy portrait from static ENEMIES lookup by enemyId (never stored on active_enemy)
  const enemySprite = enemy ? getEnemyImage(enemy.enemyId || enemy.id) : '';

  // Preload active hero enchantment portraits, current enemy, and all 6 rarity chest sprites
  useEffect(() => {
    const urls = [
      getHeroNeutralImage(hero.gender),
      ...ENCHANTMENT_LIST.map((ench) => getHeroCombatImage(hero.gender, heroArmorRarity, ench.id)),
      ...Object.keys(RARITY_META).map((rarity) => getChestImage(rarity)),
    ];
    if (enemySprite) {
      urls.push(enemySprite);
    }
    preloadImages(urls);
  }, [hero.gender, heroArmorRarity, enemySprite]);

  // Replay CSS keyframes in-place on dedicated motion layers (never remounting <img> nodes)
  const shakeId = fx.screenShake?.id || 0;
  useLayoutEffect(() => {
    if (shakeId) restartElementAnimation(arenaRef.current);
  }, [shakeId]);

  const heroAnimId = fx.heroAnim?.id || 0;
  useLayoutEffect(() => {
    if (heroAnimId) restartElementAnimation(heroMotionRef.current);
  }, [heroAnimId]);

  const enemyAnimId = fx.enemyAnim?.id || 0;
  useLayoutEffect(() => {
    if (enemyAnimId) restartElementAnimation(enemyMotionRef.current);
  }, [enemyAnimId]);

  const enemyHp = enemy ? Math.ceil(Math.max(0, enemy.health)) : 0;
  const enemyShield = enemy ? Math.ceil(Math.max(0, enemy.shield || 0)) : 0;
  const enemyBar = computeDualBarSegments(enemyHp, enemy?.health_full || 1, enemyShield);
  const isStunImmune = Boolean(
    enemy && (
      (enemy.stun_immune_cycles || 0) > 0
      || (enemy.stun_count || 0) >= STUN_RULES.MAX_STUNS_PER_ENCOUNTER
    ),
  );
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
      {/* Hero Fighter Column (Strict Left 50%) */}
      <div className="fighter-card hero-side">
        <div className="fighter-header">
          <span className="fighter-name">{hero.name}</span>
          <span className="fighter-lvl">Lv {hero.level}</span>
        </div>

        <div
          className="hp-bar-track"
          title={heroShield > 0
            ? `HP ${heroHp}/${heroStats.health_full} + ${heroShield} Shield`
            : `HP ${heroHp}/${heroStats.health_full}`}
        >
          <div className="hp-bar-segments" aria-hidden="true">
            <div className="hp-bar-fill hero-hp" style={{ width: `${heroBar.hpPct}%` }} />
            {heroBar.hasShield && (
              <div className="hp-bar-shield-fill hero-shield" style={{ width: `${heroBar.shieldPct}%` }} />
            )}
          </div>
          <span className="hp-bar-text">
            <span>{heroHp}/{heroStats.health_full}</span>
            {heroShield > 0 && (
              <span className="hp-bar-shield-suffix">
                {' + '}
                <ShieldIcon className="hp-bar-shield-icon" variant="classic" />
                {' '}
                {heroShield}
              </span>
            )}
          </span>
        </div>

        <div className={`fighter-stage hero-stage ${gameState.combo_shield ? 'has-aegis' : ''}`}>
          <div className="hero-portrait-wrap">
            {gameState.combo_shield && (
              <span className="hero-aegis-ring" aria-hidden="true" />
            )}

            <div
              ref={heroMotionRef}
              className={`fighter-motion hero-motion ${fx.heroAnim ? `anim-${fx.heroAnim.type}` : ''}`}
            >
              <img
                src={heroSprite}
                alt="Hero"
                className="fighter-sprite hero-sprite"
                draggable={false}
              />
              {fx.heroFlash && (
                <span
                  key={fx.heroFlash.id}
                  className={`portrait-flash flash-${fx.heroFlash.variant}`}
                  aria-hidden="true"
                />
              )}
            </div>

            {/* Enchantment Swap Elemental Burst (Fire / Ice / Lightning only) */}
            {fx.enchantBurst && (
              <div
                key={fx.enchantBurst.id}
                className={`hero-enchant-burst ench-${fx.enchantBurst.element}`}
                aria-hidden="true"
              >
                <span className="enchant-burst-ring" />
                {RADIAL_SPARKS.map((s) => (
                  <span
                    key={s.id}
                    className="enchant-burst-spark"
                    style={{ '--spark-angle': s.angle }}
                  />
                ))}
              </div>
            )}

            {/* Combo Aegis Lock-In / Barrier-Crack Flare */}
            {fx.aegisFx && (
              <div
                key={fx.aegisFx.id}
                className={`aegis-fx aegis-fx-${fx.aegisFx.type}`}
                aria-hidden="true"
              >
                <span className="aegis-fx-ring" />
                {(fx.aegisFx.type === 'saved' || fx.aegisFx.type === 'shattered') && (
                  <>
                    <span className="aegis-crack-line crack-a" />
                    <span className="aegis-crack-line crack-b" />
                  </>
                )}
              </div>
            )}
          </div>

          {/* Impact bursts on hero */}
          {heroBursts.map((burst) => (
            <div key={burst.id} className={`impact-burst burst-${burst.variant}`} aria-hidden="true">
              {renderBurstAccent(burst.variant)}
            </div>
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

      {/* Center Vertical Divider & Portrait-Centered VS Badge */}
      <div className="arena-center-divider" aria-hidden="true">
        <span className="arena-divider-line" />
        <div className="vs-badge">VS</div>
      </div>

      {/* Enemy Fighter Column (Strict Right 50%) */}
      <div className="fighter-card enemy-side">
        {enemy && archMeta ? (
          <>
            <div className="fighter-header">
              <span className={`fighter-name ${enemy.isElite ? 'is-elite' : ''}`}>
                {enemy.name}
              </span>
              <span className="fighter-lvl">Lv {enemy.level}</span>
            </div>

            <div
              className="hp-bar-track"
              title={enemyShield > 0
                ? `HP ${enemyHp} / ${enemy.health_full} + ${enemyShield} Armor (50% Dmg Red. until broken — Fire pierces 30% HP & deals 75% to armor)`
                : `HP ${enemyHp} / ${enemy.health_full}`}
            >
              <div className="hp-bar-segments" aria-hidden="true">
                <div className="hp-bar-fill enemy-hp" style={{ width: `${enemyBar.hpPct}%` }} />
                {enemyBar.hasShield && (
                  <div className="hp-bar-shield-fill enemy-armor" style={{ width: `${enemyBar.shieldPct}%` }} />
                )}
              </div>
              <span className="hp-bar-text">
                <span>{enemyHp} / {enemy.health_full}</span>
                {enemyShield > 0 && (
                  <span className="hp-bar-shield-suffix">
                    {' + '}
                    <ShieldIcon className="hp-bar-shield-icon" variant="classic" />
                    {' '}
                    {enemyShield}
                  </span>
                )}
              </span>
            </div>

            <div
              ref={enemyStageRef}
              className={`fighter-stage enemy-stage ${enemyStateClasses}`}
              data-parry="idle"
            >
              <div className="enemy-portrait-wrap">
                {/* Separate GPU telegraph aura ring so Parry/Stance/Hex/Enrage pulses NEVER conflict with sprite motion */}
                <span className="enemy-telegraph-aura" aria-hidden="true" />

                <div
                  ref={enemyMotionRef}
                  className={`fighter-motion enemy-motion ${fx.enemyAnim ? `anim-${fx.enemyAnim.type}` : ''}`}
                >
                  <img
                    src={enemySprite}
                    alt={enemy.name}
                    className="fighter-sprite enemy-sprite"
                    draggable={false}
                  />
                  {fx.enemyFlash && (
                    <span
                      key={fx.enemyFlash.id}
                      className={`portrait-flash flash-${fx.enemyFlash.variant}`}
                      aria-hidden="true"
                    />
                  )}
                </div>

                {/* Top-Left Archetype Badge Overlay ONLY (no debuffs or burn timers on portrait) */}
                <span
                  className="enemy-archetype-overlay"
                  style={{ '--arch-color': archMeta.color, '--arch-bg': archMeta.bg }}
                  title={archMeta.shortHint}
                >
                  {archMeta.badge}
                  {enemy.enraged ? ' · P2' : ''}
                </span>

                {/* Armored Enemy Shield Shatter Plates */}
                {fx.shieldBreakFx && (
                  <div key={fx.shieldBreakFx.id} className="shield-shatter-fx" aria-hidden="true">
                    <span className="shield-shatter-ring" />
                    {SHIELD_SHARDS.map((shard) => (
                      <span
                        key={shard.id}
                        className="shield-shard"
                        style={{
                          '--shard-angle': shard.angle,
                          '--shard-dist': shard.dist,
                          '--shard-rot': shard.rot,
                          '--shard-delay': shard.delay,
                        }}
                      />
                    ))}
                  </div>
                )}

                {/* Enemy / Act Boss Death Shatter Overlay */}
                {fx.deathFx && (
                  <div
                    key={fx.deathFx.id}
                    className={`death-shatter-fx ${fx.deathFx.isBoss ? 'is-boss' : 'is-normal'}`}
                    aria-hidden="true"
                  >
                    <span className="death-flash-ring" />
                    {fx.deathFx.isBoss && <span className="death-boss-wave" />}
                    {DEATH_SHARDS.map((shard) => (
                      <span
                        key={shard.id}
                        className="death-shard"
                        style={{
                          '--shard-angle': shard.angle,
                          '--shard-dist': shard.dist,
                          '--shard-delay': shard.delay,
                        }}
                      />
                    ))}
                  </div>
                )}

                <span className="parry-flash-badge" aria-hidden="true">⚡ PARRY!</span>

                {enemy.stance_state === 'warn' && (
                  <span className="enemy-state-overlay is-warn">👁 STANCE READY…</span>
                )}
                {enemy.stance_state === 'active' && (
                  <span className="enemy-state-overlay is-counter">⚠ HOLD FIRE!</span>
                )}
                {enemy.casting && (
                  <span className="enemy-state-overlay is-casting">
                    {isStunImmune ? '🔮 CASTING HEX…' : '🔮 HEX · ⚡ STUN!'}
                  </span>
                )}
              </div>

              {/* Impact bursts on enemy */}
              {enemyBursts.map((burst) => (
                <div key={burst.id} className={`impact-burst burst-${burst.variant}`} aria-hidden="true">
                  {renderBurstAccent(burst.variant)}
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
