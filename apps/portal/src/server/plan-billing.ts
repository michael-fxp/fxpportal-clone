import { Effect } from "effect";
import { can } from "@/lib/permissions";
import { billingFieldNames, billingGiven, billingSchema } from "@/lib/billing";
import { loadPlan, staffReview } from "./payment-flow";
import type { FlowDeps, ReviewViewer } from "./payment-flow";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError, parseWithZod, runEffectRoute } from "./effect-http";
import { requireSameOrigin } from "./security";

/**
 * Issue #686, decision O4: the closer who onboarded the player (or an admin) changes the Billing details on /approvals/[id] until the payer sends the invoice details. The invoice
 * screen then fills from the new values. Nothing is written to GHL, and the VAT state does not move (O5: VAT reads the payer's confirmed country).
 *
 * - One guarded batch: the `billing_details_saved` event is the claim and goes in only while the registration is not rejected (on hold) and no invoice details exist. The upsert (or,
 *   when every field is empty, the delete) runs only with the claim. 409 when the payer already sent the details or the registration is on hold. Saving nothing over nothing writes nothing.
 * - The event names the fields that hold a value, never the values (privacy: logs and events carry no address).
 */

const ID = /^[A-Za-z0-9-]{1,64}$/;

export const BILLING_NOT_OWNER = "Only the closer who onboarded this player, or an admin, can change the billing details.";
export const BILLING_CLOSED = "The payer already sent the invoice details, so the billing details can no longer change here. Reload the page.";
export const BILLING_ON_HOLD = "This registration is on hold, so its billing details cannot change.";
const CHECK_FORM = "Check the form and try again.";

const sameOrigin = (request: Request) => { try { requireSameOrigin(request); return true; } catch { return false; } };

/**
 * POST /api/approvals/[id]/billing `{ street, city, postcode, country }` (each optional). Answers `{ ok, review }`. A bad field answers 400 with `issues` (`path` is the field name);
 * a D1 failure is a defect: 500 and the `billing_details_failed` log line.
 */
export function saveBilling(request: Request, deps: Pick<FlowDeps, "database" | "zone" | "now">, user: ReviewViewer | null, id: string): Promise<Response> {
  const database = deps.database;
  const saved = (viewer: ReviewViewer) => Effect.promise(() => staffReview(deps, viewer, id)).pipe(Effect.map(review => Response.json({ ok: true, review }, { headers: { "cache-control": "no-store" } })));
  return runEffectRoute(Effect.gen(function* () {
    if (!sameOrigin(request)) return yield* Effect.fail(new ForbiddenError({ message: "Forbidden." }));
    if (!user || user.status !== "active" || user.mustChangePassword) return yield* Effect.fail(new UnauthorizedError({ message: "Sign in required." }));
    if (!can(user, "plans.change")) return yield* Effect.fail(new ForbiddenError({ message: BILLING_NOT_OWNER }));
    if (!ID.test(id)) return yield* Effect.fail(new NotFoundError({ message: "Registration not found." }));
    const plan = yield* Effect.promise(() => loadPlan(database, id));
    if (!plan) return yield* Effect.fail(new NotFoundError({ message: "Registration not found." }));
    if (!can(user, "registrations.all") && plan.submitted_by_user_id !== user.id) return yield* Effect.fail(new ForbiddenError({ message: BILLING_NOT_OWNER }));
    const body: unknown = yield* Effect.promise(() => request.json().catch(() => undefined));
    if (typeof body !== "object" || body === null || Array.isArray(body)) return yield* Effect.fail(new ValidationError({ message: CHECK_FORM }));
    const billing = yield* parseWithZod(billingSchema, body).pipe(Effect.mapError(error => new ValidationError({ message: error.issues?.[0]?.message ?? CHECK_FORM, issues: error.issues })));
    if (plan.status === "rejected") return yield* Effect.fail(new ConflictError({ message: BILLING_ON_HOLD }));
    if (!billingGiven(billing) && !(yield* Effect.promise(() => database.prepare("SELECT 1 FROM plan_billing WHERE submission_id = ?").bind(id).first()))) return yield* saved(user);
    const at = new Date((deps.now ?? Date.now)()).toISOString(), eventId = crypto.randomUUID(), names = billingFieldNames(billing);
    const open = "EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND flow_version = 2 AND status != 'rejected') AND NOT EXISTS (SELECT 1 FROM invoice_details WHERE submission_id = ?)";
    const claimed = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";
    const results = yield* Effect.promise(() => database.batch([
      database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'billing_details_saved',?,? WHERE ${open}`)
        .bind(eventId, id, at, user.id, JSON.stringify({ fields: names, summary: names.length ? `Fields given: ${names.join(", ")}` : "Billing details removed" }), id, id),
      billingGiven(billing)
        ? database.prepare(`INSERT INTO plan_billing(submission_id, street, city, postcode, country, updated_at, updated_by) SELECT ?,?,?,?,?,?,? WHERE ${claimed}
            ON CONFLICT(submission_id) DO UPDATE SET street = excluded.street, city = excluded.city, postcode = excluded.postcode, country = excluded.country, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
          .bind(id, billing.street, billing.city, billing.postcode, billing.country, at, user.id, eventId)
        : database.prepare(`DELETE FROM plan_billing WHERE submission_id = ? AND ${claimed}`).bind(id, eventId),
    ]));
    if (results[0].meta.changes !== 1) return yield* Effect.fail(new ConflictError({ message: BILLING_CLOSED }));
    return yield* saved(user);
  }), { event: "billing_details_failed" });
}
