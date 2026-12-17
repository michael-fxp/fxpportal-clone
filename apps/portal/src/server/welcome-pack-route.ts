import { mailRefusalMessage } from "@/lib/mail-guard";
import { packageLabel } from "@/lib/payment-plan";
import { youreInMail } from "@/lib/payment-flow-mail";
import { can } from "@/lib/permissions";
import { claimPackSend, readCurrentPack, releasePackSend } from "./welcome-pack";
import { isFundsReviewer, loadPlan, nameOf, planReview, record, sendLoggedResult } from "./payment-flow";
import type { FlowDeps } from "./payment-flow";
import { requireSameOrigin } from "./security";

const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * POST /api/approvals/[id]/welcome-pack/resend `{ recipient: "player" | "parent" }` (issue #307): an admin (`welcomePack.manage`) sends the recipient's "You're in" email (16 or 17, issue #602: the
 * stand-alone Welcome Pack email no longer goes) with the current pack attached, after Funds received. Through `sendLoggedResult` (mail guard and evidence log); a `welcome_pack_sends` row (`kind = 'resend'`, the admin) and a
 * `welcome_pack_resent` event. 409 when no pack can be read. Answers the updated review.
 */
export async function packResendRoute(request: Request, deps: FlowDeps, user: { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null, id: string): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active") return json({ error: "Sign in required." }, 401);
    if (!can(user, "welcomePack.manage") || user.mustChangePassword) return json({ error: "Only an admin can resend the Welcome Pack." }, 403);
    if (!ID.test(id)) return json({ error: "Not found." }, 404);
    const body = await request.json().catch(() => null) as { recipient?: unknown } | null;
    const recipient = body?.recipient;
    if (recipient !== "player" && recipient !== "parent") return json({ error: "Choose the player or the parent." }, 400);
    const plan = await loadPlan(deps.database, id);
    if (!plan) return json({ error: "Not found." }, 404);
    if (!plan.funds_received_at) return json({ error: "The Welcome Pack goes after Funds received." }, 409);
    let to = plan.player_email;
    if (recipient === "parent") {
      const parent = plan.parent_account_id ? await deps.database.prepare("SELECT email FROM account WHERE id = ? AND status <> 'disabled'").bind(plan.parent_account_id).first<{ email: string }>() : null;
      if (!parent) return json({ error: "No parent is linked." }, 409);
      to = parent.email;
    }
    const pack = await readCurrentPack(deps);
    if (pack.state !== "ready") return json({ error: pack.state === "none" ? "No Welcome Pack is uploaded. Upload a version in Settings first." : "The Welcome Pack file could not be read. Try again." }, 409);
    const claim = await claimPackSend(deps, { submissionId: id, recipient, kind: "resend", status: "attached", versionId: pack.versionId, actorId: user.id });
    const mail = { ...youreInMail({ to, playerName: nameOf(plan), copy: false, parent: recipient === "parent", packAttached: true, baseUrl: deps.baseUrl, program: packageLabel(plan.package), ...(recipient === "player" ? { reference: plan.reference } : {}) }), attachments: [pack.attachment] };
    const result = await sendLoggedResult(deps, id, recipient, mail, recipient === "parent" ? "welcome_pack_resend_parent" : "welcome_pack_resend");
    if (result !== "sent") {
      if (claim) await releasePackSend(deps.database, claim);
      return result === "skipped" ? json({ error: mailRefusalMessage(deps.environment) }, 422) : json({ error: "The email could not be sent. Try again." }, 502);
    }
    await record(deps, id, "welcome_pack_resent", { recipient, versionId: pack.versionId }, user.id);
    const review = await planReview(deps.database, id, { id: user.id, reviewer: await isFundsReviewer(deps.database, user.id), admin: can(user, "registrations.all"), welcomePack: true });
    return json({ message: recipient === "parent" ? "The Welcome Pack is on its way to the parent." : "The Welcome Pack is on its way to the player.", review });
  } catch { log("welcome_pack_resend_failed"); return json({ error: "The Welcome Pack could not be sent. Try again." }, 500); }
}
