import { DECLINE_ERRORS, DECLINE_DECISION_LABEL, DECLINE_REASON_LABEL, GUARANTEE_LABEL, decisionMessage, isDeclineDecision, parseDeclineInput } from "@/lib/opportunity-decline";
import type { DeclineAction, DeclineDecision, DeclineInput, DeclineReason, GuaranteeStatus } from "@/lib/opportunity-decline";
import { RESPONSE_MESSAGES } from "@/lib/opportunity-responses";
import { can } from "@/lib/permissions";
import { actorIdOf } from "@/lib/portal-context";
import { raiseAdminFlag, resolveAdminFlag } from "./admin-flags";
import { sendStaffMessage } from "./messages";
import { isMatched, opportunitySentence } from "./opportunity-record";
import { answerNotice } from "./opportunity-responses";
import type { FlowDeps } from "./payment-flow";
import { requireSameOrigin } from "./security";
import { workflowDenied } from "./player-workflow";

/**
 * Issue #593 (R3.1 spec 7.2): the player declines a matched opportunity, and the team decides on a reason.
 * - Open opportunities have no decline step: this module refuses them (`notMatched`), and the player's Not interested on one is the ordinary answer.
 * - Tell us why: the answer is recorded as Not interested, the decline row holds the reason and the note, and a `decline_reason_review` flag goes to the team. The guarantee stays as it is
 *   until staff record a decision: Reason accepted (no change) or Guarantee ended.
 * - Decline anyway: the answer, the decline row (date and time), the guarantee status "Ended: declined matched opportunity" and the answer's plan event are one batch; then a
 *   `matched_opportunity_declined` flag. The guarantee is never changed by anything else.
 * - The decline row keeps the opportunity in words as the player saw it (`shown`): staff can edit the opportunity later, the record does not change.
 * - The flag is raised after the batch; if that fails (or the Worker stops), `raiseMissingDeclineFlags` (the 15-minute cron) raises it, so a decline never lacks its flag.
 * - A decision records who and when, ends the guarantee only for Guarantee ended, resolves the flag and sends the player a portal message with the outcome.
 * Both actions show in the player's activity log (the `decline` source reads `opportunity_declines`).
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const ID = /^[A-Za-z0-9-]{1,64}$/;
const iso = (ms: number) => new Date(ms).toISOString();
export const declineReviewKey = (declineId: string) => `decline_review:${declineId}`;
export const matchedDeclinedKey = (declineId: string) => `matched_declined:${declineId}`;

type FlagSource = { id: string; accountId: string; submissionId: string | null; action: DeclineAction; reason: DeclineReason | null; note: string | null; shown: string };
/** The flag of a decline, raised once per decline (the once key), so the cron and the first attempt cannot raise it twice. */
const raiseDeclineFlag = (deps: FlowDeps, decline: FlagSource) => raiseAdminFlag(deps, decline.action === "tell_us_why" && decline.reason
  ? { kind: "decline_reason_review", accountId: decline.accountId, submissionId: decline.submissionId, onceKey: declineReviewKey(decline.id),
    details: { opportunity: decline.shown, reason: DECLINE_REASON_LABEL[decline.reason], note: decline.note ?? "", decline_id: decline.id } }
  : { kind: "matched_opportunity_declined", accountId: decline.accountId, submissionId: decline.submissionId, onceKey: matchedDeclinedKey(decline.id),
    details: { opportunity: decline.shown, guarantee: GUARANTEE_LABEL.ended_declined_matched, decline_id: decline.id } });

/**
 * The cron's sweep: a decline with no flag (the raise after its batch failed) gets one. A Tell us why the team already decided needs none. Idempotent: the once key makes a repeat change nothing.
 * Returns how many flags it raised.
 */
