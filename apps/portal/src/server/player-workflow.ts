import { PAUSE_REASON_MAX, planWorkflow } from "@/lib/players";
import type { PlayerTab, WorkflowAction } from "@/lib/players";
import { can } from "@/lib/permissions";
import type { Action } from "@/lib/permissions";
import { assignMissingNumbers } from "./player-numbers";

type Viewer = { status: string; role: string; mustChangePassword?: boolean | number | null; hubs?: readonly string[] | null };

/** 401 without an active session, 403 unless `can()` allows the action (issue #274; the Players actions stay admin-only). Null when allowed. */
export function workflowDenied(user: Viewer | null | undefined, action: Action = "players.list"): Response | null {
  if (!user || user.status !== "active") return Response.json({ error: "Sign in required." }, { status: 401 });
  if (user.mustChangePassword || !can(user, action)) return Response.json({ error: "Not allowed." }, { status: 403 });
  return null;
}

export class WorkflowError extends Error { constructor(message: string, readonly status: number) { super(message); } }

/** Pause reasons of the players that are paused right now, by contact ID. Players paused outside the portal have none. */
export async function openPauseReasons(database: D1Database, contactIds: string[]): Promise<Record<string, string>> {
  if (!contactIds.length) return {};
  const { results } = await database.prepare(`SELECT contact_id, reason FROM player_pause WHERE resumed_at IS NULL AND contact_id IN (${contactIds.map(() => "?").join(",")})`).bind(...contactIds).all<{ contact_id: string; reason: string }>();
  return Object.fromEntries(results.map(row => [row.contact_id, row.reason]));
}

export const WORKFLOW_RACE = "Another change to this player was saved first, so this one was not applied. The list has been refreshed.";

/** The guard every follow-up statement of a status change carries: the status UPDATE with this `last_write_id` is the one that landed. Binds contact ID, write ID. */
const MINE = "EXISTS (SELECT 1 FROM player_contacts WHERE contact_id = ? AND last_write_id = ?)";
/**
 * The pause half of a status change, guarded on `MINE`: moving to Paused opens the pause with `reason` (a repeated or pre-release open pause keeps one open row,
 * migration 0006, and takes this reason); moving anywhere else closes an open pause. `actorId` is the account (NULL on close, and the sync's `GHL_ACTOR` on open).
 */
function pauseStatement(database: D1Database, change: { contactId: string; writeId: string; to: PlayerTab; now: string; reason: string; actorId: string | null }) {
  const { contactId, writeId, now } = change;
  return change.to === "paused"
    ? database.prepare(`INSERT INTO player_pause (id, contact_id, reason, started_at, actor_user_id) SELECT ?, ?, ?, ?, ? WHERE ${MINE}
        ON CONFLICT (contact_id) WHERE resumed_at IS NULL DO UPDATE SET reason = excluded.reason, actor_user_id = excluded.actor_user_id`).bind(crypto.randomUUID(), contactId, change.reason, now, change.actorId ?? GHL_ACTOR, contactId, writeId)
    : database.prepare(`UPDATE player_pause SET resumed_at = ?, resumed_by_user_id = ? WHERE contact_id = ? AND resumed_at IS NULL AND ${MINE}`).bind(now, change.actorId, contactId, contactId, writeId);
}

/**
 * Activate, complete, pause, unpause or renew one player, on D1 only: nothing is written to GHL. Plan 0083 decision 7 made status D1 only; issue #502 (owner decision 2,
 * 9 Dec 2026, on epic #500) replaces that for status: the contact sync also copies a status that changed in GHL since the last sync (`ghlStatusStatements`). A status set here
 * stands until GHL changes again.
 * Reads the player's status (404 without a `player_contacts` row), checks it is an allowed from-status (409), then runs one `db.batch`, which D1 runs as one transaction:
 * the status UPDATE guarded on the status it read and stamped with a new `last_write_id`, then the pause opened (pause) or closed (any other action) and the audit row,
 * both guarded on that `last_write_id`. If the UPDATE changed no row, another action got there first: the guarded statements change nothing either, and the answer is 409.
 */
