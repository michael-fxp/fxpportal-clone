import type { ReactNode } from "react";
import { partnerNav } from "@/lib/nav";
import { PortalShell } from "./portal-shell";

/**
 * Issue #398: the partner portal's frame, the staff shell (sidebar, top bar with the page title and breadcrumbs, the account menu with Sign out) with the partner's own
 * groups only (`partnerNav`: My players, Opportunities, Settings). No notifications bell, no player steps, no GHL sync tag. The brand links to /partner.
 */
export function PartnerShell({ name, email, collapsed, children }: { name: string; email: string; collapsed: boolean; children: ReactNode }) {
  return <PortalShell user={{ name, email, role: "Partner", key: "partner" }} groups={partnerNav()} defaultCollapsed={collapsed} bell={false}>{children}</PortalShell>;
}
