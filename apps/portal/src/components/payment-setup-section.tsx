"use client";
import { useRef } from "react";
import { ActionRow, Alert, Button, Checkbox, ChoiceGroup, DatePicker, Dropdown, FieldGrid, FormDisclosure, FormField, FormSection, Input, MoneyInput, PhoneField, SourceTag, SummaryGrid, ToneChip, localIsoDate } from "@fxp/design-system";
import type { SummaryItem } from "@fxp/design-system";
import { EditModal, NO_MODAL } from "./edit-modal";
import type { ModalControl } from "./edit-modal";
import { PriceDetails, minorOf } from "./payment-price-details";
import type { PriceFieldAnswers } from "./payment-price-details";
import { BILLING_COUNTRY_OPTIONS, BILLING_KEYS, CLOSER_CARD_LINE, PAYMENT_OPTIONS, euro } from "@/lib/payment-plan";
import { ADDRESS_LIMITS } from "@/lib/billing";
import type { SetupAnswers } from "@/lib/payment-plan";
import { parseInstalments, programsIn, rowPriceLabel, rowsFor } from "@/lib/price-book";
import type { PriceRow } from "@/lib/price-book";
import { normalizeAmount } from "@/lib/onboarding";
import { sectionErrorCount } from "@/lib/onboarding-sections";
import { EXPIRY_PRESETS, OFFER_CURRENCIES, OFFER_END_TIME, PAYER_KINDS, VAT_OPTIONS, VAT_QUESTION, countryZone } from "@/lib/registration";
import { weekdayDate } from "@/lib/letter-fields";

export const SETUP_SECTION = { title: "Payment setup", description: "Program, price list, onboarding deadline and payer details." } as const;
export type { PriceFieldAnswers } from "./payment-price-details";

/**
 * The closer setup on the onboarding form (plan 0108, PDF fields). Issue #174: program and price show only the closer's Price Book rows; the payment option is
 * Full (the full price), Split (the row's two payments) or Custom (the closer enters every amount and date). A separate "Custom amount" overrides the full price; with Split the
 * closer then edits both instalments. Any override, and every Custom plan, waits for approval before the letter goes. There is no standard price or saving line.
 * Split: the player picks the second due date in the portal (issue #186). Issue #173: the offer currency, the expiry presets, the VAT question and the payer. Issue #223: the expiry
 * is the "Onboard by" date agreed on the call (the presets stay as quick picks), and the windows come from the Pathway section.
 * Issue #705: the program, the payment option, "Onboard by" and the EU question are segmented controls; the Custom amount and the onboard-by date sit in the Custom amount & deadline
 * modal, and the payer's details in the Edit payer modal (the page shows their summary). The server resolves the row against the signed-in closer's list and recalculates every amount and the deadline.
 * Issue #686: the optional Billing details, collapsed under the payer (`BillingDetailsFields`).
 */
