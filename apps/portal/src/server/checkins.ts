import { actorIdOf } from "@/lib/portal-context";
import {
  ANSWER_ERRORS, CHECKIN_ACTION, CHECKIN_EMAIL, CHECKIN_EMAIL_BUTTON, CHECKIN_HREF, DUE_LINE, DUE_TITLE, FINAL_TITLE, MISSED_LINE, MISSED_TITLE, checkinState, cycleDecision, finalBody, holdActive,
  isEngaged, isFlagged, missedRun, missesInRow, nextCycleOn, readAnswers, readHold,
} from "@/lib/checkins";
import type { AnswerErrors, CheckinAnswers, CheckinOutcome, CheckinState } from "@/lib/checkins";
import { todayIn } from "@/lib/payment-plan";
import { emailButton, emailLogoUrl, emailParagraph, renderEmail } from "@/lib/email-layout";
import { mailAllowed } from "@/lib/mail-guard";
import type { Mail } from "@/lib/approval-notice";
import type { OneThing } from "@/lib/player-stage";
import { can } from "@/lib/permissions";
import { playerDate } from "@/lib/dates";
import { readR3Settings } from "@/lib/r3-settings";
import { raiseAdminFlag } from "./admin-flags";
import { sendLoggedResult } from "./payment-flow";
import type { FlowDeps } from "./payment-flow";
import { accountForContact } from "./player-stage";
import { WorkflowError, runPlayerWorkflow, workflowDenied } from "./player-workflow";
import { requireSameOrigin } from "./security";

/**
 * Issue #265 (migration 0078): the bi-weekly check-in.
 * - Who: an active player account whose newest new-flow registration is live (`profile_live_at`, the #267 live-player rule), its contact not Paused or Completed and with no
 *   open pause. Old-flow players come in a follow-up (Senior Developer, 27 Nov).
 * - The 15-minute cron (`runCheckinJobs`): a player whose cycle is due (`checkin_interval_days` after going live, then after the previous cycle; 14 by default) gets one row for today.
 *   Inside an agreed hold it is `skipped_hold`; with a message or an opportunity request in the last 14 days it is `skipped_engaged` (counts as answered); else it is sent: claimed by a
 *   conditional update of `sent_at`, then one in-app notice and one email through the mail guard. `checkin_missed_after_days` (3) with no answer: `missed`, and one reminder (claimed by
 *   `reminded_at`). When the next check-in falls due while the previous one was missed, the email is the final notice (issue #597, R3 4.6), once per miss; the guarantee line is in it only
 *   while `checkin_guarantee_line` is on. Two misses in a row raise the admin flag `checkins_missed_two` once per streak; nothing changes on the player's account.
 * - The player answers on /player/check-in until the next cycle; a late answer turns a miss into `answered`.
 * - Staff (`checkins.manage`): the Check-ins list (the flag: two misses in a row and no request in 30 days), the one-click final notice (a fallback now: it sends nothing when the final
 *   notice of this streak already went; notice and email, no automatic program end),
 *   Mark complete (the existing `complete` transition), holds and the player page card. Every step is a `checkin_events` row (the activity log's "checkin" source).
 * Logs carry an event name only. Without a mailer the cron sends nothing (as `runMessageEmails`).
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const iso = (ms: number) => new Date(ms).toISOString();
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const DAY = 86_400_000;
const nowOf = (deps: { now?: () => number }) => (deps.now ?? Date.now)();

export type CheckinDeps = Pick<FlowDeps, "database" | "mailer" | "environment" | "testRecipients" | "baseUrl" | "zone" | "now" | "newId">;

/* ---------- Reads ---------- */

/**
 * The live players (one row each) with what the rules need. `?1` is today (the business date), `?2` an account to read alone or null for all. The contact is the newest
 * registration's, else the login link (as `ownContactId`).
 */
