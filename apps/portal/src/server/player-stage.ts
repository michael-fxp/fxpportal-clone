import { AUTO_REVERT_MS, STAGE_UNPAID_LINE, automaticStage, currentStage, isStage, migratedContactSql, oldFlowComplete, oldFlowLive, stageName, stageNoticeTitle } from "@/lib/player-stage";
import type { WizardStep } from "@/lib/player-wizard";
import type { PlayerStage, StageCause, StageNumber } from "@/lib/player-stage";
import { workflowDenied } from "./player-workflow";
import { requireSameOrigin } from "./security";

/**
 * Issue #229: the status stage store (`player_stages`, one row per player account) and the live state it depends on. Logs carry an event name only.
 * Stage 1 "Profile live" needs no row. An admin sets 1 to 5 (1 moves the player back to Profile live); each change is logged to `plan_events` on the player's newest
 * submission (none for an old-flow player without one) and sends the player a bell notification. A split plan live but not fully paid is refused stages 2 to 5.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));

/**
 * The newest new-flow plan's live facts. `newFlow` false: an old-flow player (no new-flow plan), whose live state comes from their wizard steps or, issue #487,
 * `migratedLiveAt` (the linked contact's `player_contacts.migrated_live_at`; always null for a new-flow player).
 */
export type LiveState = { newFlow: boolean; liveAt: string | null; fullyPaid: boolean; migratedLiveAt: string | null };
export async function readLiveState(database: D1Database, accountId: string): Promise<LiveState> {
  const row = await database.prepare(`SELECT x.profile_live_at, x.club_outreach_started_at FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
    LEFT JOIN payment_plan_extras x ON x.submission_id = s.id WHERE s.player_account_id = ? AND s.flow_version = 2 ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`)
    .bind(accountId).first<{ profile_live_at: string | null; club_outreach_started_at: string | null }>();
  if (row) return { newFlow: true, liveAt: row.profile_live_at, fullyPaid: !!row.club_outreach_started_at, migratedLiveAt: null };
  return { newFlow: false, liveAt: null, fullyPaid: true, migratedLiveAt: await readMigratedLiveAt(database, accountId) };
}

/** Issue #487: when the account's linked contact was imported as a live existing player, else null. Never for a new-flow contact (`migratedContactSql`, #516 QA). */
export async function readMigratedLiveAt(database: D1Database, accountId: string): Promise<string | null> {
  const row = await database.prepare(`SELECT c.migrated_live_at FROM player_account_contacts l JOIN player_contacts c ON c.contact_id = l.contact_id WHERE l.account_id = ? AND ${migratedContactSql("c")}`)
    .bind(accountId).first<{ migrated_live_at: string | null }>();
  return row?.migrated_live_at ?? null;
}

/** The date stage 1 counts from: the new-flow `profile_live_at`, else (issue #487) the migration date of a migrated existing player. */
export const stageSince = (live: LiveState) => live.liveAt ?? live.migratedLiveAt;

/**
 * The player's profile is live: a new-flow player (a "welcome" step) once `profile_live_at` is set; an old-flow player by `oldFlowLive` (every old step done, #229 decision 2,
 * or a migrated existing player, #487). The only live check for the player: Home, the navigation, Market, Opportunities, the requests API and the Shortlist card (a test pins it).
 * A failed read is not live.
 */
export async function playerIsLive(database: D1Database, accountId: string, steps: readonly WizardStep[] | undefined): Promise<boolean> {
  if (!steps?.some(step => step.id === "welcome")) {
    if (oldFlowComplete(steps)) return true;
    return oldFlowLive(steps, await readMigratedLiveAt(database, accountId).catch(() => { log("player_migrated_read_failed"); return null; }));
  }
  return !!(await readLiveState(database, accountId).catch(() => { log("player_live_read_failed"); return null; }))?.liveAt;
}

/** The player's current stage: the stored one, else stage 1 from `profile_live_at`. */
export async function readPlayerStage(database: D1Database, accountId: string, liveAt: string | null): Promise<PlayerStage> {
  const stored = await database.prepare("SELECT stage, set_at FROM player_stages WHERE account_id = ?").bind(accountId).first<{ stage: number; set_at: string }>();
  return currentStage(stored, liveAt);
}

/**
 * The rule of `accountForContact` as SQL, for a check inside a write (issue #702): `contact` is a qualified column or a parameter, used twice. One row, `account_id`, or none.
 */
export const accountForContactSql = (contact: string) => `SELECT account_id FROM player_account_contacts WHERE contact_id = ${contact}
  UNION ALL SELECT * FROM (SELECT player_account_id FROM onboarding_submissions WHERE ghl_contact_id = ${contact} AND player_account_id IS NOT NULL ORDER BY submitted_at DESC LIMIT 1) LIMIT 1`;
