/* Touch-friendly bottom sheet for activating Combo-Spending Skills mid-combat.
 * Opening this sheet automatically pauses combat via declarative `isPaused`.
 * Renders four unmistakably distinct card states: Ready, Active (pulsing aura +
 * depleting duration bar), Cooldown (desaturated slate + sweeping cooldown curtain),
 * and Insufficient Combo (dimmed, no glow/pulse/bar). */
import PropTypes from 'prop-types';
import { getEffectiveSkillRefund } from '../data/affixes.js';
import { SKILL_LIST } from '../data/skills.js';

export default function SkillsSheet({
  show,
  combo,
  skills,
  skillRefund = 0,
  isInCombat,
  onUseSkill,
  onClose,
}) {
  if (!show) return null;

  const activeMap = skills?.active || {};
  const cooldownMap = skills?.cooldowns || {};

  return (
    <div className="rpg-modal-backdrop" onClick={onClose}>
      <div
        className="rpg-sheet skills-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Combo Skills"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rpg-sheet-header">
          <div>
            <h3 className="rpg-sheet-title">Combo Skills · {combo}x Available</h3>
            <p className="rpg-sheet-sub">
              Combat paused · Different skills run in parallel · Spend Combo or hold for Escalation DPS
              {skillRefund > 0 ? ` (+${skillRefund}x Refund Equipped, max 50% cost)` : ''}
            </p>
          </div>
          <button type="button" className="rpg-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="skills-grid">
          {SKILL_LIST.map((skill) => {
            const activeMs = Math.max(0, Number(activeMap[skill.id]) || 0);
            const cooldownMs = Math.max(0, Number(cooldownMap[skill.id]) || 0);
            const isActive = activeMs > 0;
            const isOnCooldown = !isActive && cooldownMs > 0;
            const hasEnoughCombo = combo >= skill.comboCost;
            const isReady = isInCombat && !isActive && !isOnCooldown && hasEnoughCombo;
            const effectiveRefund = getEffectiveSkillRefund(skillRefund, skill.comboCost);

            const activeRatio = isActive && skill.durationMs > 0
              ? Math.max(0, Math.min(1, activeMs / skill.durationMs))
              : 0;
            const cooldownRatio = isOnCooldown && skill.cooldownMs > 0
              ? Math.max(0, Math.min(1, cooldownMs / skill.cooldownMs))
              : 0;

            const activeSecs = Math.max(1, Math.ceil(activeMs / 1000));
            const cooldownSecs = Math.max(0.1, cooldownMs / 1000).toFixed(1);

            let stateClass = 'is-insufficient';
            if (isActive) {
              stateClass = `is-active theme-${skill.theme}`;
            } else if (isOnCooldown) {
              stateClass = 'is-cooldown';
            } else if (isReady) {
              stateClass = `is-ready theme-${skill.theme}`;
            }

            return (
              <button
                key={skill.id}
                type="button"
                className={`skill-option ${stateClass}`}
                style={{ '--skill-accent': skill.accent }}
                disabled={!isReady}
                aria-disabled={!isReady}
                onClick={() => onUseSkill(skill.id)}
              >
                {isActive && (
                  <span className="skill-active-glow" aria-hidden="true" />
                )}
                {isOnCooldown && (
                  <span
                    className="skill-cooldown-curtain"
                    style={{ transform: `scaleX(${cooldownRatio})` }}
                    aria-hidden="true"
                  />
                )}

                <div className="skill-option-content">
                  <div className="skill-option-head">
                    <span className="skill-hotkey" aria-hidden="true">{skill.hotkey}</span>
                    <span className="skill-icon" aria-hidden="true">{skill.icon}</span>
                    <span className="skill-option-name">{skill.name}</span>

                    <span className="skill-badge-group">
                      {isActive ? (
                        <>
                          <span className="skill-cost-mini">{skill.comboCost}x</span>
                          <span className={`skill-status-badge is-active theme-${skill.theme}`}>
                            ACTIVE · {activeSecs}s
                          </span>
                        </>
                      ) : isOnCooldown ? (
                        <>
                          <span className="skill-cost-mini">{skill.comboCost}x</span>
                          <span className="skill-status-badge is-cooldown">
                            ⏳ CD · {cooldownSecs}s
                          </span>
                        </>
                      ) : (
                        <span className={`skill-cost-badge ${isReady ? 'can-afford' : 'is-insufficient'}`}>
                          {skill.comboCost}x Combo{effectiveRefund > 0 ? ` (-${effectiveRefund}x)` : ''}
                        </span>
                      )}
                    </span>
                  </div>
                  <span className="skill-option-desc">{skill.baseDesc}</span>
                </div>

                {isActive && (
                  <span className="skill-active-bar-track" aria-hidden="true">
                    <span
                      className={`skill-active-bar-fill theme-${skill.theme}`}
                      style={{ transform: `scaleX(${activeRatio})` }}
                    />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

SkillsSheet.propTypes = {
  show: PropTypes.bool.isRequired,
  combo: PropTypes.number.isRequired,
  skills: PropTypes.shape({
    active: PropTypes.object,
    cooldowns: PropTypes.object,
  }),
  skillRefund: PropTypes.number,
  isInCombat: PropTypes.bool.isRequired,
  onUseSkill: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};
