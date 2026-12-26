import { Effect } from "effect";
import { z } from "zod";
import { can } from "@/lib/permissions";
import { REFERRAL_ACTIONS } from "@/lib/referral-admin";
import type { ReferralAction } from "@/lib/referral-admin";
import { ForbiddenError, UnauthorizedError, ValidationError, parseWithZod, runEffectRoute } from "./effect-http";
import type { AppError } from "./effect-http";
import { confirmReferralReward, markCashPaid, markCreditUsed, markFreeWindowUsed, recordUpgradePayment, removeReferralReward, undoSettlement, undoUpgradePayment } from "./referral-admin";
import { requireSameOrigin } from "./security";

type Deps = Parameters<typeof markCashPaid>[0];
type Actor = Parameters<typeof markCashPaid>[1];
/** The admin function behind each action. Each one checks the admin again, reads its own input strictly and is audited. */
const RUN: Record<ReferralAction, (deps: Deps, actor: Actor, input: unknown) => Effect.Effect<{ changed: boolean }, AppError>> = {
  cash_paid: markCashPaid, credit_used: markCreditUsed, window_used: markFreeWindowUsed, undo: undoSettlement, confirm: confirmReferralReward, remove: removeReferralReward, upgrade_paid: recordUpgradePayment, upgrade_undone: undoUpgradePayment,
};
const actionSchema = z.looseObject({ action: z.enum(REFERRAL_ACTIONS, "Unknown action.") });
const sameOrigin = (request: Request) => { try { requireSameOrigin(request); return true; } catch { return false; } };

/**
 * Issue #797: POST /api/referrals `{ action, ...input }`, admins only (`referrals.manage`), same origin. Answers `{ changed }`: false when it was already done. 409 when the rewards changed
 * after the page was read; then nothing is recorded and the page reads them again. Nothing here sends or takes money.
 */
export function referralActionRoute(request: Request, deps: Deps, user: Actor): Promise<Response> {
  return runEffectRoute(Effect.gen(function* () {
    if (!sameOrigin(request)) return yield* Effect.fail(new ForbiddenError({ message: "Not allowed." }));
    if (!user || user.status !== "active") return yield* Effect.fail(new UnauthorizedError());
    if (user.mustChangePassword || !can(user, "referrals.manage")) return yield* Effect.fail(new ForbiddenError());
    const { action, ...input } = yield* parseWithZod(actionSchema, yield* Effect.promise(() => request.json().catch(() => undefined))).pipe(Effect.mapError(() => new ValidationError({ message: "Unknown action." })));
    const { changed } = yield* RUN[action](deps, user, input);
    return Response.json({ changed }, { headers: { "cache-control": "no-store" } });
  }), { event: "referral_action_failed" });
}
