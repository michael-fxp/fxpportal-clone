import { Alert, BankDetailsList, Card, ConfirmationPanel, Divider, PriceWithSaving, buttonClass } from "@fxp/design-system";
import { BANK_FIELDS, PROGRAM_TERMS } from "@/lib/payment-plan";
import type { PaymentScreen as Screen } from "@/server/payment-flow";
import { CardRequestForm, ProofForm, SignOutLink, TermsForm } from "./payment-forms";

/**
 * The player's payment page at /player/payment (plan 0108): first the Program Terms and the refund policy until accepted, then "Complete your payment": the offer expiry at the top,
 * the package and price with the saving line, the split, the bank details in the PDF order with the amount to transfer, the reference, the proof upload and the small
 * "Can't pay by bank transfer?" button with the card request form (plan 2). Card requested and Card link sent show only their own panel (no upload); Card link sent shows the
 * Shopify invoice link. Funds received shows the second split payment (phase 3): due date, bank details, its own proof upload. Proof uploaded shows "Payment sent, we're verifying" and opens Steps 1 to 5. Kept apart from the page so markup tests can render it.
 */
export function PaymentScreenView({ screen, playerName }: { screen: Screen; playerName: string }) {
  if (screen.state === "terms") {
    return (
      <div className="admin-grid">
        <h1>Program Terms and refund policy</h1>
        <Card>
          <p className="muted">Read and accept the FXP Program Terms and the refund policy. Your payment screen opens after this.</p>
          {PROGRAM_TERMS.map(section => <section key={section.title}><h2 className="section-title">{section.title}</h2><p>{section.body}</p></section>)}
          <TermsForm />
        </Card>
        <SignOutLink />
      </div>
    );
  }
  const accounts = screen.banks.map(block => ({
    currency: block.currency, primary: block.primary, amounts: block.amounts,
    rows: BANK_FIELDS.map(field => ({ label: field.label, value: block.details[field.key] ?? "" })),
  }));
  const rows = screen.split ? [{ label: "Pay now", value: screen.split.first }, { label: "Second payment", value: screen.split.secondText }] : [];
  // Review round 6, item 3: a rejected top-up proof (part paid, nothing waiting) is not "we're verifying": the reason shows beside the replacement upload.
  const proofUploaded = screen.status === "proof_uploaded", topUpRejected = proofUploaded && screen.canUpload && !!screen.rejection, verifying = proofUploaded && !topUpRejected, paid = screen.status === "funds_received";
  const requested = screen.status === "card_requested", linkSent = screen.status === "card_link_sent", card = requested || linkSent;
  return (
    <div className="admin-grid">
      <h1>{topUpRejected ? "Complete your payment" : screen.playerText}</h1>
      {screen.expired && !paid ? <Alert tone="error" title="Offer expired">This offer ended on {screen.expiresText}. Contact your closer for a new offer.</Alert>
        : !paid && <Alert tone="info" title={`Offer open until ${screen.expiresText}`}>Complete your payment before the end of that day.</Alert>}
      {verifying && (
        <ConfirmationPanel status="Proof uploaded" title="Payment sent, we're verifying" description="Thank you. The team is checking your payment with the bank. You can start your steps now.">
          {screen.amountStillDue && <Alert tone="warning" title="Amount still due">{screen.amountStillDue} is still due. Transfer it with the same reference{screen.canUpload ? ", then upload the proof below" : ""}.</Alert>}
          <a className={buttonClass()} href="/player/home">Start your steps</a>
        </ConfirmationPanel>
      )}
      {proofUploaded && screen.canUpload && (
        // Review round 4, item 4: a short first payment shows the bank details with the remaining balance (EUR and the local amount at the fixed rate) and takes the proof of the rest.
        <Card className="pay-card">
          <h2 className="section-title">Pay the rest</h2>
          {topUpRejected && <>
            <Alert tone="error" title="We could not confirm your last transfer">{screen.rejection}</Alert>
            {screen.amountStillDue && <Alert tone="warning" title="Amount still due">{screen.amountStillDue} is still due. Transfer it with the same reference, then upload the proof below.</Alert>}
            <p className="muted">Part of your payment is received, so your steps stay open. <a href="/player/home">Start your steps</a></p>
          </>}
          <BankDetailsList accounts={accounts} reference={screen.reference} referenceHelp="Quote the same reference as your first transfer." />
          <Divider variant="dashed" />
          <ProofForm />
        </Card>
      )}
      {paid && (
        <ConfirmationPanel status="Funds received" title="You're in" description="We received your payment. The team starts work now.">
          <a className={buttonClass()} href="/player/home">Open your portal</a>
        </ConfirmationPanel>
      )}
      {paid && screen.second && (
        <Card className="pay-card">
          <h2 className="section-title">Second payment</h2>
          {screen.second.recorded ? <Alert tone="success" title="Second payment received">Thank you. Your payment is complete.</Alert> : <>
            <p>{screen.second.dueText}</p>
            {screen.second.stillDue && <Alert tone="warning" title="Amount still due">We received part of your second payment. {screen.second.stillDue} is still due. Upload the proof of the rest below.</Alert>}
            {screen.second.rejection && <Alert tone="error" title="We could not confirm your second payment">{screen.second.rejection}</Alert>}
            {screen.second.uploaded && <Alert tone="info" title="Second payment sent, we're verifying">The team is checking your payment with the bank. Your portal stays open.</Alert>}
            <BankDetailsList accounts={screen.second.banks.map(block => ({ currency: block.currency, primary: block.primary, amounts: block.amounts, rows: BANK_FIELDS.map(field => ({ label: field.label, value: block.details[field.key] ?? "" })) }))}
              reference={screen.reference} referenceHelp="Quote the same reference as your first payment." />
            {screen.second.canUpload && <><Divider variant="dashed" /><ProofForm /></>}
          </>}
        </Card>
      )}
      {requested && (
        <ConfirmationPanel status="Card requested" title="Card requested" description={`The team reviews your request and replies within 12 hours. Card payment is at the standard price of ${screen.standardPrice}, paid in full.`} />
      )}
      {linkSent && (
        <ConfirmationPanel status="Card link sent" title="Card link sent" description={`Pay ${screen.standardPrice}, the standard price, in full through the secure Shopify invoice. We confirm your payment once Shopify shows it.`}>
          {screen.card.invoiceUrl ? <a className={buttonClass()} href={screen.card.invoiceUrl} target="_blank" rel="noopener noreferrer">Pay by card</a> : <p className="muted">Your card payment link is no longer open. Contact FXP.</p>}
        </ConfirmationPanel>
      )}
      {!proofUploaded && !paid && !card && (
        <Card className="pay-card">
          {screen.rejection && <Alert tone="error" title="We could not confirm your payment">{screen.rejection}</Alert>}
          {screen.card.declined && <Alert tone="warning" title="Pay by bank transfer">{screen.card.declined}</Alert>}
          <p className="muted">{playerName ? `${playerName}, your` : "Your"} {screen.packageLabel} Program · {screen.windows}</p>
          <PriceWithSaving label="Your price by bank transfer" price={screen.price} saving={`You save ${screen.saving} on the standard price of ${screen.standardPrice}.`} rows={rows} />
          <Divider variant="dashed" />
          <BankDetailsList accounts={accounts} reference={screen.reference} referenceHelp="Quote this reference on every transfer. It is the same for both payments of a split." />
          <Divider variant="dashed" />
          {screen.canUpload ? <ProofForm /> : <p className="muted">{screen.expired ? "The offer has expired, so a proof of payment cannot be sent." : "A proof of payment cannot be sent right now."}</p>}
          {screen.canRequestCard && <CardRequestForm label={screen.cardButtonLabel} standardPrice={screen.standardPrice} split={screen.card.split} />}
        </Card>
      )}
      <SignOutLink />
    </div>
  );
}
