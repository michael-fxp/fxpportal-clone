import { Alert, BankDetailsList, Card, DeadlineCountdown, Divider, PaymentResult, buttonClass } from "@fxp/design-system";
import { BANK_FIELDS } from "@/lib/payment-plan";
import type { PaymentScreen as Screen } from "@/server/payment-flow";
import { DueDateRequest, ProofForm, ReopenRequestButton, SignOutLink } from "./payment-forms";
import { playerDate } from "@/lib/dates";
import { PaymentWizard } from "./payment-wizard";
import { PackageUpgradeCard } from "./package-upgrade";
import { YoureInView } from "./youre-in";
import { PRIVACY_COPY, PRIVACY_PATH, PRIVACY_TITLE } from "@/lib/privacy";

/**
 * The player's payment page at /player/payment (plan 0108): "Complete your payment": the stepper in a card at the top, the title inside the step card and the offer expiry below it (owner, 19 Nov);
 * the package and the agreed price (no saving line, issue #174), the split, the bank details of the offer currency with the amount to transfer and the reference (each with a copy button), the switch
 * to another currency, "Having trouble paying?", the Revolut card and the proof upload with the "I sent it" tick that accepts the Terms of Service (issue #180: no separate Terms
 * page, no card option for players). Card requested (a request made before issue #180) and Card link sent show only their own panel (no upload); Card link sent shows the Shopify
 * invoice link. Funds received shows the second split payment (phase 3): due date, bank details, its own proof upload. Proof uploaded shows "Payment sent, we're verifying" and opens Steps 1 to 5. Kept apart from the page so markup tests can render it.
 */
/** Exactly the brief's text (16.3) while the reopen request waits for the scheduled job. */
export const REOPEN_PENDING_TEXT = "Request received. Our team is checking whether a place can still be held for you in this window. We'll let you know shortly.";

/**
 * Issue #185: an expired unpaid offer. The price struck through, the day it ended and the one "Request to reopen"; after the request the pending message (no button, no countdown);
 * once the one reopen is used, "Speak with your closer".
 */
function ExpiredOffer({ screen }: { screen: Screen }) {
  const action = screen.reopen === "available" ? <ReopenRequestButton />
    : screen.reopen === "requested" ? <Alert tone="info">{REOPEN_PENDING_TEXT}</Alert>
    : <Alert tone="warning">Your offer was already reopened once. Speak with your closer for a new offer.</Alert>;
  return <PaymentResult align="start" icon="lock-simple" tone="expired" title="Offer expired" line={`Your offer expired on ${screen.expiredOn}`}
    details={[{ label: "Price", value: <s>{screen.price}</s> }, { label: "Program", value: `${screen.packageLabel} · ${screen.windows}` }]} action={action} />;
}

