import { Effect } from "effect";
import { effectiveRange, levelRange, levelTier, playerTier } from "@/lib/levels";
import type { LevelRange, LevelTier } from "@/lib/levels";
import { MIGRATED_LOCKS, migratedLockReasons } from "@/lib/migrated-access";
import { migratedFit } from "@/lib/migrated-fit";
import { STAFF_ONBOARDING_LOCK_LINE } from "@/lib/onboard-by";
import { REQUEST_STATUS_LABEL } from "@/lib/opportunities";
import type { FitPlayer, LiveOpportunity } from "@/lib/opportunities";
import { decisionTitle, readQueueFilters, requestFit, shownStages } from "@/lib/opportunity-request-queue";
import type { QueueFilters, RequestFit, RequestHistoryItem, RequestSource } from "@/lib/opportunity-request-queue";
import { ANSWER_LABEL } from "@/lib/opportunity-responses";
import type { ResponseAnswer } from "@/lib/opportunity-responses";
import { getPassportRegion } from "@/lib/passport-region";
import { countryName, todayIn } from "@/lib/payment-plan";
import { can } from "@/lib/permissions";
import { migratedContactSql } from "@/lib/player-stage";
import { playerRange, safeUrl } from "@/lib/players";
import { ageOn } from "@/lib/registration";
import { hostedCvPage } from "@/lib/cv";
import { ghlBalanceState, storedBalance } from "@/lib/ghl-balance";
import { ForbiddenError, NotFoundError, UnauthorizedError, runEffectRoute } from "./effect-http";
import { OPPORTUNITY_COLUMNS, toOpportunity } from "./journey-admin";
import type { OpportunityRecord } from "./journey-admin";
import { anonymisedAccountSql, contactAnonymisedSql } from "./anonymised-contact";
import { ownContactSql } from "./contact-ownership";
import { completedAccountSql } from "./migrated-access";
import { ghlCvFieldsSql, migratedCvApproved, migratedFitSql, portalCvSql } from "./migrated-fit";
import { onboardStateOf } from "./onboard-by";
import { ADMIN_REQUEST_COLUMNS, ADMIN_REQUEST_FROM, GUARDIAN_SQL, MATCHED_SQL, STAFF_LOCK_LINES, adminRequest, mismatchCountSql, readDecisions, readPause, readRequestLock } from "./opportunity-requests";
import type { AdminRequest, AdminRequestDb, LockReason, RequestPause } from "./opportunity-requests";
import { readResponses } from "./opportunity-responses";
import { accountNotFullyPaidSql } from "./plan-paid";
import { rowToPlayer } from "./players-store";
import type { sessionUser } from "./session-user";
import { ledgerOwing, youtubeLinksFor } from "./shortlist";
import { containsSql } from "./sql-text";
import { planProfile } from "./unpaid-home";

/**
 * Issue #862: the Player requests tab of Opportunities: one page of the list and the preview of one request. Reads only, for `opportunities.manage`
 * (admins and Recruitment staff). Status changes stay in server/opportunity-requests.ts. Logs carry an event name only.
 */
const DEFAULT_ZONE = "Asia/Manila";
const ID = /^[A-Za-z0-9-]{1,64}$/;

/* ---------- The players' side, for a whole page at once ---------- */

export type RequesterFacts = {
  player: FitPlayer; /** Issue #844: the level as staff read it (`effectiveRange`); it ends at `player.tier`. */ range: LevelRange | null; /** The team counts these toward the automatic pause. */ mismatches: number; paused: boolean;
  /** Send to club is refused for money: the same rule as `changeRequestStatus`. */ unpaid: boolean;
  /** Why the player cannot send requests, other than the money: the staff lines. */ locked: string[];
  cvUrl: string; videoUrl: string; tmUrl: string; /** The contact the profile was read from. */ contactId: string | null;
  /** Nothing of the profile is shown. */ anonymised: boolean; /** Anonymised, and no CV file was attached since. */ cvRemoved: boolean;
};
type FactsRow = {
  id: string; contact_id: string | null; anonymised: number; cv_removed: number; list_json: string | null; level_from: string | null; level_to: string | null; completed: number; not_fully_paid: number; mismatches: number; paused_at: string | null;
  submission_id: string | null; submission_status: string | null; playing_level: string | null; profile_json: string | null; offer_zone: string | null; offer_expires_on: string | null; profile_live_at: string | null;
  migrated_status: string | null; migrated_json: string | null; migrated_fit: string | null; migrated_ledger: number; portal_cv: number; ghl_cv_fields: string | null; youtube: number;
};
/**
 * The contact whose stored copy is the player's profile: their login link's, else the newest registration's that is provably their own (issue #722: a match by guardian details can point
 * at a sibling's contact), else none, and then the page shows no profile. Matching reads the newest registration's contact (`accountTier`), so its level can differ for such a player.
 */