const LIVE_SQL = `WITH live AS (
    SELECT a.id, a.email, a.name, s.id AS submission_id, x.profile_live_at AS live_at,
      COALESCE(s.ghl_contact_id, (SELECT c.contact_id FROM player_account_contacts c WHERE c.account_id = a.id)) AS contact_id
    FROM account a
    JOIN onboarding_submissions s ON s.id = (SELECT n.id FROM onboarding_submissions n WHERE n.player_account_id = a.id AND n.flow_version = 2 ORDER BY n.submitted_at DESC, n.rowid DESC LIMIT 1)
    JOIN payment_plan_extras x ON x.submission_id = s.id AND x.profile_live_at IS NOT NULL
    WHERE a.role = 'player' AND a.status = 'active' AND (?2 IS NULL OR a.id = ?2))
  SELECT live.*,
    (SELECT pc.status FROM player_contacts pc WHERE pc.contact_id = live.contact_id) AS contact_status,
    EXISTS (SELECT 1 FROM player_pause p WHERE p.contact_id = live.contact_id AND p.resumed_at IS NULL) AS paused,
    (SELECT k.cycle_on FROM checkins k WHERE k.account_id = live.id ORDER BY k.cycle_on DESC LIMIT 1) AS last_cycle_on,
    (SELECT t.last_player_message_at FROM message_threads t WHERE t.player_account_id = live.id) AS last_message_at,
    (SELECT max(r.created_at) FROM opportunity_requests r WHERE r.account_id = live.id) AS last_request_at,
    EXISTS (SELECT 1 FROM checkin_holds h WHERE h.account_id = live.id AND h.ended_at IS NULL AND h.starts_on <= ?1 AND h.ends_on >= ?1) AS on_hold,
    (SELECT max(f.sent_at) FROM checkin_final_notices f WHERE f.account_id = live.id) AS final_notice_at,
    (SELECT k.outcome FROM checkins k WHERE k.account_id = live.id AND k.outcome NOT IN ('open', 'skipped_hold') ORDER BY k.cycle_on DESC LIMIT 1) AS prev_outcome,
    (SELECT k.id FROM checkins k WHERE k.account_id = live.id AND k.outcome NOT IN ('open', 'skipped_hold') ORDER BY k.cycle_on DESC LIMIT 1) AS prev_id
  FROM live ORDER BY live.id LIMIT 5000`;
type LiveRow = {
  id: string; email: string | null; name: string | null; submission_id: string; live_at: string; contact_id: string | null; contact_status: string | null; paused: number;
  last_cycle_on: string | null; last_message_at: string | null; last_request_at: string | null; on_hold: number; final_notice_at: string | null;
  /** The newest cycle that counts (not open, not a hold skip) and its id: when it was missed, the next cycle's email is the final notice. */
  prev_outcome: CheckinOutcome | null; prev_id: string | null;
};
const readLive = (database: D1Database, today: string, accountId: string | null = null) => database.prepare(LIVE_SQL).bind(today, accountId).all<LiveRow>().then(result => result.results);
/** No check-ins for a Completed or Paused contact, or one with an open pause. */
const inactive = (row: Pick<LiveRow, "contact_status" | "paused">) => row.contact_status === "completed" || row.contact_status === "paused" || row.paused === 1;

type CycleRow = { id: string; account_id: string; cycle_on: string; sent_at: string | null; due_at: string; answered_at: string | null; outcome: CheckinOutcome; answers_json: string | null };
const CYCLES_SQL = `SELECT k.id, k.account_id, k.cycle_on, k.sent_at, k.due_at, k.answered_at, k.outcome, a.answers_json FROM checkins k LEFT JOIN checkin_answers a ON a.checkin_id = k.id`;

/* ---------- Writes ---------- */

const event = (database: D1Database, input: { accountId: string; checkinId?: string | null; kind: string; actorId?: string | null; at: string; detail?: Record<string, unknown> }) =>
  database.prepare("INSERT INTO checkin_events (id, account_id, checkin_id, kind, actor_id, at, detail_json) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), input.accountId, input.checkinId ?? null, input.kind, input.actorId ?? null, input.at, JSON.stringify(input.detail ?? {}));
/** A notice with a fixed id, so the same step never notifies twice. */
const notice = (database: D1Database, id: string, accountId: string, kind: string, title: string, body: string, href: string, at: string) =>
  database.prepare("INSERT OR IGNORE INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)").bind(id, accountId, kind, title, body, href, at);

/* ---------- The emails (the shared player layout) ---------- */

const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] ?? "";
/** Issue #597 (R3 6.6 to 6.8): the three check-in emails, word for word. The final notice carries the guarantee line only with `guaranteeLine` (the `checkin_guarantee_line` setting). */
export function checkinMail(input: { to: string; name: string | null; kind: "due" | "missed" | "final"; baseUrl: string; guaranteeLine?: boolean }): Mail {
  const copy = CHECKIN_EMAIL[input.kind], link = new URL(CHECKIN_HREF, input.baseUrl || "http://localhost").href, first = firstName(input.name);
  const body = input.kind === "final" ? finalBody(!!input.guaranteeLine) : copy.body;
  return { to: input.to, subject: copy.subject, ...renderEmail({ preheader: copy.subject, logoUrl: emailLogoUrl(link), label: copy.label,
    headline: first ? `${first}, ${copy.headline}.` : `${copy.headline.charAt(0).toUpperCase()}${copy.headline.slice(1)}.`,
    blocks: [emailParagraph(body), emailButton(link, CHECKIN_EMAIL_BUTTON)] }) };
}

