import { actorIdOf } from "@/lib/portal-context";
import { z } from "zod";
import { can } from "@/lib/permissions";
import { PAYMENT_ONLY } from "@/lib/payment-plan";
import { nameOf, playerPlan } from "./payment-flow";
import type { FlowDeps, PlanRow, PlayerSession } from "./payment-flow";
import { requireSameOrigin } from "./security";

/**
 * Issue #359 (R2 fix first, decided 3 Dec 2026): the player cannot change their own plan; they ask the team. "Request a change to my plan" on the payment wizard (the Your plan
 * step and Review and send) opens a staff task, a `plan_change_request` row in `payment_tasks` (the Payment tasks queue and its count), and notifies the closer and the funds
 * reviewers (else the Player Approvers) in the app. It gives the player no new access (no Messages before payment).
 *
 * - One open request per plan (`uq_payment_tasks_plan_change`): while it is open the button reads "Change requested" and shows what was sent; a second request is 409.
 * - Only before payment (Awaiting payment, Card requested, Card link sent): the plan can still change then (server/plan-change.ts).
 * - The request closes when staff save a plan change (plan-change.ts), or when a funds reviewer marks the task handled with a note.
 */

const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const iso = (ms: number) => new Date(ms).toISOString();

/** The first words of every request, as the PRD's thread would have started. The player writes the rest. */
export const PLAN_CHANGE_PREFIX = "I'd like to change my plan: ";
export const PLAN_CHANGE_ALREADY = "You already asked to change your plan. The team will contact you about it.";
export const PLAN_CHANGE_NOT_OPEN = "Your plan can't change now. Message us if you need help.";
export const PLAN_CHANGE_MISSING = "Tell us what you'd like to change.";
export const PLAN_CHANGE_TOO_LONG = "Keep this under 1,000 characters.";
/** The answer of every player request that would change the plan itself (issue #359, acceptance criterion 5). */
export const PLAYER_PLAN_CHANGE_REFUSED = "Your plan can only be changed by the team. Use Request a change to my plan on your payment screen.";

export const planChangeRequestSchema = z.strictObject({ message: z.string().trim().min(1, PLAN_CHANGE_MISSING).max(1000, PLAN_CHANGE_TOO_LONG) });

/** The player's open request, as the payment screen shows it. */
export type PlanChangeRequestView = { requestedAt: string; text: string };

/** The plan's open request, or null (none, or a failed read: the button then offers a request, and the server still refuses a second). */
export async function openPlanChangeRequest(database: D1Database, submissionId: string): Promise<PlanChangeRequestView | null> {
  try {
    const row = await database.prepare("SELECT created_at, request_text FROM payment_tasks WHERE submission_id = ? AND kind = 'plan_change_request' AND status = 'open' ORDER BY created_at DESC LIMIT 1")
      .bind(submissionId).first<{ created_at: string; request_text: string | null }>();
    return row ? { requestedAt: row.created_at, text: row.request_text ?? PLAN_CHANGE_PREFIX.trim() } : null;
  } catch { log("plan_change_request_read_failed"); return null; }
}

/**
 * POST /api/player/payment/plan-change-request `{ message }`: the signed-in player asks the team to change their plan. One guarded batch: the task goes in only while the plan
 * is unpaid and has no open request (the partial unique index stops a race), then the `plan_change_requested` evidence event. The staff notices follow, best effort.
 */
export async function requestPlanChange(request: Request, deps: FlowDeps, user: PlayerSession | null): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || !can(user, "player.self")) return json({ error: "Sign in required." }, 401);
    const parsed = planChangeRequestSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? PLAN_CHANGE_MISSING, fields: { message: parsed.error.issues[0]?.message ?? PLAN_CHANGE_MISSING } }, 400);
    const database = deps.database, plan = await playerPlan(database, user.id);
    if (!plan) return json({ error: "No payment is waiting for you." }, 404);
    if (!(PAYMENT_ONLY as readonly string[]).includes(plan.status) || plan.funds_received_at) return json({ error: PLAN_CHANGE_NOT_OPEN }, 409);
    if (await openPlanChangeRequest(database, plan.submission_id)) return json({ error: PLAN_CHANGE_ALREADY }, 409);
    const at = iso((deps.now ?? Date.now)()), taskId = (deps.newId ?? (() => crypto.randomUUID()))(), text = `${PLAN_CHANGE_PREFIX}${parsed.data.message}`, id = plan.submission_id;
    const statuses = PAYMENT_ONLY.map(status => `'${status}'`).join(", ");
    let created = false;
    try {
      const results = await database.batch([
        database.prepare(`INSERT INTO payment_tasks(id, kind, submission_id, status, request_text, created_at) SELECT ?, 'plan_change_request', ?, 'open', ?, ?
          WHERE EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status IN (${statuses}) AND flow_version = 2)
          AND NOT EXISTS (SELECT 1 FROM payment_tasks WHERE submission_id = ? AND kind = 'plan_change_request' AND status = 'open')`)
          .bind(taskId, id, text, at, id, id),
        database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'plan_change_requested',?,? WHERE EXISTS (SELECT 1 FROM payment_tasks WHERE id = ?)")
          .bind(crypto.randomUUID(), id, at, actorIdOf(user), JSON.stringify({ taskId, text }), taskId),
      ]);
      created = results[0].meta.changes === 1;
    } catch { log("plan_change_request_conflict"); }
    if (!created) return json({ error: PLAN_CHANGE_ALREADY }, 409);
    await staffNotices(deps, plan, text, at);
    return json({ ok: true, request: { requestedAt: at, text } });
  } catch { log("plan_change_request_failed"); return json({ error: "Your request could not be sent. Try again." }, 500); }
}

/** The bell for the closer who onboarded the player and the funds reviewers (the Player Approvers when no reviewer is set). Never throws. */
async function staffNotices(deps: FlowDeps, plan: PlanRow, text: string, at: string) {
  try {
    const database = deps.database;
    let { results: staff } = await database.prepare("SELECT id FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1").all<{ id: string }>();
    if (!staff.length) staff = (await database.prepare("SELECT id FROM account WHERE role = 'admin' AND status = 'active' AND is_player_approver = 1").all<{ id: string }>()).results;
    const ids = [...new Set([...(plan.submitted_by_user_id ? [plan.submitted_by_user_id] : []), ...staff.map(row => row.id)])];
    if (!ids.length) { log("plan_change_request_no_recipient"); return; }
    const name = nameOf(plan) || "A player", body = text.length > 200 ? `${text.slice(0, 199)}…` : text;
    await database.batch(ids.map(accountId => database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), accountId, "plan_change_request", `${name} asked to change their plan`, body, `/approvals/${plan.submission_id}`, at)));
  } catch { log("plan_change_request_notice_failed"); }
}
