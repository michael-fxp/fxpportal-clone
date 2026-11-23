"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ActionStack, Alert, BankAccountTabs, Button, Checkbox, ChoiceGroup, Divider, Dropdown, FileViewerModal, FormField, Icon, PriceWithSaving, ProgressStepsDisclosure, PropertyList, PropertyRow, TextareaField, UploadDropzone } from "@fxp/design-system";
import type { BankAccountBlock } from "@fxp/design-system";
import { MAX_RECEIPT_BYTES, RECEIPT_ACCEPT, RECEIPT_MESSAGES, RECEIPT_TYPE_LABEL, checkReceiptFile, formatBytes } from "@/lib/receipt";
import { CARD_BUTTON_LABEL, CARD_CARDHOLDER_TICK, CARD_REASONS, CARD_SPLIT_NOTICE, CARD_SUBMIT_LABEL, cardReasonLabel, cardTermsText, cardTermsTickLabel } from "@/lib/payment-plan";

type Method = "bank" | "card";
type StepKey = "plan" | "pay" | "why" | "review";
// UI refresh round 3: three steps. Plan and method together; then the transfer and the proof (bank) or the reason (card); then Review and send.
const BANK_STEPS: readonly { key: StepKey; title: string }[] = [{ key: "plan", title: "Your plan" }, { key: "pay", title: "Pay and upload proof" }, { key: "review", title: "Review and send" }];
const CARD_STEPS: readonly { key: StepKey; title: string }[] = [{ key: "plan", title: "Your plan" }, { key: "why", title: "Tell us why" }, { key: "review", title: "Review and send" }];

export type PaymentWizardProps = {
  price: string; saving: string; standardPrice: string; program: string; payment: string;
  reference: string; split: boolean; accounts: readonly BankAccountBlock[];
  canUpload: boolean; canRequestCard: boolean; notice?: ReactNode;
  /** Issue #178: on a 2-payment split, "I paid in full" against the full-price quote; null when not offered. */
  payInFull?: { amount: string } | null;
  /** The page title, shown inside the step card (owner, 19 Nov). */ title?: string;
  /** Shown below the step card, e.g. the offer expiry alert (owner, 19 Nov). */ after?: ReactNode;
};

/**
 * "Complete your payment" as a wizard (UI refresh): Your plan (with how to pay), then Pay and upload proof (bank) or Tell us why (card), then Review and send. Nothing is sent before the last step; it calls the same endpoints as before. The step is kept in `?step=`. The bank steps are all in the page (only the
 * current one shows); the card steps are added only once the player picks the card option, so the default screen names card on its button only (wording rule).
 */
