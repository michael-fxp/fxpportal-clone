import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PortalShell } from "@/components/portal-shell";
import { roleLabels } from "@/lib/hubs";
import type { Role } from "@/lib/hubs";
import { buildNav } from "@/lib/nav";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/** Signed-in frame: sidebar navigation for every page in this group. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (!current?.user || current.user.status === "disabled") redirect("/login");
  if (current.user.mustChangePassword) redirect("/change-password");
  const { user } = current, collapsed = (await cookies()).get("fxp_sidebar")?.value === "1";
  return <PortalShell user={{ name: user.name, role: roleLabels[user.role as Role] ?? user.role }} groups={buildNav(user)} defaultCollapsed={collapsed}>{children}</PortalShell>;
}