const PROFILE_CONTACT = `COALESCE((SELECT cl.contact_id FROM player_account_contacts cl WHERE cl.account_id = ids.id),
  (SELECT cs.ghl_contact_id FROM onboarding_submissions cs WHERE cs.player_account_id = ids.id AND cs.ghl_contact_id IS NOT NULL AND ${ownContactSql("cs.ghl_contact_id", "ids.id")}
    ORDER BY cs.submitted_at DESC, cs.rowid DESC LIMIT 1))`;
/**
 * The profile of an anonymised player is not read: anonymising leaves GHL's copy (`list_json`) and the saved level range in place, with their links and details. The rule is Player Detail's (issue #727), and the
 * account's own erasure. As there, a CV file attached again after it is a real one (`cv_removed`).
 */
const FACTS_SQL = `WITH ids AS (SELECT DISTINCT value AS id FROM json_each(?1)),
    whose AS (SELECT ids.id, ${PROFILE_CONTACT} AS contact_id FROM ids),
    known AS (SELECT w.id, w.contact_id, ${anonymisedAccountSql("w.id")} OR ${contactAnonymisedSql("w.contact_id", "COALESCE((SELECT lower(pc.email) FROM player_contacts pc WHERE pc.contact_id = w.contact_id), '')")} AS anonymised FROM whose w)
  SELECT ids.id, ids.contact_id, ids.anonymised, ids.anonymised AND NOT EXISTS (SELECT 1 FROM player_cvs rv WHERE rv.contact_id = ids.contact_id AND rv.file_key IS NOT NULL) AS cv_removed,
    CASE WHEN NOT ids.anonymised THEN c.list_json END AS list_json, lr.level_from, lr.level_to, ${completedAccountSql("ids.id")} AS completed, ${accountNotFullyPaidSql("ids.id")} AS not_fully_paid, ${mismatchCountSql("ids.id")} AS mismatches,
    (SELECT z.paused_at FROM opportunity_request_pauses z WHERE z.account_id = ids.id) AS paused_at,
    t.id AS submission_id, t.status AS submission_status, tp.playing_level, tp.profile_json, tp.offer_zone, tp.offer_expires_on, tx.profile_live_at,
    m.status AS migrated_status, m.list_json AS migrated_json, CASE WHEN m.contact_id IS NOT NULL THEN ${migratedFitSql("m")} END AS migrated_fit,
    EXISTS (SELECT 1 FROM payments pay JOIN onboarding_submissions os ON os.id = pay.submission_id WHERE os.player_account_id = ids.id OR (os.player_account_id IS NULL AND os.ghl_contact_id = m.contact_id)) AS migrated_ledger,
    ${portalCvSql("m")} AS portal_cv, CASE WHEN m.contact_id IS NOT NULL THEN ${ghlCvFieldsSql("m")} END AS ghl_cv_fields,
    EXISTS (SELECT 1 FROM player_videos v JOIN player_video_youtube y ON y.video_id = v.id WHERE v.ghl_contact_id = m.contact_id) AS youtube
  FROM known ids LEFT JOIN player_contacts c ON c.contact_id = ids.contact_id LEFT JOIN player_level_ranges lr ON lr.contact_id = ids.contact_id AND NOT ids.anonymised
    LEFT JOIN onboarding_submissions t ON t.id = (SELECT n.id FROM onboarding_submissions n JOIN payment_plans np ON np.submission_id = n.id WHERE n.player_account_id = ids.id AND n.flow_version = 2
      ORDER BY n.submitted_at DESC, n.rowid DESC LIMIT 1)
    LEFT JOIN payment_plans tp ON tp.submission_id = t.id LEFT JOIN payment_plan_extras tx ON tx.submission_id = t.id
    LEFT JOIN player_contacts m ON m.contact_id = (SELECT l.contact_id FROM player_account_contacts l WHERE l.account_id = ids.id) AND ${migratedContactSql("m")}`;

