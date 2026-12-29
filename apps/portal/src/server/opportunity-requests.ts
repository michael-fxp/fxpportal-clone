import { actorIdOf } from "@/lib/portal-context";
import {
  AUTO_PAUSE_REASON, CLUB_OUTREACH_UNPAID_REFUSAL, KIND_LABEL, PLAN_NOT_PAID_MESSAGE, PLAN_NOT_PAID_TITLE, PROGRAM_PAUSED_MESSAGE, PROGRAM_PAUSED_TITLE, PROGRAM_PAUSE_DAYS, STAFF_PLAN_NOT_PAID_LINE, STAFF_PROGRAM_PAUSED_LINE, REQUEST_TICK, PAYMENT_HREF, STAFF_LOCK_LINE, overdueLockMessage, MISMATCH_PAUSE_AT, PAUSE_NOTICE_TITLE, REQUEST_NOTICE_TITLE, UNPAUSE_NOTICE_TITLE, REQUEST_ARCHIVED_REFUSAL, REQUEST_CHANGED_REFUSAL, REQUEST_NOTE_ANONYMISED, REQUEST_CLOSED_REFUSAL, REQUEST_COMPLETED_REFUSAL, REQUEST_NOTE_MAX, REQUEST_NOTE_REPEATED, fitsOpportunity, isAdminRequestStatus, levelHint,
  liveOpportunityCard, newFitCount, openOpportunities, positionsText, requestAdminHref, storedPositions,
} from "@/lib/opportunities";
import type { AdminRequestStatus, FitPlayer, LiveOpportunityCard, OpportunityPlayer, RequestStatus } from "@/lib/opportunities";
import { ageOn } from "@/lib/registration";
import { getPassportRegion } from "@/lib/passport-region";
import { savedRegions } from "@/lib/player-goals";
import { addDays, countryName, todayIn } from "@/lib/payment-plan";
import { regionOf } from "@/lib/regions";
import type { RegionMapping } from "@/lib/regions";
import { rolePreview } from "@/lib/role-preview";
import type { RolePreview } from "@/lib/role-preview";
import { countryRegions, openOpportunityRows, previewRoles } from "./journey-admin";
import { moveStageAfter } from "./player-stage";
import { JOURNEY_PLAN_SQL, planProfile } from "./unpaid-home";
import type { JourneyPlan } from "./unpaid-home";
import { accountForContact } from "./player-stage";
import { workflowDenied } from "./player-workflow";
import { accountAnonymised, anonymisedAccountSql } from "./anonymised-contact";
import { requireSameOrigin } from "./security";
import { instalmentTitle, playerPlan, secondPayment, secondZone } from "./payment-flow";
import { secondPaymentOverdue } from "@/lib/payment-plan";
import { ONBOARDING_HREF, ONBOARDING_LOCK_MESSAGE, ONBOARDING_OVERDUE, STAFF_ONBOARDING_LOCK_LINE } from "@/lib/onboard-by";
import { onboardState } from "./onboard-by";
import { MATCHED_WAITING_LABEL, MATCHED_WAITING_STAFF_LABEL, requestStage, stageLabel } from "@/lib/opportunity-responses";
import { judgedLevel, matchedOpportunityIds, OPPORTUNITY_CHANGED, playerDeclines, playerPresentations, readGuarantee, STILL_AS_JUDGED, WITH_REQUEST } from "./opportunity-record";
import type { AdminDecline } from "./opportunity-record";
import { OPPORTUNITY_RECIPIENTS, REQUEST_ADMIN_NOTICE_KIND } from "./opportunity-work";
import type { PresentationRow } from "@/lib/opportunity-presentations";
import type { GuaranteeState } from "@/lib/opportunity-decline";
import type { RequestStage, ResponseState } from "@/lib/opportunity-responses";
import { closeResponseStatements, markClubResponded, opportunityLine, readResponses } from "./opportunity-responses";
import { playerDate } from "@/lib/dates";
import type { ResponseDeps } from "./opportunity-responses";
import type { RequestSource } from "@/lib/opportunity-request-queue";
import { can } from "@/lib/permissions";
import { STAFF_BALANCE_LOCK_LINE } from "@/lib/shortlist";
import { balanceLock, migratedOwing, settleCard } from "./shortlist";
import { clubOutreachRefusal } from "@/lib/ghl-balance";
import { accountNotFullyPaid, submissionNotFullyPaid } from "./plan-paid";
import { migratedFit, migratedRegions } from "@/lib/migrated-fit";
import { MIGRATED_LOCKS } from "@/lib/migrated-access";
import type { MigratedLockReason } from "@/lib/migrated-access";
import { accountCompleted, completedAccountSql, migratedLocks } from "./migrated-access";
import { accountFitRow } from "./migrated-fit";
import { accountTier } from "./player-tier";
import { LEVEL_BLOCK_MESSAGE } from "@/lib/levels";
import type { SettleCard } from "./shortlist";

/**
 * Issue #231: live opportunity requests (migration 0065). A live player requests an open opportunity that fits them, once; an admin sets Sent to club, Not a fit or Closed on the
 * Opportunities log, and each change sends the player a bell notification. Requests and status changes are logged to `plan_events` on the player's newest submission (none for an
 * old-flow player without one). At 3 "Not a fit" since the last unpause the player's requests pause by themselves; an admin pauses and unpauses by hand with a reason.
 * The server refuses a request while paused. Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const NO_STORE = { "cache-control": "no-store" };
const ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * The player's side of the fit and the ranking: positions, passport and tier as #179, the age from the registration date of birth, the target regions. Issue #876: a migrated
 * player has no registration, so all of it comes from their own GHL contact (`migratedFit`), never from `profile`.
 */
export type FitContext = { player: FitPlayer; regions: string[]; mapping: RegionMapping };
export async function fitContext(database: D1Database, accountId: string, profile: { positions: readonly string[]; passports: readonly string[] }, zone: string,
  nowMs: number): Promise<FitContext> {
  const [plan, own] = await Promise.all([database.prepare(JOURNEY_PLAN_SQL).bind(accountId).first<JourneyPlan>(), accountFitRow(database, accountId)]);
  const today = todayIn(plan?.offer_zone || zone, nowMs), lead = planProfile(plan?.profile_json);
  const mapping = await countryRegions(database).catch(() => { log("opportunity_regions_failed"); return regionOf; });
  if (own) { const fit = migratedFit(own, today); return { player: fit.player, regions: migratedRegions(fit, mapping), mapping }; }
  const positions = profile.positions.length ? profile.positions : lead.positions, passports = profile.passports.length ? profile.passports : lead.passports;
  return {
    // Issue #635: the GHL tier first (the level an admin sets), then the plan's.
    player: { positions, passport: getPassportRegion(passports), tier: await accountTier(database, accountId, plan?.playing_level), age: ageOn(lead.dateOfBirth, today) ?? null },
    regions: savedRegions(plan?.regions_json), mapping,
  };
}

