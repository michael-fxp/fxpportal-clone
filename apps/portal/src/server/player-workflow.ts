import { PAUSE_REASON_MAX, planWorkflow } from "@/lib/players";
import type { PaymentPlan, WorkflowAction } from "@/lib/players";
import { clearPlayerCaches, getPlayerState, setProgramStatus, updateTags } from "./ghl";
import type { GhlConfig } from "./ghl";

type Viewer = { status: string; role: string; mustChangePassword?: boolean | number | null };

/** 401 without an active session, 403 for anyone but an admin (Players is admin-only). Null when allowed. */
export function workflowDenied(user: Viewer | null | undefined): Response | null {
  if (!user || user.status !== "active") return Response.json({ error: "Sign in required." }, { status: 401 });
  if (user.mustChangePassword || user.role !== "admin") return Response.json({ error: "Not allowed." }, { status: 403 });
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

/**
 * Complete, pause, unpause or renew one player. Checks the precondition against the live contact (409 on mismatch),
 * writes GHL (tags first, then Program Status), and only then records the change in D1, so a GHL failure leaves no D1 write.
 */
export async function runPlayerWorkflow(config: GhlConfig, database: D1Database, actor: { id: string }, contactId: string, action: WorkflowAction, reason = "") {
  const text = reason.trim();
  if (action === "pause" && (!text || text.length > PAUSE_REASON_MAX)) throw new WorkflowError(text ? "The pause reason is too long." : "A pause reason is required.", 400);
  const player = await getPlayerState(config, contactId);
  if (!player) throw new WorkflowError("Player not found.", 404);
  const plan = planWorkflow(action, player.tags, player.programStatus);
  if (plan.error !== undefined) throw new WorkflowError(plan.error, 409);
  await updateTags(config, contactId, "add", plan.addTags);
  await updateTags(config, contactId, "remove", plan.removeTags);
  if (plan.programStatus !== undefined) await setProgramStatus(config, contactId, plan.programStatus);
  clearPlayerCaches();
  try {
    const now = new Date().toISOString(), statements = [];
    if (action === "pause") statements.push(database.prepare("INSERT INTO player_pause(id,contact_id,reason,started_at,actor_user_id) VALUES (?,?,?,?,?) ON CONFLICT(contact_id) WHERE resumed_at IS NULL DO UPDATE SET reason=excluded.reason, actor_user_id=excluded.actor_user_id").bind(crypto.randomUUID(), contactId, text, now, actor.id));
    else if (plan.programStatus === "" || plan.removeTags.includes("program_paused")) statements.push(database.prepare("UPDATE player_pause SET resumed_at=?, resumed_by_user_id=? WHERE contact_id=? AND resumed_at IS NULL").bind(now, actor.id, contactId));
    // audit_events is keyed by account; a player is not one, so the acting account is recorded and the contact goes in the metadata.
    statements.push(database.prepare("INSERT INTO audit_events(id,actor_user_id,action,affected_user_id,metadata_json) VALUES (?,?,?,?,?)").bind(crypto.randomUUID(), actor.id, `player.${action}`, actor.id, JSON.stringify({ contactId, ...(action === "pause" ? { reason: text } : {}) })));
    await database.batch(statements);
  } catch {
    console.error(JSON.stringify({ event: "player_workflow_record_failed", action }));
    throw new WorkflowError("The change was applied but could not be recorded. Refresh the list.", 500);
  }
  return { id: contactId, name: player.name, action };
}
