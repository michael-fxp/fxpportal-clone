import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { GroupThreadView } from "@/components/group-messages";
import { session } from "@/server/auth";
import { messagesV2Enabled } from "@/server/chat";
import { db } from "@/server/db";
import { groupAccess, groupThread, groupViewer } from "@/server/group-messages";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Group · Messages · FUTXPERFORM" };

/** Issue #375: a group the signed-in player is a member of. Any other group, a removed player and messages_v2 off are all not found. */
export default async function PlayerGroupPage({ params }: { params: Promise<{ groupId: string }> }) {
  const current = await session();
  if (!current || !can(current.user, "player.self")) redirect("/");
  const database = await db();
  if (!await messagesV2Enabled(database)) notFound();
  const viewer = groupViewer(current.user);
  const access = viewer ? await groupAccess(database, (await params).groupId, viewer) : null;
  if (!viewer || !access) notFound();
  return <GroupThreadView initial={await groupThread(database, access, viewer)} side="player" />;
}
