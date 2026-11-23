"use client";
import { Checkbox, ChoiceGroup, DatePicker, Dropdown, FormField, FormSection, Input, MoneyInput, PhoneField, PriceWithSaving, localIsoDate } from "@fxp/design-system";
import { CLOSER_CARD_LINE, PACKAGES, PAYMENT_OPTIONS, defaultSplit, euro, pricing } from "@/lib/payment-plan";
import type { SetupAnswers } from "@/lib/payment-plan";
import { amountOk, normalizeAmount } from "@/lib/onboarding";
import { EXPIRY_PRESETS, OFFER_CURRENCIES, OFFER_END_TIME, PAYER_KINDS, VAT_OPTIONS, VAT_QUESTION, countryZone } from "@/lib/registration";
import { weekdayDate } from "@/lib/letter-fields";

export const SETUP_SECTION = { title: "Payment setup", description: "What was agreed on the call. The portal works out the standard price and the saving." } as const;
const minor = (text: string) => amountOk(text) ? Math.round(Number(normalizeAmount(text)) * 100) : undefined;

/**
 * The closer setup on the onboarding form (plan 0108, PDF fields): package, window(s), payment option, bank transfer price (the standard price and the saving are worked out and read only),
 * split amounts and the second due date (empty = the default: 28 days after the first funds). Issue #173: the offer currency (from the player's country, changeable), the expiry
 * presets (every offer ends at 23:59 in the player's country, no time zone field), the VAT question and the payer ("Player is paying" ticked by default; under 18 a parent pays).
 * The server recalculates every amount and the deadline.
 */
