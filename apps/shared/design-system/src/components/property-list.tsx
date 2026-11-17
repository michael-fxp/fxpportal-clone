import type { CSSProperties, ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx } from "./utils";

/**
 * Facts of one record as rows (plan 0106), after an issue panel: a muted label in a fixed column on the left, the value on the right.
 * A `<dl>`; each `PropertyRow` is one `<div>` with its `<dt>` and `<dd>`. `labelWidth` (px) sets the label column (default 140). Under 560px the label stacks above its value.
 */
export function PropertyList({ children, labelWidth, className, "aria-label": label }: { children: ReactNode; labelWidth?: number; className?: string; "aria-label"?: string }) {
  const style = labelWidth ? ({ "--property-label-width": `${labelWidth}px` } as CSSProperties) : undefined;
  return <dl className={cx("ds-properties", className)} style={style} aria-label={label}>{children}</dl>;
}

/** One row of a `PropertyList`. The value can be text, a link or a control such as a ghost `Dropdown`. `tone="note"` sets a longer text on a tinted block. */
export function PropertyRow({ label, icon, tone, children }: { label: string; icon?: IconName; tone?: "note"; children: ReactNode }) {
  return (
    <div className={cx("ds-property", tone === "note" && "ds-property--note")}>
      <dt>{icon && <Icon name={icon} size={14} className="ds-property__icon" />}{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
