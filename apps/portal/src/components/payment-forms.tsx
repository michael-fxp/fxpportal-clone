"use client";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ActionStack, Alert, Button, Checkbox, ChoiceGroup, DatePicker, FormActions, FormField, TextareaField, UploadDropzone, useBusyAction } from "@fxp/design-system";
import type { BankAccountBlock } from "@fxp/design-system";
import { MAX_RECEIPT_BYTES, RECEIPT_ACCEPT, RECEIPT_MESSAGES, RECEIPT_TYPE_LABEL, checkReceiptFile } from "@/lib/receipt";
import { TERMS_VERSION, sentTickLabel } from "@/lib/payment-plan";
import { PLAYER_PAYMENT_TARGET } from "@/lib/payment-target";

/** The message when the final tick is missing (the server answers the same). */
export const SENT_TICK_MISSING = "Tick the box to confirm you sent the payment and agree to the Terms of Service.";

/**
 * The final tick of every proof upload (issue #180): "I sent [amount] with reference [reference] and agree to the Terms of Service", the Terms as a link to the public page. Ticking it
 * accepts the Terms of Service; the upload sends the version with the proof.
 */
export function SentTick({ amount, reference, termsPath, checked, onChange, invalid }: { amount: string; reference: string; termsPath: string; checked: boolean; onChange: (checked: boolean) => void; invalid?: boolean }) {
  const text = sentTickLabel(amount, reference), at = text.lastIndexOf("Terms of Service");
  return (
    <Checkbox name="sentTick" checked={checked} aria-invalid={invalid ? true : undefined} onChange={event => onChange(event.target.checked)}
      label={<>{text.slice(0, at)}<a href={termsPath} target="_blank" rel="noopener noreferrer">Terms of Service</a>{text.slice(at + "Terms of Service".length)}</>} />
  );
}

/** The currencies the player can pay in, each with its amount at the locked rate (issue #180). Shown only when there is more than one. */
export function CurrencyChoice({ accounts, value, onChange, label = "Pay in another currency", name = "payCurrency", chips = false }: { accounts: readonly BankAccountBlock[]; value: string; onChange: (currency: string) => void; label?: string; name?: string;
  /** Screen 02: chips of the currency codes only (only those the offer has), wrapping onto more rows on a phone (issue #576); the chosen currency's amount is in the bank card under it. */ chips?: boolean }) {
  if (accounts.length < 2) return null;
  return <ChoiceGroup label={label} name={name} value={value} onChange={onChange} variant={chips ? "chips" : "default"} className={chips ? "pay-currency" : undefined}
    options={accounts.map(account => ({ value: account.currency, label: !chips && account.amounts?.[0] ? `${account.currency} · ${account.amounts[0]}` : account.currency }))} />;
}

/** Sends a proof with the tick's Terms version and the chosen currency. Answers the error to show, or "" when it went in. Issue #502 (PR B): `url` is the parent's route on /parent. */
export async function sendProof(file: File, currency: string, payInFull = false, secondDueOn?: string, url = PLAYER_PAYMENT_TARGET.proofUrl): Promise<string> {
  try {
    const body = new FormData();
    body.set("proof", file, file.name);
    body.set("terms", TERMS_VERSION);
    if (currency) body.set("currency", currency);
    // Issue #178: "I paid in full" on a 2-payment split (first proof only).
    if (payInFull) body.set("payInFull", "1");
    // Issue #186: the picked second payment date (first proof of a Split that needs it).
    if (secondDueOn) body.set("secondDueOn", secondDueOn);
    const response = await fetch(url, { method: "POST", body });
    if (response.ok) return "";
    return ((await response.json().catch(() => ({}))) as { error?: string }).error || "Your proof could not be sent. Try again.";
  } catch { return "We could not reach the server. Check your connection and try again."; }
}

/**
 * The proof upload for the rest of a short first payment and for the second split payment (plan 0108). The file is checked here with the server's own rules; an invalid file is
 * refused with a message and nothing changes (item 22). Issue #180: the currency sent (when there is a choice) and the required "I sent it" tick.
 */
