import type { ReactNode } from "react";
import { Button } from "./button";
import { cx } from "./utils";

/**
 * Editor Task Modal pieces (portal 0.147.1): layout blocks for a task panel in a `Modal layout="panel"`. Server-safe (no state), semantic tokens only, so light and dark both follow.
 */

export type DetailGridItem = {
  label: string; value: ReactNode;
  /** `note`: a tinted row across the whole grid, for a free-text note. */
  tone?: "note";
  /** Spans the whole row (a `note` always does). */
  wide?: boolean;
};

/** A record's facts as a compact `<dl>` grid: `columns` across (default 3) from 640px, 1 column on phones. Wide and note items span the row. */
export function DetailGrid({ items, columns = 3, className, "aria-label": label }: { items: readonly DetailGridItem[]; columns?: 2 | 3 | 4; className?: string; "aria-label"?: string }) {
  return (
    <dl className={cx("ds-detail-grid", `ds-detail-grid--${columns}`, className)} aria-label={label}>
      {items.map(item => (
        <div key={item.label} className={cx("ds-detail-grid__item", (item.wide || item.tone === "note") && "ds-detail-grid__item--wide", item.tone === "note" && "ds-detail-grid__item--note")}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Equal columns side by side (default 2) that stack under 640px, such as two deliverables. */
export function ColumnGrid({ columns = 2, children, className, "aria-label": label }: { columns?: 2 | 3; children: ReactNode; className?: string; "aria-label"?: string }) {
  return <div className={cx("ds-column-grid", `ds-column-grid--${columns}`, className)} role={label ? "group" : undefined} aria-label={label}>{children}</div>;
}

/** A compact status card: a title and one muted line on the left, a badge (for example a `StatusBadge`) on the right. */
export function TaskStatusCard({ title, description, badge, className }: { title: string; description?: ReactNode; badge?: ReactNode; className?: string }) {
  return (
    <div className={cx("ds-task-status", className)} role="status">
      <div className="ds-task-status__text">
        <p className="ds-task-status__title">{title}</p>
        {description && <p className="ds-task-status__description">{description}</p>}
      </div>
      {badge && <div className="ds-task-status__badge">{badge}</div>}
    </div>
  );
}

/** A file that is in: its thumbnail (or icon), its name and one muted line, and a Remove button. */
export function UploadedFileCard({ media, name, meta, onRemove, removeLabel = "Remove", className }: { media: ReactNode; name: string; meta?: ReactNode; onRemove: () => void; removeLabel?: string; className?: string }) {
  return (
    <div className={cx("ds-file-card", className)}>
      <div className="ds-file-card__media">{media}</div>
      <div className="ds-file-card__body">
        <p className="ds-file-card__name" title={name}>{name}</p>
        {meta && <p className="ds-file-card__meta">{meta}</p>}
        <Button type="button" size="small" variant="secondary" icon="close" onClick={onRemove}>{removeLabel}</Button>
      </div>
    </div>
  );
}
