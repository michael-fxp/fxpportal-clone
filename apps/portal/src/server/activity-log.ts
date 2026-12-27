import { CV_PREFILL_UPLOADED } from "@/lib/cv";
import { INTERNAL_EVENTS_SQL } from "@/lib/internal-events";
import { byNewest, describeRow, isActivityType, planKindTypeSql, readFilters } from "@/lib/activity-log";
import type { ActivityFilters, ActivityPage, ActivityRow, ActivitySourceKey, ActivityType, ActorOption, LogEntry } from "@/lib/activity-log";
import { zonedInstant } from "@/lib/letter-fields";
import { footageMailOpenSql, footageOpenSql } from "./held-players";
import { workflowDenied } from "./player-workflow";
import { containsSql } from "./sql-text";

/**
 * Issue #275: the activity log, read only from the portal's own event tables (D1). Nothing is written, no GHL call, no migration.
 *
 * Every source is one SELECT with the same columns (`COLUMNS`), joined by UNION ALL, so one query sorts, filters and pages across all of them. `playerTab: false` marks a
 * source the player page already shows through `activityFrom` (lib/player-detail.ts), so the Activity tab never lists an event twice; `/activity` reads every source.
 *
 * Extension point: a new source is one entry in `ACTIVITY_SOURCES` (and a describer in lib/activity-log.ts). Messaging (#266), fixed prices (#257) and privacy requests (#279)
 * are added this way; the overdue request lock (#264) is a `plan_events` kind, so the plan source shows it already.
 * Issue #819: the footage rows of a player whose first funds are not confirmed are left out, as the boards leave the footage out.
 * Kinds that a dedicated table already records are left out of `plan_events` (`PLAN_DUPLICATES`), so each event shows once.
 */
export type ActivitySource = { key: ActivitySourceKey; playerTab: boolean; sql: string };

/** id, at (ISO, UTC), source, kind, type, contact_id, submission_id, ref_id, actor_id, detail_json. */
const iso = (column: string) => `COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', ${column}), ${column})`;
const contactOfAccount = (account: string) => `COALESCE((SELECT x.contact_id FROM player_account_contacts x WHERE x.account_id = ${account}),
  (SELECT y.ghl_contact_id FROM onboarding_submissions y WHERE y.player_account_id = ${account} AND y.ghl_contact_id IS NOT NULL ORDER BY y.submitted_at DESC LIMIT 1))`;
const contactOfSubmission = (alias: string) => `COALESCE(${alias}.ghl_contact_id, ${contactOfAccount(`${alias}.player_account_id`)})`;

/** Recorded in their own tables too: player_stage_history, opportunity_requests, deletion_request_events. */
export const PLAN_DUPLICATES = ["player_stage_set", "opportunity_requested", "opportunity_request_status", "privacy_deletion_requested", "privacy_anonymised"] as const;

