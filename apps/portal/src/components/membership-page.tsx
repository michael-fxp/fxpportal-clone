"use client";
import { useState } from "react";
import { Alert, BackHeader, BlurredPreview, Button, DocumentLink, DocumentList, HomeSection, Icon, MemberCard, MemberFacts, SampleBlock, UpgradeOffer } from "@fxp/design-system";
import type { MemberFact } from "@fxp/design-system";
import { MEMBERSHIP_COPY } from "@/lib/membership";
import type { MembershipView } from "@/lib/membership";
import { failureMessage } from "@/lib/http";

/** "Request the upgrade", then "Request sent" (also after a reload: one request per plan). No payment changes. Errors show under the button. */
function UpgradeRequest({ requested }: { requested: boolean }) {
  const [sent, setSent] = useState(requested), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function send() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/player/membership/upgrade", { method: "POST" });
      if (response.ok) { setSent(true); return; }
      setError(await failureMessage(response, MEMBERSHIP_COPY.requestFailed));
    } catch { setError("We could not reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  if (sent) return <>
    <Button type="button" variant="secondary" disabled>{MEMBERSHIP_COPY.requestSent}</Button>
    {!requested && <Alert tone="success">{MEMBERSHIP_COPY.requestSentLine}</Alert>}
  </>;
  return <>
    <Button type="button" icon="crown" motion="zap" disabled={busy} onClick={() => void send()}>{busy ? "Sending…" : MEMBERSHIP_COPY.upgradeButton}</Button>
    {error && <Alert tone="error">{error}</Alert>}
  </>;
}

/**
 * Issue #233 (Premium Directions screen 12): the paid player's Membership page: the member card with the program and investment, the documents (Player Agreement and the
 * player's own issued invoices) and, for a One Window member, "Your next move" with the Two Window upgrade request at the provisional comeback price.
 * Issue #285: `invoicing` is the ZOHO_BOOKS_ENABLED switch, read on the server. Off, the empty documents line says FXP will send the invoice.
 * Issue #272: in the portal preview (`preview`) every link goes to `preview.href` (the payment step), the invoices are sample content, blurred, and the upgrade is a sample
 * with a locked secondary button: no fetch.
 */
export function MembershipPageView({ view, invoicing, preview }: { view: MembershipView; invoicing: boolean; preview?: { href: string; invoicesLocked: string } }) {
  const facts: MemberFact[] = [
    { label: MEMBERSHIP_COPY.program, value: view.program.label },
    { label: MEMBERSHIP_COPY.window1, value: view.program.window1 },
    ...(view.program.window2 ? [{ label: MEMBERSHIP_COPY.window2, value: view.program.window2 }] : []),
    { label: MEMBERSHIP_COPY.investment, value: view.investment.label, detail: view.investment.next ?? undefined, tone: view.investment.next === null ? "positive" : undefined },
  ];
  // Screen 12: on the live page the documents are one hairline row of gold links (the Agreement, then each issued invoice); the preview keeps the list (its invoices are blurred samples).
  if (!preview) facts.push({ label: MEMBERSHIP_COPY.documents, value: (
    <span className="ds-member-facts__links">
      <a href="/player/agreement">{MEMBERSHIP_COPY.agreementShort}<Icon name="arrow-up-right" size={14} /></a>
      {view.invoices.map(invoice => <a key={invoice.paymentId} href={invoice.href} target="_blank" rel="noopener">{invoice.label}<Icon name="arrow-up-right" size={14} /></a>)}
    </span>
  ), detail: view.invoices.length ? undefined : invoicing ? MEMBERSHIP_COPY.noInvoice : MEMBERSHIP_COPY.noInvoiceOff });
  const invoices = view.invoices.map(invoice => <DocumentLink key={invoice.paymentId} href={preview?.href ?? invoice.href} icon="receipt" title={invoice.label} line={invoice.date ?? undefined} newTab={!preview} />);
  const upgrade = (offer: NonNullable<MembershipView["upgrade"]>) => (
    <UpgradeOffer eyebrow={MEMBERSHIP_COPY.nextMove} title={MEMBERSHIP_COPY.upgradeTitle} progression={{ now: { label: view.program.window1, title: MEMBERSHIP_COPY.window1 }, next: { label: MEMBERSHIP_COPY.nextWindow, title: MEMBERSHIP_COPY.stepUp } }} offerTitle={MEMBERSHIP_COPY.offerTitle} price={offer.price}
      line={MEMBERSHIP_COPY.upgradeLine} deadline={offer.offerEndsOn ? `${MEMBERSHIP_COPY.offerEnds} ${offer.offerEndsOn}` : undefined}
      action={preview ? <Button type="button" variant="secondary" icon="lock-simple" disabled>{MEMBERSHIP_COPY.upgradeButton}</Button> : <UpgradeRequest requested={offer.requested} />}
      note={offer.requested ? `${MEMBERSHIP_COPY.requestSentLine}${offer.requestedOn ? ` Sent on ${offer.requestedOn}.` : ""}` : MEMBERSHIP_COPY.priceNote} />
  );
  return (
    <div className="ds-home membership-page">
      {!preview && <BackHeader href="/player/profile" backLabel="Back to Me" eyebrow={MEMBERSHIP_COPY.title} />}
      <MemberCard logo eyebrow={MEMBERSHIP_COPY.cardEyebrow} name={view.name} number={view.memberNumber} numberLabel={preview ? MEMBERSHIP_COPY.memberNumber : MEMBERSHIP_COPY.memberShort} since={preview ? `Member since ${view.memberSince}` : `Since ${view.memberSince}`}>
        <MemberFacts label="Your program" facts={facts} />
      </MemberCard>
      {preview && <HomeSection title={MEMBERSHIP_COPY.documents}>
        <DocumentList label={MEMBERSHIP_COPY.documents}>
          <DocumentLink href={preview.href} icon="file-text" title={MEMBERSHIP_COPY.agreement} line={MEMBERSHIP_COPY.agreementLine} />
        </DocumentList>
        <BlurredPreview message={preview.invoicesLocked}><DocumentList label={`${MEMBERSHIP_COPY.documents}: sample`}>{invoices}</DocumentList></BlurredPreview>
      </HomeSection>}
      {view.upgrade && (preview ? <SampleBlock>{upgrade(view.upgrade)}</SampleBlock> : upgrade(view.upgrade))}
    </div>
  );
}
