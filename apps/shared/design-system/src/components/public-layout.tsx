import type { ReactNode } from "react";
import { Icon } from "./icons";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme";
import { PortalThemeProvider } from "./ui/portal-theme";

/** Portaled layers opened on a player-themed page (PublicLayout, AuthLayout) carry the player palette, as in the player shell. */
export const PLAYER_PORTAL = { className: "ds-player-menu", theme: "dark" } as const;

/**
 * Signed-out page frame in the sign-in screen's visual language: cream backdrop (dark canvas in the dark theme), white rounded panel,
 * gold eyebrow, brand mark, and a light/dark switch at the top right. No navigation and no session logic. The theme follows the
 * visitor's saved preference (the `fxp_theme` cookie, or the system setting), as the sign-in screen does. Needs a ThemeProvider
 * above it, unless `themeToggle` is false.
 * `playerTheme` (issue #300): the player's black-and-gold theme for a player page outside the player shell (the agreement, the card payment link). Dark only: no switch.
 */
export function PublicLayout({ brand = "FUTXPERFORM", brandLabel = "Player Onboarding", brandHref = "/onboarding", children, footnote, themeToggle = true, wide = false, playerTheme = false }: {
  brand?: string; brandLabel?: string; brandHref?: string; children: ReactNode; footnote?: ReactNode;
  /** Show the light/dark switch in the header. */
  themeToggle?: boolean;
  /** A wider frame, for a two-column screen such as the checkout. */
  wide?: boolean;
  /** The player theme, dark only, without the light/dark switch (issue #300). Other public pages keep the default. */
  playerTheme?: boolean;
}) {
  const screen = (
    <div className={playerTheme ? "public-screen ds-player-theme" : "public-screen"} data-theme={playerTheme ? "dark" : undefined}>
      <div className={wide ? "public-frame public-frame--wide" : "public-frame"}>
        <header className="public-header">
          <a className="public-brand" href={brandHref}>
            <Logo width={48} alt="" />
            <span>{brand}{" "}<small>{brandLabel}</small></span>
          </a>
          {themeToggle && !playerTheme && <ThemeToggle />}
        </header>
        <main className="public-main" id="main">{children}</main>
        <footer className="public-footnote">
          <Icon name="lock" size={14} />
          <span>{footnote ?? "Your details are sent over a secure connection and read only by the FUTXPERFORM team."}</span>
        </footer>
      </div>
    </div>
  );
  return playerTheme ? <PortalThemeProvider value={PLAYER_PORTAL}>{screen}</PortalThemeProvider> : screen;
}
