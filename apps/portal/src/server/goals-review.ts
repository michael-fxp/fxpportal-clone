import { isFundsReviewer, planReview } from "./payment-flow";
import type { FlowDeps } from "./payment-flow";
import { requireSameOrigin } from "./security";
import { can } from "@/lib/permissions";

const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * POST /api/approvals/[id]/goals-review (issue #200): an admin clears "Needs Jaden's review" after checking the letter opening written for an "Other, in their words" struggle.
 * The clear and its evidence (`goals_review_cleared`) go in one batch, only while the flag is set; a second click changes nothing. Answers the updated review.
 */
export async function clearGoalsReview(request: Request, deps: FlowDeps, user: { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null, id: string): Promise<Response> {
  try {
    requireSameOrigin(request);
    if (!user) return json({ error: "Sign in required." }, 401);
    if (!can(user, "approvals.goalsReview") || user.status !== "active" || user.mustChangePassword) return json({ error: "Only an admin can mark this as reviewed." }, 403);
    if (!ID.test(id)) return json({ error: "Not found." }, 404);
    const at = new Date((deps.now ?? Date.now)()).toISOString(), eventId = crypto.randomUUID();
    const results = await deps.database.batch([
      deps.database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM player_goals WHERE submission_id = ? AND needs_review = 1)`)
        .bind(eventId, id, at, "goals_review_cleared", user.id, "{}", id),
      deps.database.prepare("UPDATE player_goals SET needs_review = 0, updated_at = ? WHERE submission_id = ? AND needs_review = 1 AND EXISTS (SELECT 1 FROM plan_events WHERE id = ?)").bind(at, id, eventId),
    ]);
    if (results[0].meta.changes !== 1) return json({ error: "This plan has nothing waiting for review. Reload the page." }, 409);
    return json({ ok: true, review: await planReview(deps.database, id, { id: user.id, reviewer: await isFundsReviewer(deps.database, user.id), admin: true, welcomePack: can(user, "welcomePack.manage") }) });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error(JSON.stringify({ event: "goals_review_clear_failed" }));
    return json({ error: "The review could not be saved. Try again." }, 500);
  }
}
