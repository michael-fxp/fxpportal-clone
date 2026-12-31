import type { ReactNode } from "react";
import { Avatar } from "./avatar";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Logo } from "./logo";
import { PlayerIdentity } from "./player-identity";
import type { PlayerCountry, PlayerPosition } from "./player-identity";
import { ClubCardFace } from "./club-card";
import { cx, initials } from "./utils";
import { PortalThemeProvider } from "./ui/portal-theme";

/** Dialogs, lists, popovers and tooltips opened in the shell are portaled to the body: they carry the player palette themselves. */
const PLAYER_PORTAL = { className: "ds-player-menu", theme: "dark" } as const;

export type PlayerTab = { label: string; href: string; icon: IconName; current?: boolean; /** Portal issue #266: an unread count on the tab's icon, shown above zero (99+ above 99). */ badge?: number };

/**
 * The player's own frame (issue #171): mobile first at 375px, one column, no sidebar, breadcrumbs or search. FXP gold #C9A050 on dark #091418.
 * A top bar (the logo centred, the notifications bell on the right, an empty cell of the same width on the left), the journey tracker, the player's identity, the page, and a floating tab island.
 * Issue #368: the journey tracker (`tracker`, a `JourneyTracker`) is the one progress view on every player page, right under the top bar; the hero holds only the identity
 * (the trading card face `ClubCardFace` on Home, issue #384; the one-row `PlayerIdentity` in `compact`), with no steps or next-step row of its own.
 * A `PrimaryAction` inside is pinned to the bottom of the screen on a phone, above the tab island. Flat solid surfaces, no gradients.
 * `compact` (a step screen): on a phone the identity is one row (a small avatar, the name, the flags and the position code).
 */
export function PlayerShell({ name, greeting, photo, countries, position, brand, actions, back, topBar = false, banner, tracker, tabs, contacts, compact, card = true, live = false, lean = false, children, className }: {
  name: string; greeting?: string;
  /** Issue #906: the address of the player's profile photo, in the hero's card face and the compact identity row. None: the gold silhouette on the face, the initials in the row. */
  photo?: string;
  /** Countries the player is eligible to play for; the hero's card face shows the first country on its meta line, compact mode shows all flags. */
  countries?: readonly PlayerCountry[];
  /** The playing position, shown with the mini pitch; without it none. */
  position?: PlayerPosition;
  /** The logo link: the app passes its router link to Home. */
  brand?: (logo: ReactNode) => ReactNode;
  actions?: ReactNode;
  /** Issue #563: the top bar's left cell (for example a "< All messages" link). Without it the cell stays empty, as wide as the right one, so the logo stays centred. */
  back?: ReactNode;
  /** Issue #563: keep the top bar (the logo, `back` and `actions`) on a `live` or `lean` screen, for example the player's Messages pages. No tracker or hero comes with it. */
  topBar?: boolean;
  /** Portal issue #605: a strip above everything, on every screen (the `GuardianBanner` while a guardian acts for a child). */
  banner?: ReactNode;
  /** Issue #368: the one journey tracker (`JourneyTracker`), on every screen right under the top bar, whether or not the hero shows. */
  tracker?: ReactNode;
  /** The bottom tab bar (`PlayerTabBar`); only with two tabs or more. With it the shell sets `--island-space` so the page and the pinned actions clear the island. */
  tabs?: ReactNode;
  /** The contacts card (`PlayerContactsCard`, issue #181): on every screen, in the page flow above the page (issue #220: folded by default, scrolls with the page, never sticky). */
  contacts?: ReactNode;
  /** A step screen: keeps the compact one-row identity on a phone. */
  compact?: boolean;
  /** Show the player hero (the identity: the trading card face, issue #384, or the compact row); false on a page that has its own player header (My profile) and on screens that lead with their own content. */
  card?: boolean;
  /**
   * A live screen (screens 07 to 12): the page leads. No centred top bar, journey tracker or hero above it (Home draws its own one-row header, `HomeHeader`), and the
   * contacts card, when given, sits at the end of the page instead of above it (the app passes it only on Me). Onboarding screens leave this off and keep their chrome.
   */
  live?: boolean;
  /**
   * Screens 01 to 06 (the onboarding screens: Accepted, Payment, Released, Readiness and the step screens): the same lean frame as `live` (no centred top bar, journey tracker
   * or hero; each screen leads with its own header, countdown or step bar, and the contacts card sits at the end of the page), without the live recipes. `live` implies it.
   */
  lean?: boolean;
  children: ReactNode; className?: string;
}) {
  const logo = <span className="ds-player-shell__logo ds-squircle"><Logo width={36} /></span>;
  const primaryCountry = countries?.[0], bare = live || lean;
  const top = (
    <header className="ds-player-shell__top">
      {back ? <span className="ds-player-shell__balance ds-player-shell__back">{back}</span> : <span className="ds-player-shell__balance" aria-hidden="true" />}
      <span className="ds-player-shell__brand">{brand ? brand(logo) : logo}</span>
      <span className="ds-player-shell__end">{actions && <div className="ds-player-shell__actions">{actions}</div>}</span>
    </header>
  );
  return (
    <PortalThemeProvider value={PLAYER_PORTAL}>
    <div className={cx("ds-player-shell", tabs ? "ds-player-shell--tabs" : undefined, bare && topBar ? "ds-player-shell--top" : undefined, contacts ? "ds-player-shell--contacts" : undefined, compact ? "ds-player-shell--compact" : undefined, bare ? "ds-player-shell--lean" : undefined, live ? "ds-player-shell--live" : undefined, className)} data-theme="dark">
      <a className="ds-player-shell__skip" href="#main">Skip to content</a>
      {banner}
      {bare ? (
        <>
        {topBar && top}
        <main id="main" className="ds-player-shell__main" tabIndex={-1}>
          {children}
          {contacts && <div className="ds-player-shell__contacts ds-player-shell__contacts--end">{contacts}</div>}
        </main>
        </>
      ) : <>
      {top}
      {tracker && <div className="ds-player-shell__tracker">{tracker}</div>}
      {card && <section className="ds-player-shell__hero ds-glass-backdrop" aria-label="Your profile">
        {compact ? (
          <div className="ds-player-card ds-glass">
            <div className="ds-player-card__section ds-player-card__identity">
              <PlayerIdentity name={name} greeting={greeting} avatar={photo && <Avatar name={name} src={photo} className="ds-player-shell__photo" decorative />} initials={initials(name)} countries={countries} position={position} />
            </div>
          </div>
        ) : (
          <ClubCardFace className="ds-player-shell__face" nameAs="strong" name={name} position={position} avatar={photo} facts={primaryCountry ? [{ label: "Nationality", value: primaryCountry.name }] : []} />
        )}
      </section>}
      {contacts && <div className="ds-player-shell__contacts">{contacts}</div>}
      <main id="main" className="ds-player-shell__main" tabIndex={-1}>{children}</main>
      </>}
      {tabs}
    </div>
    </PortalThemeProvider>
  );
}

