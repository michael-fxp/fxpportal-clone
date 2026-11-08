"use client";
import { cloneElement, useId, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Tooltip as TooltipRoot, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip";
import { cx } from "./utils";

/**
 * Small pill that names a control on hover or keyboard focus, on the shadcn/Radix Tooltip. It opens in a portal, so table
 * scroll areas do not clip it. The child gets `aria-describedby`; a disabled child still shows it (hover is on the wrapper).
 */
export function Tooltip({ content, shortcut, shortcutIcon, tone = "dark", placement = "top", delay = 150, children }: {
  content: ReactNode;
  /** Key or combination shown after the text, for example "K". */
  shortcut?: string;
  /** Icon shown as the shortcut instead of text (for example the command key). */
  shortcutIcon?: IconName;
  tone?: "dark" | "light"; placement?: "top" | "bottom"; delay?: number;
  children: ReactElement<{ "aria-describedby"?: string }>;
}) {
  const id = useId().replaceAll(":", ""), [open, setOpen] = useState(false);
  return (
    <TooltipProvider delayDuration={delay}>
      <TooltipRoot open={open} onOpenChange={setOpen}>
        {/* The wrapper takes the hover, so a disabled control still shows the tooltip. Radix's state attributes stay off it so the markup is unchanged; the description goes on the control. */}
        <TooltipTrigger asChild aria-describedby={undefined} data-state={undefined}>
          <span className="ds-tooltip-wrap">
            {cloneElement(children, { "aria-describedby": open ? id : children.props["aria-describedby"] })}
          </span>
        </TooltipTrigger>
        <TooltipContent id={id} role="tooltip" side={placement} sideOffset={8} collisionPadding={{ top: 4, bottom: 4, left: 8, right: 8 }} className={cx("ds-tooltip", `ds-tooltip--${tone}`)}>
          {content}
          {(shortcut || shortcutIcon) && <kbd>{shortcutIcon ? <Icon name={shortcutIcon} size={14} /> : shortcut}</kbd>}
        </TooltipContent>
      </TooltipRoot>
    </TooltipProvider>
  );
}
