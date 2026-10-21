"use client";
import { useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AppShell, Icon, Navbar, NavbarSearch, SidebarNav, SidebarSearch, SidebarToggle, SidebarUser } from "@fxp/design-system";
import type { ShellLink, SidebarGroupData } from "@fxp/design-system";
import { breadcrumbsFor, findDestination } from "@/lib/nav";

/** Sidebar frame for every signed-in page. The server layout supplies the user and navigation. */
export function PortalShell({ user, groups, defaultCollapsed, children }: { user: { name: string; role: string }; groups: SidebarGroupData[]; defaultCollapsed: boolean; children: ReactNode }) {
  const pathname = usePathname(), router = useRouter(), [query, setQuery] = useState(""), [jump, setJump] = useState(""), [missed, setMissed] = useState(false);
  async function signOut() {
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    location.assign("/login");
  }
  function go(value: string) {
    const target = findDestination(groups, value);
    setMissed(!target);
    if (target?.href) { setJump(""); router.push(target.href); }
  }
  return (
    <AppShell brand="FUTXPERFORM" pathname={pathname} Link={Link as ShellLink} defaultCollapsed={defaultCollapsed}
      navbar={<Navbar start={<SidebarToggle />} breadcrumbs={breadcrumbsFor(pathname)}
        search={<NavbarSearch value={jump} onChange={value => { setJump(value); setMissed(false); }} onSubmit={go} placeholder="Go to page" label="Go to page" invalid={missed} />}
        actions={<button type="button" className="app-icon-button" disabled aria-label="Notifications (none yet)" title="No notifications yet"><Icon name="bell" /></button>} />}
      sidebar={<>
        <SidebarUser name={user.name} role={user.role} menu={[{ label: "Workspaces", onSelect: () => router.push("/workspaces") }, { label: "Sign out", tone: "danger", onSelect: () => void signOut() }]} />
        <SidebarSearch value={query} onChange={setQuery} />
        <SidebarNav groups={groups} query={query} />
      </>}>
      {children}
    </AppShell>
  );
}
