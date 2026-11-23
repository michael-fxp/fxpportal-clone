"use client";
import { useState } from "react";
import { Alert, Button, Card, FormField, Input, Switch } from "@fxp/design-system";
import { BANK_CURRENCIES, BANK_FIELDS } from "@/lib/payment-plan";
import type { BankDetails } from "@/lib/payment-plan";
import type { PaymentSettings } from "@/server/payment-flow";

const blank = (): BankDetails => ({ accountName: "", bankName: "", accountNumber: "", routing: "", address: "" });

/**
 * Payment settings for funds reviewers (plan 0108, items 12, 13 and 17): the new-flow switch, the welcome video link (issue #179), the bank details per currency (EUR, USD, GBP, AUD,
 * CAD; an empty currency is not shown to players) and the FX rate per currency (units per 1 EUR), which each new offer locks when it is made (issue #180), and the Revolut tag on the
 * payment screen. Values are never logged. Saved with PUT /api/settings/payment.
 */
export function PaymentSettingsCard({ initial }: { initial: PaymentSettings }) {
  const [flow, setFlow] = useState(initial.flow);
  const [banks, setBanks] = useState<Record<string, BankDetails>>(() => Object.fromEntries(BANK_CURRENCIES.map(currency => [currency, { ...blank(), ...initial.banks[currency] }])));
  const [rates, setRates] = useState<Record<string, string>>(() => Object.fromEntries(BANK_CURRENCIES.filter(currency => currency !== "EUR").map(currency => [currency, initial.rates[currency] ?? ""])));
  const [revolutTag, setRevolutTag] = useState(initial.revolutTag);
  const [video, setVideo] = useState(initial.welcomeVideoUrl);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null), [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); setMessage(null);
    const filled = (details: BankDetails) => Object.values(details).some(value => value.trim());
    const body = {
      flow,
      banks: Object.fromEntries(BANK_CURRENCIES.map(currency => [currency, filled(banks[currency]) ? banks[currency] : null])),
      rates: Object.fromEntries(Object.entries(rates).map(([currency, value]) => [currency, value.trim() || null])),
      revolutTag: revolutTag.trim() || null,
      welcomeVideoUrl: video.trim() || null,
    };
    try {
      const response = await fetch("/api/settings/payment", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { error?: string };
      setMessage(response.ok ? { tone: "info", text: "Payment settings saved." } : { tone: "error", text: data.error || "The settings could not be saved." });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  return (
    <Card>
      <h2>Payment settings</h2>
      <p className="muted">The new payment flow, the FXP bank details per currency and the exchange rates used for the amount to transfer. Each new or reopened offer locks the rates set here.</p>
      <div className="approver-setting">
        <div><strong>New payment flow</strong><p className="muted">New registrations use the closer setup, the payment screen and Funds received. Registrations saved before stay on the old path.</p></div>
        <Switch label="New payment flow for new registrations" checked={flow} disabled={busy} onChange={setFlow} />
      </div>
      {BANK_CURRENCIES.map(currency => (
        <fieldset key={currency} className="fxp-stack">
          <legend><strong>{currency}</strong></legend>
          <div className="wizard-grid">
            {BANK_FIELDS.map(field => (
              <FormField key={field.key} label={field.label}>
                <Input name={`${currency}-${field.key}`} value={banks[currency][field.key]} maxLength={300} autoComplete="off"
                  onChange={event => setBanks(current => ({ ...current, [currency]: { ...current[currency], [field.key]: event.target.value } }))} />
              </FormField>
            ))}
            {currency !== "EUR" && (
              <FormField label={`Rate (${currency} per 1 EUR)`}>
                <Input name={`${currency}-rate`} inputMode="decimal" value={rates[currency]} placeholder="1.08" onChange={event => setRates(current => ({ ...current, [currency]: event.target.value }))} />
              </FormField>
            )}
          </div>
        </fieldset>
      ))}
      <FormField label="Welcome video link" help="The embed link of the welcome video (https). Players see it before and after payment; until it is set they see a placeholder.">
        <Input name="welcomeVideoUrl" type="url" value={video} maxLength={500} placeholder="https://player.vimeo.com/video/…" autoComplete="off" onChange={event => setVideo(event.target.value)} />
      </FormField>
      <FormField label="Revolut tag" help="Shown on the payment screen's Revolut card, with a copy button. Empty: @futxperform.">
        <Input name="revolutTag" value={revolutTag} maxLength={41} autoComplete="off" placeholder="@futxperform" onChange={event => setRevolutTag(event.target.value)} />
      </FormField>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      <Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save payment settings"}</Button>
    </Card>
  );
}
