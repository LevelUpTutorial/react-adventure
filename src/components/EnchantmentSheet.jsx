/* Touch-friendly bottom sheet / modal for switching weapon enchantments mid-combat.
 * Opening this sheet automatically pauses the game loop via declarative `isPaused`. */
import PropTypes from 'prop-types';
import { ENCHANTMENT_LIST } from '../data/enchantments.js';

export default function EnchantmentSheet({ show, currentId, onSelect, onClose }) {
  if (!show) return null;

  return (
    <div className="rpg-modal-backdrop" onClick={onClose}>
      <div
        className="rpg-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Weapon Enchantment"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rpg-sheet-header">
          <div>
            <h3 className="rpg-sheet-title">Weapon Enchantment</h3>
            <p className="rpg-sheet-sub">Combat paused · Switching resets cooldown without losing combo</p>
          </div>
          <button type="button" className="rpg-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="enchant-grid">
          {ENCHANTMENT_LIST.map((ench) => {
            const active = ench.id === currentId;
            return (
              <button
                key={ench.id}
                type="button"
                className={`enchant-option ${active ? 'is-active' : ''}`}
                style={{ '--ench-accent': ench.accent }}
                onClick={() => onSelect(ench.id)}
              >
                <div className="enchant-option-head">
                  <span className="ench-dot" />
                  <span className="enchant-option-name">{ench.label}</span>
                  {active && <span className="enchant-active-badge">Active</span>}
                </div>
                <span className="enchant-option-desc">{ench.shortDesc}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

EnchantmentSheet.propTypes = {
  show: PropTypes.bool.isRequired,
  currentId: PropTypes.string.isRequired,
  onSelect: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};