export function PaymentSetupSection({ setup, errors, onChange, minor: underEighteen = false, book = [], payerSource, parentHints, billingHint = "", modal = NO_MODAL }: {
  setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void; minor?: boolean; book?: readonly PriceRow[];
  /** Issue #455 PR 2: the source label of a payer field filled from the lead's parent ("from application"), gone once the closer edits it. */ payerSource?: (key: "payerName" | "payerEmail" | "payerWhatsappNational") => string | undefined;
  /** Issue #455 PR 2: the lead's Parent Email or Parent Phone Number as GHL has it when it failed the rules: shown to the closer, never filled or saved. */ parentHints?: { email: readonly string[]; phone: readonly string[] };
  /** Issue #705: the Custom amount & deadline and Edit payer details modals (the form opens them, also for an error in one of their fields). */ modal?: ModalControl;
  /** Issue #686: the lead's GHL address on one line, shown in Billing details as a hint (never filled). */ billingHint?: string;
}) {
  const err = (name: keyof SetupAnswers) => errors[name] ?? "";
  const zone = setup.country ? countryZone(setup.country) : "";
  const playerPays = setup.payerIsPlayer === "yes", customDate = setup.expiryPreset === "custom";
  const ends = setup.offerExpiresOn && zone ? `Ends ${weekdayDate(setup.offerExpiresOn)} at ${OFFER_END_TIME} in the player's time zone (${zone.replaceAll("_", " ")}).`
    : "Every offer ends at 23:59 in the player's country. Choose the country first.";
  const row = book.find(item => item.id === setup.priceRowId && !item.archived), custom = minorOf(setup.customAmount);
  const payerWord = setup.payerKind === "parent" ? "Parent's" : "Payer's";
  // The payer row: ticked, the player pays; unticked, the summary of who does. Edit payer opens the modal, and while the player is paying it first unticks the box (Cancel puts it back).
  const editPayer = () => {
    if (playerPays) onChange({ payerIsPlayer: "no", payerKind: setup.payerKind || "parent" });
    modal.onEdit("payer");
  };
  const tagged = (key: "payerName" | "payerEmail" | "payerWhatsappNational", label: string) => <>{label}{payerSource?.(key) && <SourceTag>{payerSource(key)}</SourceTag>}</>;
  const payer: SummaryItem[] = [
    { key: "payerKind", label: "Who pays", value: PAYER_KINDS.find(kind => kind.value === setup.payerKind)?.label ?? "", error: err("payerKind") },
    { key: "payerName", label: tagged("payerName", `${payerWord} name`), value: setup.payerName, error: err("payerName") },
    { key: "payerEmail", label: tagged("payerEmail", `${payerWord} email`), value: setup.payerEmail, error: err("payerEmail") },
    { key: "payerWhatsapp", label: tagged("payerWhatsappNational", `${payerWord} WhatsApp number`), value: setup.payerWhatsappNational.trim() ? `${setup.payerPhoneCountry.toUpperCase()} ${setup.payerWhatsappNational.trim()}` : "", figure: true, error: err("payerWhatsappNational") },
  ];
  // The custom amount and the custom onboard-by date show here only when set (or when they have an error), so the page does not carry empty rows for options most registrations skip.
  const overrides: SummaryItem[] = [
    ...(setup.customAmount.trim() || err("customAmount") ? [{ key: "customAmount", label: "Custom amount", value: custom !== undefined ? euro(custom) : setup.customAmount, figure: true, error: err("customAmount") }] : []),
    ...(customDate ? [{ key: "offerExpiresOn", label: "Onboard-by date", value: setup.offerExpiresOn ? weekdayDate(setup.offerExpiresOn) : "", error: err("offerExpiresOn") || err("offerExpiresTime") }] : []),
  ];
  const programs = programsIn(book);
  const edit = <Button type="button" variant="secondary" size="small" icon="edit" onClick={() => modal.onEdit("custom")}>Edit custom amount</Button>;
  return (
    <FormSection id="setup" {...SETUP_SECTION} card tag={<ToneChip tone="warning">Required</ToneChip>} action={edit} errorCount={sectionErrorCount(errors, "payment")}>
      <FieldGrid columns={3}>
        {programs.length > 0
          ? <ChoiceGroup variant="segmented" fill label="Program" name="package" required options={programs} value={setup.package} error={err("package")}
            onChange={value => onChange({ package: value, priceRowId: rowsFor(book, value).length === 1 ? rowsFor(book, value)[0].id : "" })} />
          : <FormField label="Program" required error={err("package")}><Dropdown name="package" options={programs} placeholder="No price list assigned" value={setup.package} disabled onChange={() => undefined} /></FormField>}
        <FormField label="Price" required error={err("priceRowId")} help={row ? `Price list: ${row.listName}` : undefined}>
          <Dropdown name="priceRowId" options={rowsFor(book, setup.package).map(item => ({ value: item.id, label: rowPriceLabel(item) }))} placeholder="Choose a price" value={setup.priceRowId}
            disabled={!setup.package} onChange={value => onChange({ priceRowId: value })} />
        </FormField>
        <ChoiceGroup variant="segmented" fill label="Payment option" name="paymentOption" required options={PAYMENT_OPTIONS} value={setup.paymentOption} error={err("paymentOption")}
          onChange={value => onChange(value === "custom" && !parseCustom(setup) ? { paymentOption: value, instalments: JSON.stringify([{ amount: "", dueOn: "" }, { amount: "", dueOn: "" }]) } : { paymentOption: value })} />
      </FieldGrid>
      <PriceDetails setup={setup} errors={errors} onChange={onChange} book={book} />
      {overrides.length > 0 && (
        <SummaryGrid items={overrides} columns={2} aria-label="Custom amount and deadline"
          footer={<span className="field-help">{setup.customAmount.trim() ? "A custom amount needs approval before the letter goes. " : ""}<button type="button" className="link" onClick={() => modal.onEdit("custom")}>Edit custom amount</button></span>} />
      )}
      <div className="wizard-grid">
        <ChoiceGroup variant="segmented" fill label="Onboard by" name="expiryPreset" required options={EXPIRY_PRESETS} value={setup.expiryPreset} error={err("expiryPreset") || (!customDate ? err("offerExpiresOn") : "")}
          helper={ends} onChange={value => { onChange({ expiryPreset: value }); if (value === "custom") modal.onEdit("custom"); }} />
        <ChoiceGroup variant="segmented" fill label={VAT_QUESTION} name="euHome" required options={VAT_OPTIONS} value={setup.euHome} error={err("euHome")} helper="Stored for the VAT on the invoice." onChange={value => onChange({ euHome: value })} />
      </div>
      <div className="wizard-grid">
        <FormField label="Currency" required error={err("currency")} help="Starts from the player's country. Change it if the player asked.">
          <Dropdown name="currency" options={OFFER_CURRENCIES} placeholder="Choose a currency" value={setup.currency} onChange={value => onChange({ currency: value })} />
        </FormField>
        <div className="wizard-field">
          <ActionRow action={<Button type="button" variant="secondary" size="small" icon="user-plus" onClick={editPayer}>Edit payer</Button>}>
            <Checkbox name="payerIsPlayer" label="Player is paying" description={underEighteen ? "The player is under 18, so a parent pays. Enter the parent's details." : "The payer's name, email and WhatsApp are the player's."}
              checked={playerPays} disabled={underEighteen} aria-invalid={err("payerIsPlayer") ? true : undefined}
              onChange={event => onChange(event.target.checked ? { payerIsPlayer: "yes", payerKind: "" } : { payerIsPlayer: "no", payerKind: setup.payerKind || "parent" })} />
          </ActionRow>
          {err("payerIsPlayer") && <p className="field-error" role="alert">{err("payerIsPlayer")}</p>}
        </div>
      </div>
      {!playerPays && <SummaryGrid items={payer} columns={4} aria-label="Payer details" />}
      {!playerPays && setup.payerKind === "parent" && parentHints?.email.length && !setup.payerEmail ? (
        <Alert tone="warning" title="Unrecognised: check the parent's email">The application said: {parentHints.email.join(", ")}. It is not a valid email address, so it was not filled.</Alert>
      ) : null}
      {!playerPays && setup.payerKind === "parent" && parentHints?.phone.length && !setup.payerWhatsappNational ? (
        <Alert tone="warning" title="Unrecognised: check the parent's WhatsApp">The application said: {parentHints.phone.join(", ")}. It has no country code, so it was not filled.</Alert>
      ) : null}
      <BillingDetailsFields setup={setup} errors={errors} onChange={onChange} hint={billingHint} />
      {/* Issue #371: the mockup's Revolut and split bank transfer switches wait on a decision (open question 1); until then the panel holds the closer line. */}
      <FormDisclosure summary="Alternative payment methods (if the player asks for another way to pay)"><p>{CLOSER_CARD_LINE}</p></FormDisclosure>
      <EditModal id="custom" control={modal} size="md" description="An optional amount that replaces the full price, and an onboard-by date of your own.">
        <FormField label="Custom amount" error={err("customAmount")} help="Optional. Overrides the full price. Needs approval before the letter goes.">
          <MoneyInput name="customAmount" value={setup.customAmount} placeholder={row ? normalizeAmount(String(row.fullMinor / 100)) : ""} maxLength={16} currency="EUR" currencies={["EUR"]} onCurrencyChange={() => undefined} onChange={value => onChange({ customAmount: value })} />
        </FormField>
        <FormField label="Onboard-by date" required={customDate} error={err("offerExpiresOn") || err("offerExpiresTime")} help={customDate ? ends : "Choosing a date sets Onboard by to Custom date."}>
          <DatePicker name="offerExpiresOn" value={setup.offerExpiresOn} min={localIsoDate()} placeholder="Date agreed on the call" onChange={value => onChange({ offerExpiresOn: value, expiryPreset: "custom" })} />
        </FormField>
      </EditModal>
      <EditModal id="payer" control={modal} size="md" description="Who pays the offer, when it is not the player.">
        <ChoiceGroup variant="segmented" fill label="Who pays" name="payerKind" required options={underEighteen ? PAYER_KINDS.filter(kind => kind.value === "parent") : PAYER_KINDS} value={setup.payerKind} error={err("payerKind")}
          onChange={value => onChange({ payerKind: value })} />
        <div className="wizard-grid">
          <FormField label={`${payerWord} name`} required error={err("payerName")} source={payerSource?.("payerName")}>
            <Input name="payerName" value={setup.payerName} maxLength={240} autoComplete="off" placeholder="Full name" onChange={event => onChange({ payerName: event.target.value })} />
          </FormField>
          <FormField label={`${payerWord} email`} required error={err("payerEmail")} source={payerSource?.("payerEmail")}>
            <Input name="payerEmail" type="email" value={setup.payerEmail} maxLength={254} autoComplete="off" placeholder="payer@example.com" onChange={event => onChange({ payerEmail: event.target.value })} />
          </FormField>
          <PhoneField id="payerWhatsapp" name="payerWhatsapp" className="wide" label={`${payerWord} WhatsApp number`} required country={setup.payerPhoneCountry}
            value={setup.payerWhatsappNational} error={err("payerWhatsappNational")} source={payerSource?.("payerWhatsappNational")}
            onChange={({ country, national }) => onChange({ payerPhoneCountry: country, payerWhatsappNational: national })} />
        </div>
      </EditModal>
    </FormSection>
  );
}