/** One player email, logged on the registration (`sendLoggedResult`, with the mail guard). Never throws. */
async function mailPlayer(deps: Partial<CheckinDeps> & { database: D1Database }, submissionId: string | null, mail: Mail, template: string): Promise<"sent" | "skipped" | "failed"> {
  if (!deps.environment) return "skipped";
  try {
    if (submissionId) return await sendLoggedResult({ ...deps, testRecipients: deps.testRecipients ?? [], baseUrl: deps.baseUrl ?? "", zone: deps.zone ?? "Asia/Manila" } as FlowDeps, submissionId, "player", mail, template);
    if (!deps.mailer || !mailAllowed(deps.environment, deps.testRecipients ?? [], mail.to)) return "skipped";
    await deps.mailer(mail); return "sent";
  } catch { log("checkin_mail_failed"); return "failed"; }
}

/* ---------- The 15-minute cron ---------- */

export type CheckinJobCounts = { checkinsSent: number; checkinEmails: number; checkinsSkipped: number; checkinsMissed: number; checkinReminders: number; checkinFinalNotices: number; checkinFlags: number };

/**
 * Every 15 minutes, with the other jobs. Each player and each check-in is on its own: a failure is logged and never stops the others. Counts only.
 * Two runs at once: the cycle row is unique per player and day, and `sent_at` and `reminded_at` are claimed by conditional updates, so each notice and email goes once.
 */
export async function runCheckinJobs(deps: CheckinDeps): Promise<CheckinJobCounts> {
  const counts: CheckinJobCounts = { checkinsSent: 0, checkinEmails: 0, checkinsSkipped: 0, checkinsMissed: 0, checkinReminders: 0, checkinFinalNotices: 0, checkinFlags: 0 };
  if (!deps.mailer) return counts;
  const database = deps.database, nowMs = nowOf(deps), at = iso(nowMs), zone = deps.zone || "Asia/Manila", today = todayIn(zone, nowMs);
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const settings = await readR3Settings(database);

  // 1. New cycles.
  for (const row of await readLive(database, today)) {
    try {
      if (inactive(row)) continue;
      const due = nextCycleOn(todayIn(zone, Date.parse(row.live_at)), row.last_cycle_on, settings.checkin_interval_days);
      if (today < due) continue;
      const outcome = cycleDecision({ onHold: row.on_hold === 1, engaged: isEngaged({ lastMessageAt: row.last_message_at, lastRequestAt: row.last_request_at }, nowMs) });
      const id = newId(), dueAt = outcome === "open" ? iso(nowMs + settings.checkin_missed_after_days * DAY) : at;
      const inserted = await database.prepare("INSERT OR IGNORE INTO checkins (id, account_id, cycle_on, due_at, outcome) VALUES (?,?,?,?,?)").bind(id, row.id, today, dueAt, outcome).run();
      if (inserted.meta.changes !== 1) continue;
      if (outcome !== "open") {
        await event(database, { accountId: row.id, checkinId: id, kind: outcome, at }).run();
        counts.checkinsSkipped++;
        continue;
      }
      const claimed = await database.prepare("UPDATE checkins SET sent_at = ? WHERE id = ? AND sent_at IS NULL").bind(at, id).run();
      if (claimed.meta.changes !== 1) continue;
      await database.batch([
        notice(database, `checkin-due:${id}`, row.id, "checkin_due", DUE_TITLE, DUE_LINE, CHECKIN_HREF, at),
        event(database, { accountId: row.id, checkinId: id, kind: "sent", at, detail: { channels: ["in_app", "email"] } }),
      ]);
      counts.checkinsSent++;
      // Issue #597 (R3 4.6): this check-in falls due while the previous one was missed, so the email is the final notice, once per miss (the staff click claims the same id).
      const final = row.prev_outcome === "missed" && row.prev_id ? await claimFinalNotice(database, row.prev_id, row.id, at, "system") : null;
      if (final) {
        counts.checkinFinalNotices++;
        await database.batch([
          notice(database, `checkin-final:${final}`, row.id, "checkin_final_notice", FINAL_TITLE, finalBody(settings.checkin_guarantee_line), CHECKIN_HREF, at),
          event(database, { accountId: row.id, checkinId: id, kind: "final_notice_sent", at, detail: { channels: ["in_app", "email"], automatic: true } }),
        ]);
      }
      // Staff may already have sent the final notice for this miss (no final claimed here): the new check-in's own due email still goes.
      const status = row.email ? await mailPlayer(deps, row.submission_id, checkinMail({ to: row.email, name: row.name, kind: final ? "final" : "due", baseUrl: deps.baseUrl, guaranteeLine: settings.checkin_guarantee_line }), final ? "checkin_final_notice" : "checkin_due") : "skipped";
      if (final) await database.prepare("UPDATE checkin_final_notices SET email_status = ? WHERE id = ?").bind(status, final).run();
      if (status === "sent") counts.checkinEmails++;
    } catch { log("checkin_cycle_failed"); }
  }

  // 2. Misses: three days with no answer. A player paused, completed or on hold by then is not missed: the cycle becomes a hold skip.
  const { results } = await database.prepare(`SELECT k.id, k.account_id, a.email, a.name, a.status AS account_status FROM checkins k JOIN account a ON a.id = k.account_id
    WHERE k.outcome = 'open' AND k.sent_at IS NOT NULL AND k.due_at <= ? LIMIT 500`).bind(at).all<{ id: string; account_id: string; email: string | null; name: string | null; account_status: string }>();
  for (const open of results) {
    try {
      const live = (await readLive(database, today, open.account_id))[0];
      const excused = !live || inactive(live) || live.on_hold === 1;
      const outcome = excused ? "skipped_hold" : "missed";
      const moved = await database.prepare("UPDATE checkins SET outcome = ? WHERE id = ? AND outcome = 'open'").bind(outcome, open.id).run();
      if (moved.meta.changes !== 1) continue;
      await event(database, { accountId: open.account_id, checkinId: open.id, kind: outcome, at }).run();
      if (excused) { counts.checkinsSkipped++; continue; }
      counts.checkinsMissed++;
      // Issue #597 (R3 4.6): two misses in a row flag the player to the team, once per streak. Nothing changes on the player's account. A failed flag never undoes the miss.
      counts.checkinFlags += await flagTwoMisses(deps, open.account_id).catch(() => { log("checkin_flag_failed"); return 0; });
      const claimed = await database.prepare("UPDATE checkins SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL").bind(at, open.id).run();
      if (claimed.meta.changes !== 1) continue;
      await database.batch([
        notice(database, `checkin-missed:${open.id}`, open.account_id, "checkin_due", MISSED_TITLE, MISSED_LINE, CHECKIN_HREF, at),
        event(database, { accountId: open.account_id, checkinId: open.id, kind: "reminded", at, detail: { channels: ["in_app", "email"] } }),
      ]);
      counts.checkinReminders++;
      if (open.email) await mailPlayer(deps, live.submission_id, checkinMail({ to: open.email, name: open.name, kind: "missed", baseUrl: deps.baseUrl }), "checkin_missed");
    } catch { log("checkin_miss_failed"); }
  }
  return counts;
}

