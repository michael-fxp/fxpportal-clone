import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StaffInboxView } from "@/components/messages";
import { StaffConversationsView } from "@/components/group-messages";
import { canAnnounce, canManageGroups, canUseInbox } from "@/lib/messages";
import { session } from "@/server/auth";
import { messagesV2Enabled } from "@/server/chat";
import { db } from "@/server/db";
import { groupViewer, staffConversations } from "@/server/group-messages";
import { audienceOptions, inbox, listAnnouncements } from "@/server/messages";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Messages · FUTXPERFORM" };

/**
 * Issue #266: the team's inbox of player threads (unread first) and the announcements. Admins and staff; only admins post announcements. Others: the forbidden page.
 * Issue #375 (messages_v2 on): one mixed list of player threads and groups, a New group button for admins, and ?archived=1 for archived groups.
 */
export default async function Messages({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const current = await session();
  if (!canUseInbox(current?.user)) redirect("/forbidden");
  const database = await db(), user = current!.user;
  if (await messagesV2Enabled(database)) {
    const archived = (await searchParams).archived === "1";
    const [conversations, announcements, options] = await Promise.all([staffConversations(database, groupViewer(user)!, { archived }), listAnnouncements(database), canAnnounce(user) ? audienceOptions(database) : null]);
    return <StaffConversationsView initial={conversations} announcements={announcements} options={options} canManage={canManageGroups(user)} archived={archived} />;
  }
  const [threads, announcements, options] = await Promise.all([inbox(database), listAnnouncements(database), canAnnounce(user) ? audienceOptions(database) : null]);
  return <StaffInboxView threads={threads} announcements={announcements} options={options} />;
}
