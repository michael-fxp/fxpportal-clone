import { assignSchema, fixedPriceSchema, modeSchema, priceRowSchema, programLabel } from "@/lib/price-book";
import type { CurrencyMode, FixedPrice, PriceCloser, PriceList, PriceRow } from "@/lib/price-book";
import { requireSameOrigin } from "./security";
import { fixedGapsFor, readCurrencyModes, readFixedPrices, saveFixedPrice, setCurrencyMode } from "./fixed-prices";
import { can } from "@/lib/permissions";

/**
 * The Price Book on the server (issue #174). Admins edit the rows and assign each closer to one list at /price-book. The onboarding API calls `bookFor` with the signed-in
 * account and passes the rows to validateSetup, so the price always comes from an active row of that account's own list; a row id from another list is rejected.
 * Editing a row never changes a plan: each plan copies its amounts when it is created (payment_plans).
 */

type RowRecord = { id: string; list_id: string; list_name: string; program: PriceRow["program"]; full_minor: number; first_minor: number; second_minor: number; archived: number };
const ROW_SELECT = `SELECT r.id, r.list_id, l.name AS list_name, r.program, r.full_minor, r.first_minor, r.second_minor, r.archived FROM price_book_rows r JOIN price_lists l ON l.id = r.list_id`;
const toRow = (row: RowRecord): PriceRow => ({ id: row.id, listId: row.list_id, listName: row.list_name, program: row.program, fullMinor: row.full_minor, firstMinor: row.first_minor, secondMinor: row.second_minor, archived: row.archived === 1 });

/**
 * The rows an onboarding account may offer: the active rows of its assigned list. An admin with no list assigned may offer every active row (admins set the prices); a closer
 * with no list gets none, and the form asks them to have one assigned.
 */
export async function bookFor(database: D1Database, account: { id: string; role: string }): Promise<PriceRow[]> {
  const assigned = await database.prepare("SELECT list_id FROM price_list_closers WHERE account_id = ?").bind(account.id).first<{ list_id: string }>();
  if (!assigned && !can(account, "priceBook.manage")) return [];
  const { results } = assigned
    ? await database.prepare(`${ROW_SELECT} WHERE r.list_id = ? AND r.archived = 0 ORDER BY r.program, r.full_minor`).bind(assigned.list_id).all<RowRecord>()
    : await database.prepare(`${ROW_SELECT} WHERE r.archived = 0 ORDER BY l.name, r.program, r.full_minor`).all<RowRecord>();
  return results.map(toRow);
}

export type PriceBook = { lists: PriceList[]; rows: PriceRow[]; closers: PriceCloser[]; currencies: CurrencyMode[]; fixed: FixedPrice[] };
/** Everything the admin page shows: the lists, every row (archived too), the onboarding accounts with their list, and (issue #257) each currency's mode and the fixed amounts. */
export async function readPriceBook(database: D1Database): Promise<PriceBook> {
  const [lists, rows, closers, currencies, fixed] = await Promise.all([
    database.prepare("SELECT id, name FROM price_lists ORDER BY name").all<PriceList>(),
    database.prepare(`${ROW_SELECT} ORDER BY l.name, r.archived, r.program, r.full_minor`).all<RowRecord>(),
    database.prepare(`SELECT a.id, a.name, a.email, c.list_id FROM account a LEFT JOIN price_list_closers c ON c.account_id = a.id WHERE a.role IN ('closer', 'admin') AND a.status = 'active' ORDER BY a.role DESC, a.name, a.email`)
      .all<{ id: string; name: string; email: string; list_id: string | null }>(),
    readCurrencyModes(database), readFixedPrices(database),
  ]);
  return { lists: lists.results, rows: rows.results.map(toRow), closers: closers.results.map(row => ({ id: row.id, name: row.name, email: row.email, listId: row.list_id })), currencies, fixed };
}

const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const log = (event: string) => console.error(JSON.stringify({ event }));
export type PriceBookDeps = { database: D1Database; now?: () => number; newId?: () => string };
type Admin = { id: string; role: string; status?: string | null } | null;