/** Claims the final notice for this miss (its id names the missed cycle, so the cron and the staff click send once). The id, or null when it was already claimed. */
async function claimFinalNotice(database: D1Database, missedId: string, accountId: string, at: string, by: string): Promise<string | null> {
  const id = `final:${missedId}`;
  const claimed = await database.prepare("INSERT OR IGNORE INTO checkin_final_notices (id, account_id, sent_at, sent_by, email_status) VALUES (?,?,?,?,'pending')").bind(id, accountId, at, by).run();
  return claimed.meta.changes === 1 ? id : null;
}

/** Raises `checkins_missed_two` when the current run of misses is two or more, once per streak (the once key names the first miss of the run). 1 when a new flag was raised. */
async function flagTwoMisses(deps: CheckinDeps, accountId: string): Promise<number> {
  const { results } = await deps.database.prepare("SELECT id, cycle_on, outcome FROM checkins WHERE account_id = ? ORDER BY cycle_on DESC LIMIT 60").bind(accountId).all<{ id: string; cycle_on: string; outcome: CheckinOutcome }>();
  const run = missedRun(results);
  if (run.length < 2) return 0;
  const first = run[run.length - 1]!;
  const raised = await raiseAdminFlag(deps, { kind: "checkins_missed_two", accountId, details: { missed_in_a_row: run.length, first_missed_on: playerDate(first.cycle_on) }, onceKey: `checkins_missed_two:${accountId}:${first.id}` });
  return raised.raised ? 1 : 0;
}

/* ---------- The player ---------- */

export type PlayerCheckin = { id: string; cycleOn: string; sentAt: string; dueAt: string; missed: boolean };

