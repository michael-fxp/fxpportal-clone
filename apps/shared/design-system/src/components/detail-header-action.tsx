import type { ComponentProps } from "react";
import { Button } from "./button";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Tooltip } from "./tooltip";

// Issue #660: apart from ./detail-header.tsx, so a page with a DetailHeader and no icon actions (the /pay page) does not load Radix Tooltip.
/**
 * Issue #414: an icon-only action for a `DetailHeader` card's actions (Message, Edit): a square, borderless button with the icon, `label` as its accessible name and a
 * tooltip on hover or focus. `tooltip` replaces the label in the tooltip, such as why a disabled action is off; the tooltip still shows on a disabled button.
 */
export function DetailHeaderAction({ label, icon, tooltip, className, ...props }: Omit<ComponentProps<"button">, "children" | "aria-label"> & { label: string; icon: IconName; tooltip?: string }) {
  return (
    <Tooltip content={tooltip ?? label}>
      <Button type="button" variant="clear" size="small" aria-label={label} className={["ds-detail-header__icon-action", className].filter(Boolean).join(" ")} {...props}><Icon name={icon} size={18} /></Button>
    </Tooltip>
  );
}
