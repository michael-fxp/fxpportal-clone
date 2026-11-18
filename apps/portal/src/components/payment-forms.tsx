"use client";
import { useState } from "react";
import type { FormEvent } from "react";
import { Alert, Button, Checkbox, Dropdown, FormActions, FormField, TextareaField, UploadDropzone } from "@fxp/design-system";
import { MAX_RECEIPT_BYTES, RECEIPT_ACCEPT, RECEIPT_MESSAGES, RECEIPT_TYPE_LABEL, checkReceiptFile } from "@/lib/receipt";
import { CARD_CARDHOLDER_TICK, CARD_REASONS, CARD_SPLIT_NOTICE, CARD_SUBMIT_LABEL, TERMS_ACCEPT_LABEL, TERMS_VERSION, cardTermsText, cardTermsTickLabel } from "@/lib/payment-plan";

/** The terms acceptance on /player/payment (plan 0108, item 4). Sends the version the player read; the page reloads into the payment screen. */
export function TermsForm() {
  const [accepted, setAccepted] = useState(false), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!accepted) { setError("Tick the box to accept the Program Terms and the refund policy."); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/player/payment/terms", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ accept: true, version: TERMS_VERSION }) });
      if (response.ok) { location.reload(); return; }
      setError(((await response.json().catch(() => ({}))) as { error?: string }).error || "Your acceptance could not be saved. Try again.");
    } catch { setError("We could not reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  return (
    <form noValidate onSubmit={submit} aria-label="Accept the Program Terms">
      <Checkbox name="terms" label={TERMS_ACCEPT_LABEL} checked={accepted} aria-invalid={error ? true : undefined} onChange={event => { setAccepted(event.target.checked); setError(""); }} />
      {error && <p className="field-error" role="alert">{error}</p>}
      <FormActions align="start" submitLabel={busy ? "Saving…" : "Accept and continue"} busy={busy} />
    </form>
  );
}

/** The proof upload (plan 0108). The file is checked here with the server's own rules; an invalid file is refused with a message and nothing changes (item 22). */
export function ProofForm() {
  const [file, setFile] = useState<File | undefined>(), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function choose(files: File[]) {
    const next = files[0], checked = next ? await checkReceiptFile(next) : undefined;
    setError(checked && !checked.ok ? checked.message : "");
    setFile(next && checked?.ok ? next : undefined);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!file) { setError(RECEIPT_MESSAGES.missing.replace("payment receipt", "proof of payment")); return; }
    setBusy(true); setError("");
    try {
      const body = new FormData();
      body.set("proof", file, file.name);
      const response = await fetch("/api/player/payment/proof", { method: "POST", body });
      if (response.ok) { location.reload(); return; }
      setError(((await response.json().catch(() => ({}))) as { error?: string }).error || "Your proof could not be sent. Try again.");
    } catch { setError("We could not reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  return (
    <form className="pay-form" noValidate onSubmit={submit} aria-label="Proof of payment">
      <h2 className="section-title">Upload proof of payment</h2>
      <UploadDropzone id="proof" label="Proof of payment *" accept={RECEIPT_ACCEPT} typeLabel={RECEIPT_TYPE_LABEL} maxFiles={1} maxBytes={MAX_RECEIPT_BYTES}
        prompt="Drag your proof of payment here, or choose a file" help="PDF, PNG, JPG or WebP · Up to 10 MB" value={file ? [file] : []} onChange={files => void choose(files)} error={error} />
      <FormActions align="start" submitLabel={busy ? "Sending…" : "Upload proof of payment"} busy={busy} />
    </form>
  );
}

/**
 * The small secondary button under the upload (PDF) and the card request form it opens (plan 2, PDF "Card request flow"): the four reasons with a text box for Other, the card terms
 * with the standard price, the switch notice for a split, the two PDF checkboxes (both required) and "Request card payment". This is a card screen under the wording rule.
 */
export function CardRequestForm({ label, standardPrice, split }: { label: string; standardPrice: string; split: boolean }) {
  const [open, setOpen] = useState(false), [reason, setReason] = useState(""), [otherText, setOtherText] = useState("");
  const [tickTerms, setTickTerms] = useState(false), [tickCardholder, setTickCardholder] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const problems: Record<string, string> = {};
    if (!reason) problems.reason = "Choose a reason.";
    if (reason === "other" && !otherText.trim()) problems.otherText = "Tell us why you can't pay by bank transfer.";
    if (!tickTerms || !tickCardholder) problems.ticks = "Tick both boxes to request card payment.";
    setErrors(problems);
    if (Object.keys(problems).length) return;
    setBusy(true);
    try {
      const response = await fetch("/api/player/payment/card", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason, ...(reason === "other" ? { otherText } : {}), tickTerms: true, tickCardholder: true }) });
      if (response.ok) { location.reload(); return; }
      const data = await response.json().catch(() => ({})) as { error?: string };
      setErrors({ form: data.error || "Your request could not be sent. Try again." });
    } catch { setErrors({ form: "We could not reach the server. Check your connection and try again." }); }
    finally { setBusy(false); }
  }
  return (
    <div className="payment-alt">
      <Button variant="clear" size="small" onClick={() => setOpen(value => !value)} aria-expanded={open}>{label}</Button>
      {open && (
        <form className="pay-form" noValidate onSubmit={submit} aria-label="Card payment request">
          <FormField label="Why can't you pay by bank transfer?" required error={errors.reason}>
            <Dropdown name="reason" options={CARD_REASONS} value={reason} onChange={value => { setReason(value); setErrors({}); }} placeholder="Choose a reason" />
          </FormField>
          {reason === "other" && <FormField label="Tell us more" required error={errors.otherText}><TextareaField bare rows={2} maxLength={1000} value={otherText} onChange={event => setOtherText(event.target.value)} /></FormField>}
          <p>{cardTermsText(standardPrice)}</p>
          {split && <Alert tone="info">{CARD_SPLIT_NOTICE}</Alert>}
          <Checkbox name="tickTerms" label={cardTermsTickLabel(standardPrice)} checked={tickTerms} onChange={event => { setTickTerms(event.target.checked); setErrors({}); }} />
          <Checkbox name="tickCardholder" label={CARD_CARDHOLDER_TICK} checked={tickCardholder} onChange={event => { setTickCardholder(event.target.checked); setErrors({}); }} />
          {errors.ticks && <p className="field-error" role="alert">{errors.ticks}</p>}
          {errors.form && <Alert tone="error">{errors.form}</Alert>}
          <FormActions align="start" submitLabel={busy ? "Sending…" : CARD_SUBMIT_LABEL} busy={busy} />
        </form>
      )}
    </div>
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
