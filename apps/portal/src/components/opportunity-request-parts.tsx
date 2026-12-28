import { StatusBadge, ToneChip } from "@fxp/design-system";
import { STAFF_PLAN_NOT_PAID_BODY, STAFF_PROGRAM_PAUSED_BODY } from "@/lib/opportunities";
import { STAFF_ONBOARDING_BODY } from "@/lib/onboard-by";
import { STAFF_BALANCE_LOCK_BODY } from "@/lib/shortlist";
import { MIGRATED_LOCKS } from "@/lib/migrated-access";
import type { AdminRequest, LockReason } from "@/server/opportunity-requests";

/** Small pieces the request table, the preview and the player's page share (issue #862). */

/** The team matched the opportunity to the player: shown in every stage. */
export const MATCHED_CHIP = <ToneChip tone="gold" title="The team matched this opportunity to the player">Matched</ToneChip>;

export function OpportunityStateBadge({ state }: { state: AdminRequest["opportunityState"] }) {
  return state === "open" ? null : <StatusBadge>{state === "archived" ? "Archived" : "Closed"}</StatusBadge>;
}

/** The staff body under each lock line. */
export function staffLockBody(reason: LockReason): string {
  if (reason === "onboarding_overdue") return STAFF_ONBOARDING_BODY;
  if (reason === "balance_outstanding") return STAFF_BALANCE_LOCK_BODY;
  if (reason === "plan_not_paid") return STAFF_PLAN_NOT_PAID_BODY;
  if (reason === "program_paused") return STAFF_PROGRAM_PAUSED_BODY;
  if (reason === "payment_overdue") return "The player cannot send requests until the overdue payment is recorded in full.";
  return MIGRATED_LOCKS[reason].staffBody;
}
