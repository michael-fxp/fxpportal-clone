import { Alert, BankDetailsList, Card, DeadlineCountdown, Divider, FlipTime, PaymentResult, PrimaryAction, ReleasedLead, TermsPanel, buttonClass } from "@fxp/design-system";
import { bankRows } from "@/lib/payment-plan";
import { EUR_ACCOUNT_LABEL } from "@/lib/sepa";
import type { PaymentScreen as Screen } from "@/server/payment-flow";
import { DueDateRequest, ProofForm, ReopenRequestButton, SignOutLink } from "./payment-forms";
import { playerDate } from "@/lib/dates";
import { PaymentWizard } from "./payment-wizard";
import { PlanChangeRequestButton } from "./plan-change-request";
import { YoureInView } from "./youre-in";
import { PRIVACY_COPY, PRIVACY_URL, PRIVACY_TITLE } from "@/lib/privacy";
import { supportTarget } from "@/lib/support-target";
import { PaymentTargetProvider } from "./payment-target";
import type { PaymentTarget } from "@/lib/payment-target";

/**
 * The player's payment page at /player/payment (plan 0108): "Complete your payment": the stepper in a card at the top, the title inside the step card and the offer expiry below it (owner, 19 Nov);
 * the package and the agreed price (no saving line, issue #174), the split, the bank details of the offer currency with the amount to transfer and the reference (each with a copy button), the switch
 * to another currency, "Having trouble paying?" (issue #428: no Revolut card) and the proof upload with the "I sent it" tick that accepts the Terms of Service (issue #180: no separate Terms
 * page, no card option for players). Card requested (a request made before issue #180) and Card link sent show only their own panel (no upload); Card link sent shows the Shopify
 * invoice link. Funds received shows the second split payment (phase 3): due date, bank details, its own proof upload. Proof uploaded shows "Payment sent, we're verifying" and opens Steps 1 to 5. Kept apart from the page so markup tests can render it.
 */
/** Issue #363 (R2 §5.3), word for word: the verifying card's line while the team checks a proof. */
export const VERIFYING_LINE = "Our team verifies your payment within 1 working day of it landing in our account. International transfers can take a few days to arrive. If you haven't had an update within 3 working days, email onboarding@futxperform.com.";
/** Issue #363 (R2 §5.1): the title of every short-payment alert, with the amount still to pay. */
export const balanceDueTitle = (amount: string) => `Balance due ${amount}`;
/** Issue #363 (R2 §5.2): a split player who paid the first part can pay the rest of the plan now, with the same reference and bank details. No new letter. */
export const PAY_BALANCE_TITLE = "Pay your balance now";
export const payBalanceLine = (amount: string) => `${amount} pays the rest of your plan. You can send it now, before the due date, with the same reference and bank details below. Then upload the proof here.`;

/** Exactly the brief's text (16.3) while the reopen request waits for the scheduled job. */
export const REOPEN_PENDING_TEXT = "Request received. Our team is checking whether a place can still be held for you in this window. We'll let you know shortly.";

/** Issue #309: the Released screen's "If reopened" panel (mockup frame 03), word for word. */
export const REOPEN_TERMS = { label: "If reopened", value: "Same price, 24 hours", note: "If it expires again, you will need to speak to the team before you can join." } as const;
export const SPEAK_TO_TEAM = "Speak to the team";

/** Issue #364 (R2 §6.2): the box once the plan is fully paid, word for word, in place of the old club outreach title (issue #391: outreach starts at CV and video approval). */
export const NEXT_CV_AND_VIDEO = "Next: your CV and highlight video. Once both are approved, we start presenting you to clubs.";

/** Screen 03 Released (proposal screens): the eyebrow and the display title. */
export const RELEASED_EYEBROW = "Your spot has been released";
export const RELEASED_TITLE = "Your onboarding date passed";
/** The reopen window shown on the "If reopened" panel, as flip tiles (static: nothing counts down until a reopen is approved). */
export const REOPEN_HOLD = { value: "24:00:00", label: "24 hours" } as const;

/**
 * Issue #185: an expired unpaid offer. Screen 03 Released: the logo, the glass lock tile, the pulsing red "Your spot has been released", "Your onboarding date passed", the day
 * the offer ended with the program and the price struck through, the hairline-gold "If reopened" panel with "24:00:00" as red flip tiles (static: no clock runs until a
 * reopen is approved) and its line, then the one "Request to reopen" (primary) and "Speak to the team" (outlined, `speakHref`; hidden when null), pinned at the bottom.
 * After the request: the pending message (no button, no countdown); once the one reopen is used: "Speak with your closer" and no panel.
 */
