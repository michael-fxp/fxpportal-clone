"use client";
import { useContext, useRef } from "react";
import { Dropdown } from "./dropdown";
import { ThemeContext } from "./theme-context";
import type { ThemePreference } from "./theme-preference";
import { cx } from "./utils";

// Issue #660: apart from ./theme.tsx, whose ThemeProvider is in every page's root layout, so the Dropdown (Radix Select) loads only on the settings pages that show it.
export const THEME_OPTIONS = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const;

/** Keyboard navigation target for the segmented theme radiogroup (arrows wrap, Home/End jump to ends). */
export function themeRadioTarget(current: number, key: string, length: number): number {
  if (!length) return -1;
  if (key === "ArrowRight" || key === "ArrowDown") return (current + 1) % length;
  if (key === "ArrowLeft" || key === "ArrowUp") return (current - 1 + length) % length;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return -1;
}

export function ThemeSelector({ variant = "dropdown", labelledBy, label = "Color theme", className }: {
  variant?: "dropdown" | "segmented";
  labelledBy?: string;
  label?: string;
  className?: string;
} = {}) {
  const theme = useContext(ThemeContext);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  if (!theme) throw new Error("ThemeSelector requires ThemeProvider.");
  if (variant === "segmented") {
    return (
      <div
        className={cx("ds-theme-radio", className)}
        role="radiogroup"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : label}
      >
        {THEME_OPTIONS.map((option, index) => {
          const active = theme.preference === option.value;
          return (
            <button
              key={option.value}
              ref={element => { buttons.current[index] = element; }}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              data-theme-option={option.value}
              className="ds-theme-radio__option"
              onClick={() => theme.setPreference(option.value)}
              onKeyDown={event => {
                const next = themeRadioTarget(index, event.key, THEME_OPTIONS.length);
                if (next < 0 || next === index) return;
                event.preventDefault();
                theme.setPreference(THEME_OPTIONS[next].value);
                buttons.current[next]?.focus();
              }}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    );
  }
  return <Dropdown className={className} aria-label={label} value={theme.preference} options={[...THEME_OPTIONS]} onChange={value => theme.setPreference(value as ThemePreference)} />;
}
