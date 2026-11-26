import { useId } from "react";
import type { ReactNode } from "react";
import { cx } from "./utils";

/** The ring's fill, 0 to 1, from steps done out of all steps. No steps: 0. */
export const ringFraction = (done: number, total: number) => total > 0 ? Math.min(Math.max(done / total, 0), 1) : 0;

/**
 * A progress ring for the player's journey (issue #171): the share done as a gold arc, the percentage in the middle. A chart, not an icon, so it is drawn here.
 * The label states the progress in words for assistive technology ("2 of 5 steps done").
 * With `caption` (issue #227) it is a score: `done` as a large number with the caption under it ("60" over "WINDOW READY"); give a `label` such as "Window ready, 60 of 100".
 */
export function ProgressRing({ done, total, size = 64, label, caption, className, children }: { done: number; total: number; size?: number; label?: string;
  /** A score ring: the number `done` in the middle with this caption under it, in place of the percentage. */
  caption?: string; className?: string;
  /** Shown in the middle in place of the percentage, for example the player's initials (an avatar with its progress around it). */
  children?: ReactNode }) {
  const fraction = ringFraction(done, total), stroke = Math.max(4, Math.round(size / 11)), radius = (size - stroke) / 2, length = 2 * Math.PI * radius;
  const text = label ?? `${done} of ${total} steps done`;
  // Issue #300: the brushed-gold stroke. A stroke cannot take a CSS gradient, so the ring carries its own; the player frame points `--ring-brush` at it, elsewhere the arc stays flat gold.
  const brush = `ds-ring-brush-${useId().replace(/[^\w-]/g, "")}`;
  return (
    <span className={cx("ds-ring", caption ? "ds-ring--score" : undefined, className)} role="img" aria-label={text} style={{ width: size, height: size, ["--ring-size" as string]: `${size}px`, ["--ring-brush" as string]: `url(#${brush})` }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs><linearGradient id={brush} x1="0" y1="0" x2="1" y2="1"><stop offset="0" style={{ stopColor: "var(--brush-hi)" }} /><stop offset=".42" style={{ stopColor: "var(--brush-mid)" }} /><stop offset="1" style={{ stopColor: "var(--brush-lo)" }} /></linearGradient></defs>
        <circle className="ds-ring__track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} fill="none" />
        <circle className="ds-ring__value" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={length} strokeDashoffset={length * (1 - fraction)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      {children ? <span className="ds-ring__inner" aria-hidden="true">{children}</span>
        : caption ? <span className="ds-ring__inner ds-ring__score" aria-hidden="true"><span className="ds-ring__number">{done}</span><span className="ds-ring__caption">{caption}</span></span>
        : <span className="ds-ring__text" aria-hidden="true">{Math.round(fraction * 100)}%</span>}
    </span>
  );
}
