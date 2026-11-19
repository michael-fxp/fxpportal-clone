import type { ReactNode } from "react";
import { Icon } from "./icons";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme";

/**
 * Signed-out page frame in the sign-in screen's visual language: cream backdrop (dark canvas in the dark theme), white rounded panel,
 * gold eyebrow, brand mark, and a light/dark switch at the top right. No navigation and no session logic. The theme follows the
 * visitor's saved preference (the `fxp_theme` cookie, or the system setting), as the sign-in screen does. Needs a ThemeProvider
 * above it, unless `themeToggle` is false.
 */
export function PublicLayout({ brand = "FUTXPERFORM", brandLabel = "Player Onboarding", brandHref = "/onboarding", children, footnote, themeToggle = true, wide = false }: {
  brand?: string; brandLabel?: string; brandHref?: string; children: ReactNode; footnote?: ReactNode;
  /** Show the light/dark switch in the header. */
  themeToggle?: boolean;
  /** A wider frame, for a two-column screen such as the checkout. */
  wide?: boolean;
}) {
  return (
    <div className="public-screen">
      <div className={wide ? "public-frame public-frame--wide" : "public-frame"}>
        <header className="public-header">
          <a className="public-brand" href={brandHref}>
            <Logo width={48} alt="" />
            <span>{brand}{" "}<small>{brandLabel}</small></span>
          </a>
          {themeToggle && <ThemeToggle />}
        </header>
        <main className="public-main" id="main">{children}</main>
        <footer className="public-footnote">
          <Icon name="lock" size={14} />
          <span>{footnote ?? "Your details are sent over a secure connection and read only by the FUTXPERFORM team."}</span>
        </footer>
      </div>
    </div>
  );
}
