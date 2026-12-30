import type { ReactNode } from "react";
import { ButtonIcon, Item, StatusBadge, buttonClass } from "@fxp/design-system";
import { SHORTLIST_FORM_NAME, SHORTLIST_WHY } from "@/lib/shortlist-copy";
import { NEW_VIDEO_LINK, SHORTLIST_CARD, SHORTLIST_FORM_HREF, SHORTLIST_NOT_OPEN } from "@/lib/shortlist-form";
import type { ShortlistCardData, ShortlistStepData } from "@/lib/shortlist-form";
import { ShortlistBalanceCard } from "./shortlist-balance-card";

/** The form's state, when there is one to tell, then why the player fills it in. */
const lines = (state?: ReactNode) => <>{state && <>{state}<br /></>}{SHORTLIST_WHY}</>;

/**
 * Issues #702 and #769: the Shortlist form's card on the video step, on Home and on the old flow's Shortlist step. Issue #824: in every state it has the form's name and the reason
 * for it, under a line for the state: a draft that misses only the YouTube link, "Submitted", the ask for a replacement video's link, or
 * (grandfathered and not submitted) the copied answers to check. Not stored yet: the reason only. Issue #897: `locked`, the player is not paid in full: what opens it, and no button. Issue #875: `nextStep`, on the video step, where the form is what the player does
 * next: its button is full size while there is something to do in the form.
 */
export function ShortlistFormCard({ form, linkOnly, newVideo, locked, nextStep = false }: ShortlistCardData & { nextStep?: boolean }) {
  if (locked) return <Item variant="outline" icon="star" title={SHORTLIST_FORM_NAME} description={lines(SHORTLIST_NOT_OPEN)} />;
  const card = (state: ReactNode, action: string, todo = true) => (
    <Item variant="outline" tone={todo ? "warning" : undefined} icon="star" title={SHORTLIST_FORM_NAME} description={lines(state)}
      actions={todo && nextStep
        ? <a className={buttonClass()} href={SHORTLIST_FORM_HREF}><ButtonIcon name="arrow-circle-right" motion="nudge" />{action}</a>
        : <a className={buttonClass({ variant: todo ? undefined : "secondary", size: "small" })} href={SHORTLIST_FORM_HREF}>{action}</a>} />
  );
  if (form?.submittedAt) {
    if (newVideo) return card(`${NEW_VIDEO_LINK}.`, SHORTLIST_CARD.action);
    return card(<StatusBadge tone="success" icon="check-circle">{SHORTLIST_CARD.submitted}</StatusBadge>, SHORTLIST_CARD.view, false);
  }
  if (form?.grandfatheredAt) return card(SHORTLIST_CARD.reviewLine, SHORTLIST_CARD.edit, false);
  return linkOnly ? card(SHORTLIST_CARD.continueLine, SHORTLIST_CARD.continueAction) : card(null, SHORTLIST_CARD.action);
}

/** The form's card and, while the form is locked (issue #897), the balance card under it: on Home, the video step, the old flow's step and the form's own page. */
export function ShortlistCards({ data, nextStep, onSaved }: { data: ShortlistCardData; nextStep?: boolean; /** After a settle date is saved. */ onSaved?: () => void }) {
  return <>
    {!data.readOnly && <ShortlistFormCard {...data} nextStep={nextStep} />}
    {data.balance && <ShortlistBalanceCard balance={data.balance} pay={!data.noPay} onSaved={onSaved} />}
  </>;
}

/** Issue #824: the old flow's Shortlist step while the form is on. Not open to the player yet: the name, the reason and what opens it. */
export function ShortlistStep({ data }: { data: ShortlistStepData }) {
  if (data.card) return <ShortlistCards data={data.card} />;
  return <Item variant="outline" icon="star" title={SHORTLIST_FORM_NAME} description={<>{SHORTLIST_WHY}{data.opens && <><br />{data.opens}</>}</>} />;
}
