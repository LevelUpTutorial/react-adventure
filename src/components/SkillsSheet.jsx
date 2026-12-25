/* Touch-friendly bottom sheet for activating Combo-Spending Skills mid-combat.
 * Opening this sheet automatically pauses combat via declarative `isPaused`. */
import PropTypes from 'prop-types';
import { getEffectiveSkillRefund } from '../data/affixes.js';
import { SKILL_LIST, getSkillEnchantmentNote } from '../data/skills.js';

export default function SkillsSheet({
  show,
  combo,
  enchantmentId,
  skillRefund,
  isInCombat,
  onUseSkill,
  onClose,
}) {
  if (!show) return null;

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
              Combat paused · Spend Combo for tactical bursts or keep it for Escalation DPS
              {skillRefund > 0 ? ` (+${skillRefund}x Refund Equipped, max 50% cost)` : ''}
            </p>
          </div>
          <button type="button" className="rpg-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="skills-grid">
          {SKILL_LIST.map((skill) => {
            const canAfford = isInCombat && combo >= skill.comboCost;
            const enchNote = getSkillEnchantmentNote(skill.id, enchantmentId);
            const effectiveRefund = getEffectiveSkillRefund(skillRefund, skill.comboCost);
            return (
              <button
                key={skill.id}
                type="button"
                className={`skill-option ${canAfford ? 'is-ready' : 'is-locked'}`}
                style={{ '--skill-accent': skill.accent }}
                disabled={!canAfford}
                onClick={() => onUseSkill(skill.id)}
              >
                <div className="skill-option-head">
                  <span className="skill-icon" aria-hidden="true">{skill.icon}</span>
                  <span className="skill-option-name">{skill.name}</span>
                  <span className={`skill-cost-badge ${canAfford ? 'can-afford' : ''}`}>
                    {skill.comboCost}x Combo{effectiveRefund > 0 ? ` (-${effectiveRefund}x)` : ''}
                  </span>
                </div>
                <span className="skill-option-desc">{skill.baseDesc}</span>
                {enchNote && (
                  <span className="skill-ench-note">✦ {enchNote}</span>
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
  enchantmentId: PropTypes.string.isRequired,
  skillRefund: PropTypes.number,
  isInCombat: PropTypes.bool.isRequired,
  onUseSkill: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};