export function PaymentWizard(props: PaymentWizardProps) {
  const { accounts, canUpload, canRequestCard } = props;
  const [method, setMethod] = useState<Method>("bank"), [index, setIndex] = useState(0);
  const [currency, setCurrency] = useState((accounts.find(account => account.primary) ?? accounts[0])?.currency ?? "");
  const [file, setFile] = useState<File | undefined>(), [fileError, setFileError] = useState("");
  const [full, setFull] = useState(false);
  const [reason, setReason] = useState(""), [otherText, setOtherText] = useState(""), [tickTerms, setTickTerms] = useState(false), [tickCardholder, setTickCardholder] = useState(false);
  const [stepError, setStepError] = useState(""), [sendError, setSendError] = useState(""), [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null), moved = useRef(false);
  const steps = method === "card" ? CARD_STEPS : BANK_STEPS, step = steps[Math.min(index, steps.length - 1)];

  // Restore the step from ?step= after a reload. A chosen file does not survive a reload, so a bank path past the upload goes back to it.
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("step") as StepKey | null;
    if (!asked) return;
    const path = asked === "why" ? CARD_STEPS : BANK_STEPS;
    if (asked === "why" && !canRequestCard) return;
    const at = path.findIndex(item => item.key === asked);
    if (at < 0) return;
    if (path === CARD_STEPS) setMethod("card");
    setIndex(path === BANK_STEPS && asked === "review" ? path.findIndex(item => item.key === "pay") : at);
  }, [canRequestCard]);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (index === 0) url.searchParams.delete("step"); else url.searchParams.set("step", step.key);
    // Only when the step in the address changes: a same-URL replaceState on every render is a navigation that some extensions (MultiLogin Tabs) turn into a full reload, in a loop.
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
    if (moved.current) heading.current?.focus();
  }, [index, step.key]);

  function go(next: number) { moved.current = true; setStepError(""); setSendError(""); setIndex(Math.max(0, Math.min(next, steps.length - 1))); }
  function goTo(key: StepKey) { go(steps.findIndex(item => item.key === key)); }
  function check(): string {
    if (step.key === "plan" && method === "bank" && !canUpload) return "A proof of payment cannot be sent right now.";
    if (step.key === "pay" && !file) return RECEIPT_MESSAGES.missing.replace("payment receipt", "proof of payment");
    if (step.key === "why") {
      if (!reason) return "Choose a reason.";
      if (reason === "other" && !otherText.trim()) return "Tell us why you can't pay by bank transfer.";
      if (!tickTerms || !tickCardholder) return "Tick both boxes to request card payment.";
    }
    return "";
  }
  function next() { const problem = check(); if (problem) { setStepError(problem); return; } go(index + 1); }
  async function choose(files: File[]) {
    const picked = files[0], checked = picked ? await checkReceiptFile(picked) : undefined;
    setFileError(checked && !checked.ok ? checked.message : ""); setStepError("");
    setFile(picked && checked?.ok ? picked : undefined);
  }
  async function send() {
    if (busy) return;
    setBusy(true); setSendError("");
    try {
      let response: Response;
      if (method === "card") {
        response = await fetch("/api/player/payment/card", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason, ...(reason === "other" ? { otherText } : {}), tickTerms: true, tickCardholder: true }) });
      } else {
        if (!file) { setSendError(RECEIPT_MESSAGES.missing.replace("payment receipt", "proof of payment")); return; }
        const body = new FormData(); body.set("proof", file, file.name);
        if (full && props.payInFull) body.set("payInFull", "1");
        response = await fetch("/api/player/payment/proof", { method: "POST", body });
      }
      if (response.ok) { window.location.replace("/player/home?step=onboarding"); return; }
      setSendError(((await response.json().catch(() => ({}))) as { error?: string }).error || "It could not be sent. Try again.");
    } catch { setSendError("We could not reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }

  const account = accounts.find(item => item.currency === currency);
  const last = index === steps.length - 1;
  const panel = (key: StepKey, body: ReactNode) => (
    <section key={key} className="pay-wizard__step" hidden={step.key !== key} aria-labelledby={`pay-step-${key}`}>
      <h2 className="pay-wizard__title" id={`pay-step-${key}`} ref={step.key === key ? heading : undefined} tabIndex={-1}>{steps.find(item => item.key === key)?.title}</h2>
      {body}
    </section>
  );
  return (
    <div className="pay-wizard">
      <div className="pay-wizard__card">
        {/* Owner, 23 Nov: the expandable stepper as the card's flush head, as in the CV and video steps. Done steps go back; later steps are locked. */}
        <ProgressStepsDisclosure className="pay-wizard__progress" flush="head" orientation="vertical" label="Payment steps" current={index}
          steps={steps.map((item, at) => ({ title: item.title, ...(at < index ? { onSelect: () => go(at) } : at > index ? { locked: true } : {}) }))} />
        {props.title && <h1 className="pay-wizard__heading">{props.title}</h1>}
        {panel("plan", <>
          {props.notice}
          <PriceWithSaving label="Your price by bank transfer" price={props.price} saving={`You save ${props.saving} on the standard price of ${props.standardPrice}.`} />
          <PropertyList aria-label="Your plan">
            <PropertyRow label="Program">{props.program}</PropertyRow>
            <PropertyRow label="Payment">{props.payment}</PropertyRow>
          </PropertyList>
          <ChoiceGroup label="How you pay" name="payMethod" value={method} onChange={value => { setMethod(value as Method); setStepError(""); }}
            options={[{ value: "bank", label: "Bank transfer" }, ...(canRequestCard ? [{ value: "card", label: CARD_BUTTON_LABEL }] : [])]} />
        </>)}
        {method === "bank" && panel("pay", <>
          <BankAccountTabs accounts={accounts} reference={props.reference} active={currency} onActiveChange={setCurrency} referenceHelp={props.split ? "Use it on both transfers." : "Use it on your transfer."} />
          {props.payInFull && <ChoiceGroup label="What did you pay?" name="payAmount" value={full ? "full" : "first"} onChange={value => setFull(value === "full")}
            options={[{ value: "first", label: "I'm paying the first payment" }, { value: "full", label: `I paid in full: ${props.payInFull.amount}` }]} />}
          <UploadDropzone id="proof" label="Proof of payment *" accept={RECEIPT_ACCEPT} typeLabel={RECEIPT_TYPE_LABEL} maxFiles={1} maxBytes={MAX_RECEIPT_BYTES}
            prompt="Drag your proof here, or choose a file" help="PDF, PNG, JPG or WebP · Up to 10 MB" value={file ? [file] : []} onChange={files => void choose(files)} error={fileError} />
        </>)}
        {method === "card" && panel("why", <>
          <FormField label="Why can't you pay by bank transfer?" required>
            <Dropdown name="reason" options={CARD_REASONS} value={reason} onChange={value => { setReason(value); setStepError(""); }} placeholder="Choose a reason" menuClassName="ds-player-menu" />
          </FormField>
          {reason === "other" && <FormField label="Tell us more" required><TextareaField bare rows={2} maxLength={1000} value={otherText} onChange={event => setOtherText(event.target.value)} /></FormField>}
          <p className="muted">{cardTermsText(props.standardPrice)}</p>
          {props.split && <Alert tone="info">{CARD_SPLIT_NOTICE}</Alert>}
          <Checkbox name="tickTerms" label={cardTermsTickLabel(props.standardPrice)} checked={tickTerms} onChange={event => { setTickTerms(event.target.checked); setStepError(""); }} />
          <Checkbox name="tickCardholder" label={CARD_CARDHOLDER_TICK} checked={tickCardholder} onChange={event => { setTickCardholder(event.target.checked); setStepError(""); }} />
        </>)}
        {panel("review", <ReviewCheckout method={method} props={props} currency={currency} amount={full && props.payInFull ? props.payInFull.amount : account?.amounts?.[0] ?? props.price} full={full && !!props.payInFull} file={file}
          reason={reason === "other" ? `${cardReasonLabel(reason)}: ${otherText}` : cardReasonLabel(reason)} onChange={goTo}
          footer={<ActionStack notice={sendError ? <Alert tone="error" title="Not sent">{sendError}</Alert> : undefined}>
            <div className="fxp-row pay-review__actions">
              <Button variant="clear" onClick={() => go(index - 1)} disabled={busy}>Back</Button>
              <Button onClick={() => void send()} disabled={busy}>{busy ? "Sending…" : method === "card" ? CARD_SUBMIT_LABEL : "Send proof"}</Button>
            </div>
          </ActionStack>} />)}
        {!last && <div className="pay-wizard__nav">
          <ActionStack notice={stepError || sendError ? <Alert tone="error" title={sendError ? "Not sent" : "Check this step"}>{sendError || stepError}</Alert> : undefined}>
            <div className="fxp-row">
              {index > 0 && <Button variant="secondary" onClick={() => go(index - 1)} disabled={busy}>Back</Button>}
              <Button onClick={next}>Continue</Button>
            </div>
          </ActionStack>
        </div>}
      </div>
      {props.after}
    </div>
  );
}

/**
 * Review and send as one checkout-style card (UI refresh): the details in sections (Plan, Transfer or Reason, Proof) with a Change link each, full width; below them the
 * summary: the amount once, large, the payment option, the reference with a copy button, an optional tick and the footer (Back, Send proof). Stacks on narrow screens.
 */
function ReviewCheckout({ method, props, currency, amount, full, file, reason, onChange, footer }: {
  method: Method; props: PaymentWizardProps; currency: string; amount: string; full: boolean; file?: File; reason: string; onChange: (key: StepKey) => void; footer: ReactNode;
}) {
  const [copied, setCopied] = useState(false), [ticked, setTicked] = useState(false), [preview, setPreview] = useState(false);
  const url = useMemo(() => file ? URL.createObjectURL(file) : "", [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const card = method === "card", total = card ? props.standardPrice : amount;
  const section = (title: string, key: StepKey, rows: [string, ReactNode][]) => (
    <section className="pay-review__section" aria-label={title}>
      <header className="pay-review__head"><h3>{title}</h3><button type="button" className="link pay-review__change" onClick={() => onChange(key)}>Change<span className="sr-only"> {title.toLowerCase()}</span></button></header>
      <dl className="pay-review__rows">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
  );
  return (
    <div className="pay-review">
      <div className="pay-review__details">
        {section("Plan", "plan", [["Program", props.program], ["Payment", full ? `In full: ${amount}` : props.payment]])}
        <Divider />
        {card ? section("Reason", "why", [["Reason", reason], ["Card price", `${props.standardPrice}, paid in full`]])
          : section("Transfer", "pay", [["Method", "Bank transfer"], ["Currency", currency]])}
        {!card && <>
          <Divider />
          <section className="pay-review__section" aria-label="Proof">
            <header className="pay-review__head"><h3>Proof</h3><button type="button" className="link pay-review__change" onClick={() => onChange("pay")}>Change<span className="sr-only"> proof</span></button></header>
            {file ? <button type="button" className="pay-review__file" onClick={() => setPreview(true)} aria-label={`Preview ${file.name}`}>
              {file.type.startsWith("image/") ? <img src={url} alt="" /> : <span className="pay-review__file-icon"><Icon name="file-pdf" size={22} /></span>}
              <span><strong>{file.name}</strong><span className="muted">{formatBytes(file.size)} · Preview</span></span>
            </button> : <p className="muted">No file chosen.</p>}
          </section>
        </>}
      </div>
      <aside className="pay-review__summary" aria-label="Summary">
        <p className="pay-review__label">{card ? "Card price" : "You send"}</p>
        <p className="pay-review__total fxp-figure">{total}</p>
        <p className="muted">{card ? "Paid in full, after the team approves" : props.split && !full ? "First of two payments" : "In full"}</p>
        {!card && <div className="pay-review__ref">
          <span className="pay-review__label">Reference</span>
          <span className="pay-review__ref-row"><code className="fxp-figure">{props.reference}</code>
            <Button variant="clear" size="small" icon="copy" onClick={() => { void navigator.clipboard?.writeText(props.reference); setCopied(true); }} aria-label="Copy reference">{copied ? "Copied" : "Copy"}</Button></span>
        </div>}
        {!card && <Checkbox name="sentTick" label={`I sent ${total} with reference ${props.reference}.`} checked={ticked} onChange={event => setTicked(event.target.checked)} />}
        {footer}
      </aside>
      {preview && file && <FileViewerModal src={url} type={file.type} label={file.name} title="Proof of payment" description={`${file.name}, ${formatBytes(file.size)}`} onClose={() => setPreview(false)} />}
    </div>
  );
}
