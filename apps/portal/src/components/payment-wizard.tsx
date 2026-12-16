"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ActionStack, Alert, BackHeader, BankAccountTabs, Button, ChoiceGroup, DatePicker, Divider, FileViewerModal, FormField, Icon, formatIsoDate, PriceWithSaving, PrimaryAction, PropertyList, PropertyRow, UploadDropzone } from "@fxp/design-system";
import type { BankAccountBlock } from "@fxp/design-system";
import { MAX_RECEIPT_BYTES, RECEIPT_ACCEPT, RECEIPT_MESSAGES, RECEIPT_TYPE_LABEL, checkReceiptFile, formatBytes } from "@/lib/receipt";
import { CurrencyChoice, SENT_TICK_MISSING, SentTick, sendProof } from "./payment-forms";
import { usePaymentTarget } from "./payment-target";
import { DUE_HELP, PARENT_DUE_HELP } from "@/lib/payment-target";
import { TroublePanel } from "./payment-help";
import type { SupportTarget } from "@/lib/support-target";
import { PAYMENT_WIZARD_STEPS } from "@/lib/journey-tracker";
import type { PaymentWizardKey } from "@/lib/journey-tracker";
import { useJourneyLive } from "./journey-live";

type StepKey = PaymentWizardKey;
/** Screen 02: the eyebrow beside the back tile, the rate line under the price and the send button (was "Send proof"). */
export const SECURE_EYEBROW = "Secure your spot";
export const RATE_LOCKED = "Rate locked on your offer";
export const PAID_LABEL = "I have paid";
/** Issue #186: the picker's required message (the server's PICK_REQUIRED). */
const PICK_MISSING = "Choose the date of your second payment.";
// UI refresh round 3: three steps. The plan; then the transfer and the proof; then Review and send. Issue #180: bank transfer only (no card option for players).
// Issue #368: the steps are the Payment step's parts in the journey tracker, which shows them in place of this wizard's own stepper.
const STEPS: readonly { key: StepKey; title: string }[] = PAYMENT_WIZARD_STEPS;

export type PaymentWizardProps = {
  price: string; standardPrice: string; program: string; payment: string;
  reference: string; split: boolean;
  /** Issue #180: every currency the player can pay in, with its amounts at the locked rate (worked out on the server). `primary` is the offer currency. */
  accounts: readonly BankAccountBlock[];
  canUpload: boolean; notice?: ReactNode;
  /** Issue #180: the Terms of Service page. Issue #428: no Revolut tag (the Revolut card is gone). */
  termsPath: string;
  /** Issue #438: where "Having trouble paying?" sends the player for help (the team thread with `support_messaging` on, else the onboarding email). */
  support?: SupportTarget;
  /**
   * Issue #178: on a 2-payment split, "I paid in full" against the full-price quote; null when not offered. `amounts`: the full price in each currency the player can pay in, at the
   * locked rate (issue #180), so the tick names the full amount in the chosen currency.
   */
  payInFull?: { amount: string; amounts?: Partial<Record<string, string>> } | null;
  /**
   * Issue #186: the second payment date picker (a plain Split that needs the player's pick), shown under "What did you pay?" while the first payment is chosen: tomorrow to 6 weeks,
   * 4 weeks highlighted, `value` a date kept from a rejected proof. Null or absent: no picker.
   */
  secondPick?: { min: string; max: string; highlight: string; value: string; amount: string } | null;
  /** The page title, shown inside the step card (owner, 19 Nov). */ title?: string;
  /** Shown below the step card, e.g. the offer expiry alert (owner, 19 Nov). */ after?: ReactNode;
  /**
   * Issue #359: "Request a change to my plan" (or "Change requested"), on the Your plan step and in the Plan section of Review and send. The player cannot change the plan here:
   * on Review and send only the Proof section has a Change link.
   */
  planChange?: ReactNode;
};

/**
 * The pay step's bank details: the chosen currency only, with its amount, its bank rows and the reference, each with a copy button. Issue #354: the wizard controls the tab
 * (`active`), so after "Pay in another currency" the new currency's block shows; without it the tabs kept the offer currency from mount and hid the only block.
 */
export function PayBankDetails({ account, reference, split }: { account?: BankAccountBlock; reference: string; split: boolean }) {
  return <BankAccountTabs accounts={account ? [account] : []} active={account?.currency} reference={reference} referenceHelp={split ? "Use it on both transfers." : "Use it on your transfer."} card />;
}