export async function runPlayerWorkflow(database: D1Database, actor: { id: string }, contactId: string, action: WorkflowAction, reason = "") {
  const text = reason.trim();
  if (action === "pause" && (!text || text.length > PAUSE_REASON_MAX)) throw new WorkflowError(text ? "The pause reason is too long." : "A pause reason is required.", 400);
  const player = await database.prepare("SELECT status, coalesce(nullif(CASE WHEN json_valid(list_json) AND json_type(list_json, '$.name') = 'text' THEN json_extract(list_json, '$.name') END, ''), trim(first_name || ' ' || last_name)) AS name FROM player_contacts WHERE contact_id = ?")
    .bind(contactId).first<{ status: PlayerTab; name: string | null }>();
  if (!player) throw new WorkflowError("Player not found.", 404);
  const plan = planWorkflow(action, player.status);
  if (plan.error !== undefined) throw new WorkflowError(plan.error, 409);
  const writeId = crypto.randomUUID(), now = new Date().toISOString();
  // The pause and audit statements only act when the status UPDATE of this request is the one that landed. Only the pause action leads to Paused.
  const statements = [
    database.prepare("UPDATE player_contacts SET status = ?, last_write_id = ?, updated_at = ? WHERE contact_id = ? AND status = ?").bind(plan.to, writeId, now, contactId, player.status),
    pauseStatement(database, { contactId, writeId, to: plan.to, now, reason: text, actorId: actor.id }),
    // audit_events is keyed by account; a player is not one, so the acting account is recorded and the contact goes in the metadata, with the status it moved from.
    database.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json) SELECT ?, ?, ?, ?, ? WHERE ${MINE}`)
      .bind(crypto.randomUUID(), actor.id, `player.${action}`, actor.id, JSON.stringify({ contactId, from: player.status, to: plan.to, ...(action === "pause" ? { reason: text } : {}) }), contactId, writeId),
    // Issue #297: a contact now in Active, Paused or Completed gets its permanent player number (after the audit row, so the activation time is this one). No-op otherwise.
    assignMissingNumbers(database, actor.id, now),
  ];
  let results: D1Result[];
  try { results = await database.batch(statements); }
  catch {
    console.error(JSON.stringify({ event: "player_workflow_write_failed", action }));
    throw new WorkflowError("The player could not be updated. Try again.", 500);
  }
  if (!results[0].meta.changes) throw new WorkflowError(WORKFLOW_RACE, 409);
  return { id: contactId, name: player.name || "Unnamed player", action, status: plan.to };
}

/** Issue #502: the pause reason when the sync copies Paused from GHL, and the `player_pause.actor_user_id` it records (the column is NOT NULL; no account acted). */
export const GHL_CHANGE_REASON = "Changed in GHL";
export const GHL_ACTOR = "ghl_sync";

/**
 * Issue #502 (owner decision 2, 9 Dec 2026, on epic #500): one status GHL changed since the last sync, as one batch (D1 runs it as one transaction), the same shape as
 * `runPlayerWorkflow`: the status UPDATE, guarded on the status and the last GHL status it read and stamped with a new `last_write_id` (it also records `ghl` as `ghl_status`);
 * then, guarded on that write landing, the pause opened (to Paused, reason "Changed in GHL") or closed (any other status), the audit row (`player_status_events`, actor NULL,
 * since `audit_events` needs an account) and the player number. A row changed in between (a staff action, another run) is left alone and the next run reads it again.
 */
export function ghlStatusStatements(database: D1Database, change: { contactId: string; from: PlayerTab; seen: PlayerTab | null; to: PlayerTab; now: string }): D1PreparedStatement[] {
  const { contactId, now } = change, writeId = crypto.randomUUID();
  return [
    database.prepare("UPDATE player_contacts SET status = ?, ghl_status = ?, last_write_id = ?, updated_at = ? WHERE contact_id = ? AND status = ? AND ghl_status IS ?")
      .bind(change.to, change.to, writeId, now, contactId, change.from, change.seen),
    pauseStatement(database, { contactId, writeId, to: change.to, now, reason: GHL_CHANGE_REASON, actorId: null }),
    database.prepare(`INSERT INTO player_status_events (id, contact_id, from_status, to_status, source, actor_user_id, created_at) SELECT ?, ?, ?, ?, 'ghl', NULL, ? WHERE ${MINE}`)
      .bind(crypto.randomUUID(), contactId, change.from, change.to, now, contactId, writeId),
    assignMissingNumbers(database, "sync", now),
  ];
}
