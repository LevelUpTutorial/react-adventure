/* Compact, constant-driven Mechanics Guide modal accessible from the top HUD.
 * Opening this modal pauses combat via declarative `isPaused` in useGameEngine. */
import { useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import {
  GUIDE_TAB_IDS,
  buildMechanicsGuide,
  filterMechanicsGuide,
} from '@/data/mechanicsGuide.js';

export default function MechanicsGuideModal({ show, isInCombat, onClose }) {
  const [activeTabId, setActiveTabId] = useState(GUIDE_TAB_IDS.RHYTHM);
  const [searchQuery, setSearchQuery] = useState('');

  // Derive live guide tabs from current constants whenever the modal opens
  const tabs = useMemo(() => (show ? buildMechanicsGuide() : []), [show]);

  useEffect(() => {
    if (!show) {
      setSearchQuery('');
      return undefined;
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [show, onClose]);

  if (!show) return null;

  const activeTab = tabs.find((tab) => tab.id === activeTabId) || tabs[0];
  const filteredItems = filterMechanicsGuide(tabs, searchQuery);
  const isSearching = filteredItems !== null;
  const visibleItems = isSearching ? filteredItems : (activeTab?.items || []);

  return (
    <div
      className="rpg-modal-backdrop guide-modal-backdrop"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="rpg-modal mechanics-guide-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mechanics-guide-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rpg-modal-header mechanics-guide-header">
          <div className="mechanics-guide-heading">
            <h3 id="mechanics-guide-title" className="rpg-modal-title">
              📖 Mechanics Guide
            </h3>
            <p className="mechanics-guide-sub">
              {isInCombat ? 'Combat paused · Live rule values' : 'Quick reference · Live rule values'}
            </p>
          </div>
          <button
            type="button"
            className="rpg-close-btn mechanics-guide-close"
            onClick={onClose}
            aria-label="Close mechanics guide"
          >
            ×
          </button>
        </div>

        <div className="mechanics-guide-controls">
          <div className="mechanics-guide-tabs" role="tablist" aria-label="Guide sections">
            {tabs.map((tab) => {
              const isSelected = !isSearching && activeTab?.id === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`guide-tab-pill ${isSelected ? 'is-active' : ''}`}
                  onClick={() => {
                    setActiveTabId(tab.id);
                    if (searchQuery) setSearchQuery('');
                  }}
                >
                  <span className="guide-tab-icon" aria-hidden="true">{tab.icon}</span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="mechanics-guide-search">
            <input
              type="search"
              className="guide-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter (e.g. parry, burn, frostbit, cap)..."
              aria-label="Filter mechanics"
            />
            {searchQuery && (
              <button
                type="button"
                className="guide-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label="Clear filter"
              >
                ×
              </button>
            )}
          </div>
        </div>

        <div
          className="rpg-modal-body mechanics-guide-body"
          role={isSearching ? undefined : 'tabpanel'}
          aria-label={isSearching ? 'Filtered mechanics' : activeTab?.label}
        >
          {visibleItems.length === 0 ? (
            <p className="guide-empty-state">No mechanics match &ldquo;{searchQuery.trim()}&rdquo;.</p>
          ) : (
            <ul className="guide-item-list">
              {visibleItems.map((item) => (
                <li
                  key={item.id}
                  className="guide-item-card"
                  style={{ '--guide-accent': item.accent }}
                >
                  <div className="guide-item-head">
                    <span className="guide-item-badge">{item.badge}</span>
                    <span className="guide-item-title">{item.title}</span>
                    {isSearching && item.tabLabel && (
                      <span className="guide-item-tab-tag">{item.tabLabel}</span>
                    )}
                  </div>
                  <p className="guide-item-summary">{item.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

MechanicsGuideModal.propTypes = {
  show: PropTypes.bool.isRequired,
  isInCombat: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
};