export function ProofForm({ submitLabel = "Upload proof of payment", title = "Upload proof of payment", accounts, reference, termsPath, secondary = false }: {
  submitLabel?: string; title?: string | null; accounts: readonly BankAccountBlock[]; reference: string; termsPath: string;
  /** Issue #300: an outlined submit where another button is the screen's one primary action (the second payment under "You're in"). */ secondary?: boolean;
}) {
  const [file, setFile] = useState<File | undefined>(), [error, setError] = useState(""), [sendError, setSendError] = useState("");
  const action = useBusyAction();
  const [currency, setCurrency] = useState((accounts.find(account => account.primary) ?? accounts[0])?.currency ?? ""), [ticked, setTicked] = useState(false);
  const amount = accounts.find(account => account.currency === currency)?.amounts?.[0] ?? "";
  async function choose(files: File[]) {
    const next = files[0], checked = next ? await checkReceiptFile(next) : undefined;
    setError(checked && !checked.ok ? checked.message : ""); setSendError("");
    setFile(next && checked?.ok ? next : undefined);
  }
  const send = () => action.run(async () => {
    if (!file) { setSendError(RECEIPT_MESSAGES.missing.replace("payment receipt", "proof of payment")); return; }
    if (!ticked) { setSendError(SENT_TICK_MISSING); return; }
    setSendError("");
    const problem = await sendProof(file, currency, false, undefined, PLAYER_PAYMENT_TARGET.proofUrl);
    if (!problem) { location.reload(); return "leaving"; }
    setSendError(problem);
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    void send();
  }
  return (
    <form className="pay-form" noValidate onSubmit={submit} aria-label="Proof of payment">
      {title && <h2 className="section-title">{title}</h2>}
      <CurrencyChoice accounts={accounts} value={currency} onChange={setCurrency} label="Currency you sent" name="proofCurrency" />
      <UploadDropzone id="proof" label="Proof of payment *" accept={RECEIPT_ACCEPT} typeLabel={RECEIPT_TYPE_LABEL} maxFiles={1} maxBytes={MAX_RECEIPT_BYTES}
        prompt="Drag your proof of payment here, or choose a file" help="PDF, PNG, JPG or WebP · Up to 10 MB" value={file ? [file] : []} onChange={files => void choose(files)} error={error} />
      <SentTick amount={amount || "the amount due"} reference={reference} termsPath={termsPath} checked={ticked} onChange={value => { setTicked(value); setSendError(""); }} invalid={sendError === SENT_TICK_MISSING} />
      <ActionStack notice={sendError ? <Alert tone="error" title="Proof not sent">{sendError}</Alert> : undefined}>
        <FormActions align="start" submitLabel={action.busy ? "Sending…" : submitLabel} busy={action.busy} submitVariant={secondary ? "secondary" : "primary"} />
      </ActionStack>
    </form>
  );
}

export function ScrollIfTargeted({ id }: { id: string }) {
  // Issue #758: the browser does not scroll to `#<id>` for content that renders after the page load.
  useEffect(() => { if (window.location.hash === `#${id}`) document.getElementById(id)?.scrollIntoView(); }, [id]);
  return null;
}

/** Sign out, since this page has no portal shell. */
export function SignOutLink() {
  const action = useBusyAction();
  const signOut = () => action.run(async () => {
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
    location.assign("/login");
    return "leaving" as const;
  });
  return <p><Button variant="clear" size="small" busy={action.busy} onClick={() => void signOut()}>Sign out</Button></p>;
}

/** Issue #185: the player's one request to reopen an expired offer. On success the page reloads and shows "Request received" (the server keeps the state). */
export function ReopenRequestButton() {
  const action = useBusyAction(), [error, setError] = useState("");
  const ask = () => action.run(async () => {
    setError("");
    try {
      const response = await fetch("/api/player/payment/reopen", { method: "POST" });
      if (response.ok) { location.reload(); return "leaving"; }
      setError(((await response.json().catch(() => ({}))) as { error?: string }).error || "Your request could not be sent. Try again.");
    } catch { setError("We could not reach the server. Check your connection and try again."); }
  });
  return <ActionStack notice={error ? <Alert tone="error">{error}</Alert> : undefined}><Button type="button" loading={action.busy} onClick={() => void ask()} icon="refresh" motion="spin">Request to reopen</Button></ActionStack>;
}

/**
 * Issue #186: "Need a different date?" on the second payment: a link that opens the date and the reason (required, 1,000 characters or fewer). A funds reviewer approves or
 * declines it; one request is open at a time. `min` is tomorrow in the offer's zone.
 */
export function DueDateRequest({ min }: { min: string }) {
  const [open, setOpen] = useState(false), [date, setDate] = useState(""), [reason, setReason] = useState("");
  const action = useBusyAction(), [error, setError] = useState(""), [fields, setFields] = useState<Record<string, string>>({});
  const send = () => action.run(async () => {
    const missing: Record<string, string> = {};
    if (!date) missing.date = "Choose the date you need.";
    if (!reason.trim()) missing.reason = "Tell us why you need a different date.";
    setFields(missing); setError("");
    if (Object.keys(missing).length) return;
    try {
      const response = await fetch("/api/player/payment/due-date", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date, reason }) });
      if (response.ok) { location.reload(); return "leaving"; }
      const answer = (await response.json().catch(() => ({}))) as { error?: string; fields?: Record<string, string> };
      setFields(answer.fields ?? {}); setError(answer.error || "Your request could not be sent. Try again.");
    } catch { setError("We could not reach the server. Check your connection and try again."); }
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    void send();
  }
  if (!open) return <button type="button" className="link" onClick={() => setOpen(true)}>Need a different date?</button>;
  return (
    <form className="fxp-stack" onSubmit={submit} noValidate>
      <FormField label="Date you need" required error={fields.date}>
        <DatePicker name="date" value={date} min={min} placeholder="Choose a date" required aria-invalid={!!fields.date || undefined} onChange={setDate} />
      </FormField>
      <FormField label="Why do you need a different date?" required error={fields.reason} help="We read this before we answer.">
        <TextareaField bare rows={3} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} aria-invalid={!!fields.reason || undefined} />
      </FormField>
      <ActionStack notice={error ? <Alert tone="error" title="Not sent">{error}</Alert> : undefined}>
        <div className="fxp-row">
          <Button variant="clear" type="button" onClick={() => setOpen(false)} disabled={action.busy}>Cancel</Button>
          <Button type="submit" loading={action.busy}>Send request</Button>
        </div>
      </ActionStack>
    </form>
  );
}
