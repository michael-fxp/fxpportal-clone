import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Logo } from "./logo";
import { StatusDot } from "./status-badge";
import { cx } from "./utils";

/**
 * The live player's Home (issue #229, Premium Directions screen 08), mobile first in the player shell. Flat solid surfaces, FXP gold on dark, no gradients.
 * - `HomeGreeting`: "Good morning" over the first name in capitals.
 * - `StatusCard`: an eyebrow ("YOUR STATUS"), the stage name, a meta line ("Stage 2 of 5 · updated today") and one dot per stage, filled bottom up; reached stages are gold.
 * - `ActionCard`: the gold "ONE THING TODAY" card: an eyebrow, a title and one action.
 * - `StatTile` in `StatTiles`: a large number over a short label, two to a row (a third takes the whole second row); a tile with `href` is a link.
 */
export function HomeGreeting({ greeting, name, className }: { greeting: string; name: string; className?: string }) {
  return (
    <header className={cx("ds-home-greeting", className)}>
      <p className="ds-home-greeting__line">{greeting}</p>
      <h1 className="ds-home-greeting__name ds-display">{name}</h1>
    </header>
  );
}

/**
 * The live Home's one header row (screen 08): the round logo, the player's small round avatar (issue #906), "Good morning" over the first name, and the page's actions (the notifications bell) in a glass square on the
 * right. It replaces the shell's centred top bar on live screens (`PlayerShell live`). `brand` wraps the logo (the app's link to Home).
 */
export function HomeHeader({ greeting, name, avatar, actions, brand, className }: { greeting: string; name: string; /** A decorative `Avatar`: the name is beside it. */ avatar?: ReactNode; actions?: ReactNode; brand?: (logo: ReactNode) => ReactNode; className?: string }) {
  const logo = <span className="ds-home-header__logo"><Logo width={46} /></span>;
  return (
    <header className={cx("ds-home-header", className)}>
      {brand ? brand(logo) : logo}
      {avatar}
      <div className="ds-home-header__text">
        <p className="ds-home-header__greeting">{greeting}</p>
        <h1 className="ds-home-header__name ds-display">{name}</h1>
      </div>
      {actions && <div className="ds-home-header__actions">{actions}</div>}
    </header>
  );
}

/** Issue #300: `dot` puts a status dot before the eyebrow (green `positive` for a good status), next to its text. */
export function StatusCard({ eyebrow, title, meta, stage, total, dot, className }: { eyebrow: string; title: string; meta?: ReactNode; stage: number; total: number; dot?: "positive" | "urgent"; className?: string }) {
  const dots = Array.from({ length: total }, (_, index) => total - index);
  return (
    <section className={cx("ds-status-card", className)} aria-label={eyebrow}>
      <div className="ds-status-card__text">
        <p className="ds-status-card__eyebrow">{dot && <StatusDot tone={dot} />}{eyebrow}</p>
        <h2 className="ds-status-card__title ds-display">{title}</h2>
        {meta && <p className="ds-status-card__meta">{meta}</p>}
      </div>
      <ol className="ds-status-card__dots" aria-label={`Stage ${stage} of ${total}`}>
        {dots.map(dot => <li key={dot} className="ds-status-card__dot" data-reached={dot <= stage ? "true" : undefined} data-current={dot === stage ? "true" : undefined} />)}
      </ol>
    </section>
  );
}

/** Issue #265: `alert` is a warning line under the title, in the urgency red after a pulsing dot, on a dark band so it reads on the gold (a missed check-in). */
export function ActionCard({ eyebrow, title, action, alert, className }: { eyebrow: string; title: string; action?: ReactNode; alert?: string; className?: string }) {
  return (
    // A long title (club feedback in its own words, issue #230) is set smaller and in sentence case.
    <section className={cx("ds-action-card", className)} aria-label={eyebrow} data-long={title.length > 60 ? "true" : undefined}>
      <p className="ds-action-card__eyebrow">{eyebrow}</p>
      <h2 className="ds-action-card__title ds-display">{title}</h2>
      {alert && <p className="ds-action-card__alert"><StatusDot tone="urgent" />{alert}</p>}
      {action && <div className="ds-action-card__action">{action}</div>}
    </section>
  );
}
/** The class for the action card's button (a link or a button): black on gold. */
export const actionCardButtonClass = "ds-action-card__button";

