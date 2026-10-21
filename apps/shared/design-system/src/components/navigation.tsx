"use client";
import type { ReactNode } from "react";
import { useRef } from "react";

export function tabTarget(current: number, key: string, length: number) {
  if (!length) return 0;
  if (key === "ArrowRight") return (current + 1) % length;
  if (key === "ArrowLeft") return (current - 1 + length) % length;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return current;
}

type Tab = { label: string; value: string };

/** Pill tabs with roving tabindex and arrow, Home and End key navigation. */
export function Tabs({ tabs, active, onChange, children, id = "fxp-tabs", panelId, label = "Sections" }: { tabs?: Tab[]; active?: string; onChange?: (value: string) => void; children?: ReactNode; id?: string; panelId?: string; label?: string }) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  if (!tabs) return <nav className="fxp-row" aria-label={label}>{children}</nav>;
  const selected = Math.max(0, tabs.findIndex(tab => tab.value === active));
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((tab, index) => (
        <button key={tab.value} ref={element => { buttons.current[index] = element; }} className="tab" type="button" id={`${id}-tab-${tab.value}`} role="tab"
          tabIndex={index === selected ? 0 : -1} aria-selected={index === selected} aria-controls={panelId}
          onClick={() => onChange?.(tab.value)}
          onKeyDown={event => {
            const next = tabTarget(index, event.key, tabs.length);
            if (next === index) return;
            event.preventDefault();
            onChange?.(tabs[next].value);
            buttons.current[next]?.focus();
          }}>{tab.label}</button>
      ))}
    </div>
  );
}

/** Thin progress bar. Values clamp to 0–100. */
export function Progress({ value, label = "Progress" }: { value: number; label?: string }) {
  const safe = Math.min(100, Math.max(0, value));
  return (
    <div className="wizard-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={safe}>
      <div className="wizard-fill" style={{ width: safe + "%" }} />
    </div>
  );
}
