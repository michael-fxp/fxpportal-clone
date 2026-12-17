import type { ReactNode } from "react";
import { StaffMessagesShell } from "@/components/staff-inbox";
import { directConversation } from "@/lib/inbox-rows";
import { canManageGroups, canUseInbox } from "@/lib/messages";
import { can } from "@/lib/permissions";
import { messagesV2Enabled } from "@/server/chat";
import { db } from "@/server/db";
import { groupViewer, staffConversations } from "@/server/group-messages";
import { inbox, latestAnnouncement } from "@/server/messages";
import { appPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";

/**
 * Issue #419: the team's Messages pages share one two-pane frame: the conversation list beside the open conversation (/messages, /messages/<player>,
 * /messages/groups/<group>, /messages/announcements). Anyone without the inbox (a player, a closer) gets the page alone, which answers forbidden or not found as before (#266).
 * With messages_v2 on, the list holds the groups too; the archived groups load in the browser when ?archived=1 opens (a layout does not see the query).
 * Issue #540 (PRD #535): only the session, the role and the messages_v2 switch run before the frame paints. The conversations and the newest announcement stream in (the
 * shell shows a placeholder shaped like the list); a failed read shows an empty list, and the 30-second reload fills it.
 */
export default async function MessagesLayout({ children }: { children: ReactNode }) {
  // The `(app)` gates first, before the inbox reads (signed out, a parent, a partner, a password to change).
  const user = await appPage();
  if (!canUseInbox(user) || can(user, "player.self")) return children;
  const database = await db(), live = await messagesV2Enabled(database), viewer = groupViewer(user)!;
  const failed = (event: string) => () => { console.error(JSON.stringify({ event })); return null; };
  const initial = (live ? staffConversations(database, viewer) : inbox(database).then(rows => rows.map(directConversation))).catch(() => (failed("messages_list_failed")(), []));
  const latest = latestAnnouncement(database).catch(failed("messages_latest_failed"));
  return <StaffMessagesShell initial={initial} live={live} canManage={live && canManageGroups(user)} latest={latest}>{children}</StaffMessagesShell>;
}
