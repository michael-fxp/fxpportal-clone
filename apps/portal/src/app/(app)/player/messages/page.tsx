import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert } from "@fxp/design-system";
import { PlayerMessagesView } from "@/components/messages";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { playerMessages } from "@/server/messages";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Messages · FUTXPERFORM" };

/**
 * Issue #266: the player's Messages tab: announcements sent to them (read only) above their one thread with the FXP team. Players only; only the session's own thread is read.
 * A player still on the payment gate never reaches it (the layout shows the gate in its place).
 */
export default async function PlayerMessages() {
  const current = await session();
  if (!current || !can(current.user, "player.self")) redirect("/");
  const data = await playerMessages(await db(), current.user.id).catch(() => { console.error(JSON.stringify({ event: "player_messages_page_failed" })); return null; });
  if (!data) return <div className="admin-grid"><h1 className="sr-only">Messages</h1><Alert tone="error">Your messages could not be loaded. Try again.</Alert></div>;
  return <PlayerMessagesView initial={data} />;
}
