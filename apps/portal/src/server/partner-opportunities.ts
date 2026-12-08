import { countryName } from "@/lib/payment-plan";
import { KIND_LABEL, opportunitySchema, storedPositions } from "@/lib/opportunities";
import type { OpportunityKind, PassportRequirement } from "@/lib/opportunities";
import { FROM_PARTNERS_HREF, PARTNER_SUBMISSIONS_PER_DAY, declineSchema, partnerOpportunitySchema } from "@/lib/partner-opportunities";
import type { PartnerOpportunityStatus, PartnerSubmission, StaffPartnerSubmission } from "@/lib/partner-opportunities";
import { gate } from "./journey-admin";
import { partnerGate } from "./partner-portal";
import type { PartnerSession } from "./partner-portal";
import { requireSameOrigin } from "./security";

/**
 * Issue #268, slice C (migration 0082): the partner's opportunity form and the admin's Publish or Decline.
 * - A partner (`partner.self`, an active partner record) sends one to `partner_opportunities` and sees the status of their own only. The country must be one of the
 *   partner's countries when any are set, else any country (owner decision 4).
 * - Admins and Recruitment staff (`opportunities.manage`, the Opportunities log's own action) see every submission. Publish makes a normal Opportunities log row,
 *   open, from the log's own fields (never the team or the offer) and alerts the live players it fits (#267) as an opened staff row does. Decline records the
 *   reason the partner sees. A submission is decided once.
 * - Each step writes one `audit_events` row (`partner.opportunity_submitted`, `_published`, `_declined`); the activity log lists it once, from this table.
 * - A new submission notifies admins and Recruitment staff in-app. Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
const firstIssue = (issues: readonly { message: string }[]) => issues[0]?.message ?? "Invalid request.";
const ID = /^[0-9a-f-]{36}$/;

export type PartnerOpportunityDeps = { database: D1Database; now?: () => number; newId?: () => string };
type Actor = { id: string; role: string; status: string; mustChangePassword?: boolean | null; hubs?: readonly string[] | null } | null;
const stamp = (deps: { now?: () => number }) => new Date((deps.now ?? Date.now)()).toISOString();
const newId = (deps: { newId?: () => string }) => (deps.newId ?? (() => crypto.randomUUID()))();
const audit = (database: D1Database, actorId: string, affectedId: string, action: string, metadata: Record<string, unknown>, at: string) =>
  database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), actorId, action, affectedId, JSON.stringify(metadata), at);

type Row = {
  id: string; created_at: string; country: string; team: string; positions_json: string; passport: string; kind: string; level_tier: string; offer: string | null; notes: string | null;
  status: string; decline_reason: string | null; partner_name?: string; decided_at?: string | null; opportunity_id?: string | null; submitted_by?: string;
};
const COLUMNS = "po.id, po.created_at, po.country, po.team, po.positions_json, po.passport, po.kind, po.level_tier, po.offer, po.notes, po.status, po.decline_reason";
const statusOf = (value: string): PartnerOpportunityStatus => (value === "published" || value === "declined" ? value : "submitted");
/** The partner's view, field by field (`PARTNER_SUBMISSION_FIELDS`). */
const toSubmission = (row: Row): PartnerSubmission => ({
  id: row.id, createdAt: row.created_at, country: row.country, team: row.team, positions: storedPositions(row.positions_json, ""), passport: row.passport as PassportRequirement,
  kind: row.kind as OpportunityKind, levelTier: row.level_tier, offer: row.offer, notes: row.notes, status: statusOf(row.status), declineReason: row.decline_reason,
});

/** The partner's countries (upper case, sorted); empty means any country. */
export async function partnerCountries(database: D1Database, partnerId: string): Promise<string[]> {
  return (await database.prepare("SELECT country FROM partner_countries WHERE partner_id = ? ORDER BY country").bind(partnerId).all<{ country: string }>()).results.map(row => row.country);
}

/** The partner's own submissions, newest first. */
export async function partnerSubmissions(database: D1Database, partnerId: string): Promise<PartnerSubmission[]> {
  const { results } = await database.prepare(`SELECT ${COLUMNS} FROM partner_opportunities po WHERE po.partner_id = ? ORDER BY po.created_at DESC, po.rowid DESC LIMIT 200`).bind(partnerId).all<Row>();
  return results.map(toSubmission);
}

