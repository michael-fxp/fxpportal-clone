"use client";
import type { ReactNode } from "react";
import { useRef } from "react";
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
type Tab = { label: string; value: string; disabled?: boolean; hint?: string };

/**
 * Pill tabs with roving tabindex and arrow, Home and End key navigation. `variant="underline"` is the flat strip of a detail page (plan 0068):
 * the chosen tab is underlined in gold and the strip scrolls sideways when the tabs do not fit.
 */
export function Tabs({ tabs, active, onChange, children, id = "fxp-tabs", panelId, label = "Sections", variant = "pill" }: { tabs?: Tab[]; active?: string; onChange?: (value: string) => void; children?: ReactNode; id?: string; panelId?: string; label?: string; variant?: "pill" | "underline" }) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  if (!tabs) return <nav className="fxp-row" aria-label={label}>{children}</nav>;
  const selected = Math.max(0, tabs.findIndex(tab => tab.value === active));
  return (
    <div className={variant === "underline" ? "tabs tabs--underline" : "tabs"} role="tablist" aria-label={label}>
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
          }}>{tab.label}</button>
      ))}
    </div>
  );
}

/** Thin progress bar on the shadcn/Radix Progress. Values clamp to 0–100. */
export function Progress({ value, label = "Progress" }: { value: number; label?: string }) {
  const safe = Math.min(100, Math.max(0, value));
  return <ProgressPrimitive className="wizard-track" aria-label={label} value={safe} indicatorClassName="wizard-fill" indicatorStyle={{ width: safe + "%" }} />;
}