function ExpiredOffer({ screen, speakHref }: { screen: Screen; speakHref: string | null }) {
  const action = screen.reopen === "available" ? <ReopenRequestButton />
    : screen.reopen === "requested" ? <Alert tone="info">{REOPEN_PENDING_TEXT}</Alert>
    : <Alert tone="warning">Your offer was already reopened once. Speak with your closer for a new offer.</Alert>;
  const speak = speakHref && <a className={buttonClass({ variant: "secondary" })} href={speakHref}>{SPEAK_TO_TEAM}</a>;
  const pinned = screen.reopen === "available";
  return (
    <section className="released" aria-label={RELEASED_EYEBROW}>
      <ReleasedLead eyebrow={RELEASED_EYEBROW} title={RELEASED_TITLE}>
        <p>Your offer expired on {screen.expiredOn}. {screen.reopen === "used" ? "It was already reopened once." : "You can request to reopen once. If approved, your price is held for 24 hours."}</p>
        <p className="released__plan">{screen.packageLabel} · {screen.windows} · <s>{screen.price}</s></p>
      </ReleasedLead>
      {screen.reopen !== "used" && <TermsPanel className="released__terms" label={REOPEN_TERMS.label} value={REOPEN_TERMS.value} note={REOPEN_TERMS.note}
        aside={<FlipTime value={REOPEN_HOLD.value} label={REOPEN_HOLD.label} />} />}
      {pinned ? <PrimaryAction className="released__actions">{action}{speak}</PrimaryAction> : <div className="released__actions">{action}{speak}</div>}
    </section>
  );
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

export function PaymentScreenView({ screen, playerName, embedded = false, parent, messaging = false }: { screen: Screen; /** The checkout does not greet by name (UI refresh); "You're in" does (issue #181). */ playerName?: string; /** Inside the portal (step 1): the shell has its own sign out. */ embedded?: boolean;
  /**
   * Issue #502 (PR B): the same screen on /parent for a linked child's unpaid plan. The proof posts to the parent's route for that child, the back tile and the done link go to /parent,
   * and "Request a change to my plan" is left out (the parent pays; plan changes stay with the player and staff). The parent page has its own sign out.
   */
  parent?: PaymentTarget;
  /** Issue #438: `support_messaging` is on, so "Speak to the team" and "Having trouble paying?" open the player's team thread (the player's screen only; /parent keeps the onboarding email). */
  messaging?: boolean }) {
  if (parent) return <PaymentTargetProvider value={parent}><PaymentScreenBody screen={screen} playerName={playerName} embedded planChange={false} viewer="parent" messaging={false} /></PaymentTargetProvider>;
  return <PaymentScreenBody screen={screen} playerName={playerName} embedded={embedded} planChange viewer="player" messaging={messaging} />;
}

function PaymentScreenBody({ screen, playerName, embedded, planChange, viewer, messaging }: { screen: Screen; playerName?: string; embedded: boolean; planChange: boolean; viewer: "player" | "parent"; messaging: boolean }) {
  // Issue #428: EUR with both accounts shows "From the EU (SEPA)" and "From outside the EU (SWIFT)" as tabs, opening on the player's default (by country).
  const toAccounts = (blocks: Screen["banks"]) => blocks.map(block => ({
    currency: block.currency, primary: block.primary, amounts: block.amounts, rows: bankRows(block.details),
    ...(block.swift ? {
      routes: [{ value: "sepa", label: EUR_ACCOUNT_LABEL.sepa, rows: bankRows(block.details) }, { value: "swift", label: EUR_ACCOUNT_LABEL.swift, rows: bankRows(block.swift) }],
      route: block.route,
    } : {}),
  }));
  const accounts = toAccounts(screen.banks), secondAccounts = toAccounts(screen.second?.banks ?? []);
  // Review round 6, item 3: a rejected top-up proof (part paid, nothing waiting) is not "we're verifying": the reason shows beside the replacement upload.
  const proofUploaded = screen.status === "proof_uploaded", topUpRejected = proofUploaded && screen.canUpload && !!screen.rejection, verifying = proofUploaded && !topUpRejected, paid = screen.status === "funds_received";
  const requested = screen.status === "card_requested", linkSent = screen.status === "card_link_sent", card = requested || linkSent;
  // Owner, 19 Nov: while the wizard shows, its title sits inside the step card and the offer alert below it.
  const wizard = !proofUploaded && !paid && !card && !screen.expired;
  const title = topUpRejected ? "Complete your payment" : screen.playerText;
  // Issue #173: a live countdown to the offer's end (emails show the date only).
  // Issue #300: off the blue info tone (the player frame's neutral notice); "Offer ends in" as the red countdown with its dot; issue #362: it reads "7d 15h 26m" (units, no tiles).
  const offerOpen = <Alert tone="info" title={`Offer open until ${screen.expiresText}`}>{screen.timed ? "Complete your payment before then." : "Complete your payment before the end of that day."}
    {screen.deadlineMs !== undefined && <div><DeadlineCountdown variant="units" tone="urgent" deadlineMs={screen.deadlineMs} label="Offer ends in" expiredLabel="Offer ended" /></div>}</Alert>;
  return (
    <div className="admin-grid">
      {!wizard && !verifying && !card && !paid && !screen.reopen && <h1 className="ds-display">{title}</h1>}
      {screen.reopen && <ExpiredOffer screen={screen} speakHref={supportTarget(viewer, paid ? "funds-confirmed" : "released", messaging, "released").href} />}
      {verifying && !screen.canUpload || screen.reopen ? null : screen.expired && !paid ? <Alert tone="error" title="Offer expired">This offer ended {screen.timed ? "at" : "on"} {screen.expiresText}. Contact your closer for a new offer.</Alert>
        : !wizard && !paid && !card && !verifying && offerOpen}
      {verifying && (
        // UI refresh: one icon, a short title, one next step, the receipt and one action.
        <PaymentResult icon="clock" tone="pending" title={screen.playerText} line={VERIFYING_LINE}
          details={[
            { label: "Paid for", value: `${screen.packageLabel} Program · ${screen.windows}` },
            { label: "Method", value: "Bank transfer" },
            { label: "Amount", value: screen.sent.amount },
            ...(screen.sent.onText ? [{ label: "Sent", value: screen.sent.onText }] : []),
            { label: "Reference", value: screen.reference },
          ]}
          align="start" action={embedded ? undefined : <a className={buttonClass()} href="/player/home?step=welcome">Continue</a>} />
      )}
      {verifying && screen.amountStillDue && <Alert tone="warning" title={balanceDueTitle(screen.amountStillDue)}>{screen.amountStillDue} is still due. Transfer it with the same reference{screen.canUpload ? ", then upload the proof below" : ""}.</Alert>}
      {proofUploaded && screen.canUpload && (
        // Review round 4, item 4: a short first payment shows the bank details with the remaining balance (EUR and the local amount at the fixed rate) and takes the proof of the rest.
        <Card className="pay-card">
          <h2 className="section-title">Pay the rest</h2>
          {topUpRejected && <>
            <Alert tone="error" title="We could not confirm your last transfer">{screen.rejection}</Alert>
            {screen.amountStillDue && <Alert tone="warning" title={balanceDueTitle(screen.amountStillDue)}>{screen.amountStillDue} is still due. Transfer it with the same reference, then upload the proof below.</Alert>}
            <p className="muted">Part of your payment is received, so your steps stay open. <a href="/player/home?step=welcome">Continue to your steps</a></p>
          </>}
          <BankDetailsList id="pay-rest" accounts={accounts} reference={screen.reference} referenceHelp="Quote the same reference as your first transfer." />
          <Divider />
          <ProofForm accounts={accounts} reference={screen.reference} termsPath={screen.termsPath} />
        </Card>
      )}
      {/* Issue #181: "You're in" with the player's name, the next 2 business days and the receipt. */}
      {paid && <YoureInView screen={screen} playerName={playerName} embedded={embedded} />}
      {/* Issue #186: the plan is fully paid. Issue #364: what comes next (the CV and the video), not the old club outreach title. */}
      {paid && screen.clubOutreachStartedAt && <Alert tone="success">{NEXT_CV_AND_VIDEO}</Alert>}
      {paid && screen.second && (
        <Card className="pay-card">
          <h2 className="section-title">{screen.second.title}</h2>
          {screen.second.recorded ? <Alert tone="success" title={`${screen.second.title} received`}>Thank you. Your payment is complete.</Alert> : <>
            <p>{screen.second.dueText}</p>
            {screen.second.overdue && <Alert tone="error" title="Second payment overdue">Your second payment is past its due date. Pay it now with the same reference, or message us.</Alert>}
            <SecondDateRequest second={screen.second} />
            {screen.second.stillDue && <Alert tone="warning" title={balanceDueTitle(screen.second.stillDue)}>We received part of your second payment. {screen.second.stillDue} is still due. Upload the proof of the rest below.</Alert>}
            {screen.second.rejection && <Alert tone="error" title="We could not confirm your second payment">{screen.second.rejection}</Alert>}
            {screen.second.uploaded && <Alert tone="info" title={`${screen.second.title} sent, we're verifying`}>The team is checking your payment with the bank. Your portal stays open.</Alert>}
            {screen.second.balance && !screen.second.stillDue && <Alert tone="info" title={PAY_BALANCE_TITLE}>{payBalanceLine(screen.second.balance)}</Alert>}
            <BankDetailsList id="pay-second" accounts={secondAccounts} reference={screen.reference} referenceHelp="Quote the same reference as your first payment." />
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
          termsPath={screen.termsPath} support={supportTarget(viewer, "gated", messaging, "payment-trouble")}
          planChange={planChange ? <PlanChangeRequestButton request={screen.planChangeRequest} /> : undefined}
          notice={(screen.rejection || screen.card.declined || screen.planChanged) ? <>
            {/* Issue #449 (R2 §5.2): the old and the new total after a change from paying in full to a split, until the first payment is sent. */}
            {screen.planChanged && <Alert tone="info" title="Your plan changed">{screen.planChanged}</Alert>}
            {screen.rejection && <Alert tone="error" title="We could not confirm your payment">{screen.rejection}</Alert>}
            {screen.card.declined && <Alert tone="warning" title="Pay by bank transfer">{screen.card.declined}</Alert>}
          </> : undefined} />
      ))}
      {/* Issue #279: the Privacy Policy from the payment screen. */}
      <p className="muted pay-privacy">{PRIVACY_COPY.paymentLine} <a className="link" href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">{PRIVACY_TITLE}</a></p>
      {!embedded && <SignOutLink />}
    </div>
  );
}