/**
 * "Complete your payment" as a wizard (UI refresh): Your plan, then Pay and upload proof, then Review and send. Nothing is sent before the last step. The step is kept in `?step=`.
 * Issue #180: the pay step shows the offer currency's bank details, the exact amount and the reference, each with a copy button; "Pay in another currency" switches to another
 * currency's details and amount (all worked out on the server at the locked rates, so a switch makes no request); "Having trouble paying?" sits under the details
 * (issue #428: no Revolut card). The last step's tick ("I sent [amount] with reference [reference] and agree to the Terms of Service") is required and accepts the Terms.
 */
/** Screen 02: "I have paid" opens once the proof is chosen and the tick (which accepts the Terms of Service) is ticked, and not while sending. */
export const canSendPaid = ({ busy, file, ticked }: { busy: boolean; file?: File | null; ticked: boolean }) => !busy && !!file && ticked;

/** Screen 02's pinned review footer: Back, then "I have paid" (off until `ready`). */
export function PaidActions({ busy, ready, onBack, onSend }: { busy: boolean; ready: boolean; onBack: () => void; onSend: () => void }) {
  return (
    <PrimaryAction className="pay-review__actions">
      <Button variant="clear" onClick={onBack} disabled={busy}>Back</Button>
      <Button onClick={onSend} disabled={!ready} icon={busy ? undefined : "check-circle"} motion="pop">{busy ? "Sending…" : PAID_LABEL}</Button>
    </PrimaryAction>
  );
}