export type RequestPause = { paused: boolean; reason: string | null; automatic: boolean; pausedAt: string | null };
type PauseRow = { paused_at: string | null; paused_by: string | null; reason: string | null; unpaused_at: string | null };
export async function readPause(database: D1Database, accountId: string): Promise<RequestPause> {
  const row = await database.prepare("SELECT paused_at, paused_by, reason, unpaused_at FROM opportunity_request_pauses WHERE account_id = ?").bind(accountId).first<PauseRow>();
  return row?.paused_at ? { paused: true, reason: row.reason, automatic: !row.paused_by, pausedAt: row.paused_at } : { paused: false, reason: null, automatic: false, pausedAt: null };
}


/* ---------- Issue #264: the request lock ---------- */

/**
 * Why requests are locked; `requestLock` is the one place that decides. Issue #276 adds the onboarding lock as the second reason; issue #297 the balance as the third;
 * issue #502 the migrated player's four (membership paused or completed, no approved CV, no linked video).
 */
export type LockReason = "payment_overdue" | "onboarding_overdue" | "balance_outstanding" | "plan_not_paid" | "program_paused" | MigratedLockReason;
export type LockItem = { reason: LockReason; message: string; title: string; href: string };
/** Issue #502: `reasons` is every reason that holds, in the order the player reads them; the item's own fields are the first one (what Home's one thing today shows). */
export type RequestLock = { locked: false } | (LockItem & { locked: true; reasons: LockItem[] });
const UNLOCKED: RequestLock = { locked: false };
/** The lock of a list of reasons: unlocked when empty, else the first reason leads. */
export const lockOf = (reasons: readonly LockItem[]): RequestLock => (reasons.length ? { locked: true, ...reasons[0], reasons: [...reasons] } : UNLOCKED);
/** Issue #502: the player's line in the API's 409 and the page: every reason's line, in order. */
export const lockMessage = (lock: RequestLock) => (lock.locked ? lock.reasons.map(item => item.message).join(" ") : "");

/**
 * Issue #264 (owner decision 25 Nov 2026, reversed by issue #598, R3.1 spec 4.7: a split or Custom plan is locked until fully paid, `plan_not_paid`): requests lock while the payment now payable is overdue
 * (`secondPaymentOverdue`, #186: from the day after its due date until it is recorded in full). Recording it in full lifts the lock with no staff action. Old-flow players and plans
 * with nothing left to pay are never locked. The first time an instalment locks, `opportunity_requests_locked` is logged in `plan_events` (once per instalment, conditional insert).
 */
/**
 * Issue #276 (owner decision 25 Nov 2026): the second reason. A paid player (Funds received) not complete (profile not live) after the onboard-by date (`offer_expires_on`, calendar
 * days in the offer's zone). Computed, so it lifts as soon as onboarding is complete. The overdue payment comes first: it is the one the player must clear to keep the plan.
 * Its `plan_events` rows (start and lift) and the staff alert come from the cron (`runOnboardByJobs`).
 */
/**
 * Issue #297 (owner decision 26 Nov 2026): the third reason, behind `shortlist_v1`. An old-flow player with a balance (some or none of the price verified) or an unpaid plan
 * (`balanceLock`, server/shortlist.ts). A new-flow split or Custom plan with payment 1 in is not locked by it (the 25 Nov rule above). Computed, with no event.
 */
/**
 * Issue #502 (epic #500 decisions 3 and 4): a migrated player (no new-flow plan) is also locked by a Paused or Completed membership, no approved CV and no linked video
 * (`migratedLocks`). Every reason that holds is returned (`reasons`), so the 409, Home, Opportunities and the staff lines list them all: the membership first, then the
 * balance, then what is missing. Computed, with no event.
 */
