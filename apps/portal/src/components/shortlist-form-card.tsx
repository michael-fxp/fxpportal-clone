import { Item, StatusBadge, buttonClass } from "@fxp/design-system";
import { SHORTLIST_CARD, SHORTLIST_FORM_HREF } from "@/lib/shortlist-form";
import type { ShortlistFormState } from "@/lib/shortlist-form";

/**
 * Issue #702: the Shortlist form's card after the YouTube link (the video step) and on the live Home, in its three states. Not stored yet: "Fill in your Shortlist form" with a
 * button to /player/shortlist. Submitted: "Submitted" with View / Edit. Grandfathered and not submitted: "Review your Shortlist form" with View / Edit.
 */
export function ShortlistFormCard({ form }: { form: ShortlistFormState | undefined }) {
  const edit = <a className={buttonClass({ variant: "secondary", size: "small" })} href={SHORTLIST_FORM_HREF}>{SHORTLIST_CARD.edit}</a>;
  if (form?.submittedAt) {
    return <Item variant="outline" icon="star" title={SHORTLIST_CARD.submittedTitle} description={<StatusBadge tone="success" icon="check-circle">{SHORTLIST_CARD.submitted}</StatusBadge>} actions={edit} />;
  }
  if (form?.grandfatheredAt) return <Item variant="outline" icon="star" title={SHORTLIST_CARD.reviewTitle} description={SHORTLIST_CARD.reviewLine} actions={edit} />;
  return <Item variant="outline" tone="warning" icon="star" title={SHORTLIST_CARD.title} description={SHORTLIST_CARD.line}
    actions={<a className={buttonClass({ size: "small" })} href={SHORTLIST_FORM_HREF}>{SHORTLIST_CARD.action}</a>} />;
}