/** The player's check-in to answer: their newest cycle, sent and still open or missed. Null otherwise. */
export async function playerCheckin(database: D1Database, accountId: string): Promise<PlayerCheckin | null> {
  const row = await database.prepare("SELECT id, cycle_on, sent_at, due_at, outcome FROM checkins WHERE account_id = ? ORDER BY cycle_on DESC LIMIT 1").bind(accountId)
    .first<{ id: string; cycle_on: string; sent_at: string | null; due_at: string; outcome: CheckinOutcome }>();
  if (!row || !row.sent_at || (row.outcome !== "open" && row.outcome !== "missed")) return null;
  return { id: row.id, cycleOn: row.cycle_on, sentAt: row.sent_at, dueAt: row.due_at, missed: row.outcome === "missed" };
}

/** The live Home's "One thing today" for an open check-in; after a miss it carries the red warning line. */
export async function checkinOneThing(database: D1Database, accountId: string): Promise<OneThing | null> {
  const open = await playerCheckin(database, accountId);
  if (!open) return null;
  return open.missed
    ? { title: MISSED_TITLE, action: { label: CHECKIN_ACTION, href: CHECKIN_HREF }, alert: MISSED_LINE }
    : { title: DUE_TITLE, action: { label: CHECKIN_ACTION, href: CHECKIN_HREF } };
}

export type AnswerResult = { ok: true } | { ok: false; status: 400 | 409; error: string; errors?: AnswerErrors };
/** The player answers their open (or missed) check-in. The outcome changes first, conditionally, so a double submit saves once; then the answers and the event. */
/** `actorId` (issue #605): who answered, the guardian's own account when a guardian answers for the player (`accountId`); the player by default. */
export async function answerCheckin(deps: { database: D1Database; now?: () => number }, accountId: string, body: unknown, actorId: string = accountId): Promise<AnswerResult> {
  const read = readAnswers(body);
  if (!read.ok) return { ok: false, status: 400, error: ANSWER_ERRORS.invalid, errors: read.errors };
  const database = deps.database, open = await playerCheckin(database, accountId);
  if (!open) return { ok: false, status: 409, error: ANSWER_ERRORS.missing };
  const at = iso(nowOf(deps));
  const saved = await database.prepare("UPDATE checkins SET outcome = 'answered', answered_at = ? WHERE id = ? AND account_id = ? AND outcome IN ('open', 'missed')").bind(at, open.id, accountId).run();
  if (saved.meta.changes !== 1) return { ok: false, status: 409, error: ANSWER_ERRORS.answered };
  await database.batch([
    database.prepare("INSERT OR REPLACE INTO checkin_answers (checkin_id, answers_json, created_at) VALUES (?,?,?)").bind(open.id, JSON.stringify(read.answers satisfies CheckinAnswers), at),
    event(database, { accountId, checkinId: open.id, kind: "answered", actorId, at, detail: { late: open.missed } }),
    database.prepare("UPDATE notifications SET read_at = ? WHERE account_id = ? AND kind IN ('checkin_due', 'checkin_final_notice') AND read_at IS NULL").bind(at, accountId),
  ]);
  return { ok: true };
}

/* ---------- Staff: the list ---------- */

export type CheckinRow = {
  accountId: string; contactId: string | null; name: string; email: string | null; lastAnsweredAt: string | null; misses: number; state: CheckinState; flagged: boolean;
  finalNoticeAt: string | null; hold: { startsOn: string; endsOn: string } | null;
};
type HoldRow = { id: string; account_id: string; starts_on: string; ends_on: string; reason: string; created_at: string; ended_at: string | null; created_by_name: string | null };

function toRow(live: LiveRow, cycles: readonly CycleRow[], holds: readonly HoldRow[], today: string, nowMs: number): CheckinRow {
  const outcomes = cycles.map(cycle => cycle.outcome), flagged = !inactive(live) && isFlagged(outcomes, live.last_request_at, nowMs);
  // Issue #597: a final notice sent anywhere in this streak (the automatic one goes when the second check-in falls due, after the first miss) answers the flag.
  const streakStart = missedRun(cycles).at(-1), hold = holds.find(item => holdActive({ startsOn: item.starts_on, endsOn: item.ends_on, endedAt: item.ended_at }, today));
  return {
    accountId: live.id, contactId: live.contact_id, name: live.name?.trim() || live.email || "Unnamed player", email: live.email,
    lastAnsweredAt: cycles.find(cycle => cycle.answered_at)?.answered_at ?? null, misses: missesInRow(outcomes), flagged, finalNoticeAt: live.final_notice_at,
    state: checkinState({ contactStatus: live.contact_status, paused: live.paused === 1, flagged, finalNoticeAt: live.final_notice_at, lastMissAt: streakStart?.due_at ?? null, onHold: !!hold, newest: outcomes[0] ?? null }),
    hold: hold ? { startsOn: hold.starts_on, endsOn: hold.ends_on } : null,
  };
}

