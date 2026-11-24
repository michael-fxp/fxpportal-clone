import { STAGE_UNPAID_LINE, currentStage, isStage, oldFlowComplete, stageName, stageNoticeTitle } from "@/lib/player-stage";
import type { WizardStep } from "@/lib/player-wizard";
import type { PlayerStage, StageNumber } from "@/lib/player-stage";
import { workflowDenied } from "./player-workflow";
import { requireSameOrigin } from "./security";

/**
 * Issue #229: the status stage store (`player_stages`, one row per player account) and the live state it depends on. Logs carry an event name only.
 * Stage 1 "Profile live" needs no row. An admin sets 1 to 5 (1 moves the player back to Profile live); each change is logged to `plan_events` on the player's newest
 * submission (none for an old-flow player without one) and sends the player a bell notification. A split plan live but not fully paid is refused stages 2 to 5.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));

/** The newest new-flow plan's live facts. `newFlow` false: an old-flow player (no new-flow plan), whose live state comes from their wizard steps. */
export type LiveState = { newFlow: boolean; liveAt: string | null; fullyPaid: boolean };
export async function readLiveState(database: D1Database, accountId: string): Promise<LiveState> {
  const row = await database.prepare(`SELECT x.profile_live_at, x.club_outreach_started_at FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
    LEFT JOIN payment_plan_extras x ON x.submission_id = s.id WHERE s.player_account_id = ? AND s.flow_version = 2 ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`)
    .bind(accountId).first<{ profile_live_at: string | null; club_outreach_started_at: string | null }>();
  return row ? { newFlow: true, liveAt: row.profile_live_at, fullyPaid: !!row.club_outreach_started_at } : { newFlow: false, liveAt: null, fullyPaid: true };
}

/**
 * The player's profile is live: a new-flow player (a "welcome" step) once `profile_live_at` is set; an old-flow player once every old step is done (#229 decision 2).
 * Used by the navigation and, issue #230, by the Market page (not live: back to Home). A failed read is not live.
 */
export async function playerIsLive(database: D1Database, accountId: string, steps: readonly WizardStep[] | undefined): Promise<boolean> {
  if (!steps?.some(step => step.id === "welcome")) return oldFlowComplete(steps);
  return !!(await readLiveState(database, accountId).catch(() => { log("player_live_read_failed"); return null; }))?.liveAt;
}

/** The player's current stage: the stored one, else stage 1 from `profile_live_at`. */
export async function readPlayerStage(database: D1Database, accountId: string, liveAt: string | null): Promise<PlayerStage> {
  const stored = await database.prepare("SELECT stage, set_at FROM player_stages WHERE account_id = ?").bind(accountId).first<{ stage: number; set_at: string }>();
  return currentStage(stored, liveAt);
}

/** The player account behind a GHL contact (the admin's /players/<contact id>): the login link first, else the newest registration's account. */
export async function accountForContact(database: D1Database, contactId: string): Promise<string | null> {
  const row = await database.prepare(`SELECT account_id FROM player_account_contacts WHERE contact_id = ?1
    UNION ALL SELECT * FROM (SELECT player_account_id FROM onboarding_submissions WHERE ghl_contact_id = ?1 AND player_account_id IS NOT NULL ORDER BY submitted_at DESC LIMIT 1) LIMIT 1`)
    .bind(contactId).first<{ account_id: string }>();
  return row?.account_id ?? null;
}

/** What the admin's status card shows: the stage, and why a change is refused (null: allowed). */
export type AdminStage = { accountId: string; stage: PlayerStage; blocked: string | null };
export const NOT_LIVE_LINE = "The player's profile is not live yet.";
export async function adminStage(database: D1Database, contactId: string): Promise<AdminStage | null> {
  const accountId = await accountForContact(database, contactId);
  if (!accountId) return null;
  const live = await readLiveState(database, accountId);
  return { accountId, stage: await readPlayerStage(database, accountId, live.liveAt), blocked: live.newFlow && !live.liveAt ? NOT_LIVE_LINE : null };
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
  const before = await readPlayerStage(database, accountId, live.liveAt);
  if (before.stage === stage) return { ok: true, stage: before };
  const at = new Date((deps.now ?? Date.now)()).toISOString();
  const submission = await database.prepare("SELECT id FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(accountId).first<{ id: string }>();
  const statements = [
    database.prepare(`INSERT INTO player_stages(account_id, stage, set_at, set_by) VALUES (?, ?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET stage = excluded.stage, set_at = excluded.set_at, set_by = excluded.set_by`).bind(accountId, stage, at, actor.id),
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

/** POST /api/players/<contact id>/stage `{ stage }`: admins only (`workflowDenied`), same origin. 200 `{ stage }`; 400, 401, 403, 404 or 409 with `{ error }`. */
export async function stageRoute(request: Request, deps: { database: D1Database; now?: () => number }, user: (Parameters<typeof workflowDenied>[0] & { id: string }) | null | undefined, contactId: string): Promise<Response> {
  const headers = { "cache-control": "no-store" };
  try { requireSameOrigin(request); } catch { return Response.json({ error: "Not allowed." }, { status: 403, headers }); }
  const denied = workflowDenied(user);
  if (denied) return denied;
  const body = await request.json().catch(() => undefined) as { stage?: unknown } | undefined;
  try {
    const result = await setPlayerStage(deps, user!, contactId, body?.stage);
    return result.ok ? Response.json({ stage: result.stage }, { headers }) : Response.json({ error: result.error }, { status: result.status, headers });
  } catch { return Response.json({ error: "The status could not be saved. Try again." }, { status: 500, headers }); }
}
