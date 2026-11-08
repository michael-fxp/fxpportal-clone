"use client";
import type { ComponentProps } from "react";
import { Select as SelectPrimitive } from "radix-ui";
import { cn } from "./utils";

/**
 * shadcn/ui Select on Radix Select, without Tailwind classes or icons. `SelectContent` always uses popper positioning
 * (as the shadcn default does) and takes `viewportClassName` for the scrolling list; the scroll buttons are left out,
 * since the list keeps its own scrollbar. `SelectValue` is left out: callers render the chosen label themselves.
 */
function Select(props: ComponentProps<typeof SelectPrimitive.Root>) {
  return <SelectPrimitive.Root {...props} />;
}

function SelectTrigger({ className, ...props }: ComponentProps<typeof SelectPrimitive.Trigger>) {
  return <SelectPrimitive.Trigger className={cn(className)} {...props} />;
}

function SelectContent({ className, viewportClassName, children, position = "popper", ...props }: ComponentProps<typeof SelectPrimitive.Content> & { viewportClassName?: string }) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content className={cn(className)} position={position} {...props}>
        <SelectPrimitive.Viewport className={cn(viewportClassName)}>{children}</SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}

function SelectItem({ className, ...props }: ComponentProps<typeof SelectPrimitive.Item>) {
  return <SelectPrimitive.Item className={cn(className)} {...props} />;
}

function SelectItemText(props: ComponentProps<typeof SelectPrimitive.ItemText>) {
  return <SelectPrimitive.ItemText {...props} />;
}

export { Select, SelectContent, SelectItem, SelectItemText, SelectTrigger };
