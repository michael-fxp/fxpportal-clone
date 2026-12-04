"use client";
import { useState } from "react";
import { ActionStack, Alert, Button, Card, FormField, Input, MoneyInput, Switch } from "@fxp/design-system";
import { BANK_FIELDS, BANK_KEYS, EUR_SWIFT, INTERMEDIARY_FIELDS } from "@/lib/payment-plan";
import type { BankDetails, BankKey } from "@/lib/payment-plan";
import type { PaymentSettings } from "@/server/payment-flow";

const blank = (): BankDetails => ({ accountName: "", bankName: "", accountNumber: "", routing: "", address: "", intermediaryBank: "", intermediaryBic: "" });
/**
 * Issue #428: each block's title and fields. EUR is the SEPA account; "EUR (SWIFT, international)" is the optional second EUR account with the intermediary bank. The SWIFT
 * receiving bank's name and address are typed here like any other account (open question with Jaden), never fixed in the code.
 */
const BLOCKS: Record<string, { title: string; help?: string; fields: readonly { key: keyof BankDetails; label: string }[] }> = {
  EUR: { title: "EUR (SEPA)", help: "Players in the SEPA zone see this account first.", fields: BANK_FIELDS },
  [EUR_SWIFT]: { title: "EUR (SWIFT, international)", help: "Optional. Players outside the SEPA zone see this account first; with it, EUR shows both accounts as tabs. Needs the EUR (SEPA) account.", fields: [...BANK_FIELDS, ...INTERMEDIARY_FIELDS] },
};
const blockOf = (key: BankKey) => BLOCKS[key] ?? { title: key, fields: BANK_FIELDS };
/** The account as saved: no intermediary bank keys on a block without those fields, or when they are empty. */
function detailsOf(key: BankKey, details: BankDetails): BankDetails {
  const { intermediaryBank, intermediaryBic, ...rest } = details, swift = key === EUR_SWIFT;
  return { ...rest, ...(swift && intermediaryBank?.trim() ? { intermediaryBank } : {}), ...(swift && intermediaryBic?.trim() ? { intermediaryBic } : {}) };
}

/**
 * Payment settings for funds reviewers (plan 0108, items 12, 13 and 17): the new-flow switch, the welcome video link (issue #179), the first week video link (issue #227), the filming guide video (issue #228), the bank details per currency (the currencies FXP
 * can receive; an empty currency is not shown to players). Issue #428: an optional second EUR account (SWIFT, with the intermediary bank); no Revolut tag. Issue #175: there are no manual rates here; each offer locks the Airwallex rates
 * when it is made or reopened. Values are never logged. Saved with PUT /api/settings/payment.
 * Issue #344: Tolerance and Auto convert foreign payments, saved on their own; only the funds approver (`approver`) can edit them (the server refuses anyone else with 403).
 */