export const ACTIVITY_SOURCES: ActivitySource[] = [
  // The new payment flow's evidence log (plan_events): payments, tasks, market changes, club feedback, emails and the rest.
  { key: "plan", playerTab: true, sql: `SELECT 'plan-' || e.id AS id, ${iso("e.at")} AS at, 'plan' AS source, e.kind AS kind, ${planKindTypeSql("e.kind")} AS type, ${contactOfSubmission("s")} AS contact_id,
      e.submission_id AS submission_id, e.submission_id AS ref_id, e.actor_user_id AS actor_id, CASE WHEN json_valid(e.detail_json) THEN e.detail_json ELSE '{}' END AS detail_json
    FROM plan_events e JOIN onboarding_submissions s ON s.id = e.submission_id WHERE e.kind NOT IN (${PLAN_DUPLICATES.map(kind => `'${kind}'`).join(", ")}) AND e.kind NOT IN ${INTERNAL_EVENTS_SQL} AND ${footageMailOpenSql("e")}` },
  { key: "cv", playerTab: true, sql: `SELECT 'cv-' || rowid, ${iso("created_at")}, 'cv', to_status, 'cv', contact_id, NULL, contact_id, actor_account_id, json_object('from', from_status) FROM player_cv_events` },
  // Issue #619: a PDF the player or their guardian uploaded to prefill the CV form (an audit row: no CV status moves).
  { key: "cv_upload", playerTab: true, sql: `SELECT 'cv-upload-' || id, ${iso("created_at")}, 'cv_upload', 'prefill_uploaded', 'cv', json_extract(metadata_json, '$.contactId'), NULL, json_extract(metadata_json, '$.contactId'), actor_user_id, '{}'
    FROM audit_events WHERE action = '${CV_PREFILL_UPLOADED}' AND json_valid(metadata_json)` },
  // Issue #699: an editor's item save or removal is an event with no move (same status, no kind): it reads as a deliverable update, not a move.
  { key: "video", playerTab: true, sql: `SELECT 'video-' || e.id, ${iso("e.created_at")}, 'video', CASE WHEN e.event_kind IS NULL AND e.from_status IS e.to_status THEN 'deliverable' ELSE COALESCE(e.event_kind, e.to_status) END, 'video', v.ghl_contact_id, NULL, e.video_id, e.actor_id, json_object('from', e.from_status, 'to', e.to_status)
    FROM player_video_events e JOIN player_videos v ON v.id = e.video_id WHERE ${footageOpenSql("v.ghl_contact_id")}` },
  // Issue #367: the latest decision on a player's suggested on-screen label (who and when are stored on the video; a new suggestion replaces the old one).
  { key: "video", playerTab: true, sql: `SELECT 'video-label-' || v.id || '-' || v.label_decided_at, ${iso("v.label_decided_at")}, 'video', 'label_' || v.label_state, 'video', v.ghl_contact_id, NULL, v.id, v.label_decided_by, json_object('label', v.label_suggestion)
    FROM player_videos v WHERE v.label_decided_at IS NOT NULL AND v.label_state IN ('approved', 'declined') AND ${footageOpenSql("v.ghl_contact_id")}` },
  { key: "stage", playerTab: true, sql: `SELECT 'stage-' || h.id, ${iso("h.set_at")}, 'stage', 'stage_' || h.stage, 'status', ${contactOfAccount("h.account_id")}, NULL, h.account_id, h.set_by, json_object('stage', h.stage, 'cause', h.cause) FROM player_stage_history h` },
  // A request, then its current status (the table keeps the latest status only).
  { key: "opportunity", playerTab: true, sql: `SELECT 'opp-' || r.id, ${iso("r.created_at")}, 'opportunity', 'requested', 'opportunities', ${contactOfAccount("r.account_id")}, NULL, r.opportunity_id, COALESCE(r.requested_by, r.account_id),
      json_object('country', o.country, 'position', o.position) FROM opportunity_requests r JOIN opportunities o ON o.id = r.opportunity_id` },
  { key: "opportunity", playerTab: true, sql: `SELECT 'opp-status-' || r.id, ${iso("r.status_at")}, 'opportunity', r.status, 'opportunities', ${contactOfAccount("r.account_id")}, NULL, r.opportunity_id, r.status_by,
      json_object('country', o.country, 'position', o.position) FROM opportunity_requests r JOIN opportunities o ON o.id = r.opportunity_id WHERE r.status <> 'requested'` },
  { key: "contact", playerTab: true, sql: `SELECT 'contact-' || c.id, ${iso("c.at")}, 'contact', c.kind, 'contact', ${contactOfSubmission("s")}, c.submission_id, c.submission_id, COALESCE(c.actor_user_id, c.player_account_id), json_object('target', c.target)
    FROM contact_log c JOIN onboarding_submissions s ON s.id = c.submission_id` },
  // Shown on the player page by `activityFrom` already.
  { key: "submission", playerTab: false, sql: `SELECT 'submitted-' || s.id, ${iso("s.submitted_at")}, 'submission', 'submitted', 'status', ${contactOfSubmission("s")}, s.id, s.id, s.submitted_by_user_id, json_object('resubmitted', s.resubmitted_from IS NOT NULL)
    FROM onboarding_submissions s` },
  { key: "decision", playerTab: false, sql: `SELECT 'decision-' || d.id, ${iso("d.decided_at")}, 'decision', d.decision, 'status', COALESCE(d.ghl_contact_id, ${contactOfSubmission("s")}), d.submission_id, d.submission_id, d.actor_user_id, '{}'
    FROM onboarding_decisions d JOIN onboarding_submissions s ON s.id = d.submission_id` },
  { key: "link", playerTab: false, sql: `SELECT 'link-' || l.id, ${iso("l.sent_at")}, 'link', 'sent', 'payment', ${contactOfSubmission("s")}, l.submission_id, l.submission_id, l.created_by_user_id, '{}'
    FROM payment_links l JOIN onboarding_submissions s ON s.id = l.submission_id WHERE l.sent_at IS NOT NULL` },
  { key: "pause", playerTab: false, sql: `SELECT 'paused-' || id, ${iso("started_at")}, 'pause', 'paused', 'status', contact_id, NULL, id, actor_user_id, '{}' FROM player_pause` },
  { key: "resume", playerTab: false, sql: `SELECT 'resumed-' || id, ${iso("resumed_at")}, 'resume', 'resumed', 'status', contact_id, NULL, id, resumed_by_user_id, '{}' FROM player_pause WHERE resumed_at IS NOT NULL` },
  // Issue #356: a Manager change (`player.manager_set`) is an edit too, with the new manager's current name.
  { key: "edit", playerTab: false, sql: `SELECT 'audit-' || id, ${iso("created_at")}, 'edit', action, 'account', json_extract(metadata_json, '$.contactId'), NULL, NULL, actor_user_id,
      json_object('fields', json_extract(metadata_json, '$.fields'), 'to', json_extract(metadata_json, '$.to'), 'toName', (SELECT m.name FROM account m WHERE m.id = json_extract(audit_events.metadata_json, '$.to')))
    FROM audit_events WHERE action IN ('player.edited', 'player.synced', 'player.manager_set') AND json_valid(metadata_json)` },
  // Issue #266: a direct message, either way (never its text); an announcement is not one player's, so it shows on /activity only.
  { key: "message", playerTab: true, sql: `SELECT 'message-' || m.id, ${iso("m.created_at")}, 'message', m.sender_side, 'contact', ${contactOfAccount("m.player_account_id")}, NULL, m.player_account_id, m.sender_account_id, '{}'
    FROM messages m` },
  { key: "announcement", playerTab: false, sql: `SELECT 'announcement-' || a.id, ${iso("a.created_at")}, 'announcement', a.audience, 'contact', NULL, NULL, a.id, a.author_account_id, json_object('recipients', a.recipient_count)
    FROM announcements a` },
  // Issue #257: a currency switched between live and fixed, or a fixed amount set. Not one player's: /activity only.
  { key: "price", playerTab: false, sql: `SELECT 'price-' || f.id, ${iso("f.at")}, 'price', f.action, 'payment', NULL, NULL, f.row_id, f.actor_id,
      json_object('currency', f.currency, 'to', CASE WHEN f.action = 'mode' AND json_valid(f.detail_json) THEN json_extract(f.detail_json, '$.to') END, 'program', (SELECT r.program FROM price_book_rows r WHERE r.id = f.row_id))
    FROM price_book_fixed_log f` },
  // Issue #307: a Welcome Pack version uploaded in Settings. Not one player's: /activity only.
  { key: "welcome_pack", playerTab: false, sql: `SELECT 'welcome-pack-' || v.id, ${iso("v.uploaded_at")}, 'welcome_pack', 'uploaded', 'contact', NULL, NULL, v.id, v.uploaded_by, json_object('label', v.version_label)
    FROM welcome_pack_versions v` },
  // Issue #279: a deletion request and its anonymisation.
  { key: "privacy", playerTab: true, sql: `SELECT 'privacy-' || e.id, ${iso("e.at")}, 'privacy', e.kind, 'account', ${contactOfAccount("r.account_id")}, NULL, r.id, e.actor_account_id, '{}'
    FROM deletion_request_events e JOIN deletion_requests r ON r.id = e.request_id` },
  // Issue #265: the bi-weekly check-ins: sent, answered, missed, reminder, skips, holds, final notice and Mark complete (never the answers' text).
  { key: "checkin", playerTab: true, sql: `SELECT 'checkin-' || e.id, ${iso("e.at")}, 'checkin', e.kind, 'status', ${contactOfAccount("e.account_id")}, NULL, e.account_id, e.actor_id,
      CASE WHEN json_valid(e.detail_json) THEN e.detail_json ELSE '{}' END FROM checkin_events e` },
  // Issue #593 (spec 7.2): the player's decline of a matched opportunity, then the team's decision on a reason (the table keeps both on one row; the note is never read here). `shown` is the opportunity as the player saw it.
  { key: "decline", playerTab: true, sql: `SELECT 'decline-' || d.id, ${iso("d.created_at")}, 'decline', d.action, 'opportunities', ${contactOfAccount("d.account_id")}, NULL, d.opportunity_id, COALESCE(d.declined_by, d.account_id),
      json_object('reason', d.reason, 'shown', d.shown) FROM opportunity_declines d` },
  { key: "decline", playerTab: true, sql: `SELECT 'decline-decided-' || d.id, ${iso("d.decided_at")}, 'decline', d.decision, 'opportunities', ${contactOfAccount("d.account_id")}, NULL, d.opportunity_id, d.decided_by,
      json_object('reason', d.reason, 'shown', d.shown) FROM opportunity_declines d WHERE d.decision IS NOT NULL` },
  // Issue #268: a partner's opportunity submission, then its Publish or Decline (each once; the audit rows are not read here). Not one player's: /activity only.
  { key: "partner_opportunity", playerTab: false, sql: `SELECT 'partner-opp-' || po.id, ${iso("po.created_at")}, 'partner_opportunity', 'submitted', 'opportunities', NULL, NULL, po.id, po.submitted_by,
      json_object('partner', p.name, 'country', po.country) FROM partner_opportunities po JOIN partners p ON p.id = po.partner_id` },
  { key: "partner_opportunity", playerTab: false, sql: `SELECT 'partner-opp-decided-' || po.id, ${iso("po.decided_at")}, 'partner_opportunity', po.status, 'opportunities', NULL, NULL, po.id, po.decided_by,
      json_object('partner', p.name, 'country', po.country) FROM partner_opportunities po JOIN partners p ON p.id = po.partner_id WHERE po.status <> 'submitted' AND po.decided_at IS NOT NULL` },
  // Issue #329: the GHL sync switch on staging (audit_events rows). Not one player's: /activity only. An expiry is the system's, not the admin's who turned it on.
  { key: "ghl_sync", playerTab: false, sql: `SELECT 'ghl-sync-' || g.id, ${iso("g.created_at")}, 'ghl_sync', g.action, 'account', NULL, NULL, NULL, CASE WHEN g.action = 'ghl_sync.expired' THEN NULL ELSE g.actor_user_id END,
      CASE WHEN json_valid(g.metadata_json) THEN json_object('until', json_extract(g.metadata_json, '$.until')) ELSE '{}' END FROM audit_events g WHERE g.action IN ('ghl_sync.on', 'ghl_sync.off', 'ghl_sync.expired')` },
  // Issue #502: a status the contact sync copied from GHL. The player page lists it too (no other source there shows it); the actor is NULL (System).
  { key: "ghl_status", playerTab: true, sql: `SELECT 'ghl-status-' || e.id, ${iso("e.created_at")}, 'ghl_status', e.to_status, 'status', e.contact_id, NULL, e.contact_id, NULL, json_object('from', e.from_status) FROM player_status_events e` },
  // Issue #478: /launch events (audit_events; the attempt number only) and the admin switch (not one player's: /activity only, through a NULL contact).
  // Issue #503: the launch mode (`launch.mode`, from/to; /activity only) and the Pilot tick (`launch.pilot_on` / `_off`, on the ticked player's page through the contact in the metadata).
  { key: "launch", playerTab: true, sql: `SELECT 'launch-' || l.id, ${iso("l.created_at")}, 'launch', l.action, 'account',
      CASE WHEN l.action LIKE 'launch.pilot_%' THEN json_extract(l.metadata_json, '$.contactId') WHEN l.action LIKE 'launch.%' THEN NULL ELSE ${contactOfAccount("l.affected_user_id")} END, NULL, l.affected_user_id, l.actor_user_id,
      CASE WHEN json_valid(l.metadata_json) THEN json_object('attempt', json_extract(l.metadata_json, '$.attempt'), 'from', json_extract(l.metadata_json, '$.from'), 'to', json_extract(l.metadata_json, '$.to')) ELSE '{}' END
    FROM audit_events l WHERE l.action IN ('launch_code_sent', 'launch_code_failed', 'launch_code_locked', 'launch_completed', 'launch.on', 'launch.off', 'launch.mode', 'launch.pilot_on', 'launch.pilot_off')` },
  // Issue #163: a deleted CV or withdrawn highlight submission (the audit row; the deleted rows' own events are gone). The player page shows it through `activityFrom`.
  { key: "withdrawal", playerTab: false, sql: `SELECT 'withdrawn-' || d.id, ${iso("d.created_at")}, 'withdrawal', d.kind, d.kind, d.contact_id, NULL, d.id, d.actor_account_id, json_object('from', d.from_status)
    FROM player_asset_deletions d WHERE (d.kind <> 'video' OR ${footageOpenSql("d.contact_id")})` },
];