export async function raiseMissingDeclineFlags(deps: FlowDeps): Promise<{ declineFlags: number }> {
  const { results } = await deps.database.prepare(`SELECT d.id, d.account_id, d.action, d.reason, d.note, d.shown,
      (SELECT s.id FROM onboarding_submissions s WHERE s.player_account_id = d.account_id ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1) AS submission_id
    FROM opportunity_declines d
    WHERE (d.action = 'decline_anyway' OR d.decision IS NULL)
      AND NOT EXISTS (SELECT 1 FROM admin_flags f WHERE f.once_key = CASE d.action WHEN 'tell_us_why' THEN 'decline_review:' ELSE 'matched_declined:' END || d.id)
    ORDER BY d.created_at LIMIT 50`).all<{ id: string; account_id: string; action: DeclineAction; reason: DeclineReason | null; note: string | null; shown: string; submission_id: string | null }>();
  let raised = 0;
  for (const row of results) {
    try { if ((await raiseDeclineFlag(deps, { id: row.id, accountId: row.account_id, submissionId: row.submission_id, action: row.action, reason: row.reason, note: row.note, shown: row.shown })).raised) raised++; }
    catch { log("opportunity_decline_flag_failed"); }
  }
  return { declineFlags: raised };
}

export type DeclineResult = { ok: true; action: DeclineAction; guarantee: GuaranteeStatus } | { ok: false; status: 400 | 404 | 409; error: string };

type RequestRow = { status: string; opportunity_id: string; name: string | null; deadline_at: string | null; answer: string | null; closed_at: string | null; submission_id: string | null;
  country: string | null; division: string | null; positions_json: string | null; position: string | null; kind: "trial" | "signing" | null; timing: string | null };

/** `actorId` (issue #605): who declined, the guardian's own account when a guardian declines for the player (`accountId`, whose guarantee it is); the player by default. */
export async function declineMatched(deps: FlowDeps, accountId: string, requestId: string, body: unknown, actorId: string = accountId): Promise<DeclineResult> {
  const parsed = parseDeclineInput(body);
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };
  const input: DeclineInput = parsed.input, database = deps.database;
  const row = ID.test(requestId) ? await database.prepare(`SELECT r.status, r.opportunity_id, a.name, x.deadline_at, x.answer, x.closed_at,
      (SELECT s.id FROM onboarding_submissions s WHERE s.player_account_id = r.account_id ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1) AS submission_id,
      o.country, o.division, o.positions_json, o.position, o.kind, o.timing
    FROM opportunity_requests r LEFT JOIN opportunity_responses x ON x.request_id = r.id LEFT JOIN account a ON a.id = r.account_id LEFT JOIN opportunities o ON o.id = r.opportunity_id
    WHERE r.id = ? AND r.account_id = ?`).bind(requestId, accountId).first<RequestRow>() : null;
  if (!row) return { ok: false, status: 404, error: DECLINE_ERRORS.missing };
  if (!(await isMatched(database, accountId, row.opportunity_id))) return { ok: false, status: 409, error: DECLINE_ERRORS.notMatched };
  if (row.status !== "sent_to_club" || !row.deadline_at || row.closed_at) return { ok: false, status: 409, error: RESPONSE_MESSAGES.notOpen };
  if (row.answer) return { ok: false, status: 409, error: DECLINE_ERRORS.answered };
  const nowMs = (deps.now ?? Date.now)(), at = iso(nowMs);
  if (nowMs >= Date.parse(row.deadline_at)) return { ok: false, status: 409, error: DECLINE_ERRORS.late };

  const declineId = (deps.newId ?? (() => crypto.randomUUID()))(), what = opportunitySentence(row);
  const claimed = `EXISTS (SELECT 1 FROM opportunity_responses WHERE request_id = ? AND answer = 'not_interested' AND answered_at = ?)`;
  const results = await database.batch([
    database.prepare("UPDATE opportunity_responses SET answer = 'not_interested', answered_at = ? WHERE request_id = ? AND answer IS NULL AND closed_at IS NULL AND deadline_at > ?").bind(at, requestId, at),
    database.prepare(`INSERT INTO opportunity_declines (id, opportunity_id, account_id, action, reason, note, created_at, declined_by, shown) SELECT ?,?,?,?,?,?,?,?,? WHERE ${claimed}`)
      .bind(declineId, row.opportunity_id, accountId, input.action, input.action === "tell_us_why" ? input.reason : null, input.action === "tell_us_why" ? input.note : null, at, actorId, what, requestId, at),
    // Only Decline anyway ends the guarantee, and an ended guarantee keeps its first record.
    ...(input.action === "decline_anyway" ? [database.prepare(`INSERT INTO player_guarantee (account_id, status, changed_at, changed_by, reason) SELECT ?,'ended_declined_matched',?,?,? WHERE ${claimed}
      ON CONFLICT (account_id) DO UPDATE SET status = excluded.status, changed_at = excluded.changed_at, changed_by = excluded.changed_by, reason = excluded.reason WHERE player_guarantee.status = 'active'`)
      .bind(accountId, at, actorId, `Declined anyway: ${what}`, requestId, at)] : []),
    ...(row.submission_id ? [database.prepare(`INSERT INTO plan_events (id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE ${claimed}`)
      .bind(crypto.randomUUID(), row.submission_id, at, "opportunity_response_answered", actorId, JSON.stringify({ requestId, opportunityId: row.opportunity_id, answer: "not_interested", matched: true, action: input.action }), requestId, at)] : []),
  ]);
  if (results[0].meta.changes !== 1 || results[1].meta.changes !== 1) return { ok: false, status: 409, error: DECLINE_ERRORS.answered };
  // Issue #862: the same bell as any other answer, so Recruitment staff (who get no flag) hear of it. It says Not interested, never the reason.
  try { await answerNotice(database, { requestId, name: row.name?.trim() || "A player", answer: "not_interested", at }).run(); } catch { log("opportunity_answer_log_failed"); }

  // The team hears of it: one flag per decline (the once key), whatever happens to the email. A flag that fails here is raised by the cron (`raiseMissingDeclineFlags`).
  try { await raiseDeclineFlag(deps, { id: declineId, accountId, submissionId: row.submission_id, action: input.action, reason: input.action === "tell_us_why" ? input.reason : null, note: input.action === "tell_us_why" ? input.note : null, shown: what }); }
  catch { log("opportunity_decline_flag_failed"); }
  return { ok: true, action: input.action, guarantee: input.action === "decline_anyway" ? "ended_declined_matched" : "active" };
}