type LockDeps = { database: D1Database; zone?: string; now?: () => number };
/** Issue #793: a completed player is locked however they were onboarded, with or without a payment plan; the membership leads, any other reason follows. */
export const requestLock = (deps: LockDeps, accountId: string): Promise<RequestLock> => lockWith(deps, accountId, logOverdue);
/** Issue #862: the same lock, read only: it does not log the first overdue instalment. For staff reads (GET). */
export const readRequestLock = (deps: LockDeps, accountId: string): Promise<RequestLock> => lockWith(deps, accountId);
type OverdueInstalment = { submissionId: string; seq: number; dueOn: string | null; nowMs: number };
async function lockWith(deps: LockDeps, accountId: string, onOverdue?: (database: D1Database, overdue: OverdueInstalment) => Promise<unknown>): Promise<RequestLock> {
  const [lock, completed] = await Promise.all([planLock(deps, accountId, onOverdue), accountCompleted(deps.database, accountId)]);
  const reasons = lock.locked ? lock.reasons.filter(item => completed || item.reason !== "membership_completed") : [];
  if (!completed || reasons.some(item => item.reason === "membership_completed")) return lockOf(reasons);
  const { title, message, href } = MIGRATED_LOCKS.membership_completed;
  return lockOf([{ reason: "membership_completed", title, message, href }, ...reasons]);
}
const logOverdue = (database: D1Database, { submissionId, seq, dueOn, nowMs }: OverdueInstalment) =>
  database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'opportunity_requests_locked',NULL,?
    WHERE NOT EXISTS (SELECT 1 FROM plan_events WHERE submission_id = ? AND kind = 'opportunity_requests_locked' AND json_extract(detail_json, '$.seq') = ?)`)
    .bind(crypto.randomUUID(), submissionId, new Date(nowMs).toISOString(), JSON.stringify({ reason: "payment_overdue", seq, dueOn }), submissionId, seq)
    .run().catch(() => log("opportunity_lock_log_failed"));
/** Every other reason: the payment, the onboarding date, the balance and what a migrated player misses. */
async function planLock(deps: LockDeps, accountId: string, onOverdue?: Parameters<typeof lockWith>[2]): Promise<RequestLock> {
  const database = deps.database, plan = await playerPlan(database, accountId);
  const nowMs = (deps.now ?? Date.now)(), zone = deps.zone ?? "Asia/Manila";
  const balance = async (): Promise<LockItem[]> => { const lock = await balanceLock({ database, zone, now: () => nowMs }, accountId); return lock ? [{ reason: lock.reason, message: lock.message, title: lock.title, href: lock.href }] : []; };
  if (!plan) {
    const [migrated, owed] = await Promise.all([migratedLocks(database, accountId), balance()]);
    const membership = migrated.filter(item => item.reason.startsWith("membership_"));
    return lockOf([...membership, ...owed, ...migrated.filter(item => !membership.includes(item))]);
  }
  const second = await secondPayment(database, plan);
  const today = todayIn(secondZone(plan, plan.offer_zone ?? zone), nowMs);
  if (!second || !secondPaymentOverdue({ second: { dueOn: second.dueOn, recorded: !!second.recordedAt } }, today)) {
    const onboarding = await onboardState(database, accountId, zone, nowMs);
    // Issue #598: a paid split or Custom plan that is not fully paid is locked too; the onboarding reason (or the balance) stays first, so its tests and Home read as before.
    const unpaid: LockItem[] = await submissionNotFullyPaid(database, plan.submission_id) ? [{ reason: "plan_not_paid", message: PLAN_NOT_PAID_MESSAGE, title: PLAN_NOT_PAID_TITLE, href: PAYMENT_HREF }] : [];
    return lockOf([...(onboarding?.overdue ? [{ reason: "onboarding_overdue" as const, message: ONBOARDING_LOCK_MESSAGE, title: ONBOARDING_OVERDUE, href: ONBOARDING_HREF }] : await balance()), ...unpaid]);
  }
  const title = instalmentTitle(second);
  await onOverdue?.(database, { submissionId: plan.submission_id, seq: second.seq, dueOn: second.dueOn, nowMs });
  const overdue: LockItem = { reason: "payment_overdue", message: overdueLockMessage(title), title: `${title} overdue`, href: PAYMENT_HREF };
  // Issue #599 (spec 4.8): 28 days late the whole program is paused (computed from the due date, so recording the balance lifts it); it leads, the overdue line follows.
  return lockOf(second.dueOn && today >= addDays(second.dueOn, PROGRAM_PAUSE_DAYS) ? [{ reason: "program_paused", message: PROGRAM_PAUSED_MESSAGE, title: PROGRAM_PAUSED_TITLE, href: PAYMENT_HREF }, overdue] : [overdue]);
}

/** The staff line per reason (/approvals/<id> and the player record). Issue #502 adds the migrated player's four. */
export const STAFF_LOCK_LINES: Record<LockReason, string> = {
  payment_overdue: STAFF_LOCK_LINE, onboarding_overdue: STAFF_ONBOARDING_LOCK_LINE, balance_outstanding: STAFF_BALANCE_LOCK_LINE, plan_not_paid: STAFF_PLAN_NOT_PAID_LINE, program_paused: STAFF_PROGRAM_PAUSED_LINE,
  membership_paused: MIGRATED_LOCKS.membership_paused.staff, membership_completed: MIGRATED_LOCKS.membership_completed.staff,
  level_missing: MIGRATED_LOCKS.level_missing.staff, cv_missing: MIGRATED_LOCKS.cv_missing.staff, video_missing: MIGRATED_LOCKS.video_missing.staff,
};

type RequestRow = { id: string; opportunity_id: string; status: RequestStatus; created_at: string; status_at: string };
const playerRequests = (database: D1Database, accountId: string) =>
  database.prepare("SELECT id, opportunity_id, status, created_at, status_at FROM opportunity_requests WHERE account_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 200")
    .bind(accountId).all<RequestRow>().then(rows => rows.results);

/** Home's tile (decision 4): open rows that fit and that the player has not requested. */
export async function newFitCountFor(database: D1Database, accountId: string, context: FitContext): Promise<number> {
  const [rows, requests] = await Promise.all([openOpportunityRows(database), playerRequests(database, accountId)]);
  return newFitCount(rows, context.player, new Set(requests.map(request => request.opportunity_id)));
}

/**
 * A row of the player's Requested tab: the card's lines and the status. Issue #267: `stage` is the combined status (Club responded, Interested, Not interested, No response
 * refine Sent to club) and `response` the club's response window, or null.
 */
export type RequestedCard = {
  id: string; title: string; detail: string; status: RequestStatus; statusLabel: string; stage: RequestStage; response: Pick<ResponseState, "respondedAt" | "deadlineAt" | "answer"> | null;
  /** Issue #593: the opportunity's id, and whether the team matched it to the player (tag "Matched for you"; Not interested opens the decline step). */ opportunityId: string; matched: boolean;
};
export type PlayerOpportunities = { fits: LiveOpportunityCard[]; all: LiveOpportunityCard[]; requested: RequestedCard[]; pause: RequestPause; /** Issue #264. */ lock: RequestLock;
  /** Issue #297: under the balance lock, the settle-date question (or the agreed date); else missing. */ settle?: SettleCard | null };
const titleOf = (row: { country: string; division: string | null }) => [countryName(row.country), row.division].filter(Boolean).join(" · ");

/** The live player's page (decision 7): Fits me, All (every open row), Requested (the player's requests, any opportunity status), and the pause. */
export async function playerOpportunities(database: D1Database, accountId: string, context: FitContext, lockDeps: { zone?: string; now?: () => number } = {}): Promise<PlayerOpportunities> {
  const [rows, requests, pause, lock, matched] = await Promise.all([openOpportunityRows(database), playerRequests(database, accountId), readPause(database, accountId), requestLock({ database, ...lockDeps }, accountId),
    matchedOpportunityIds(database, accountId)]);
  const nowMs = (lockDeps.now ?? Date.now)(), statusOf = new Map(requests.map(request => [request.opportunity_id, request.status]));
  const all = openOpportunities(rows, context.regions, context.mapping).map(row => liveOpportunityCard(row, context.player, context.regions, context.mapping, statusOf.get(row.id) ?? null, matched.has(row.id)));
  const requested = await requestedCards(database, requests, matched, nowMs);
  const settle = lock.locked && lock.reasons.some(item => item.reason === "balance_outstanding")
    ? await settleCard({ database, zone: lockDeps.zone, now: () => nowMs }, accountId).catch(() => { log("opportunity_settle_card_failed"); return null; }) : null;
  return { fits: all.filter(card => card.fits), all, requested, pause, lock, settle };
}

/** The player's requests as cards, each from its own opportunity row, open or not. */
async function requestedCards(database: D1Database, requests: readonly RequestRow[], matched: ReadonlySet<string>, nowMs: number): Promise<RequestedCard[]> {
  const ids = requests.map(request => request.opportunity_id), responses = await readResponses(database, requests.map(request => request.id));
  const known = new Map<string, { country: string; division: string | null; positions_json: string | null; position: string; kind: "trial" | "signing"; timing: string | null }>();
  if (ids.length) {
    const found = await database.prepare(`SELECT id, country, division, positions_json, position, kind, timing FROM opportunities WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids)
      .all<{ id: string; country: string; division: string | null; positions_json: string | null; position: string; kind: "trial" | "signing"; timing: string | null }>();
    for (const row of found.results) known.set(row.id, row);
  }
  return requests.flatMap(request => {
    const row = known.get(request.opportunity_id);
    const response = responses.get(request.id) ?? null, stage = requestStage(request.status, response, nowMs);
    return row ? [{
      id: request.id, title: titleOf(row), detail: [positionsText(storedPositions(row.positions_json, row.position)), KIND_LABEL[row.kind], row.timing].filter(Boolean).join(" · "),
      status: request.status, statusLabel: matched.has(request.opportunity_id) && stage === "club_responded" ? MATCHED_WAITING_LABEL : stageLabel(stage, response?.outcome ?? null), stage, response: response ? { respondedAt: response.respondedAt, deadlineAt: response.deadlineAt, answer: response.answer } : null,
      opportunityId: request.opportunity_id, matched: matched.has(request.opportunity_id),
    }] : [];
  });
}

