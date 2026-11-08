"use client";
import type { ComponentProps } from "react";
import { Separator as SeparatorPrimitive } from "radix-ui";
import { cn } from "./utils";

/** shadcn/ui Separator on Radix Separator, without Tailwind classes. Upstream defaults to decorative; here a separator is semantic unless told otherwise. */
function Separator({ className, orientation = "horizontal", decorative = false, ...props }: ComponentProps<typeof SeparatorPrimitive.Root>) {
  return <SeparatorPrimitive.Root decorative={decorative} orientation={orientation} className={cn(className)} {...props} />;
}

export { Separator };
