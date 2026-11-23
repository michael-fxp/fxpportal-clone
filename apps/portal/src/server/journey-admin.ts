import { opportunitySchema } from "@/lib/opportunities";
import type { Opportunity, OpportunityKind, PassportRequirement } from "@/lib/opportunities";
import { windowSchema } from "@/lib/window-dates";
import type { WindowName, WindowRow, WindowStatus } from "@/lib/window-dates";
import { requireSameOrigin } from "./security";

/**
 * The two admin tables of the unpaid player's journey (issue #179, migration 0048): the Opportunities log (create, edit, archive; never deleted) and Window Dates
 * (create, edit, delete). Admins only, read from the session on every request (LORE's role to confirm). Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const ID = /^[A-Za-z0-9-]{1,64}$/;
type Actor = { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null;
export type JourneyDeps = { database: D1Database; now?: () => number; newId?: () => string };

/** Null when the request may go on; else the refusal. Writes also need the same origin. */
function gate(request: Request, user: Actor): Response | null {
  if (request.method !== "GET") { try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); } }
  if (!user || user.status !== "active") return json({ error: "Sign in required." }, 401);
  if (user.role !== "admin" || user.mustChangePassword) return json({ error: "Only an admin can change this table." }, 403);
  return null;
}
const firstIssue = (issues: readonly { message: string }[]) => issues[0]?.message ?? "Invalid request.";

/* ---------- Opportunities log ---------- */

type OpportunityRecord = { id: string; country: string; level_tier: string; position: string; kind: string; opportunity_on: string; passport: string; archived_at: string | null };
const toOpportunity = (row: OpportunityRecord): Opportunity => ({
  id: row.id, country: row.country, levelTier: row.level_tier, position: row.position, kind: row.kind as OpportunityKind, opportunityOn: row.opportunity_on,
  passport: row.passport as PassportRequirement, archived: row.archived_at !== null,
});
const OPPORTUNITY_COLUMNS = "id, country, level_tier, position, kind, opportunity_on, passport, archived_at";
/** Every row, newest first (the admin page). */
export async function listOpportunities(database: D1Database): Promise<Opportunity[]> {
  const { results } = await database.prepare(`SELECT ${OPPORTUNITY_COLUMNS} FROM opportunities ORDER BY opportunity_on DESC, created_at DESC`).all<OpportunityRecord>();
  return results.map(toOpportunity);
}
/** The live rows from `from` (YYYY-MM-DD) on, for the unpaid Home's match. The match itself is `matchOpportunities` (pure). */
export async function recentOpportunities(database: D1Database, from: string): Promise<Opportunity[]> {
  const { results } = await database.prepare(`SELECT ${OPPORTUNITY_COLUMNS} FROM opportunities WHERE archived_at IS NULL AND opportunity_on >= ? ORDER BY opportunity_on DESC LIMIT 500`).bind(from).all<OpportunityRecord>();
  return results.map(toOpportunity);
}

