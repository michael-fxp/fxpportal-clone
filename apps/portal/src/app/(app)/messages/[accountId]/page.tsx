import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { StaffThreadView } from "@/components/messages";
import { canUseInbox } from "@/lib/messages";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { messagesV2Enabled } from "@/server/chat";
import { staffThread } from "@/server/messages";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Messages · FUTXPERFORM" };

/** Issue #266: one player's thread for the team. Admins and staff; an unknown or non-player account is not found. Admins get a link to the player record. */
export default async function MessageThreadPage({ params }: { params: Promise<{ accountId: string }> }) {
  const current = await session();
  // A player has only their own thread (/player/messages): another thread's address is not found for them, as the API answers.
  if (can(current?.user, "player.self")) notFound();
  if (!canUseInbox(current?.user)) redirect("/forbidden");
  const database = await db(), thread = await staffThread(database, (await params).accountId);
  if (!thread) notFound();
  const playerHref = can(current!.user, "players.detail") && thread.player.contactId ? `/players/${encodeURIComponent(thread.player.contactId)}` : null;
  // Issue #375: with messages_v2 on, the thread is live.
  return <StaffThreadView initial={thread} playerHref={playerHref} live={await messagesV2Enabled(database)} />;
}