export const ACCOUNT_FOR_CONTACT_SQL = accountForContactSql("?");
/** The player account behind a GHL contact (the admin's /players/<contact id>): the login link first, else the newest registration's account. */
export async function accountForContact(database: D1Database, contactId: string): Promise<string | null> {
  const row = await database.prepare(ACCOUNT_FOR_CONTACT_SQL).bind(contactId, contactId).first<{ account_id: string }>();
  return row?.account_id ?? null;
}

/** What the admin's status card shows: the stage, and why a change is refused (null: allowed). */
/** `migratedLiveAt` (issue #487): the date the player was imported as a live existing player, else null; staff only. */
export type AdminStage = { accountId: string; stage: PlayerStage; blocked: string | null; migratedLiveAt: string | null };
export const NOT_LIVE_LINE = "The player's profile is not live yet.";
export async function adminStage(database: D1Database, contactId: string): Promise<AdminStage | null> {
  const accountId = await accountForContact(database, contactId);
  if (!accountId) return null;
  const live = await readLiveState(database, accountId);
  return { accountId, stage: await readPlayerStage(database, accountId, stageSince(live)), migratedLiveAt: live.migratedLiveAt, blocked: live.newFlow && !live.liveAt ? NOT_LIVE_LINE : null };
}

export type SetStageResult = { ok: true; stage: PlayerStage } | { ok: false; status: 400 | 404 | 409; error: string };
/**
 * Sets the player's stage. Refused: an unknown stage (400), no player account (404), a new-flow profile not live yet, or stages 2 to 5 on a split plan not fully paid (409).
 * The same stage again changes nothing (no log, no notification). The row, the plan event and the notification are one batch.
 */
export async function setPlayerStage(deps: { database: D1Database; now?: () => number }, actor: { id: string }, contactId: string, stage: unknown): Promise<SetStageResult> {
  if (!isStage(stage)) return { ok: false, status: 400, error: "Choose a stage from 1 to 5." };
  const database = deps.database, accountId = await accountForContact(database, contactId);
  if (!accountId) return { ok: false, status: 404, error: "This player has no portal account." };
  const live = await readLiveState(database, accountId);
  if (live.newFlow && !live.liveAt) return { ok: false, status: 409, error: NOT_LIVE_LINE };
  if (stage > 1 && !live.fullyPaid) return { ok: false, status: 409, error: `The plan is not fully paid. ${STAGE_UNPAID_LINE}` };
  const before = await readPlayerStage(database, accountId, stageSince(live));
  if (before.stage === stage) return { ok: true, stage: before };
  const at = new Date((deps.now ?? Date.now)()).toISOString();
  const submission = await database.prepare("SELECT id FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(accountId).first<{ id: string }>();
  const statements = [
    database.prepare(`INSERT INTO player_stages(account_id, stage, set_at, set_by) VALUES (?, ?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET stage = excluded.stage, set_at = excluded.set_at, set_by = excluded.set_by, cause = NULL`).bind(accountId, stage, at, actor.id),
    database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), accountId, "player_stage", stageNoticeTitle(stage as StageNumber), null, "/player/home", at),
    // Issue #230: the dated history behind the Market timeline.
    database.prepare("INSERT INTO player_stage_history(id, account_id, stage, set_at, set_by) VALUES (?, ?, ?, ?, ?)").bind(crypto.randomUUID(), accountId, stage, at, actor.id),
  ];
  if (submission) statements.push(database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES (?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), submission.id, at, "player_stage_set", actor.id, JSON.stringify({ from: before.stage, to: stage, name: stageName(stage as StageNumber) })));
  try { await database.batch(statements); }
  catch (error) { log("player_stage_set_failed"); throw error; }
  return { ok: true, stage: { stage: stage as StageNumber, at } };
}

/**
 * Issue #273: moves the player's stage by itself after a real event (`automaticStage` decides; null: no change). The same rules as staff for who may move: a new-flow profile
 * not live yet, or a split plan not fully paid, stays where it is. The row (`cause` set, `set_by` NULL), the history row the activity log and the Market timeline read, the player's
 * notice and a `player_stage_set` plan event (`automatic: true`; left out of the activity log, which lists the history row once) are one batch. Returns the new stage or null.
 * The write is guarded on the stage it read, so a staff change in between wins.
 */
