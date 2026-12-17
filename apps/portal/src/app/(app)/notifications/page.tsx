import { redirect } from "next/navigation";
import { NotificationsPage } from "@/components/notifications";
import { portalForPage } from "@/server/portal-page";
import { canUseNotifications } from "@/server/notifications";

export const dynamic = "force-dynamic";

/** In-app notifications (issue #89), for signed-in accounts with `notifications.view` (closers since issue #466). The API reads only the session's own rows. */
export default async function Notifications() {
  // Issue #605: for a guardian these are the child's notices (without the player-only ones).
  const portal = await portalForPage(), user = portal.kind === "context" ? portal.context.player : portal.kind === "other" ? portal.user : null;
  if (!user || !canUseNotifications(user)) redirect("/forbidden");
  return <NotificationsPage />;
}
