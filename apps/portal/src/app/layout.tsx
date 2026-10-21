import "./globals.css";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ThemeProvider, themePreference, THEME_COOKIE, THEME_INIT_SCRIPT } from "@fxp/design-system";

export const metadata: Metadata = { title: "FutXPerform Portal", description: "FutXPerform Portal", icons: { icon: { url: "/favicon.webp", type: "image/webp" } } };
export default async function Layout({ children }: { children: React.ReactNode }) {
  const preference = themePreference((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en" data-theme={preference === "dark" ? "dark" : "light"} data-theme-preference={preference} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} /></head>
      <body><ThemeProvider initialPreference={preference}>{children}</ThemeProvider></body>
    </html>
  );
}
