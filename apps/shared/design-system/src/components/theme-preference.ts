export type ThemePreference = "light" | "dark" | "system";
export const THEME_COOKIE = "fxp_theme";
export function themePreference(value?: string | null): ThemePreference {
  // Dark is the default: no cookie (or a bad value) is dark. A visitor who chose Light or System keeps it.
  return value === "light" || value === "system" ? value : "dark";
}
export function resolveTheme(preference: ThemePreference, systemDark: boolean): "light" | "dark" {
  return preference === "system" ? systemDark ? "dark" : "light" : preference;
}
/**
 * Runs in the head before first paint and sets `data-theme-preference` and `data-theme` on `<html>` from the `fxp_theme` cookie (the rule of `themePreference`:
 * light or system, anything else dark), so the server does not have to read the cookie and a page can be prerendered once for everyone (issue #660, slice 6).
 * Only the root attributes change during hydration. The cookie is never HttpOnly: ThemeProvider writes it from the browser.
 */
export const THEME_INIT_SCRIPT = `(function(){var root=document.documentElement;try{var saved=document.cookie.match(/(?:^|;\\s*)${THEME_COOKIE}=([^;]*)/),value=saved&&saved[1],preference=value==='light'||value==='system'?value:'dark';root.dataset.themePreference=preference;root.dataset.theme=preference==='dark'||(preference==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light'}catch(e){root.dataset.theme='light'}})()`;
