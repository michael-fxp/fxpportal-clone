import { fitsOpportunity, positionsText, KIND_LABEL } from "@/lib/opportunities";
import type { LiveOpportunity } from "@/lib/opportunities";
import {
  ALERT_MAX_AGE_DAYS, ALERT_NOTICE_TITLE, ANSWER_LABEL, CLUB_RESPONDED_TITLE, OPPORTUNITIES_HREF, REMINDER_LINE, REMINDER_TITLE, REQUESTED_HREF, RESPOND_LINE, RESPONSE_MESSAGES,
  isResponseAnswer, reminderDue, responseDeadline,
} from "@/lib/opportunity-responses";
import type { ResponseAnswer, ResponseOutcome, ResponseState } from "@/lib/opportunity-responses";
import { addDays, countryName, todayIn } from "@/lib/payment-plan";
import { brandButton, brandEmailLayout, brandParagraph, emailLogoUrl } from "@/lib/email-layout";
import { mailAllowed } from "@/lib/mail-guard";
import type { Mail } from "@/lib/approval-notice";
import { openOpportunityRows } from "./journey-admin";
import { fitContext } from "./opportunity-requests";
import { moveStageAfter } from "./player-stage";
import { sendLogged } from "./payment-flow";
import type { FlowDeps } from "./payment-flow";
import { requireSameOrigin } from "./security";
import { can } from "@/lib/permissions";

/**
 * Issue #267 (migration 0072): the new-opportunity alert and the club's response window. Logs carry an event name only; every step is in `plan_events` on the player's newest
 * submission (none for an old-flow player without one).
 * - Alert: when an admin opens (publishes) an opportunity, each live player it fits (`fitsOpportunity`, the Fits me rule with #277's lists) gets one in-app notice and one email.
 *   Once per player and opportunity (`opportunity_alerts`), so re-opening it sends nothing twice. No alert for an archived row or one dated more than 60 days back.
 *   A player whose requests are locked (#264, #276) is alerted too; the request itself stays locked.
 * - Club responded: staff mark a request that is Sent to club; the player has 24 hours to answer Interested or Not interested (notice and email at once).
 * - The 15-minute cron (`runOpportunityJobs`): one reminder 6 hours before the deadline (in-app and email; WhatsApp later, behind a switch), and the "No response" log at the deadline.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const ID = /^[A-Za-z0-9-]{1,64}$/;
const iso = (ms: number) => new Date(ms).toISOString();

/** What the alert and the response steps need: the D1 and, for the emails, the mailer and its guard (as the payment flow's). */
export type ResponseDeps = Pick<FlowDeps, "database" | "mailer" | "environment" | "testRecipients" | "baseUrl" | "zone" | "whatsappUrl" | "now" | "newId">;
const nowOf = (deps: { now?: () => number }) => (deps.now ?? Date.now)();

const newestSubmission = (database: D1Database, accountId: string) =>
  database.prepare("SELECT id FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(accountId).first<{ id: string }>().then(row => row?.id ?? null);
const planEvent = (database: D1Database, submissionId: string, at: string, kind: string, actorId: string | null, detail: Record<string, unknown>) =>
  database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(), submissionId, at, kind, actorId, JSON.stringify(detail));
/** A notice with a fixed id, so the same step never notifies twice. */
const notice = (database: D1Database, id: string, accountId: string, kind: string, title: string, body: string | null, href: string, at: string) =>
  database.prepare("INSERT OR IGNORE INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)").bind(id, accountId, kind, title, body, href, at);

/** One player email: logged on the submission when there is one (`sendLogged`, with the mail guard), else sent through the guard only. Never throws. */
async function mailPlayer(deps: Partial<ResponseDeps> & { database: D1Database }, submissionId: string | null, mail: Mail, template: string): Promise<boolean> {
  if (!deps.environment) return false;
  if (submissionId) return sendLogged({ ...deps, testRecipients: deps.testRecipients ?? [], baseUrl: deps.baseUrl ?? "", zone: deps.zone ?? "Asia/Manila" } as FlowDeps, submissionId, "player", mail, template);
  if (!deps.mailer || !mailAllowed(deps.environment, deps.testRecipients ?? [], mail.to)) return false;
  try { await deps.mailer(mail); return true; } catch { log("opportunity_mail_failed"); return false; }
}

/* ---------- The emails (the shared player layout, with the privacy footer) ---------- */

