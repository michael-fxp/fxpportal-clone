"use client";
import type { ComponentProps, ReactNode } from "react";
import { Icon } from "./icons";
import * as Primitive from "./ui/accordion";
import { cn } from "./ui/utils";

/**
 * Accordion (issue #138): items that open and close in place, one header row each, the shared --ds-rule line between items.
 * Radix gives the keyboard (Enter and Space toggle, arrows move between headers), `aria-expanded`, `aria-controls` and the panel's `role="region"`.
 * A closed panel is not rendered, so nothing in it can take focus. Pass `type="multiple"` to let several items stay open.
 */
export function Accordion({ className, ...props }: ComponentProps<typeof Primitive.Accordion>) {
  return <Primitive.Accordion className={cn("ds-accordion", className)} {...props} />;
}

export function AccordionItem({ className, ...props }: ComponentProps<typeof Primitive.AccordionItem>) {
  return <Primitive.AccordionItem className={cn("ds-accordion__item", className)} {...props} />;
}

/** The header row: a button inside Radix's header (an h3), the caret as the design system's chevron. `meta` sits on the right, before the caret. */
export function AccordionTrigger({ className, children, meta, ...props }: ComponentProps<typeof Primitive.AccordionTrigger> & { meta?: ReactNode }) {
  return (
    <Primitive.AccordionHeader className="ds-accordion__header">
      <Primitive.AccordionTrigger className={cn("ds-accordion__trigger", className)} {...props}>
        <span className="ds-accordion__title">{children}</span>
        {meta !== undefined && <span className="ds-accordion__meta">{meta}</span>}
        <Icon name="chevron" size={18} className="ds-accordion__caret" />
      </Primitive.AccordionTrigger>
    </Primitive.AccordionHeader>
  );
}

export function AccordionContent({ className, children, ...props }: ComponentProps<typeof Primitive.AccordionContent>) {
  return <Primitive.AccordionContent className="ds-accordion__content" {...props}><div className={cn("ds-accordion__body", className)}>{children}</div></Primitive.AccordionContent>;
}
