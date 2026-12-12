import type { CSSProperties } from "react";
import { cn } from "./ui/utils";

/**
 * Issue #536 (PRD #535, decision 4): a loading placeholder fitted to the section it stands in for, so the shell paints at once and nothing moves when the data arrives
 * (CLS under 0.1). Give it the real section's size: a fixed `height` (and `width` when it is not the full width) keeps the layout still.
 *
 * - `block`: one box (a card, a chart, a preview).
 * - `line`: `lines` text lines of one line height; the last of several is shorter, like the end of a paragraph.
 * - `circle`: an avatar or an icon, `size` wide and high.
 * - `table-rows`: `rows` rows of `columns` cells, each row `rowHeight` high (51 px by default, the height of a `.ds-record-table` row).
 *
 * The shapes are hidden from assistive technology. Pass `label` once per loading section ("Loading players") to announce it in a polite live region instead;
 * leave it out on the other placeholders in the same section. `aria-busy` belongs on the consumer's loading container, not on this live region, so the label is read. With reduced motion the shimmer stops.
 */
export type SkeletonVariant = "block" | "line" | "circle" | "table-rows";
type Length = number | string;
export type SkeletonProps = {
  variant?: SkeletonVariant;
  /** Width of the block, each line, or the whole table (default: full width). A number is pixels. */
  width?: Length;
  /** Height of the block (default 96 px) or of each line (default 1em). */
  height?: Length;
  /** `circle` only: its width and height (default 40 px). */
  size?: Length;
  /** `line` only: how many lines (default 1). */
  lines?: number;
  /** `table-rows` only: how many rows (default 5) and cells in each row (default 4). */
  rows?: number;
  columns?: number;
  /** `table-rows` only: the height of a row (default 51 px). */
  rowHeight?: Length;
  /** Announced once as "<label>" in a polite status region. Leave it out to keep the placeholder silent. */
  label?: string;
  className?: string;
};

const SKELETON_MAX = 50;
const px = (value: Length | undefined) => (typeof value === "number" ? `${value}px` : value);
const count = (value: number | undefined, fallback: number) => Math.min(SKELETON_MAX, Math.max(1, Math.floor(Number.isFinite(value) ? value! : fallback)));

export function Skeleton({ variant = "block", width, height, size, lines, rows, columns, rowHeight, label, className }: SkeletonProps) {
  const status = label ? { role: "status", "aria-live": "polite" as const } : { "aria-hidden": true };
  const announce = label ? <span className="ds-skeleton-label">{label}</span> : null;
  if (variant === "line") {
    const total = count(lines, 1), style: CSSProperties = { width: px(width) };
    return (
      <span {...status} className={cn("ds-skeleton-lines", className)} data-variant="line" style={style}>
        {announce}
        {Array.from({ length: total }, (_, index) => <span key={index} className="ds-skeleton-shape" data-short={total > 1 && index === total - 1 ? "" : undefined} style={{ height: px(height) }} />)}
      </span>
    );
  }
  if (variant === "table-rows") {
    const cells = count(columns, 4), style = { width: px(width), "--ds-skeleton-columns": cells, "--ds-skeleton-row": px(rowHeight) } as CSSProperties;
    return (
      <div {...status} className={cn("ds-skeleton-table", className)} data-variant="table-rows" style={style}>
        {announce}
        {Array.from({ length: count(rows, 5) }, (_, row) => (
          <div key={row} className="ds-skeleton-table__row">
            {Array.from({ length: cells }, (_, cell) => <span key={cell} className="ds-skeleton-shape" />)}
          </div>
        ))}
      </div>
    );
  }
  const side = px(size ?? 40);
  const style: CSSProperties = variant === "circle" ? { width: side, height: side } : { width: px(width), height: px(height ?? 96) };
  return (
    <span {...status} className={cn("ds-skeleton-shape", className)} data-variant={variant === "circle" ? "circle" : "block"} style={style}>
      {announce}
    </span>
  );
}