/** Issue #793: a request as a completed player's history shows it: its lines and its status, nothing to answer. */
export type PastRequest = Pick<RequestedCard, "id" | "title" | "detail" | "matched" | "statusLabel"> & { sent: boolean };
export type CompletedOpportunities = RolePreview & { requests: PastRequest[] };
/**
 * Issue #793: what a completed player's Opportunities page holds in place of the live roles: the locked preview (country and level of the matching roles of the last 30 days)
 * and their own requests, read only. No live role row leaves this function: a request reads as the role was when the player was shown it (`opportunity_presentations.shown`), so a
 * later edit by staff stays out; one from before that log names the country only.
 */
export async function completedOpportunities(database: D1Database, accountId: string, player: OpportunityPlayer, nowMs: number): Promise<CompletedOpportunities> {
  const [roles, requests, matched, shown] = await Promise.all([previewRoles(database, nowMs), playerRequests(database, accountId), matchedOpportunityIds(database, accountId),
    database.prepare("SELECT opportunity_id, shown FROM opportunity_presentations WHERE account_id = ?").bind(accountId).all<{ opportunity_id: string; shown: string }>()
      .then(({ results }) => new Map(results.map(row => [row.opportunity_id, row.shown])))]);
  const cards = await requestedCards(database, requests, matched, nowMs);
  const words = (card: RequestedCard) => { const [title, ...detail] = (shown.get(card.opportunityId) ?? card.title.split(" · ")[0]).split(": "); return { title, detail: detail.join(": ") }; };
  return {
    ...rolePreview(roles, player),
    // "Club responded" for a match no club has answered would be wrong, and "Waiting for your answer" asks for an answer the player can no longer give.
    requests: cards.map(card => ({ id: card.id, ...words(card), matched: card.matched, sent: card.status === "sent_to_club",
      statusLabel: card.stage === "club_responded" ? stageLabel(card.matched ? "sent_to_club" : "club_responded") : card.statusLabel })),
  };
}

const newestSubmission = (database: D1Database, accountId: string) =>
  database.prepare("SELECT id FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(accountId).first<{ id: string }>();
/** `requestId`: write the event only when that request row was written. */
const planEvent = (database: D1Database, submissionId: string, at: string, kind: string, actorId: string, detail: Record<string, unknown>, requestId?: string) =>
  database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? ${requestId ? WITH_REQUEST : ""}`)
    .bind(crypto.randomUUID(), submissionId, at, kind, actorId, JSON.stringify(detail), ...(requestId ? [requestId] : []));
const notice = (database: D1Database, accountId: string, title: string, body: string | null, at: string) =>
  database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), accountId, "opportunity_request", title, body, "/player/opportunities?tab=requested", at);

/**
 * Issue #507: the team's "new opportunity request" notice as one `INSERT ... SELECT`, one row per active admin and (issue #862) active Recruitment staff, inside the request's own
 * batch, so a refused or failed request notifies nobody. It links to the request's preview on the Player requests tab.
 */
const adminRequestNotice = (database: D1Database, requestId: string, title: string, at: string) => database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
  SELECT lower(hex(randomblob(16))), t.id, ?1, 'New opportunity request from ' || coalesce(nullif(p.name, ''), 'a player'), ?2, ?3, ?4
  FROM (${OPPORTUNITY_RECIPIENTS}) t LEFT JOIN account p ON p.id = (SELECT account_id FROM opportunity_requests WHERE id = ?5)
  WHERE EXISTS (SELECT 1 FROM opportunity_requests WHERE id = ?5)`).bind(REQUEST_ADMIN_NOTICE_KIND, title, requestAdminHref(requestId), at, requestId);

export const REQUEST_MESSAGES = {
  paused: "Your requests are paused. Contact the FXP team to talk it through.",
  confirm: `Tick "${REQUEST_TICK}" to send the request.`,
  missing: "This opportunity is no longer open.",
  notFit: "This role does not fit your profile, so it cannot be requested.",
  duplicate: "You already requested this opportunity.",
} as const;
/** Issue #502: a lock's 409 also carries every reason (`reasons`). */
export type RequestResult = { ok: true; id: string } | { ok: false; status: 400 | 404 | 409; error: string; reasons?: LockItem[] };

/**
 * The player's request (decision 5): refused while locked (issue #264, 409, the lock's message), while paused (409), without the tick (400), for a row that is not open (404), that does not fit (409) or already requested (409).
 * The row and its plan event are one batch; the unique key also refuses a second request sent at the same moment.
 */
