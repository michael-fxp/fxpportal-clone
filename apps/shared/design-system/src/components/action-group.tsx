import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { Icon, type IconName } from "./icons";
import { cx } from "./internal";

/**
 * A row of related `Button`s (`ChoiceGroup` is the single-choice pill field; `ButtonGroup` joins actions in one rounded box): one gap between them, wrapping on a narrow screen (each button then takes the full width below
 * 760px). Use it for actions that belong together, for example a page's secondary action next to its decision buttons; put any notice about an action under the group, not inside it.
 * `label` names the group for screen readers.
 */
export function ActionGroup({ children, className, label, ...rest }: HTMLAttributes<HTMLDivElement> & { label?: string }) {
  return <div role="group" aria-label={label} className={cx("fxp-action-group", className)} {...rest}>{children}</div>;
}

export type JoinedButtonItem = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & { label: string; iconBefore?: IconName; iconAfter?: IconName };

/**
 * Equal-width buttons attached in one outlined box with dividers between them. Each button runs its own action and none stays selected: use `SegmentedControl` to choose one option and
 * `ActionGroup` for separate `Button`s. Each item takes the usual button attributes (`onClick`, `disabled`) and optional decorative `iconBefore` and `iconAfter` around its text. `label` names the group for screen readers.
 */
export function JoinedButtonGroup({ items, label, className, ...rest }: Omit<HTMLAttributes<HTMLDivElement>, "children"> & { items: readonly JoinedButtonItem[]; label: string }) {
  return (
    <div role="group" aria-label={label} className={cx("fxp-joined-group", className)} {...rest}>
      {items.map(({ label: itemLabel, iconBefore, iconAfter, ...button }, index) => (
        <button key={index} type="button" {...button}>
          {iconBefore ? <Icon name={iconBefore} size={16} /> : null}
          {itemLabel}
          {iconAfter ? <Icon name={iconAfter} size={16} /> : null}
        </button>
      ))}
    </div>
  );
}