export function PaymentWizard(props: PaymentWizardProps) {
  const { accounts, canUpload } = props;
  // Issue #502 (PR B): the player's routes, or the parent's on /parent.
  const target = usePaymentTarget();
  const [index, setIndex] = useState(0);
  const offer = (accounts.find(account => account.primary) ?? accounts[0])?.currency ?? "";
  const [currency, setCurrency] = useState(offer), [switching, setSwitching] = useState(false);
  const [file, setFile] = useState<File | undefined>(), [fileError, setFileError] = useState(""), [ticked, setTicked] = useState(false);
  const [full, setFull] = useState(false);
  const [dueOn, setDueOn] = useState(props.secondPick?.value ?? ""), [dueHelp, setDueHelp] = useState(false);
  // Issue #186: the date is picked only while the first payment (not the full price) is chosen.
  const picking = !!props.secondPick && !(full && props.payInFull);
  const [stepError, setStepError] = useState(""), [sendError, setSendError] = useState(""), [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null), moved = useRef(false), switcher = useRef<HTMLDivElement>(null);
  const step = STEPS[Math.min(index, STEPS.length - 1)];
  // Issue #368: the step on screen goes to the journey tracker's Payment parts.
  useJourneyLive("paymentAt", index);

  // Restore the step from ?step= after a reload. A chosen file does not survive a reload, so a path past the upload goes back to it.
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("step") as StepKey | null;
    const at = asked ? STEPS.findIndex(item => item.key === asked) : -1;
    if (at > 0) setIndex(asked === "review" ? STEPS.findIndex(item => item.key === "pay") : at);
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (index === 0) url.searchParams.delete("step"); else url.searchParams.set("step", step.key);
    // Only when the step in the address changes: a same-URL replaceState on every render is a navigation that some extensions (MultiLogin Tabs) turn into a full reload, in a loop.
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
    if (moved.current) heading.current?.focus();
  }, [index, step.key]);

  function go(next: number) { moved.current = true; setStepError(""); setSendError(""); setIndex(Math.max(0, Math.min(next, STEPS.length - 1))); }
  function goTo(key: StepKey) { go(STEPS.findIndex(item => item.key === key)); }
  function check(): string {
    if (step.key === "plan" && !canUpload) return "A proof of payment cannot be sent right now.";
    if (step.key === "pay" && picking && !dueOn) return PICK_MISSING;
    if (step.key === "pay" && !file) return RECEIPT_MESSAGES.missing.replace("payment receipt", "proof of payment");
    return "";
  }
  function next() { const problem = check(); if (problem) { setStepError(problem); return; } go(index + 1); }
  async function choose(files: File[]) {
    const picked = files[0], checked = picked ? await checkReceiptFile(picked) : undefined;
    setFileError(checked && !checked.ok ? checked.message : ""); setStepError("");
    setFile(picked && checked?.ok ? picked : undefined);
  }
  function otherCurrency() {
    setSwitching(true);
    window.setTimeout(() => { switcher.current?.scrollIntoView({ behavior: "smooth", block: "center" }); switcher.current?.querySelector<HTMLInputElement>("input:checked, input")?.focus({ preventScroll: true }); }, 0);
  }
  async function send() {
    if (busy) return;
    if (!file) { setSendError(RECEIPT_MESSAGES.missing.replace("payment receipt", "proof of payment")); return; }
    if (!ticked) { setSendError(SENT_TICK_MISSING); return; }
    if (picking && !dueOn) { setSendError(PICK_MISSING); return; }
    setBusy(true); setSendError("");
    const problem = await sendProof(file, currency, full && !!props.payInFull, picking ? dueOn : undefined, target.proofUrl);
    if (!problem) { window.location.replace(target.doneHref); return; }
    setSendError(problem); setBusy(false);
  }

  const account = accounts.find(item => item.currency === currency) ?? accounts[0];
  // Issue #178 with issue #180: "I paid in full" sends the full price, in the chosen currency at the locked rate (EUR when that currency has no full-price quote).
  const fullAmount = props.payInFull ? props.payInFull.amounts?.[account?.currency ?? currency] ?? props.payInFull.amount : "";
  const paidInFull = full && !!props.payInFull;
  const amount = paidInFull ? fullAmount : account?.amounts?.[0] ?? props.price;
  const last = index === STEPS.length - 1;
  const panel = (key: StepKey, body: ReactNode) => (
    <section key={key} className="pay-wizard__step" hidden={step.key !== key} aria-labelledby={`pay-step-${key}`}>
      <h2 className="pay-wizard__title" id={`pay-step-${key}`} ref={step.key === key ? heading : undefined} tabIndex={-1}>{STEPS.find(item => item.key === key)?.title}</h2>
      {body}
    </section>
  );
  return (
    <div className="pay-wizard">
      <div className="pay-wizard__card">
        {/* Screen 02: the back tile (Home on the first step, else the step before) and "Secure your spot"; the page title stays the step card's one h1. */}
        <BackHeader className="pay-wizard__back" eyebrow={SECURE_EYEBROW} {...(index === 0 ? { href: target.homeHref } : { onBack: () => go(index - 1), backLabel: "Back to the step before" })} />
        {props.title && <h1 className="pay-wizard__heading ds-display">{props.title}</h1>}
        {panel("plan", <>
          {props.notice}
          <PriceWithSaving label={props.program} price={props.price} />
          <p className="pay-wizard__locked"><Icon name="lock-simple" size={14} />{RATE_LOCKED}</p>
          <PropertyList aria-label="Your plan">
            <PropertyRow label="Payment">{props.payment}</PropertyRow>
            <PropertyRow label="How you pay">Bank transfer</PropertyRow>
          </PropertyList>
          {props.planChange && <div className="pay-plan-change">{props.planChange}</div>}
        </>)}
        {panel("pay", <>
          {/* Screen 02: the currencies the offer has as wrapping chips, then the chosen currency only: its amount, its bank details and the reference, each with a copy
              button, and Copy all details. */}
          {accounts.length > 1 && <div className="pay-switch" ref={switcher}><CurrencyChoice accounts={accounts} value={currency} onChange={setCurrency} chips />
            {switching && <p className="pay-help__note">The amounts are locked on your offer, so they will not change.</p>}</div>}
          <PayBankDetails account={account} reference={props.reference} split={props.split} />
          {props.payInFull && <ChoiceGroup label="What did you pay?" name="payAmount" value={full ? "full" : "first"} onChange={value => { setFull(value === "full"); setTicked(false); }}
            options={[{ value: "first", label: "I'm paying the first payment" }, { value: "full", label: `I paid in full: ${fullAmount}` }]} />}
          {picking && props.secondPick && <div className="fxp-stack">
            <FormField label="Second payment date *" error={stepError === PICK_MISSING ? PICK_MISSING : undefined}
              help={`Pay ${props.secondPick.amount} by this date. Choose from tomorrow to 6 weeks from today; 4 weeks is marked.`}>
              <DatePicker name="secondDueOn" value={dueOn} min={props.secondPick.min} max={props.secondPick.max} highlight={props.secondPick.highlight} highlightLabel="4 weeks"
                placeholder="Choose a date" required aria-invalid={stepError === PICK_MISSING || undefined} onChange={value => { setDueOn(value); setStepError(""); }} />
            </FormField>
            <button type="button" className="link" aria-expanded={dueHelp} onClick={() => setDueHelp(!dueHelp)}>Need a different date?</button>
            {dueHelp && <p className="muted">{target.parent ? PARENT_DUE_HELP : DUE_HELP}</p>}
          </div>}
          <TroublePanel onOtherCurrency={otherCurrency} canSwitch={accounts.length > 1} support={props.support} />
          <UploadDropzone id="proof" label="Proof of payment *" accept={RECEIPT_ACCEPT} typeLabel={RECEIPT_TYPE_LABEL} maxFiles={1} maxBytes={MAX_RECEIPT_BYTES}
            prompt="Drag your proof here, or choose a file" help="PDF, PNG, JPG or WebP · Up to 10 MB" value={file ? [file] : []} onChange={files => void choose(files)} error={fileError} />
        </>)}
        {panel("review", <ReviewCheckout props={props} currency={account?.currency ?? currency} amount={amount} full={paidInFull} file={file} onChange={goTo} dueOn={picking ? dueOn : ""}
          tick={<SentTick amount={amount} reference={props.reference} termsPath={props.termsPath} checked={ticked} onChange={value => { setTicked(value); setSendError(""); }} invalid={sendError === SENT_TICK_MISSING} />}
          footer={<ActionStack notice={sendError ? <Alert tone="error" title="Not sent">{sendError}</Alert> : undefined}>
            <PaidActions busy={busy} ready={canSendPaid({ busy, file, ticked })} onBack={() => go(index - 1)} onSend={() => void send()} />
          </ActionStack>} />)}
        {!last && <div className="pay-wizard__nav">
          <ActionStack notice={stepError || sendError ? <Alert tone="error" title={sendError ? "Not sent" : "Check this step"}>{sendError || stepError}</Alert> : undefined}>
            <PrimaryAction className="pay-wizard__actions">
              {index > 0 && <Button variant="secondary" onClick={() => go(index - 1)} disabled={busy}>Back</Button>}
              <Button onClick={next} icon="arrow-circle-right" motion="nudge">Continue</Button>
            </PrimaryAction>
          </ActionStack>
        </div>}
      </div>
      {props.after}
    </div>
  );
}

