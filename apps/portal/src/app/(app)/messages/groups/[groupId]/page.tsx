import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { GroupThreadView } from "@/components/group-messages";
import { canAnnounce, canManageGroups, canUseInbox } from "@/lib/messages";
import { can } from "@/lib/permissions";
import { messagesV2Enabled } from "@/server/chat";
import { db } from "@/server/db";
import { groupAccess, groupMembers, groupThread, groupViewer } from "@/server/group-messages";
import { audienceOptions } from "@/server/messages";
import { appPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Messages · FUTXPERFORM" };

/** Issue #375: one group for the team (admins and staff), with its members; admins rename, archive, add and remove. Not found with messages_v2 off or for an unknown group. */
export default async function StaffGroupPage({ params }: { params: Promise<{ groupId: string }> }) {
  const user = await appPage();
  if (can(user, "player.self")) notFound();
  if (!canUseInbox(user)) redirect("/forbidden");
  const database = await db();
  if (!await messagesV2Enabled(database)) notFound();
  const viewer = groupViewer(user)!, groupId = (await params).groupId, access = await groupAccess(database, groupId, viewer);
  if (!access) notFound();
  const manage = canManageGroups(user);
  const [thread, members, options] = await Promise.all([groupThread(database, access, viewer), groupMembers(database, groupId), manage && canAnnounce(user) ? audienceOptions(database) : null]);
  return <GroupThreadView initial={thread} side="staff" members={members} canManage={manage} options={options} />;
}
