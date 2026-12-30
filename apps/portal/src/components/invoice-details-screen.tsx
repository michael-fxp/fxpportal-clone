"use client";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ActionStack, Alert, Card, Checkbox, Dropdown, FormActions, FormField, Icon, Input, SourceTag, SummaryGrid, useBusyAction } from "@fxp/design-system";
import type { SummaryItem } from "@fxp/design-system";
import { INVOICE_CONFIRM_TEXT, INVOICE_COUNTRY_HINT, INVOICE_SOURCE_LABEL, INVOICE_SUMMARY_NOTE, INVOICE_TERMS_REQUIRED, INVOICE_TERMS_TEXT, invoiceComplete, invoiceScreenCopy } from "@/lib/invoice";
import type { InvoicePrefill, InvoiceSource } from "@/lib/invoice";
import { COUNTRIES, TERMS_PATH, TERMS_VERSION, countryName } from "@/lib/payment-plan";

type Fields = { legalName: string; street: string; city: string; postcode: string; country: string; email: string };

/**
 * The compulsory screen after the payment (issue #176): "Generate your Confirmed Payment Invoice". It replaces every page until it is sent: no skip, no close, no other way on.
 * The name and email come prefilled (decision Q14); the tick is always the player's own. After the save the page reloads into the work steps.
 * Issue #285: `invoicing` is the ZOHO_BOOKS_ENABLED switch, read on the server. Off, the screen still collects the details but says FXP will send the invoice (no "Generate").
 * Issue #442: `prefill.termsNeeded` (the payment matched before any proof, so the Terms of Service were never ticked) adds a required Terms of Service tick, never prefilled.
 * Issue #455 PR 4: the address (player payer) or the country (parent payer) can come from GHL; each such field shows "from application" until it is edited, and an unreadable
 * Parent Country of Residence leaves a note under Country.
 * Issue #686: the closer's Billing details fill first ("from your call"). When every field is filled and valid (`invoiceComplete`), the screen opens on a short summary with the same
 * ticks (never pre-ticked) and an Edit link that opens the full form with the same values. A field error from the server opens the form too.
 */