/** Every submission for the admin list: new ones first (oldest first, so none waits long), then the decided ones, newest decision first. */
export async function staffPartnerSubmissions(database: D1Database): Promise<StaffPartnerSubmission[]> {
  const { results } = await database.prepare(`SELECT ${COLUMNS}, p.name AS partner_name, po.decided_at, po.opportunity_id FROM partner_opportunities po JOIN partners p ON p.id = po.partner_id
    ORDER BY po.status = 'submitted' DESC, CASE WHEN po.status = 'submitted' THEN po.created_at END ASC, po.decided_at DESC, po.rowid DESC LIMIT 500`).all<Row>();
  return results.map(row => ({ ...toSubmission(row), partnerName: row.partner_name ?? "", decidedAt: row.decided_at ?? null, opportunityId: row.opportunity_id ?? null }));
}

/** Admins and staff with the Recruitment hub (the `opportunities.manage` rule), active, never the actor. */
const STAFF_RECIPIENTS = `SELECT a.id FROM account a WHERE a.status = 'active' AND (a.role = 'admin'
  OR (a.role = 'staff' AND EXISTS (SELECT 1 FROM user_hub_access h WHERE h.user_id = a.id AND h.hub = 'recruitment')))`;

/** Saves a partner's submission with its audit row and the staff notices, in one batch. */
export async function submitPartnerOpportunity(deps: PartnerOpportunityDeps, partner: { partnerId: string; accountId: string }, body: unknown): Promise<Response> {
  const database = deps.database;
  const parsed = partnerOpportunitySchema(await partnerCountries(database, partner.partnerId)).safeParse(body);
  if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
  const at = stamp(deps), since = new Date(Date.parse(at) - 24 * 60 * 60 * 1000).toISOString();
  const recent = await database.prepare("SELECT count(*) AS n FROM partner_opportunities WHERE partner_id = ? AND created_at > ?").bind(partner.partnerId, since).first<{ n: number }>();
  if ((recent?.n ?? 0) >= PARTNER_SUBMISSIONS_PER_DAY) return json({ error: `You can send up to ${PARTNER_SUBMISSIONS_PER_DAY} opportunities a day. Try again tomorrow.` }, 429);
  const input = parsed.data, id = newId(deps);
  const name = (await database.prepare("SELECT name FROM partners WHERE id = ?").bind(partner.partnerId).first<{ name: string }>())?.name ?? "a partner";
  await database.batch([
    database.prepare(`INSERT INTO partner_opportunities (id, partner_id, submitted_by, country, team, positions_json, passport, kind, level_tier, offer, notes, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?)`)
      .bind(id, partner.partnerId, partner.accountId, input.country, input.team, JSON.stringify(input.positions), input.passport, input.kind, input.levelTier, input.offer, input.notes, at),
    audit(database, partner.accountId, partner.accountId, "partner.opportunity_submitted", { id }, at),
    database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) SELECT lower(hex(randomblob(16))), r.id, 'partner_opportunity', ?, ?, ?, ? FROM (${STAFF_RECIPIENTS}) r`)
      .bind(`New opportunity from ${name}`, `${countryName(input.country)} · ${KIND_LABEL[input.kind]} · ${input.levelTier}`, FROM_PARTNERS_HREF, at),
  ]);
  return json({ ok: true, id }, 201);
}

/** GET (own submissions) and POST (a new one) on /api/partner/opportunities. */
export async function partnerOpportunitiesRoute(request: Request, deps: PartnerOpportunityDeps, user: PartnerSession): Promise<Response> {
  try {
    if (request.method !== "GET") { try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); } }
    const allowed = await partnerGate(request, deps.database, user);
    if (allowed instanceof Response) return allowed;
    if (request.method === "GET") return json({ submissions: await partnerSubmissions(deps.database, allowed.partnerId) });
    return await submitPartnerOpportunity(deps, allowed, await request.json().catch(() => undefined));
  } catch { log("partner_opportunities_route_failed"); return json({ error: "The opportunity could not be sent. Try again." }, 500); }
}

/* ---------- Staff: Publish or Decline ---------- */

export type DecideDeps = PartnerOpportunityDeps & {
  /** Issue #267: called after Publish opens the new row, for the new-opportunity alert, as an opened staff row. Must not throw. */
  onOpened?: (id: string) => Promise<unknown>;
};
const DECIDED = "This submission was already published or declined.";

/**
 * Publish: `opportunity` is the Opportunities log form's body (prefilled from the submission and checked by the log's own schema). One batch inserts the open log
 * row, marks the submission published and audits it, each only while the submission is still new, so two clicks make one row.
 */
async function publish(deps: DecideDeps, actorId: string, id: string, body: unknown): Promise<Response> {
  const parsed = opportunitySchema.safeParse(body);
  if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
  const input = parsed.data, database = deps.database, at = stamp(deps), opportunityId = newId(deps);
  const pending = "EXISTS (SELECT 1 FROM partner_opportunities WHERE id = ? AND status = 'submitted')";
  const [, marked] = await database.batch([
    database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, archived_at, created_at, created_by, updated_at, updated_by,
      status, division, positions_json, age_min, age_max, timing, salary) SELECT ?,?,?,?,?,?,?,NULL,?,?,?,?,'open',?,?,?,?,?,? WHERE ${pending}`)
      .bind(opportunityId, input.country, input.levelTier, input.positions[0], input.kind, input.opportunityOn, input.passport, at, actorId, at, actorId,
        input.division, JSON.stringify(input.positions), input.ageMin, input.ageMax, input.timing, input.salary, id),
    database.prepare("UPDATE partner_opportunities SET status = 'published', opportunity_id = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'submitted'")
      .bind(opportunityId, actorId, at, id),
    database.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at)
      SELECT ?, ?, 'partner.opportunity_published', submitted_by, ?, ? FROM partner_opportunities WHERE id = ? AND opportunity_id = ?`)
      .bind(crypto.randomUUID(), actorId, JSON.stringify({ id, opportunityId }), at, id, opportunityId),
  ]);
  if (marked?.meta.changes !== 1) return json({ error: DECIDED }, 409);
  if (deps.onOpened) await deps.onOpened(opportunityId).catch(() => log("opportunity_alert_unhandled"));
  return json({ ok: true, opportunityId });
}

/** Decline: the reason the partner sees, with its audit row; only while the submission is new (`changes()` is the UPDATE's count, run just before in the batch). */
async function decline(deps: DecideDeps, actorId: string, id: string, body: unknown): Promise<Response> {
  const parsed = declineSchema.safeParse(body);
  if (!parsed.success) return json({ error: firstIssue(parsed.error.issues) }, 400);
  const database = deps.database, at = stamp(deps);
  const [marked] = await database.batch([
    database.prepare("UPDATE partner_opportunities SET status = 'declined', decline_reason = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'submitted'")
      .bind(parsed.data.reason, actorId, at, id),
    database.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at)
      SELECT ?, ?, 'partner.opportunity_declined', submitted_by, ?, ? FROM partner_opportunities WHERE id = ? AND changes() = 1`)
      .bind(crypto.randomUUID(), actorId, JSON.stringify({ id }), at, id),
  ]);
  return marked?.meta.changes === 1 ? json({ ok: true }) : json({ error: DECIDED }, 409);
}

