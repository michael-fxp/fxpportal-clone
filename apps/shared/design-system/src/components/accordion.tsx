"use client";
import type { ComponentProps, ReactNode } from "react";
import { ShowMore } from "./show-more";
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

/** The header row: a button inside Radix's header (an h3), no chevron. `meta` sits on the right. */
export function AccordionTrigger({ className, children, meta, ...props }: ComponentProps<typeof Primitive.AccordionTrigger> & { meta?: ReactNode }) {
  return (
    <Primitive.AccordionHeader className="ds-accordion__header">
      <Primitive.AccordionTrigger className={cn("ds-accordion__trigger", className)} {...props}>
        <span className="ds-accordion__title">{children}</span>
        {meta !== undefined && <span className="ds-accordion__meta">{meta}</span>}
      </Primitive.AccordionTrigger>
    </Primitive.AccordionHeader>
  );
}

/** The panel. Long content is cut to `lines` lines with Show more / Show less (ShowMore); short content shows as is. */
export function AccordionContent({ className, children, lines = 4, ...props }: ComponentProps<typeof Primitive.AccordionContent> & { lines?: number }) {
  return <Primitive.AccordionContent className="ds-accordion__content" {...props}><ShowMore lines={lines} className="ds-accordion__more"><div className={cn("ds-accordion__body", className)}>{children}</div></ShowMore></Primitive.AccordionContent>;
}
