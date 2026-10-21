"use client";
import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Dropdown } from "./dropdown";
import { resolveTheme, THEME_COOKIE } from "./theme-preference";
import type { ThemePreference } from "./theme-preference";

const ThemeContext = createContext<{ preference: ThemePreference; setPreference: (value: ThemePreference) => void } | null>(null);
export function ThemeProvider({ initialPreference = "system", children }: { initialPreference?: ThemePreference; children: ReactNode }) {
  const [preference, setPreference] = useState(initialPreference);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = resolveTheme(preference, media.matches);
      document.documentElement.dataset.themePreference = preference;
    };
    apply();
    document.cookie = `${THEME_COOKIE}=${preference}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [preference]);
  function change(value: ThemePreference) {
    document.documentElement.dataset.theme = resolveTheme(value, window.matchMedia("(prefers-color-scheme: dark)").matches);
    setPreference(value);
  }
  return <ThemeContext.Provider value={{ preference, setPreference: change }}>{children}</ThemeContext.Provider>;
}
export function ThemeSelector() {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error("ThemeSelector requires ThemeProvider.");
  return <Dropdown aria-label="Color theme" value={theme.preference} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System" }]} onChange={value => theme.setPreference(value as ThemePreference)} />;
}
