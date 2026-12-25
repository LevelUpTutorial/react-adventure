/* Mobile-first side-by-side Equipped vs. Dropped gear comparison modal with Trigger Affixes. */
import PropTypes from 'prop-types';
import { getItemImage } from '../assets/index.js';
import { ITEM_SLOT_KEYS, RARITY_META } from '../data/items.js';

export default function LootPopup({ show, hero, newItem, onEquip, onKeep }) {
  if (!show || !newItem) return null;

  const slotKey = ITEM_SLOT_KEYS[newItem.itemType];
  const currentItem = slotKey ? hero[slotKey] : null;
  if (!currentItem) return null;

  const statKeys = Object.keys(newItem.itemStats || {});
  const isSingleStat = statKeys.length === 1;
  const primaryKey = statKeys[0];
  const isBetter = isSingleStat
    && (newItem.itemStats[primaryKey] || 0) > (currentItem.itemStats?.[primaryKey] || 0);

  const oldMeta = RARITY_META[currentItem.itemRarity] || RARITY_META.common;
  const newMeta = RARITY_META[newItem.itemRarity] || RARITY_META.common;
  const oldAffixes = currentItem.affixes || [];
  const newAffixes = newItem.affixes || [];

  return (
    <div className="rpg-modal-backdrop loot-modal-backdrop">
      <div
        className={`rpg-modal loot-modal rarity-${newItem.itemRarity || 'common'}`}
        style={{ '--rarity-color': newMeta.color, '--rarity-glow': newMeta.glow }}
        role="dialog"
        aria-modal="true"
        aria-label={`New ${newItem.itemType}`}
      >
        <div
          className="rpg-modal-header"
          style={{ background: newMeta.bg }}
        >
          <div>
            <span className="loot-kicker">{newMeta.label} Drop</span>
            <h3 className="rpg-modal-title">New {newItem.itemType}</h3>
          </div>
          {isSingleStat && (
            <span className={`loot-verdict ${isBetter ? 'is-upgrade' : 'is-downgrade'}`}>
              {isBetter ? '▲ Base Stat' : '▼ Base Stat'}
            </span>
          )}
        </div>

        <div className="loot-compare-grid">
          {/* Equipped Item */}
          <div className="loot-item-col">
            <span className="loot-col-heading">Equipped</span>
            <div className="loot-icon-frame" style={{ borderColor: oldMeta.color, boxShadow: `0 0 14px ${oldMeta.glow}` }}>
              <img src={getItemImage(currentItem)} alt="Equipped item" draggable={false} />
            </div>
            <span className="loot-rarity" style={{ color: oldMeta.color }}>{oldMeta.label}</span>
            <div className="loot-stats-list">
              {(currentItem.statDescriptions || []).map((desc, idx) => (
                <p key={idx}>{desc}</p>
              ))}
            </div>
            {oldAffixes.length > 0 && (
              <div className="loot-affix-list">
                {oldAffixes.map((affix) => (
                  <span key={affix.id} className="loot-affix-chip">✦ {affix.label}</span>
                ))}
              </div>
            )}
          </div>

          {/* New Item */}
          <div className="loot-item-col is-new">
            <span className="loot-col-heading">New {newItem.itemType}</span>
            <div className="loot-icon-frame" style={{ borderColor: newMeta.color, boxShadow: `0 0 18px ${newMeta.glow}` }}>
              <img src={getItemImage(newItem)} alt="New item" draggable={false} />
            </div>
            <span className="loot-rarity" style={{ color: newMeta.color }}>{newMeta.label}</span>
            <div className="loot-stats-list">
              {(newItem.statDescriptions || []).map((desc, idx) => (
                <p key={idx}>{desc}</p>
              ))}
            </div>
            {newAffixes.length > 0 && (
              <div className="loot-affix-list">
                {newAffixes.map((affix) => (
                  <span key={affix.id} className="loot-affix-chip is-new">✦ {affix.label}</span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="loot-actions">
          <button
            type="button"
            className={`rpg-btn ${isSingleStat && !isBetter && newAffixes.length <= oldAffixes.length ? 'rpg-btn-primary' : 'rpg-btn-secondary'}`}
            onClick={onKeep}
          >
            Keep Equipped
          </button>
          <button
            type="button"
            className={`rpg-btn ${isSingleStat && !isBetter && newAffixes.length <= oldAffixes.length ? 'rpg-btn-secondary' : 'rpg-btn-success'}`}
            onClick={onEquip}
          >
            Equip {newItem.itemType}
          </button>
        </div>
      </div>
    </div>
  );
}

LootPopup.propTypes = {
  show: PropTypes.bool.isRequired,
  hero: PropTypes.object.isRequired,
  newItem: PropTypes.object,
  onEquip: PropTypes.func.isRequired,
  onKeep: PropTypes.func.isRequired,
};
