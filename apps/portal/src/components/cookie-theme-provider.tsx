import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { ThemeProvider, themePreference, THEME_COOKIE } from "@fxp/design-system";

/**
 * Issue #660 (slice 6): the theme context with the visitor's saved preference (the `fxp_theme` cookie), so ThemeToggle and ThemeSelector render in the right state.
 * Each route group layout outside `(auth)` puts it around its pages (reading the cookie makes them dynamic, as they were). The root layout and the root not-found
 * page (which Next.js renders into every route's tree) read no cookie, so the `(auth)` pages can be prerendered; the head script sets the theme before first paint.
 */
export async function CookieThemeProvider({ children }: { children: ReactNode }) {
  return <ThemeProvider initialPreference={themePreference((await cookies()).get(THEME_COOKIE)?.value)}>{children}</ThemeProvider>;
}
