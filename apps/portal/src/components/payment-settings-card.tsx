"use client";
import { useState } from "react";
import { ActionStack, Alert, AttachedTabPanel, Button, Card, FormField, Input, MoneyInput, SectionCard, Switch, ToneChip } from "@fxp/design-system";
import { BANK_FIELDS, BANK_KEYS, EUR_SWIFT, INTERMEDIARY_FIELDS } from "@/lib/payment-plan";
import type { BankDetails, BankKey } from "@/lib/payment-plan";
import { WELCOME_VIDEO_LINK_ERROR } from "@/lib/player-tasks";
import { welcomeLinkUrl } from "@/lib/video-link";
import type { PaymentSettings } from "@/server/payment-flow";
import { WelcomePlayer } from "./welcome-video";

const blank = (): BankDetails => ({ accountName: "", bankName: "", accountNumber: "", routing: "", address: "", intermediaryBank: "", intermediaryBic: "" });
const MONO_BANK_FIELDS = new Set<keyof BankDetails>(["accountNumber", "routing", "intermediaryBic"]);

/**
 * Issue #428: each block's title, short tab label, help copy and fields. EUR is the SEPA account; "EUR (SWIFT, international)" is the optional second EUR account with the
 * intermediary bank. The SWIFT receiving bank's name and address are typed here like any other account, never fixed in the code.
 */
const BLOCKS: Record<string, { tabLabel: string; title: string; help?: string; fields: readonly { key: keyof BankDetails; label: string }[] }> = {
  EUR: { tabLabel: "EUR (SEPA)", title: "EUR (SEPA)", help: "Players in the SEPA zone see this account first.", fields: BANK_FIELDS },
  [EUR_SWIFT]: { tabLabel: "EUR (SWIFT)", title: "EUR (SWIFT, international)", help: "Optional. Players outside the SEPA zone see this account first; with it, EUR shows both accounts as tabs. Needs the EUR (SEPA) account.", fields: [...BANK_FIELDS, ...INTERMEDIARY_FIELDS] },
};
const blockOf = (key: BankKey) => BLOCKS[key] ?? { tabLabel: key, title: key, fields: BANK_FIELDS };
export const bankTabLabel = (key: BankKey) => blockOf(key).tabLabel;

/** The account as saved: no intermediary bank keys on a block without those fields, or when they are empty. */
function detailsOf(key: BankKey, details: BankDetails): BankDetails {
  const { intermediaryBank, intermediaryBic, ...rest } = details, swift = key === EUR_SWIFT;
  return { ...rest, ...(swift && intermediaryBank?.trim() ? { intermediaryBank } : {}), ...(swift && intermediaryBic?.trim() ? { intermediaryBic } : {}) };
}

/** True when any stored field for this bank key has non-whitespace content (matches the save payload rule). */
export function isBankConfigured(key: BankKey, details: BankDetails | undefined): boolean {
  if (!details) return false;
  return Object.values(detailsOf(key, details)).some(value => typeof value === "string" && value.trim().length > 0);
}

/** Builds the single PUT /api/settings/payment payload covering every key in BANK_KEYS (including EUR:swift). */
export function paymentSavePayload(input: { flow: boolean; banks: Record<string, BankDetails>; video: string; firstWeek: string; guide: string }) {
  return {
    flow: input.flow,
    banks: Object.fromEntries(BANK_KEYS.map(key => [key, isBankConfigured(key, input.banks[key]) ? detailsOf(key, input.banks[key]) : null])),
    welcomeVideoUrl: input.video.trim() || null,
    firstWeekVideoUrl: input.firstWeek.trim() || null,
    filmingGuideVideoUrl: input.guide.trim() || null,
  };
}

/**
 * Payment settings for funds reviewers (plan 0108, items 12, 13 and 17): the new-flow switch, the welcome video link (issue #179), the first week video link (issue #227), the
 * filming guide video (issue #228), and the bank details per currency in an attached currency tablist (every key in BANK_KEYS saves together). Issue #428: optional second EUR
 * account (SWIFT, with the intermediary bank). Issue #175: no manual rates; each offer locks Airwallex rates when made or reopened. Values are never logged.
 * Issue #344: Tolerance and Auto convert foreign payments, saved on their own; editable by the funds approver (`approver`) only (server refuses anyone else with 403).
 */
