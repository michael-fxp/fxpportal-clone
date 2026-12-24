import { Item, StatusBadge, buttonClass } from "@fxp/design-system";
import { NEW_VIDEO_LINK, SHORTLIST_CARD, SHORTLIST_FORM_HREF, SHORTLIST_OWING } from "@/lib/shortlist-form";
import type { ShortlistCardData } from "@/lib/shortlist-form";
import { ShortlistBalanceCard } from "./shortlist-balance-card";

/**
 * Issues #702 and #769: the Shortlist form's card on the video step and on Home. Not stored yet: "Fill in your Shortlist form", or "Continue: add your YouTube link" when a
 * draft misses only that. Submitted: "Submitted" with View / Edit, the balance line while something is owed, or the ask for a replacement video's link. Grandfathered and not
 * submitted: "Review your Shortlist form".
 */
export function ShortlistFormCard({ form, linkOnly, newVideo, owing }: ShortlistCardData) {
  const edit = <a className={buttonClass({ variant: "secondary", size: "small" })} href={SHORTLIST_FORM_HREF}>{SHORTLIST_CARD.edit}</a>;
  const primary = (label: string) => <a className={buttonClass({ size: "small" })} href={SHORTLIST_FORM_HREF}>{label}</a>;
  if (form?.submittedAt) {
    if (newVideo) return <Item variant="outline" tone="warning" icon="star" title={SHORTLIST_CARD.submittedTitle} description={NEW_VIDEO_LINK} actions={primary(SHORTLIST_CARD.action)} />;
    return <Item variant="outline" icon="star" title={SHORTLIST_CARD.submittedTitle}
      description={owing ? SHORTLIST_OWING : <StatusBadge tone="success" icon="check-circle">{SHORTLIST_CARD.submitted}</StatusBadge>} actions={edit} />;
  }
  if (form?.grandfatheredAt) return <Item variant="outline" icon="star" title={SHORTLIST_CARD.reviewTitle} description={SHORTLIST_CARD.reviewLine} actions={edit} />;
  return <Item variant="outline" tone="warning" icon="star" title={linkOnly ? SHORTLIST_CARD.continueTitle : SHORTLIST_CARD.title} description={linkOnly ? SHORTLIST_CARD.continueLine : SHORTLIST_CARD.line}
    actions={primary(linkOnly ? SHORTLIST_CARD.continueAction : SHORTLIST_CARD.action)} />;
}

/** Home's pair: the form's card and, once submitted with something owed, the balance card. `noPay`: Home already has the button for that payment. */
export function ShortlistHomeCards({ data, noPay }: { data: ShortlistCardData; noPay?: boolean }) {
  return <>
    <ShortlistFormCard {...data} />
    {data.balance && <ShortlistBalanceCard balance={data.balance} pay={!noPay} />}
  </>;
}
