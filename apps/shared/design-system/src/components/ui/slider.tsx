"use client";
import type { ComponentProps } from "react";
import { Slider as SliderPrimitive } from "radix-ui";
import { cn } from "./utils";

/**
 * shadcn/ui Slider on Radix Slider, without Tailwind classes. One thumb per value; `thumbLabels` names each thumb
 * (upstream leaves thumbs unnamed) and `thumbProps` adds props per thumb. `trackClassName` and `thumbClassName` carry the design system's classes.
 */
function Slider({ className, trackClassName, thumbClassName, thumbLabels = [], thumbProps, defaultValue, value, min = 0, max = 100, ...props }: ComponentProps<typeof SliderPrimitive.Root> & { trackClassName?: string; thumbClassName?: string; thumbLabels?: readonly string[]; /** Extra props for each thumb, by position. */ thumbProps?: (index: number) => ComponentProps<typeof SliderPrimitive.Thumb> }) {
  const values = Array.isArray(value) ? value : Array.isArray(defaultValue) ? defaultValue : [min, max];
  return (
    <SliderPrimitive.Root className={cn(className)} defaultValue={defaultValue} value={value} min={min} max={max} {...props}>
      <SliderPrimitive.Track className={cn(trackClassName)}>
        <SliderPrimitive.Range />
      </SliderPrimitive.Track>
      {values.map((_, index) => <SliderPrimitive.Thumb key={index} className={cn(thumbClassName)} aria-label={thumbLabels[index]} {...thumbProps?.(index)} />)}
    </SliderPrimitive.Root>
  );
}

export { Slider };
