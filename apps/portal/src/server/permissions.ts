import { can } from "@/lib/permissions";
import type { PermissionUser } from "@/lib/permissions";

/**
 * `can()` for the actions that also need a reviewer setting stored in D1 (issue #274): funds review (`is_funds_reviewer`), VAT review (`is_vat_reviewer`) and, issue #344, funds
 * approve (`is_funds_approver`, on a funds reviewer only).
 * The role is checked first, so the setting is read only for someone the role allows. The reads are loaded on use, as payment-flow and invoices import this module.
 */
export async function canWithSettings(database: D1Database, user: (PermissionUser & { id: string }) | null | undefined, action: "funds.review" | "vat.review" | "funds.approve"): Promise<boolean> {
  if (!user || !can({ ...user, fundsReviewer: true, vatReviewer: true, fundsApprover: true }, action)) return false;
  if (action === "funds.approve") {
    const { isFundsApprover } = await import("./payment-flow");
    return can({ ...user, fundsApprover: await isFundsApprover(database, user.id) }, action);
  }
  if (action === "funds.review") {
    const { isFundsReviewer } = await import("./payment-flow");
    return can({ ...user, fundsReviewer: await isFundsReviewer(database, user.id) }, action);
  }
  const { isVatReviewer } = await import("./invoices");
  return can({ ...user, vatReviewer: await isVatReviewer(database, user.id) }, action);
}