type ReadDeps = { database: D1Database; zone?: string; now?: () => number };
const snapshot = (contactId: string, json: string | null, nowMs: number) => rowToPlayer({ contact_id: contactId, first_name: "", last_name: "", list_json: json ?? "{}" }, new Date(nowMs));
const storedLevel = (json: string | null): LevelTier | null => { try { return levelTier((JSON.parse(json ?? "{}") as { level?: string }).level); } catch { return null; } };
/** Primary and Secondary Position as stored, without `Position/s` (`rowToPlayer` puts it in their place). */
const storedPositions = (json: string | null): string[] => { try { const { positions } = JSON.parse(json ?? "{}") as { positions?: unknown }; return Array.isArray(positions) ? positions.map(String) : []; } catch { return []; } };
const balanceOf = (json: string | null) => { try { return ghlBalanceState(storedBalance((JSON.parse(json ?? "{}") as { balance?: unknown }).balance)); } catch { return null; } };

/** The facts of every player on a page of requests, in at most two reads whatever their number (never `requestLock` or `migratedOwing` per row). */
export async function requesterFacts(deps: ReadDeps, accountIds: readonly string[]): Promise<Map<string, RequesterFacts>> {
  if (!accountIds.length) return new Map();
  const nowMs = (deps.now ?? Date.now)(), zone = deps.zone ?? DEFAULT_ZONE;
  const { results } = await deps.database.prepare(FACTS_SQL).bind(JSON.stringify(accountIds)).all<FactsRow>();
  const balances = new Map(results.map(row => [row.id, row.migrated_status === null ? null : balanceOf(row.migrated_json)]));
  // A migrated player with no GHL balance owes what the old ledger says.
  const owing = await ledgerOwing(deps.database, results.filter(row => row.migrated_status !== null && !balances.get(row.id) && row.migrated_ledger === 1).map(row => row.id));
  return new Map(results.map((row): [string, RequesterFacts] => {
    const gone = row.anonymised === 1, lead = planProfile(gone ? null : row.profile_json), copy = row.contact_id && !gone ? snapshot(row.contact_id, row.list_json, nowMs) : null;
    const passports = copy?.passportCountry.length ? copy.passportCountry : lead.passports, today = todayIn(row.offer_zone || zone, nowMs);
    const migrated = row.migrated_status !== null, owes = (balances.get(row.id)?.owingMinor ?? 0) > 0 || owing.has(row.id);
    const missing = migrated ? migratedLockReasons({ status: row.migrated_status!, cvApproved: migratedCvApproved(row), videoLinked: row.youtube === 1 || !!snapshot("", row.migrated_json, nowMs).videoUrl,
      levelKnown: playerTier(storedLevel(row.migrated_json), row.playing_level) !== null }).filter(reason => reason !== "membership_completed") : [];
    const late = !!row.submission_id && onboardStateOf({ id: row.submission_id, status: row.submission_status ?? "", offer_expires_on: row.offer_expires_on, offer_zone: row.offer_zone, profile_live_at: row.profile_live_at }, zone, nowMs).overdue;
    // `Position/s` alone counts for a migrated player only (issue #876); anyone else keeps the plan's positions.
    const main = gone ? [] : storedPositions(row.list_json);
    const player: FitPlayer = migrated && !gone ? migratedFit({ list_json: row.migrated_json, fit_json: row.migrated_fit }, today).player
      : { positions: main.length ? main : lead.positions, passport: getPassportRegion(passports), tier: gone ? null : playerTier(copy?.level, row.playing_level), age: ageOn(lead.dateOfBirth, today) ?? copy?.age ?? null };
    return [row.id, {
      player, range: effectiveRange(player.tier, levelRange(row.level_from, row.level_to), copy && playerRange(copy)),
      mismatches: row.mismatches, paused: !!row.paused_at, unpaid: row.not_fully_paid === 1 || owes,
      locked: [...(row.completed === 1 ? [MIGRATED_LOCKS.membership_completed.staff] : []), ...missing.map(reason => MIGRATED_LOCKS[reason].staff), ...(late ? [STAFF_ONBOARDING_LOCK_LINE] : []),
        ...(row.paused_at ? ["Requests paused by the team or after 3 Not a fit"] : [])],
      cvUrl: safeUrl(copy?.cvUrl), videoUrl: safeUrl(copy?.videoUrl), tmUrl: safeUrl(copy?.tmUrl), contactId: row.contact_id, anonymised: gone, cvRemoved: row.cv_removed === 1,
    }];
  }));
}

