import { Alert, BankDetailsList, Card, DeadlineCountdown, Divider, PaymentResult, buttonClass } from "@fxp/design-system";
import { BANK_FIELDS, TERMS_OF_SERVICE } from "@/lib/payment-plan";
import type { PaymentScreen as Screen } from "@/server/payment-flow";
import { ProofForm, SignOutLink, TermsForm } from "./payment-forms";
import { PaymentWizard } from "./payment-wizard";

/**
 * The player's payment page at /player/payment (plan 0108): first the Terms of Service until accepted, then "Complete your payment": the stepper in a card at the top, the title inside the step card and the offer expiry below it (owner, 19 Nov);
 * the package and price with the saving line, the split, the bank details in the PDF order with the amount to transfer, the reference, the proof upload and the small
 * "Can't pay by bank transfer?" button with the card request form (plan 2). Card requested and Card link sent show only their own panel (no upload); Card link sent shows the
 * Shopify invoice link. Funds received shows the second split payment (phase 3): due date, bank details, its own proof upload. Proof uploaded shows "Payment sent, we're verifying" and opens Steps 1 to 5. Kept apart from the page so markup tests can render it.
 */
export function PaymentScreenView({ screen, embedded = false }: { screen: Screen; /** Kept for callers; the checkout no longer greets by name (UI refresh). */ playerName?: string; /** Inside the portal (step 1): the shell has its own sign out. */ embedded?: boolean }) {
  if (screen.state === "terms") {
    return (
      <div className="admin-grid">
        <Card className="terms-card">
          <h1>Terms of Service</h1>
          <p className="muted">Read and accept the FXP Terms of Service. Your payment screen opens after this.</p>
          {TERMS_OF_SERVICE.map(section => <section key={section.title}><h2 className="section-title">{section.title}</h2><p>{section.body}</p></section>)}
          <TermsForm />
        </Card>
        {!embedded && <SignOutLink />}
      </div>
    );
  }
  const accounts = screen.banks.map(block => ({
    currency: block.currency, primary: block.primary, amounts: block.amounts,
    rows: BANK_FIELDS.map(field => ({ label: field.label, value: block.details[field.key] ?? "" })),
  }));
  // Review round 6, item 3: a rejected top-up proof (part paid, nothing waiting) is not "we're verifying": the reason shows beside the replacement upload.
  const proofUploaded = screen.status === "proof_uploaded", topUpRejected = proofUploaded && screen.canUpload && !!screen.rejection, verifying = proofUploaded && !topUpRejected, paid = screen.status === "funds_received";
  const requested = screen.status === "card_requested", linkSent = screen.status === "card_link_sent", card = requested || linkSent;
  // Owner, 19 Nov: while the wizard shows, its title sits inside the step card and the offer alert below it.
  const wizard = !proofUploaded && !paid && !card && !screen.expired;
  const title = topUpRejected ? "Complete your payment" : screen.playerText;
  // Issue #173: a live countdown to the offer's end (emails show the date only).
  const offerOpen = <Alert tone="info" title={`Offer open until ${screen.expiresText}`}>{screen.timed ? "Complete your payment before then." : "Complete your payment before the end of that day."}
    {screen.deadlineMs !== undefined && <div><DeadlineCountdown deadlineMs={screen.deadlineMs} label="Offer ends in" expiredLabel="Offer ended" /></div>}</Alert>;
  return (
    <div className="admin-grid">
      {!wizard && !verifying && !card && !paid && <h1>{title}</h1>}
      {verifying && !screen.canUpload ? null : screen.expired && !paid ? <Alert tone="error" title="Offer expired">This offer ended {screen.timed ? "at" : "on"} {screen.expiresText}. Contact your closer for a new offer.</Alert>
        : !wizard && !paid && !card && !verifying && offerOpen}
      {verifying && (
        // UI refresh: one icon, a short title, one next step, the receipt and one action.
        <PaymentResult icon="clock" tone="pending" title={screen.playerText} line="Your steps are open while we check it with the bank."
          details={[
            { label: "Paid for", value: `${screen.packageLabel} Program · ${screen.windows}` },
            { label: "Method", value: "Bank transfer" },
            { label: "Amount", value: screen.sent.amount },
            ...(screen.sent.onText ? [{ label: "Sent", value: screen.sent.onText }] : []),
            { label: "Reference", value: screen.reference },
          ]}
          align="start" action={embedded ? undefined : <a className={buttonClass()} href="/player/home?step=welcome">Continue</a>} />
      )}
      {verifying && screen.amountStillDue && <Alert tone="warning" title="Amount still due">{screen.amountStillDue} is still due. Transfer it with the same reference{screen.canUpload ? ", then upload the proof below" : ""}.</Alert>}
      {proofUploaded && screen.canUpload && (
        // Review round 4, item 4: a short first payment shows the bank details with the remaining balance (EUR and the local amount at the fixed rate) and takes the proof of the rest.
        <Card className="pay-card">
          <h2 className="section-title">Pay the rest</h2>
          {topUpRejected && <>
            <Alert tone="error" title="We could not confirm your last transfer">{screen.rejection}</Alert>
            {screen.amountStillDue && <Alert tone="warning" title="Amount still due">{screen.amountStillDue} is still due. Transfer it with the same reference, then upload the proof below.</Alert>}
            <p className="muted">Part of your payment is received, so your steps stay open. <a href="/player/home?step=welcome">Continue to your steps</a></p>
          </>}
          <BankDetailsList accounts={accounts} reference={screen.reference} referenceHelp="Quote the same reference as your first transfer." />
          <Divider />
          <ProofForm />
        </Card>
      )}
      {paid && (
        // UI refresh: one icon, the title, one line, the receipt, one action.
        <PaymentResult icon="check-circle" title="You're in" line="The team starts work now."
          details={[
            { label: "Program", value: `${screen.packageLabel} · ${screen.windows}` },
            { label: screen.second ? "First payment" : "Paid", value: screen.sent.amount },
            { label: "Reference", value: screen.reference },
          ]}
          align="start" action={embedded ? undefined : <a className={buttonClass()} href="/player/home?step=welcome">Continue</a>} />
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
            {screen.second.canUpload && <><Divider /><ProofForm /></>}
          </>}
        </Card>
      )}
      {requested && (
        <PaymentResult align="start" icon="clock" tone="pending" title="Card requested" line="We'll reply within 12 hours."
          details={[
            ...(screen.card.reasonLabel ? [{ label: "Reason", value: screen.card.reasonLabel }] : []),
            { label: "Card price", value: `${screen.standardPrice}, paid in full` },
            ...(screen.card.requestedText ? [{ label: "Requested", value: screen.card.requestedText }] : []),
          ]} />
      )}
      {linkSent && (
        <PaymentResult align="start" icon="check-circle" title="Card link sent" line="Pay through the secure Shopify invoice."
          details={[{ label: "Card price", value: `${screen.standardPrice}, paid in full` }, ...(screen.card.requestedText ? [{ label: "Requested", value: screen.card.requestedText }] : [])]}
          action={screen.card.invoiceUrl ? <a className={buttonClass()} href={screen.card.invoiceUrl} target="_blank" rel="noopener noreferrer">Pay by card</a> : <p className="muted">Your card payment link is no longer open. Contact FXP.</p>} />
      )}
      {!proofUploaded && !paid && !card && (screen.expired ? <p className="muted">The offer has expired, so a proof of payment cannot be sent.</p> : (
        // UI refresh: the payment as a wizard. The rejection and the declined card reason show on the first step.
        <PaymentWizard title={title} after={offerOpen} price={screen.price} saving={screen.saving} standardPrice={screen.standardPrice} program={`${screen.packageLabel} · ${screen.windows}`}
          payment={screen.split ? `${screen.split.first} now, then ${screen.split.secondText}` : "In full"}
          reference={screen.reference} split={!!screen.split} accounts={accounts} canUpload={screen.canUpload} canRequestCard={screen.canRequestCard} payInFull={screen.payInFull}
          notice={(screen.rejection || screen.card.declined) ? <>
            {screen.rejection && <Alert tone="error" title="We could not confirm your payment">{screen.rejection}</Alert>}
            {screen.card.declined && <Alert tone="warning" title="Pay by bank transfer">{screen.card.declined}</Alert>}
          </> : undefined} />
      ))}
      {!embedded && <SignOutLink />}
    </div>
  );
}
