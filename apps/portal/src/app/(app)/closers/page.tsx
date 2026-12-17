import { redirect } from "next/navigation";
import { CloserDashboard } from "@/components/closer-dashboard";
import { canUseCloserDashboard } from "@/lib/hubs";
import { appPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";

/** Closer Dashboard (plans 0031, 0050): counts and recent registrations, for admins and closers. Other roles go to /forbidden; the API checks every request. */
export default async function Closers() {
  const user = await appPage();
  if (!canUseCloserDashboard(user.role)) redirect("/forbidden");
  return <CloserDashboard />;
}