export function PaymentSettingsCard({ initial, approver = false, sectionValue, initialBank = "EUR" }: {
  initial: PaymentSettings; approver?: boolean; sectionValue?: string; initialBank?: BankKey;
}) {
  const [tolerance, setTolerance] = useState((initial.tolerance.short_payment_tolerance_cap_minor / 100).toFixed(2)), [autoConvert, setAutoConvert] = useState(initial.autoConvert);
  const [ruleMessage, setRuleMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null), [busy, setBusy] = useState(false);
  const [activeBank, setActiveBank] = useState<BankKey>(initialBank);
  async function saveRules() {
    setBusy(true); setRuleMessage(null);
    try {
      const response = await fetch("/api/settings/payment", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ tolerance: tolerance.trim(), autoConvert }) });
      const data = await response.json().catch(() => ({})) as { error?: string; settings?: PaymentSettings };
      if (response.ok && data.settings) { setTolerance((data.settings.tolerance.short_payment_tolerance_cap_minor / 100).toFixed(2)); setAutoConvert(data.settings.autoConvert); }
      setRuleMessage(response.ok ? { tone: "info", text: "Tolerance and conversion saved." } : { tone: "error", text: data.error || "The settings could not be saved." });
    } catch { setRuleMessage({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  const [flow, setFlow] = useState(initial.flow);
  const [banks, setBanks] = useState<Record<string, BankDetails>>(() => Object.fromEntries(BANK_KEYS.map(key => [key, { ...blank(), ...initial.banks[key] }])));
  const [video, setVideo] = useState(initial.welcomeVideoUrl), [firstWeek, setFirstWeek] = useState(initial.firstWeekVideoUrl), [guide, setGuide] = useState(initial.filmingGuideVideoUrl);
  async function save() {
    setBusy(true); setMessage(null);
    const body = paymentSavePayload({ flow, banks, video, firstWeek, guide });
    try {
      const response = await fetch("/api/settings/payment", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { error?: string };
      setMessage(response.ok ? { tone: "info", text: "Payment settings saved." } : { tone: "error", text: data.error || "The settings could not be saved." });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }

  const videoPreview = welcomeLinkUrl(video, initial.welcomeVideoUrl);
  const tabs = BANK_KEYS.map(key => {
    const configured = isBankConfigured(key, banks[key]);
    return { value: key, label: bankTabLabel(key), indicated: configured, indicatorLabel: configured ? "configured" : undefined };
  });
  const activeBlock = blockOf(activeBank);
  const activeConfigured = isBankConfigured(activeBank, banks[activeBank]);

  const body = (
    <div className="settings-payment">
      <div className="settings-inline-row settings-inline-row--divided">
        <div className="settings-inline-row__text">
          <strong className="settings-inline-row__label">New payment flow</strong>
          <p className="muted">New registrations use the closer setup, the payment screen and Funds received. Registrations saved before stay on the old path.</p>
        </div>
        <Switch label="New payment flow for new registrations" checked={flow} disabled={busy} onChange={setFlow} />
      </div>

      <AttachedTabPanel
        id="payment-bank-tabs"
        label="Bank account currency"
        tabs={tabs}
        active={activeBank}
        onChange={value => setActiveBank(value as BankKey)}
        mono
      >
        <div className="settings-bank-head">
          <div className="settings-bank-head__text">
            <h3>Bank account details</h3>
            <p className="muted">
              {activeBlock.help
                ? `${activeBlock.title} — ${activeBlock.help}`
                : `${activeBlock.title} — Select a currency to edit receiving bank details.`}
            </p>
          </div>
          <ToneChip tone={activeConfigured ? "success" : "neutral"}>{activeConfigured ? "Configured" : "Not configured"}</ToneChip>
        </div>

        <div className="settings-bank-fields">
          {activeBlock.fields.map(field => (
            <FormField key={`${activeBank}-${field.key}`} label={field.label} className={field.key === "address" ? "settings-bank-fields__wide" : undefined}>
              <Input
                name={`${activeBank}-${field.key}`}
                className={MONO_BANK_FIELDS.has(field.key) ? "fxp-figure" : undefined}
                value={banks[activeBank][field.key] ?? ""}
                maxLength={300}
                autoComplete="off"
                onChange={event => setBanks(current => ({ ...current, [activeBank]: { ...current[activeBank], [field.key]: event.target.value } }))}
              />
            </FormField>
          ))}
        </div>
      </AttachedTabPanel>

      <div className="settings-video-links">
        <FormField label="Welcome video link" help="A YouTube or Vimeo video link. Every player's Home shows the video until they close it. Without a link, no Home shows it." error={video.trim() && !videoPreview ? WELCOME_VIDEO_LINK_ERROR : undefined}>
          <Input name="welcomeVideoUrl" className="fxp-figure" type="url" value={video} maxLength={500} placeholder="https://www.youtube.com/watch?v=…" autoComplete="off" onChange={event => setVideo(event.target.value)} />
        </FormField>
        {videoPreview && <div style={{ maxWidth: 480 }}><WelcomePlayer url={videoPreview} /></div>}
        <FormField label="First week video link" help="The embed link of the 'Your first week, from Jay' video (https). Paid players see it on Home; until it is set they see a placeholder.">
          <Input name="firstWeekVideoUrl" className="fxp-figure" type="url" value={firstWeek} maxLength={500} placeholder="https://player.vimeo.com/video/…" autoComplete="off" onChange={event => setFirstWeek(event.target.value)} />
        </FormField>
        <FormField label="Filming guide video" help="The link of the filming guide video file (MP4 or WebM): https, or a path on the portal. With it, new players must watch the guide to the end and tick a box before they can add photos or clips. Empty: the form has no lock.">
          <Input name="filmingGuideVideoUrl" className="fxp-figure" inputMode="url" value={guide} maxLength={500} placeholder="https://…/filming-guide.mp4" autoComplete="off" onChange={event => setGuide(event.target.value)} />
        </FormField>
        <ActionStack notice={message ? <Alert tone={message.tone}>{message.text}</Alert> : undefined}>
          <Button variant="primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save payment settings"}</Button>
        </ActionStack>
      </div>

      <section className="settings-subsection" aria-labelledby="payment-rules-title">
        <div className="settings-subsection__head">
          <h3 id="payment-rules-title">Tolerance and conversion</h3>
          <p className="muted">{approver ? "Only you, as the funds approver, can change these." : "Only the funds approver can change these."}</p>
        </div>
        <FormField label="Tolerance cap" help="A payment short by up to the tolerance percent of the amount due, and by no more than this cap, counts as paid in full, by hand or from Airwallex. The shortfall is written off on the payment. Default €15.00.">
          <MoneyInput name="tolerance" currency="EUR" value={tolerance} min={0} max={100} disabled={!approver || busy} onChange={setTolerance} />
        </FormField>
        <div className="settings-inline-row">
          <div className="settings-inline-row__text">
            <strong className="settings-inline-row__label">Auto convert foreign payments</strong>
            <p className="muted">Matched Airwallex deposits in another currency are converted to EUR by the portal. Keep this off until the live test passes.</p>
          </div>
          <Switch label="Auto convert foreign payments" checked={autoConvert} disabled={!approver || busy} onChange={setAutoConvert} />
        </div>
        {approver && (
          <ActionStack notice={ruleMessage ? <Alert tone={ruleMessage.tone}>{ruleMessage.text}</Alert> : undefined}>
            <Button variant="secondary" disabled={busy} onClick={() => void saveRules()}>{busy ? "Saving…" : "Save tolerance and conversion"}</Button>
          </ActionStack>
        )}
      </section>
    </div>
  );

  if (sectionValue) {
    return (
      <SectionCard
        id="settings-payment"
        value={sectionValue}
        title="Payment settings"
        description="Payment flow and FXP bank details per currency (locked to offer Airwallex rates)."
      >
        {body}
      </SectionCard>
    );
  }

  return (
    <Card>
      <h2>Payment settings</h2>
      <p className="muted">Payment flow and FXP bank details per currency (locked to offer Airwallex rates).</p>
      {body}
    </Card>
  );
}
