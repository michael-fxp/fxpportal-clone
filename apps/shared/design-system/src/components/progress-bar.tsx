import { cx } from "./utils";

/**
 * Issue #300: a brushed-gold progress bar (styled inside the player frame). `value` of `max`, clamped; the label names what is measured ("Highlights uploaded").
 */
export function ProgressBar({ value, max = 100, label, className }: { value: number; max?: number; label: string; className?: string }) {
  const now = Math.min(Math.max(value, 0), max > 0 ? max : 0), share = max > 0 ? (now / max) * 100 : 0;
  return (
    <div className={cx("ds-progress-bar", className)} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={now}>
      <span className="ds-progress-bar__fill" style={{ width: `${share}%` }} />
    </div>
  );
}

/**
 * Issue #300: a 2px step bar, one segment per step: done steps gold, the current step half filled, later steps in the track colour. `current` is the 0-based step on screen.
 * The label says it in words ("Step 2 of 4"), as the bar is a picture.
 */
export function StepBar({ total, current, label, className }: { total: number; current: number; label?: string; className?: string }) {
  const count = Math.max(0, Math.floor(total)), at = Math.min(Math.max(Math.floor(current), 0), Math.max(count - 1, 0));
  return (
    <div className={cx("ds-step-bar", className)} role="img" aria-label={label ?? `Step ${at + 1} of ${count}`}>
      {Array.from({ length: count }, (_, index) => <span key={index} className="ds-step-bar__step" data-state={index < at ? "done" : index === at ? "current" : "todo"} />)}
    </div>
  );
}
