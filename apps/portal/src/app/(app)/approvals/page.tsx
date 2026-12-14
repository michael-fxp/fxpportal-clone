import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ApprovalsPanel } from "@/components/approvals-panel";
import { PlayerApprovalsPage } from "@/components/player-approvals-page";
import { COUNT_PLACEHOLDER, CardCount, VatCount } from "@/components/staff-page-sections";
import { canViewApprovals } from "@/lib/player-approvals";
import { session } from "@/server/auth";
import { approvalCards, reportTab } from "@/server/approvals-panels";
import { db } from "@/server/db";
import { PanelTabs } from "@fxp/design-system";
import { MONTH } from "@/server/payment-flow-report";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/**
 * Approvals, in tabs (UI refresh). Registrations: the approvals queue for admins and closers (read only, their own submissions, plan 0053); only the approver decides.
 * Card requests: the open card requests (plan 0108; a closer sees their own). VAT (issue #176): the Potential VAT offers waiting for the VAT reviewer's tick, for admins, with
 * the count in the tab. Monthly report: for a funds reviewer; `?tab=report&month=YYYY-MM` opens it on a month.
 * Issue #540 (PRD #535): only the reads that decide which tabs show run before the page, side by side: the funds reviewer check (Monthly report) for an admin, a closer's own
 * card requests (a closer without any sees the table alone). The tab counts stream in pills that hold their place, and the Card requests, VAT and Monthly report tabs read
 * their data when they first open (`ApprovalsPanel`, `PanelTabs lazy`).
 */
export default async function PlayerApprovals({ searchParams }: { searchParams: Promise<{ tab?: string | string[]; month?: string | string[] }> }) {
  const current = await session();
  if (!current?.user || !canViewApprovals(current.user)) redirect("/forbidden");
  const user = current.user, admin = can(user, "registrations.all");
  const [query, database] = await Promise.all([searchParams, db()]);
  const [report, ownCards] = await Promise.all([
    reportTab(database, user),
    admin ? null : approvalCards(database, user).then(rows => rows.length).catch(() => 0),
  ]);
  const table = <PlayerApprovalsPage readOnly={!admin} />;
  if (!report && !admin && !ownCards) return table;
  const asked = query.month, month = typeof asked === "string" && MONTH.test(asked) ? asked : undefined;
  return (
    <PanelTabs label="Approvals views" id="approvals-views" lazy initial={typeof query.tab === "string" ? query.tab : undefined} panels={[
      { value: "registrations", label: "Registrations", content: table },
      { value: "cards", label: "Card requests", content: <ApprovalsPanel view="cards" />, ...(ownCards === null ? { countSlot: <Suspense fallback={COUNT_PLACEHOLDER}><CardCount /></Suspense> } : { count: ownCards }) },
      ...(can(user, "vat.queue") ? [{ value: "vat", label: "VAT", content: <ApprovalsPanel view="vat" />, countSlot: <Suspense fallback={COUNT_PLACEHOLDER}><VatCount /></Suspense> }] : []),
      ...(report ? [{ value: "report", label: "Monthly report", content: <ApprovalsPanel view="report" month={month} /> }] : []),
    ]} />
  );
}
