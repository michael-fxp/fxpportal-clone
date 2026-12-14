import { can } from "@/lib/permissions";
import type { PermissionUser } from "@/lib/permissions";
import { canViewApprovals } from "@/lib/player-approvals";
import type { ApprovalViewer } from "@/lib/player-approvals";
import type { VatQueueRow } from "./invoices";
import type { CardQueueRow } from "./payment-flow";
import type { MonthlyReport } from "./payment-flow-report";

/**
 * Issue #540 (PRD #535, decision 7): the Approvals page's Card requests, VAT and Monthly report tabs load when they open, from `GET /api/approvals/panels?view=`. The page
 * itself awaits only the reads that decide which tabs show. Each view checks the same rules the page did. The queue modules are loaded on first use (issue #545: a route
 * that imports the payment flow statically carries it all).
 */
export const APPROVALS_PANELS = ["cards", "vat", "report"] as const;
export type ApprovalsPanelView = (typeof APPROVALS_PANELS)[number];
export type ApprovalsPanelData =
  | { view: "cards"; rows: CardQueueRow[]; now: number }
  | { view: "vat"; rows: VatQueueRow[]; canDecide: boolean }
  | { view: "report"; report: MonthlyReport };
export type ApprovalsUser = ApprovalViewer & PermissionUser & { id: string };

export const isApprovalsPanel = (value: unknown): value is ApprovalsPanelView => APPROVALS_PANELS.includes(value as ApprovalsPanelView);

/** An admin whose account is settled (active, no password to change): only they can be the funds or VAT reviewer here. */
export const settledAdmin = (user: ApprovalsUser) => can(user, "registrations.all") && user.status === "active" && !user.mustChangePassword;

/** The card requests the user sees: every open one for admins, a closer's own otherwise (plan 0108). */
export async function approvalCards(database: D1Database, user: ApprovalsUser): Promise<CardQueueRow[]> {
  const { cardQueue } = await import("./payment-flow");
  return cardQueue(database, can(user, "registrations.all") ? undefined : user.id);
}

/** True when the Monthly report tab shows: a settled admin who is a funds reviewer (a failed read: no tab). */
export async function reportTab(database: D1Database, user: ApprovalsUser): Promise<boolean> {
  if (!settledAdmin(user)) return false;
  const { isFundsReviewer } = await import("./payment-flow");
  return isFundsReviewer(database, user.id).catch(() => false);
}

/** One tab's data for this user, or the status that refuses it (401 signed out, 403 not theirs, 400 an unknown view). */
export async function approvalsPanel(database: D1Database, user: ApprovalsUser | null, view: unknown, month: string | null, nowMs = Date.now()):
  Promise<{ status: 200; body: ApprovalsPanelData } | { status: 400 | 401 | 403; body: { error: string } }> {
  if (!user) return { status: 401, body: { error: "Sign in to see this." } };
  if (!canViewApprovals(user)) return { status: 403, body: { error: "You cannot see Approvals." } };
  if (!isApprovalsPanel(view)) return { status: 400, body: { error: "Unknown Approvals view." } };
  if (view === "cards") return { status: 200, body: { view, rows: await approvalCards(database, user), now: nowMs } };
  if (view === "vat") {
    if (!can(user, "vat.queue")) return { status: 403, body: { error: "You cannot see the VAT queue." } };
    const { isVatReviewer, vatQueue } = await import("./invoices");
    const [rows, canDecide] = await Promise.all([vatQueue(database), settledAdmin(user) ? isVatReviewer(database, user.id).catch(() => false) : false]);
    return { status: 200, body: { view, rows, canDecide } };
  }
  if (!(await reportTab(database, user))) return { status: 403, body: { error: "Only a funds reviewer sees the monthly report." } };
  const { MONTH, currentMonth, monthlyReport } = await import("./payment-flow-report");
  return { status: 200, body: { view, report: await monthlyReport(database, month && MONTH.test(month) ? month : currentMonth(nowMs)) } };
}
