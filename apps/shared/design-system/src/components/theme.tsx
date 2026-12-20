"use client";
import { useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import { ThemeContext } from "./theme-context";
import { resolveTheme, THEME_COOKIE, themePreference } from "./theme-preference";
import type { ThemePreference } from "./theme-preference";
import { Toggle } from "./ui/toggle";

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
