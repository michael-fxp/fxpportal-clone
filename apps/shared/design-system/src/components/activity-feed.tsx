import type { ReactNode } from "react";
import type { ActivityRow } from "./activity-table";
import { cx } from "./utils";

/** One feed entry: an `ActivityRow` with an optional `actor`, shown in ink before the text. */
export type ActivityFeedRow = ActivityRow & { actor?: ReactNode };

/**
 * A log as a feed (plan 0106), after an issue panel's activity: one line per event with a small dot on a thin vertical rule, the actor, the text and a muted time;
 * a row's `detail` shows as a quote under it. An ordered list in the order given (newest first). `label` names it for screen readers.
 * `maxHeight` (px) caps it: it then scrolls inside a focusable region named by `label`. For a two-column table use `ActivityTable`.
 */
export function ActivityFeed({ rows, label = "Activity", emptyText = "No activity yet.", className, maxHeight }: { rows: readonly ActivityFeedRow[]; label?: string; emptyText?: string; className?: string; maxHeight?: number }) {
  if (!rows.length) return <p className="ds-feed-empty">{emptyText}</p>;
  const feed = (
    <ol className={cx("ds-feed", className)} aria-label={maxHeight === undefined ? label : undefined}>
      {rows.map(row => (
        <li key={row.id} className="ds-feed__item">
          <span className="ds-feed__dot" aria-hidden="true" />
          <div className="ds-feed__body">
            <p className="ds-feed__text">{row.actor && <span className="ds-feed__actor">{row.actor}</span>}{row.actor && " "}{row.activity}<span className="ds-feed__sep" aria-hidden="true"> · </span><time className="ds-feed__time" dateTime={row.dateTime}>{row.time}</time></p>
            {row.detail && <blockquote className="ds-feed__detail">{row.detail}</blockquote>}
          </div>
        </li>
      ))}
    </ol>
  );
  if (maxHeight === undefined) return feed;
  return <div className="ds-feed-scroll" role="region" aria-label={label} tabIndex={0} style={{ maxHeight, overflowY: "auto" }}>{feed}</div>;
}