/** GET /api/partner-opportunities (the admin list) and PATCH /api/partner-opportunities/[id] `{ action: "publish", opportunity }` or `{ action: "decline", reason }`. */
export async function staffPartnerOpportunitiesRoute(request: Request, deps: DecideDeps, user: Actor, id?: string): Promise<Response> {
  try {
    const denial = gate(request, user, "opportunities.manage");
    if (denial) return denial;
    if (request.method === "GET" && id === undefined) return json({ submissions: await staffPartnerSubmissions(deps.database) });
    if (request.method !== "PATCH" || !id) return json({ error: "Method not allowed." }, 405);
    if (!ID.test(id)) return json({ error: "Submission not found." }, 404);
    const exists = await deps.database.prepare("SELECT status FROM partner_opportunities WHERE id = ?").bind(id).first<{ status: string }>();
    if (!exists) return json({ error: "Submission not found." }, 404);
    const body = await request.json().catch(() => undefined) as Record<string, unknown> | undefined;
    if (body?.action === "publish") return await publish(deps, user!.id, id, body.opportunity);
    if (body?.action === "decline") return await decline(deps, user!.id, id, { reason: body.reason });
    return json({ error: "Choose Publish or Decline." }, 400);
  } catch { log("partner_opportunity_decide_failed"); return json({ error: "The submission could not be saved. Try again." }, 500); }
}
