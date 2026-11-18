import { redirect } from "next/navigation";
import { PaymentReportView } from "@/components/payment-report";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { isFundsReviewer } from "@/server/payment-flow";
import { MONTH, currentMonth, monthlyReport } from "@/server/payment-flow-report";

export const dynamic = "force-dynamic";

/** The monthly payment report (plan 0108, phase 3, criterion 19) at /approvals/report?month=YYYY-MM, for funds reviewers (Head of Ops, Lore). */
export default async function PaymentReportPage({ searchParams }: { searchParams: Promise<{ month?: string | string[] }> }) {
  const current = await session();
  if (!current?.user || current.user.status !== "active" || current.user.role !== "admin" || current.user.mustChangePassword) redirect("/forbidden");
  const database = await db();
  if (!(await isFundsReviewer(database, current.user.id))) redirect("/forbidden");
  const asked = (await searchParams).month, month = typeof asked === "string" && MONTH.test(asked) ? asked : currentMonth(Date.now());
  return <PaymentReportView report={await monthlyReport(database, month)} />;
}
