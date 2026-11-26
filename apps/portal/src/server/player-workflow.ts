import { PAUSE_REASON_MAX, planWorkflow } from "@/lib/players";
import type { PaymentPlan, PlayerTab, WorkflowAction } from "@/lib/players";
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

/**
 * The newest portal payment plan per GHL contact (plan 0071): only submissions linked to the contact, newest first, and only rows with a value, so `custom` beats an older
 * Full or Split. The valid values are literals so only the IDs are bound: D1 allows 100 bound parameters, and a full page of the table is 100 IDs.
 */
export async function paymentPlans(database: D1Database, contactIds: string[]): Promise<Record<string, Exclude<PaymentPlan, "">>> {
  if (!contactIds.length) return {};
  const { results } = await database.prepare(`SELECT ghl_contact_id AS contact_id, json_extract(answers_json, '$.paymentPlan') AS plan FROM onboarding_submissions
    WHERE ghl_contact_id IN (${contactIds.map(() => "?").join(",")}) AND json_extract(answers_json, '$.paymentPlan') IN ('full', 'split', 'custom')
    ORDER BY submitted_at DESC, rowid DESC`).bind(...contactIds).all<{ contact_id: string; plan: Exclude<PaymentPlan, ""> }>();
  const plans: Record<string, Exclude<PaymentPlan, "">> = {};
  for (const row of results) plans[row.contact_id] ??= row.plan;
  return plans;
}

export const WORKFLOW_RACE = "Another change to this player was saved first, so this one was not applied. The list has been refreshed.";

/**
 * Activate, complete, pause, unpause or renew one player, on D1 only (plan 0083 decision 7): nothing is written to GHL.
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
  // The pause and audit statements only act when the status UPDATE of this request is the one that landed.
  const mine = "EXISTS (SELECT 1 FROM player_contacts WHERE contact_id = ? AND last_write_id = ?)";
  const statements = [
    database.prepare("UPDATE player_contacts SET status = ?, last_write_id = ?, updated_at = ? WHERE contact_id = ? AND status = ?").bind(plan.to, writeId, now, contactId, player.status),
    action === "pause"
      // A repeated or pre-release open pause keeps one open row (migration 0006) and takes this reason.
      ? database.prepare(`INSERT INTO player_pause (id, contact_id, reason, started_at, actor_user_id) SELECT ?, ?, ?, ?, ? WHERE ${mine}
          ON CONFLICT (contact_id) WHERE resumed_at IS NULL DO UPDATE SET reason = excluded.reason, actor_user_id = excluded.actor_user_id`).bind(crypto.randomUUID(), contactId, text, now, actor.id, contactId, writeId)
      : database.prepare(`UPDATE player_pause SET resumed_at = ?, resumed_by_user_id = ? WHERE contact_id = ? AND resumed_at IS NULL AND ${mine}`).bind(now, actor.id, contactId, contactId, writeId),
    // audit_events is keyed by account; a player is not one, so the acting account is recorded and the contact goes in the metadata, with the status it moved from.
    database.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json) SELECT ?, ?, ?, ?, ? WHERE ${mine}`)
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
