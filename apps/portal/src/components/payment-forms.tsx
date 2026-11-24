"use client";
import { useState } from "react";
import type { FormEvent } from "react";
import { ActionStack, Alert, Button, Checkbox, ChoiceGroup, FormActions, UploadDropzone } from "@fxp/design-system";
import type { BankAccountBlock } from "@fxp/design-system";
import { MAX_RECEIPT_BYTES, RECEIPT_ACCEPT, RECEIPT_MESSAGES, RECEIPT_TYPE_LABEL, checkReceiptFile } from "@/lib/receipt";
import { TERMS_VERSION, sentTickLabel } from "@/lib/payment-plan";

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
export function CurrencyChoice({ accounts, value, onChange, label = "Pay in another currency", name = "payCurrency" }: { accounts: readonly BankAccountBlock[]; value: string; onChange: (currency: string) => void; label?: string; name?: string }) {
  if (accounts.length < 2) return null;
  return <ChoiceGroup label={label} name={name} value={value} onChange={onChange}
    options={accounts.map(account => ({ value: account.currency, label: account.amounts?.[0] ? `${account.currency} · ${account.amounts[0]}` : account.currency }))} />;
}

/** Sends a proof with the tick's Terms version and the chosen currency. Answers the error to show, or "" when it went in. */
export async function sendProof(file: File, currency: string, payInFull = false): Promise<string> {
  try {
    const body = new FormData();
    body.set("proof", file, file.name);
    body.set("terms", TERMS_VERSION);
    if (currency) body.set("currency", currency);
    // Issue #178: "I paid in full" on a 2-payment split (first proof only).
    if (payInFull) body.set("payInFull", "1");
    const response = await fetch("/api/player/payment/proof", { method: "POST", body });
    if (response.ok) return "";
    return ((await response.json().catch(() => ({}))) as { error?: string }).error || "Your proof could not be sent. Try again.";
  } catch { return "We could not reach the server. Check your connection and try again."; }
}

/**
 * The proof upload for the rest of a short first payment and for the second split payment (plan 0108). The file is checked here with the server's own rules; an invalid file is
 * refused with a message and nothing changes (item 22). Issue #180: the currency sent (when there is a choice) and the required "I sent it" tick.
 */
export function ProofForm({ submitLabel = "Upload proof of payment", title = "Upload proof of payment", accounts, reference, termsPath }: {
  submitLabel?: string; title?: string | null; accounts: readonly BankAccountBlock[]; reference: string; termsPath: string;
}) {
  const [file, setFile] = useState<File | undefined>(), [error, setError] = useState(""), [sendError, setSendError] = useState(""), [busy, setBusy] = useState(false);
  const [currency, setCurrency] = useState((accounts.find(account => account.primary) ?? accounts[0])?.currency ?? ""), [ticked, setTicked] = useState(false);
  const amount = accounts.find(account => account.currency === currency)?.amounts?.[0] ?? "";
  async function choose(files: File[]) {
    const next = files[0], checked = next ? await checkReceiptFile(next) : undefined;
    setError(checked && !checked.ok ? checked.message : ""); setSendError("");
    setFile(next && checked?.ok ? next : undefined);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!file) { setSendError(RECEIPT_MESSAGES.missing.replace("payment receipt", "proof of payment")); return; }
    if (!ticked) { setSendError(SENT_TICK_MISSING); return; }
    setBusy(true); setSendError("");
    const problem = await sendProof(file, currency);
    if (!problem) { location.reload(); return; }
    setSendError(problem); setBusy(false);
  }
  return (
    <form className="pay-form" noValidate onSubmit={submit} aria-label="Proof of payment">
      {title && <h2 className="section-title">{title}</h2>}
      <CurrencyChoice accounts={accounts} value={currency} onChange={setCurrency} label="Currency you sent" name="proofCurrency" />
      <UploadDropzone id="proof" label="Proof of payment *" accept={RECEIPT_ACCEPT} typeLabel={RECEIPT_TYPE_LABEL} maxFiles={1} maxBytes={MAX_RECEIPT_BYTES}
        prompt="Drag your proof of payment here, or choose a file" help="PDF, PNG, JPG or WebP · Up to 10 MB" value={file ? [file] : []} onChange={files => void choose(files)} error={error} />
      <SentTick amount={amount || "the amount due"} reference={reference} termsPath={termsPath} checked={ticked} onChange={value => { setTicked(value); setSendError(""); }} invalid={sendError === SENT_TICK_MISSING} />
      <ActionStack notice={sendError ? <Alert tone="error" title="Proof not sent">{sendError}</Alert> : undefined}>
        <FormActions align="start" submitLabel={busy ? "Sending…" : submitLabel} busy={busy} />
      </ActionStack>
    </form>
  );
}

/** Sign out, since this page has no portal shell. */
export function SignOutLink() {
  async function signOut() {
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
    location.assign("/login");
  }
  return <p><Button variant="clear" size="small" onClick={() => void signOut()}>Sign out</Button></p>;
}

/** Issue #185: the player's one request to reopen an expired offer. On success the page reloads and shows "Request received" (the server keeps the state). */
export function ReopenRequestButton() {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function ask() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/player/payment/reopen", { method: "POST" });
      if (response.ok) { location.reload(); return; }
      setError(((await response.json().catch(() => ({}))) as { error?: string }).error || "Your request could not be sent. Try again.");
    } catch { setError("We could not reach the server. Check your connection and try again."); }
    setBusy(false);
  }
  return <ActionStack notice={error ? <Alert tone="error">{error}</Alert> : undefined}><Button type="button" loading={busy} onClick={ask}>Request to reopen</Button></ActionStack>;
}
