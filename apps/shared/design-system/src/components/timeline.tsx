import type { StatusTone } from "./status-badge";
import { cx } from "./utils";

/**
 * One dated event. `date` and `time` are display text (for example "Sep 14, 2026" and "2h ago"); `dateTime` is the machine-readable moment.
 * `dateTitle` is an optional hover text for the date, for example the full date when `date` is short. `actor` (who did it) shows as a muted line under the title;
 * `href` makes the title a link to the related page.
 */
export type TimelineItem = { id: string; title: string; date: string; dateTime?: string; dateTitle?: string; time?: string; tone?: StatusTone; actor?: string; href?: string };

/**
 * Dated events in the order given (newest first), joined by a vertical line (plan 0068). Each row has a status dot coloured by its tone, the date,
 * a description and a relative time. The dot is decorative: the description says what happened. On narrow screens the date moves above the text.
 * A date longer than its column wraps inside it and never runs onto the description.
 */
export function Timeline({ items, empty = "No recent activity.", label = "Activity", className }: { items: readonly TimelineItem[]; empty?: string; label?: string; className?: string }) {
  if (!items.length) return <p className="ds-timeline-empty">{empty}</p>;
  return (
    <ol className={cx("ds-timeline", className)} aria-label={label}>
      {items.map(item => (
        <li key={item.id} className={`ds-timeline__item ds-timeline__item--${item.tone ?? "neutral"}`}>
          <span className="ds-timeline__dot" aria-hidden="true" />
          <time className="ds-timeline__date" dateTime={item.dateTime} title={item.dateTitle}>{item.date}</time>
          <span className="ds-timeline__title">{item.href ? <a href={item.href}>{item.title}</a> : item.title}{item.actor && <span className="ds-timeline__actor">{item.actor}</span>}</span>
          {item.time && <span className="ds-timeline__time">{item.time}</span>}
        </li>
      ))}
    </ol>
  );
}
