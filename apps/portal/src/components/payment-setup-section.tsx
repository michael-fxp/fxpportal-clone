"use client";
import { DatePicker, Dropdown, FormField, FormSection, Input, MoneyInput, PhoneField, PriceWithSaving, localIsoDate } from "@fxp/design-system";
import { COUNTRIES, CLOSER_CARD_LINE, PACKAGES, PAYMENT_OPTIONS, defaultSplit, euro, pricing, settlementCurrency } from "@/lib/payment-plan";
import type { SetupAnswers } from "@/lib/payment-plan";
import { amountOk, normalizeAmount } from "@/lib/onboarding";
import { OfferTimeFields } from "./letter-setup-section";

export const SETUP_SECTION = { title: "Payment setup", description: "What was agreed on the call. The portal works out the standard price and the saving." } as const;
const minor = (text: string) => amountOk(text) ? Math.round(Number(normalizeAmount(text)) * 100) : undefined;

/**
 * The closer setup on the onboarding form (plan 0108, PDF fields): package, window(s), payment option, bank transfer price (the standard price and the saving are worked out and read only),
 * split amounts and the second due date (empty = the default: 28 days after the first funds), offer expiry (date, time and the player's time zone, issue #152), the player's country
 * and the payer. The server recalculates every amount.
 */
export function PaymentSetupSection({ setup, errors, onChange }: { setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void }) {
  const bt = minor(setup.btPrice), price = bt ? pricing(bt) : undefined, split = bt ? defaultSplit(bt) : undefined;
  const err = (name: keyof SetupAnswers) => errors[name] ?? "";
  const euroInput = (name: "btPrice" | "splitFirst" | "splitSecond", label: string, placeholder: string, help?: string) => (
    <FormField label={label} required={name === "btPrice"} error={err(name)} help={help}>
      <MoneyInput name={name} value={setup[name]} placeholder={placeholder} maxLength={16} currency="EUR" currencies={["EUR"]} onCurrencyChange={() => undefined} onChange={value => onChange({ [name]: value })} />
    </FormField>
  );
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
        <FormField label="Offer expiry date" required error={err("offerExpiresOn")}><DatePicker name="offerExpiresOn" value={setup.offerExpiresOn} min={localIsoDate()} placeholder="As agreed on the call" onChange={value => onChange({ offerExpiresOn: value })} /></FormField>
        <OfferTimeFields setup={setup} errors={errors} onChange={onChange} />
        <FormField label="Player's country" required error={err("country")} help={setup.country ? `Settlement currency: ${settlementCurrency(setup.country)}` : undefined}>
          <Dropdown name="country" options={COUNTRIES} placeholder="Choose a country" value={setup.country} onChange={value => onChange({ country: value })} />
        </FormField>
        <FormField label="Payer's name" required error={err("payerName")}><Input name="payerName" value={setup.payerName} maxLength={240} placeholder="Player or parent" onChange={event => onChange({ payerName: event.target.value })} /></FormField>
        <FormField label="Payer's email" required error={err("payerEmail")}><Input name="payerEmail" type="email" value={setup.payerEmail} maxLength={254} placeholder="payer@example.com" onChange={event => onChange({ payerEmail: event.target.value })} /></FormField>
        <PhoneField id="payerWhatsapp" name="payerWhatsapp" label="Payer's WhatsApp number" required country={setup.payerPhoneCountry} value={setup.payerWhatsappNational} error={err("payerWhatsappNational")}
          onChange={({ country, national }) => onChange({ payerPhoneCountry: country, payerWhatsappNational: national })} />
      </div>
      <details className="field-help"><summary>If the player asks for another way to pay</summary><p>{CLOSER_CARD_LINE}</p></details>
    </FormSection>
  );
}