/** Issue #186: the latest "Need a different date?" request and its answer, and the link to ask (one request open at a time). */
function SecondDateRequest({ second }: { second: NonNullable<Screen["second"]> }) {
  const request = second.dateRequest;
  return <>
    {request?.status === "open" && <Alert tone="info" title="Date change requested">You asked to pay on {playerDate(request.requestedOn)}. We'll answer soon; until then your due date stays the same.</Alert>}
    {request?.status === "declined" && <Alert tone="warning" title="We could not change your date">{request.declineReason}</Alert>}
    {request?.status === "approved" && <Alert tone="success" title="Date changed">Your second payment is now due on {playerDate(request.requestedOn)}.</Alert>}
    {second.canRequestDate && <DueDateRequest min={second.dateMin} />}
  </>;
}

export function PaymentScreenView({ screen, playerName, embedded = false }: { screen: Screen; /** The checkout does not greet by name (UI refresh); "You're in" does (issue #181). */ playerName?: string; /** Inside the portal (step 1): the shell has its own sign out. */ embedded?: boolean }) {
  const toAccounts = (blocks: Screen["banks"]) => blocks.map(block => ({
    currency: block.currency, primary: block.primary, amounts: block.amounts,
    rows: BANK_FIELDS.map(field => ({ label: field.label, value: block.details[field.key] ?? "" })),
  }));
  const accounts = toAccounts(screen.banks), secondAccounts = toAccounts(screen.second?.banks ?? []);
  // Review round 6, item 3: a rejected top-up proof (part paid, nothing waiting) is not "we're verifying": the reason shows beside the replacement upload.
  const proofUploaded = screen.status === "proof_uploaded", topUpRejected = proofUploaded && screen.canUpload && !!screen.rejection, verifying = proofUploaded && !topUpRejected, paid = screen.status === "funds_received";
  const requested = screen.status === "card_requested", linkSent = screen.status === "card_link_sent", card = requested || linkSent;
  // Owner, 19 Nov: while the wizard shows, its title sits inside the step card and the offer alert below it.
  const wizard = !proofUploaded && !paid && !card && !screen.expired;
  const title = topUpRejected ? "Complete your payment" : screen.playerText;
  // Issue #173: a live countdown to the offer's end (emails show the date only).
  // Issue #300: off the blue info tone (the player frame's neutral notice); "Offer ends in" as the red flip countdown with its dot.
  const offerOpen = <Alert tone="info" title={`Offer open until ${screen.expiresText}`}>{screen.timed ? "Complete your payment before then." : "Complete your payment before the end of that day."}
    {screen.deadlineMs !== undefined && <div><DeadlineCountdown variant="flip" size="inline" tone="urgent" deadlineMs={screen.deadlineMs} label="Offer ends in" expiredLabel="Offer ended" /></div>}</Alert>;
  return (
    <div className="admin-grid">
      {!wizard && !verifying && !card && !paid && !screen.reopen && <h1 className="ds-display">{title}</h1>}
      {screen.reopen && <ExpiredOffer screen={screen} />}
      {verifying && !screen.canUpload || screen.reopen ? null : screen.expired && !paid ? <Alert tone="error" title="Offer expired">This offer ended {screen.timed ? "at" : "on"} {screen.expiresText}. Contact your closer for a new offer.</Alert>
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
          <ProofForm accounts={accounts} reference={screen.reference} termsPath={screen.termsPath} />
        </Card>
      )}
      {/* Issue #181: "You're in" with the player's name, the next 2 business days and the receipt. */}
      {paid && <YoureInView screen={screen} playerName={playerName} embedded={embedded} />}
      {/* Issue #186: the plan is fully paid, so the team starts presenting the player to clubs. */}
      {paid && screen.clubOutreachStartedAt && <Alert tone="success" title="Club outreach started">Your payment is complete. Our team has started presenting you to clubs.</Alert>}
      {paid && screen.second && (
        <Card className="pay-card">
          <h2 className="section-title">{screen.second.title}</h2>
          {screen.second.recorded ? <Alert tone="success" title={`${screen.second.title} received`}>Thank you. Your payment is complete.</Alert> : <>
            <p>{screen.second.dueText}</p>
            {screen.second.overdue && <Alert tone="error" title="Second payment overdue">Your second payment is past its due date. Pay it now with the same reference, or message us.</Alert>}
            <SecondDateRequest second={screen.second} />
            {screen.second.stillDue && <Alert tone="warning" title="Amount still due">We received part of your second payment. {screen.second.stillDue} is still due. Upload the proof of the rest below.</Alert>}
            {screen.second.rejection && <Alert tone="error" title="We could not confirm your second payment">{screen.second.rejection}</Alert>}
            {screen.second.uploaded && <Alert tone="info" title={`${screen.second.title} sent, we're verifying`}>The team is checking your payment with the bank. Your portal stays open.</Alert>}
            <BankDetailsList accounts={secondAccounts} reference={screen.reference} referenceHelp="Quote the same reference as your first payment." />
            {/* Issue #300: Continue is this screen's one primary action, so the second payment's upload is outlined (same action and words). */}
            {screen.second.canUpload && <><Divider /><ProofForm accounts={secondAccounts} reference={screen.reference} termsPath={screen.termsPath} secondary /></>}
          </>}
        </Card>
      )}
      {requested && (
        <PaymentResult align="start" icon="clock" tone="pending" title="Card requested" line="We'll reply within 12 hours."
          details={[
            ...(screen.card.reasonLabel ? [{ label: "Reason", value: screen.card.reasonLabel }] : []),
            { label: "Card price", value: `${screen.card.price}, paid in full` },
            ...(screen.card.requestedText ? [{ label: "Requested", value: screen.card.requestedText }] : []),
          ]} />
      )}
      {linkSent && (
        <PaymentResult align="start" icon="check-circle" title="Card link sent" line="Pay through the secure Shopify invoice."
          details={[{ label: "Card price", value: `${screen.card.price}, paid in full` }, ...(screen.card.requestedText ? [{ label: "Requested", value: screen.card.requestedText }] : [])]}
          action={screen.card.invoiceUrl ? <a className={buttonClass()} href={screen.card.invoiceUrl} target="_blank" rel="noopener noreferrer">Pay by card</a> : <p className="muted">Your card payment link is no longer open. Contact FXP.</p>} />
      )}
      {!proofUploaded && !paid && !card && !screen.reopen && (screen.expired ? <p className="muted">The offer has expired, so a proof of payment cannot be sent.</p> : (
        // UI refresh: the payment as a wizard. The rejection and the declined card reason show on the first step.
        <PaymentWizard title={title} after={offerOpen} price={screen.price} standardPrice={screen.standardPrice} program={`${screen.packageLabel} · ${screen.windows}`}
          payment={screen.split ? `${screen.split.first} now, then ${screen.split.secondText}` : "In full"} secondPick={screen.secondPick}
          reference={screen.reference} split={!!screen.split} accounts={accounts} canUpload={screen.canUpload} payInFull={screen.payInFull}
          termsPath={screen.termsPath} revolutTag={screen.help.revolutTag} whatsappUrl={screen.help.whatsappUrl}
          upgrade={screen.upgrade ? <PackageUpgradeCard upgrade={screen.upgrade} /> : undefined}
          notice={(screen.rejection || screen.card.declined) ? <>
            {screen.rejection && <Alert tone="error" title="We could not confirm your payment">{screen.rejection}</Alert>}
            {screen.card.declined && <Alert tone="warning" title="Pay by bank transfer">{screen.card.declined}</Alert>}
          </> : undefined} />
      ))}
      {/* Issue #279: the Privacy Policy from the payment screen. */}
      <p className="muted pay-privacy">{PRIVACY_COPY.paymentLine} <a className="link" href={PRIVACY_PATH} target="_blank" rel="noopener noreferrer">{PRIVACY_TITLE}</a></p>
      {!embedded && <SignOutLink />}
    </div>
  );
}
