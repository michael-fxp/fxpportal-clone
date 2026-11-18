import { Alert, BankDetailsList, Card, ConfirmationPanel, Divider, PriceWithSaving, buttonClass } from "@fxp/design-system";
import { BANK_FIELDS, PROGRAM_TERMS } from "@/lib/payment-plan";
import type { PaymentScreen as Screen } from "@/server/payment-flow";
import { CardRequestButton, ProofForm, SignOutLink, TermsForm } from "./payment-forms";

/**
 * The player's payment page at /player/payment (plan 0108): first the Program Terms and the refund policy until accepted, then "Complete your payment": the offer expiry at the top,
 * the package and price with the saving line, the split, the bank details in the PDF order with the amount to transfer, the reference, the proof upload and the small
 * "Can't pay by bank transfer?" button. Proof uploaded shows "Payment sent, we're verifying" and opens Steps 1 to 5. Kept apart from the page so markup tests can render it.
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
  const verifying = screen.status === "proof_uploaded", paid = screen.status === "funds_received";
  return (
    <div className="admin-grid">
      <h1>{screen.playerText}</h1>
      {screen.expired && !paid ? <Alert tone="error" title="Offer expired">This offer ended on {screen.expiresText}. Contact your closer for a new offer.</Alert>
        : !paid && <Alert tone="info" title={`Offer open until ${screen.expiresText}`}>Complete your payment before the end of that day.</Alert>}
      {verifying && (
        <ConfirmationPanel status="Proof uploaded" title="Payment sent, we're verifying" description="Thank you. The team is checking your payment with the bank. You can start your steps now.">
          {screen.amountStillDue && <Alert tone="warning" title="Amount still due">{screen.amountStillDue} is still due. Transfer it with the same reference.</Alert>}
          <a className={buttonClass()} href="/player/home">Start your steps</a>
        </ConfirmationPanel>
      )}
      {paid && (
        <ConfirmationPanel status="Funds received" title="You're in" description="We received your payment. The team starts work now.">
          <a className={buttonClass()} href="/player/home">Open your portal</a>
        </ConfirmationPanel>
      )}
      {!verifying && !paid && (
        <Card className="pay-card">
          {screen.rejection && <Alert tone="error" title="We could not confirm your payment">{screen.rejection}</Alert>}
          <p className="muted">{playerName ? `${playerName}, your` : "Your"} {screen.packageLabel} Program · {screen.windows}</p>
          <PriceWithSaving label="Your price by bank transfer" price={screen.price} saving={`You save ${screen.saving} on the standard price of ${screen.standardPrice}.`} rows={rows} />
          <Divider variant="dashed" />
          <BankDetailsList accounts={accounts} reference={screen.reference} referenceHelp="Quote this reference on every transfer. It is the same for both payments of a split." />
          <Divider variant="dashed" />
          {screen.canUpload ? <ProofForm /> : <p className="muted">{screen.expired ? "The offer has expired, so a proof of payment cannot be sent." : "A proof of payment cannot be sent right now."}</p>}
          {screen.canRequestCard && <CardRequestButton label={screen.cardButtonLabel} />}
        </Card>
      )}
      <SignOutLink />
    </div>
  );
}