export function PaymentSetupSection({ setup, errors, onChange, minor: underEighteen = false }: { setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void; minor?: boolean }) {
  const bt = minor(setup.btPrice), price = bt ? pricing(bt) : undefined, split = bt ? defaultSplit(bt) : undefined;
  const err = (name: keyof SetupAnswers) => errors[name] ?? "";
  const zone = setup.country ? countryZone(setup.country) : "";
  const playerPays = setup.payerIsPlayer === "yes";
  const euroInput = (name: "btPrice" | "splitFirst" | "splitSecond", label: string, placeholder: string, help?: string) => (
    <FormField label={label} required={name === "btPrice"} error={err(name)} help={help}>
      <MoneyInput name={name} value={setup[name]} placeholder={placeholder} maxLength={16} currency="EUR" currencies={["EUR"]} onCurrencyChange={() => undefined} onChange={value => onChange({ [name]: value })} />
    </FormField>
  );
  const ends = setup.offerExpiresOn && zone ? `Ends ${weekdayDate(setup.offerExpiresOn)} at ${OFFER_END_TIME} in the player's time zone (${zone.replaceAll("_", " ")}).`
    : "Every offer ends at 23:59 in the player's country. Choose the country first.";
  return (
    <FormSection id="setup" {...SETUP_SECTION}>
      <div className="wizard-grid">
        <FormField label="Package" required error={err("package")}><Dropdown name="package" options={PACKAGES} placeholder="One Window or Two Window" value={setup.package} onChange={value => onChange({ package: value })} /></FormField>
        <FormField label="Window(s)" required error={err("windows")}><Input name="windows" value={setup.windows} maxLength={200} placeholder="As agreed on the call" onChange={event => onChange({ windows: event.target.value })} /></FormField>
        <FormField label="Payment option" required error={err("paymentOption")}><Dropdown name="paymentOption" options={PAYMENT_OPTIONS} value={setup.paymentOption} onChange={value => onChange({ paymentOption: value })} /></FormField>
        {euroInput("btPrice", "Bank transfer price", "2500")}
      </div>
      {price && <PriceWithSaving label="Standard price (worked out, cannot be changed)" price={euro(price.standardMinor)} saving={`Saving ${euro(price.savingMinor)} with the bank transfer price of ${euro(price.btMinor)}`} />}
      {setup.paymentOption === "split" && (
        <div className="wizard-grid">
          {euroInput("splitFirst", "First amount", split ? normalizeAmount(String(split.firstMinor / 100)) : "1250", "Empty: half the price. Amounts that are not 50/50 need admin approval.")}
          {euroInput("splitSecond", "Second amount", split ? normalizeAmount(String(split.secondMinor / 100)) : "1250", "The two amounts add up to the bank transfer price.")}
          <FormField label="Second due date" error={err("splitDueDate")} help="Empty: 28 days after the first funds arrive. Another date needs admin approval.">
            <DatePicker name="splitDueDate" value={setup.splitDueDate} min={localIsoDate()} placeholder="Default (28 days)" onChange={value => onChange({ splitDueDate: value })} />
          </FormField>
        </div>
      )}
      <div className="wizard-grid">
        <FormField label="Currency" required error={err("currency")} help="Starts from the player's country. Change it if the player asked.">
          <Dropdown name="currency" options={OFFER_CURRENCIES} placeholder="Choose a currency" value={setup.currency} onChange={value => onChange({ currency: value })} />
        </FormField>
      </div>
      <ChoiceGroup label="Offer expires" name="expiryPreset" required options={EXPIRY_PRESETS} value={setup.expiryPreset} error={err("expiryPreset") || (setup.expiryPreset !== "custom" ? err("offerExpiresOn") : "")}
        helper={ends} onChange={value => onChange({ expiryPreset: value })} />
      {setup.expiryPreset === "custom" && (
        <div className="wizard-grid">
          <FormField label="Offer expiry date" required error={err("offerExpiresOn") || err("offerExpiresTime")}>
            <DatePicker name="offerExpiresOn" value={setup.offerExpiresOn} min={localIsoDate()} placeholder="As agreed on the call" onChange={value => onChange({ offerExpiresOn: value })} />
          </FormField>
        </div>
      )}
      <ChoiceGroup label={VAT_QUESTION} name="euHome" required options={VAT_OPTIONS} value={setup.euHome} error={err("euHome")} helper="Stored for the VAT on the invoice." onChange={value => onChange({ euHome: value })} />
      <div>
        <Checkbox name="payerIsPlayer" label="Player is paying" description={underEighteen ? "The player is under 18, so a parent pays. Enter the parent's details." : "The payer's name, email and WhatsApp are the player's."}
          checked={playerPays} disabled={underEighteen} aria-invalid={err("payerIsPlayer") ? true : undefined}
          onChange={event => onChange(event.target.checked ? { payerIsPlayer: "yes", payerKind: "" } : { payerIsPlayer: "no", payerKind: setup.payerKind || "parent" })} />
        {err("payerIsPlayer") && <p className="field-error" role="alert">{err("payerIsPlayer")}</p>}
      </div>
      {!playerPays && (
        <div className="wizard-grid">
          <FormField label="Who pays" required error={err("payerKind")}>
            <Dropdown name="payerKind" options={underEighteen ? PAYER_KINDS.filter(kind => kind.value === "parent") : PAYER_KINDS} value={setup.payerKind} placeholder="Parent or someone else" onChange={value => onChange({ payerKind: value })} />
          </FormField>
          <FormField label={setup.payerKind === "parent" ? "Parent's name" : "Payer's name"} required error={err("payerName")}>
            <Input name="payerName" value={setup.payerName} maxLength={240} autoComplete="off" placeholder="Full name" onChange={event => onChange({ payerName: event.target.value })} />
          </FormField>
          <FormField label={setup.payerKind === "parent" ? "Parent's email" : "Payer's email"} required error={err("payerEmail")}>
            <Input name="payerEmail" type="email" value={setup.payerEmail} maxLength={254} autoComplete="off" placeholder="payer@example.com" onChange={event => onChange({ payerEmail: event.target.value })} />
          </FormField>
          <PhoneField id="payerWhatsapp" name="payerWhatsapp" label={setup.payerKind === "parent" ? "Parent's WhatsApp number" : "Payer's WhatsApp number"} required country={setup.payerPhoneCountry}
            value={setup.payerWhatsappNational} error={err("payerWhatsappNational")} onChange={({ country, national }) => onChange({ payerPhoneCountry: country, payerWhatsappNational: national })} />
        </div>
      )}
      <details className="field-help"><summary>If the player asks for another way to pay</summary><p>{CLOSER_CARD_LINE}</p></details>
    </FormSection>
  );
}
