"use client";
import type { ComponentProps } from "react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { cn } from "./utils";

/** shadcn/ui RadioGroup on Radix RadioGroup, without Tailwind classes. Items render their children (the design system's pills) instead of upstream's circle indicator. */
function RadioGroup({ className, ...props }: ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return <RadioGroupPrimitive.Root className={cn(className)} {...props} />;
}

function RadioGroupItem({ className, ...props }: ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return <RadioGroupPrimitive.Item className={cn(className)} {...props} />;
}

export { RadioGroup, RadioGroupItem };