const HOLDS_SQL = `SELECT h.id, h.account_id, h.starts_on, h.ends_on, h.reason, h.created_at, h.ended_at, a.name AS created_by_name FROM checkin_holds h LEFT JOIN account a ON a.id = h.created_by`;

/** One row per live player, flagged first, then by name. `accountId` reads one player. */
export async function listCheckins(deps: { database: D1Database; zone?: string; now?: () => number }, accountId: string | null = null): Promise<CheckinRow[]> {
  const database = deps.database, nowMs = nowOf(deps), today = todayIn(deps.zone || "Asia/Manila", nowMs);
  const live = await readLive(database, today, accountId);
  if (!live.length) return [];
  const scope = accountId ? " WHERE k.account_id = ?" : "", holdScope = accountId ? " WHERE h.account_id = ?" : "";
  const [cycles, holds] = await Promise.all([
    database.prepare(`${CYCLES_SQL}${scope} ORDER BY k.account_id, k.cycle_on DESC`).bind(...(accountId ? [accountId] : [])).all<CycleRow>(),
    database.prepare(`${HOLDS_SQL}${holdScope} ORDER BY h.starts_on`).bind(...(accountId ? [accountId] : [])).all<HoldRow>(),
  ]);
  const byAccount = <T extends { account_id: string }>(rows: readonly T[]) => rows.reduce((map, row) => map.set(row.account_id, [...(map.get(row.account_id) ?? []), row]), new Map<string, T[]>());
  const cyclesOf = byAccount(cycles.results), holdsOf = byAccount(holds.results);
  return live.map(row => toRow(row, cyclesOf.get(row.id) ?? [], holdsOf.get(row.id) ?? [], today, nowMs))
    .sort((a, b) => Number(b.state === "final_notice_due") - Number(a.state === "final_notice_due") || Number(b.flagged) - Number(a.flagged) || a.name.localeCompare(b.name));
}

/* ---------- Staff: the player page card ---------- */

export type AdminCycle = { id: string; cycleOn: string; outcome: CheckinOutcome; sentAt: string | null; answeredAt: string | null; answers: CheckinAnswers | null };
export type AdminHold = { id: string; startsOn: string; endsOn: string; reason: string; createdAt: string; createdBy: string | null; endedAt: string | null; active: boolean };
export type AdminCheckins = { accountId: string; row: CheckinRow | null; cycles: AdminCycle[]; holds: AdminHold[]; finalNotices: { sentAt: string; by: string | null; emailStatus: string }[] };

/** The player page's Check-ins card: the list row (null: not a live new-flow player), the last 26 cycles with answers, the holds and the final notices. Null without an account. */
export async function adminCheckins(deps: { database: D1Database; zone?: string; now?: () => number }, contactId: string): Promise<AdminCheckins | null> {
  const database = deps.database, accountId = await accountForContact(database, contactId);
  if (!accountId) return null;
  const today = todayIn(deps.zone || "Asia/Manila", nowOf(deps));
  const [row, cycles, holds, notices] = await Promise.all([
    listCheckins(deps, accountId).then(rows => rows[0] ?? null),
    database.prepare(`${CYCLES_SQL} WHERE k.account_id = ? ORDER BY k.cycle_on DESC LIMIT 26`).bind(accountId).all<CycleRow>(),
    database.prepare(`${HOLDS_SQL} WHERE h.account_id = ? ORDER BY h.starts_on DESC LIMIT 50`).bind(accountId).all<HoldRow>(),
    database.prepare("SELECT f.sent_at, f.email_status, a.name FROM checkin_final_notices f LEFT JOIN account a ON a.id = f.sent_by WHERE f.account_id = ? ORDER BY f.sent_at DESC LIMIT 20")
      .bind(accountId).all<{ sent_at: string; email_status: string; name: string | null }>(),
  ]);
  const parse = (json: string | null) => { try { return json ? JSON.parse(json) as CheckinAnswers : null; } catch { return null; } };
  return {
    accountId, row,
    cycles: cycles.results.map(cycle => ({ id: cycle.id, cycleOn: cycle.cycle_on, outcome: cycle.outcome, sentAt: cycle.sent_at, answeredAt: cycle.answered_at, answers: parse(cycle.answers_json) })),
    holds: holds.results.map(hold => ({ id: hold.id, startsOn: hold.starts_on, endsOn: hold.ends_on, reason: hold.reason, createdAt: hold.created_at, createdBy: hold.created_by_name, endedAt: hold.ended_at,
      active: holdActive({ startsOn: hold.starts_on, endsOn: hold.ends_on, endedAt: hold.ended_at }, today) })),
    finalNotices: notices.results.map(item => ({ sentAt: item.sent_at, by: item.name, emailStatus: item.email_status })),
  };
}

