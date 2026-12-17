import { redirect } from "next/navigation";
import { NotificationsPage } from "@/components/notifications";
import { canUseNotifications } from "@/server/notifications";
import { appPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";

/** In-app notifications (issue #89), for signed-in accounts with `notifications.view` (closers since issue #466). The API reads only the session's own rows. */
export default async function Notifications() {
  // Issue #605: for a guardian these are the child's notices (without the player-only ones).
  const user = await appPage();
  if (!canUseNotifications(user)) redirect("/forbidden");
  return <NotificationsPage />;
}
