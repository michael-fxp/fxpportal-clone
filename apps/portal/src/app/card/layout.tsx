import "../globals.css";
import type { ReactNode } from "react";
import { CookieThemeProvider } from "@/components/cookie-theme-provider";

/** Issue #660: the full stylesheet (the root layout loads none, so the signed-out (auth) routes get only their own bundle) and, since slice 6, the theme context. */
export default function Layout({ children }: { children: ReactNode }) {
  return <CookieThemeProvider>{children}</CookieThemeProvider>;
}
