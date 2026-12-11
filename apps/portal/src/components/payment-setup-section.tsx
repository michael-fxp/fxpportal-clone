"use client";
import { Alert, Button, Checkbox, ChoiceGroup, DatePicker, Dropdown, FormDisclosure, FormField, FormGroup, FormSection, Input, MoneyInput, PhoneField, PriceWithSaving, ToneChip, localIsoDate } from "@fxp/design-system";
import type { SectionToggle } from "./registration-player-section";
import { CLOSER_CARD_LINE, PAYMENT_OPTIONS, euro } from "@/lib/payment-plan";
import type { SetupAnswers } from "@/lib/payment-plan";
import { MAX_INSTALMENTS, bookEuro, parseInstalments, programsIn, rowPriceLabel, rowsFor } from "@/lib/price-book";
import type { InstalmentAnswer, PriceRow } from "@/lib/price-book";
import { amountOk, normalizeAmount } from "@/lib/onboarding";
import { EXPIRY_PRESETS, OFFER_CURRENCIES, OFFER_END_TIME, PAYER_KINDS, VAT_OPTIONS, VAT_QUESTION, countryZone } from "@/lib/registration";
import { weekdayDate } from "@/lib/letter-fields";

export const SETUP_SECTION = { title: "Payment setup", description: "Program, price list, onboarding deadline and payer details." } as const;
const minor = (text: string) => amountOk(text) ? Math.round(Number(normalizeAmount(text)) * 100) : undefined;

/**
 * The closer setup on the onboarding form (plan 0108, PDF fields). Issue #174: program and price are dropdowns showing only the closer's Price Book rows; the payment option is
 * Full (the full price), Split (the row's two payments) or Custom (the closer enters every amount and date). A separate "Custom amount" overrides the full price; with Split the
 * closer then edits both instalments. Any override, and every Custom plan, waits for approval before the letter goes. There is no standard price or saving line.
 * Split: the player picks the second due date in the portal (issue #186). Issue #173: the offer currency, the expiry presets, the VAT question and the payer. Issue #223: the expiry
 * is the "Onboard by" date agreed on the call (the presets stay as quick picks), and the windows come from the Pathway section.
 * The server resolves the row against the signed-in closer's list and recalculates every amount and the deadline.
 */