/** `actorId` (issue #605): who sent the request, the guardian's own account when a guardian sends it for the player (`accountId`); the player by default. */
export async function requestOpportunity(deps: { database: D1Database; zone?: string; now?: () => number }, accountId: string, context: FitContext, body: unknown, actorId: string = accountId): Promise<RequestResult> {
  const database = deps.database, input = (body && typeof body === "object" ? body : {}) as { opportunityId?: unknown; confirmed?: unknown };
  const lock = await requestLock(deps, accountId);
  if (lock.locked) return { ok: false, status: 409, error: lockMessage(lock), reasons: lock.reasons };
  if ((await readPause(database, accountId)).paused) return { ok: false, status: 409, error: REQUEST_MESSAGES.paused };
  if (input.confirmed !== true) return { ok: false, status: 400, error: REQUEST_MESSAGES.confirm };
  const id = typeof input.opportunityId === "string" && ID.test(input.opportunityId) ? input.opportunityId : null;
  const row = id ? (await openOpportunityRows(database)).find(item => item.id === id) : undefined;
  if (!row) return { ok: false, status: 404, error: REQUEST_MESSAGES.missing };
  const block = levelHint(row, context.player);
  if (block) return { ok: false, status: 409, error: LEVEL_BLOCK_MESSAGE[block] };
  if (!fitsOpportunity(row, context.player)) return { ok: false, status: 409, error: REQUEST_MESSAGES.notFit };
  if (await database.prepare("SELECT 1 FROM opportunity_requests WHERE opportunity_id = ? AND account_id = ?").bind(row.id, accountId).first()) return { ok: false, status: 409, error: REQUEST_MESSAGES.duplicate };
  const requestId = crypto.randomUUID(), at = new Date((deps.now ?? Date.now)()).toISOString(), submission = await newestSubmission(database, accountId);
  try {
    const [written] = await database.batch([
      database.prepare(`INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at, status_by, requested_by) SELECT ?,?,?,'requested',?,?,?,? ${STILL_AS_JUDGED}`)
        .bind(requestId, row.id, accountId, at, at, actorId, actorId, row.id, judgedLevel(row.levelTier)),
      ...(submission ? [planEvent(database, submission.id, at, "opportunity_requested", actorId, { requestId, opportunityId: row.id, country: row.country }, requestId)] : []),
      adminRequestNotice(database, requestId, titleOf(row), at),
    ]);
    if (written!.meta.changes !== 1) return { ok: false, status: 409, error: OPPORTUNITY_CHANGED };
  } catch (error) {
    if (String(error).includes("UNIQUE")) return { ok: false, status: 409, error: REQUEST_MESSAGES.duplicate };
    throw error;
  }
  return { ok: true, id: requestId };
}

/** SQL: how many "Not a fit" requests the account has since the last unpause (decision 6). `account` is an SQL expression for the account ID. */
export const mismatchCountSql = (account: string) => `(SELECT COUNT(*) FROM opportunity_requests mr WHERE mr.account_id = ${account} AND mr.status = 'not_a_fit'
    AND mr.status_at > COALESCE((SELECT unpaused_at FROM opportunity_request_pauses WHERE account_id = ${account}), ''))`;
async function mismatchesSinceUnpause(database: D1Database, accountId: string): Promise<number> {
  return (await database.prepare(`SELECT ${mismatchCountSql("?1")} AS n`).bind(accountId).first<{ n: number }>())?.n ?? 0;
}
const pauseStatement = (database: D1Database, accountId: string, at: string, by: string | null, reason: string) =>
  database.prepare(`INSERT INTO opportunity_request_pauses(account_id, paused_at, paused_by, reason) VALUES (?,?,?,?)
    ON CONFLICT(account_id) DO UPDATE SET paused_at = excluded.paused_at, paused_by = excluded.paused_by, reason = excluded.reason`).bind(accountId, at, by, reason);

export type ChangeResult = { ok: true; paused: boolean } | { ok: false; status: 400 | 404 | 409; error: string };
/**
 * Issue #862: the decision row that leads a status change's batch. Its request id is NULL unless the request still has the status staff decided from (and, for Sent to club, may
 * still be sent), and the column refuses NULL, so the whole batch rolls back: a decision that did not happen is never recorded. A note is refused the same way once the player is
 * anonymised: the erasure may land after the confirmation opened, and it clears only the notes it finds.
 */
const decisionStatement = (database: D1Database, input: { requestId: string; at: string; by: string; from: RequestStatus; to: AdminRequestStatus; note: string | null }) => {
  const sendable = `AND NOT ${completedAccountSql("r.account_id")} AND EXISTS (SELECT 1 FROM opportunities o WHERE o.id = r.opportunity_id AND o.archived_at IS NULL)`;
  return database.prepare(`INSERT INTO opportunity_request_decisions (id, request_id, at, by_id, from_status, status, note)
    VALUES (?1, (SELECT r.id FROM opportunity_requests r WHERE r.id = ?2 AND r.status = ?5 ${input.to === "sent_to_club" ? sendable : ""} AND (?7 IS NULL OR NOT ${anonymisedAccountSql("r.account_id")})), ?3, ?4, ?5, ?6, ?7)`)
    .bind(crypto.randomUUID(), input.requestId, input.at, input.by, input.from, input.to, input.note);
};
const decisionOutdated = (error: unknown) => String(error).includes("opportunity_request_decisions.request_id");

/** The optional note of a Not a fit: trimmed, blank is none. Undefined: it cannot be saved (not text, too long or with another status). */
function decisionNote(status: AdminRequestStatus, value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  const note = typeof value === "string" ? value.trim() : undefined;
  if (note === undefined || note.length > REQUEST_NOTE_MAX || (note && status !== "not_a_fit")) return undefined;
  return note || null;
}

/**
 * Staff set a request's status (Sent to club, Not a fit or Closed). The same status again changes nothing. The decision, the status, the plan event and the player's notification
 * are one batch. After a "Not a fit", the third since the last unpause pauses the player's requests (logged and notified too); an already paused player stays as they are.
 * Issue #862: a closed request is read-only; Sent to club is refused for a completed player and an archived opportunity. `note` is the staff-only note of a Not a fit: it is stored
 * on the decision row and nowhere else (never in an event, a notice, a mail or a log).
 */
