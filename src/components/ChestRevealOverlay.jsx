/* React-driven loot chest reveal overlay (replaces direct document.body mutations).
 * Tap anywhere to open immediately, or let it auto-advance to LootPopup. */
import PropTypes from 'prop-types';
import { getChestImage } from '../assets/index.js';
import { RARITY_META } from '../data/items.js';

const SPARKLES = Array.from({ length: 16 }, (_, idx) => ({
  id: idx,
  angle: `${(idx / 16) * 360}deg`,
  delay: `${(idx % 4) * 70}ms`,
}));

export default function ChestRevealOverlay({ loot, onSkip }) {
  if (!loot) return null;
  const meta = RARITY_META[loot.itemRarity] || RARITY_META.common;

  return (
    <div
      className="chest-overlay"
      style={{ '--rarity-color': meta.color, '--rarity-glow': meta.glow }}
      onClick={onSkip}
    >
      <div className="chest-stage">
        <div className="chest-aura" />
        {SPARKLES.map((s) => (
          <span
            key={s.id}
            className="chest-spark"
            style={{ '--spark-angle': s.angle, '--spark-delay': s.delay }}
          />
        ))}
        <img
          src={getChestImage(loot.itemRarity)}
          alt={`${meta.label} Chest`}
          className="chest-sprite"
          draggable={false}
        />
        <span className="chest-label">{meta.label} Loot!</span>
        <span className="chest-tap-hint">Tap to open</span>
      </div>
    </div>
  );
}

ChestRevealOverlay.propTypes = {
  loot: PropTypes.shape({
    itemRarity: PropTypes.string.isRequired,
    itemType: PropTypes.string.isRequired,
  }),
  onSkip: PropTypes.func.isRequired,
};