export function PaymentSetupSection({ setup, errors, onChange, minor: underEighteen = false, book = [], payerSource, parentHints, open, onOpenChange }: SectionToggle & {
  setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void; minor?: boolean; book?: readonly PriceRow[];
  /** Issue #455 PR 2: the source label of a payer field filled from the lead's parent ("from application"), gone once the closer edits it. */ payerSource?: (key: "payerName" | "payerEmail" | "payerWhatsappNational") => string | undefined;
  /** Issue #455 PR 2: the lead's Parent Email or Parent Phone Number as GHL has it when it failed the rules: shown to the closer, never filled or saved. */ parentHints?: { email: readonly string[]; phone: readonly string[] };
}) {
  const err = (name: keyof SetupAnswers) => errors[name] ?? "";
  const zone = setup.country ? countryZone(setup.country) : "";
  const playerPays = setup.payerIsPlayer === "yes";
  const ends = setup.offerExpiresOn && zone ? `Ends ${weekdayDate(setup.offerExpiresOn)} at ${OFFER_END_TIME} in the player's time zone (${zone.replaceAll("_", " ")}).`
    : "Every offer ends at 23:59 in the player's country. Choose the country first.";
  return (
    <FormSection id="setup" {...SETUP_SECTION} tag={<ToneChip tone="warning">Required</ToneChip>} collapsible open={open} onOpenChange={onOpenChange}>
      <FormGroup title="Program & pricing">
      <PriceFields setup={setup} errors={errors} onChange={onChange} book={book} />
      <div className="wizard-grid">
        <FormField label="Currency" required wide error={err("currency")} help="Starts from the player's country. Change it if the player asked.">
          <Dropdown name="currency" options={OFFER_CURRENCIES} placeholder="Choose a currency" value={setup.currency} onChange={value => onChange({ currency: value })} />
        </FormField>
      </div>
      </FormGroup>
      <FormGroup title="Deadline & billing">
      {/* Issue #371: Onboard by and the VAT question side by side, as in the mockup. */}
      <div className="wizard-grid">
      <ChoiceGroup variant="segmented" label="Onboard by" name="expiryPreset" required options={EXPIRY_PRESETS} value={setup.expiryPreset} error={err("expiryPreset") || (setup.expiryPreset !== "custom" ? err("offerExpiresOn") : "")}
        helper={ends} onChange={value => onChange({ expiryPreset: value })} />
      <ChoiceGroup variant="segmented" label={VAT_QUESTION} name="euHome" required options={VAT_OPTIONS} value={setup.euHome} error={err("euHome")} helper="Stored for the VAT on the invoice." onChange={value => onChange({ euHome: value })} />
      </div>
      {setup.expiryPreset === "custom" && (
        <div className="wizard-grid">
          <FormField label="Onboard-by date" required error={err("offerExpiresOn") || err("offerExpiresTime")}>
            <DatePicker name="offerExpiresOn" value={setup.offerExpiresOn} min={localIsoDate()} placeholder="Date agreed on the call" onChange={value => onChange({ offerExpiresOn: value })} />
          </FormField>
        </div>
      )}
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
          <FormField label={setup.payerKind === "parent" ? "Parent's name" : "Payer's name"} required error={err("payerName")} source={payerSource?.("payerName")}>
            <Input name="payerName" value={setup.payerName} maxLength={240} autoComplete="off" placeholder="Full name" onChange={event => onChange({ payerName: event.target.value })} />
          </FormField>
          <FormField label={setup.payerKind === "parent" ? "Parent's email" : "Payer's email"} required error={err("payerEmail")} source={payerSource?.("payerEmail")}>
            <Input name="payerEmail" type="email" value={setup.payerEmail} maxLength={254} autoComplete="off" placeholder="payer@example.com" onChange={event => onChange({ payerEmail: event.target.value })} />
          </FormField>
          <PhoneField id="payerWhatsapp" name="payerWhatsapp" label={setup.payerKind === "parent" ? "Parent's WhatsApp number" : "Payer's WhatsApp number"} required country={setup.payerPhoneCountry}
            value={setup.payerWhatsappNational} error={err("payerWhatsappNational")} source={payerSource?.("payerWhatsappNational")}
            onChange={({ country, national }) => onChange({ payerPhoneCountry: country, payerWhatsappNational: national })} />
        </div>
      )}
      {!playerPays && setup.payerKind === "parent" && parentHints?.email.length && !setup.payerEmail ? (
        <Alert tone="warning" title="Unrecognised: check the parent's email">The application said: {parentHints.email.join(", ")}. It is not a valid email address, so it was not filled.</Alert>
      ) : null}
      {!playerPays && setup.payerKind === "parent" && parentHints?.phone.length && !setup.payerWhatsappNational ? (
        <Alert tone="warning" title="Unrecognised: check the parent's WhatsApp">The application said: {parentHints.phone.join(", ")}. It has no country code, so it was not filled.</Alert>
      ) : null}
      {/* Issue #371: the mockup's Revolut and split bank transfer switches wait on a decision (open question 1); until then the panel holds the closer line. */}
      <FormDisclosure summary="Alternative payment methods (if the player asks for another way to pay)"><p>{CLOSER_CARD_LINE}</p></FormDisclosure>
      </FormGroup>
    </FormSection>
  );
}

/** The price answers the price fields read and write: the closer form's, and the staff plan change's (issue #337). */
export type PriceFieldAnswers = Pick<SetupAnswers, "package" | "priceRowId" | "paymentOption" | "customAmount" | "splitFirst" | "splitSecond" | "instalments">;
/**
 * Issue #174: the program, the price row, the payment option, the custom amount, the split amounts and a Custom plan's instalments. Issue #337, PR D: shared by the closer form and
 * the staff plan change on /approvals/[id] (`approvalNote` and `customNote` word the approval lines there).
 */
