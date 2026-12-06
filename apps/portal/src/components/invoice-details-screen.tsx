"use client";
import { useState } from "react";
import type { FormEvent } from "react";
import { ActionStack, Alert, Card, Checkbox, Dropdown, FormActions, FormField, Icon, Input } from "@fxp/design-system";
import { INVOICE_CONFIRM_TEXT, INVOICE_COUNTRY_HINT, INVOICE_TERMS_REQUIRED, INVOICE_TERMS_TEXT, invoiceScreenCopy } from "@/lib/invoice";
import type { InvoiceGhlField, InvoicePrefill } from "@/lib/invoice";
import { COUNTRIES, TERMS_PATH, TERMS_VERSION } from "@/lib/payment-plan";

type Fields = { legalName: string; street: string; city: string; postcode: string; country: string; email: string };

/**
 * The compulsory screen after the payment (issue #176): "Generate your Confirmed Payment Invoice". It replaces every page until it is sent: no skip, no close, no other way on.
 * The name and email come prefilled (decision Q14); the tick is always the player's own. After the save the page reloads into the work steps.
 * Issue #285: `invoicing` is the ZOHO_BOOKS_ENABLED switch, read on the server. Off, the screen still collects the details but says FXP will send the invoice (no "Generate").
 * Issue #442: `prefill.termsNeeded` (the payment matched before any proof, so the Terms of Service were never ticked) adds a required Terms of Service tick, never prefilled.
 * Issue #455 PR 4: the address (player payer) or the country (parent payer) can come from GHL; each such field shows "from application" until it is edited, and an unreadable
 * Parent Country of Residence leaves a note under Country.
 */
export function InvoiceDetailsScreen({ prefill, invoicing }: { prefill: InvoicePrefill; invoicing: boolean }) {
  const copy = invoiceScreenCopy(invoicing);
  const [fields, setFields] = useState<Fields>({ legalName: prefill.legalName, street: prefill.street ?? "", city: prefill.city ?? "", postcode: prefill.postcode ?? "", country: prefill.country, email: prefill.email });
  const [fromGhl, setFromGhl] = useState<readonly InvoiceGhlField[]>(prefill.filled ?? []);
  const source = (name: keyof Fields) => ((fromGhl as readonly string[]).includes(name) ? "from application" : undefined);
  const termsNeeded = prefill.termsNeeded === true, [terms, setTerms] = useState(false);
  const [confirm, setConfirm] = useState(false), [errors, setErrors] = useState<Record<string, string>>({}), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const set = (name: keyof Fields) => (value: string) => {
    setFields(current => ({ ...current, [name]: value })); setErrors(current => ({ ...current, [name]: "" })); setFromGhl(current => current.filter(field => field !== name));
  };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (termsNeeded && !terms) { setErrors(current => ({ ...current, terms: INVOICE_TERMS_REQUIRED })); setError(INVOICE_TERMS_REQUIRED); return; }
    if (!confirm) { setErrors(current => ({ ...current, confirm: "Tick the box to confirm your details." })); setError("Tick the box to confirm your details."); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/player/invoice-details", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...fields, confirm: true, ...(termsNeeded ? { terms: TERMS_VERSION } : {}) }) });
      if (response.ok) { location.reload(); return; }
      const body = await response.json().catch(() => ({})) as { error?: string; fields?: Record<string, string> };
      setErrors(body.fields ?? {}); setError(body.error || "Your details could not be saved. Try again.");
    } catch { setError("We could not reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  const text = (name: keyof Fields, label: string, autoComplete: string, type = "text") => (
    <FormField label={label} required error={errors[name] || undefined} source={source(name)}>
      <Input name={name} type={type} autoComplete={autoComplete} value={fields[name]} aria-invalid={errors[name] ? true : undefined} onChange={event => set(name)(event.target.value)} />
    </FormField>
  );
  return (
    <Card className="invoice-details">
      <form className="fxp-stack" noValidate onSubmit={submit} aria-label={copy.title}>
        <h2 className="section-title ds-display"><Icon name="receipt" size={22} /> {copy.title}</h2>
        <p className="muted">{copy.intro}</p>
        {text("legalName", "Full legal name", "name")}
        {text("street", "Street address", "street-address")}
        {text("city", "City", "address-level2")}
        {text("postcode", "Postcode", "postal-code")}
        <FormField label="Country" required error={errors.country || undefined} source={source("country")}>
          <Dropdown name="country" options={COUNTRIES} value={fields.country} onChange={set("country")} placeholder="Choose a country" aria-invalid={errors.country ? true : undefined} />
        </FormField>
        {prefill.countryHint && <Alert tone="warning" title={INVOICE_COUNTRY_HINT}>The parent&apos;s country of residence on file is not a country on the list. Check the country above.</Alert>}
        {text("email", "Invoice email", "email", "email")}
        <Checkbox name="confirm" label={INVOICE_CONFIRM_TEXT} checked={confirm} aria-invalid={errors.confirm ? true : undefined}
          onChange={event => { setConfirm(event.target.checked); setErrors(current => ({ ...current, confirm: "" })); }} />
        {termsNeeded && (
          <Checkbox name="terms" checked={terms} aria-invalid={errors.terms ? true : undefined}
            label={<>{INVOICE_TERMS_TEXT.slice(0, INVOICE_TERMS_TEXT.indexOf("Terms of Service"))}<a href={TERMS_PATH} target="_blank" rel="noopener noreferrer">Terms of Service</a>.</>}
            onChange={event => { setTerms(event.target.checked); setErrors(current => ({ ...current, terms: "" })); }} />
        )}
        <ActionStack notice={error ? <Alert tone="error" title="Not sent yet">{error}</Alert> : undefined}>
          <FormActions align="start" submitLabel={busy ? "Sending…" : copy.submit} busy={busy} submitIcon={busy ? undefined : "check-circle"} submitMotion="pop" />
        </ActionStack>
      </form>
    </Card>
  );
}