const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] ?? "";
function playerMail(input: { to: string; name: string | null; subject: string; lead: string; href: string; action: string; baseUrl: string; whatsappUrl?: string; extra?: string }): Mail {
  const link = new URL(input.href, input.baseUrl).href, first = firstName(input.name), lines = [input.lead, ...(input.extra ? [input.extra] : [])];
  const html = brandEmailLayout({ preheader: input.subject, logoUrl: emailLogoUrl(link), headline: first ? `Hi ${first}` : input.subject, line: first ? input.subject : undefined,
    whatsappUrl: input.whatsappUrl, blocks: [...lines.map(brandParagraph), brandButton(link, input.action)] });
  return { to: input.to, subject: input.subject, html, text: [...lines, `${input.action}: ${link}`].join("\n\n") };
}
/** The opportunity in words: "Sweden · Division 2: Striker · Trial". Never a club name: the row has none. */
export const opportunityLine = (row: Pick<LiveOpportunity, "country" | "division" | "positions" | "kind" | "timing">) =>
  `${[countryName(row.country), row.division].filter(Boolean).join(" · ")}: ${[positionsText(row.positions), KIND_LABEL[row.kind], row.timing].filter(Boolean).join(" · ")}`;
export const alertMail = (input: { to: string; name: string | null; line: string; baseUrl: string; whatsappUrl?: string }) => playerMail({
  ...input, subject: ALERT_NOTICE_TITLE, lead: `A new opportunity that fits your profile is open: ${input.line}.`, extra: "Open Opportunities to see it.", href: OPPORTUNITIES_HREF, action: "View opportunity",
});
export const clubRespondedMail = (input: { to: string; name: string | null; baseUrl: string; whatsappUrl?: string }) => playerMail({
  ...input, subject: CLUB_RESPONDED_TITLE, lead: `${RESPOND_LINE} Choose Interested or Not interested.`, href: REQUESTED_HREF, action: "Answer the club",
});
export const reminderMail = (input: { to: string; name: string | null; baseUrl: string; whatsappUrl?: string }) => playerMail({
  ...input, subject: REMINDER_TITLE, lead: REMINDER_LINE, extra: "After the deadline the FXP team closes the request.", href: REQUESTED_HREF, action: "Answer the club",
});

/* ---------- The new-opportunity alert ---------- */

/** Active player accounts whose newest new-flow registration is live (`profile_live_at`), with the email and that submission. D1 only: no GHL read. */
const LIVE_PLAYERS_SQL = `SELECT a.id, a.email, a.name, s.id AS submission_id FROM account a
  JOIN onboarding_submissions s ON s.id = (SELECT n.id FROM onboarding_submissions n WHERE n.player_account_id = a.id AND n.flow_version = 2 ORDER BY n.submitted_at DESC, n.rowid DESC LIMIT 1)
  JOIN payment_plan_extras x ON x.submission_id = s.id AND x.profile_live_at IS NOT NULL
  WHERE a.role = 'player' AND a.status = 'active' ORDER BY a.id LIMIT 5000`;
type LivePlayer = { id: string; email: string | null; name: string | null; submission_id: string };

/** The rule for an alert: open, not archived, dated no more than 60 days back (a future date is fine). */
export function alertable(row: Pick<LiveOpportunity, "status" | "archived" | "opportunityOn">, today: string): boolean {
  return row.status === "open" && !row.archived && row.opportunityOn >= addDays(today, -ALERT_MAX_AGE_DAYS);
}

export type AlertCounts = { alerts: number; alertEmails: number };
/**
 * Fans the alert out for one opportunity. Each fitting live player is claimed in `opportunity_alerts` first (the primary key), so a repeated or concurrent call alerts nobody twice.
 * Then the notice and the `opportunity_alert_sent` event (one batch), then the email. A failure for one player is logged and never stops the others.
 */
