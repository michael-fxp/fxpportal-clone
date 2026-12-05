"use client";
import { createElement, useId } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import * as Primitive from "./ui/accordion";
import { cx } from "./utils";

/**
 * Section cards (issue #394): a column of collapsible cards, built on the Radix Accordion like `Accordion` (issue #138).
 * Radix gives the keyboard (Enter and Space toggle, the arrow keys move between the headers), `aria-expanded`, `aria-controls` and the panel's `role="region"` labelled by its header.
 * Several cards can be open at once. Pass `value` and `onValueChange` to hold the open cards above the component (so they stay open or closed while the page around them changes),
 * or `defaultValue` to let the group hold them. A closed card's body is not rendered, so nothing in it can take focus.
 * `variant="joined"` (the Player Detail Stitch mockup) draws the sections as rows of one card, split by hairlines, with a larger title and the summary chip right after it.
 */
export function SectionCards({ value, defaultValue, onValueChange, variant = "cards", className, children }: {
  /** The open cards' `value`s, when the parent holds them. */
  value?: string[]; defaultValue?: string[]; onValueChange?: (value: string[]) => void;
  /** `cards`: one card per section. `joined`: the sections are rows of one card. */
  variant?: "cards" | "joined"; className?: string; children: ReactNode;
}) {
  const controlled = value !== undefined ? { value, onValueChange } : { defaultValue, onValueChange };
  return <Primitive.Accordion type="multiple" className={cx("ds-section-cards", variant === "joined" && "ds-section-cards--joined", className)} {...controlled}>{children}</Primitive.Accordion>;
}

/**
 * One section card: the header button holds the title and, on the right, a short status summary and the caret; the one-line description sits under it and stays shown when the card is closed.
 * The heading is an h2 by default (`headingLevel` for a page whose sections sit deeper). The description describes the button (`aria-describedby`).
 * The heading and the description sit in one `.ds-section-card__header` (issue #412): hover and keyboard focus highlight the whole header, the button's hit area stretches over it
 * (so a click on the description toggles too), and the caret is centred on it.
 */
export function SectionCard({ id, value, title, badge, summary, description, headingLevel = 2, className, children }: {
  id?: string;
  value: string; title: ReactNode;
  /** Optional inline chip or status badge shown right after the title. */
  badge?: ReactNode;
  /** The status on the right, such as "Requests open" or "5 entries". Short words, never the only place a fact is shown. */
  summary?: ReactNode;
  /** One line under the title saying what the section holds. */
  description?: ReactNode;
  headingLevel?: 2 | 3 | 4; className?: string; children?: ReactNode;
}) {
  const descriptionId = useId();
  const hasBadge = badge !== undefined && badge !== null && badge !== "";
  const trigger = (
    <Primitive.AccordionTrigger className="ds-section-card__trigger" aria-describedby={description ? descriptionId : undefined}>
      {hasBadge ? (
        <span className="ds-section-card__title-group">
          <span className="ds-section-card__title">{title}</span>
          <span className="ds-section-card__badge">{badge}</span>
        </span>
      ) : (
        <span className="ds-section-card__title">{title}</span>
      )}
      {summary !== undefined && summary !== null && summary !== "" && <span className="ds-section-card__summary">{summary}</span>}
      <Icon name="chevron" size={18} className="ds-section-card__caret" />
    </Primitive.AccordionTrigger>
  );
  return (
    <Primitive.AccordionItem id={id} value={value} className={cx("ds-section-card", className)}>
      <div className="ds-section-card__header">
        <Primitive.AccordionHeader asChild>{createElement(`h${headingLevel}`, { className: "ds-section-card__heading" }, trigger)}</Primitive.AccordionHeader>
        {description && <p id={descriptionId} className="ds-section-card__description">{description}</p>}
      </div>
      <Primitive.AccordionContent className="ds-section-card__content"><div className="ds-section-card__body">{children}</div></Primitive.AccordionContent>
    </Primitive.AccordionItem>
  );
}