type Raw = { id: string; at: string; source: ActivitySourceKey; kind: string; type: string; contact_id: string | null; submission_id: string | null; ref_id: string | null; actor_id: string | null; detail_json: string | null;
  actor_name: string | null; actor_role: string | null; player_name: string | null };

/**
 * UNION ALL of the sources. D1 allows only a few terms in one compound SELECT, so the sources are joined in nested groups of at most `COMPOUND_LIMIT`; the first term of
 * each level names the columns, so every level keeps the plan source's names.
 */
const COMPOUND_LIMIT = 5;
export function unionSql(parts: readonly string[]): string {
  if (parts.length <= COMPOUND_LIMIT) return parts.join("\nUNION ALL\n");
  const groups: string[] = [];
  for (let index = 0; index < parts.length; index += COMPOUND_LIMIT) groups.push(`SELECT * FROM (${parts.slice(index, index + COMPOUND_LIMIT).join("\nUNION ALL\n")})`);
  return unionSql(groups);
}

/** The union with the actor's account and the player's name (the D1 contact copy; else the linked player account's name). */
function logSql(sources: readonly ActivitySource[]) {
  return `SELECT u.*, a.name AS actor_name, a.role AS actor_role,
      COALESCE(NULLIF(TRIM(pc.first_name || ' ' || pc.last_name), ''), (SELECT pa.name FROM player_account_contacts x JOIN account pa ON pa.id = x.account_id WHERE x.contact_id = u.contact_id LIMIT 1)) AS player_name
    FROM (${unionSql(sources.map(source => source.sql))}) u
    LEFT JOIN account a ON a.id = u.actor_id LEFT JOIN player_contacts pc ON pc.contact_id = u.contact_id`;
}

