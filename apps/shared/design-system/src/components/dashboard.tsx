import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx } from "./utils";

export type Tone = "red" | "green" | "amber" | "blue" | "gray";

/** Page heading for a dashboard: eyebrow, greeting, supporting line, and an aside such as the date. */
export function DashboardHeader({ eyebrow, title, subtitle, aside }: { eyebrow?: string; title: string; subtitle?: string; aside?: ReactNode }) {
  return (
    <header className="dash-header">
      <div>
        {eyebrow && <p className="dash-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {subtitle && <p className="dash-subtitle">{subtitle}</p>}
      </div>
      {aside && <div className="dash-aside">{aside}</div>}
    </header>
  );
}

/** Row of stat cards: three across by default, `columns={4}` for four (two across below 1100 px, one below 560 px). */
export function StatGrid({ children, columns = 3 }: { children: ReactNode; columns?: 3 | 4 }) { return <div className={cx("dash-stats", columns === 4 && "dash-stats--4")}>{children}</div>; }
export function DashboardColumns({ children }: { children: ReactNode }) { return <div className="dash-columns">{children}</div>; }

/** One line of a `StatCard` breakdown. With `href` the line is a link; its text ("3 CVs to review") is its accessible name unless `linkLabel` is given. */
export type StatRow = { value: number | string; label: string; tone?: Tone; href?: string; linkLabel?: string };

/** The default line of a dashboard card or panel whose figures could not be read (issue #381). A failed read never shows as 0. */
export const UNAVAILABLE_MESSAGE = "These figures could not be loaded. Reload the page to try again.";
const unavailableText = (unavailable: boolean | string | undefined) => typeof unavailable === "string" && unavailable ? unavailable : UNAVAILABLE_MESSAGE;

/** Error line for a dashboard card or panel: an icon and the message, announced as a status. */
export function DashboardError({ children = UNAVAILABLE_MESSAGE }: { children?: ReactNode }) {
  return <p className="dash-error" role="status"><Icon name="warning-circle" size={16} /><span>{children}</span></p>;
}

/** Headline number with a coloured breakdown list. */
export function StatCard({ title, value, caption, icon, rows = [], comingSoon = false, href, valueLabel, unavailable }: { title: string; value: number | string;
  /** Small line under the number, such as "Awaiting admin". */
  caption?: string; icon?: IconName; rows?: readonly StatRow[]; comingSoon?: boolean;
  /** Makes the whole card a link (ignored while `comingSoon`). When a row has its own `href`, only the headline number links here (links cannot nest). */
  href?: string;
  /** Accessible name of the headline number's link when rows link too. Default: "<value> <title>". */
  valueLabel?: string;
  /** The read failed: the card shows an error line instead of the number and rows. A string replaces the default message. */
  unavailable?: boolean | string }) {
  const failed = !!unavailable && !comingSoon, rowLinks = !comingSoon && !failed && rows.some(row => row.href);
  const link = !!href && !comingSoon && !failed && !rowLinks, Tag = link ? "a" : "article", valueLink = !!href && rowLinks;
  return (
    <Tag className={cx("dash-stat", comingSoon && "is-soon", link && "dash-stat--link", failed && "is-unavailable")} href={link ? href : undefined}>
      <header><h2>{title}</h2>{icon && <span className="dash-stat__icon"><Icon name={icon} size={18} /></span>}</header>
      {failed ? <DashboardError>{unavailableText(unavailable)}</DashboardError> : <>
        <p className="dash-stat__value">{valueLink ? <a className="dash-stat__value-link" href={href} aria-label={valueLabel ?? `${value} ${title}`}>{value}</a> : value}{link && <span className="sr-only">. Open {title.toLowerCase()}</span>}</p>
        {caption && <p className="dash-stat__caption">{caption}</p>}
        {rows.length > 0 && <ul>{rows.map(row => {
          const content = <><span className="dash-dot" data-tone={row.tone ?? "gray"} aria-hidden="true" /><b>{row.value}</b> {row.label}</>;
          return <li key={row.label}>{row.href && !comingSoon ? <a className="dash-stat__row-link" href={row.href} aria-label={row.linkLabel}>{content}</a> : content}</li>;
        })}</ul>}
      </>}
      {comingSoon && <ComingSoon />}
    </Tag>
  );
}

/** Centered label over a blurred card. Used through the `comingSoon` prop of `StatCard` and `Panel`. */
function ComingSoon() { return <div className="dash-soon" role="status"><span>Coming soon</span></div>; }

/** Titled card with an optional control at the right of the title. `unavailable` shows an error line instead of the children and the control. */
export function Panel({ title, action, className, comingSoon = false, unavailable, children }: { title: string; action?: ReactNode; className?: string; comingSoon?: boolean; unavailable?: boolean | string; children?: ReactNode }) {
  const failed = !!unavailable && !comingSoon;
  return (
    <section className={cx("dash-panel", comingSoon && "is-soon", failed && "is-unavailable", className)}>
      <header><h2>{title}</h2>{action && !failed && <div>{action}</div>}</header>
      {failed ? <DashboardError>{unavailableText(unavailable)}</DashboardError> : children}
      {comingSoon && <ComingSoon />}
    </section>
  );
}

/** One bar of a `BarList`. With `href` the whole row is a link named `linkLabel` (default "<value> <label>"). */
export type BarItem = { label: string; value: number; tone?: "dark" | "gold"; href?: string; linkLabel?: string };

/** Labelled horizontal bars. Bar length is `value` relative to `max` (default: the largest value). */
export function BarList({ items, max, label }: { items: readonly BarItem[]; max?: number; label: string }) {
  const top = max ?? Math.max(1, ...items.map(item => item.value));
  return (
    <ul className="dash-bars" aria-label={label}>
      {items.map(item => {
        const content = <>
          <span>{item.label}</span>
          <span className="dash-bar" aria-hidden="true"><span data-tone={item.tone ?? "dark"} style={{ width: `${Math.min(100, (item.value / top) * 100)}%` }} /></span>
          <b>{item.value}</b>
        </>;
        return <li key={item.label}>{item.href ? <a className="dash-bars__link" href={item.href} aria-label={item.linkLabel ?? `${item.value} ${item.label}`}>{content}</a> : content}</li>;
      })}
    </ul>
  );
}

/** A `Metric` change: up, down, or neutral (no comparison possible, such as a previous count of 0, or no change). */
export type MetricChange = { value: string; direction: "up" | "down" | "neutral" };
const CHANGE_GLYPH = { up: "▲", down: "▼", neutral: "" } as const;
const CHANGE_WORD = { up: "increase", down: "decrease", neutral: "" } as const;

/** Large number, caption and a change indicator. With `href` the number is a link named `linkLabel` (default "<value> <label>"). */
export function Metric({ value, label, change, href, linkLabel }: { value: number | string; label: string; change?: MetricChange; href?: string; linkLabel?: string }) {
  return (
    <div className="dash-metric">
      <strong>{href ? <a className="dash-metric__link" href={href} aria-label={linkLabel ?? `${value} ${label}`}>{value}</a> : value}</strong>
      <span>{label}</span>
      {change && <em data-direction={change.direction}>{CHANGE_GLYPH[change.direction] && <><span aria-hidden="true">{CHANGE_GLYPH[change.direction]}</span> </>}{change.value}{CHANGE_WORD[change.direction] && <span className="sr-only"> {CHANGE_WORD[change.direction]}</span>}</em>}
    </div>
  );
}

export function PriorityDot({ tone, label }: { tone: Tone; label: string }) { return <span className="dash-dot dash-dot--lg" data-tone={tone} role="img" aria-label={`${label} priority`} />; }

/** Small coloured status label for tables. */
export function StatusChip({ tone = "gray", children }: { tone?: Tone; children: ReactNode }) { return <span className="dash-chip" data-tone={tone}>{children}</span>; }

/** Two or more `Metric`s side by side with a divider. */
export function MetricGroup({ children }: { children: ReactNode }) { return <div className="dash-metrics">{children}</div>; }
