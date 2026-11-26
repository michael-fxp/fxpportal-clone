"use client";
import { useState } from "react";
import { Alert, Button, DocumentLink, DocumentList, HomeSection, MemberCard, MemberFacts, UpgradeOffer } from "@fxp/design-system";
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
 */
export function MembershipPageView({ view, invoicing }: { view: MembershipView; invoicing: boolean }) {
  const facts: MemberFact[] = [
    { label: MEMBERSHIP_COPY.program, value: view.program.label },
    { label: MEMBERSHIP_COPY.window1, value: view.program.window1 },
    ...(view.program.window2 ? [{ label: MEMBERSHIP_COPY.window2, value: view.program.window2 }] : []),
    { label: MEMBERSHIP_COPY.investment, value: view.investment.label, detail: view.investment.next ?? undefined, tone: view.investment.next === null ? "positive" : undefined },
  ];
  return (
    <div className="ds-home membership-page">
      <MemberCard name={view.name} number={view.memberNumber} numberLabel={MEMBERSHIP_COPY.memberNumber} since={`Member since ${view.memberSince}`}>
        <MemberFacts label="Your program" facts={facts} />
      </MemberCard>
      <HomeSection title={MEMBERSHIP_COPY.documents}>
        <DocumentList label={MEMBERSHIP_COPY.documents} note={view.invoices.length ? undefined : invoicing ? MEMBERSHIP_COPY.noInvoice : MEMBERSHIP_COPY.noInvoiceOff}>
          <DocumentLink href="/player/agreement" icon="file-text" title={MEMBERSHIP_COPY.agreement} line={MEMBERSHIP_COPY.agreementLine} />
          {view.invoices.map(invoice => <DocumentLink key={invoice.paymentId} href={invoice.href} icon="receipt" title={invoice.label} line={invoice.date ?? undefined} newTab />)}
        </DocumentList>
      </HomeSection>
      {view.upgrade && (
        <UpgradeOffer eyebrow={MEMBERSHIP_COPY.nextMove} title={MEMBERSHIP_COPY.upgradeTitle} offerTitle={MEMBERSHIP_COPY.offerTitle} price={view.upgrade.price}
          line={MEMBERSHIP_COPY.upgradeLine}
          action={<UpgradeRequest requested={view.upgrade.requested} />}
          note={view.upgrade.requested ? `${MEMBERSHIP_COPY.requestSentLine}${view.upgrade.requestedOn ? ` Sent on ${view.upgrade.requestedOn}.` : ""}` : MEMBERSHIP_COPY.priceNote} />
      )}
    </div>
  );
}
