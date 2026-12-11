"use client";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useRouter } from "@/lib/router";
import { AppShell, Icon, Navbar, SearchField, SidebarNav, SidebarToggle, SidebarUser, StatusBadge, ToastProvider } from "@fxp/design-system";
import type { ShellLink, SidebarGroupData } from "@fxp/design-system";
import { breadcrumbsFor, findDestination, searchPages } from "@/lib/nav";
import { CrumbTitleContext } from "./crumb-title";
import { NotificationsBell } from "./notifications";
import { PlayerSidebarSteps, SidebarStepsContext } from "./player-sidebar-steps";
import type { WizardStep } from "@/lib/player-wizard";
import { FootageDraftOwner, clearFootageDraft } from "@/lib/footage-draft";
import { activityTime } from "@/lib/activity-log";
import { withMessagesBadge } from "@/lib/inbox-live";
import { useInboxUnread } from "./inbox-live";
import { NavLink } from "./nav-link";

/** The staff Messages item (issue #533: its badge follows the shared inbox socket). */
const MESSAGES_HREF = "/messages";
const badgeOf = (groups: readonly SidebarGroupData[], href: string) => { const badge = groups.flatMap(group => group.items).find(item => item.href === href)?.badge; return typeof badge === "number" ? badge : 0; };

/** The sidebar's brand text: the wordmark in capitals for every role (issue #143; UI refresh). */
export const SHELL_BRAND = "FUTXPERFORM";

/**
 * Sidebar frame for every signed-in page. The server layout supplies the user and navigation, and whether the account has notifications (`notifications.view`: issue #89, closers since issue #466).
 * `steps`: a player's wizard steps, shown at the top of the sidebar above the navigation (issue #143).
 * `ghlSyncUntil`: staging with GHL sync on (issue #329): a tag in the top bar, on every page, until that moment.
 * The top bar names the page with the breadcrumbs only; the bold page title of issue #390 is removed.
 * Issue #533: the Messages badge follows the page's shared inbox socket (`InboxLiveProvider` in the layout) without a server refresh, and no shell link prefetches.
 * Issue #398: partners get this shell too (the partner layout), with their own groups (`partnerNav`), the brand linking to /partner and no notifications bell (`bell`).
 */
export function PortalShell({ user, groups: serverGroups, defaultCollapsed, notifications = false, bell = true, steps, ghlSyncUntil, children }: { ghlSyncUntil?: string; /** False: no bell at all (partners, issue #398). */ bell?: boolean; user: { name: string; email?: string; role: string; badges?: string[]; /** The role key (admin, staff, closer); `role` is the label shown in the sidebar. */ key: string; /** Staff hubs: an editor-only staff member's breadcrumbs start at the Editor's Task Board (portal 0.147.1). */ hubs?: readonly string[] }; groups: SidebarGroupData[]; defaultCollapsed: boolean; notifications?: boolean; steps?: readonly WizardStep[]; children: ReactNode }) {
  const unread = useInboxUnread(badgeOf(serverGroups, MESSAGES_HREF));
  const groups = useMemo(() => withMessagesBadge(serverGroups, MESSAGES_HREF, unread), [serverGroups, unread]);
  const pathname = usePathname(), router = useRouter(), [jump, setJump] = useState(""), [missed, setMissed] = useState(false), [crumbTitle, setCrumbTitle] = useState("");
  async function signOut() {
    clearFootageDraft();
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    location.assign("/login");
  }
  function go(value: string) {
    const target = findDestination(groups, value);
    setMissed(!target);
    if (target?.href) { setJump(""); router.push(target.href); }
  }
  return (
    <ToastProvider>
      <AppShell brand={SHELL_BRAND} brandHref={user.key === "player" ? "/player/home" : user.key === "partner" ? "/partner" : "/"} pathname={pathname} Link={NavLink as ShellLink} defaultCollapsed={defaultCollapsed} inset={user.key === "player"}
        navbar={<Navbar start={<SidebarToggle />} breadcrumbs={breadcrumbsFor(pathname, user.key, crumbTitle, user.hubs)}
          search={<SearchField className="navbar__search" collapsible value={jump} onChange={value => { setJump(value); setMissed(false); }} onSubmit={go} placeholder="Go to page" label="Go to page" invalid={missed}
            results={searchPages(groups, jump)} onSelectResult={href => { setJump(""); router.push(href); }} emptyText="No page matches" />}
          actions={<>{ghlSyncUntil && <NavLink href="/settings" className="ghl-sync-tag" title={`Staging writes reach GHL until ${activityTime(ghlSyncUntil)}`}><StatusBadge tone="warning" icon="refresh">GHL sync on</StatusBadge></NavLink>}{!bell ? null : notifications ? <NotificationsBell /> : <button type="button" className="app-icon-button" disabled aria-label="Notifications (none yet)" title="No notifications yet"><Icon name="bell" /></button>}</>} />}
        sidebar={<>{steps && <PlayerSidebarSteps steps={steps} />}<SidebarNav groups={groups} /></>}
        sidebarFooter={<SidebarUser name={user.name} email={user.email} role={user.role} badges={user.badges} menu={[{ label: "Sign out", tone: "danger", onSelect: () => void signOut() }]} />}>
        <CrumbTitleContext.Provider value={setCrumbTitle}><SidebarStepsContext.Provider value={steps}><FootageDraftOwner.Provider value={user.email ?? ""}>{children}</FootageDraftOwner.Provider></SidebarStepsContext.Provider></CrumbTitleContext.Provider>
      </AppShell>
    </ToastProvider>
  );
}
