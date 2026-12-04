import type { ReactNode } from "react";
import { StaffMessagesShell } from "@/components/staff-inbox";
import { directConversation } from "@/lib/inbox-rows";
import { canManageGroups, canUseInbox } from "@/lib/messages";
import { can } from "@/lib/permissions";
import { session } from "@/server/auth";
import { messagesV2Enabled } from "@/server/chat";
import { db } from "@/server/db";
import { groupViewer, staffConversations } from "@/server/group-messages";
import { inbox, latestAnnouncement } from "@/server/messages";

export const dynamic = "force-dynamic";

/**
 * Issue #419: the team's Messages pages share one two-pane frame: the conversation list beside the open conversation (/messages, /messages/<player>,
 * /messages/groups/<group>, /messages/announcements). Anyone without the inbox (a player, a closer) gets the page alone, which answers forbidden or not found as before (#266).
 * With messages_v2 on, the list holds the groups too, and the archived groups are loaded for ?archived=1 (a layout does not see the query).
 */
export default async function MessagesLayout({ children }: { children: ReactNode }) {
  const current = await session();
  if (!canUseInbox(current?.user) || can(current?.user, "player.self")) return children;
  const database = await db(), user = current!.user, live = await messagesV2Enabled(database), viewer = groupViewer(user)!;
  const [initial, archived, latest] = await Promise.all([
    live ? staffConversations(database, viewer) : inbox(database).then(rows => rows.map(directConversation)),
    live ? staffConversations(database, viewer, { archived: true }) : Promise.resolve([]),
    latestAnnouncement(database),
  ]);
  return <StaffMessagesShell initial={initial} archivedInitial={archived} live={live} canManage={live && canManageGroups(user)} latest={latest}>{children}</StaffMessagesShell>;
}
