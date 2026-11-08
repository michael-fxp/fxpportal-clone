"use client";
import type { ComponentProps } from "react";
import { Label as LabelPrimitive } from "radix-ui";
import { cn } from "./utils";

/** shadcn/ui Label on Radix Label (a native label that does not select its text on a double click), without Tailwind classes. */
function Label({ className, ...props }: ComponentProps<typeof LabelPrimitive.Root>) {
  return <LabelPrimitive.Root className={cn(className)} {...props} />;
}

export { Label };
