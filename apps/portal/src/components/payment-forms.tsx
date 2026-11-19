"use client";
import { useState } from "react";
import type { FormEvent } from "react";
import { ActionStack, Alert, Button, Checkbox, FormActions, UploadDropzone } from "@fxp/design-system";
import { MAX_RECEIPT_BYTES, RECEIPT_ACCEPT, RECEIPT_MESSAGES, RECEIPT_TYPE_LABEL, checkReceiptFile } from "@/lib/receipt";
import { TERMS_ACCEPT_LABEL, TERMS_VERSION } from "@/lib/payment-plan";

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
      <ActionStack notice={error ? <Alert tone="error" title="Not accepted yet">{error}</Alert> : undefined}>
        <FormActions align="start" submitLabel={busy ? "Saving…" : "Accept and continue"} busy={busy} />
      </ActionStack>
    </form>
  );
}

/** The proof upload (plan 0108). The file is checked here with the server's own rules; an invalid file is refused with a message and nothing changes (item 22). */
export function ProofForm({ submitLabel = "Upload proof of payment", title = "Upload proof of payment" }: { submitLabel?: string; title?: string | null } = {}) {
  const [file, setFile] = useState<File | undefined>(), [error, setError] = useState(""), [sendError, setSendError] = useState(""), [busy, setBusy] = useState(false);
  async function choose(files: File[]) {
    const next = files[0], checked = next ? await checkReceiptFile(next) : undefined;
    setError(checked && !checked.ok ? checked.message : ""); setSendError("");
    setFile(next && checked?.ok ? next : undefined);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!file) { setSendError(RECEIPT_MESSAGES.missing.replace("payment receipt", "proof of payment")); return; }
    setBusy(true); setSendError("");
    try {
      const body = new FormData();
      body.set("proof", file, file.name);
      const response = await fetch("/api/player/payment/proof", { method: "POST", body });
      if (response.ok) { location.reload(); return; }
      setSendError(((await response.json().catch(() => ({}))) as { error?: string }).error || "Your proof could not be sent. Try again.");
    } catch { setSendError("We could not reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  return (
    <form className="pay-form" noValidate onSubmit={submit} aria-label="Proof of payment">
      {title && <h2 className="section-title">{title}</h2>}
      <UploadDropzone id="proof" label="Proof of payment *" accept={RECEIPT_ACCEPT} typeLabel={RECEIPT_TYPE_LABEL} maxFiles={1} maxBytes={MAX_RECEIPT_BYTES}
        prompt="Drag your proof of payment here, or choose a file" help="PDF, PNG, JPG or WebP · Up to 10 MB" value={file ? [file] : []} onChange={files => void choose(files)} error={error} />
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