function toRow(raw: Raw): ActivityRow {
  let detail: Record<string, unknown> = {};
  try { const parsed: unknown = JSON.parse(raw.detail_json ?? "{}"); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) detail = parsed as Record<string, unknown>; } catch { /* a bad row reads as no detail */ }
  return { id: raw.id, at: raw.at, source: raw.source, kind: raw.kind, type: isActivityType(raw.type) ? raw.type : "status", contactId: raw.contact_id, playerName: raw.player_name, submissionId: raw.submission_id,
    refId: raw.ref_id, actorId: raw.actor_id, actorName: raw.actor_name, actorRole: raw.actor_role, detail };
}

/**
 * The player page's extra events (issue #275): the sources `activityFrom` does not cover, for this contact and for the given registrations (a registration not linked to
 * the contact yet is matched by the page through the player's email). Newest first. Staff only: the player's own view never calls this.
 */
export async function playerActivity(database: D1Database, contactId: string, submissionIds: readonly string[] = [], sources: readonly ActivitySource[] = ACTIVITY_SOURCES): Promise<LogEntry[]> {
  const marks = submissionIds.map(() => "?").join(", ");
  const { results } = await database.prepare(`SELECT * FROM (${logSql(sources.filter(source => source.playerTab))}) WHERE contact_id = ?${marks ? ` OR submission_id IN (${marks})` : ""} ORDER BY at DESC, id DESC`)
    .bind(contactId, ...submissionIds).all<Raw>();
  return results.map(raw => describeRow(toRow(raw))).sort(byNewest);
}