export function PaymentSettingsCard({ initial, approver = false }: { initial: PaymentSettings; approver?: boolean }) {
  const [tolerance, setTolerance] = useState((initial.toleranceMinor / 100).toFixed(2)), [autoConvert, setAutoConvert] = useState(initial.autoConvert);
  const [ruleMessage, setRuleMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null), [busy, setBusy] = useState(false);
  async function saveRules() {
    setBusy(true); setRuleMessage(null);
    try {
      const response = await fetch("/api/settings/payment", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ tolerance: tolerance.trim(), autoConvert }) });
      const data = await response.json().catch(() => ({})) as { error?: string; settings?: PaymentSettings };
      if (response.ok && data.settings) { setTolerance((data.settings.toleranceMinor / 100).toFixed(2)); setAutoConvert(data.settings.autoConvert); }
      setRuleMessage(response.ok ? { tone: "info", text: "Tolerance and conversion saved." } : { tone: "error", text: data.error || "The settings could not be saved." });
    } catch { setRuleMessage({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  const [flow, setFlow] = useState(initial.flow);
  const [banks, setBanks] = useState<Record<string, BankDetails>>(() => Object.fromEntries(BANK_KEYS.map(key => [key, { ...blank(), ...initial.banks[key] }])));
  const [video, setVideo] = useState(initial.welcomeVideoUrl), [firstWeek, setFirstWeek] = useState(initial.firstWeekVideoUrl), [guide, setGuide] = useState(initial.filmingGuideVideoUrl);
  async function save() {
    setBusy(true); setMessage(null);
    const filled = (details: BankDetails) => Object.values(details).some(value => value?.trim());
    const body = {
      flow,
      banks: Object.fromEntries(BANK_KEYS.map(key => [key, filled(detailsOf(key, banks[key])) ? detailsOf(key, banks[key]) : null])),
      welcomeVideoUrl: video.trim() || null,
      firstWeekVideoUrl: firstWeek.trim() || null,
      filmingGuideVideoUrl: guide.trim() || null,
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
      <p className="muted">The new payment flow and the FXP bank details per currency. The amount to transfer in each currency uses the Airwallex rates locked on the offer when it was made or reopened.</p>
      <div className="approver-setting">
        <div><strong>New payment flow</strong><p className="muted">New registrations use the closer setup, the payment screen and Funds received. Registrations saved before stay on the old path.</p></div>
        <Switch label="New payment flow for new registrations" checked={flow} disabled={busy} onChange={setFlow} />
      </div>
      {BANK_KEYS.map(key => {
        const block = blockOf(key);
        return (
          <fieldset key={key} className="fxp-stack">
            <legend><strong>{block.title}</strong></legend>
            {block.help && <p className="muted">{block.help}</p>}
            <div className="wizard-grid">
              {block.fields.map(field => (
                <FormField key={field.key} label={field.label}>
                  <Input name={`${key}-${field.key}`} value={banks[key][field.key] ?? ""} maxLength={300} autoComplete="off"
                    onChange={event => setBanks(current => ({ ...current, [key]: { ...current[key], [field.key]: event.target.value } }))} />
                </FormField>
              ))}
            </div>
          </fieldset>
        );
      })}
      <FormField label="Welcome video link" help="The embed link of the welcome video (https). Players see it before and after payment; until it is set they see a placeholder.">
        <Input name="welcomeVideoUrl" type="url" value={video} maxLength={500} placeholder="https://player.vimeo.com/video/…" autoComplete="off" onChange={event => setVideo(event.target.value)} />
      </FormField>
      <FormField label="First week video link" help="The embed link of the 'Your first week, from Jay' video (https). Paid players see it on Home; until it is set they see a placeholder.">
        <Input name="firstWeekVideoUrl" type="url" value={firstWeek} maxLength={500} placeholder="https://player.vimeo.com/video/…" autoComplete="off" onChange={event => setFirstWeek(event.target.value)} />
      </FormField>
      <FormField label="Filming guide video" help="The link of the filming guide video file (MP4 or WebM): https, or a path on the portal. With it, new players must watch the guide to the end and tick a box before they can add clips. Empty: clips stay open.">
        <Input name="filmingGuideVideoUrl" inputMode="url" value={guide} maxLength={500} placeholder="https://…/filming-guide.mp4" autoComplete="off" onChange={event => setGuide(event.target.value)} />
      </FormField>
      <ActionStack notice={message ? <Alert tone={message.tone}>{message.text}</Alert> : undefined}>
        <Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save payment settings"}</Button>
      </ActionStack>
      <section className="fxp-stack" aria-labelledby="payment-rules-title">
        <h3 id="payment-rules-title">Tolerance and conversion</h3>
        <p className="muted">{approver ? "Only you, as the funds approver, can change these." : "Only the funds approver can change these."}</p>
        <FormField label="Tolerance" help="A payment this far over or under the amount due counts as paid in full, by hand or from Airwallex. The difference is logged as FX variance. Default €15.00.">
          <MoneyInput name="tolerance" currency="EUR" value={tolerance} min={0} max={100} disabled={!approver || busy} onChange={setTolerance} />
        </FormField>
        <div className="approver-setting">
          <div><strong>Auto convert foreign payments</strong><p className="muted">Matched Airwallex deposits in another currency are converted to EUR by the portal. Keep this off until the live test passes.</p></div>
          <Switch label="Auto convert foreign payments" checked={autoConvert} disabled={!approver || busy} onChange={setAutoConvert} />
        </div>
        {approver && (
          <ActionStack notice={ruleMessage ? <Alert tone={ruleMessage.tone}>{ruleMessage.text}</Alert> : undefined}>
            <Button variant="secondary" disabled={busy} onClick={() => void saveRules()}>{busy ? "Saving…" : "Save tolerance and conversion"}</Button>
          </ActionStack>
        )}
      </section>
    </Card>
  );
}
