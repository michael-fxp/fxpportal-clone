import { BANK_ALREADY_PUBLISHED, BANK_ARCHIVED, bankSchema, storedBankPositions } from "@/lib/opportunity-bank";
import type { BankPassportGroup, BankPublished, BankRow } from "@/lib/opportunity-bank";
import { opportunitySchema } from "@/lib/opportunities";
import type { RegionMapping } from "@/lib/regions";
import { countryRegions, gate, insertOpportunity } from "./journey-admin";
import type { JourneyDeps } from "./journey-admin";

/**
 * Issue #462: the Opportunity Bank (migration 0097), staff only. Every read and write goes through `gate(…, "opportunities.manage")` (admins and Recruitment staff).
 * List, add, edit, archive and restore; there is no delete. The region is derived from the country with the `country_regions` overrides, never stored.
 * The bank holds pay: only the staff page and these routes read the table (tests/opportunity-bank-guard.test.ts). Logs carry an event name only.
 * Issue #482: "Publish to players" (`bankPublishRoute`) makes a normal Opportunities log row from the form staff checked; pay is never copied.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const ID = /^[A-Za-z0-9-]{1,64}$/;
type Actor = Parameters<typeof gate>[1];
const firstIssue = (issues: readonly { message: string }[]) => issues[0]?.message ?? "Invalid request.";

type BankRecord = {
  id: string; country: string; league: string; positions_json: string; passport_rule: string; passport_group: string; pay: string;
  perks: string | null; requirements: string | null; timing: string | null; archived_at: string | null;
};
const toRow = (record: BankRecord, mapping: RegionMapping, published: BankPublished | null = null): BankRow => ({
  id: record.id, country: record.country, region: mapping(record.country), league: record.league, positions: storedBankPositions(record.positions_json),
  passportRule: record.passport_rule, passportGroup: record.passport_group as BankPassportGroup, pay: record.pay,
  perks: record.perks, requirements: record.requirements, timing: record.timing, archived: record.archived_at !== null, published,
});

/** Issue #482: each bank row's published opportunity: the open, unarchived one if any (decision 11 allows only one), else the newest. */
async function publishedByBank(database: D1Database): Promise<Map<string, BankPublished>> {
  const { results } = await database.prepare("SELECT id, bank_id, status, archived_at FROM opportunities WHERE bank_id IS NOT NULL ORDER BY created_at, id")
    .all<{ id: string; bank_id: string; status: string; archived_at: string | null }>();
  const byBank = new Map<string, BankPublished>();
  for (const row of results) {
    const archived = row.archived_at !== null, status = row.status === "open" ? "open" : "closed", live = status === "open" && !archived;
    if (!byBank.get(row.bank_id)?.live || live) byBank.set(row.bank_id, { opportunityId: row.id, status, archived, live });
  }
  return byBank;
}

/** Every row (archived ones too: the page filters), in id order, which is the export's order for the seed rows and then the order rows were added. */
export async function listBank(database: D1Database): Promise<BankRow[]> {
  const [{ results }, mapping, published] = await Promise.all([
    database.prepare("SELECT id, country, league, positions_json, passport_rule, passport_group, pay, perks, requirements, timing, archived_at FROM opportunity_bank ORDER BY created_at, id").all<BankRecord>(),
    countryRegions(database),
    // Before migration 0103 there is no bank_id: nothing is published.
    publishedByBank(database).catch(() => new Map<string, BankPublished>()),
  ]);
  return results.map(record => toRow(record, mapping, published.get(record.id) ?? null));
}

/** GET /api/opportunity-bank (every row) and POST (a new row). */
export async function bankListRoute(request: Request, deps: JourneyDeps, user: Actor): Promise<Response> {
  try {
    const denial = gate(request, user, "opportunities.manage");
    if (denial) return denial;
    if (request.method === "GET") return json({ rows: await listBank(deps.database) });
    const parsed = bankSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
    const input = parsed.data, at = new Date((deps.now ?? Date.now)()).toISOString(), id = `bank-${(deps.newId ?? (() => crypto.randomUUID()))()}`;
    await deps.database.prepare(`INSERT INTO opportunity_bank(id, country, league, positions_json, passport_rule, passport_group, pay, perks, requirements, timing, archived_at,
      created_at, created_by, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,NULL,?,?,?,?)`)
      .bind(id, input.country, input.league, JSON.stringify(input.positions), input.passportRule, input.passportGroup, input.pay, input.perks, input.requirements, input.timing,
        at, user!.id, at, user!.id).run();
    return json({ ok: true, id }, 201);
  } catch { log("opportunity_bank_route_failed"); return json({ error: "The Opportunity Bank could not be saved. Try again." }, 500); }
}

