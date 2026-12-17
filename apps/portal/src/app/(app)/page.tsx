import { redirect } from "next/navigation";
import { can } from "@/lib/permissions";
import { portalForPage } from "@/server/portal-page";
import { db } from "@/server/db";
import { dashboardRedirect, dashboardSummary } from "@/server/dashboard";
import { envValue } from "@/server/runtime-env";
import { StaffDashboard } from "@/components/staff-dashboard";

/** Dashboard home (issue #381): every figure is live from D1 through `server/dashboard.ts`. Closers land on the Closer Dashboard and players on Home (plans 0026, 0031); partners never get here (the layout sends them to /partner). */
export default async function Dashboard() {
  // Issue #605: a guardian lands on their child's Home (the layout sent one with no usable child to /parent already).
  const portal = await portalForPage(), user = portal.kind === "context" ? portal.context.player : portal.kind === "other" ? portal.user : null;
  if (!user) redirect(portal.kind === "refused" ? "/parent" : "/login");
  const elsewhere = dashboardRedirect(user);
  if (elsewhere) redirect(elsewhere);
  const zone = (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila";
  const summary = await dashboardSummary({ database: await db(), zone }, user);
  // Issue #390: "Onboard player" for whoever may open the Players list (the sidebar's Onboard Player item uses the same action).
  return <StaffDashboard summary={summary} onboard={can(user, "players.list")} />;
}