/** Issue #300: `urgent` (a deadline) sets the number in the urgency red with a dot before it; `muted` keeps a number quiet (the unpaid Home's days to the window). */
export function StatTile({ value, label, href, tone = "gold", className }: { value: ReactNode; label: string; href?: string; tone?: "gold" | "ink" | "urgent" | "muted"; className?: string }) {
  const body = <><span className="ds-stat-tile__value">{tone === "urgent" && <StatusDot tone="urgent" />}{value}</span><span className="ds-stat-tile__label">{label}</span></>;
  return href
    ? <a className={cx("ds-stat-tile", "ds-stat-tile--link", className)} href={href} data-tone={tone}>{body}</a>
    : <div className={cx("ds-stat-tile", className)} data-tone={tone}>{body}</div>;
}
export function StatTiles({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("ds-stat-tiles", className)}>{children}</div>;
}

/** A labelled block of the Home ("FROM THE FXP NETWORK"): the eyebrow, then its content. */
export function HomeSection({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cx("ds-home-section", className)} aria-label={title}>
      <h2 className="ds-home-section__title">{title}</h2>
      {children}
    </section>
  );
}

/** Screen 08: one compact row of the FXP network block: a 56px glass tile with an icon, then the result's title and its line. */
export function HomeResultRow({ title, description, icon = "trophy", className }: { title: string; description?: string; icon?: IconName; className?: string }) {
  return (
    <div className={cx("ds-home-result", className)}>
      <span className="ds-home-result__tile" aria-hidden="true"><Icon name={icon} size={24} weight="fill" /></span>
      <span className="ds-home-result__text">
        <strong className="ds-home-result__title">{title}</strong>
        {description && <span className="ds-home-result__line">{description}</span>}
      </span>
    </div>
  );
}

/** One row of the unlock card: what is missing, a short line, and the link that fixes it. */
/** One row. Without `href` the row has no link (a read-only membership: the card says why in its `note`). */
export type UnlockItem = { title: string; description?: string; href?: string; action?: string; icon?: IconName };
/**
 * Issue #502 (epic #500): "TO UNLOCK APPLY" on the live Home: only what the player still needs before Apply (an approved CV, a linked video), one row each with a link.
 * Renders nothing without items. Bordered like the stat tiles; the icon tile in gold, the link in gold with an arrow, at least 44px tall to tap.
 * `note` (issue #502 QA fix): one line under the eyebrow, for why the rows have no links (a Paused or Completed membership).
 */
export function UnlockCard({ eyebrow, items, note, className }: { eyebrow: string; items: readonly UnlockItem[]; note?: string; className?: string }) {
  if (!items.length) return null;
  return (
    <section className={cx("ds-unlock-card", className)} aria-label={eyebrow}>
      <h2 className="ds-unlock-card__eyebrow">{eyebrow}</h2>
      {note && <p className="ds-unlock-card__note">{note}</p>}
      <ul className="ds-unlock-card__list">
        {items.map(item => (
          <li key={item.title} className="ds-unlock-card__item">
            <span className="ds-unlock-card__icon" aria-hidden="true"><Icon name={item.icon ?? "lock-simple"} size={20} /></span>
            <span className="ds-unlock-card__text">
              <strong className="ds-unlock-card__title">{item.title}</strong>
              {item.description && <span className="ds-unlock-card__line">{item.description}</span>}
            </span>
            {item.href && item.action && <a className="ds-unlock-card__action" href={item.href}>{item.action}<Icon name="arrow-right" size={16} /></a>}
          </li>
        ))}
      </ul>
    </section>
  );
}
