import { PREVIEW_MS } from "@/lib/role-preview";
import type { PreviewRole } from "@/lib/role-preview";
import { SALARY_LOCKED, opportunitySchema, opportunitySchemaFor, storedPositions } from "@/lib/opportunities";
import type { LiveOpportunity, Opportunity, OpportunityInput, OpportunityKind, OpportunityStatus, PassportRequirement } from "@/lib/opportunities";
import { resultSchema, resultSchemaFor } from "@/lib/results";
import type { Result, ResultOutcome } from "@/lib/results";
import type { LevelTier } from "@/lib/registration";
import { currentLevel } from "@/lib/levels";
import { windowSchema } from "@/lib/window-dates";
import type { WindowName, WindowRow, WindowStatus } from "@/lib/window-dates";
import { isOldRegion, isRegion, readOverride, regionMapping } from "@/lib/regions";
import type { Region, RegionMapping, StoredRegion } from "@/lib/regions";
import { requireSameOrigin } from "./security";
import { can } from "@/lib/permissions";
import type { Action } from "@/lib/permissions";

/**
 * The admin tables of the unpaid player's journey (issue #179, migration 0048): the Opportunities log (create, edit, archive; never deleted) and Window Dates
 * (create, edit, delete); and the Results list (issue #184, migration 0053: create, edit, archive; never deleted). Admins only, read from the session on every request (LORE's role to confirm). Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const ID = /^[A-Za-z0-9-]{1,64}$/;
type Actor = { id: string; role: string; status: string; mustChangePassword?: boolean | null; hubs?: readonly string[] | null } | null;
export type JourneyDeps = {
  database: D1Database; now?: () => number; newId?: () => string;
  /** Issue #267: called after an admin opens (publishes) a row, for the new-opportunity alert. Must not throw; the route never waits on the alert's result. */
  onOpened?: (id: string) => Promise<unknown>;
};

/** Null when the request may go on; else the refusal. Writes also need the same origin. Also the Line library's guard (issue #199). */
export function gate(request: Request, user: Actor, action: Action): Response | null {
  if (request.method !== "GET") { try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); } }
  if (!user || user.status !== "active") return json({ error: "Sign in required." }, 401);
  if (!can(user, action) || user.mustChangePassword) return json({ error: "You do not have access to this table." }, 403);
  return null;
}
const firstIssue = (issues: readonly { message: string }[]) => issues[0]?.message ?? "Invalid request.";

/* ---------- Opportunities log ---------- */

export type OpportunityRecord = {
  id: string; country: string; level_tier: string; position: string; kind: string; opportunity_on: string; passport: string; archived_at: string | null;
  status: string; division: string | null; positions_json: string | null; age_min: number | null; age_max: number | null; timing: string | null;
  /** Issue #489 (migration 0101). Not selected for the unpaid Home (`recentOpportunities`), so undefined there. */ salary?: string | null;
  /** Issue #482 (migration 0103). Not selected for the unpaid Home either. */ perks?: string | null; requirements?: string | null;
};
export const toOpportunity = (row: OpportunityRecord): LiveOpportunity => ({
  id: row.id, country: row.country, levelTier: currentLevel(row.level_tier), position: row.position, kind: row.kind as OpportunityKind, opportunityOn: row.opportunity_on,
  passport: row.passport as PassportRequirement, archived: row.archived_at !== null,
  status: row.status === "open" ? "open" : "closed", division: row.division, positions: storedPositions(row.positions_json, row.position),
  ageMin: row.age_min, ageMax: row.age_max, timing: row.timing, salary: row.salary ?? null,
  perks: row.perks ?? null, requirements: row.requirements ?? null,
});
/** Issue #489: the unpaid Home's columns leave the salary out, so it never leaves the database on that path; the admin list and the live rows add it. */
const RECENT_COLUMNS = "id, country, level_tier, position, kind, opportunity_on, passport, archived_at, status, division, positions_json, age_min, age_max, timing";
export const OPPORTUNITY_COLUMNS = `${RECENT_COLUMNS}, salary, perks, requirements`;

/**
 * The one INSERT of an Opportunities log row: the manual Add (closed), a partner's Publish (open) and, issue #482, a bank row's "Publish to players" (`bankId`, open by
 * default). `onlyIf` is a condition the row is inserted under, in the same statement (so two clicks make one row). The caller sends the new-opportunity alert
 * (`onOpened`) when the row is open, so every path alerts the same players.
 */