/**
 * GET /api/price-book (the book) and POST /api/price-book (`{ action: "save_row", row }` or `{ action: "assign", accountId, listId }`), for active admins only.
 * A row's list is found by name (case-insensitive) or created. Rows are archived, never deleted.
 * Issue #257: `{ action: "set_mode", currency, mode }` switches a currency between live rate and fixed price (fixed is refused while an active row has no fixed amount in it), and
 * `{ action: "save_fixed", fixed }` saves one row's fixed amounts in one currency. An active row cannot be added, or an archived one made active, while it lacks a fixed amount in
 * a fixed currency. Both are logged with who and when (price_book_fixed_log).
 */
export async function priceBookRoute(request: Request, deps: PriceBookDeps, user: Admin): Promise<Response> {
  try {
    if (request.method !== "GET") { try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); } }
    if (!user) return json({ error: "Sign in required." }, 401);
    if (!can(user, "priceBook.manage") || (user.status && user.status !== "active")) return json({ error: "Only admins can edit the Price Book." }, 403);
    const database = deps.database;
    if (request.method === "GET") return json({ book: await readPriceBook(database) });
    const body = await request.json().catch(() => null) as { action?: unknown } | null;
    const at = new Date((deps.now ?? Date.now)()).toISOString(), newId = deps.newId ?? (() => crypto.randomUUID());
    if (body?.action === "save_row") {
      const parsed = priceRowSchema.safeParse((body as { row?: unknown }).row);
      if (!parsed.success) {
        const fields: Record<string, string> = {};
        for (const issue of parsed.error.issues) { const key = issue.path.join(".") || "row"; if (!(key in fields)) fields[key] = issue.message; }
        return json({ error: Object.values(fields)[0] ?? "Check the row and try again.", fields }, 400);
      }
      const row = parsed.data;
      let list = await database.prepare("SELECT id FROM price_lists WHERE name = ? COLLATE NOCASE").bind(row.listName).first<{ id: string }>();
      if (!list) {
        const id = newId();
        await database.prepare("INSERT INTO price_lists(id, name, created_at, updated_at) VALUES (?,?,?,?) ON CONFLICT(name) DO NOTHING").bind(id, row.listName, at, at).run();
        list = await database.prepare("SELECT id FROM price_lists WHERE name = ? COLLATE NOCASE").bind(row.listName).first<{ id: string }>();
      }
      if (!list) return json({ error: "The price list could not be saved. Try again." }, 500);
      // Issue #257: a row that becomes active (new, or archived until now) needs a fixed amount in every fixed currency first.
      const was = row.id ? await database.prepare("SELECT archived FROM price_book_rows WHERE id = ?").bind(row.id).first<{ archived: number }>() : null;
      if (!row.archived && (!row.id || was?.archived === 1)) {
        const gaps = await fixedGapsFor(database, row.id ?? null);
        if (gaps.length) return json({ error: `${gaps.join(", ")} ${gaps.length === 1 ? "uses" : "use"} fixed prices. Save the row as Archived, add its fixed prices, then make it Active.`, fields: { archived: "Save it as Archived first." } }, 409);
      }
      if (row.id) {
        const done = await database.prepare(`UPDATE price_book_rows SET list_id = ?, program = ?, full_minor = ?, first_minor = ?, second_minor = ?, archived = ?, updated_at = ?, updated_by = ? WHERE id = ?`)
          .bind(list.id, row.program, row.full, row.first, row.second, row.archived ? 1 : 0, at, user.id, row.id).run();
        if (done.meta.changes !== 1) return json({ error: "That row no longer exists. Reload the page." }, 404);
      } else {
        await database.prepare(`INSERT INTO price_book_rows(id, list_id, program, full_minor, first_minor, second_minor, archived, created_at, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?)`)
          .bind(newId(), list.id, row.program, row.full, row.first, row.second, row.archived ? 1 : 0, at, at, user.id).run();
      }
      console.log(JSON.stringify({ event: "price_book_row_saved" }));
      return json({ ok: true, book: await readPriceBook(database) });
    }
    if (body?.action === "assign") {
      const parsed = assignSchema.safeParse({ accountId: (body as { accountId?: unknown }).accountId, listId: (body as { listId?: unknown }).listId });
      if (!parsed.success) return json({ error: "Invalid request." }, 400);
      const { accountId, listId } = parsed.data;
      const account = await database.prepare("SELECT 1 FROM account WHERE id = ? AND role IN ('closer', 'admin') AND status = 'active'").bind(accountId).first();
      if (!account) return json({ error: "Only an active closer or admin can be assigned a price list." }, 404);
      if (listId === null) await database.prepare("DELETE FROM price_list_closers WHERE account_id = ?").bind(accountId).run();
      else {
        if (!(await database.prepare("SELECT 1 FROM price_lists WHERE id = ?").bind(listId).first())) return json({ error: "That price list no longer exists." }, 404);
        await database.prepare(`INSERT INTO price_list_closers(account_id, list_id, assigned_at, assigned_by) VALUES (?,?,?,?)
          ON CONFLICT(account_id) DO UPDATE SET list_id = excluded.list_id, assigned_at = excluded.assigned_at, assigned_by = excluded.assigned_by`).bind(accountId, listId, at, user.id).run();
      }
      console.log(JSON.stringify({ event: "price_list_assigned" }));
      return json({ ok: true, book: await readPriceBook(database) });
    }
    if (body?.action === "set_mode") {
      const parsed = modeSchema.safeParse({ currency: (body as { currency?: unknown }).currency, mode: (body as { mode?: unknown }).mode });
      if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, 400);
      const done = await setCurrencyMode(database, { ...parsed.data, actorId: user.id, at, logId: newId() });
      if (!done.ok) {
        const rows = done.missing.map(row => `${row.listName} ${programLabel(row.program)}`).join(", ");
        return json({ error: `Add a fixed ${parsed.data.currency} price to every active row first${rows ? `: ${rows}` : ""}.` }, 409);
      }
      if (done.changed) console.log(JSON.stringify({ event: "price_currency_mode_changed" }));
      return json({ ok: true, book: await readPriceBook(database) });
    }
    if (body?.action === "save_fixed") {
      const parsed = fixedPriceSchema.safeParse((body as { fixed?: unknown }).fixed);
      if (!parsed.success) {
        const fields: Record<string, string> = {};
        for (const issue of parsed.error.issues) { const key = issue.path.join(".") || "fixed"; if (!(key in fields)) fields[key] = issue.message; }
        return json({ error: Object.values(fields)[0] ?? "Check the fixed price and try again.", fields }, 400);
      }
      if (!(await saveFixedPrice(database, { ...parsed.data, actorId: user.id, at, logId: newId() }))) return json({ error: "That row no longer exists. Reload the page." }, 404);
      console.log(JSON.stringify({ event: "price_fixed_saved" }));
      return json({ ok: true, book: await readPriceBook(database) });
    }
    return json({ error: "Invalid request." }, 400);
  } catch { log("price_book_failed"); return json({ error: "The Price Book could not be saved. Try again." }, 500); }
}

/**
 * Issue #226: the active Two Window row on the same list as the plan's row whose full price is the plan's frozen Two Window price, for the upgrade's split amounts (lowest id
 * first when two match). Null without a plan row or without such a row.
 */
export async function twoWindowRowFor(database: D1Database, priceRowId: string | null, twoWindowMinor: number | null): Promise<{ id: string; firstMinor: number; secondMinor: number } | null> {
  if (!priceRowId || !twoWindowMinor) return null;
  const row = await database.prepare(`SELECT r.id, r.first_minor, r.second_minor FROM price_book_rows r JOIN price_book_rows own ON own.list_id = r.list_id
      WHERE own.id = ? AND r.program = 'two_window' AND r.archived = 0 AND r.full_minor = ? ORDER BY r.id LIMIT 1`).bind(priceRowId, twoWindowMinor).first<{ id: string; first_minor: number; second_minor: number }>();
  return row ? { id: row.id, firstMinor: row.first_minor, secondMinor: row.second_minor } : null;
}