/** The end of a business day as a UTC ISO moment: the start of the next day there. `undefined` for a date that does not exist. */
function dayStart(day: string, zone: string, plusDays = 0): string | undefined {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return undefined;
  date.setUTCDate(date.getUTCDate() + plusDays);
  const found = zonedInstant(date.toISOString().slice(0, 10), "00:00", zone);
  return found.ok ? new Date(found.ms).toISOString() : undefined;
}

/**
 * One page of every player's activity for `/activity` (admins only), newest first. Filters: type, player (contact ID), player name (`q`), actor (an account ID,
 * "system" for no actor or "player" for player and parent accounts) and a date range in the business time zone (both ends included).
 */
export async function activityPage(database: D1Database, filters: ActivityFilters, zone = "Asia/Manila", sources: readonly ActivitySource[] = ACTIVITY_SOURCES): Promise<ActivityPage> {
  const where: string[] = [], binds: unknown[] = [];
  if (filters.type) { where.push("type = ?"); binds.push(filters.type); }
  if (filters.contactId) { where.push("contact_id = ?"); binds.push(filters.contactId); }
  if (filters.q) { where.push(containsSql("COALESCE(player_name, '')")); binds.push(filters.q); }
  if (filters.actor === "system") where.push("(actor_id IS NULL OR (actor_role IS NULL AND actor_name IS NULL))");
  else if (filters.actor === "player") where.push("actor_role IN ('player', 'parent')");
  else if (filters.actor) { where.push("actor_id = ?"); binds.push(filters.actor); }
  const from = filters.from && dayStart(filters.from, zone), to = filters.to && dayStart(filters.to, zone, 1);
  if (from) { where.push("at >= ?"); binds.push(from); }
  if (to) { where.push("at < ?"); binds.push(to); }
  const body = `FROM (${logSql(sources)}) WHERE at IS NOT NULL${where.length ? ` AND ${where.join(" AND ")}` : ""}`;
  const total = (await database.prepare(`SELECT COUNT(*) AS total ${body}`).bind(...binds).first<{ total: number }>())?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / filters.size)), page = Math.min(filters.page, pages);
  const { results } = await database.prepare(`SELECT * ${body} ORDER BY at DESC, id DESC LIMIT ? OFFSET ?`).bind(...binds, filters.size, (page - 1) * filters.size).all<Raw>();
  return { entries: results.map(raw => describeRow(toRow(raw))), total, page, pages, size: filters.size };
}