export async function alertNewOpportunity(deps: ResponseDeps, opportunityId: string): Promise<AlertCounts> {
  const counts: AlertCounts = { alerts: 0, alertEmails: 0 };
  const database = deps.database, nowMs = nowOf(deps), at = iso(nowMs), zone = deps.zone || "Asia/Manila";
  const row = (await openOpportunityRows(database)).find(item => item.id === opportunityId);
  if (!row || !alertable(row, todayIn(zone, nowMs))) return counts;
  const players = (await database.prepare(LIVE_PLAYERS_SQL).all<LivePlayer>()).results, line = opportunityLine(row);
  for (const player of players) {
    try {
      const context = await fitContext(database, player.id, { positions: [], passports: [] }, zone, nowMs);
      if (!fitsOpportunity(row, context.player)) continue;
      const claimed = await database.prepare("INSERT OR IGNORE INTO opportunity_alerts(opportunity_id, account_id, created_at) VALUES (?,?,?)").bind(row.id, player.id, at).run();
      if (claimed.meta.changes !== 1) continue;
      await database.batch([
        notice(database, `opportunity-alert:${row.id}:${player.id}`, player.id, "opportunity_alert", ALERT_NOTICE_TITLE, line, OPPORTUNITIES_HREF, at),
        planEvent(database, player.submission_id, at, "opportunity_alert_sent", null, { opportunityId: row.id, country: row.country }),
      ]);
      counts.alerts++;
      if (!player.email) continue;
      if (await mailPlayer(deps, player.submission_id, alertMail({ to: player.email, name: player.name, line, baseUrl: deps.baseUrl, whatsappUrl: deps.whatsappUrl }), "opportunity_alert")) {
        await database.prepare("UPDATE opportunity_alerts SET emailed_at = ? WHERE opportunity_id = ? AND account_id = ?").bind(at, row.id, player.id).run();
        counts.alertEmails++;
      }
    } catch { log("opportunity_alert_failed"); }
  }
  return counts;
}

/* ---------- Club responded, and the player's answer ---------- */

type ResponseRow = { responded_at: string; deadline_at: string; answer: ResponseAnswer | null; answered_at: string | null; outcome: ResponseOutcome | null };
const responseState = (row: ResponseRow): ResponseState => ({ respondedAt: row.responded_at, deadlineAt: row.deadline_at, answer: row.answer, answeredAt: row.answered_at, outcome: row.outcome });
/** The responses of a set of requests, by request id. */
export async function readResponses(database: D1Database, requestIds: readonly string[]): Promise<Map<string, ResponseState>> {
  const found = new Map<string, ResponseState>();
  for (let start = 0; start < requestIds.length; start += 90) {
    const ids = requestIds.slice(start, start + 90);
    const { results } = await database.prepare(`SELECT request_id, responded_at, deadline_at, answer, answered_at, outcome FROM opportunity_responses WHERE request_id IN (${ids.map(() => "?").join(",")})`)
      .bind(...ids).all<ResponseRow & { request_id: string }>();
    for (const row of results) found.set(row.request_id, responseState(row));
  }
  return found;
}

export const CLUB_RESPONDED_ERRORS = { missing: "This request was not found.", notSent: "Only a request sent to the club can be marked Club responded." } as const;
export type ClubRespondedResult = { ok: true; deadlineAt: string } | { ok: false; status: 404 | 409; error: string };
/**
 * Staff mark "Club responded" on a request that is Sent to club: the deadline is 24 hours from now. The row, the `opportunity_club_responded` event and the player's notice are
 * one batch; then the email. Marking it again changes nothing (the first deadline stands).
 */
export async function markClubResponded(deps: Partial<ResponseDeps> & { database: D1Database }, actor: { id: string }, requestId: string): Promise<ClubRespondedResult> {
  const database = deps.database;
  const row = ID.test(requestId) ? await database.prepare(`SELECT r.account_id, r.opportunity_id, r.status, a.email, a.name FROM opportunity_requests r LEFT JOIN account a ON a.id = r.account_id WHERE r.id = ?`)
    .bind(requestId).first<{ account_id: string; opportunity_id: string; status: string; email: string | null; name: string | null }>() : null;
  if (!row) return { ok: false, status: 404, error: CLUB_RESPONDED_ERRORS.missing };
  const existing = await database.prepare("SELECT deadline_at FROM opportunity_responses WHERE request_id = ?").bind(requestId).first<{ deadline_at: string }>();
  if (existing) return { ok: true, deadlineAt: existing.deadline_at };
  if (row.status !== "sent_to_club") return { ok: false, status: 409, error: CLUB_RESPONDED_ERRORS.notSent };
  const nowMs = nowOf(deps), at = iso(nowMs), deadlineAt = iso(responseDeadline(nowMs)), submission = await newestSubmission(database, row.account_id);
  const inserted = await database.prepare("INSERT OR IGNORE INTO opportunity_responses(request_id, responded_at, responded_by, deadline_at) VALUES (?,?,?,?)")
    .bind(requestId, at, actor.id, deadlineAt).run();
  if (inserted.meta.changes !== 1) {
    const raced = await database.prepare("SELECT deadline_at FROM opportunity_responses WHERE request_id = ?").bind(requestId).first<{ deadline_at: string }>();
    return { ok: true, deadlineAt: raced?.deadline_at ?? deadlineAt };
  }
  try {
    await database.batch([
      ...(submission ? [planEvent(database, submission, at, "opportunity_club_responded", actor.id, { requestId, opportunityId: row.opportunity_id, deadlineAt })] : []),
      notice(database, `opportunity-responded:${requestId}`, row.account_id, "opportunity_request", CLUB_RESPONDED_TITLE, RESPOND_LINE, REQUESTED_HREF, at),
    ]);
  } catch { log("opportunity_club_responded_log_failed"); }
  // Issue #273: a club response lifts the player to stage 3 (In discussions) if they are below it.
  await moveStageAfter({ database, now: () => nowMs }, row.account_id, "club_responded");
  if (row.email && deps.baseUrl) await mailPlayer(deps, submission, clubRespondedMail({ to: row.email, name: row.name, baseUrl: deps.baseUrl, whatsappUrl: deps.whatsappUrl }), "opportunity_club_responded");
  return { ok: true, deadlineAt };
}

