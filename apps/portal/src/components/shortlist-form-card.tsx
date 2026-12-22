import { Item, StatusBadge, buttonClass } from "@fxp/design-system";
import { SHORTLIST_CARD, SHORTLIST_FORM_HREF } from "@/lib/shortlist-form";
import type { ShortlistFormState } from "@/lib/shortlist-form";

/**
 * Issue #702: the Shortlist form's card after the YouTube link (the video step) and on the live Home. Not submitted: "Fill in your Shortlist form" (or, grandfathered, "Check
 * your Shortlist form") with a button to /player/shortlist. Submitted: "Submitted" with View / Edit.
 */
export function ShortlistFormCard({ form }: { form: ShortlistFormState | undefined }) {
  if (form?.submittedAt) {
    return <Item variant="outline" icon="star" title={SHORTLIST_CARD.submittedTitle} description={<StatusBadge tone="success" icon="check-circle">{SHORTLIST_CARD.submitted}</StatusBadge>}
      actions={<a className={buttonClass({ variant: "secondary", size: "small" })} href={SHORTLIST_FORM_HREF}>{SHORTLIST_CARD.edit}</a>} />;
  }
  const review = !!form?.grandfatheredAt;
  return <Item variant="outline" tone="warning" icon="star" title={review ? SHORTLIST_CARD.reviewTitle : SHORTLIST_CARD.title} description={review ? SHORTLIST_CARD.reviewLine : SHORTLIST_CARD.line}
    actions={<a className={buttonClass({ size: "small" })} href={SHORTLIST_FORM_HREF}>{SHORTLIST_CARD.action}</a>} />;
}
