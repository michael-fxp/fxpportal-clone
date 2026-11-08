"use client";
import type { ComponentProps } from "react";
import { Toggle as TogglePrimitive } from "radix-ui";
import { cn } from "./utils";

/** shadcn/ui Toggle on Radix Toggle, without the Tailwind variants: callers pass the design system's class. */
function Toggle({ className, ...props }: ComponentProps<typeof TogglePrimitive.Root>) {
  return <TogglePrimitive.Root className={cn(className)} {...props} />;
}

export { Toggle };