/**
 * The close's statements (staff set Closed on a request): the response, if any, gets its outcome (the answer, else No response once the deadline has passed) and an
 * `opportunity_response_outcome` event. Nothing without a response row or once closed.
 */
export async function closeResponseStatements(database: D1Database, input: { requestId: string; actorId: string; at: string; nowMs: number; submissionId: string | null }): Promise<D1PreparedStatement[]> {
  const row = await database.prepare("SELECT deadline_at, answer, closed_at FROM opportunity_responses WHERE request_id = ?").bind(input.requestId)
    .first<{ deadline_at: string; answer: ResponseAnswer | null; closed_at: string | null }>();
  if (!row || row.closed_at) return [];
  const outcome: ResponseOutcome | null = row.answer ?? (input.nowMs >= Date.parse(row.deadline_at) ? "no_response" : null);
  return [
    database.prepare("UPDATE opportunity_responses SET closed_at = ?, closed_by = ?, outcome = ? WHERE request_id = ? AND closed_at IS NULL").bind(input.at, input.actorId, outcome, input.requestId),
    ...(input.submissionId ? [planEvent(database, input.submissionId, input.at, "opportunity_response_outcome", input.actorId, { requestId: input.requestId, outcome })] : []),
  ];
}

export type AnswerResult = { ok: true; answer: ResponseAnswer } | { ok: false; status: 400 | 404 | 409; error: string };
/**
 * The player answers the club, once, before the deadline: their own request only (another account's request is 404), Sent to club with a response not closed. The answer and the
 * `opportunity_response_answered` event are one batch; the active admins get a notice so the team can act.
 */
export async function answerResponse(deps: { database: D1Database; now?: () => number }, accountId: string, requestId: string, body: unknown): Promise<AnswerResult> {
  const answer = (body && typeof body === "object" ? (body as { answer?: unknown }).answer : undefined);
  if (!isResponseAnswer(answer)) return { ok: false, status: 400, error: RESPONSE_MESSAGES.answer };
  const database = deps.database;
  const row = ID.test(requestId) ? await database.prepare(`SELECT r.status, r.opportunity_id, a.name, x.deadline_at, x.answer, x.closed_at FROM opportunity_requests r
    LEFT JOIN opportunity_responses x ON x.request_id = r.id LEFT JOIN account a ON a.id = r.account_id WHERE r.id = ? AND r.account_id = ?`).bind(requestId, accountId)
    .first<{ status: string; opportunity_id: string; name: string | null; deadline_at: string | null; answer: string | null; closed_at: string | null }>() : null;
  if (!row) return { ok: false, status: 404, error: RESPONSE_MESSAGES.missing };
  if (row.status !== "sent_to_club" || !row.deadline_at || row.closed_at) return { ok: false, status: 409, error: RESPONSE_MESSAGES.notOpen };
  if (row.answer) return { ok: false, status: 409, error: RESPONSE_MESSAGES.answered };
  const nowMs = nowOf(deps), at = iso(nowMs);
  if (nowMs >= Date.parse(row.deadline_at)) return { ok: false, status: 409, error: RESPONSE_MESSAGES.late };
  const saved = await database.prepare("UPDATE opportunity_responses SET answer = ?, answered_at = ? WHERE request_id = ? AND answer IS NULL AND closed_at IS NULL AND deadline_at > ?")
    .bind(answer, at, requestId, at).run();
  if (saved.meta.changes !== 1) return { ok: false, status: 409, error: RESPONSE_MESSAGES.answered };
  const submission = await newestSubmission(database, accountId), name = row.name?.trim() || "A player";
  const admins = (await database.prepare("SELECT id FROM account WHERE role = 'admin' AND status = 'active'").all<{ id: string }>()).results;
  try {
    await database.batch([
      ...(submission ? [planEvent(database, submission, at, "opportunity_response_answered", accountId, { requestId, opportunityId: row.opportunity_id, answer })] : []),
      ...admins.map(admin => notice(database, `opportunity-answer:${requestId}:${admin.id}`, admin.id, "opportunity_answer", `${name} answered the club: ${ANSWER_LABEL[answer]}`, null, "/opportunities", at)),
    ]);
  } catch { log("opportunity_answer_log_failed"); }
  return { ok: true, answer };
}

