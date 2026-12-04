import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { StaffAnnouncementsView } from "@/components/messages";
import { canAnnounce, canUseInbox } from "@/lib/messages";
import { can } from "@/lib/permissions";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { audienceOptions, listAnnouncements } from "@/server/messages";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Announcements · Messages · FUTXPERFORM" };

/** Issue #266: the announcements, for admins and staff; only admins post them. Issue #419: their own pane of the staff inbox (the Announcements row of the list). */
export default async function AnnouncementsPage() {
  const current = await session();
  // A player has only their own Messages pages: this address is not found for them, as /messages/<id> is.
  if (can(current?.user, "player.self")) notFound();
  if (!canUseInbox(current?.user)) redirect("/forbidden");
  const database = await db();
  const [announcements, options] = await Promise.all([listAnnouncements(database), canAnnounce(current!.user) ? audienceOptions(database) : null]);
  return <StaffAnnouncementsView announcements={announcements} options={options} />;
}