export function InvoiceDetailsScreen({ prefill, invoicing }: { prefill: InvoicePrefill; invoicing: boolean }) {
  const copy = invoiceScreenCopy(invoicing);
  const [fields, setFields] = useState<Fields>({ legalName: prefill.legalName, street: prefill.street ?? "", city: prefill.city ?? "", postcode: prefill.postcode ?? "", country: prefill.country, email: prefill.email });
  const [sources, setSources] = useState<Partial<Record<keyof Fields, InvoiceSource>>>(prefill.sources ?? {});
  const source = (name: keyof Fields) => { const from = sources[name]; return from ? INVOICE_SOURCE_LABEL[from] : undefined; };
  const [editing, setEditing] = useState(() => !invoiceComplete(prefill)), form = useRef<HTMLFormElement>(null), [focusForm, setFocusForm] = useState(false);
  useEffect(() => { if (focusForm) form.current?.querySelector<HTMLInputElement>("input[name='legalName']")?.focus(); }, [focusForm]);
  const edit = () => { setEditing(true); setFocusForm(true); };
  const termsNeeded = prefill.termsNeeded === true, [terms, setTerms] = useState(false);
  const [confirm, setConfirm] = useState(false), [errors, setErrors] = useState<Record<string, string>>({}), [error, setError] = useState("");
  const action = useBusyAction();
  const set = (name: keyof Fields) => (value: string) => {
    setFields(current => ({ ...current, [name]: value })); setErrors(current => ({ ...current, [name]: "" }));
    setSources(current => { const next = { ...current }; delete next[name]; return next; });
  };
  const send = () => action.run(async () => {
    if (termsNeeded && !terms) { setErrors(current => ({ ...current, terms: INVOICE_TERMS_REQUIRED })); setError(INVOICE_TERMS_REQUIRED); return; }
    if (!confirm) { setErrors(current => ({ ...current, confirm: "Tick the box to confirm your details." })); setError("Tick the box to confirm your details."); return; }
    setError("");
    try {
      const response = await fetch("/api/player/invoice-details", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...fields, confirm: true, ...(termsNeeded ? { terms: TERMS_VERSION } : {}) }) });
      if (response.ok) { location.reload(); return "leaving"; }
      const body = await response.json().catch(() => ({})) as { error?: string; fields?: Record<string, string> };
      setErrors(body.fields ?? {}); setError(body.error || "Your details could not be saved. Try again.");
      if (Object.keys(body.fields ?? {}).some(key => key !== "confirm" && key !== "terms")) setEditing(true);
    } catch { setError("We could not reach the server. Check your connection and try again."); }
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    void send();
  }
  const text = (name: keyof Fields, label: string, autoComplete: string, type = "text") => (
    <FormField label={label} required error={errors[name] || undefined} source={source(name)}>
      <Input name={name} type={type} autoComplete={autoComplete} value={fields[name]} aria-invalid={errors[name] ? true : undefined} onChange={event => set(name)(event.target.value)} />
    </FormField>
  );
  const labelled = (name: keyof Fields, label: string) => <>{label}{source(name) && <SourceTag>{source(name)}</SourceTag>}</>;
  const summary: SummaryItem[] = [
    { key: "legalName", label: labelled("legalName", "Full legal name"), value: fields.legalName },
    { key: "email", label: labelled("email", "Invoice email"), value: fields.email },
    { key: "street", label: labelled("street", "Street address"), value: fields.street },
    { key: "city", label: labelled("city", "City"), value: fields.city },
    { key: "postcode", label: labelled("postcode", "Postcode"), value: fields.postcode, figure: true },
    { key: "country", label: labelled("country", "Country"), value: countryName(fields.country) },
  ];
  return (
    <Card className="invoice-details">
      <form ref={form} className="fxp-stack" noValidate onSubmit={submit} aria-label={copy.title}>
        <h2 className="section-title ds-display"><Icon name="receipt" size={22} /> {copy.title}</h2>
        <p className="muted">{copy.intro}</p>
        {!editing && <>
          <p>{INVOICE_SUMMARY_NOTE}</p>
          <SummaryGrid items={summary} columns={2} aria-label="Your invoice details"
            footer={<button type="button" className="link" onClick={edit}><Icon name="edit" size={16} /> Edit</button>} />
        </>}
        {editing && <>
          {text("legalName", "Full legal name", "name")}
          {text("street", "Street address", "street-address")}
          {text("city", "City", "address-level2")}
          {text("postcode", "Postcode", "postal-code")}
          <FormField label="Country" required error={errors.country || undefined} source={source("country")}>
            <Dropdown name="country" options={COUNTRIES} value={fields.country} onChange={set("country")} placeholder="Choose a country" aria-invalid={errors.country ? true : undefined} />
          </FormField>
          {prefill.countryHint && <Alert tone="warning" title={INVOICE_COUNTRY_HINT}>The parent&apos;s country of residence on file is not a country on the list. Check the country above.</Alert>}
          {text("email", "Invoice email", "email", "email")}
        </>}
        <Checkbox name="confirm" label={INVOICE_CONFIRM_TEXT} checked={confirm} aria-invalid={errors.confirm ? true : undefined}
          onChange={event => { setConfirm(event.target.checked); setErrors(current => ({ ...current, confirm: "" })); }} />
        {termsNeeded && (
          <Checkbox name="terms" checked={terms} aria-invalid={errors.terms ? true : undefined}
            label={<>{INVOICE_TERMS_TEXT.slice(0, INVOICE_TERMS_TEXT.indexOf("Terms of Service"))}<a href={TERMS_PATH} target="_blank" rel="noopener noreferrer">Terms of Service</a>.</>}
            onChange={event => { setTerms(event.target.checked); setErrors(current => ({ ...current, terms: "" })); }} />
        )}
        <ActionStack notice={error ? <Alert tone="error" title="Not sent yet">{error}</Alert> : undefined}>
          <FormActions align="start" submitLabel={action.busy ? "Sending…" : copy.submit} busy={action.busy} submitIcon={action.busy ? undefined : "check-circle"} submitMotion="pop" />
        </ActionStack>
      </form>
    </Card>
  );
}
