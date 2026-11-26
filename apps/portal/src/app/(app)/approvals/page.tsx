import { redirect } from "next/navigation";
import { CardRequestQueue } from "@/components/card-request-queue";
import { PaymentReportView } from "@/components/payment-report";
import { PlayerApprovalsPage } from "@/components/player-approvals-page";
import { canViewApprovals } from "@/lib/player-approvals";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { PanelTabs } from "@fxp/design-system";
import { cardQueue, isFundsReviewer } from "@/server/payment-flow";
import { MONTH, currentMonth, monthlyReport } from "@/server/payment-flow-report";
import { VatQueue } from "@/components/vat-queue";
import { isVatReviewer, vatQueue } from "@/server/invoices";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/**
 * Approvals, in tabs (UI refresh). Registrations: the approvals queue for admins and closers (read only, their own submissions, plan 0053); only the approver decides.
 * Card requests: the open card requests (plan 0108; a closer sees their own). VAT (issue #176): the Potential VAT offers waiting for the VAT reviewer's tick, for admins, with
 * the count in the tab. Monthly report: for a funds reviewer; `?tab=report&month=YYYY-MM` opens it on a month.
 */
export default async function PlayerApprovals({ searchParams }: { searchParams: Promise<{ tab?: string | string[]; month?: string | string[] }> }) {
  const current = await session();
  if (!current?.user || !canViewApprovals(current.user)) redirect("/forbidden");
  const admin = can(current.user, "registrations.all"), query = await searchParams;
  const database = await db();
  const cards = await cardQueue(database, admin ? undefined : current.user.id).catch(() => []);
  const reviewer = admin && current.user.status === "active" && !current.user.mustChangePassword && await isFundsReviewer(database, current.user.id).catch(() => false);
  const asked = query.month, month = typeof asked === "string" && MONTH.test(asked) ? asked : currentMonth(Date.now());
  const report = reviewer ? await monthlyReport(database, month) : null;
  const vat = can(current.user, "vat.queue") ? await vatQueue(database).catch(() => null) : null;
  const vatDecider = admin && current.user.status === "active" && !current.user.mustChangePassword && await isVatReviewer(database, current.user.id).catch(() => false);
  const table = <PlayerApprovalsPage readOnly={!admin} />;
  if (!report && !cards.length && !admin) return table;
  return (
    <PanelTabs label="Approvals views" id="approvals-views" initial={typeof query.tab === "string" ? query.tab : undefined} panels={[
      { value: "registrations", label: "Registrations", content: table },
      { value: "cards", label: `Card requests (${cards.length})`, content: <CardRequestQueue rows={cards} now={Date.now()} /> },
      ...(vat ? [{ value: "vat", label: `VAT (${vat.length})`, content: <VatQueue rows={vat} canDecide={vatDecider} /> }] : []),
      ...(report ? [{ value: "report", label: "Monthly report", content: <PaymentReportView report={report} /> }] : []),
    ]} />
  );
}
