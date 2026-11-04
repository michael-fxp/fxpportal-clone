import type { HTMLAttributes } from "react";
import { cx } from "./internal";

/**
 * A row of related `Button`s (the name `ButtonGroup` is the single-choice pill field): one gap between them, wrapping on a narrow screen (each button then takes the full width below
 * 760px). Use it for actions that belong together, for example a page's secondary action next to its decision buttons; put any notice about an action under the group, not inside it.
 * `label` names the group for screen readers.
 */
export function ActionGroup({ children, className, label, ...rest }: HTMLAttributes<HTMLDivElement> & { label?: string }) {
  return <div role="group" aria-label={label} className={cx("fxp-action-group", className)} {...rest}>{children}</div>;
}
