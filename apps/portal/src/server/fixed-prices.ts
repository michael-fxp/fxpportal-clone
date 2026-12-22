import { FOREIGN_CURRENCIES, withFixedPrices } from "@/lib/fx";
import type { FixedAmounts, LockedRates, PriceMode } from "@/lib/fx";
import { formFixedPrices } from "@/lib/price-book";
import type { CurrencyMode, FixedPrice, FixedPriceInput, FormFixedPrice, PriceRow } from "@/lib/price-book";
import { fullPriceMinor } from "@/lib/payment-plan";

/**
 * Issue #257, live rate or fixed price per currency, on the server. The settings live in side tables (migration 0068): `price_currency_modes` (one row per foreign currency,
 * 'live' by default) and `price_book_fixed` (a Price Book row's fixed amounts in one currency). Every change is logged in `price_book_fixed_log` with who and when.
 *
 * An offer reads the settings when it is made, again just before its letter is sent (the lock is refreshed until the letter goes out, then frozen with the snapshot) and when an
 * expired offer is reopened. A custom amount or Custom schedule (`price_override = 1`) always uses the live rate. A currency set to fixed for which the row has no fixed amount
 * falls back to the live rate (the admin page refuses to create that state; this only guards against it).
 */

type ModeRecord = { currency: string; mode: PriceMode; updated_at: string; updated_by: string | null; updated_name: string | null };
type FixedRecord = { row_id: string; currency: string; full_minor: number; first_minor: number; second_minor: number; updated_at: string; updated_by: string | null; updated_name: string | null };

/** Every currency's mode (a currency missing from the table reads as live), with the name of the admin who last changed it. */
export async function readCurrencyModes(database: D1Database): Promise<CurrencyMode[]> {
  const { results } = await database.prepare(`SELECT m.currency, m.mode, m.updated_at, m.updated_by, a.name AS updated_name FROM price_currency_modes m LEFT JOIN account a ON a.id = m.updated_by`).all<ModeRecord>();
  return FOREIGN_CURRENCIES.map(currency => {
    const row = results.find(item => item.currency === currency);
    return { currency, mode: row?.mode === "fixed" ? "fixed" : "live", updatedAt: row?.updated_at ?? "", updatedBy: row?.updated_by ? row.updated_name || row.updated_by : null };
  });
}
/** Every fixed amount, by row and currency. */
export async function readFixedPrices(database: D1Database): Promise<FixedPrice[]> {
  const { results } = await database.prepare(`SELECT f.row_id, f.currency, f.full_minor, f.first_minor, f.second_minor, f.updated_at, f.updated_by, a.name AS updated_name
    FROM price_book_fixed f LEFT JOIN account a ON a.id = f.updated_by ORDER BY f.row_id, f.currency`).all<FixedRecord>();
  return results.map(row => ({ rowId: row.row_id, currency: row.currency, fullMinor: row.full_minor, firstMinor: row.first_minor, secondMinor: row.second_minor, updatedAt: row.updated_at,
    updatedBy: row.updated_by ? row.updated_name || row.updated_by : null }));
}

/** Issue #705: the fixed full prices of the closer's own rows, in the currencies switched to fixed now, for the form's price strip (no admin name or date). */
export async function fixedPricesForForm(database: D1Database, rows: readonly PriceRow[]): Promise<FormFixedPrice[]> {
  if (!rows.length) return [];
  const [modes, fixed] = await Promise.all([readCurrencyModes(database), readFixedPrices(database)]);
  return formFixedPrices(rows, modes, fixed);
}

/** The fixed amounts of one Price Book row for each currency switched to fixed now (a currency with no amount for the row is left out: live rate). */
export async function fixedAmountsFor(database: D1Database, rowId: string): Promise<Partial<Record<string, FixedAmounts>>> {
  const { results } = await database.prepare(`SELECT f.currency, f.full_minor, f.first_minor, f.second_minor FROM price_book_fixed f JOIN price_currency_modes m ON m.currency = f.currency
    WHERE f.row_id = ? AND m.mode = 'fixed'`).bind(rowId).all<{ currency: string; full_minor: number; first_minor: number; second_minor: number }>();
  return Object.fromEntries(results.map(row => [row.currency, { fullMinor: row.full_minor, firstMinor: row.first_minor, secondMinor: row.second_minor }]));
}

/** What the lock reads from an offer. */
export type PricedPlan = { price_row_id: string | null; price_override: number; bt_price_minor: number; standard_price_minor: number; saving_minor: number; split_first_minor: number | null; split_second_minor: number | null };
/**
 * The lock with the fixed prices in force now for this offer: the Price Book row's fixed amounts for each fixed currency, mapped onto the offer's own EUR amounts (full, first,
 * second). A custom amount or Custom schedule, or an offer with no Price Book row, gets the live lock (any older fixed figures are undone).
 */
export async function lockWithFixedPrices(database: D1Database, lock: LockedRates, plan: PricedPlan): Promise<LockedRates> {
  const fixed = plan.price_row_id && plan.price_override !== 1 ? await fixedAmountsFor(database, plan.price_row_id) : {};
  // The full price is the Price Book's (`fullPriceMinor`): on a split offer `bt_price_minor` is the split total.
  return withFixedPrices(lock, fixed, { fullMinor: fullPriceMinor(plan), firstMinor: plan.split_first_minor, secondMinor: plan.split_second_minor });
}

