import "../globals.css";
import { FullIconMap } from "@fxp/design-system";
import type { ReactNode } from "react";
import { CookieThemeProvider } from "@/components/cookie-theme-provider";

/** Issue #660: the full stylesheet and the full client icon map (the root layout loads neither, so the signed-out (auth) routes get only their own CSS bundle and the core icon set) and, since slice 6, the theme context. */
export default function Layout({ children }: { children: ReactNode }) {
  return <FullIconMap><CookieThemeProvider>{children}</CookieThemeProvider></FullIconMap>;
}