export async function applyAutomaticStage(deps: { database: D1Database; now?: () => number }, accountId: string, cause: StageCause): Promise<StageNumber | null> {
  const database = deps.database, live = await readLiveState(database, accountId);
  if ((live.newFlow && !live.liveAt) || !live.fullyPaid) return null;
  const stored = await database.prepare("SELECT stage, set_at, cause FROM player_stages WHERE account_id = ?").bind(accountId).first<{ stage: number; set_at: string; cause: string | null }>();
  const before = currentStage(stored, stageSince(live)), target = automaticStage({ stage: before.stage, automatic: !!stored?.cause }, cause);
  if (!target) return null;
  const at = new Date((deps.now ?? Date.now)()).toISOString();
  const submission = await database.prepare("SELECT id FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(accountId).first<{ id: string }>();
  // The log rows are written only when this write landed (the row now carries this moment and cause), all in one batch.
  const landed = "EXISTS (SELECT 1 FROM player_stages WHERE account_id = ? AND stage = ? AND set_at = ? AND cause = ? AND set_by IS NULL)", guard = [accountId, target, at, cause];
  const statements = [
    stored
      ? database.prepare("UPDATE player_stages SET stage = ?, set_at = ?, set_by = NULL, cause = ? WHERE account_id = ? AND stage = ? AND set_at = ?").bind(target, at, cause, accountId, stored.stage, stored.set_at)
      : database.prepare("INSERT OR IGNORE INTO player_stages(account_id, stage, set_at, set_by, cause) VALUES (?, ?, ?, NULL, ?)").bind(accountId, target, at, cause),
    database.prepare(`INSERT INTO player_stage_history(id, account_id, stage, set_at, set_by, cause) SELECT ?, ?, ?, ?, NULL, ? WHERE ${landed}`).bind(crypto.randomUUID(), accountId, target, at, cause, ...guard),
    database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) SELECT ?,?,?,?,?,?,? WHERE ${landed}`)
      .bind(crypto.randomUUID(), accountId, "player_stage", stageNoticeTitle(target), null, "/player/home", at, ...guard),
  ];
  if (submission) statements.push(database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE ${landed}`)
    .bind(crypto.randomUUID(), submission.id, at, "player_stage_set", null, JSON.stringify({ from: before.stage, to: target, name: stageName(target), automatic: true, cause }), ...guard));
  const results = await database.batch(statements);
  return results[0].meta.changes === 1 ? target : null;
}

/** `applyAutomaticStage` for an event handler: a failure is logged and never fails the event that caused it. */
export const moveStageAfter = (deps: { database: D1Database; now?: () => number }, accountId: string, cause: StageCause) =>
  applyAutomaticStage(deps, accountId, cause).catch(() => { log("player_stage_auto_failed"); return null; });

/**
 * Issue #273, from the 15-minute cron: an automatic stage 3 returns to stage 2 when the player has no open club discussion and none of their discussions moved in the last 30 days
 * (and the stage itself is at least 30 days old). Open: a club response on a request still Sent to club, not closed, and either answered Interested or still inside its reply window (48 hours).
 * Discussion activity: a response's responded, answered, expired or closed time, or its request's last status change. Re-running changes nothing. Counts only.
 */
export async function runStageJobs(deps: { database: D1Database; now?: () => number }): Promise<{ stagesReverted: number }> {
  const nowMs = (deps.now ?? Date.now)(), now = new Date(nowMs).toISOString(), cutoff = new Date(nowMs - AUTO_REVERT_MS).toISOString();
  const { results } = await deps.database.prepare(`SELECT ps.account_id FROM player_stages ps WHERE ps.stage = 3 AND ps.cause IS NOT NULL AND ps.set_at <= ?1
    AND NOT EXISTS (SELECT 1 FROM opportunity_requests r JOIN opportunity_responses x ON x.request_id = r.id WHERE r.account_id = ps.account_id AND (
      (r.status = 'sent_to_club' AND x.closed_at IS NULL AND (x.answer = 'interested' OR (x.answer IS NULL AND x.deadline_at > ?2)))
      OR max(x.responded_at, COALESCE(x.answered_at, ''), COALESCE(x.expired_at, ''), COALESCE(x.closed_at, ''), r.status_at) > ?1))
    LIMIT 500`).bind(cutoff, now).all<{ account_id: string }>();
  let stagesReverted = 0;
  for (const row of results) if (await moveStageAfter(deps, row.account_id, "discussion_lapsed")) stagesReverted += 1;
  return { stagesReverted };
}

/** POST /api/players/<contact id>/stage `{ stage }`: `players.stage` (admins and Recruitment staff, issue #274), same origin. 200 `{ stage }`; 400, 401, 403, 404 or 409 with `{ error }`. */
export async function stageRoute(request: Request, deps: { database: D1Database; now?: () => number }, user: (Parameters<typeof workflowDenied>[0] & { id: string }) | null | undefined, contactId: string): Promise<Response> {
  const headers = { "cache-control": "no-store" };
  try { requireSameOrigin(request); } catch { return Response.json({ error: "Not allowed." }, { status: 403, headers }); }
  const denied = workflowDenied(user, "players.stage");
  if (denied) return denied;
  const body = await request.json().catch(() => undefined) as { stage?: unknown } | undefined;
  try {
    const result = await setPlayerStage(deps, user!, contactId, body?.stage);
    return result.ok ? Response.json({ stage: result.stage }, { headers }) : Response.json({ error: result.error }, { status: result.status, headers });
  } catch { return Response.json({ error: "The status could not be saved. Try again." }, { status: 500, headers }); }
}
