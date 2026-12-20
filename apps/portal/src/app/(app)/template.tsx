import type { ReactNode } from "react";
import { CookieThemeProvider } from "@/components/cookie-theme-provider";

/**
 * Issue #660 (slice 6): the theme context for the signed-in pages, around each page inside the (app) shell (the shells show no theme control; Settings does). The
 * root layout reads no cookie, so the (auth) pages can be prerendered. A template, not the layout, so the layout's frame stays as it is.
 */
export default function Template({ children }: { children: ReactNode }) {
  return <CookieThemeProvider>{children}</CookieThemeProvider>;
}