/**
 * Review and send as one checkout-style card (UI refresh): the details in sections (Plan, Transfer, Proof), full width (issue #359: only Proof has a Change link; Plan has
 * "Request a change to my plan"); below them the summary: the amount
 * once, large, the payment option, the reference with a copy button, the required tick (issue #180) and the footer (Back, Send proof). Stacks on narrow screens.
 */
function ReviewCheckout({ props, currency, amount, full, file, onChange, tick, footer, dueOn }: {
  props: PaymentWizardProps; currency: string; amount: string; full: boolean; file?: File; onChange: (key: StepKey) => void; tick: ReactNode; footer: ReactNode;
  /** Issue #186: the picked second payment date ("" when none is picked here). */ dueOn: string;
}) {
  const [copied, setCopied] = useState(false), [preview, setPreview] = useState(false);
  const url = useMemo(() => file ? URL.createObjectURL(file) : "", [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const section = (title: string, rows: [string, ReactNode][], action?: ReactNode) => (
    <section className="pay-review__section" aria-label={title}>
      <header className="pay-review__head"><h3>{title}</h3>{action}</header>
      <dl className="pay-review__rows">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
  );
  return (
    <div className="pay-review">
      <div className="pay-review__details">
        {section("Plan", [["Program", props.program], ["Payment", full ? `In full: ${amount}` : props.payment]], props.planChange)}
        {dueOn && props.secondPick && <>
          <Divider />
          {section("Second payment", [["Second payment", `${props.secondPick.amount} on ${formatIsoDate(dueOn)}`]])}
        </>}
        <Divider />
        {section("Transfer", [["Method", "Bank transfer"], ["Currency", currency]])}
        <Divider />
        <section className="pay-review__section" aria-label="Proof">
          <header className="pay-review__head"><h3>Proof</h3><button type="button" className="link pay-review__change" onClick={() => onChange("pay")}>Change<span className="sr-only"> proof</span></button></header>
          {file ? <button type="button" className="pay-review__file" onClick={() => setPreview(true)} aria-label={`Preview ${file.name}`}>
            {file.type.startsWith("image/") ? <img src={url} alt="" /> : <span className="pay-review__file-icon"><Icon name="file-pdf" size={22} /></span>}
            <span><strong>{file.name}</strong><span className="muted">{formatBytes(file.size)} · Preview</span></span>
          </button> : <p className="muted">No file chosen.</p>}
        </section>
      </div>
      <aside className="pay-review__summary" aria-label="Summary">
        <p className="pay-review__label">You send</p>
        <p className="pay-review__total fxp-figure">{amount}</p>
        <p className="muted">{props.split && !full ? "First of two payments" : "In full"}</p>
        <div className="pay-review__ref">
          <span className="pay-review__label">Reference</span>
          <span className="pay-review__ref-row"><code className="fxp-figure">{props.reference}</code>
            <Button variant="clear" size="small" icon="copy" onClick={() => { void navigator.clipboard?.writeText(props.reference); setCopied(true); }} aria-label="Copy reference">{copied ? "Copied" : "Copy"}</Button></span>
        </div>
        {tick}
        {footer}
      </aside>
      {preview && file && <FileViewerModal src={url} type={file.type} label={file.name} title="Proof of payment" description={`${file.name}, ${formatBytes(file.size)}`} onClose={() => setPreview(false)} />}
    </div>
  );
}
