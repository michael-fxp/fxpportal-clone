import { redirect } from "next/navigation";
import { CloserPlayers } from "@/components/closer-players";
import { canUseCloserDashboard } from "@/lib/hubs";
import { startingTab } from "@/lib/closers";
import { can } from "@/lib/permissions";
import { appPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";

/** My Players (plans 0031, 0050): the players table with its tabs, for admins and closers. `?tab=` picks the starting tab (anything unknown opens All Players). Other roles go to /forbidden; the API checks every request. */
export default async function MyPlayers({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await appPage();
  if (!canUseCloserDashboard(user.role)) redirect("/forbidden");
  const { tab } = await searchParams;
  return <CloserPlayers initialTab={startingTab(tab)} admin={can(user, "registrations.all")} />;
}
