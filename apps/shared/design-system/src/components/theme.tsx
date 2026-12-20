"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Dropdown } from "./dropdown";
import { Icon } from "./icons";
import { resolveTheme, THEME_COOKIE, themePreference } from "./theme-preference";
import type { ThemePreference } from "./theme-preference";
import { Toggle } from "./ui/toggle";
import { cx } from "./utils";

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

const ThemeContext = createContext<{ preference: ThemePreference; /** The theme on screen right now (a System preference resolved). */ resolved: "light" | "dark"; setPreference: (value: ThemePreference) => void; setLock: (value: "light" | "dark" | null) => void } | null>(null);
/**
 * The theme context. `initialPreference` is the preference the server read from the `fxp_theme` cookie, so the controls render in their final state. Without it (a
 * prerendered page, which reads no cookie) the controls render as Dark, then take the preference THEME_INIT_SCRIPT put on `<html>` right after hydration; until then
 * nothing is applied or saved, so the visitor's cookie is never overwritten with the default.
 */
export function ThemeProvider({ initialPreference, children }: { initialPreference?: ThemePreference; children: ReactNode }) {
  const [preference, setPreference] = useState<ThemePreference>(initialPreference ?? "dark");
  const [known, setKnown] = useState(initialPreference !== undefined);
  const [lock, setLock] = useState<"light" | "dark" | null>(null);
  // Matches the server markup (System renders light until the browser's setting is known).
  const [resolved, setResolved] = useState<"light" | "dark">((initialPreference ?? "dark") === "dark" ? "dark" : "light");
  useEffect(() => {
    if (known) return;
    setPreference(themePreference(document.documentElement.dataset.themePreference));
    setKnown(true);
  }, [known]);
  useEffect(() => {
    if (!known) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const theme = lock ?? resolveTheme(preference, media.matches);
      document.documentElement.dataset.theme = theme;
      setResolved(theme);
      document.documentElement.dataset.themePreference = preference;
    };
    apply();
    document.cookie = `${THEME_COOKIE}=${preference}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [preference, lock, known]);
  function change(value: ThemePreference) {
    const theme = lock ?? resolveTheme(value, window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = theme;
    setResolved(theme);
    setPreference(value);
    setKnown(true);
  }
  return <ThemeContext.Provider value={{ preference, resolved, setPreference: change, setLock }}>{children}</ThemeContext.Provider>;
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

/**
 * Compact light/dark switch: one icon button on the shadcn/Radix Toggle, `aria-pressed` when dark is on. Both glyphs are in the markup and CSS shows the one
 * for the current theme, so a System preference never flashes or mismatches on hydration. Pressing it saves an explicit Light or Dark preference
 * (the same `fxp_theme` cookie as ThemeSelector).
 */
export function ThemeToggle({ className }: { className?: string }) {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error("ThemeToggle requires ThemeProvider.");
  const dark = theme.resolved === "dark";
  return (
    <Toggle className={"theme-toggle" + (className ? " " + className : "")} aria-label="Dark mode" pressed={dark} title={dark ? "Switch to light mode" : "Switch to dark mode"}
      onPressedChange={() => theme.setPreference(dark ? "light" : "dark")}>
      <Icon name="sun" size={20} className="theme-toggle__sun" />
      <Icon name="moon" size={20} className="theme-toggle__moon" />
    </Toggle>
  );
}

/** Keeps the page in one theme while mounted, whatever the visitor's saved preference is. */
export function ThemeLock({ theme = "light" }: { theme?: "light" | "dark" }) {
  const context = useContext(ThemeContext);
  const setLock = context?.setLock;
  useEffect(() => {
    if (!setLock) { document.documentElement.dataset.theme = theme; return; }
    setLock(theme);
    return () => setLock(null);
  }, [setLock, theme]);
  return null;
}