export type DecisionResult = { ok: true; decision: DeclineDecision; messaged: boolean } | { ok: false; status: 400 | 404 | 409; error: string };
export const DECISION_ERRORS = {
  decision: "Choose Reason accepted or Guarantee ended.",
  missing: "This decline was not found.",
  nothingToDecide: "A decline with no reason has nothing to decide: the guarantee ended when the player declined.",
  decided: "The team already recorded a decision on this decline.",
} as const;

/** Staff record Reason accepted or Guarantee ended on a Tell us why. The decision is claimed once (a second one is refused); then the flag resolves and the player is told. */
export async function decideDecline(deps: { database: D1Database; now?: () => number }, actor: { id: string; name?: string | null }, declineId: string, body: unknown): Promise<DecisionResult> {
  const decision = (body && typeof body === "object" ? (body as { decision?: unknown }).decision : undefined);
  if (!isDeclineDecision(decision)) return { ok: false, status: 400, error: DECISION_ERRORS.decision };
  const database = deps.database;
  const row = ID.test(declineId) ? await database.prepare("SELECT account_id, action, decision, decided_at, shown FROM opportunity_declines WHERE id = ?").bind(declineId)
    .first<{ account_id: string; action: DeclineAction; decision: DeclineDecision | null; decided_at: string | null; shown: string }>() : null;
  if (!row) return { ok: false, status: 404, error: DECISION_ERRORS.missing };
  if (row.action !== "tell_us_why") return { ok: false, status: 409, error: DECISION_ERRORS.nothingToDecide };
  if (row.decision) {
    // A repeat of a decision retries the flag's resolve, which may have failed after the decision was saved.
    await resolveAdminFlag(database, { onceKey: declineReviewKey(declineId) }, actor.id, row.decided_at ?? undefined).catch(() => log("opportunity_decline_flag_resolve_failed"));
    return { ok: false, status: 409, error: DECISION_ERRORS.decided };
  }
  const at = iso((deps.now ?? Date.now)()), what = row.shown;
  const decided = `EXISTS (SELECT 1 FROM opportunity_declines WHERE id = ? AND decision = ? AND decided_at = ?)`;
  const results = await database.batch([
    database.prepare("UPDATE opportunity_declines SET decision = ?, decided_by = ?, decided_at = ? WHERE id = ? AND action = 'tell_us_why' AND decision IS NULL").bind(decision, actor.id, at, declineId),
    // Reason accepted changes nothing. Guarantee ended ends it, unless it had ended already (the first record stays).
    ...(decision === "guarantee_ended" ? [database.prepare(`INSERT INTO player_guarantee (account_id, status, changed_at, changed_by, reason) SELECT ?,'ended_team_decision',?,?,? WHERE ${decided}
      ON CONFLICT (account_id) DO UPDATE SET status = excluded.status, changed_at = excluded.changed_at, changed_by = excluded.changed_by, reason = excluded.reason WHERE player_guarantee.status = 'active'`)
      .bind(row.account_id, at, actor.id, `Guarantee ended after review: ${what}`, declineId, decision, at)] : []),
  ]);
  if (results[0].meta.changes !== 1) return { ok: false, status: 409, error: DECISION_ERRORS.decided };
  await resolveAdminFlag(database, { onceKey: declineReviewKey(declineId) }, actor.id, at).catch(() => log("opportunity_decline_flag_resolve_failed"));
  const sent = await sendStaffMessage({ database, now: deps.now }, actor, row.account_id, { body: decisionMessage(decision, what) }).catch(() => ({ ok: false as const }));
  if (!sent.ok) log("opportunity_decision_message_failed");
  return { ok: true, decision, messaged: sent.ok };
}

