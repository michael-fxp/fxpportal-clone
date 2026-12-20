// Issue #660 (slice 4): every route loads the signed-out bundle (about 12 KB gzip, in a cascade layer); the (auth) routes load nothing else. The other route groups
// import globals.css, the full stylesheet, in their own layouts; being unlayered, it decides every value wherever both are loaded.
import "@fxp/design-system/auth-bundle.css";
import "./auth-bundle.css";
import type { Metadata } from "next";
import { Suspense } from "react";
import { GeistPreload, THEME_INIT_SCRIPT } from "@fxp/design-system";
import { RouteTopLoader } from "@/components/route-top-loader";

export const metadata: Metadata = { title: "FUTXPERFORM Portal", description: "FUTXPERFORM Portal", icons: { icon: { url: "/favicon.webp", type: "image/webp" } } };

/**
 * Issue #660 (slice 6): reads nothing per request, so `/login`, `/reset-password` and `/terms` are prerendered. The theme comes from the head script, which reads the
 * `fxp_theme` cookie before first paint; the route groups that show theme controls put CookieThemeProvider around their pages.
 */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><GeistPreload /><script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} /></head>
      <body><Suspense fallback={null}><RouteTopLoader /></Suspense>{children}</body>
    </html>
  );
}