/** PATCH /api/opportunity-bank/[id]: the fields (edit) or `{ archived: boolean }` (archive or restore). There is no delete. */
export async function bankRowRoute(request: Request, deps: JourneyDeps, user: Actor, id: string): Promise<Response> {
  try {
    const denial = gate(request, user, "opportunities.manage");
    if (denial) return denial;
    if (!ID.test(id)) return json({ error: "Opportunity not found." }, 404);
    const body = await request.json().catch(() => undefined) as Record<string, unknown> | undefined, at = new Date((deps.now ?? Date.now)()).toISOString();
    let result: D1Result;
    if (body && Object.keys(body).length === 1 && "archived" in body) {
      if (typeof body.archived !== "boolean") return json({ error: "Choose archive or restore." }, 400);
      result = await deps.database.prepare("UPDATE opportunity_bank SET archived_at = ?, updated_at = ?, updated_by = ? WHERE id = ?").bind(body.archived ? at : null, at, user!.id, id).run();
    } else {
      const parsed = bankSchema.safeParse(body);
      if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
      const input = parsed.data;
      result = await deps.database.prepare(`UPDATE opportunity_bank SET country = ?, league = ?, positions_json = ?, passport_rule = ?, passport_group = ?, pay = ?, perks = ?,
        requirements = ?, timing = ?, updated_at = ?, updated_by = ? WHERE id = ?`)
        .bind(input.country, input.league, JSON.stringify(input.positions), input.passportRule, input.passportGroup, input.pay, input.perks, input.requirements, input.timing,
          at, user!.id, id).run();
    }
    return result.meta.changes === 1 ? json({ ok: true }) : json({ error: "Opportunity not found." }, 404);
  } catch { log("opportunity_bank_row_failed"); return json({ error: "The opportunity could not be saved. Try again." }, 500); }
}

/**
 * Issue #482: POST /api/opportunity-bank/[id]/publish `{ opportunity, status }`. `opportunity` is the Opportunities log form's body (prefilled by `draftFromBank`, checked by
 * the log's own schema, so pay has no field), `status` is "open" (the default) or "closed". One statement inserts the row with `bank_id` through the log's own insert, only
 * while the bank row exists, is not archived and has no open, unarchived published row (decision 11), so two clicks make one row. An open row then alerts the live players
 * it fits through `onOpened`, the same alert as opening a manual row. 404: no such bank row; 409: archived or already published and open.
 */
export async function bankPublishRoute(request: Request, deps: JourneyDeps, user: Actor, id: string): Promise<Response> {
  try {
    const denial = gate(request, user, "opportunities.manage");
    if (denial) return denial;
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    if (!ID.test(id)) return json({ error: "Opportunity not found." }, 404);
    const body = await request.json().catch(() => undefined) as { opportunity?: unknown; status?: unknown } | undefined;
    const status = body?.status ?? "open";
    if (status !== "open" && status !== "closed") return json({ error: "Choose open or closed." }, 400);
    const parsed = opportunitySchema.safeParse(body?.opportunity);
    if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
    const at = new Date((deps.now ?? Date.now)()).toISOString(), opportunityId = (deps.newId ?? (() => crypto.randomUUID()))();
    const onlyIf = {
      sql: "EXISTS (SELECT 1 FROM opportunity_bank WHERE id = ? AND archived_at IS NULL) AND NOT EXISTS (SELECT 1 FROM opportunities WHERE bank_id = ? AND status = 'open' AND archived_at IS NULL)",
      binds: [id, id],
    };
    const inserted = await insertOpportunity(deps.database, parsed.data, { id: opportunityId, at, actorId: user!.id, status, bankId: id, onlyIf }).run();
    if (inserted.meta.changes !== 1) {
      const bank = await deps.database.prepare("SELECT archived_at FROM opportunity_bank WHERE id = ?").bind(id).first<{ archived_at: string | null }>();
      if (!bank) return json({ error: "Opportunity not found." }, 404);
      return json({ error: bank.archived_at ? BANK_ARCHIVED : BANK_ALREADY_PUBLISHED }, 409);
    }
    if (status === "open" && deps.onOpened) await deps.onOpened(opportunityId).catch(() => log("opportunity_alert_unhandled"));
    return json({ ok: true, opportunityId }, 201);
  } catch { log("opportunity_bank_publish_failed"); return json({ error: "The opportunity could not be published. Try again." }, 500); }
}