/** GET /api/opportunities (the list) and POST (a new row). */
export async function opportunitiesRoute(request: Request, deps: JourneyDeps, user: Actor): Promise<Response> {
  try {
    const denial = gate(request, user);
    if (denial) return denial;
    if (request.method === "GET") return json({ rows: await listOpportunities(deps.database) });
    const parsed = opportunitySchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
    const input = parsed.data, at = new Date((deps.now ?? Date.now)()).toISOString(), id = (deps.newId ?? (() => crypto.randomUUID()))();
    await deps.database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, archived_at, created_at, created_by, updated_at, updated_by)
      VALUES (?,?,?,?,?,?,?,NULL,?,?,?,?)`).bind(id, input.country, input.levelTier, input.position, input.kind, input.opportunityOn, input.passport, at, user!.id, at, user!.id).run();
    return json({ ok: true, id }, 201);
  } catch { log("opportunities_route_failed"); return json({ error: "The Opportunities log could not be saved. Try again." }, 500); }
}

/** PATCH /api/opportunities/[id]: the fields (edit), or `{ archived: boolean }` (archive or restore). There is no delete. */
export async function opportunityRoute(request: Request, deps: JourneyDeps, user: Actor, id: string): Promise<Response> {
  try {
    const denial = gate(request, user);
    if (denial) return denial;
    if (!ID.test(id)) return json({ error: "Opportunity not found." }, 404);
    const body = await request.json().catch(() => undefined) as Record<string, unknown> | undefined, at = new Date((deps.now ?? Date.now)()).toISOString();
    let result: D1Result;
    if (body && Object.keys(body).length === 1 && typeof body.archived === "boolean") {
      result = await deps.database.prepare("UPDATE opportunities SET archived_at = ?, updated_at = ?, updated_by = ? WHERE id = ?").bind(body.archived ? at : null, at, user!.id, id).run();
    } else {
      const parsed = opportunitySchema.safeParse(body);
      if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
      const input = parsed.data;
      result = await deps.database.prepare("UPDATE opportunities SET country = ?, level_tier = ?, position = ?, kind = ?, opportunity_on = ?, passport = ?, updated_at = ?, updated_by = ? WHERE id = ?")
        .bind(input.country, input.levelTier, input.position, input.kind, input.opportunityOn, input.passport, at, user!.id, id).run();
    }
    return result.meta.changes === 1 ? json({ ok: true }) : json({ error: "Opportunity not found." }, 404);
  } catch { log("opportunity_route_failed"); return json({ error: "The opportunity could not be saved. Try again." }, 500); }
}

/* ---------- Window Dates ---------- */

type WindowRecord = { id: string; country: string; window_name: string; opens_on: string; closes_on: string | null; status: string };
const toWindow = (row: WindowRecord): WindowRow => ({ id: row.id, country: row.country, window: row.window_name as WindowName, opensOn: row.opens_on, closesOn: row.closes_on, status: row.status as WindowStatus });
/** Every row by country, then opening date. */
export async function listWindows(database: D1Database): Promise<WindowRow[]> {
  const { results } = await database.prepare("SELECT id, country, window_name, opens_on, closes_on, status FROM window_dates ORDER BY country, opens_on").all<WindowRecord>();
  return results.map(toWindow);
}
/** The rows that can apply to a player: the country's own and the "All other leagues" rows. Without a country, the latter only. */
export async function windowsForCountry(database: D1Database, country: string | null): Promise<WindowRow[]> {
  const { results } = await database.prepare("SELECT id, country, window_name, opens_on, closes_on, status FROM window_dates WHERE country = 'ALL' OR country = ?").bind(country ?? "ALL").all<WindowRecord>();
  return results.map(toWindow);
}

/** GET /api/window-dates (the list) and POST (a new row). */
export async function windowsRoute(request: Request, deps: JourneyDeps, user: Actor): Promise<Response> {
  try {
    const denial = gate(request, user);
    if (denial) return denial;
    if (request.method === "GET") return json({ rows: await listWindows(deps.database) });
    const parsed = windowSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
    const input = parsed.data, at = new Date((deps.now ?? Date.now)()).toISOString(), id = (deps.newId ?? (() => crypto.randomUUID()))();
    await deps.database.prepare("INSERT INTO window_dates(id, country, window_name, opens_on, closes_on, status, created_at, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?,?)")
      .bind(id, input.country, input.window, input.opensOn, input.closesOn, input.status, at, at, user!.id).run();
    return json({ ok: true, id }, 201);
  } catch { log("window_dates_route_failed"); return json({ error: "Window Dates could not be saved. Try again." }, 500); }
}

/** PATCH /api/window-dates/[id] (edit) and DELETE (a row entered by mistake or out of date). */
export async function windowRoute(request: Request, deps: JourneyDeps, user: Actor, id: string): Promise<Response> {
  try {
    const denial = gate(request, user);
    if (denial) return denial;
    if (!ID.test(id)) return json({ error: "Window not found." }, 404);
    let result: D1Result;
    if (request.method === "DELETE") result = await deps.database.prepare("DELETE FROM window_dates WHERE id = ?").bind(id).run();
    else {
      const parsed = windowSchema.safeParse(await request.json().catch(() => undefined));
      if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
      const input = parsed.data, at = new Date((deps.now ?? Date.now)()).toISOString();
      result = await deps.database.prepare("UPDATE window_dates SET country = ?, window_name = ?, opens_on = ?, closes_on = ?, status = ?, updated_at = ?, updated_by = ? WHERE id = ?")
        .bind(input.country, input.window, input.opensOn, input.closesOn, input.status, at, user!.id, id).run();
    }
    return result.meta.changes === 1 ? json({ ok: true }) : json({ error: "Window not found." }, 404);
  } catch { log("window_route_failed"); return json({ error: "The window could not be saved. Try again." }, 500); }
}