/** Issue #686: the Billing details section's summary line. */
export const BILLING_SUMMARY = "Billing details (optional, if the payer gives an address on the call)";

/**
 * Issue #686: the payer's address, when the payer gives it on the call. Never required, collapsed so the call stays short; the invoice details screen fills from it first and the payer
 * confirms it there. It opens by itself once it holds a value or an error (and stays open), so a save error in it is seen.
 */
function BillingDetailsFields({ setup, errors, onChange, hint }: { setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void; hint: string }) {
  const keys = Object.values(BILLING_KEYS), opened = useRef(false);
  opened.current ||= keys.some(key => setup[key] || errors[key]);
  const field = (key: "street" | "city" | "postcode", label: string, autoComplete: string) => (
    <FormField label={label} error={errors[BILLING_KEYS[key]] || undefined}>
      <Input name={BILLING_KEYS[key]} value={setup[BILLING_KEYS[key]]} maxLength={ADDRESS_LIMITS[key]} autoComplete={autoComplete} aria-invalid={errors[BILLING_KEYS[key]] ? true : undefined}
        onChange={event => onChange({ [BILLING_KEYS[key]]: event.target.value })} />
    </FormField>
  );
  return (
    <FormDisclosure summary={BILLING_SUMMARY} defaultOpen={opened.current}>
      <div className="fxp-stack">
        <p className="field-help">The payer sees this address on the invoice details screen after paying, and confirms or changes it there. Leave it empty if you do not know it.</p>
        {hint && <p className="field-help">The application has this address: {hint}. Check it with the payer.</p>}
        <div className="wizard-grid">
          {field("street", "Street address", "off")}
          {field("city", "City", "off")}
          {field("postcode", "Postcode", "off")}
          <FormField label="Country" error={errors.billingCountry || undefined}>
            <Dropdown name="billingCountry" options={BILLING_COUNTRY_OPTIONS} value={setup.billingCountry} placeholder="Choose a country" aria-invalid={errors.billingCountry ? true : undefined}
              onChange={value => onChange({ billingCountry: value })} />
          </FormField>
        </div>
      </div>
    </FormDisclosure>
  );
}

