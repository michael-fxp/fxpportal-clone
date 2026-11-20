"use client";
import type { ComponentProps } from "react";
import { Accordion as AccordionPrimitive } from "radix-ui";

/** shadcn/ui Accordion on Radix Accordion, without Tailwind classes. Keyboard (Enter, Space, arrows, Home, End) and ARIA come from Radix. */
function Accordion(props: ComponentProps<typeof AccordionPrimitive.Root>) {
  return <AccordionPrimitive.Root {...props} />;
}

function AccordionItem(props: ComponentProps<typeof AccordionPrimitive.Item>) {
  return <AccordionPrimitive.Item {...props} />;
}

function AccordionHeader(props: ComponentProps<typeof AccordionPrimitive.Header>) {
  return <AccordionPrimitive.Header {...props} />;
}

function AccordionTrigger(props: ComponentProps<typeof AccordionPrimitive.Trigger>) {
  return <AccordionPrimitive.Trigger {...props} />;
}

function AccordionContent(props: ComponentProps<typeof AccordionPrimitive.Content>) {
  return <AccordionPrimitive.Content {...props} />;
}

export { Accordion, AccordionItem, AccordionHeader, AccordionTrigger, AccordionContent };