/* ---------- The list ---------- */

export type QueueRow = AdminRequest & { fit: RequestFit; passportNeed: LiveOpportunity["passport"]; mismatches: number; paused: boolean; unpaid: boolean; locked: string[] };
export type RequestQueuePage = { rows: QueueRow[]; total: number; page: number; pages: number; size: number; /** The countries that have a request, for the filter. */ countries: string[]; /** The server's clock, for the waiting times. */ now: string };

/** The stage of request `r` with its response `x` at the bound time, as `requestStage` decides it. */
const stageSql = (now: string) => `CASE WHEN r.status <> 'sent_to_club' OR x.request_id IS NULL THEN r.status WHEN x.answer IS NOT NULL THEN x.answer WHEN x.deadline_at <= ${now} THEN 'no_response' ELSE 'club_responded' END`;
const SOURCE_SQL: Record<RequestSource, string> = {
  guardian: GUARDIAN_SQL, matched: `(NOT ${GUARDIAN_SQL} AND ${MATCHED_SQL})`, player: `(NOT ${GUARDIAN_SQL} AND NOT ${MATCHED_SQL})`,
};
const LIST_FROM = `${ADMIN_REQUEST_FROM} LEFT JOIN opportunity_responses x ON x.request_id = r.id`;

/** The one WHERE of the count and the page. Its values go to `?1` (the time) and up. */
function queueWhere(filters: QueueFilters, at: string, countries: readonly string[]): { where: string; values: string[] } {
  const values = [at], bind = (value: string) => `?${values.push(value)}`, parts: string[] = [];
  const stages = shownStages(filters);
  if (stages) parts.push(`${stageSql("?1")} IN (SELECT value FROM json_each(${bind(JSON.stringify(stages))}))`); else parts.push("?1 IS NOT NULL");
  if (filters.source) parts.push(SOURCE_SQL[filters.source]);
  if (filters.country) parts.push(`o.country = ${bind(filters.country)}`);
  if (filters.q) {
    const term = bind(filters.q), wanted = filters.q.toLowerCase(), named = countries.filter(code => countryName(code).toLowerCase().includes(wanted));
    parts.push(`(${["a.name", "o.division", "o.timing"].map(column => containsSql(column, term)).join(" OR ")} OR o.country IN (SELECT value FROM json_each(${bind(JSON.stringify(named))})))`);
  }
  return { where: `WHERE ${parts.join(" AND ")}`, values };
}

/** One page of the requests: unanswered first, the longest wait leading, then the rest by their last change. Every request is reachable: there is no row cap. */
export async function requestQueuePage(deps: ReadDeps, filters: QueueFilters): Promise<RequestQueuePage> {
  const { database } = deps, nowMs = (deps.now ?? Date.now)(), at = new Date(nowMs).toISOString();
  const countries = (await database.prepare("SELECT DISTINCT o.country FROM opportunity_requests r JOIN opportunities o ON o.id = r.opportunity_id").all<{ country: string }>()).results.map(row => row.country)
    .sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const { where, values } = queueWhere(filters, at, countries);
  const total = (await database.prepare(`SELECT COUNT(*) AS n ${LIST_FROM} ${where}`).bind(...values).first<{ n: number }>())?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / filters.size)), page = Math.min(filters.page, pages);
  const { results } = await database.prepare(`SELECT ${ADMIN_REQUEST_COLUMNS}, o.level_tier, o.passport, o.age_min, o.age_max ${LIST_FROM} ${where}
    ORDER BY r.status = 'requested' DESC, CASE WHEN r.status = 'requested' THEN r.created_at END ASC, r.status_at DESC, r.id LIMIT ?${values.length + 1} OFFSET ?${values.length + 2}`)
    .bind(...values, filters.size, (page - 1) * filters.size).all<AdminRequestDb & { level_tier: string; passport: LiveOpportunity["passport"]; age_min: number | null; age_max: number | null }>();
  const [responses, facts] = await Promise.all([readResponses(database, results.map(row => row.id)), requesterFacts(deps, results.map(row => row.account_id))]);
  return {
    rows: results.map(row => {
      const found = facts.get(row.account_id)!;
      return { ...adminRequest(row, responses, nowMs), fit: requestFit({ levelTier: levelTier(row.level_tier) ?? row.level_tier, passport: row.passport, ageMin: row.age_min, ageMax: row.age_max }, found.player, found.range),
        passportNeed: row.passport, mismatches: found.mismatches, paused: found.paused, unpaid: found.unpaid, locked: found.locked };
    }),
    total, page, pages, size: filters.size, countries, now: at,
  };
}

