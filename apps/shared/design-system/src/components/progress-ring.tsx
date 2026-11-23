import type { ReactNode } from "react";
import { cx } from "./utils";

/** The ring's fill, 0 to 1, from steps done out of all steps. No steps: 0. */
export const ringFraction = (done: number, total: number) => total > 0 ? Math.min(Math.max(done / total, 0), 1) : 0;

/**
 * A progress ring for the player's journey (issue #171): the share done as a gold arc, the percentage in the middle. A chart, not an icon, so it is drawn here.
 * The label states the progress in words for assistive technology ("2 of 5 steps done").
 */
export function ProgressRing({ done, total, size = 64, label, className, children }: { done: number; total: number; size?: number; label?: string; className?: string;
  /** Shown in the middle in place of the percentage, for example the player's initials (an avatar with its progress around it). */
  children?: ReactNode }) {
  const fraction = ringFraction(done, total), stroke = Math.max(4, Math.round(size / 11)), radius = (size - stroke) / 2, length = 2 * Math.PI * radius;
  const text = label ?? `${done} of ${total} steps done`;
  return (
    <span className={cx("ds-ring", className)} role="img" aria-label={text} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="ds-ring__track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} fill="none" />
        <circle className="ds-ring__value" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={length} strokeDashoffset={length * (1 - fraction)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      {children ? <span className="ds-ring__inner" aria-hidden="true">{children}</span> : <span className="ds-ring__text" aria-hidden="true">{Math.round(fraction * 100)}%</span>}
    </span>
  );
}