/* ---------- The 15-minute cron ---------- */

export type OpportunityJobCounts = { responseReminders: number; responseExpiries: number };
type OpenResponse = { request_id: string; deadline_at: string; account_id: string; email: string | null; name: string | null };
/**
 * Every 15 minutes, with the other jobs: for each response not answered and not closed on a request still Sent to club,
 * - from 6 hours before the deadline until it, one reminder (claimed by `reminded_at` first, so two runs send once): an in-app notice and an email, logged;
 * - at the deadline, `opportunity_response_expired` is logged once (`expired_at`): staff see "No response" and can close it.
 * A missed reminder (the cron did not run in the window) is not sent late.
 */
export async function runOpportunityJobs(deps: ResponseDeps): Promise<OpportunityJobCounts> {
  const counts: OpportunityJobCounts = { responseReminders: 0, responseExpiries: 0 };
  const database = deps.database, nowMs = nowOf(deps), at = iso(nowMs);
  const { results } = await database.prepare(`SELECT x.request_id, x.deadline_at, r.account_id, a.email, a.name FROM opportunity_responses x JOIN opportunity_requests r ON r.id = x.request_id
    LEFT JOIN account a ON a.id = r.account_id
    WHERE x.answer IS NULL AND x.closed_at IS NULL AND r.status = 'sent_to_club' AND (x.reminded_at IS NULL OR x.expired_at IS NULL) LIMIT 500`).all<OpenResponse>();
  for (const row of results) {
    try {
      const deadlineMs = Date.parse(row.deadline_at);
      if (reminderDue(deadlineMs, nowMs)) {
        const claimed = await database.prepare("UPDATE opportunity_responses SET reminded_at = ? WHERE request_id = ? AND reminded_at IS NULL AND answer IS NULL").bind(at, row.request_id).run();
        if (claimed.meta.changes === 1) {
          counts.responseReminders++;
          const submission = await newestSubmission(database, row.account_id);
          await database.batch([
            notice(database, `opportunity-reminder:${row.request_id}`, row.account_id, "opportunity_request", REMINDER_TITLE, REMINDER_LINE, REQUESTED_HREF, at),
            ...(submission ? [planEvent(database, submission, at, "opportunity_response_reminder", null, { requestId: row.request_id, deadlineAt: row.deadline_at, channels: ["in_app", "email"] })] : []),
          ]);
          if (row.email) await mailPlayer(deps, submission, reminderMail({ to: row.email, name: row.name, baseUrl: deps.baseUrl, whatsappUrl: deps.whatsappUrl }), "opportunity_response_reminder");
        }
      }
      if (nowMs >= deadlineMs) {
        const expired = await database.prepare("UPDATE opportunity_responses SET expired_at = ? WHERE request_id = ? AND expired_at IS NULL AND answer IS NULL").bind(at, row.request_id).run();
        if (expired.meta.changes === 1) {
          counts.responseExpiries++;
          const submission = await newestSubmission(database, row.account_id);
          if (submission) await planEvent(database, submission, at, "opportunity_response_expired", null, { requestId: row.request_id, deadlineAt: row.deadline_at, outcome: "no_response" }).run();
        }
      }
    } catch { log("opportunity_job_failed"); }
  }
  return counts;
}

/* ---------- Routes ---------- */

const answerJson = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** POST /api/player/opportunities/requests/<id>/response `{ answer }`: an active player, same origin, their own request only. */
export async function playerAnswerRoute(request: Request, deps: { database: D1Database; now?: () => number }, user: { id: string; role: string; status: string } | null | undefined,
  requestId: string): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answerJson({ error: "Not allowed." }, 403); }
  if (!user || user.status !== "active") return answerJson({ error: "Sign in required." }, 401);
  if (!can(user, "player.self")) return answerJson({ error: "Not allowed." }, 403);
  const body = await request.json().catch(() => undefined);
  try {
    const result = await answerResponse(deps, user.id, requestId, body);
    return result.ok ? answerJson({ ok: true, answer: result.answer }) : answerJson({ error: result.error }, result.status);
  } catch { log("opportunity_answer_failed"); return answerJson({ error: "Your answer could not be saved. Try again." }, 500); }
}
