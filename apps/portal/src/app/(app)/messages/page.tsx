import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StaffInboxView } from "@/components/messages";
import { canAnnounce, canUseInbox } from "@/lib/messages";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { audienceOptions, inbox, listAnnouncements } from "@/server/messages";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Messages · FUTXPERFORM" };

/** Issue #266: the team's inbox of player threads (unread first) and the announcements. Admins and staff; only admins post announcements. Others: the forbidden page. */
export default async function Messages() {
  const current = await session();
  if (!canUseInbox(current?.user)) redirect("/forbidden");
  const database = await db();
  const [threads, announcements, options] = await Promise.all([inbox(database), listAnnouncements(database), canAnnounce(current!.user) ? audienceOptions(database) : null]);
  return <StaffInboxView threads={threads} announcements={announcements} options={options} />;
}