/* ---------- Staff: actions ---------- */

export type StaffResult = { ok: true; emailStatus?: string } | { ok: false; status: 400 | 404 | 409 | 500; error: string };
export const STAFF_ERRORS = {
  missing: "This player is not a live player with check-ins.", notFlagged: "This player is not due a final notice.", sent: "The final notice was already sent.",
  noAccount: "This player has no portal account.", holdMissing: "This hold was not found or has already ended.",
} as const;

/**
 * Staff send the final notice (one click): only for a flagged player whose final notice for these misses is not sent yet. The row is claimed first (its id names the newest
 * miss, so a double click sends once), then the notice and the event, then the email through the mail guard; its result is stored. No automatic program end.
 */
export async function sendFinalNotice(deps: CheckinDeps, actor: { id: string }, accountId: string): Promise<StaffResult> {
  if (!ID.test(accountId)) return { ok: false, status: 404, error: STAFF_ERRORS.missing };
  const database = deps.database, row = (await listCheckins(deps, accountId))[0];
  if (!row) return { ok: false, status: 404, error: STAFF_ERRORS.missing };
  if (row.state === "final_notice_sent") return { ok: false, status: 409, error: STAFF_ERRORS.sent };
  if (row.state !== "final_notice_due") return { ok: false, status: 409, error: STAFF_ERRORS.notFlagged };
  const miss = await database.prepare("SELECT id FROM checkins WHERE account_id = ? AND outcome = 'missed' ORDER BY cycle_on DESC LIMIT 1").bind(accountId).first<{ id: string }>();
  const at = iso(nowOf(deps)), id = await claimFinalNotice(database, miss?.id ?? accountId, accountId, at, actor.id);
  if (!id) return { ok: false, status: 409, error: STAFF_ERRORS.sent };
  const guaranteeLine = (await readR3Settings(database)).checkin_guarantee_line;
  await database.batch([
    notice(database, `checkin-final:${id}`, accountId, "checkin_final_notice", FINAL_TITLE, finalBody(guaranteeLine), CHECKIN_HREF, at),
    event(database, { accountId, kind: "final_notice_sent", actorId: actor.id, at, detail: { channels: ["in_app", "email"] } }),
  ]);
  const live = (await database.prepare("SELECT s.id FROM onboarding_submissions s WHERE s.player_account_id = ? AND s.flow_version = 2 ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1").bind(accountId).first<{ id: string }>())?.id ?? null;
  const emailStatus = row.email ? await mailPlayer(deps, live, checkinMail({ to: row.email, name: row.name, kind: "final", baseUrl: deps.baseUrl, guaranteeLine }), "checkin_final_notice") : "skipped";
  await database.prepare("UPDATE checkin_final_notices SET email_status = ? WHERE id = ?").bind(emailStatus, id).run();
  return { ok: true, emailStatus };
}

/** Mark complete from the list: the existing `complete` transition on the player's contact (its own audit row), plus a `completed` check-in event with the actor and time. */
export async function completeFromCheckins(deps: { database: D1Database; zone?: string; now?: () => number }, actor: { id: string }, accountId: string): Promise<StaffResult> {
  if (!ID.test(accountId)) return { ok: false, status: 404, error: STAFF_ERRORS.missing };
  const row = (await listCheckins(deps, accountId))[0];
  if (!row?.contactId) return { ok: false, status: 404, error: STAFF_ERRORS.missing };
  try { await runPlayerWorkflow(deps.database, actor, row.contactId, "complete"); }
  catch (error) {
    if (error instanceof WorkflowError) return { ok: false, status: ([404, 409, 400].includes(error.status) ? error.status : 500) as 400 | 404 | 409 | 500, error: error.message };
    throw error;
  }
  await event(deps.database, { accountId, kind: "completed", actorId: actor.id, at: iso(nowOf(deps)), detail: { state: row.state, misses: row.misses } }).run();
  return { ok: true };
}

