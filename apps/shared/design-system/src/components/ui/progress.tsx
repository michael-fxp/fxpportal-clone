"use client";
import type { ComponentProps, CSSProperties, ReactElement } from "react";
import { Progress as ProgressPrimitive } from "radix-ui";
import { cn } from "./utils";

/**
 * shadcn/ui Progress on Radix Progress, without Tailwind classes. The bar is sized by the caller (`indicatorStyle`), and
 * `indicator` replaces the default `<div>` bar (Radix `asChild`), for designs whose bar is another element.
 */
function Progress({ className, indicatorClassName, indicatorStyle, indicator, ...props }: ComponentProps<typeof ProgressPrimitive.Root> & { indicatorClassName?: string; indicatorStyle?: CSSProperties; indicator?: ReactElement }) {
  return (
    <ProgressPrimitive.Root className={cn(className)} {...props}>
      {indicator
        ? <ProgressPrimitive.Indicator asChild className={cn(indicatorClassName)} style={indicatorStyle}>{indicator}</ProgressPrimitive.Indicator>
        : <ProgressPrimitive.Indicator className={cn(indicatorClassName)} style={indicatorStyle} />}
    </ProgressPrimitive.Root>
  );
}

export { Progress };
