import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Logo } from "./logo";
import { PlayerIdentity } from "./player-identity";
import type { PlayerCountry, PlayerPosition } from "./player-identity";
import { PlayerShieldCard } from "./player-shield-card";
import type { PlayerShieldAccent } from "./player-shield-card";
import { cx } from "./utils";
import { PortalThemeProvider } from "./ui/portal-theme";

/** Dialogs, lists, popovers and tooltips opened in the shell are portaled to the body: they carry the player palette themselves. */
const PLAYER_PORTAL = { className: "ds-player-menu", theme: "dark" } as const;

export type { PlayerStripStep } from "./player-stepper";
export type PlayerTab = { label: string; href: string; icon: IconName; current?: boolean; /** Portal issue #266: an unread count on the tab's icon, shown above zero (99+ above 99). */ badge?: number };

/**
 * The player's own frame (issue #171): mobile first at 375px, one column, no sidebar, breadcrumbs or search. FXP gold #C9A050 on dark #091418.
 * A top bar (the logo centred, the notifications bell on the right, an empty cell of the same width on the left), the player's identity, the journey card, the page, and a floating tab island.
 * One card (owner review, 22 Nov) holds, split by hairline dividers, the identity (`PlayerIdentity`: the round avatar on the left; the name, the flags, then the position with its mini pitch),
 * the journey steps (`steps`) and the "next step" row; without `steps` the card holds the identity only.
 * A `PrimaryAction` inside is pinned to the bottom of the screen on a phone, above the tab island. Flat solid surfaces, no gradients.
 * `compact` (a step screen): on a phone the identity is one row (a small avatar, the name, the flags and the position code) and the next-step row is hidden; the steps stay as the closed row.
 */
export function PlayerShell({ name, greeting, avatar, initials, countries, position, accent = "gold", next, onNext, brand, actions, steps, tabs, contacts, compact, card = true, children, className }: {
  name: string; greeting?: string;
  /** The avatar in the shield card or compact identity row. */
  avatar?: ReactNode;
  initials?: string;
  /** Countries the player is eligible to play for; the shield card shows the first country and flag, compact mode shows all flags. */
  countries?: readonly PlayerCountry[];
  /** The playing position, shown with the mini pitch; without it none. */
  position?: PlayerPosition;
  /** Shield card accent on non-compact screens (Home). Defaults to `"gold"`. */
  accent?: PlayerShieldAccent;
  /** The title of the next open step, shown in the "next step" row; without it (and with `steps`) the row says all steps are done. */
  next?: string;
  /** Opens the next step; without it the row is not a button. */
  onNext?: () => void;
  /** The logo link: the app passes its router link to Home. */
  brand?: (logo: ReactNode) => ReactNode;
  actions?: ReactNode;
  /** The journey stepper, shown in the journey card below the shield (or under compact identity); with it the card also shows the "next step" row. */
  steps?: ReactNode;
  /** The bottom tab bar (`PlayerTabBar`); only with two tabs or more. With it the shell sets `--island-space` so the page and the pinned actions clear the island. */
  tabs?: ReactNode;
  /** The contacts card (`PlayerContactsCard`, issue #181): on every screen, in the page flow above the page (issue #220: folded by default, scrolls with the page, never sticky). */
  contacts?: ReactNode;
  /** A step screen: keeps the compact one-row identity and hides the next-step row on a phone. */
  compact?: boolean;
  /** Show the player hero (shield and journey card); false on a page that has its own player header (My profile) and on the payment step, which has its own stepper. */
  card?: boolean;
  children: ReactNode; className?: string;
}) {
  const logo = <span className="ds-player-shell__logo ds-squircle"><Logo width={36} /></span>;
  const primaryCountry = countries?.[0];
  return (
    <PortalThemeProvider value={PLAYER_PORTAL}>
    <div className={cx("ds-player-shell", tabs ? "ds-player-shell--tabs" : undefined, contacts ? "ds-player-shell--contacts" : undefined, compact ? "ds-player-shell--compact" : undefined, className)} data-theme="dark">
      <a className="ds-player-shell__skip" href="#main">Skip to content</a>
      <header className="ds-player-shell__top">
        <span className="ds-player-shell__balance" aria-hidden="true" />
        <span className="ds-player-shell__brand">{brand ? brand(logo) : logo}</span>
        <span className="ds-player-shell__end">{actions && <div className="ds-player-shell__actions">{actions}</div>}</span>
      </header>
      {card && <section className="ds-player-shell__hero ds-glass-backdrop" aria-label="Your profile">
        {compact ? (
          <div className="ds-player-card ds-glass">
            <div className="ds-player-card__section ds-player-card__identity">
              <PlayerIdentity name={name} greeting={greeting} avatar={avatar} initials={initials} countries={countries} position={position} />
            </div>
            {steps && <>
              <div className="ds-player-card__section ds-player-card__steps">{steps}</div>
              <div className="ds-player-card__section ds-player-card__next"><NextStepCard title={next} onSelect={onNext} /></div>
            </>}
          </div>
        ) : (
          <>
            <PlayerShieldCard className="ds-player-shell__shield" name={name} country={primaryCountry?.name} flag={primaryCountry?.code} position={position} avatar={avatar} accent={accent} />
            {steps && <div className="ds-player-card ds-glass">
              <div className="ds-player-card__section ds-player-card__steps">{steps}</div>
              <div className="ds-player-card__section ds-player-card__next"><NextStepCard title={next} onSelect={onNext} /></div>
            </div>}
          </>
        )}
      </section>}
      {contacts && <div className="ds-player-shell__contacts">{contacts}</div>}
      <main id="main" className="ds-player-shell__main" tabIndex={-1}>{children}</main>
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
export function PrimaryAction({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("ds-primary-action", className)}>{children}</div>;
}
