"use client";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { Progress as ProgressPrimitive } from "./ui/progress";

export function tabTarget(current: number, key: string, length: number) {
  if (!length) return 0;
  if (key === "ArrowRight") return (current + 1) % length;
  if (key === "ArrowLeft") return (current - 1 + length) % length;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return current;
}

/** A disabled tab is shown but cannot be chosen (for a section that is not built yet). `hint` explains why on hover. */
type Tab = { label: string; value: string; disabled?: boolean; hint?: string;
  /** Issue #153: a number after the label (for example the players in a list). Screen readers hear `countLabel` when given ("Active, 149 players"), else "Active, 149". */
  count?: number; countLabel?: string };

/**
 * Pill tabs with roving tabindex and arrow, Home and End key navigation. `variant="underline"` is the flat strip of a detail page (plan 0068):
 * the chosen tab is underlined in gold and the strip scrolls sideways when the tabs do not fit. `variant="folder"` (the Player Detail Stitch mockup) is a pill strip in a tab-shaped box
 * that joins the card under it (give that card no top-left corner); it also scrolls sideways when the tabs do not fit.
 */
export function Tabs({ tabs, active, onChange, children, id = "fxp-tabs", panelId, label = "Sections", variant = "pill" }: { tabs?: Tab[]; active?: string; onChange?: (value: string) => void; children?: ReactNode; id?: string; panelId?: string; label?: string; variant?: "pill" | "underline" | "folder" }) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  if (!tabs) return <nav className="fxp-row" aria-label={label}>{children}</nav>;
  const selected = Math.max(0, tabs.findIndex(tab => tab.value === active));
  return (
    <div className={variant === "underline" ? "tabs tabs--underline" : variant === "folder" ? "tabs tabs--folder" : "tabs"} role="tablist" aria-label={label}>
      {tabs.map((tab, index) => (
        <button key={tab.value} ref={element => { buttons.current[index] = element; }} className="tab" type="button" id={`${id}-tab-${tab.value}`} role="tab"
          tabIndex={index === selected ? 0 : -1} aria-selected={index === selected} aria-controls={panelId} disabled={tab.disabled} title={tab.disabled ? tab.hint : undefined}
          onClick={() => { if (!tab.disabled) onChange?.(tab.value); }}
          onKeyDown={event => {
            // Arrow keys move between the tabs that can be chosen.
            const enabled = tabs.map((item, position) => (item.disabled ? -1 : position)).filter(position => position >= 0);
            const next = enabled[tabTarget(enabled.indexOf(index), event.key, enabled.length)];
            if (next === undefined || next === index) return;
            event.preventDefault();
            onChange?.(tabs[next].value);
            buttons.current[next]?.focus();
          }} aria-label={tab.count === undefined ? undefined : `${tab.label}, ${tab.countLabel ?? tab.count}`}>{tab.label}{tab.count !== undefined && <span className="tab__count" aria-hidden="true">{tab.count}</span>}</button>
      ))}
    </div>
  );
}

/** Thin progress bar on the shadcn/Radix Progress. Values clamp to 0–100. */
export function Progress({ value, label = "Progress" }: { value: number; label?: string }) {
  const safe = Math.min(100, Math.max(0, value));
  return <ProgressPrimitive className="wizard-track" aria-label={label} value={safe} indicatorClassName="wizard-fill" indicatorStyle={{ width: safe + "%" }} />;
}

/**
 * Tabs that each show their own panel (portal UI refresh: Approvals has Table and Monthly Report). The chosen tab is kept in the address as `?{param}=value`, so a reload or a shared
 * link opens the same tab; the first tab leaves the address clean. Every panel is rendered on the server and only the chosen one is shown.
 */
export function PanelTabs({ panels, initial, param = "tab", label = "Sections", id = "fxp-panel-tabs", variant = "underline" }: {
  panels: { value: string; label: string; content: ReactNode }[]; initial?: string; param?: string; label?: string; id?: string; variant?: "pill" | "underline";
}) {
  const [active, setActive] = useState(panels.some(panel => panel.value === initial) ? initial! : panels[0]?.value);
  function choose(value: string) {
    setActive(value);
    const url = new URL(window.location.href);
    if (value === panels[0]?.value) url.searchParams.delete(param); else url.searchParams.set(param, value);
    window.history.replaceState(window.history.state, "", url);
  }
  return (
    <div className="ds-panel-tabs">
      <Tabs tabs={panels.map(({ value, label: text }) => ({ value, label: text }))} active={active} onChange={choose} id={id} panelId={`${id}-panel`} label={label} variant={variant} />
      {panels.map(panel => (
        <div key={panel.value} id={panel.value === active ? `${id}-panel` : undefined} role="tabpanel" aria-labelledby={`${id}-tab-${panel.value}`} hidden={panel.value !== active} className="ds-panel-tabs__panel">{panel.content}</div>
      ))}
    </div>
  );
}
