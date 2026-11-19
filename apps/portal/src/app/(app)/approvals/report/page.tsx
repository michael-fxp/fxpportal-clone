import { redirect } from "next/navigation";
import { MONTH } from "@/server/payment-flow-report";

export const dynamic = "force-dynamic";

/** The monthly payment report moved into the Monthly Report tab of /approvals (UI refresh). Old links keep working, with their month; the tab checks the permission. */
export default async function PaymentReportPage({ searchParams }: { searchParams: Promise<{ month?: string | string[] }> }) {
  const asked = (await searchParams).month;
  redirect(`/approvals?tab=report${typeof asked === "string" && MONTH.test(asked) ? `&month=${asked}` : ""}`);
}
