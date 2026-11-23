import { z } from "zod";
import { amountOk, normalizeAmount } from "./onboarding";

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

/** The rows a closer form shows for one program: active, on the closer's list. */
export const rowsFor = (rows: readonly PriceRow[], program?: string) => rows.filter(row => !row.archived && (!program || row.program === program));
/** The programs the list offers, in the PRICE_PROGRAMS order. */
export const programsIn = (rows: readonly PriceRow[]) => PRICE_PROGRAMS.filter(program => rows.some(row => !row.archived && row.program === program.value));

/** Up to this many instalments in a Custom plan. */
export const MAX_INSTALMENTS = 12;
/** One instalment of a Custom plan as the closer types it. */
export type InstalmentAnswer = { amount: string; dueOn: string };
export const parseInstalments = (text: string): InstalmentAnswer[] => {
  try {
    const value = JSON.parse(text || "[]") as unknown;
    return Array.isArray(value) ? value.map(item => ({ amount: typeof item?.amount === "string" ? item.amount : "", dueOn: typeof item?.dueOn === "string" ? item.dueOn : "" })) : [];
  } catch { return []; }
};
