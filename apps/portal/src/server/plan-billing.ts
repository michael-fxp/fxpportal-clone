import { can } from "@/lib/permissions";
import { billingFieldNames, billingGiven, billingSchema } from "@/lib/billing";
import { loadPlan, staffReview } from "./payment-flow";
import type { FlowDeps, ReviewViewer } from "./payment-flow";
import { requireSameOrigin } from "./security";

/**
 * Issue #686, decision O4: the closer who onboarded the player (or an admin) changes the Billing details on /approvals/[id] until the payer sends the invoice details. The invoice
 * screen then fills from the new values. Nothing is written to GHL, and the VAT state does not move (O5: VAT reads the payer's confirmed country).
 *
 * - One guarded batch: the `billing_details_saved` event is the claim and goes in only while the registration is not rejected (on hold) and no invoice details exist. The upsert (or,
 *   when every field is empty, the delete) runs only with the claim. 409 when the payer already sent the details or the registration is on hold. Saving nothing over nothing writes nothing.
 * - The event names the fields that hold a value, never the values (privacy: logs and events carry no address).
 */

const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const ID = /^[A-Za-z0-9-]{1,64}$/;

export const BILLING_NOT_OWNER = "Only the closer who onboarded this player, or an admin, can change the billing details.";
export const BILLING_CLOSED = "The payer already sent the invoice details, so the billing details can no longer change here. Reload the page.";
export const BILLING_ON_HOLD = "This registration is on hold, so its billing details cannot change.";

/** POST /api/approvals/[id]/billing `{ street, city, postcode, country }` (each optional). Answers `{ ok, review }`. */
export async function saveBilling(request: Request, deps: Pick<FlowDeps, "database" | "zone" | "now">, user: ReviewViewer | null, id: string): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || user.mustChangePassword) return json({ error: "Sign in required." }, 401);
    if (!can(user, "plans.change")) return json({ error: BILLING_NOT_OWNER }, 403);
    if (!ID.test(id)) return json({ error: "Registration not found." }, 404);
    const database = deps.database, plan = await loadPlan(database, id);
    if (!plan) return json({ error: "Registration not found." }, 404);
    if (!can(user, "registrations.all") && plan.submitted_by_user_id !== user.id) return json({ error: BILLING_NOT_OWNER }, 403);
    const body = await request.json().catch(() => undefined) as unknown;
    if (typeof body !== "object" || body === null || Array.isArray(body)) return json({ error: "Check the form and try again." }, 400);
    const parsed = billingSchema.safeParse(body);
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error.issues) { const key = issue.path.join(".") || "form"; if (!(key in fields)) fields[key] = issue.message; }
      return json({ error: Object.values(fields)[0] ?? "Check the form and try again.", fields }, 400);
    }
    if (plan.status === "rejected") return json({ error: BILLING_ON_HOLD }, 409);
    const billing = parsed.data;
    if (!billingGiven(billing) && !(await database.prepare("SELECT 1 FROM plan_billing WHERE submission_id = ?").bind(id).first())) return json({ ok: true, review: await staffReview(deps, user, id) });
    const at = new Date((deps.now ?? Date.now)()).toISOString(), eventId = crypto.randomUUID(), names = billingFieldNames(billing);
    const open = "EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND flow_version = 2 AND status != 'rejected') AND NOT EXISTS (SELECT 1 FROM invoice_details WHERE submission_id = ?)";
    const claimed = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";
    const results = await database.batch([
      database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'billing_details_saved',?,? WHERE ${open}`)
        .bind(eventId, id, at, user.id, JSON.stringify({ fields: names, summary: names.length ? `Fields given: ${names.join(", ")}` : "Billing details removed" }), id, id),
      billingGiven(billing)
        ? database.prepare(`INSERT INTO plan_billing(submission_id, street, city, postcode, country, updated_at, updated_by) SELECT ?,?,?,?,?,?,? WHERE ${claimed}
            ON CONFLICT(submission_id) DO UPDATE SET street = excluded.street, city = excluded.city, postcode = excluded.postcode, country = excluded.country, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
          .bind(id, billing.street, billing.city, billing.postcode, billing.country, at, user.id, eventId)
        : database.prepare(`DELETE FROM plan_billing WHERE submission_id = ? AND ${claimed}`).bind(id, eventId),
    ]);
    if (results[0].meta.changes !== 1) return json({ error: BILLING_CLOSED }, 409);
    return json({ ok: true, review: await staffReview(deps, user, id) });
  } catch { log("billing_details_failed"); return json({ error: "The billing details could not be saved. Try again." }, 500); }
}