const parseCustom = (setup: Pick<SetupAnswers, "instalments">) => parseInstalments(setup.instalments).length > 0;

/**
 * The program, the price, the payment option, the custom amount, the split amounts and a Custom plan's instalments, as dropdowns and fields. Issue #337, PR D: the staff plan change on
 * /approvals/[id] (`approvalNote` and `customNote` word the approval lines there). The closer form draws its own controls (`PaymentSetupSection`) over the same `PriceDetails`.
 */
export function PriceFields({ setup, errors, onChange, book = [], approvalNote = "Needs approval before the letter goes.", customNote = "A Custom plan needs approval before the letter goes." }: {
  setup: PriceFieldAnswers; errors: Record<string, string>; onChange: (patch: Partial<PriceFieldAnswers>) => void; book?: readonly PriceRow[]; approvalNote?: string; customNote?: string;
}) {
  const programs = programsIn(book), row = book.find(item => item.id === setup.priceRowId && !item.archived);
  const err = (name: keyof PriceFieldAnswers) => errors[name] ?? "";
  return (
    <>
      <div className="wizard-grid">
        <FormField label="Program" required error={err("package")}>
          <Dropdown name="package" options={programs} placeholder={programs.length ? "Choose a program" : "No price list assigned"} value={setup.package} disabled={!programs.length}
            onChange={value => onChange({ package: value, priceRowId: rowsFor(book, value).length === 1 ? rowsFor(book, value)[0].id : "" })} />
        </FormField>
        <FormField label="Price" required error={err("priceRowId")} help={row ? `Price list: ${row.listName}` : undefined}>
          <Dropdown name="priceRowId" options={rowsFor(book, setup.package).map(item => ({ value: item.id, label: rowPriceLabel(item) }))} placeholder="Choose a price" value={setup.priceRowId}
            disabled={!setup.package} onChange={value => onChange({ priceRowId: value })} />
        </FormField>
        <FormField label="Payment option" required error={err("paymentOption")}>
          <Dropdown name="paymentOption" options={PAYMENT_OPTIONS} value={setup.paymentOption}
            onChange={value => onChange(value === "custom" && !parseCustom(setup) ? { paymentOption: value, instalments: JSON.stringify([{ amount: "", dueOn: "" }, { amount: "", dueOn: "" }]) } : { paymentOption: value })} />
        </FormField>
        <FormField label="Custom amount" error={err("customAmount")} help={`Optional. Overrides the full price. ${approvalNote}`}>
          <MoneyInput name="customAmount" value={setup.customAmount} placeholder={row ? normalizeAmount(String(row.fullMinor / 100)) : ""} maxLength={16} currency="EUR" currencies={["EUR"]} onCurrencyChange={() => undefined} onChange={value => onChange({ customAmount: value })} />
        </FormField>
      </div>
      <PriceDetails setup={setup} errors={errors} onChange={onChange} book={book} customNote={customNote} />
    </>
  );
}