/** The active rows of the Price Book with no fixed amount in the currency (list name and program), which block switching it to fixed. */
export async function rowsMissingFixed(database: D1Database, currency: string): Promise<{ id: string; listName: string; program: string }[]> {
  const { results } = await database.prepare(`SELECT r.id, l.name AS list_name, r.program FROM price_book_rows r JOIN price_lists l ON l.id = r.list_id
    WHERE r.archived = 0 AND NOT EXISTS (SELECT 1 FROM price_book_fixed f WHERE f.row_id = r.id AND f.currency = ?) ORDER BY l.name, r.program`).bind(currency).all<{ id: string; list_name: string; program: string }>();
  return results.map(row => ({ id: row.id, listName: row.list_name, program: row.program }));
}

const NO_GAP = `NOT EXISTS (SELECT 1 FROM price_book_rows r WHERE r.archived = 0 AND NOT EXISTS (SELECT 1 FROM price_book_fixed f WHERE f.row_id = r.id AND f.currency = ?))`;
const logStatement = (database: D1Database, input: { id: string; at: string; actorId: string; action: "mode" | "fixed"; currency: string; rowId?: string; detail: Record<string, unknown> }) =>
  database.prepare("INSERT INTO price_book_fixed_log(id, at, actor_id, action, currency, row_id, detail_json) VALUES (?,?,?,?,?,?,?)")
    .bind(input.id, input.at, input.actorId, input.action, input.currency, input.rowId ?? null, JSON.stringify(input.detail));

/**
 * Switches one currency. Fixed is refused while an active row has no fixed amount in it (checked in the same statement, so a row added in between cannot slip through).
 * Answers "missing" with the rows to fill in, "same" when nothing changed.
 */
export async function setCurrencyMode(database: D1Database, input: { currency: string; mode: PriceMode; actorId: string; at: string; logId: string }): Promise<{ ok: true; changed: boolean } | { ok: false; missing: { listName: string; program: string }[] }> {
  const before = await database.prepare("SELECT mode FROM price_currency_modes WHERE currency = ?").bind(input.currency).first<{ mode: string }>();
  if ((before?.mode ?? "live") === input.mode) return { ok: true, changed: false };
  const guard = input.mode === "fixed" ? ` AND ${NO_GAP}` : "", guardBinds = input.mode === "fixed" ? [input.currency] : [];
  const [done] = await database.batch([
    database.prepare(`INSERT INTO price_currency_modes(currency, mode, updated_at, updated_by) SELECT ?,?,?,? WHERE 1 = 1${guard}
      ON CONFLICT(currency) DO UPDATE SET mode = excluded.mode, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(input.currency, input.mode, input.at, input.actorId, ...guardBinds),
    database.prepare(`INSERT INTO price_book_fixed_log(id, at, actor_id, action, currency, row_id, detail_json) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM price_currency_modes WHERE currency = ? AND mode = ? AND updated_at = ?)`)
      .bind(input.logId, input.at, input.actorId, "mode", input.currency, null, JSON.stringify({ from: before?.mode ?? "live", to: input.mode }), input.currency, input.mode, input.at),
  ]);
  if (done.meta.changes !== 1) return { ok: false, missing: await rowsMissingFixed(database, input.currency) };
  return { ok: true, changed: true };
}

/** Saves one row's fixed amounts in one currency (insert or replace) and logs the old and new amounts. False when the row does not exist. */
export async function saveFixedPrice(database: D1Database, input: FixedPriceInput & { actorId: string; at: string; logId: string }): Promise<boolean> {
  if (!(await database.prepare("SELECT 1 FROM price_book_rows WHERE id = ?").bind(input.rowId).first())) return false;
  const before = await database.prepare("SELECT full_minor, first_minor, second_minor FROM price_book_fixed WHERE row_id = ? AND currency = ?").bind(input.rowId, input.currency)
    .first<{ full_minor: number; first_minor: number; second_minor: number }>();
  await database.batch([
    database.prepare(`INSERT INTO price_book_fixed(row_id, currency, full_minor, first_minor, second_minor, updated_at, updated_by) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(row_id, currency) DO UPDATE SET full_minor = excluded.full_minor, first_minor = excluded.first_minor, second_minor = excluded.second_minor, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(input.rowId, input.currency, input.full, input.first, input.second, input.at, input.actorId),
    logStatement(database, { id: input.logId, at: input.at, actorId: input.actorId, action: "fixed", currency: input.currency, rowId: input.rowId, detail: {
      from: before ? { full: before.full_minor, first: before.first_minor, second: before.second_minor } : null, to: { full: input.full, first: input.first, second: input.second },
    } }),
  ]);
  return true;
}

/** The fixed currencies in which a row has no fixed amount: an active row cannot be added or made active while any is listed. */
export async function fixedGapsFor(database: D1Database, rowId: string | null): Promise<string[]> {
  const { results } = await database.prepare(`SELECT m.currency FROM price_currency_modes m WHERE m.mode = 'fixed' AND NOT EXISTS (SELECT 1 FROM price_book_fixed f WHERE f.row_id = ? AND f.currency = m.currency) ORDER BY m.currency`)
    .bind(rowId ?? "").all<{ currency: string }>();
  return results.map(row => row.currency);
}