export async function changeRequestStatus(deps: { database: D1Database; now?: () => number }, actor: { id: string }, requestId: string, status: unknown, noteInput?: unknown): Promise<ChangeResult> {
  // Issue #267: closing a request the club responded to logs its outcome (the answer, else No response).
  if (!isAdminRequestStatus(status)) return { ok: false, status: 400, error: "Choose Sent to club, Not a fit or Closed." };
  const note = decisionNote(status, noteInput);
  if (note === undefined) return { ok: false, status: 400, error: `Add a note only to Not a fit, in at most ${REQUEST_NOTE_MAX} characters.` };
  const database = deps.database;
  const row = ID.test(requestId) ? await database.prepare(`SELECT r.account_id, r.opportunity_id, r.status, o.archived_at FROM opportunity_requests r JOIN opportunities o ON o.id = r.opportunity_id
    WHERE r.id = ?`).bind(requestId).first<{ account_id: string; opportunity_id: string; status: RequestStatus; archived_at: string | null }>() : null;
  if (!row) return { ok: false, status: 404, error: "This request was not found." };
  if (row.status === status) return note ? { ok: false, status: 409, error: REQUEST_NOTE_REPEATED } : { ok: true, paused: (await readPause(database, row.account_id)).paused };
  if (row.status === "closed") return { ok: false, status: 409, error: REQUEST_CLOSED_REFUSAL };
  if (status === "sent_to_club") {
    if (await accountCompleted(database, row.account_id)) return { ok: false, status: 409, error: REQUEST_COMPLETED_REFUSAL };
    if (row.archived_at) return { ok: false, status: 409, error: REQUEST_ARCHIVED_REFUSAL };
    // Issue #501: club outreach waits for fully paid. A migrated player with a balance owing cannot be moved to Sent to club (409, the staff balance line).
    const owing = await migratedOwing({ database, now: deps.now }, row.account_id);
    if (owing) return { ok: false, status: 409, error: clubOutreachRefusal(owing.owingMinor, owing.dueOn) };
    // Issue #598 (spec 4.7): a new-flow split or Custom plan that is not fully paid is not sent to clubs either.
    if (await accountNotFullyPaid(database, row.account_id)) return { ok: false, status: 409, error: CLUB_OUTREACH_UNPAID_REFUSAL };
  }
  const nowMs = (deps.now ?? Date.now)(), at = new Date(nowMs).toISOString(), submission = await newestSubmission(database, row.account_id);
  const logged = (kind: string, detail: Record<string, unknown>) => (submission ? [planEvent(database, submission.id, at, kind, actor.id, detail)] : []);
  const outcome = status === "closed" ? await closeResponseStatements(database, { requestId, actorId: actor.id, at, nowMs, submissionId: submission?.id ?? null }) : [];
  try {
    await database.batch([
      decisionStatement(database, { requestId, at, by: actor.id, from: row.status, to: status, note }),
      database.prepare("UPDATE opportunity_requests SET status = ?, status_at = ?, status_by = ? WHERE id = ?").bind(status, at, actor.id, requestId),
      ...logged("opportunity_request_status", { requestId, opportunityId: row.opportunity_id, from: row.status, to: status }),
      ...outcome,
      notice(database, row.account_id, REQUEST_NOTICE_TITLE[status], null, at),
    ]);
  } catch (error) {
    if (decisionOutdated(error)) return { ok: false, status: 409, error: note && await accountAnonymised(database, row.account_id) ? REQUEST_NOTE_ANONYMISED : REQUEST_CHANGED_REFUSAL };
    log("opportunity_request_status_failed"); throw error;
  }
  // Issue #273: a request sent to the club lifts the player to stage 2 (Actively being presented) if they are below it.
  if (status === "sent_to_club") await moveStageAfter(deps, row.account_id, "sent_to_club");
  const pause = await readPause(database, row.account_id);
  if (status !== "not_a_fit" || pause.paused || (await mismatchesSinceUnpause(database, row.account_id)) < MISMATCH_PAUSE_AT) return { ok: true, paused: pause.paused };
  await database.batch([
    pauseStatement(database, row.account_id, at, null, AUTO_PAUSE_REASON),
    ...logged("opportunity_requests_paused", { automatic: true, reason: AUTO_PAUSE_REASON }),
    notice(database, row.account_id, PAUSE_NOTICE_TITLE, AUTO_PAUSE_REASON, at),
  ]);
  return { ok: true, paused: true };
}

export type PauseResult = { ok: true; pause: RequestPause } | { ok: false; status: 400 | 404; error: string };
/** An admin pauses or unpauses a player's requests by hand, with a reason (1 to 200 characters). Logged and notified; the same state again changes nothing. */
export async function setRequestPause(deps: { database: D1Database; now?: () => number }, actor: { id: string }, contactId: string, body: unknown): Promise<PauseResult> {
  const input = (body && typeof body === "object" ? body : {}) as { paused?: unknown; reason?: unknown };
  if (typeof input.paused !== "boolean") return { ok: false, status: 400, error: "Choose pause or unpause." };
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) return { ok: false, status: 400, error: "Enter the reason." };
  if (reason.length > 200) return { ok: false, status: 400, error: "Keep the reason to 200 characters." };
  const database = deps.database, accountId = await accountForContact(database, contactId);
  if (!accountId) return { ok: false, status: 404, error: "This player has no portal account." };
  const before = await readPause(database, accountId);
  if (before.paused === input.paused) return { ok: true, pause: before };
  const at = new Date((deps.now ?? Date.now)()).toISOString(), submission = await newestSubmission(database, accountId);
  await database.batch([
    input.paused ? pauseStatement(database, accountId, at, actor.id, reason)
      : database.prepare("UPDATE opportunity_request_pauses SET paused_at = NULL, unpaused_at = ?, unpaused_by = ?, unpause_reason = ? WHERE account_id = ?").bind(at, actor.id, reason, accountId),
    ...(submission ? [planEvent(database, submission.id, at, input.paused ? "opportunity_requests_paused" : "opportunity_requests_unpaused", actor.id, { automatic: false, reason })] : []),
    notice(database, accountId, input.paused ? PAUSE_NOTICE_TITLE : UNPAUSE_NOTICE_TITLE, input.paused ? reason : null, at),
  ]);
  return { ok: true, pause: await readPause(database, accountId) };
}

