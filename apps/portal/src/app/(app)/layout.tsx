import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PortalShell } from "@/components/portal-shell";
import { roleLabels } from "@/lib/hubs";
import type { Role } from "@/lib/hubs";
import { canDecide, canView } from "@/lib/player-approvals";
import { buildNav } from "@/lib/nav";
import { ownPlayerSteps } from "@/server/own-player-page";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { canUseNotifications } from "@/server/notifications";
import { pendingApprovalCount } from "@/server/player-approvals";
import { playerRedirect } from "@/server/payment-flow";

export const dynamic = "force-dynamic";

/** Signed-in frame: sidebar navigation for every page in this group. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (!current?.user || current.user.status === "disabled") redirect("/login");
  if (current.user.mustChangePassword) redirect("/change-password");
  // Plan 0108: a new-flow player who has not accepted the terms, or who has not paid, can open only the payment screen (outside this layout). Every page here redirects them.
  const gate = await playerRedirect(await db(), current.user);
  if (gate) redirect(gate);
  const { user } = current, collapsed = (await cookies()).get("fxp_sidebar")?.value === "1";
  // The approvals badge is the admins' work queue: it is not counted for closers, who can open the queue read only (plan 0053).
  const pendingApprovals = canView(user) ? await pendingApprovalCount(await db()) : undefined;
  // A player's wizard steps go at the top of the sidebar (issue #143): the same gate and statuses as Home (`getOwnPlayerSteps`); D1 contact copy first, GHL only without a copy. A shared layout is not re-rendered on in-app navigation,
  // so Home compares its own fresh steps with these and refreshes when they differ (PlayerWizard).
  const steps = user.role === "player" ? await ownPlayerSteps() : undefined;
  return <PortalShell user={{ name: user.name, email: user.email, role: roleLabels[user.role as Role] ?? user.role, key: user.role, badges: canDecide(user) ? ["Approver"] : [] }} groups={buildNav(user, { pendingApprovals })} defaultCollapsed={collapsed} notifications={canUseNotifications(user)} steps={steps}>{children}</PortalShell>;
}
