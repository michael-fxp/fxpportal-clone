"use client";
import type { ComponentProps } from "react";
import { Switch as SwitchPrimitive } from "radix-ui";
import { cn } from "./utils";

/** shadcn/ui Switch on Radix Switch, without Tailwind classes; `thumbClassName` styles the thumb. */
function Switch({ className, thumbClassName, ...props }: ComponentProps<typeof SwitchPrimitive.Root> & { thumbClassName?: string }) {
  return (
    <SwitchPrimitive.Root className={cn(className)} {...props}>
      <SwitchPrimitive.Thumb className={cn(thumbClassName)} />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
