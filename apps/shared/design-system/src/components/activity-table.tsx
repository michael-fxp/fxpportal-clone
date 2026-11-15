import type { ReactNode } from "react";
import { cx } from "./utils";

/** One thing that happened. `time` is display text (for example "10 Nov 2026, 2:30 AM PHT") and `dateTime` the machine-readable moment; `detail` is a note that came with it. */
export type ActivityRow = { id: string; time: string; dateTime?: string; activity: ReactNode; detail?: ReactNode };

/**
 * A log in two columns, Time and Activity, in the order given (newest first). A real table, so a screen reader reads each row with its headers;
 * `label` is its caption. A row's `detail` shows as a quote under its text. Both columns stay at 375px: the time wraps to two lines.
 * `maxHeight` (px) caps the log's height: it then scrolls inside a focusable region named by `label`, so keyboard users can scroll it too (plan 0098).
 * For a few dated events with a status dot use `Timeline`; for records with sorting and paging use `RecordDataTable`.
 */
export function ActivityTable({ rows, label = "Activity", emptyText = "No activity yet.", className, maxHeight }: { rows: readonly ActivityRow[]; label?: string; emptyText?: string; className?: string; maxHeight?: number }) {
  if (!rows.length) return <p className="ds-activity-empty">{emptyText}</p>;
  const table = (
    <table className={cx("ds-activity", className)}>
      <caption className="sr-only">{label}</caption>
      <thead><tr><th scope="col">Time</th><th scope="col">Activity</th></tr></thead>
      <tbody>
        {rows.map(row => (
          <tr key={row.id}>
            <td><time dateTime={row.dateTime}>{row.time}</time></td>
            <td>
              <p className="ds-activity__text">{row.activity}</p>
              {row.detail && <blockquote className="ds-activity__detail">{row.detail}</blockquote>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  if (maxHeight === undefined) return table;
  return <div className="ds-activity-scroll" role="region" aria-label={label} tabIndex={0} style={{ maxHeight, overflowY: "auto" }}>{table}</div>;
}