/** A request as staff see it: the player (name, contact for the record link), the opportunity's lines and the status. */
export type AdminRequest = {
  id: string; accountId: string; opportunityId: string; title: string; detail: string; playerName: string; contactId: string | null; status: RequestStatus; createdAt: string; statusAt: string;
  /** Issue #267: the combined status and its label ("Club responded", "No response", "Closed · Interested"), and the deadline while the club's response is open. */
  stage: RequestStage; stageLabel: string; deadlineAt: string | null;
  /** Issue #593: the team matched this opportunity to the player (the request was made by staff, with the reply window open from the match). */ matched: boolean;
  /** Issue #862: who sent it, and the guardian's name when a guardian did (issue #605). */ source: RequestSource; guardianName: string | null;
  /** Issue #862: a closed opportunity warns before Send to club; an archived one refuses it. */ opportunityState: "open" | "closed" | "archived";
};
export type AdminRequestDb = {
  id: string; account_id: string; opportunity_id: string; status: RequestStatus; created_at: string; status_at: string; name: string | null; contact_id: string | null;
  country: string; division: string | null; positions_json: string | null; position: string; kind: "trial" | "signing"; timing: string | null; matched: number;
  opportunity_status: string; archived_at: string | null; guardian: number; guardian_name: string | null;
};
/** SQL: the team matched the opportunity of the request `r` to its player. */
export const MATCHED_SQL = "EXISTS (SELECT 1 FROM opportunity_presentations p WHERE p.opportunity_id = r.opportunity_id AND p.account_id = r.account_id AND p.kind = 'matched')";
/** SQL: a guardian sent the request `r` for the player (`requested_by` is NULL for the player's own older rows and for a match). */
export const GUARDIAN_SQL = "(r.requested_by IS NOT NULL AND r.requested_by <> r.account_id)";
/**
 * `contact_id` is where staff open the player's page: the login link's contact, else the newest registration's whose page is this player's by the rule of `accountForContact`. A contact with
 * another player's login link, or a newer registration by another player, opens that player's page, so there is no link to it.
 */
export const ADMIN_REQUEST_COLUMNS = `r.id, r.account_id, r.opportunity_id, r.status, r.created_at, r.status_at, a.name,
  COALESCE((SELECT contact_id FROM player_account_contacts WHERE account_id = r.account_id),
    (SELECT rs.ghl_contact_id FROM onboarding_submissions rs WHERE rs.player_account_id = r.account_id AND rs.ghl_contact_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM player_account_contacts rl WHERE rl.contact_id = rs.ghl_contact_id)
      AND r.account_id = (SELECT rn.player_account_id FROM onboarding_submissions rn WHERE rn.ghl_contact_id = rs.ghl_contact_id AND rn.player_account_id IS NOT NULL ORDER BY rn.submitted_at DESC LIMIT 1)
      ORDER BY rs.submitted_at DESC LIMIT 1)) AS contact_id,
  o.country, o.division, o.positions_json, o.position, o.kind, o.timing, o.status AS opportunity_status, o.archived_at,
  ${MATCHED_SQL} AS matched, ${GUARDIAN_SQL} AS guardian, (SELECT g.name FROM account g WHERE g.id = r.requested_by) AS guardian_name`;
export const ADMIN_REQUEST_FROM = "FROM opportunity_requests r JOIN opportunities o ON o.id = r.opportunity_id LEFT JOIN account a ON a.id = r.account_id";
export const adminRequest = (row: AdminRequestDb, responses: ReadonlyMap<string, ResponseState>, nowMs: number): AdminRequest => {
  const response = responses.get(row.id) ?? null, stage = requestStage(row.status, response, nowMs), guardian = row.guardian === 1, matched = row.matched === 1;
  return {
    id: row.id, accountId: row.account_id, opportunityId: row.opportunity_id, title: titleOf(row), detail: [positionsText(storedPositions(row.positions_json, row.position)), KIND_LABEL[row.kind], row.timing].filter(Boolean).join(" · "),
    playerName: row.name?.trim() || "Player", contactId: row.contact_id, status: row.status, createdAt: row.created_at, statusAt: row.status_at,
    stage, stageLabel: matched && stage === "club_responded" ? MATCHED_WAITING_STAFF_LABEL : stageLabel(stage, response?.outcome ?? null), deadlineAt: response && !response.answer && row.status === "sent_to_club" ? response.deadlineAt : null,
    matched, source: guardian ? "guardian" : matched ? "matched" : "player", guardianName: guardian ? row.guardian_name?.trim() || "Guardian" : null,
    opportunityState: row.archived_at ? "archived" : row.opportunity_status === "open" ? "open" : "closed",
  };
};

/** How many requests each opportunity has, for the Opportunities log (the salary is locked from the first one). */
export async function requestCounts(database: D1Database): Promise<Record<string, number>> {
  const { results } = await database.prepare("SELECT opportunity_id, COUNT(*) AS n FROM opportunity_requests GROUP BY opportunity_id").all<{ opportunity_id: string; n: number }>();
  return Object.fromEntries(results.map(row => [row.opportunity_id, row.n]));
}

/** Issue #862: a status staff set, with the staff-only note of a Not a fit. Only for `opportunities.manage`. */
export type RequestDecision = { id: string; requestId: string; at: string; from: RequestStatus; status: AdminRequestStatus; note: string | null; by: string };
export async function readDecisions(database: D1Database, requestIds: readonly string[]): Promise<RequestDecision[]> {
  if (!requestIds.length) return [];
  const { results } = await database.prepare(`SELECT d.id, d.request_id, d.at, d.from_status, d.status, d.note, a.name FROM opportunity_request_decisions d LEFT JOIN account a ON a.id = d.by_id
    WHERE d.request_id IN (SELECT value FROM json_each(?)) ORDER BY d.at DESC, d.id`).bind(JSON.stringify(requestIds))
    .all<{ id: string; request_id: string; at: string; from_status: RequestStatus; status: AdminRequestStatus; note: string | null; name: string | null }>();
  return results.map(row => ({ id: row.id, requestId: row.request_id, at: row.at, from: row.from_status, status: row.status, note: row.note, by: row.name?.trim() || "Staff" }));
}

