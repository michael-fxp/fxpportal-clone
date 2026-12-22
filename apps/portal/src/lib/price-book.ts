import { z } from "zod";
import { amountOk, normalizeAmount } from "./onboarding";
import { FOREIGN_CURRENCIES, PRICE_MODES } from "./fx";
import type { PriceMode } from "./fx";

/**
 * The Price Book (issue #174, brief 5.3, 5.4, 6.1). Pure: shared by the admin page, the closer form, the server and the tests. A price list (Main, Declan, Kaz) has one row
 * per program, with the full price and the two split payments, in EUR cents. Each closer is assigned to one list; the closer form offers only that list's active rows, and the
 * server resolves the row id against the signed-in closer's list (server/price-book.ts), never reading a price from the browser.
 * Currency: every row is EUR. The conversion to the offer currency is issue #175; `PRICE_BOOK_CURRENCY` is the seam.
 */

export const PRICE_BOOK_CURRENCY = "EUR" as const;
export const PRICE_PROGRAMS = [{ value: "one_window", label: "One Window" }, { value: "two_window", label: "Two Window" }] as const;
export type PriceProgram = typeof PRICE_PROGRAMS[number]["value"];
export const programLabel = (value: string) => PRICE_PROGRAMS.find(item => item.value === value)?.label ?? value;

/** One Price Book row as the server reads it. */
export type PriceRow = { id: string; listId: string; listName: string; program: PriceProgram; fullMinor: number; firstMinor: number; secondMinor: number; archived: boolean };
export type PriceList = { id: string; name: string };
/** A closer (or other onboarding account) and the list it is assigned to. */
export type PriceCloser = { id: string; name: string; email: string; listId: string | null };

/** "€1,600" or "€1,399.50": whole euros without decimals, so the dropdown stays short. */
export function bookEuro(minor: number): string {
  const units = minor / 100;
  return `€${units.toLocaleString("en", { minimumFractionDigits: Number.isInteger(units) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
/** The price dropdown's label: "€1,600 in full, or €1,000 + €700". */
export const rowPriceLabel = (row: Pick<PriceRow, "fullMinor" | "firstMinor" | "secondMinor">) => `${bookEuro(row.fullMinor)} in full, or ${bookEuro(row.firstMinor)} + ${bookEuro(row.secondMinor)}`;

const toMinor = (text: string) => { const [whole, fraction = ""] = normalizeAmount(text).split("."); return Number(whole) * 100 + Number(fraction.padEnd(2, "0")); };
const money = (label: string) => z.string().trim().refine(amountOk, `Enter the ${label} in euros, for example 1600.`).transform(toMinor);

/** What the admin sends to save a row. The split total may be higher than the full price (every seeded row is): the two amounts are separate, never summed against it. */
export const priceRowSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9-]{1,64}$/).optional(),
  listName: z.string().trim().min(1, "Enter the price list name.").max(80, "Keep the name under 80 characters."),
  program: z.enum(["one_window", "two_window"], { message: "Choose One Window or Two Window." }),
  full: money("full price"), first: money("first payment"), second: money("second payment"),
  archived: z.boolean(),
});
export type PriceRowInput = z.infer<typeof priceRowSchema>;
export const assignSchema = z.strictObject({ accountId: z.string().regex(/^[A-Za-z0-9-]{1,64}$/), listId: z.string().regex(/^[A-Za-z0-9-]{1,64}$/).nullable() });

/* ---------- Issue #257: live rate or fixed price per currency ---------- */

/** The currencies an admin can switch between live rate and fixed price (every currency FXP receives except EUR). */
export const FIXED_CURRENCIES = FOREIGN_CURRENCIES;
export const MODE_OPTIONS = [{ value: "live", label: "Live rate" }, { value: "fixed", label: "Fixed price" }] as const;
export const modeLabel = (mode: string) => MODE_OPTIONS.find(option => option.value === mode)?.label ?? mode;
/** One currency's setting as the admin page shows it. */
export type CurrencyMode = { currency: string; mode: PriceMode; updatedAt: string; updatedBy: string | null };
/** One row's fixed amounts in one currency (minor units), as the admin page shows them. */
export type FixedPrice = { rowId: string; currency: string; fullMinor: number; firstMinor: number; secondMinor: number; updatedAt: string; updatedBy: string | null };
/**
 * Issue #705: what the closer form's price strip may know of a fixed price: a Price Book row's full price in one currency that is switched to fixed. No admin name or date goes to
 * the closer's browser.
 */
export type FormFixedPrice = Pick<FixedPrice, "rowId" | "currency" | "fullMinor">;
/** The fixed full prices the closer form gets: those of its own rows, in the currencies switched to fixed now. */
export function formFixedPrices(rows: readonly Pick<PriceRow, "id">[], modes: readonly CurrencyMode[], fixed: readonly FixedPrice[]): FormFixedPrice[] {
  const ids = new Set(rows.map(row => row.id)), switched = new Set(modes.filter(item => item.mode === "fixed").map(item => item.currency));
  return fixed.filter(item => ids.has(item.rowId) && switched.has(item.currency)).map(({ rowId, currency, fullMinor }) => ({ rowId, currency, fullMinor }));
}
/** "GBP 1,400" or "GBP 1,399.50", like `bookEuro`. */
export function bookMoney(minor: number, currency: string): string {
  const units = minor / 100;
  return `${currency} ${units.toLocaleString("en", { minimumFractionDigits: Number.isInteger(units) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
const localMoney = (label: string) => z.string().trim().refine(amountOk, `Enter the ${label} in the currency, for example 1400.`).transform(toMinor);
const currencyField = z.enum(FIXED_CURRENCIES as unknown as [string, ...string[]], { message: "Choose a currency." });
/** What the admin sends to switch a currency. */
export const modeSchema = z.strictObject({ currency: currencyField, mode: z.enum(PRICE_MODES, { message: "Choose Live rate or Fixed price." }) });
/** What the admin sends to save one row's fixed amounts in one currency. */
export const fixedPriceSchema = z.strictObject({
  rowId: z.string().regex(/^[A-Za-z0-9-]{1,64}$/, "Choose a Price Book row."), currency: currencyField,
  full: localMoney("full price"), first: localMoney("first payment"), second: localMoney("second payment"),
});
export type FixedPriceInput = z.infer<typeof fixedPriceSchema>;

/** The rows a closer form shows for one program: active, on the closer's list. */
export const rowsFor = (rows: readonly PriceRow[], program?: string) => rows.filter(row => !row.archived && (!program || row.program === program));
/** The programs the list offers, in the PRICE_PROGRAMS order. */
export const programsIn = (rows: readonly PriceRow[]) => PRICE_PROGRAMS.filter(program => rows.some(row => !row.archived && row.program === program.value));

/**
 * Up to this many instalments in a Custom plan (issue #506, epic #500 decision 4: was 12). It applies to new saves only (the closer form and a plan change); a stored plan
 * with more instalments stays valid and is paid as saved.
 */
export const MAX_INSTALMENTS = 4;
/** One instalment of a Custom plan as the closer types it. */
export type InstalmentAnswer = { amount: string; dueOn: string };
export const parseInstalments = (text: string): InstalmentAnswer[] => {
  try {
    const value = JSON.parse(text || "[]") as unknown;
    return Array.isArray(value) ? value.map(item => ({ amount: typeof item?.amount === "string" ? item.amount : "", dueOn: typeof item?.dueOn === "string" ? item.dueOn : "" })) : [];
  } catch { return []; }
};