/* ---------- The preview ---------- */

export type RequestPreview = {
  request: AdminRequest; role: LiveOpportunity; fit: RequestFit; positions: string[]; mismatches: number; pause: RequestPause; unpaid: boolean;
  /** Every reason the player cannot send requests, the same as on their page. */ locks: { reason: LockReason; line: string }[];
  /** The hosted CV page, else the CV address saved on the player; never the CV Review file, which Recruitment staff cannot open. */ cvHref: string | null; videoHref: string | null; transfermarktHref: string | null;
  history: RequestHistoryItem[]; now: string;
};
export type PreviewDeps = ReadDeps & { /** Whether `/cv/<contact id>` shows a CV now. */ hostedCv: (contactId: string) => Promise<boolean> };

export async function requestPreview(deps: PreviewDeps, requestId: string): Promise<RequestPreview | null> {
  const { database } = deps, nowMs = (deps.now ?? Date.now)();
  const row = ID.test(requestId) ? await database.prepare(`SELECT ${ADMIN_REQUEST_COLUMNS} ${ADMIN_REQUEST_FROM} WHERE r.id = ?`).bind(requestId).first<AdminRequestDb>() : null;
  if (!row) return null;
  const [role, responses, facts, pause, lock] = await Promise.all([
    database.prepare(`SELECT ${OPPORTUNITY_COLUMNS} FROM opportunities WHERE id = ?`).bind(row.opportunity_id).first<OpportunityRecord>().then(found => toOpportunity(found!)),
    readResponses(database, [requestId]), requesterFacts(deps, [row.account_id]).then(found => found.get(row.account_id)!), readPause(database, row.account_id), readRequestLock(deps, row.account_id),
  ]);
  const request = adminRequest(row, responses, nowMs), contactId = facts.contactId;
  const [hosted, youtube, history] = await Promise.all([
    contactId && !facts.cvRemoved ? deps.hostedCv(contactId).catch(() => { console.error(JSON.stringify({ event: "opportunity_preview_cv_failed" })); return false; }) : false,
    contactId && !facts.anonymised ? youtubeLinksFor(database, [contactId]) : {} as Record<string, string>, requestHistory(database, request),
  ]);
  return {
    request, role, fit: requestFit(role, facts.player, facts.range), positions: [...facts.player.positions], mismatches: facts.mismatches, pause, unpaid: facts.unpaid,
    locks: lock.locked ? lock.reasons.map(item => ({ reason: item.reason, line: STAFF_LOCK_LINES[item.reason] })) : [],
    cvHref: hosted && contactId ? hostedCvPage(contactId) : externalCv(facts.cvUrl), videoHref: safeUrl(youtube[contactId ?? ""]) || facts.videoUrl || null, transfermarktHref: facts.tmUrl || null,
    history, now: new Date(nowMs).toISOString(),
  };
}
const externalCv = (url: string) => url && !new URL(url).pathname.startsWith("/api/") ? url : null;

