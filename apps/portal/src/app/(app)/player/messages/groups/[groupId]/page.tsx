import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GroupThreadView } from "@/components/group-messages";
import { playerForPage } from "@/server/portal-page";
import { messagesV2Enabled } from "@/server/chat";
import { db } from "@/server/db";
import { groupAccess, groupThread, groupViewer } from "@/server/group-messages";
import { pageHeld } from "@/server/app-gate";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Group · Messages · FUTXPERFORM" };

/** Issue #375: a group the signed-in player is a member of. Any other group, a removed player and messages_v2 off are all not found. */
export default async function PlayerGroupPage({ params }: { params: Promise<{ groupId: string }> }) {
  // The `(app)` gates first; while a gate holds the pages (the layout shows it) this page renders nothing.
  if (await pageHeld()) return null;
  // Issue #605: group chats stay with the player: a guardian gets the not-found page.
  const { player } = await playerForPage({ surface: "groupChats" });
  const database = await db();
  if (!await messagesV2Enabled(database)) notFound();
  const viewer = groupViewer(player);
  const access = viewer ? await groupAccess(database, (await params).groupId, viewer) : null;
  if (!viewer || !access) notFound();
  return <GroupThreadView initial={await groupThread(database, access, viewer)} side="player" />;
}
