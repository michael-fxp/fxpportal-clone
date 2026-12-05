"use client";
import { useRef } from "react";
import type { ReactNode } from "react";
import { tabTarget } from "./navigation";
import { cx } from "./utils";

export type AttachedTab = {
  value: string;
  label: string;
  /** Optional gold indicator dot (for example, a configured currency). */
  indicated?: boolean;
  /** Accessible suffix announced when `indicated` is true (for example, "configured"). */
  indicatorLabel?: string;
  disabled?: boolean;
};

/**
 * Horizontal tablist attached seamlessly to a single bordered panel (Finder / folder-tab pattern).
 * Supports roving `tabIndex`, Left/Right/Home/End keyboard navigation, horizontal scrolling on narrow viewports,
 * and an optional gold indicator dot per tab.
 */
export function AttachedTabPanel({
  tabs, active, onChange, label, id = "fxp-attached-tabs", mono = false, className, panelClassName, children,
}: {
  tabs: readonly AttachedTab[];
  active: string;
  onChange: (value: string) => void;
  label: string;
  id?: string;
  mono?: boolean;
  className?: string;
  panelClassName?: string;
  children: ReactNode;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = Math.max(0, tabs.findIndex(tab => tab.value === active));
  const selectedTab = tabs[selected];
  const panelId = `${id}-panel`;
  return (
    <div className={cx("ds-attached-tabs", className)}>
      <div className="ds-attached-tabs__list" role="tablist" aria-label={label}>
        {tabs.map((tab, index) => {
          const isSelected = index === selected;
          const tabId = `${id}-tab-${tab.value}`;
          return (
            <button
              key={tab.value}
              ref={element => { buttons.current[index] = element; }}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={panelId}
              aria-label={tab.indicated && tab.indicatorLabel ? `${tab.label}, ${tab.indicatorLabel}` : undefined}
              tabIndex={isSelected ? 0 : -1}
              disabled={tab.disabled}
              data-tab-value={tab.value}
              data-indicated={tab.indicated ? "true" : undefined}
              className={cx("ds-attached-tabs__tab", mono && "ds-attached-tabs__tab--mono")}
              onClick={() => { if (!tab.disabled) onChange(tab.value); }}
              onKeyDown={event => {
                const enabled = tabs.map((item, position) => (item.disabled ? -1 : position)).filter(position => position >= 0);
                const next = enabled[tabTarget(enabled.indexOf(index), event.key, enabled.length)];
                if (next === undefined || next === index) return;
                event.preventDefault();
                onChange(tabs[next].value);
                buttons.current[next]?.focus();
              }}
            >
              <span>{tab.label}</span>
              {tab.indicated && <span className="ds-attached-tabs__dot" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={selectedTab ? `${id}-tab-${selectedTab.value}` : undefined}
        className={cx("ds-attached-tabs__panel", panelClassName)}
      >
        {children}
      </div>
    </div>
  );
}
