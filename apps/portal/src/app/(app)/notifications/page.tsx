import { redirect } from "next/navigation";
import { NotificationsPage } from "@/components/notifications";
import { session } from "@/server/auth";
import { canUseNotifications } from "@/server/notifications";

export const dynamic = "force-dynamic";

/** In-app notifications (issue #89), for signed-in accounts with `notifications.view` (closers since issue #466). The API reads only the session's own rows. */
export default async function Notifications() {
  const current = await session();
  if (!current?.user || !canUseNotifications(current.user)) redirect("/forbidden");
  return <NotificationsPage />;
}
