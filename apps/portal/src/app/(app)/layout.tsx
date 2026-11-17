import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PortalShell } from "@/components/portal-shell";
import { roleLabels } from "@/lib/hubs";
import type { Role } from "@/lib/hubs";
import { canDecide, canView } from "@/lib/player-approvals";
import { buildNav } from "@/lib/nav";
import { playerWizardSteps } from "@/lib/player-wizard";
import { ownPlayerPage } from "@/server/own-player-page";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { canUseNotifications } from "@/server/notifications";
import { pendingApprovalCount } from "@/server/player-approvals";

export const dynamic = "force-dynamic";

/** Signed-in frame: sidebar navigation for every page in this group. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (!current?.user || current.user.status === "disabled") redirect("/login");
  if (current.user.mustChangePassword) redirect("/change-password");
  const { user } = current, collapsed = (await cookies()).get("fxp_sidebar")?.value === "1";
  // The approvals badge is the admins' work queue: it is not counted for closers, who can open the queue read only (plan 0053).
  const pendingApprovals = canView(user) ? await pendingApprovalCount(await db()) : undefined;
  // A player's wizard steps go at the top of the sidebar (issue #143). The record read is cached, so Home and My profile do not read it twice.
  const steps = user.role === "player" ? playerWizardSteps((await ownPlayerPage()).detail) : undefined;
  return <PortalShell user={{ name: user.name, email: user.email, role: roleLabels[user.role as Role] ?? user.role, key: user.role, badges: canDecide(user) ? ["Approver"] : [] }} groups={buildNav(user, { pendingApprovals })} defaultCollapsed={collapsed} notifications={canUseNotifications(user)} steps={steps}>{children}</PortalShell>;
}
