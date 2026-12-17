import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert } from "@fxp/design-system";
import { PlayerMessagesView } from "@/components/messages";
import { PlayerConversationsView } from "@/components/group-messages";
import { playerForPage } from "@/server/portal-page";
import { messagesV2Enabled } from "@/server/chat";
import { db } from "@/server/db";
import { groupViewer, playerConversations } from "@/server/group-messages";
import { playerMessages } from "@/server/messages";
import { guardianOf } from "@/lib/portal-context";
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
  const { player, guardian } = await playerForPage();
  const database = await db(), live = await messagesV2Enabled(database);
  // Issue #605: a guardian has the one 1:1 thread with the team; the group chats stay with the player (`PLAYER_ONLY_SURFACES`), so with messages_v2 on the list is replaced by that thread.
  if (guardian && live) redirect("/player/messages/team");
  const failed = () => { console.error(JSON.stringify({ event: "player_messages_page_failed" })); return null; };
  const data = await playerMessages(database, player.id, { groups: live, guardianId: guardianOf(player) }).catch(failed);
  const conversations = live && data ? await playerConversations(database, groupViewer(player)!).catch(failed) : null;
  if (!data || (live && !conversations)) return <div className="admin-grid"><h1 className="sr-only">Messages</h1><Alert tone="error">Your messages could not be loaded. Try again.</Alert></div>;
  return conversations ? <PlayerConversationsView initial={conversations} data={data} /> : <PlayerMessagesView initial={data} />;
}