type HistoryFacts = {
  requested_by: string | null; status_by_name: string | null; matched_by_name: string | null; responded_at: string | null; responded_by_name: string | null; answer: ResponseAnswer | null; answered_at: string | null; deadline_at: string | null;
};
/** What is stored about one request, newest first. An older request of a migrated player has no event log, so only its dates and its status are known. */
async function requestHistory(database: D1Database, request: AdminRequest): Promise<RequestHistoryItem[]> {
  const staff = (id: string) => `(SELECT n.name FROM account n WHERE n.id = ${id})`;
  const [facts, decisions, events] = await Promise.all([
    database.prepare(`SELECT r.requested_by, ${staff("r.status_by")} AS status_by_name, x.responded_at, ${staff("x.responded_by")} AS responded_by_name, x.answer, x.answered_at, x.deadline_at,
        (SELECT ${staff("COALESCE(p.matched_by, p.created_by)")} FROM opportunity_presentations p WHERE p.opportunity_id = r.opportunity_id AND p.account_id = r.account_id AND p.kind = 'matched') AS matched_by_name
      FROM opportunity_requests r LEFT JOIN opportunity_responses x ON x.request_id = r.id WHERE r.id = ?`).bind(request.id).first<HistoryFacts>(),
    readDecisions(database, [request.id]),
    database.prepare(`SELECT e.id, e.at, e.kind, e.actor_user_id, a.name, CASE WHEN json_valid(e.detail_json) THEN json_extract(e.detail_json, '$.to') END AS status
      FROM plan_events e JOIN onboarding_submissions s ON s.id = e.submission_id LEFT JOIN account a ON a.id = e.actor_user_id
      WHERE s.player_account_id = ? AND e.kind IN ('opportunity_request_status', 'opportunity_response_answered') AND CASE WHEN json_valid(e.detail_json) THEN json_extract(e.detail_json, '$.requestId') END = ?`)
      .bind(request.accountId, request.id).all<{ id: string; at: string; kind: string; actor_user_id: string | null; name: string | null; status: AdminRequest["status"] | null }>().then(found => found.results),
  ]);
  const item = (id: string, at: string, title: string, by: string | null | undefined, rest: Partial<RequestHistoryItem> = {}): RequestHistoryItem => ({ id, at, title, by: by?.trim() || "Staff", note: null, status: null, ...rest });
  const items: RequestHistoryItem[] = decisions.map(row => item(row.id, row.at, decisionTitle(row.status), row.by, { note: row.note, status: row.status }));
  const known = new Set(items.map(row => row.at));
  for (const event of events) if (event.kind === "opportunity_request_status" && event.status && event.status in REQUEST_STATUS_LABEL && !known.has(event.at)) items.push(item(event.id, event.at, decisionTitle(event.status), event.name, { status: event.status }));
  const team = request.source === "matched";
  if (facts?.responded_at && !team) items.push(item("responded", facts.responded_at, "Club responded", facts.responded_by_name));
  if (facts?.answer && facts.answered_at) {
    const answered = events.find(event => event.kind === "opportunity_response_answered");
    const by = answered?.actor_user_id && answered.actor_user_id !== request.accountId ? `${answered.name?.trim() || "Guardian"} (guardian)` : request.playerName;
    items.push(item("answered", facts.answered_at, `Answered ${ANSWER_LABEL[facts.answer]}`, by));
  }
  if (request.stage === "no_response" && facts?.deadline_at) items.push(item("expired", facts.deadline_at, "No response by the deadline", "System"));
  if (request.status !== "requested" && request.statusAt !== request.createdAt && !items.some(row => row.status === request.status)) items.push(item("status", request.statusAt, decisionTitle(request.status), facts?.status_by_name, { status: request.status }));
  items.push(item("created", request.createdAt, team ? "Matched to the player" : "Requested", team ? facts?.matched_by_name : request.guardianName ? `${request.guardianName} (guardian)` : request.playerName));
  return items.sort((a, b) => b.at.localeCompare(a.at));
}

/* ---------- Routes ---------- */

type Viewer = Awaited<ReturnType<typeof sessionUser>>;
const NO_STORE = { headers: { "cache-control": "private, no-store" } };
/** Signed in, active, and `opportunities.manage`: admins and Recruitment staff. */
const staffOnly = (user: Viewer) => Effect.gen(function* () {
  if (!user || user.status !== "active") return yield* Effect.fail(new UnauthorizedError());
  if (user.mustChangePassword || !can(user, "opportunities.manage")) return yield* Effect.fail(new ForbiddenError());
});

/** GET /api/opportunity-requests: one page, by the same keys the page keeps in its address. */
export const requestQueueRoute = (request: Request, deps: () => Promise<ReadDeps>, user: Viewer): Promise<Response> => runEffectRoute(Effect.gen(function* () {
  yield* staffOnly(user);
  const params = new URL(request.url).searchParams;
  return Response.json(yield* Effect.promise(async () => requestQueuePage(await deps(), readQueueFilters(params))), NO_STORE);
}), { event: "opportunity_queue_failed" });

/** GET /api/opportunity-requests/<id>: everything the preview shows, with the staff-only notes. */
export const requestPreviewRoute = (deps: () => Promise<PreviewDeps>, user: Viewer, requestId: string): Promise<Response> => runEffectRoute(Effect.gen(function* () {
  yield* staffOnly(user);
  const preview = yield* Effect.promise(async () => requestPreview(await deps(), requestId));
  if (!preview) return yield* Effect.fail(new NotFoundError({ message: "This request was not found." }));
  return Response.json(preview, NO_STORE);
}), { event: "opportunity_preview_failed" });
