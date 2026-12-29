/* Character Equipment 3x3 Grid & Stat Respec modal.
 * Fixes legacy Rules-of-Hooks violation (useState is now unconditionally called at top level). */
import { useState } from 'react';
import PropTypes from 'prop-types';
import { getItemImage } from '../assets/index.js';
import { summarizeEquippedAffixes } from '../data/affixes.js';
import { RARITY_META } from '../data/items.js';
import ListHeroStats from './ListHeroStats.jsx';

export default function CharacterInventoryDialog({
  show,
  hero,
  heroStats,
  legendaryEssence = 0,
  onClose,
  onUpgradeStat,
  onRefundStat,
}) {
  const [selectedSlot, setSelectedSlot] = useState(null);

  if (!show) return null;

  const essenceBalance = Math.max(0, Math.floor(Number(legendaryEssence) || 0));

  const inventoryGrid = [
    [null, { slot: 'helm', item: hero.helm }, { slot: 'amulet', item: hero.amulet }],
    [{ slot: 'sword', item: hero.sword }, { slot: 'armor', item: hero.armor }, { slot: 'ring', item: hero.ring }],
    [null, { slot: 'boots', item: hero.boots }, null],
  ];

  const inspectedItem = selectedSlot ? hero[selectedSlot] : null;
  const inspectedMeta = inspectedItem ? (RARITY_META[inspectedItem.itemRarity] || RARITY_META.common) : null;

  const activeAffixSummaries = summarizeEquippedAffixes(hero);

  return (
    <div className="rpg-modal-backdrop" onClick={onClose}>
      <div
        className="rpg-modal inventory-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Stats and Inventory"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rpg-modal-header inventory-header">
          <div>
            <h3 className="rpg-modal-title">Stats &amp; Inventory</h3>
            <span className="inventory-sub">Tap a gear slot to inspect · Free stat respec in City</span>
          </div>
          <div className="inventory-header-right">
            <span
              className="inventory-essence-pill"
              aria-label={`${essenceBalance} Legendary Essence`}
              title="Legendary Essence for same-slot Reforging"
            >
              ✨ {essenceBalance}
            </span>
            <button type="button" className="rpg-close-btn" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
        </div>

        <div className="rpg-modal-body inventory-body">
          {/* 3x3 Equipment Grid */}
          <div className="equip-grid">
            {inventoryGrid.map((row, rIdx) => (
              <div className="equip-row" key={rIdx}>
                {row.map((cell, cIdx) => {
                  if (!cell) {
                    return <div key={cIdx} className="equip-slot is-empty" />;
                  }
                  const meta = RARITY_META[cell.item.itemRarity] || RARITY_META.common;
                  const isSelected = selectedSlot === cell.slot;
                  const affixCount = (cell.item.affixes || []).length;
                  return (
                    <button
                      key={cIdx}
                      type="button"
                      className={`equip-slot ${isSelected ? 'is-selected' : ''}`}
                      style={{
                        borderColor: meta.color,
                        boxShadow: isSelected ? `0 0 18px ${meta.glow}` : undefined,
                      }}
                      onClick={() => setSelectedSlot(isSelected ? null : cell.slot)}
                    >
                      <img src={getItemImage(cell.item)} alt={cell.item.itemType} draggable={false} />
                      {affixCount > 0 && (
                        <span className="equip-affix-pip" title={`${affixCount} trigger affix${affixCount > 1 ? 'es' : ''}`}>
                          ✦{affixCount}
                        </span>
                      )}
                      <span className="equip-slot-label">{cell.item.itemType}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Selected Gear Inspector */}
          {inspectedItem && inspectedMeta && (
            <div className="item-inspector" style={{ borderColor: inspectedMeta.color }}>
              <div className="item-inspector-head">
                <strong>{inspectedItem.itemType}</strong>
                <span style={{ color: inspectedMeta.color }}>{inspectedMeta.label}</span>
              </div>
              <div className="item-inspector-stats">
                {(inspectedItem.statDescriptions || []).map((desc, idx) => (
                  <span key={idx}>{desc}</span>
                ))}
              </div>
              {(inspectedItem.affixes || []).length > 0 && (
                <div className="item-inspector-affixes">
                  {inspectedItem.affixes.map((affix) => (
                    <span key={affix.id} className="inspector-affix-line">
                      ✦ {affix.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Active Equipped Trigger Affixes Overview (aggregated per trigger type) */}
          {activeAffixSummaries.length > 0 && (
            <div className="equipped-affixes-panel">
              <span className="equipped-affixes-title">Active Gear Triggers ({activeAffixSummaries.length})</span>
              <div className="equipped-affixes-list">
                {activeAffixSummaries.map((entry) => (
                  <span key={entry.id} className="equipped-affix-row">
                    <span>✦ {entry.label}</span>
                    {entry.isCapped && (
                      <span className="affix-max-badge" title="Trigger stacking cap reached">
                        MAX
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Hero Stats & Respec Controls */}
          <ListHeroStats
            hero={hero}
            heroStats={heroStats}
            onUpgrade={onUpgradeStat}
            onRefund={onRefundStat}
            showButtons
          />
        </div>

        <div className="rpg-modal-footer">
          <button type="button" className="rpg-btn rpg-btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

CharacterInventoryDialog.propTypes = {
  show: PropTypes.bool.isRequired,
  hero: PropTypes.object.isRequired,
  heroStats: PropTypes.object.isRequired,
  legendaryEssence: PropTypes.number,
  onClose: PropTypes.func.isRequired,
  onUpgradeStat: PropTypes.func.isRequired,
  onRefundStat: PropTypes.func.isRequired,
};
