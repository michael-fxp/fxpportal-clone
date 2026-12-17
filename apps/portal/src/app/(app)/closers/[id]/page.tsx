import { redirect } from "next/navigation";
import { CloserPlayerView } from "@/components/closer-player-view";
import { canUseCloserDashboard } from "@/lib/hubs";
import { appPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";

/** One player's summary for the closer who submitted it (or any admin). */
export default async function CloserPlayer({ params }: { params: Promise<{ id: string }> }) {
  const user = await appPage();
  if (!canUseCloserDashboard(user.role)) redirect("/forbidden");
  return <CloserPlayerView id={(await params).id} />;
}
