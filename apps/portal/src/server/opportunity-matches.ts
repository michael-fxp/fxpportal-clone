import { CLUB_OUTREACH_UNPAID_REFUSAL } from "@/lib/opportunities";
import { MATCHED_TAG } from "@/lib/opportunity-presentations";
import { REQUESTED_HREF, respondLine, responseDeadline } from "@/lib/opportunity-responses";
import { mailFacts, matchedAlertMail, replyByText } from "@/lib/opportunity-mail";
import { readR3Settings } from "@/lib/r3-settings";
import { openOpportunityRows } from "./journey-admin";
import { mailPlayer, opportunityLine } from "./opportunity-responses";
import type { ResponseDeps } from "./opportunity-responses";
import { fitContext, lockMessage, requestLock } from "./opportunity-requests";
import { levelBlock } from "@/lib/levels";
import type { LevelBlock } from "@/lib/levels";
import { can } from "@/lib/permissions";
import { judgedLevel, OPPORTUNITY_CHANGED, playerZone, presentationStatement, STILL_AS_JUDGED, WITH_REQUEST } from "./opportunity-record";
import { NOT_LIVE_LINE, accountForContact, readLiveState } from "./player-stage";
import { workflowDenied } from "./player-workflow";
import type { Mail } from "@/lib/approval-notice";
import { requireSameOrigin } from "./security";

/**
 * Issue #593 (R3.1 spec 7.1): "Match to player". The team has judged an opportunity a fit and discussed it with the player; staff set it as Matched when posting it to them.
 * - A match is a request that staff made for the player: a row in `opportunity_requests` already Sent to club, with the reply window open (`opportunity_responses`, 48 hours by the
 *   `opportunity_reply_hours` setting), so the player's Requested list, the reminder at 42 hours, the answer and the staff views all work as they do for any request.
 * - It is also a presentation of kind matched in the permanent log. That row is what makes the opportunity Matched for the player (the decline step of 7.2 reads it), so the request,
 *   the response, the log row, the player's notice and the plan event are one batch. The batch tells the player in the portal (channel portal); the email (X-OPPORTUNITY-ALERT,
 *   MATCHED) then adds the channel email, so the log reads `both`.
 * - Refused: a player with no account, a profile not live, requests locked (payment, onboarding, balance, a migrated membership), an opportunity that is not open, or one the player
 *   already has a request for. A paused player can still be matched: the pause is about requests the player makes, and the team chose this one.
 * - Issue #764: also refused below the opportunity's minimum level or with no level. Position, age and passport stay the team's judgement.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const ID = /^[A-Za-z0-9-]{1,64}$/;
const iso = (ms: number) => new Date(ms).toISOString();

export const MATCH_ERRORS = {
  opportunity: "Choose an open opportunity.",
  noAccount: "This player has no portal account.",
  missing: "This opportunity is not open.",
  duplicate: "This player already has a request for this opportunity.",
  inactive: "This player's account is not active.",
  below_level: "This player is below the minimum level for this opportunity.",
  level_missing: "This player has no playing level yet.",
} as const;
/** Added for a viewer who cannot set a level (Recruitment staff); admins get a link to it instead. */
export const ASK_ADMIN = "Ask an admin to check the level.";
export const MATCHED_NOTICE_TITLE = "We've matched you to an opportunity";

export type MatchResult = { ok: true; requestId: string; deadlineAt: string; emailed: boolean } | { ok: false; status: 400 | 404 | 409; error: string; levelBlock?: LevelBlock };

