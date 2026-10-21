export type ThemePreference = "light" | "dark" | "system";
export const THEME_COOKIE = "fxp_theme";
export function themePreference(value?: string | null): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}
export function resolveTheme(preference: ThemePreference, systemDark: boolean): "light" | "dark" {
  return preference === "system" ? systemDark ? "dark" : "light" : preference;
}
/** Runs in the head before first paint; only the root attributes change during hydration. */
export const THEME_INIT_SCRIPT = `(function(){var root=document.documentElement;try{var preference=root.dataset.themePreference;root.dataset.theme=preference==='dark'||(preference==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light'}catch(e){root.dataset.theme='light'}})()`;
