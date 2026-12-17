import { redirect } from "next/navigation";
import { PaymentTasksBoard } from "@/components/payment-tasks-board";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { canWithSettings } from "@/server/permissions";
import { listPaymentTasks } from "@/server/payment-tasks";
import { readTolerance } from "@/server/payment-flow";
import { euro } from "@/lib/payment-plan";
import { airwallexWebLinks } from "@/server/payment-flow-runtime";

export const dynamic = "force-dynamic";

/**
 * Issue #344: Payment tasks, the payments the portal could not finish by itself, for funds reviewers (the funds approver sees the approver-only buttons). Open tasks first, oldest
 * on top; the latest done ones under them. Every action is checked again on the server.
 */
export default async function PaymentTasksPage() {
  const user = (await session())?.user, database = await db();
  if (!user || user.status !== "active" || !(await canWithSettings(database, user, "funds.review"))) redirect("/forbidden");
  const [open, done, approver, tolerance, airwallex] = await Promise.all([listPaymentTasks(database, "open"), listPaymentTasks(database, "done", 30), canWithSettings(database, user, "funds.approve"), readTolerance(database), airwallexWebLinks()]);
  return <PaymentTasksBoard initial={{ open, done }} approver={approver} tolerance={`${tolerance.short_payment_tolerance_percent}% of the amount due, up to ${euro(tolerance.short_payment_tolerance_cap_minor)}`} airwallex={airwallex} />;
}