/** The actor filter's choices: System, Player, then every staff, closer and admin account by name. */
export async function actorOptions(database: D1Database): Promise<ActorOption[]> {
  const { results } = await database.prepare("SELECT id, name, email FROM account WHERE role IN ('admin', 'staff', 'closer') ORDER BY lower(name), id").all<{ id: string; name: string | null; email: string }>();
  return [{ value: "system", label: "System" }, { value: "player", label: "Player" }, ...results.map(row => ({ value: row.id, label: row.name?.trim() || row.email }))];
}

/** GET /api/activity: admins only (`workflowDenied`: 401 signed out, 403 any other role). The filters are the query string (`readFilters`). */
export async function activityRoute(request: Request, deps: { database: D1Database; zone?: string }, user: Parameters<typeof workflowDenied>[0]): Promise<Response> {
  const headers = { "cache-control": "no-store" };
  const denial = workflowDenied(user, "activity.view");
  if (denial) return new Response(denial.body, { status: denial.status, headers: { ...Object.fromEntries(denial.headers), ...headers } });
  try { return Response.json(await activityPage(deps.database, readFilters(new URL(request.url).searchParams), deps.zone), { headers }); }
  catch { console.error(JSON.stringify({ event: "activity_log_failed" })); return Response.json({ error: "The activity log could not be loaded. Try again." }, { status: 500, headers }); }
}

export type { ActivityPage, ActivityType, ActorOption };
