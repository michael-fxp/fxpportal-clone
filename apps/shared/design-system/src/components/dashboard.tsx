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

/** Headline number with a coloured breakdown list. */
export function StatCard({ title, value, caption, icon, rows = [], comingSoon = false, href }: { title: string; value: number | string;
  /** Small line under the number, such as "Awaiting admin". */
  caption?: string; icon?: IconName; rows?: readonly { value: number | string; label: string; tone?: Tone }[]; comingSoon?: boolean;
  /** Makes the whole card a link (ignored while `comingSoon`). */
  href?: string }) {
  const link = !!href && !comingSoon, Tag = link ? "a" : "article";
  return (
    <Tag className={cx("dash-stat", comingSoon && "is-soon", link && "dash-stat--link")} href={link ? href : undefined}>
      <header><h2>{title}</h2>{icon && <span className="dash-stat__icon"><Icon name={icon} size={18} /></span>}</header>
      <p className="dash-stat__value">{value}{link && <span className="sr-only">. Open {title.toLowerCase()}</span>}</p>
      {caption && <p className="dash-stat__caption">{caption}</p>}
      {rows.length > 0 && <ul>{rows.map(row => <li key={row.label}><span className="dash-dot" data-tone={row.tone ?? "gray"} aria-hidden="true" /><b>{row.value}</b> {row.label}</li>)}</ul>}
      {comingSoon && <ComingSoon />}
    </Tag>
  );
}

/** Centered label over a blurred card. Used through the `comingSoon` prop of `StatCard` and `Panel`. */
function ComingSoon() { return <div className="dash-soon" role="status"><span>Coming soon</span></div>; }

/** Titled card with an optional control at the right of the title. */
export function Panel({ title, action, className, comingSoon = false, children }: { title: string; action?: ReactNode; className?: string; comingSoon?: boolean; children: ReactNode }) {
  return (
    <section className={cx("dash-panel", comingSoon && "is-soon", className)}>
      <header><h2>{title}</h2>{action && <div>{action}</div>}</header>
      {children}
      {comingSoon && <ComingSoon />}
    </section>
  );
}

/** Labelled horizontal bars. Bar length is `value` relative to `max` (default: the largest value). */
export function BarList({ items, max, label }: { items: readonly { label: string; value: number; tone?: "dark" | "gold" }[]; max?: number; label: string }) {
  const top = max ?? Math.max(1, ...items.map(item => item.value));
  return (
    <ul className="dash-bars" aria-label={label}>
      {items.map(item => (
        <li key={item.label}>
          <span>{item.label}</span>
          <span className="dash-bar" aria-hidden="true"><span data-tone={item.tone ?? "dark"} style={{ width: `${Math.min(100, (item.value / top) * 100)}%` }} /></span>
          <b>{item.value}</b>
        </li>
      ))}
    </ul>
  );
}

/** Large number, caption and a change indicator. */
export function Metric({ value, label, change }: { value: number | string; label: string; change?: { value: string; direction: "up" | "down" } }) {
  return (
    <div className="dash-metric">
      <strong>{value}</strong>
      <span>{label}</span>
      {change && <em data-direction={change.direction}><span aria-hidden="true">{change.direction === "up" ? "▲" : "▼"}</span> {change.value}<span className="sr-only"> {change.direction === "up" ? "increase" : "decrease"}</span></em>}
    </div>
  );
}

export function PriorityDot({ tone, label }: { tone: Tone; label: string }) { return <span className="dash-dot dash-dot--lg" data-tone={tone} role="img" aria-label={`${label} priority`} />; }

/** Small coloured status label for tables. */
export function StatusChip({ tone = "gray", children }: { tone?: Tone; children: ReactNode }) { return <span className="dash-chip" data-tone={tone}>{children}</span>; }

/** Two or more `Metric`s side by side with a divider. */
export function MetricGroup({ children }: { children: ReactNode }) { return <div className="dash-metrics">{children}</div>; }
