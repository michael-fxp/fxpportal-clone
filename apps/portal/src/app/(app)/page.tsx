import { redirect } from "next/navigation";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { dashboardRedirect, dashboardSummary } from "@/server/dashboard";
import { envValue } from "@/server/runtime-env";
import { StaffDashboard } from "@/components/staff-dashboard";

/** Dashboard home (issue #381): every figure is live from D1 through `server/dashboard.ts`. Closers land on the Closer Dashboard and players on Home (plans 0026, 0031); partners never get here (the layout sends them to /partner). */
export default async function Dashboard() {
  const current = await session(), user = current!.user;
  const elsewhere = dashboardRedirect(user);
  if (elsewhere) redirect(elsewhere);
  const zone = (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila";
  const summary = await dashboardSummary({ database: await db(), zone }, user);
  return <StaffDashboard summary={summary} />;
}