export async function matchOpportunity(deps: Partial<ResponseDeps> & { database: D1Database }, actor: { id: string }, contactId: string, body: unknown): Promise<MatchResult> {
  const database = deps.database, input = (body && typeof body === "object" ? body : {}) as { opportunityId?: unknown };
  const opportunityId = typeof input.opportunityId === "string" && ID.test(input.opportunityId) ? input.opportunityId : null;
  if (!opportunityId) return { ok: false, status: 400, error: MATCH_ERRORS.opportunity };
  const accountId = await accountForContact(database, contactId);
  if (!accountId) return { ok: false, status: 404, error: MATCH_ERRORS.noAccount };
  const player = await database.prepare("SELECT email, name, status, role FROM account WHERE id = ?").bind(accountId).first<{ email: string | null; name: string | null; status: string; role: string }>();
  if (!player || player.role !== "player") return { ok: false, status: 404, error: MATCH_ERRORS.noAccount };
  if (player.status !== "active") return { ok: false, status: 409, error: MATCH_ERRORS.inactive };
  const live = await readLiveState(database, accountId);
  if (live.newFlow && !live.liveAt) return { ok: false, status: 409, error: NOT_LIVE_LINE };
  const lock = await requestLock({ database, zone: deps.zone, now: deps.now }, accountId);
  if (lock.locked) return { ok: false, status: 409, error: lock.reasons.some(item => item.reason === "plan_not_paid") ? CLUB_OUTREACH_UNPAID_REFUSAL : lockMessage(lock) };
  const row = (await openOpportunityRows(database)).find(item => item.id === opportunityId);
  if (!row) return { ok: false, status: 404, error: MATCH_ERRORS.missing };
  if (await database.prepare("SELECT 1 FROM opportunity_requests WHERE opportunity_id = ? AND account_id = ?").bind(opportunityId, accountId).first()) return { ok: false, status: 409, error: MATCH_ERRORS.duplicate };

  const nowMs = (deps.now ?? Date.now)(), at = iso(nowMs), settings = await readR3Settings(database);
  const { player: { tier } } = await fitContext(database, accountId, { positions: [], passports: [] }, deps.zone || "Asia/Manila", nowMs);
  const block = levelBlock(tier, row.levelTier);
  if (block) return { ok: false, status: 409, error: MATCH_ERRORS[block], levelBlock: block };
  const deadlineMs = responseDeadline(nowMs, settings.opportunity_reply_hours), deadlineAt = iso(deadlineMs), requestId = (deps.newId ?? (() => crypto.randomUUID()))();
  const submission = await database.prepare("SELECT id FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(accountId).first<{ id: string }>();
  try {
    const [written] = await database.batch([
      // Issue #764: the level is judged above; the row is written only while the role still has it, and the rest only with the row.
      database.prepare(`INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at, status_by) SELECT ?,?,?,'sent_to_club',?,?,? ${STILL_AS_JUDGED}`)
        .bind(requestId, opportunityId, accountId, at, at, actor.id, opportunityId, judgedLevel(row.levelTier)),
      database.prepare(`INSERT INTO opportunity_responses(request_id, responded_at, responded_by, deadline_at) SELECT ?,?,?,? ${WITH_REQUEST}`).bind(requestId, at, actor.id, deadlineAt, requestId),
      presentationStatement(database, { opportunityId, accountId, kind: "matched", via: "portal", at, by: actor.id, shown: opportunityLine(row) }, requestId),
      database.prepare(`INSERT OR IGNORE INTO notifications (id, account_id, kind, title, body, href, created_at) SELECT ?,?,?,?,?,?,? ${WITH_REQUEST}`)
        .bind(`opportunity-matched:${requestId}`, accountId, "opportunity_request", MATCHED_NOTICE_TITLE, `${MATCHED_TAG}: ${opportunityLine(row)}. ${respondLine(settings.opportunity_reply_hours)}`, REQUESTED_HREF, at, requestId),
      ...(submission ? [database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? ${WITH_REQUEST}`)
        .bind(crypto.randomUUID(), submission.id, at, "opportunity_matched", actor.id, JSON.stringify({ requestId, opportunityId, country: row.country, deadlineAt }), requestId)] : []),
    ]);
    if (written!.meta.changes !== 1) return { ok: false, status: 409, error: OPPORTUNITY_CHANGED };
  } catch (error) {
    if (String(error).includes("UNIQUE")) return { ok: false, status: 409, error: MATCH_ERRORS.duplicate };
    log("opportunity_match_failed");
    throw error;
  }
  let emailed = false;
  if (player.email && deps.baseUrl) {
    const replyBy = replyByText(deadlineMs, await playerZone(database, accountId, deps.zone || "Asia/Manila"));
    const mail: Mail = matchedAlertMail({ to: player.email, name: player.name, facts: mailFacts(row), replyBy, baseUrl: deps.baseUrl });
    emailed = await mailPlayer(deps, submission?.id ?? null, mail, "opportunity_matched");
    // The email went out: the log reads `both` (the batch above already told the player in the portal).
    if (emailed) await presentationStatement(database, { opportunityId, accountId, kind: "matched", via: "email", at, by: actor.id, shown: opportunityLine(row) }).run().catch(() => log("opportunity_presentation_failed"));
  }
  return { ok: true, requestId, deadlineAt, emailed };
}

type Viewer = Parameters<typeof workflowDenied>[0] & { id: string };
/** POST /api/players/<contact id>/opportunity-match `{ opportunityId }`: `opportunities.manage` (admins and Recruitment staff), same origin. */
export async function matchRoute(request: Request, deps: Partial<ResponseDeps> & { database: D1Database }, user: Viewer | null | undefined, contactId: string): Promise<Response> {
  const answer = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  const denied = workflowDenied(user, "opportunities.manage");
  if (denied) return denied;
  const body = await request.json().catch(() => undefined);
  try {
    const result = await matchOpportunity(deps, user!, contactId, body);
    if (result.ok) return answer({ ok: true, requestId: result.requestId, deadlineAt: result.deadlineAt, emailed: result.emailed });
    const error = result.levelBlock && !can(user, "players.list") ? `${result.error} ${ASK_ADMIN}` : result.error;
    return answer({ error, ...(result.levelBlock ? { levelBlock: result.levelBlock } : {}) }, result.status);
  } catch { return answer({ error: "The match could not be saved. Try again." }, 500); }
}
