import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert } from "@fxp/design-system";
import { PlayerMessagesView } from "@/components/messages";
import { PlayerConversationsView } from "@/components/group-messages";
import { session } from "@/server/auth";
import { messagesV2Enabled } from "@/server/chat";
import { db } from "@/server/db";
import { groupViewer, playerConversations } from "@/server/group-messages";
import { playerMessages } from "@/server/messages";
import { can } from "@/lib/permissions";
import { pageHeld } from "@/server/app-gate";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Messages · FUTXPERFORM" };

/**
 * Issue #266: the player's Messages tab: announcements sent to them (read only) above their one thread with the FXP team. Players only; only the session's own thread is read.
 * A player still on the payment gate never reaches it (the layout shows the gate in its place).
 * Issue #375 (messages_v2 on): the announcements above one list of their thread with the FXP team and their groups; each opens on its own page.
 */
export default async function PlayerMessages() {
  // Issue #537 (PRD #535, decision 11): while a gate holds the pages the layout shows the gate, not this page, and Next.js still renders it into the payload: read nothing.
  if (await pageHeld()) return null;
  const current = await session();
  if (!current || !can(current.user, "player.self")) redirect("/");
  const database = await db(), live = await messagesV2Enabled(database);
  const failed = () => { console.error(JSON.stringify({ event: "player_messages_page_failed" })); return null; };
  const data = await playerMessages(database, current.user.id, { groups: live }).catch(failed);
  const conversations = live && data ? await playerConversations(database, groupViewer(current.user)!).catch(failed) : null;
  if (!data || (live && !conversations)) return <div className="admin-grid"><h1 className="sr-only">Messages</h1><Alert tone="error">Your messages could not be loaded. Try again.</Alert></div>;
  return conversations ? <PlayerConversationsView initial={conversations} data={data} /> : <PlayerMessagesView initial={data} />;
}
