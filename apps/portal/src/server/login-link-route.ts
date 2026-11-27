import { mailRefusalMessage } from "@/lib/mail-guard";
import { sendLoginLink } from "./login-link";
import { guardianOf } from "./parent-accounts";
import type { Guardian } from "./parent-accounts";
import { inviteDepsOf, isFundsReviewer, loadPlan, planReview, setupParent, unlinkParent } from "./payment-flow";
import type { FlowDeps, ParentSetupOutcome } from "./payment-flow";
import { requireSameOrigin } from "./security";
import { can } from "@/lib/permissions";

const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const ID = /^[A-Za-z0-9-]{1,64}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The parent email and name staff typed (issue #270): null when none was sent, "invalid" for a bad address. The name is optional (the account name falls back to the address). */
export function enteredGuardian(body: { email?: unknown; name?: unknown } | null): Guardian | null | "invalid" {
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email) return null;
  if (email.length > 254 || !EMAIL.test(email)) return "invalid";
  return { email, name: typeof body?.name === "string" ? body.name.trim().slice(0, 120) : "" };
}

/**
 * POST /api/approvals/[id]/login (plan 0109, Gap 4): "Resend login link" (player or parent), "Invite parent" (issue #270: with an email staff enter, or the guardian answer) and
 * "Remove parent" (issue #270: `parent_unlinked`, actor logged), for any active admin (funds reviewers are admins). A resend goes through
 * `sendLoginLink` (a staff resend: no cooldown check); Invite parent runs the parent setup with its collision checks. Evidence `invite_resent` (actor, account, results; never the link).
 */
export async function loginAction(request: Request, deps: FlowDeps, user: { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null, id: string): Promise<Response> {
  try {
    requireSameOrigin(request);
    if (!user) return json({ error: "Sign in required." }, 401);
    if (!can(user, "approvals.loginLink") || user.status !== "active" || user.mustChangePassword) return json({ error: "Only an admin can send login links." }, 403);
    if (!ID.test(id)) return json({ error: "Not found." }, 404);
    const body = await request.json().catch(() => null) as { action?: unknown; email?: unknown; name?: unknown } | null;
    const action = body?.action;
    if (action !== "resend_player" && action !== "resend_parent" && action !== "invite_parent" && action !== "remove_parent") return json({ error: "Choose an action." }, 400);
    const plan = await loadPlan(deps.database, id);
    if (!plan) return json({ error: "Not found." }, 404);
    const review = async (message: string, status = 200) => json({ message, review: await planReview(deps.database, id, { id: user.id, reviewer: await isFundsReviewer(deps.database, user.id), admin: true, welcomePack: can(user, "welcomePack.manage") }) }, status);
    // Issue #270: removing a link works on hold too (it only takes access away).
    if (action === "remove_parent") {
      if (!plan.parent_account_id) return json({ error: "No parent is linked." }, 409);
      await unlinkParent(deps, id, user.id);
      return review("The parent was removed. They no longer see this player.");
    }
    if (plan.status === "rejected") return json({ error: "This registration is on hold. Reopen it before sending a login." }, 409);
    if (action === "invite_parent") {
      if (plan.parent_account_id) return json({ error: "A parent is already linked." }, 409);
      if (!plan.player_account_id) return json({ error: "This registration has no player login yet. Set it up first." }, 409);
      // Issue #270: staff may enter the parent's email (any registration); without one, the registration's guardian answer.
      const entered = enteredGuardian(body);
      if (entered === "invalid") return json({ error: "Enter the parent's email address." }, 400);
      if (!entered && !guardianOf(plan.answers_json)) return json({ error: "Enter the parent's email address." }, 400);
      const { outcome } = await setupParent(deps, id, user.id, entered);
      const text: Record<ParentSetupOutcome, string> = {
        letter_sent: "The parent's own letter email with their own login link is on its way.", link_sent: "The parent was linked and a new login link is on its way.",
        linked: "The parent was linked. They already have a login, so no email was sent.",
        // Issue #307 (D4): an active parent linked after Funds received gets the Welcome Pack email once.
        linked_pack_sent: "The parent was linked. They already have a login, so we sent them the Welcome Pack.",
        linked_pack_no_version: "The parent was linked. They already have a login. No Welcome Pack is uploaded, so nothing was sent: upload one in Settings, then use Resend Welcome Pack.",
        linked_pack_not_sent: "The parent was linked. They already have a login, but the Welcome Pack email could not be sent. Use Resend Welcome Pack to try again.", flagged: "The parent could not be linked. See the reason on this page.",
        flag_off: "The new payment flow is off, so no parent login was made.", no_guardian: "This registration has no parent email.", failed: "The email could not be sent. Try again.",
        held: "A login link is being sent to this parent right now. Try again in a few minutes.",
      };
      return review(text[outcome], outcome === "failed" ? 502 : outcome === "held" ? 409 : 200);
    }
    const accountId = action === "resend_player" ? plan.player_account_id : plan.parent_account_id;
    if (!accountId) return json({ error: "There is no login to resend." }, 409);
    const result = await sendLoginLink(inviteDepsOf(deps), accountId, "approvals_resend", { skipCooldown: true, actorId: user.id });
    if (result === "sent" || result === "not_sent") return review("A new login link is on its way. Older links no longer work.");
    if (result === "active") return json({ error: "This login is already active. They can use Forgot password." }, 409);
    if (result === "in_progress") return json({ error: "A login link is being sent right now. Try again in a few minutes." }, 409);
    if (result === "refused") return json({ error: mailRefusalMessage(deps.environment) }, 422);
    if (result === "not_configured") return json({ error: "Email is not set up, so the link cannot be sent." }, 503);
    if (result === "failed") return json({ error: "The email could not be sent. Try again." }, 502);
    return json({ error: "This login cannot get a new link." }, 409);
  } catch (error) {
    if (error instanceof Response) return error;
    log("login_action_failed");
    return json({ error: "The login link could not be sent. Try again." }, 500);
  }
}
