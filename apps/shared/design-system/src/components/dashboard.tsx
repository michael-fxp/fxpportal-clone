import type { ReactNode } from "react";
import { buttonClass } from "./button";
import { DataTable, EmptyState } from "./feedback";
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

/** "For funds reviewers only" → "for funds reviewers only", for the end of an accessible name. */
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** Headline number with a coloured breakdown list. */
export function StatCard({ title, value, caption, note, icon, rows = [], comingSoon = false, href, valueLabel, unavailable, locked }: { title: string; value: number | string;
  /** Small line under the number, such as "Awaiting admin". */
  caption?: string;
  /** A second, quieter line under the caption, such as "Coming soon: urgent messages." (issue #390). */
  note?: string; icon?: IconName; rows?: readonly StatRow[]; comingSoon?: boolean;
  /** Makes the whole card a link (ignored while `comingSoon`). When a row has its own `href`, only the headline number links here (links cannot nest). */
  href?: string;
  /** Accessible name of the headline number's link when rows link too. Default: "<value> <title>". */
  valueLabel?: string;
  /** The read failed: the card shows an error line instead of the number and rows. A string replaces the default message. */
  unavailable?: boolean | string;
  /**
   * Issue #390: the viewer may not see this card's figures. Only the title and the icon show, blurred, under a lock and this text (such as "For funds reviewers only"):
   * no number, caption, rows or link, and nothing to focus. The card is named "<title>, <text>". Pass no real figures: the caller sends `value=""`, so nothing leaks into the HTML.
   */
  locked?: string }) {
  if (locked) {
    return (
      <article className="dash-stat is-locked" aria-label={`${title}, ${lowerFirst(locked)}`}>
        <div className="dash-stat__locked">
          <header><h2>{title}</h2>{icon && <span className="dash-stat__icon"><Icon name={icon} size={18} /></span>}</header>
          <span className="dash-stat__placeholder" aria-hidden="true" />
        </div>
        <p className="dash-lock"><Icon name="lock" size={14} /><span>{locked}</span></p>
      </article>
    );
  }
  const failed = !!unavailable && !comingSoon, rowLinks = !comingSoon && !failed && rows.some(row => row.href);
  const link = !!href && !comingSoon && !failed && !rowLinks, Tag = link ? "a" : "article", valueLink = !!href && rowLinks;
  return (
    <Tag className={cx("dash-stat", comingSoon && "is-soon", link && "dash-stat--link", failed && "is-unavailable")} href={link ? href : undefined}>
      <header><h2>{title}</h2>{icon && <span className="dash-stat__icon"><Icon name={icon} size={18} /></span>}</header>
      {failed ? <DashboardError>{unavailableText(unavailable)}</DashboardError> : <>
        <p className="dash-stat__value">{valueLink ? <a className="dash-stat__value-link" href={href} aria-label={valueLabel ?? `${value} ${title}`}>{value}</a> : value}{link && <span className="sr-only">. Open {title.toLowerCase()}</span>}</p>
        {caption && <p className="dash-stat__caption">{caption}</p>}
        {note && <p className="dash-stat__note">{note}</p>}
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

/**
 * Titled card with an optional control at the right of the title. `unavailable` shows an error line instead of the children and the control.
 * `count` (issue #390) puts a count badge after the title, inside the heading, so the heading reads "Needs Attention 3 items"; `countNoun` names the items (default "items").
 */
export function Panel({ title, action, className, comingSoon = false, unavailable, count, countNoun = ["item", "items"], children }: { title: string; action?: ReactNode; className?: string; comingSoon?: boolean; unavailable?: boolean | string;
  count?: number; countNoun?: readonly [string, string]; children?: ReactNode }) {
  const failed = !!unavailable && !comingSoon, badge = count !== undefined && !failed && !comingSoon;
  return (
    <section className={cx("dash-panel", comingSoon && "is-soon", failed && "is-unavailable", className)}>
      <header><h2>{title}{badge && <> <span className="dash-count">{count}<span className="sr-only"> {count === 1 ? countNoun[0] : countNoun[1]}</span></span></>}</h2>{action && !failed && <div>{action}</div>}</header>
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

/** Two or more `Metric`s side by side with a divider. `layout="rows"` (issue #390) stacks them as rows: the label and the change on the left, the number on the right. */
export function MetricGroup({ children, layout = "columns" }: { children: ReactNode; layout?: "columns" | "rows" }) { return <div className={cx("dash-metrics", layout === "rows" && "dash-metrics--rows")}>{children}</div>; }

/* ---------- Issue #390: the staff Dashboard pieces ---------- */

/**
 * A card with a big total and a short label beside it ("Total", "For review"), then one line per part: a coloured dot, the label and its count on the right.
 * With `href` the total links there (named `totalLinkLabel`); a row with `href` is its own link (named `linkLabel`). `unavailable` shows the error line instead (never a 0).
 */
export function BreakdownCard({ title, icon, total, totalLabel, href, totalLinkLabel, rows = [], note, unavailable }: { title: string; icon?: IconName; total: number | string; totalLabel: string;
  href?: string; totalLinkLabel?: string; rows?: readonly StatRow[]; note?: string; unavailable?: boolean | string }) {
  return (
    <article className={cx("dash-stat dash-breakdown", !!unavailable && "is-unavailable")}>
      <header><h2>{title}</h2>{icon && <span className="dash-stat__icon"><Icon name={icon} size={18} /></span>}</header>
      {unavailable ? <DashboardError>{unavailableText(unavailable)}</DashboardError> : <>
        <p className="dash-breakdown__total">
          <span className="dash-stat__value">{href ? <a className="dash-stat__value-link" href={href} aria-label={totalLinkLabel ?? `${total} ${title}`}>{total}</a> : total}</span>
          <span className="dash-breakdown__label">{totalLabel}</span>
        </p>
        {rows.length > 0 && <ul className="dash-breakdown__rows">{rows.map(row => {
          const content = <><span className="dash-dot" data-tone={row.tone ?? "gray"} aria-hidden="true" /><span className="dash-breakdown__name">{row.label}</span><b>{row.value}</b></>;
          return <li key={row.label}>{row.href ? <a className="dash-breakdown__row" href={row.href} aria-label={row.linkLabel}>{content}</a> : content}</li>;
        })}</ul>}
        {note && <p className="dash-stat__note">{note}</p>}
      </>}
    </article>
  );
}

/** One stage of a `PathwayStrip`. `soon`: no figure yet, the stage shows "Soon" instead of a number. With `href` the stage is a link named `linkLabel`. */
export type PathwayStage = { label: string; value?: number; soon?: boolean; tone?: "dark" | "gold"; href?: string; linkLabel?: string };

/** The stages of a journey left to right, each with its count and a bar relative to the largest count. Four or five across, two across on phones. */
export function PathwayStrip({ label, stages }: { label: string; stages: readonly PathwayStage[] }) {
  const top = Math.max(1, ...stages.map(stage => stage.value ?? 0));
  return (
    <ol className="dash-pathway" aria-label={label}>
      {stages.map(stage => {
        const soon = stage.soon || stage.value === undefined;
        const content = <>
          <span className="dash-pathway__label">{stage.label}</span>
          {soon ? <span className="dash-pathway__soon">Soon</span> : <b className="dash-pathway__value">{stage.value}</b>}
          <span className="dash-bar" aria-hidden="true"><span data-tone={stage.tone ?? "dark"} style={{ width: `${soon ? 0 : Math.min(100, ((stage.value ?? 0) / top) * 100)}%` }} /></span>
        </>;
        return <li key={stage.label} className={cx("dash-pathway__stage", soon && "is-soon-stage")}>{stage.href && !soon ? <a className="dash-pathway__link" href={stage.href} aria-label={stage.linkLabel ?? `${stage.value} ${stage.label}`}>{content}</a> : content}</li>;
      })}
    </ol>
  );
}

/** One row of an `AttentionTable`. `action.detail` is read after the action's label by screen readers only (", check-in, Ada Player"). */
export type AttentionItem = { id: string; priority: { tone: Tone; label: string }; item: ReactNode; type: string; status: { label: string; tone: Tone }; action: { label: string; href: string; detail?: string } };

/** The "needs attention" table: Priority, Item, Type, Status (a tone chip) and Action (a small secondary link button). An empty list shows `empty`. */
export function AttentionTable({ rows, empty = "Nothing needs attention right now." }: { rows: readonly AttentionItem[]; empty?: ReactNode }) {
  if (!rows.length) return <EmptyState>{empty}</EmptyState>;
  return (
    <DataTable>
      <thead><tr><th scope="col">Priority</th><th scope="col">Item</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
      <tbody>
        {rows.map(row => (
          <tr key={row.id}>
            <td><PriorityDot tone={row.priority.tone} label={row.priority.label} /></td>
            <td>{row.item}</td><td>{row.type}</td>
            <td><StatusChip tone={row.status.tone}>{row.status.label}</StatusChip></td>
            <td><a className={buttonClass({ variant: "secondary", size: "small" })} href={row.action.href}>{row.action.label}{row.action.detail && <span className="sr-only">: {row.action.detail}</span>}</a></td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}
