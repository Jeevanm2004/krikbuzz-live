import { useRef, type KeyboardEvent } from 'react';
import type { ActiveTab } from '../types';

interface TabNavProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
}

const TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'live', label: 'Live Feed' },
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Fan Chat' },
  { id: 'ask', label: 'Ask AI' }
];

export function TabNav({ activeTab, onChangeTab }: TabNavProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TABS.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      onChangeTab(TABS[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      role="tablist"
      aria-label="Match centre sections"
      className="card-elevated grid grid-cols-4 gap-gutter-xs p-gutter-xs bg-surface-container border border-outline rounded-md transition-colors duration-200"
    >
      {TABS.map((tab, idx) => {
        const selected = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            id={`tab-${tab.id}`}
            role="tab"
            type="button"
            aria-selected={selected}
            aria-controls={`panel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChangeTab(tab.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`min-h-[44px] px-gutter-xs rounded font-body text-label-sm flex items-center justify-center cursor-pointer transition-all duration-150 active:scale-[0.96] ${
              selected
                ? 'bg-pitch-emerald text-on-pitch-emerald font-semibold shadow-sm'
                : 'bg-transparent text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