export function insertOpportunity(database: D1Database, input: OpportunityInput, row: {
  id: string; at: string; actorId: string; status: OpportunityStatus; bankId?: string | null; onlyIf?: { sql: string; binds: unknown[] };
}): D1PreparedStatement {
  return database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, archived_at, created_at, created_by, updated_at, updated_by,
    status, division, positions_json, age_min, age_max, timing, salary, perks, requirements, bank_id) SELECT ?,?,?,?,?,?,?,NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${row.onlyIf?.sql ?? "1"}`)
    .bind(row.id, input.country, input.levelTier, input.positions[0], input.kind, input.opportunityOn, input.passport, row.at, row.actorId, row.at, row.actorId, row.status,
      input.division, JSON.stringify(input.positions), input.ageMin, input.ageMax, input.timing, input.salary, input.perks, input.requirements, row.bankId ?? null, ...(row.onlyIf?.binds ?? []));
}
/** Every row, newest first (the admin page). */
export async function listOpportunities(database: D1Database): Promise<LiveOpportunity[]> {
  const { results } = await database.prepare(`SELECT ${OPPORTUNITY_COLUMNS} FROM opportunities ORDER BY opportunity_on DESC, created_at DESC`).all<OpportunityRecord>();
  return results.map(toOpportunity);
}
/** The live rows from `from` (YYYY-MM-DD) on, for the unpaid Home's match. The match itself is `matchOpportunities` (pure). Issue #231: status is not read here. */
export async function recentOpportunities(database: D1Database, from: string): Promise<Opportunity[]> {
  const { results } = await database.prepare(`SELECT ${RECENT_COLUMNS} FROM opportunities WHERE archived_at IS NULL AND opportunity_on >= ? ORDER BY opportunity_on DESC LIMIT 500`).bind(from).all<OpportunityRecord>();
  return results.map(toOpportunity);
}
/** Issue #231: the open rows (not archived), for the live player's page and Home tile. */
export async function openOpportunityRows(database: D1Database): Promise<LiveOpportunity[]> {
  const { results } = await database.prepare(`SELECT ${OPPORTUNITY_COLUMNS} FROM opportunities WHERE archived_at IS NULL AND status = 'open' ORDER BY opportunity_on DESC LIMIT 500`).all<OpportunityRecord>();
  return results.map(toOpportunity);
}

/** Issue #793: the open roles added in the last 30 days, newest first, for a completed player's locked preview. No row limit: the match comes after, so a limit could drop the roles that fit. Only the columns the match and its words need leave the database. */
export async function previewRoles(database: D1Database, nowMs: number): Promise<PreviewRole[]> {
  const { results } = await database.prepare(`SELECT country, level_tier, position, passport, positions_json FROM opportunities WHERE archived_at IS NULL AND status = 'open' AND created_at >= ?
    ORDER BY created_at DESC, id`).bind(new Date(nowMs - PREVIEW_MS).toISOString())
    .all<Pick<OpportunityRecord, "country" | "level_tier" | "position" | "passport" | "positions_json">>();
  return results.map(row => ({ country: row.country, levelTier: currentLevel(row.level_tier), positions: storedPositions(row.positions_json, row.position), passport: row.passport as PassportRequirement }));
}

/** GET /api/opportunities (the list) and POST (a new row). */
export async function opportunitiesRoute(request: Request, deps: JourneyDeps, user: Actor): Promise<Response> {
  try {
    const denial = gate(request, user, "opportunities.manage");
    if (denial) return denial;
    if (request.method === "GET") return json({ rows: await listOpportunities(deps.database) });
    const parsed = opportunitySchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
    const input = parsed.data, at = new Date((deps.now ?? Date.now)()).toISOString(), id = (deps.newId ?? (() => crypto.randomUUID()))();
    // Issue #231: a new row starts closed; the admin opens it when it is live.
    await insertOpportunity(deps.database, input, { id, at, actorId: user!.id, status: "closed" }).run();
    return json({ ok: true, id }, 201);
  } catch { log("opportunities_route_failed"); return json({ error: "The Opportunities log could not be saved. Try again." }, 500); }
}

/**
 * PATCH /api/opportunities/[id]: the fields (edit), `{ archived: boolean }` (archive or restore) or, issue #231, `{ status: "open" | "closed" }`. There is no delete.
 * Issue #489: an edit that changes the salary of a row with any request is refused (409, `SALARY_LOCKED`); the check sits in the UPDATE's WHERE, so a request saved
 * at the same moment cannot slip past it. An edit that keeps the salary is allowed, as is any change before the first request.
 */
export async function opportunityRoute(request: Request, deps: JourneyDeps, user: Actor, id: string): Promise<Response> {
  try {
    const denial = gate(request, user, "opportunities.manage");
    if (denial) return denial;
    if (!ID.test(id)) return json({ error: "Opportunity not found." }, 404);
    const body = await request.json().catch(() => undefined) as Record<string, unknown> | undefined, at = new Date((deps.now ?? Date.now)()).toISOString();
    let result: D1Result;
    if (body && Object.keys(body).length === 1 && typeof body.archived === "boolean") {
      result = await deps.database.prepare("UPDATE opportunities SET archived_at = ?, updated_at = ?, updated_by = ? WHERE id = ?").bind(body.archived ? at : null, at, user!.id, id).run();
    } else if (body && Object.keys(body).length === 1 && "status" in body) {
      if (body.status !== "open" && body.status !== "closed") return json({ error: "Choose open or closed." }, 400);
      // Issue #764: the first write counts a real closed-to-open change in the same batch, so Open on an open row alerts nobody.
      const [opened, saved] = await deps.database.batch([
        deps.database.prepare("UPDATE opportunities SET status = 'open' WHERE id = ? AND status = 'closed' AND ? = 'open'").bind(id, body.status),
        deps.database.prepare("UPDATE opportunities SET status = ?, updated_at = ?, updated_by = ? WHERE id = ?").bind(body.status, at, user!.id, id),
      ]);
      result = saved!;
      // Issue #267: opening a row alerts the live players it fits (once each; `alertNewOpportunity`).
      if (opened!.meta.changes === 1 && deps.onOpened) await deps.onOpened(id).catch(() => log("opportunity_alert_unhandled"));
    } else {
      const stored = await deps.database.prepare("SELECT level_tier FROM opportunities WHERE id = ?").bind(id).first<{ level_tier: string }>();
      const parsed = opportunitySchemaFor(stored?.level_tier).safeParse(body);
      if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
      const input = parsed.data;
      result = await deps.database.prepare(`UPDATE opportunities SET country = ?, level_tier = ?, position = ?, kind = ?, opportunity_on = ?, passport = ?, division = ?, positions_json = ?,
        age_min = ?, age_max = ?, timing = ?, salary = ?, perks = ?, requirements = ?, updated_at = ?, updated_by = ?
        WHERE id = ? AND (salary IS ? OR NOT EXISTS (SELECT 1 FROM opportunity_requests WHERE opportunity_id = opportunities.id))`)
        .bind(input.country, input.levelTier, input.positions[0], input.kind, input.opportunityOn, input.passport, input.division, JSON.stringify(input.positions),
          input.ageMin, input.ageMax, input.timing, input.salary, input.perks, input.requirements, at, user!.id, id, input.salary).run();
      if (result.meta.changes !== 1 && await deps.database.prepare("SELECT 1 FROM opportunities WHERE id = ?").bind(id).first()) return json({ error: SALARY_LOCKED }, 409);
    }
    return result.meta.changes === 1 ? json({ ok: true }) : json({ error: "Opportunity not found." }, 404);
  } catch { log("opportunity_route_failed"); return json({ error: "The opportunity could not be saved. Try again." }, 500); }
}

/* ---------- Results (issue #184) ---------- */

type ResultRecord = {
  id: string; label: string; country: string; level_tier: string; outcome: string; result_month: string;
  permission_confirmed: number; permission_confirmed_at: string | null; permission_confirmed_by: string | null; archived_at: string | null;
  /** Issue #362 (migration 0090): all NULL on older rows. */
  video_url: string | null; route_from: string | null; route_to: string | null; level_tag: string | null;
  /** Issue #790 (migration 0136): the route in today's regions, NULL when the older `route_from` and `route_to` hold it. */
  target_from: string | null; target_to: string | null;
};
/** Issue #790: a route side as its two columns, today's key and the older one; the one it is not is NULL. And back. */
const routeColumns = (region: StoredRegion | null) => [isRegion(region) ? region : null, isOldRegion(region) ? region : null] as const;
const routeRegion = (now: string | null, old: string | null): StoredRegion | null => (isRegion(now) ? now : isOldRegion(old) ? old : null);
const toResult = (row: ResultRecord): Result => ({
  id: row.id, label: row.label, country: row.country, levelTier: currentLevel(row.level_tier) as LevelTier, outcome: row.outcome as ResultOutcome, month: row.result_month,
  permissionConfirmed: row.permission_confirmed === 1, permissionConfirmedAt: row.permission_confirmed_at, permissionConfirmedBy: row.permission_confirmed_by, archived: row.archived_at !== null,
  videoUrl: row.video_url ?? null, routeFrom: routeRegion(row.target_from, row.route_from), routeTo: routeRegion(row.target_to, row.route_to), levelTag: row.level_tag ? currentLevel(row.level_tag) as LevelTier : null,
});
const RESULT_COLUMNS = "id, label, country, level_tier, outcome, result_month, permission_confirmed, permission_confirmed_at, permission_confirmed_by, archived_at, video_url, route_from, route_to, level_tag, target_from, target_to";
/** Every row, newest month first (the admin page). */
export async function listResults(database: D1Database): Promise<Result[]> {
  const { results } = await database.prepare(`SELECT ${RESULT_COLUMNS} FROM results ORDER BY result_month DESC, created_at DESC`).all<ResultRecord>();
  return results.map(toResult);
}
/** The rows an unpaid player may see (permission confirmed, not archived), for the unpaid Home. The pick itself is `pickResults` (pure), which filters again. */
export async function permittedResults(database: D1Database): Promise<Result[]> {
  const { results } = await database.prepare(`SELECT ${RESULT_COLUMNS} FROM results WHERE archived_at IS NULL AND permission_confirmed = 1 ORDER BY result_month DESC LIMIT 500`).all<ResultRecord>();
  return results.map(toResult);
}

/** GET /api/results (the list) and POST (a new row). A ticked permission records who ticked it and when. */
export async function resultsRoute(request: Request, deps: JourneyDeps, user: Actor): Promise<Response> {
  try {
    const denial = gate(request, user, "results.manage");
    if (denial) return denial;
    if (request.method === "GET") return json({ rows: await listResults(deps.database) });
    const parsed = resultSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
    const input = parsed.data, at = new Date((deps.now ?? Date.now)()).toISOString(), id = (deps.newId ?? (() => crypto.randomUUID()))();
    await deps.database.prepare(`INSERT INTO results(id, label, country, level_tier, outcome, result_month, permission_confirmed, permission_confirmed_at, permission_confirmed_by, archived_at, created_at, created_by, updated_at, updated_by,
      video_url, target_from, route_from, target_to, route_to, level_tag)
      VALUES (?,?,?,?,?,?,?,?,?,NULL,?,?,?,?,?,?,?,?,?,?)`).bind(id, input.label, input.country, input.levelTier, input.outcome, input.month, input.permissionConfirmed ? 1 : 0,
      input.permissionConfirmed ? at : null, input.permissionConfirmed ? user!.id : null, at, user!.id, at, user!.id, input.videoUrl, ...routeColumns(input.routeFrom), ...routeColumns(input.routeTo), input.levelTag).run();
    return json({ ok: true, id }, 201);
  } catch { log("results_route_failed"); return json({ error: "The Results list could not be saved. Try again." }, 500); }
}

/**
 * PATCH /api/results/[id]: the fields (edit), or `{ archived: boolean }` (archive or restore). There is no delete.
 * Permission: ticking it records who and when (kept if it was already ticked); unticking clears both.
 */
export async function resultRoute(request: Request, deps: JourneyDeps, user: Actor, id: string): Promise<Response> {
  try {
    const denial = gate(request, user, "results.manage");
    if (denial) return denial;
    if (!ID.test(id)) return json({ error: "Result not found." }, 404);
    const body = await request.json().catch(() => undefined) as Record<string, unknown> | undefined, at = new Date((deps.now ?? Date.now)()).toISOString();
    let result: D1Result;
    if (body && Object.keys(body).length === 1 && typeof body.archived === "boolean") {
      result = await deps.database.prepare("UPDATE results SET archived_at = ?, updated_at = ?, updated_by = ? WHERE id = ?").bind(body.archived ? at : null, at, user!.id, id).run();
    } else {
      const stored = await deps.database.prepare("SELECT level_tier, level_tag FROM results WHERE id = ?").bind(id).first<{ level_tier: string; level_tag: string | null }>();
      const parsed = resultSchemaFor(stored).safeParse(body);
      if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
      const input = parsed.data, ticked = input.permissionConfirmed ? 1 : 0;
      // Issue #362: the video link, route and level tag are written only when the body has them, so an older client's edit keeps them.
      const columns: Record<string, string | null> = {}, sent = (key: keyof typeof input) => !!body && key in body;
      if (sent("videoUrl")) columns.video_url = input.videoUrl;
      if (sent("routeFrom")) [columns.target_from, columns.route_from] = routeColumns(input.routeFrom);
      if (sent("routeTo")) [columns.target_to, columns.route_to] = routeColumns(input.routeTo);
      if (sent("levelTag")) columns.level_tag = input.levelTag;
      result = await deps.database.prepare(`UPDATE results SET label = ?, country = ?, level_tier = ?, outcome = ?, result_month = ?,
        permission_confirmed_at = CASE WHEN ? = 0 THEN NULL WHEN permission_confirmed = 1 THEN permission_confirmed_at ELSE ? END,
        permission_confirmed_by = CASE WHEN ? = 0 THEN NULL WHEN permission_confirmed = 1 THEN permission_confirmed_by ELSE ? END,
        permission_confirmed = ?, ${Object.keys(columns).map(column => `${column} = ?, `).join("")}updated_at = ?, updated_by = ? WHERE id = ?`)
        .bind(input.label, input.country, input.levelTier, input.outcome, input.month, ticked, at, ticked, user!.id, ticked, ...Object.values(columns), at, user!.id, id).run();
    }
    return result.meta.changes === 1 ? json({ ok: true }) : json({ error: "Result not found." }, 404);
  } catch { log("result_route_failed"); return json({ error: "The result could not be saved. Try again." }, 500); }
}

/* ---------- Window Dates ---------- */

type WindowRecord = { id: string; country: string; window_name: string; opens_on: string; closes_on: string | null; status: string };
const toWindow = (row: WindowRecord): WindowRow => ({ id: row.id, country: row.country, window: row.window_name as WindowName, opensOn: row.opens_on, closesOn: row.closes_on, status: row.status as WindowStatus });
/** Every row by country, then opening date. */
export async function listWindows(database: D1Database): Promise<WindowRow[]> {
  const { results } = await database.prepare("SELECT id, country, window_name, opens_on, closes_on, status FROM window_dates ORDER BY country, opens_on").all<WindowRecord>();
  return results.map(toWindow);
}
/** GET /api/window-dates (the list) and POST (a new row). */
export async function windowsRoute(request: Request, deps: JourneyDeps, user: Actor): Promise<Response> {
  try {
    const denial = gate(request, user, "windowDates.manage");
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
    const denial = gate(request, user, "windowDates.manage");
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

/* ---------- Country regions (issue #201, migrations 0058, 0059 and 0136) ---------- */

/** The admin overrides, by country (region null: set to no region). Issue #790: a change made since is in `country_target_regions` and wins; an older row is read as today's region and never written. */
export async function countryRegionOverrides(database: D1Database): Promise<Map<string, Region | null>> {
  const { results } = await database.prepare("SELECT country, region, 1 AS older FROM country_regions UNION ALL SELECT country, region, 0 FROM country_target_regions ORDER BY older DESC")
    .all<{ country: string; region: string | null; older: number }>();
  return new Map(results.map(row => [row.country, row.older ? readOverride(row.country, row.region) : isRegion(row.region) ? row.region : null]));
}
/** The one country to region mapping (override, else the code map) for the countdown, the results pick and the opportunities (#202). No table yet: the code map. */
export async function countryRegions(database: D1Database): Promise<RegionMapping> {
  return regionMapping(await countryRegionOverrides(database).catch(() => new Map<string, Region | null>()));
}

/** PUT /api/country-regions `{ country, region }`: set a Window Dates country's region ("none" for no region). Admins only. */
export async function countryRegionRoute(request: Request, deps: JourneyDeps, user: Actor): Promise<Response> {
  try {
    const denial = gate(request, user, "windowDates.manage");
    if (denial) return denial;
    const body = await request.json().catch(() => undefined) as { country?: unknown; region?: unknown } | undefined;
    const country = typeof body?.country === "string" ? body.country.trim().toUpperCase() : "";
    if (!/^[A-Z]{2}$/.test(country)) return json({ error: "Choose the country." }, 400);
    if (isOldRegion(body?.region)) return json({ error: "The regions have changed. Reload the page and choose again." }, 409);
    if (body?.region !== "none" && !isRegion(body?.region)) return json({ error: "Choose the region." }, 400);
    const region = isRegion(body.region) ? body.region : null, at = new Date((deps.now ?? Date.now)()).toISOString();
    await deps.database.prepare("INSERT INTO country_target_regions(country, region, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(country) DO UPDATE SET region = excluded.region, updated_at = excluded.updated_at, updated_by = excluded.updated_by")
      .bind(country, region, at, user!.id).run();
    return json({ ok: true });
  } catch { log("country_region_route_failed"); return json({ error: "The region could not be saved. Try again." }, 500); }
}