/* ---------- Routes ---------- */

const answer = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
type Viewer = Parameters<typeof workflowDenied>[0] & { id: string; name?: string | null };

/** POST /api/player/opportunities/requests/<id>/decline `{ action, reason?, note? }`: an active player, same origin, their own request only. */
export async function playerDeclineRoute(request: Request, deps: FlowDeps, user: { id: string; actorId?: string; role: string; status: string } | null | undefined, requestId: string): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  if (!user || user.status !== "active") return answer({ error: "Sign in required." }, 401);
  if (!can(user, "player.self")) return answer({ error: "Not allowed." }, 403);
  const body = await request.json().catch(() => undefined);
  try {
    const result = await declineMatched(deps, user.id, requestId, body, actorIdOf(user));
    return result.ok ? answer({ ok: true, action: result.action, guarantee: result.guarantee }) : answer({ error: result.error }, result.status);
  } catch { log("opportunity_decline_failed"); return answer({ error: "Your answer could not be saved. Try again." }, 500); }
}

/** POST /api/opportunity-declines/<id>/decision `{ decision }`: `flags.manage` (admins), same origin. */
export async function declineDecisionRoute(request: Request, deps: { database: D1Database; now?: () => number }, user: Viewer | null | undefined, declineId: string): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  const denied = workflowDenied(user, "flags.manage");
  if (denied) return denied;
  const body = await request.json().catch(() => undefined);
  try {
    const result = await decideDecline(deps, user!, declineId, body);
    return result.ok ? answer({ ok: true, decision: result.decision, label: DECLINE_DECISION_LABEL[result.decision], messaged: result.messaged }) : answer({ error: result.error }, result.status);
  } catch { log("opportunity_decision_failed"); return answer({ error: "The decision could not be saved. Try again." }, 500); }
}