/** Staff add a hold (from, to, reason) for a player account. */
export async function addHold(deps: { database: D1Database; zone?: string; now?: () => number }, actor: { id: string }, accountId: string, body: unknown): Promise<StaffResult> {
  if (!ID.test(accountId)) return { ok: false, status: 404, error: STAFF_ERRORS.noAccount };
  const database = deps.database, nowMs = nowOf(deps);
  const player = await database.prepare("SELECT 1 AS ok FROM account WHERE id = ? AND role = 'player'").bind(accountId).first();
  if (!player) return { ok: false, status: 404, error: STAFF_ERRORS.noAccount };
  const read = readHold(body, todayIn(deps.zone || "Asia/Manila", nowMs));
  if (!read.ok) return { ok: false, status: 400, error: read.error };
  const id = crypto.randomUUID(), at = iso(nowMs);
  await database.batch([
    database.prepare("INSERT INTO checkin_holds (id, account_id, starts_on, ends_on, reason, created_by, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(id, accountId, read.hold.startsOn, read.hold.endsOn, read.hold.reason, actor.id, at),
    event(database, { accountId, kind: "hold_added", actorId: actor.id, at, detail: { startsOn: read.hold.startsOn, endsOn: read.hold.endsOn } }),
  ]);
  return { ok: true };
}

/** Staff end a hold early. */
export async function endHold(deps: { database: D1Database; now?: () => number }, actor: { id: string }, accountId: string, body: unknown): Promise<StaffResult> {
  const holdId = body && typeof body === "object" ? (body as { holdId?: unknown }).holdId : undefined;
  if (typeof holdId !== "string" || !ID.test(holdId) || !ID.test(accountId)) return { ok: false, status: 404, error: STAFF_ERRORS.holdMissing };
  const at = iso(nowOf(deps));
  const ended = await deps.database.prepare("UPDATE checkin_holds SET ended_at = ?, ended_by = ? WHERE id = ? AND account_id = ? AND ended_at IS NULL").bind(at, actor.id, holdId, accountId).run();
  if (ended.meta.changes !== 1) return { ok: false, status: 404, error: STAFF_ERRORS.holdMissing };
  await event(deps.database, { accountId, kind: "hold_ended", actorId: actor.id, at, detail: { holdId } }).run();
  return { ok: true };
}

/* ---------- Routes ---------- */

const NO_STORE = { "cache-control": "no-store" };
const answer = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: NO_STORE });
type Viewer = Parameters<typeof workflowDenied>[0] & { id: string };
const sameOrigin = (request: Request) => { try { requireSameOrigin(request); return true; } catch { return false; } };

/** POST /api/player/check-in: an active player (`player.self`), same origin; the account is the session's. `{ games, minutes, news, needs }`. */
export async function playerCheckinRoute(request: Request, deps: { database: D1Database; now?: () => number }, user: { id: string; actorId?: string; role: string; status: string } | null | undefined): Promise<Response> {
  if (!sameOrigin(request)) return answer({ error: "Not allowed." }, 403);
  if (!user || user.status !== "active") return answer({ error: "Sign in required." }, 401);
  if (!can(user, "player.self")) return answer({ error: "Not allowed." }, 403);
  const body = await request.json().catch(() => undefined);
  try {
    const result = await answerCheckin(deps, user.id, body, actorIdOf(user));
    return result.ok ? answer({ ok: true }) : answer({ error: result.error, ...(result.errors ? { errors: result.errors } : {}) }, result.status);
  } catch { log("checkin_answer_failed"); return answer({ error: "Your check-in could not be sent. Try again." }, 500); }
}

/** The staff routes (`checkins.manage`, same origin): the final notice, Mark complete, add a hold (POST) and end one (PATCH `{ holdId }`). */
export async function staffCheckinRoute(request: Request, deps: CheckinDeps, user: Viewer | null | undefined, accountId: string, action: "final-notice" | "complete" | "holds"): Promise<Response> {
  if (!sameOrigin(request)) return answer({ error: "Not allowed." }, 403);
  const denial = workflowDenied(user, "checkins.manage");
  if (denial) return new Response(denial.body, { status: denial.status, headers: { ...Object.fromEntries(denial.headers), ...NO_STORE } });
  const actor = { id: user!.id };
  try {
    const result = action === "final-notice" ? await sendFinalNotice(deps, actor, accountId)
      : action === "complete" ? await completeFromCheckins(deps, actor, accountId)
      : request.method === "PATCH" ? await endHold(deps, actor, accountId, await request.json().catch(() => undefined))
      : await addHold(deps, actor, accountId, await request.json().catch(() => undefined));
    return result.ok ? answer({ ok: true, ...(result.emailStatus ? { emailStatus: result.emailStatus } : {}) }) : answer({ error: result.error }, result.status);
  } catch { log("checkin_staff_failed"); return answer({ error: "The change could not be saved. Try again." }, 500); }
}
