"use client";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { Alert, Checkbox, ConfirmationPanel, FormActions, UploadDropzone, useBusyAction } from "@fxp/design-system";
import { PAYMENT_LINK_INVALID } from "@/lib/payment-link-copy";
import { MAX_RECEIPT_BYTES, RECEIPT_ACCEPT, RECEIPT_HELP, RECEIPT_MESSAGES, RECEIPT_TYPE_LABEL, checkReceiptFile } from "@/lib/receipt";
import { PRIVACY_COPY, PRIVACY_URL } from "@/lib/privacy";

/**
 * The player's receipt form on /pay/<token> (plan 0067). The file is checked here with the same helper the server uses (type, size, first bytes), then sent with the consent tick.
 * A 410 means the link stopped working (used, replaced or expired): the form is replaced by the one generic message. The token is only in the request address, never shown or stored.
 * `bare` (plan 0088) drops the form's own card frame, for a page that puts the receipt, Pay now and this form in one card.
 */
export function PayForm({ token, replacing, bare = false }: { token: string; replacing: boolean; bare?: boolean }) {
  const [receipt, setReceipt] = useState<File | undefined>(), [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<{ receipt?: string; consent?: string }>({}), [formError, setFormError] = useState("");
  const [done, setDone] = useState(false), [dead, setDead] = useState(false);
  const action = useBusyAction(), sent = useRef(false);

  async function choose(files: File[]) {
    const file = files[0];
    setFormError("");
    const checked = file ? await checkReceiptFile(file) : undefined;
    setErrors(current => ({ ...current, receipt: checked && !checked.ok ? checked.message : undefined }));
    setReceipt(file && checked?.ok ? file : undefined);
  }

  // Issue #898: the file check is part of the send, so two fast presses send once. A receipt that went in uses the link up: a second request would answer 410.
  const send = () => action.run(async () => {
    if (sent.current) return;
    const problems: { receipt?: string; consent?: string } = {};
    if (!receipt) problems.receipt = RECEIPT_MESSAGES.missing;
    else { const checked = await checkReceiptFile(receipt); if (!checked.ok) problems.receipt = checked.message; }
    if (!consent) problems.consent = "Confirm the privacy agreement to send your receipt.";
    setErrors(problems);
    if (problems.receipt || problems.consent || !receipt) { setFormError("Some details need attention. Check the highlighted fields."); return; }
    setFormError("");
    const body = new FormData();
    body.set("receipt", receipt, receipt.name);
    body.set("consent", "true");
    let response: Response;
    try { response = await fetch(`/api/pay/${encodeURIComponent(token)}`, { method: "POST", body }); }
    catch { setFormError("We could not reach the server. Check your connection and try again."); return; }
    const data = await response.json().catch(() => ({})) as { ok?: boolean; error?: string; fields?: Record<string, string> };
    if (response.ok && data.ok) { sent.current = true; setDone(true); setReceipt(undefined); return; }
    if (response.status === 410) { setDead(true); return; }
    if (data.fields) setErrors(data.fields);
    setFormError(response.status === 429 ? "Too many attempts. Try again later." : data.error || "The receipt could not be sent. Try again.");
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    void send();
  }

  if (dead) return <Alert tone="error" title="Link no longer valid">{PAYMENT_LINK_INVALID}</Alert>;
  if (done) {
    return (
      <ConfirmationPanel bare={bare} status="Pending Approval" title="Receipt received" description="Thank you. The Fut x Perform team will check your payment and be in touch.">
        <p>This link has now been used. If the wrong file was sent, ask your closer to send you a new link.</p>
      </ConfirmationPanel>
    );
  }
  return (
    <form className={bare ? "pay-form" : "form-card"} noValidate onSubmit={submit} aria-label="Payment receipt">
      <h2 className="section-title">Upload your payment receipt</h2>
      {replacing && <Alert tone="info" title="Receipt already on file">The file you send now replaces it.</Alert>}
      <UploadDropzone id="receipt" label="Payment receipt *" accept={RECEIPT_ACCEPT} typeLabel={RECEIPT_TYPE_LABEL} maxFiles={1} maxBytes={MAX_RECEIPT_BYTES}
        prompt="Drag your receipt here, or choose a file" help="PDF, PNG, JPG or WebP · Up to 10 MB" value={receipt ? [receipt] : []} onChange={files => void choose(files)} error={errors.receipt} />
      <p className="field-help">{RECEIPT_HELP}</p>
      <div>
        <Checkbox name="consent" label="I agree to the privacy statement."
          description="FUTXPERFORM uses these details only to review your application and contact you, and shares them only with the FUTXPERFORM team. If you are under 18, a parent or guardian must be the one who agrees."
          checked={consent} aria-invalid={errors.consent ? true : undefined} onChange={event => { setConsent(event.target.checked); setErrors(current => ({ ...current, consent: undefined })); }} />
        {errors.consent && <p className="field-error" role="alert">{errors.consent}</p>}
        {/* Issue #279: the tick's policy. */}
        <p className="field-help"><a className="link" href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">{PRIVACY_COPY.policyLink}</a></p>
      </div>
      {formError && <p className="notice" role="alert">{formError}</p>}
      <FormActions submitLabel={action.busy ? "Sending…" : "Send receipt"} busy={action.busy} />
    </form>
  );
}
