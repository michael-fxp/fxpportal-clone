"use client";
import { useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AppShell, Icon, SidebarNav, SidebarSearch, SidebarUser } from "@fxp/design-system";
import type { ShellLink, SidebarGroupData } from "@fxp/design-system";

/** Sidebar frame for every signed-in page. The server layout supplies the user and navigation. */
export function PortalShell({ user, groups, defaultCollapsed, children }: { user: { name: string; role: string }; groups: SidebarGroupData[]; defaultCollapsed: boolean; children: ReactNode }) {
  const pathname = usePathname(), router = useRouter(), [query, setQuery] = useState("");
  async function signOut() {
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    location.assign("/login");
  }
  return (
    <AppShell brand="FUTXPERFORM" pathname={pathname} Link={Link as ShellLink} defaultCollapsed={defaultCollapsed}
      topbarActions={<button type="button" className="app-icon-button" disabled aria-label="Notifications (none yet)" title="No notifications yet"><Icon name="bell" /></button>}
      sidebar={<>
        <SidebarUser name={user.name} role={user.role} menu={[{ label: "Workspaces", onSelect: () => router.push("/workspaces") }, { label: "Sign out", tone: "danger", onSelect: () => void signOut() }]} />
        <SidebarSearch value={query} onChange={setQuery} />
        <SidebarNav groups={groups} query={query} />
      </>}>
      {children}
    </AppShell>
  );
}