/** The wide "next step" card (issue #171): a flat card with a solid gold icon tile, with the next open step and an arrow; all done shows a short well-done line. A button when `onSelect` is given. */
export function NextStepCard({ title, onSelect, className }: { title?: string; onSelect?: () => void; className?: string }) {
  const body = (
    <>
      <span className="ds-next-card__icon" aria-hidden="true"><Icon name={title ? "target" : "star"} size={22} weight="fill" /></span>
      <span className="ds-next-card__text">
        <span className="ds-next-card__eyebrow">{title ? "Next step" : "Journey"}</span>
        <strong className="ds-next-card__title">{title ?? "All steps done"}</strong>
      </span>
      {title && onSelect && <Icon name="arrow-right" size={20} weight="bold" className="ds-next-card__arrow" />}
    </>
  );
  return title && onSelect
    ? <button type="button" className={cx("ds-next-card", className)} onClick={onSelect}>{body}</button>
    : <div className={cx("ds-next-card", className)}>{body}</div>;
}

/** The player's tab island (issue #171): a floating island with the card corners, as wide as its tabs and centred, an icon over a short label per page, the current page in gold on a gold-tinted pill. `link` renders the app's router link. */
export function PlayerTabBar({ tabs, link, label = "Pages" }: { tabs: readonly PlayerTab[]; link?: (tab: PlayerTab, content: ReactNode, props: { className: string; "aria-current"?: "page" }) => ReactNode; label?: string }) {
  // One tab (Home, while the other pages are locked) is no island: the logo already goes Home. Pass no `tabs` to PlayerShell then, so it keeps no room for the island.
  if (tabs.length < 2) return null;
  return (
    <nav className="ds-player-tabs" aria-label={label}>
      <ul className="ds-player-tabs__items" role="list">
        {tabs.map(tab => {
          const icon = <Icon name={tab.icon} size={24} weight={tab.current ? "fill" : "regular"} />;
          const badge = tab.badge && tab.badge > 0 ? (tab.badge > 99 ? "99+" : String(tab.badge)) : null;
          const content = <>{badge ? <span className="ds-player-tabs__icon">{icon}<span className="ds-player-tabs__badge" aria-hidden="true">{badge}</span></span> : icon}<span>{tab.label}{badge && <span className="sr-only">, {badge} unread</span>}</span></>;
          const props = { className: "ds-player-tabs__tab", "aria-current": tab.current ? "page" as const : undefined };
          return <li key={tab.href}>{link ? link(tab, content, props) : <a href={tab.href} {...props}>{content}</a>}</li>;
        })}
      </ul>
    </nav>
  );
}

/** The screen's one main action (issue #171): pinned to the bottom of the screen on a phone, in the flow on a wider screen. */
export function PrimaryAction({ children, note, className }: { children: ReactNode; /** Screen 01: a short caption under the action ("January window opens in 39 days"). */ note?: ReactNode; className?: string }) {
  return <div className={cx("ds-primary-action", note ? "ds-primary-action--note" : undefined, className)}>{children}{note && <p className="ds-primary-action__note">{note}</p>}</div>;
}