export function PriceFields({ setup, errors, onChange, book = [], approvalNote = "Needs approval before the letter goes.", customNote = "A Custom plan needs approval before the letter goes." }: {
  setup: PriceFieldAnswers; errors: Record<string, string>; onChange: (patch: Partial<PriceFieldAnswers>) => void; book?: readonly PriceRow[]; approvalNote?: string; customNote?: string;
}) {
  const programs = programsIn(book), row = book.find(item => item.id === setup.priceRowId && !item.archived);
  const custom = minor(setup.customAmount), instalments = parseInstalments(setup.instalments);
  const setInstalments = (items: InstalmentAnswer[]) => onChange({ instalments: JSON.stringify(items) });
  const total = instalments.reduce((sum, item) => sum + (minor(item.amount) ?? 0), 0);
  const err = (name: keyof PriceFieldAnswers) => errors[name] ?? "";
  const euroInput = (name: "splitFirst" | "splitSecond", label: string, placeholder: string, help?: string) => (
    <FormField label={label} required error={err(name)} help={help}>
      <MoneyInput name={name} value={setup[name]} placeholder={placeholder} maxLength={16} currency="EUR" currencies={["EUR"]} onCurrencyChange={() => undefined} onChange={value => onChange({ [name]: value })} />
    </FormField>
  );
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
            onChange={value => onChange(value === "custom" && !instalments.length ? { paymentOption: value, instalments: JSON.stringify([{ amount: "", dueOn: "" }, { amount: "", dueOn: "" }]) } : { paymentOption: value })} />
        </FormField>
        <FormField label="Custom amount" error={err("customAmount")} help={`Optional. Overrides the full price. ${approvalNote}`}>
          <MoneyInput name="customAmount" value={setup.customAmount} placeholder={row ? normalizeAmount(String(row.fullMinor / 100)) : ""} maxLength={16} currency="EUR" currencies={["EUR"]} onCurrencyChange={() => undefined} onChange={value => onChange({ customAmount: value })} />
        </FormField>
      </div>
      {!book.length && <Alert tone="warning" title="No price list">No price list is assigned to you. Ask an admin to assign one in the Price Book.</Alert>}
      {row && setup.paymentOption === "full" && <PriceWithSaving label="Full price" price={euro(custom ?? row.fullMinor)} />}
      {row && setup.paymentOption === "split" && (custom === undefined
        ? <PriceWithSaving label="Split" price={`${bookEuro(row.firstMinor)} + ${bookEuro(row.secondMinor)}`} rows={[{ label: "First payment", value: euro(row.firstMinor) }, { label: "Second payment", value: euro(row.secondMinor) }]} />
        : <div className="wizard-grid">
          {euroInput("splitFirst", "First payment", normalizeAmount(String(row.firstMinor / 100)), "Custom amount: enter both instalments.")}
          {euroInput("splitSecond", "Second payment", normalizeAmount(String(row.secondMinor / 100)))}
        </div>)}
      {/* Issue #186: no closer date. The player picks the second payment date in the portal, within 6 weeks of the first payment. */}
      {setup.paymentOption === "split" && <p className="muted">The player picks the second payment date in their portal when they send the first proof, up to 6 weeks out.</p>}
      {setup.paymentOption === "custom" && (
        <fieldset className="fxp-stack" aria-describedby="instalments-help">
          <legend><strong>Instalments</strong></legend>
          <p id="instalments-help" className="muted">Enter every amount and due date, in order. {customNote}{total ? ` Total ${euro(total)}.` : ""}</p>
          {instalments.map((item, index) => (
            <div key={index} className="wizard-grid">
              <FormField label={`Instalment ${index + 1}`}>
                <MoneyInput name={`instalment-${index + 1}-amount`} value={item.amount} placeholder="800" maxLength={16} currency="EUR" currencies={["EUR"]} onCurrencyChange={() => undefined}
                  onChange={value => setInstalments(instalments.map((other, at) => at === index ? { ...other, amount: value } : other))} />
              </FormField>
              <FormField label={`Due date ${index + 1}`}>
                <DatePicker name={`instalment-${index + 1}-due`} value={item.dueOn} min={localIsoDate()} placeholder="Due date" onChange={value => setInstalments(instalments.map((other, at) => at === index ? { ...other, dueOn: value } : other))} />
              </FormField>
              {instalments.length > 2 && <div><Button type="button" variant="clear" icon="trash" onClick={() => setInstalments(instalments.filter((_, at) => at !== index))}>Remove</Button></div>}
            </div>
          ))}
          {err("instalments") && <p className="field-error" role="alert">{err("instalments")}</p>}
          {/* Issue #506: at most MAX_INSTALMENTS (4) in a Custom plan; the server refuses more. */}
          {instalments.length >= MAX_INSTALMENTS && <p className="muted">A Custom plan has at most {MAX_INSTALMENTS} instalments.</p>}
          {instalments.length < MAX_INSTALMENTS && <div><Button type="button" variant="secondary" icon="plus" onClick={() => setInstalments([...instalments, { amount: "", dueOn: "" }])}>Add instalment</Button></div>}
        </fieldset>
      )}
    </>
  );
}
