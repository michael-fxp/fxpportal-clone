"use client";
import { Alert, Button, DatePicker, FormField, MoneyInput, PriceWithSaving, localIsoDate } from "@fxp/design-system";
import { euro } from "@/lib/payment-plan";
import type { SetupAnswers } from "@/lib/payment-plan";
import { MAX_INSTALMENTS, bookEuro, parseInstalments } from "@/lib/price-book";
import type { InstalmentAnswer, PriceRow } from "@/lib/price-book";
import { amountOk, normalizeAmount } from "@/lib/onboarding";

/** The price answers the price fields read and write: the closer form's, and the staff plan change's (issue #337). */
export type PriceFieldAnswers = Pick<SetupAnswers, "package" | "priceRowId" | "paymentOption" | "customAmount" | "splitFirst" | "splitSecond" | "instalments">;

/** An amount typed as text ("1,200.50") in euro cents, or undefined when it is not an amount. */
export const minorOf = (text: string) => amountOk(text) ? Math.round(Number(normalizeAmount(text)) * 100) : undefined;

/**
 * What sits under the program, price and payment option fields, on the closer form and on the staff plan change (issue #337, PR D): the "no price list" notice, the full or split
 * price, the two split amounts when a custom amount is set, the note on the second payment date, and a Custom plan's instalments. `approvalNote` and `customNote` word the approval lines there.
 * Issue #705: moved out of `PriceFields` so the redesigned closer form draws the same lines under its own controls.
 */
export function PriceDetails({ setup, errors, onChange, book = [], customNote = "A Custom plan needs approval before the letter goes." }: {
  setup: PriceFieldAnswers; errors: Record<string, string>; onChange: (patch: Partial<PriceFieldAnswers>) => void; book?: readonly PriceRow[]; customNote?: string;
}) {
  const row = book.find(item => item.id === setup.priceRowId && !item.archived);
  const custom = minorOf(setup.customAmount), instalments = parseInstalments(setup.instalments);
  const setInstalments = (items: InstalmentAnswer[]) => onChange({ instalments: JSON.stringify(items) });
  const total = instalments.reduce((sum, item) => sum + (minorOf(item.amount) ?? 0), 0);
  const err = (name: keyof PriceFieldAnswers) => errors[name] ?? "";
  const euroInput = (name: "splitFirst" | "splitSecond", label: string, placeholder: string, help?: string) => (
    <FormField label={label} required error={err(name)} help={help}>
      <MoneyInput name={name} value={setup[name]} placeholder={placeholder} maxLength={16} currency="EUR" currencies={["EUR"]} onCurrencyChange={() => undefined} onChange={value => onChange({ [name]: value })} />
    </FormField>
  );
  return (
    <>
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
