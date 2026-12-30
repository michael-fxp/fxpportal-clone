"use client";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useId, useState } from "react";
import { Button } from "./button";
import { Icon } from "./icons";
import { ToneChip } from "./tone-chip-base";
import type { ButtonIconMotion, ButtonVariant } from "./button";
import type { IconName } from "./icons";
import { cx } from "./utils";

/**
 * One titled part of a long single-page form: a heading, a short description and the fields. Sections stack inside one `form-card` and are
 * separated by a rule; there are no steps and no progress. The section is a labelled landmark region, so screen-reader users can jump between them.
 * Fields go in `children` (they are laid out in a one-column grid; use `wizard-grid` inside for two columns).
 *
 * Issue #371: `card` draws the section as its own card (stack cards in a `form-sections` form instead of a `form-card`). `number` and `tag` add a step number before the
 * title and a chip after it. `collapsible` makes the title a real toggle button (`aria-expanded`, `aria-controls`); the whole header row is its hit area. It opens at
 * `defaultOpen`, or follows a controlled `open` with `onOpenChange` (for an Expand all button). A closed section keeps its fields mounted but `hidden`, so their
 * answers and effects stay. A collapsible section is always a card.
 * Issue #705: `action` is a control at the end of the header row (an "Edit" button that opens a modal for the section's less used fields); `errorCount` shows a red chip
 * ("2 errors") after the title when the section holds fields with a problem, also when the problem is in a field that is not on the page.
 * `compact` is the card for a form read mostly on a phone: a 16px title, tighter padding, and the description under the whole header row, so `action` never narrows it.
 */
export function FormSection({ title, description, id, className, children, card = false, compact = false, number, tag, action, errorCount = 0, collapsible = false, defaultOpen = true, open, onOpenChange }: {
  title: string; description?: string; id?: string; className?: string; children: ReactNode;
  card?: boolean; compact?: boolean; number?: number; tag?: ReactNode; action?: ReactNode; errorCount?: number; collapsible?: boolean; defaultOpen?: boolean; open?: boolean; onOpenChange?: (open: boolean) => void;
}) {
  const generated = "form-section-" + useId().replaceAll(":", ""), base = id ?? generated, headingId = base + "-title", panelId = base + "-panel", descriptionId = base + "-description";
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const shown = !collapsible || (open ?? ownOpen);
  const toggle = () => { const next = !shown; if (open === undefined) setOwnOpen(next); onOpenChange?.(next); };
  const rich = card || number !== undefined || Boolean(tag) || Boolean(action) || errorCount > 0 || collapsible;
  const heading = !rich ? (
    <div className="form-section__heading">
      <h2 id={headingId}>{title}</h2>
      {description && <p>{description}</p>}
    </div>
  ) : (
    <div className="form-section__heading">
      {number !== undefined && <span className="form-section__number" aria-hidden="true">{number}</span>}
      <div className="form-section__titles">
        <div className="form-section__title-row">
          {collapsible
            ? <h2 id={headingId}><button type="button" className="form-section__toggle" aria-expanded={shown} aria-controls={panelId} aria-describedby={description ? descriptionId : undefined} onClick={toggle}>{title}</button></h2>
            : <h2 id={headingId}>{title}</h2>}
          {tag && <span className="form-section__tag">{tag}</span>}
          {errorCount > 0 && <span className="form-section__tag form-section__errors" role="status"><ToneChip tone="danger" mono>{errorCount} {errorCount === 1 ? "error" : "errors"}</ToneChip></span>}
        </div>
        {description && <p id={descriptionId}>{description}</p>}
      </div>
      {action && <div className="form-section__action">{action}</div>}
      {collapsible && <Icon name={shown ? "chevron-up" : "chevron"} className="form-section__chevron" />}
    </div>
  );
  return (
    <section className={cx("form-section", (card || collapsible) && "form-section--card", compact && "form-section--compact", collapsible && "form-section--collapsible", collapsible && !shown && "form-section--closed", className)} id={id} aria-labelledby={headingId}
      data-open={collapsible ? String(shown) : undefined}>
      {heading}
      <div className="form-fields" id={collapsible ? panelId : undefined} hidden={!shown || undefined}>{children}</div>
    </section>
  );
}

/** Issue #371: a sub-group of fields inside a form section, on a quiet panel, under a small heading with an optional note or chip at the end of its row. A named group. */
export function FormGroup({ title, aside, card = false, tone, className, children }: {
  title?: string; aside?: ReactNode;
  /** Issue #705: a bordered panel of its own (a window of the pathway staircase), also when it sits beside another. `tone="accent"` gives it a gold edge (window 2). */
  card?: boolean; tone?: "accent"; className?: string; children: ReactNode;
}) {
  const headingId = "form-group-" + useId().replaceAll(":", "");
  return (
    <div className={cx("form-group", card && "form-group--card", tone === "accent" && "form-group--accent", className)} role={title ? "group" : undefined} aria-labelledby={title ? headingId : undefined}>
      {(title || aside) && <div className="form-group__head">{title && <h3 id={headingId}>{title}</h3>}{aside && <span className="form-group__aside">{aside}</span>}</div>}
      {children}
    </div>
  );
}

/** Issue #371: a closed-by-default panel inside a form group for rarely needed content (native details and summary). */
export function FormDisclosure({ summary, defaultOpen = false, children }: { summary: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  return (
    <details className="form-disclosure" open={defaultOpen || undefined}>
      <summary className="form-disclosure__summary"><span>{summary}</span><Icon name="chevron" className="form-disclosure__chevron" /></summary>
      <div className="form-disclosure__body">{children}</div>
    </details>
  );
}

/** Footer of a single-page form: an optional quiet Save draft action and the one submit button. The submit button submits the surrounding form. */
export function FormActions({ submitLabel = "Submit", onSaveDraft, saveLabel = "Save draft", busy = false, submitProps, align = "end", submitIcon, submitMotion, submitVariant = "primary", aside, divided = false }: {
  submitLabel?: string; onSaveDraft?: () => void; saveLabel?: string; /** Where the buttons sit on a wide screen: at the end (default) or the start. On a narrow screen they take the full width either way. */ align?: "start" | "end";
  /** Turn the submit button off and mark it busy while a request runs; it keeps the keyboard focus (issue #898). */
  busy?: boolean; submitProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  /** Issue #300: a decorative icon before the submit label, optionally animated (player frame only). */
  submitIcon?: IconName; submitMotion?: ButtonIconMotion;
  /** Issue #300: `secondary` when another button is the screen's one primary action (the paid "You're in" with a second payment). Default primary. */
  submitVariant?: ButtonVariant;
  /** Optional content aligned to the opposite end of the footer row (for example draft status and a Clear form button). */
  aside?: ReactNode;
  /** Draw a 1px top border separating the footer row from the fields above it. */
  divided?: boolean;
}) {
  const buttons = (
    <>
      {onSaveDraft && <Button type="button" variant="clear" size="small" onClick={onSaveDraft}>{saveLabel}</Button>}
      <Button type="submit" variant={submitVariant} busy={busy} icon={submitIcon} motion={submitMotion} {...submitProps}>{submitLabel}</Button>
    </>
  );
  return (
    <div className={cx("form-actions", align === "start" && "form-actions--start", divided && "form-actions--divided", Boolean(aside) && "form-actions--split")}>
      {aside ? <><div className="form-actions__primary">{buttons}</div><div className="form-actions__aside">{aside}</div></> : buttons}
    </div>
  );
}
