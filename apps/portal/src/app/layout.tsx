// Issue #660 (slice 4): every route loads the signed-out bundle (about 12 KB gzip, in a cascade layer); the (auth) routes load nothing else. The other route groups
// import globals.css, the full stylesheet, in their own layouts; being unlayered, it decides every value wherever both are loaded.
import "@fxp/design-system/auth-bundle.css";
import "./auth-bundle.css";
import type { Metadata } from "next";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { GeistPreload, ThemeProvider, themePreference, THEME_COOKIE, THEME_INIT_SCRIPT } from "@fxp/design-system";
import { RouteTopLoader } from "@/components/route-top-loader";

export const metadata: Metadata = { title: "FUTXPERFORM Portal", description: "FUTXPERFORM Portal", icons: { icon: { url: "/favicon.webp", type: "image/webp" } } };
export default async function Layout({ children }: { children: React.ReactNode }) {
  const preference = themePreference((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en" data-theme={preference === "dark" ? "dark" : "light"} data-theme-preference={preference} suppressHydrationWarning>
      <head><GeistPreload /><script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} /></head>
      <body><ThemeProvider initialPreference={preference}><Suspense fallback={null}><RouteTopLoader /></Suspense>{children}</ThemeProvider></body>
    </html>
  );
}
