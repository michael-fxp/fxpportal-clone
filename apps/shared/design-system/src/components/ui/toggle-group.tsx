"use client";
import type { ComponentProps } from "react";
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import { cn } from "./utils";

/** shadcn/ui ToggleGroup on Radix ToggleGroup, without the Tailwind variants and their context: callers pass the design system's classes. */
function ToggleGroup({ className, ...props }: ComponentProps<typeof ToggleGroupPrimitive.Root>) {
  return <ToggleGroupPrimitive.Root className={cn(className)} {...props} />;
}

function ToggleGroupItem({ className, ...props }: ComponentProps<typeof ToggleGroupPrimitive.Item>) {
  return <ToggleGroupPrimitive.Item className={cn(className)} {...props} />;
}

export { ToggleGroup, ToggleGroupItem };
