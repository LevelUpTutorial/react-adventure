/* Center-stage battle arena for mobile & tablet.
 * Renders Hero & Enemy portraits with conflict-free GPU motion/flash/telegraph layers,
 * HP & Shield bars, compact Enemy Archetype badges, Shield Break & Death Shatter FX,
 * Enchantment Swap & Combo Aegis flares, and non-overlapping bottom status banner. */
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
import { ARCHETYPE_FLURRY, getEnemyArchetype } from '../data/enemyArchetypes.js';
import { RARITY_META } from '../data/items.js';
import { getEnemyChillSlowPct, isEnemyBrittle } from '../engine/combat.js';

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
  const enemyHpPct = enemy && enemy.health_full > 0
    ? Math.max(0, Math.min(100, (enemyHp / enemy.health_full) * 100))
    : 0;
  const enemyShield = enemy ? Math.ceil(Math.max(0, enemy.shield || 0)) : 0;
  const enemyShieldFull = enemy ? Math.max(1, enemy.shield_full || 1) : 1;
  const enemyShieldPct = enemyShield > 0
    ? Math.max(0, Math.min(100, (enemyShield / enemyShieldFull) * 100))
    : 0;

  const chillPct = getEnemyChillSlowPct(enemy);
  const enemyBrittle = isEnemyBrittle(enemy);
  const burnTicks = enemy?.burn_ticks || 0;
  const burnStacks = burnTicks > 0 ? Math.max(1, enemy?.burn_stacks || 1) : 0;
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
              <div className="enemy-shield-track" title="50% damage reduction until broken (Fire pierces 30% HP & deals 75% to shield)">
                <div className="enemy-shield-fill" style={{ width: `${enemyShieldPct}%` }} />
                <span className="enemy-shield-text">🛡 {enemyShield} / {enemy.shield_full} (-50% DMG)</span>
              </div>
            )}

            {/* Compact Enemy Status & Archetype Row */}
            <div className="enemy-archetype-row">
              <div className="enemy-status-badges">
                {chillPct > 0 && (
                  <span
                    className={enemyBrittle ? 'enemy-brittle-badge' : 'enemy-slow-badge'}
                    title={enemyBrittle
                      ? 'Brittle: -40% enemy speed & +20% bonus damage from all sources'
                      : `Chilled: -${chillPct}% enemy attack speed`}
                  >
                    {enemyBrittle ? '❄️ BRITTLE +20%' : `❄️ -${chillPct}%`}
                  </span>
                )}

                <span
                  className="enemy-archetype-badge"
                  style={{ '--arch-color': archMeta.color, '--arch-bg': archMeta.bg }}
                  title={archMeta.shortHint}
                >
                  {archMeta.badge}
                  {enemy.enraged ? ' · P2' : ''}
                </span>

                {burnTicks > 0 && (
                  <span className="enemy-burn-badge" title={`Burning: ${burnStacks} stacks (${burnTicks}s), ignores shields`}>
                    🔥×{burnStacks} {burnTicks}s
                  </span>
                )}

                {isStunImmune && (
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
                  <span
                    className="enemy-heavy-warn"
                    title={isStunImmune ? 'Heavy Slam incoming — Parry!' : 'Heavy Slam channeling — Strike with ⚡ Lightning to interrupt!'}
                  >
                    {isStunImmune ? '💥 HEAVY' : '💥 HEAVY · ⚡ STUN'}
                  </span>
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