/** A player's requests and pause on their record (/players/<contact id>). Null without a portal account. */
export type AdminPlayerRequests = {
  /** The newest 100, and every older one that has a note (issue #862: each stored note is readable, under its request). */ requests: AdminRequest[]; pause: RequestPause; mismatches: number;
  /** Issue #862: the staff-only notes of the Not a fit decisions, newest first. */ notes: RequestDecision[];
  /** Issue #264: "Requests locked: payment overdue"; issue #276: "Requests locked: onboarding overdue"; issue #297: "Requests locked: balance outstanding"; else null. */ locked: string | null; /** Issue #276: why, else null. */ lockReason: LockReason | null;
  /** Issue #502: every reason that holds, with its staff line, in order ([] when unlocked). `locked` and `lockReason` are the first. */ lockReasons: { reason: LockReason; line: string }[];
  /** Issue #593 (spec 7.1 and 7.2): the player's guarantee status, the permanent log of what was put in front of them, their declines of matched opportunities, and the open ones staff can still match. */
  record: AdminOpportunityRecord;
};
export type AdminOpportunityRecord = { guarantee: GuaranteeState; presentations: PresentationRow[]; declines: AdminDecline[]; matchable: { id: string; label: string }[] };
export async function adminPlayerRequests(database: D1Database, contactId: string, lockDeps: { zone?: string; now?: () => number } = {}): Promise<AdminPlayerRequests | null> {
  const accountId = await accountForContact(database, contactId);
  if (!accountId) return null;
  const [rows, pause, mismatches, lock, guarantee, presentations, declines, open] = await Promise.all([
    database.prepare(`SELECT ${ADMIN_REQUEST_COLUMNS} ${ADMIN_REQUEST_FROM} WHERE r.account_id = ?1 AND (r.id IN (SELECT n.id FROM opportunity_requests n WHERE n.account_id = ?1 ORDER BY n.created_at DESC LIMIT 100)
      OR EXISTS (SELECT 1 FROM opportunity_request_decisions d WHERE d.request_id = r.id AND d.note IS NOT NULL)) ORDER BY r.created_at DESC`).bind(accountId).all<AdminRequestDb>(),
    readPause(database, accountId), mismatchesSinceUnpause(database, accountId), requestLock({ database, ...lockDeps }, accountId),
    readGuarantee(database, accountId), playerPresentations(database, accountId), playerDeclines(database, accountId), openOpportunityRows(database),
  ]);
  const asked = new Set(rows.results.map(row => row.opportunity_id));
  const ids = rows.results.map(row => row.id), [responses, decisions] = await Promise.all([readResponses(database, ids), readDecisions(database, ids)]), nowMs = (lockDeps.now ?? Date.now)();
  return {
    requests: rows.results.map(row => adminRequest(row, responses, nowMs)), pause, mismatches, notes: decisions.filter(decision => decision.note), locked: lock.locked ? STAFF_LOCK_LINES[lock.reason] : null, lockReason: lock.locked ? lock.reason : null,
    lockReasons: lock.locked ? lock.reasons.map(item => ({ reason: item.reason, line: STAFF_LOCK_LINES[item.reason] })) : [],
    record: { guarantee, presentations, declines, matchable: open.filter(row => !row.archived && !asked.has(row.id)).slice(0, 100).map(row => ({ id: row.id, label: `${opportunityLine(row)} · ${playerDate(row.opportunityOn)}` })) },
  };
}

/* ---------- Routes ---------- */

type Viewer = Parameters<typeof workflowDenied>[0] & { id: string };
const answer = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: NO_STORE });

/** POST /api/player/opportunities/requests `{ opportunityId, confirmed: true }`: an active live player, same origin. The account is the session's, never the body's. */
export async function playerRequestRoute(request: Request, deps: { database: D1Database; zone?: string; now?: () => number }, user: { id: string; actorId?: string; role: string; status: string } | null | undefined,
  live: () => Promise<boolean>, context: () => Promise<FitContext>): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  if (!user || user.status !== "active") return answer({ error: "Sign in required." }, 401);
  if (!can(user, "player.self")) return answer({ error: "Not allowed." }, 403);
  if (!(await live())) {
    // Issue #276: a player who is not live because onboarding is overdue (or a payment is) is told why (409, the lock's line); any other player who is not live stays refused.
    const lock = await requestLock(deps, user.id).catch(() => UNLOCKED);
    return lock.locked ? answer({ error: lockMessage(lock), reasons: lock.reasons }, 409) : answer({ error: "Not allowed." }, 403);
  }
  const body = await request.json().catch(() => undefined);
  try {
    const result = await requestOpportunity(deps, user.id, await context(), body, actorIdOf(user));
    return result.ok ? answer({ ok: true, id: result.id }) : answer({ error: result.error, ...(result.reasons ? { reasons: result.reasons } : {}) }, result.status);
  } catch { log("opportunity_request_failed"); return answer({ error: "The request could not be sent. Try again." }, 500); }
}

/**
 * PATCH /api/opportunity-requests/<id> `{ status, note? }`: `opportunities.manage` (admins and Recruitment staff, issue #274), same origin. Issue #267: `{ status: "club_responded" }` marks the club's response (a request
 * Sent to club only) and starts the player's reply window (48 hours); with the mailer in `deps` the player is emailed too.
 */
export async function requestStatusRoute(request: Request, deps: { database: D1Database; now?: () => number } & Partial<ResponseDeps>, user: Viewer | null | undefined, requestId: string): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  const denied = workflowDenied(user, "opportunities.manage");
  if (denied) return denied;
  const body = await request.json().catch(() => undefined) as { status?: unknown; note?: unknown } | undefined;
  try {
    if (body?.status === "club_responded") {
      const marked = await markClubResponded(deps, user!, requestId);
      return marked.ok ? answer({ ok: true, deadlineAt: marked.deadlineAt }) : answer({ error: marked.error }, marked.status);
    }
    const result = await changeRequestStatus(deps, user!, requestId, body?.status, body?.note);
    return result.ok ? answer({ ok: true, paused: result.paused }) : answer({ error: result.error }, result.status);
  } catch { return answer({ error: "The status could not be saved. Try again." }, 500); }
}

/** POST /api/players/<contact id>/opportunity-pause `{ paused, reason }`: `opportunities.manage` (admins and Recruitment staff, issue #274), same origin. */
export async function requestPauseRoute(request: Request, deps: { database: D1Database; now?: () => number }, user: Viewer | null | undefined, contactId: string): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  const denied = workflowDenied(user, "opportunities.manage");
  if (denied) return denied;
  const body = await request.json().catch(() => undefined);
  try {
    const result = await setRequestPause(deps, user!, contactId, body);
    return result.ok ? answer({ ok: true, pause: result.pause }) : answer({ error: result.error }, result.status);
  } catch { log("opportunity_pause_failed"); return answer({ error: "The pause could not be saved. Try again." }, 500); }
}

