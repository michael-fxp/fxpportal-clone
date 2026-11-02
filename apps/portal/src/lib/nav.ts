import type { Crumb, SidebarGroupData, SidebarItemData } from "@fxp/design-system";
import { CLOSER_DASHBOARD_ROLES, ROLES } from "./hubs";
import type { HubKey, Role } from "./hubs";

type NavSpec = SidebarItemData & { hub?: HubKey; adminOnly?: boolean; /** Roles that see the item. Closers see only items that list them. */ roles?: readonly Role[]; /** Counts supplied by the layout, shown as the item's badge when above zero. */ count?: "pendingApprovals" };
type GroupSpec = { title?: string; adminOnly?: boolean; /** Hidden from admins (closers only). */ hideForAdmin?: boolean; items: NavSpec[] };

const soon = { disabled: true, hint: "Soon" } as const;

/**
 * Sidebar navigation. Items bound to a hub show only for staff with that hub; admins see everything.
 * Approved Players (the page at /approved-players) and Partners are admin-only (they are no longer hubs). The hub mapping of Assets and Requests is provisional until those pages exist.
 * The Closers group (its Dashboard, Onboard Player, My Players and Player Approvals, plans 0051 and 0053) is for closers only: admins do not see the group, and get Player Approvals as a top-level item under Dashboard instead. Settings is for everyone.
 * Closers see only what lists the closer role. Player Approvals lists it (read only, their own submissions) but staff do not see it, and its pending badge is the admins' work queue: a closer never gets the count.
 */
const GROUPS: GroupSpec[] = [
  { items: [
    { label: "Dashboard", icon: "dashboard", href: "/" },
    { label: "Player Approvals", icon: "check-circle", href: "/player-approvals", adminOnly: true, count: "pendingApprovals" },
  ] },
  { title: "Closers", hideForAdmin: true, items: [
    { label: "Dashboard", icon: "briefcase", href: "/closers", roles: CLOSER_DASHBOARD_ROLES },
    { label: "Onboard Player", icon: "user-plus", href: "/closers/onboarding", roles: CLOSER_DASHBOARD_ROLES },
    { label: "My Players", icon: "players", href: "/closers/players", roles: CLOSER_DASHBOARD_ROLES },
    { label: "Player Approvals", icon: "check-circle", href: "/player-approvals", roles: CLOSER_DASHBOARD_ROLES, count: "pendingApprovals" },
  ] },
  { items: [
    { label: "Approved Players", icon: "players", href: "/approved-players", adminOnly: true },
    { label: "Assets", icon: "assets", hub: "creatives", ...soon },
    { label: "Requests", icon: "requests", adminOnly: true, ...soon },
    { label: "Partners", icon: "partners", adminOnly: true, ...soon },
    { label: "Messages", icon: "messages", ...soon },
  ] },
  { title: "Administration", adminOnly: true, items: [{ label: "Users", icon: "users", href: "/users", adminOnly: true }] },
  { items: [
    { label: "Workspaces", icon: "workspaces", href: "/workspaces" },
    { label: "Settings", icon: "settings", href: "/settings", roles: ROLES },
  ] },
];

/** Admins see everything. A closer sees only items that list the closer role. Staff see items with no role list, unless admin-only or outside their hubs. */
function visible(item: NavSpec, user: { role: string; hubs: readonly string[] }) {
  if (user.role === "admin") return true;
  if (item.roles) return (item.roles as readonly string[]).includes(user.role);
  return user.role === "staff" && !item.adminOnly && (!item.hub || user.hubs.includes(item.hub));
}

export function buildNav(user: { role: string; hubs: readonly string[] }, counts: Partial<Record<"pendingApprovals", number | null>> = {}): SidebarGroupData[] {
  const admin = user.role === "admin";
  return GROUPS
    .filter(group => admin ? !group.hideForAdmin : !group.adminOnly)
    .map(({ title, items }) => ({
      title,
      items: items.filter(item => visible(item, user)).map(item => {
        const count = admin && item.count ? counts[item.count] : undefined;
        return { label: item.label, icon: item.icon, href: item.href, badge: item.badge ?? (count ? count : undefined), disabled: item.disabled, hint: item.hint };
      }),
    }))
    .filter(group => group.items.length);
}

/** Breadcrumb trail for a path. The last crumb is the current page. */
export function breadcrumbsFor(pathname: string): Crumb[] {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const home: Crumb = { label: "Dashboard", href: "/" };
  if (path === "/") return [{ label: "Dashboard" }];
  if (path === "/workspaces") return [home, { label: "Workspaces" }];
  if (path === "/users") return [home, { label: "Users" }];
  if (path === "/settings") return [home, { label: "Settings" }];
  if (path === "/approved-players") return [home, { label: "Approved Players" }];
  if (path === "/closers") return [home, { label: "Closers" }];
  if (path === "/closers/players") return [home, { label: "Closers", href: "/closers" }, { label: "My Players" }];
  if (path === "/closers/onboarding") return [home, { label: "Closers", href: "/closers" }, { label: "Onboarding" }];
  if (path.startsWith("/closers/")) return [home, { label: "Closers", href: "/closers" }, { label: "Player" }];
  if (path === "/player-approvals") return [home, { label: "Player Approvals" }];
  if (path.startsWith("/player-approvals/")) return [home, { label: "Player Approvals", href: "/player-approvals" }, { label: "Review" }];
  if (path === "/users/new") return [home, { label: "Users", href: "/users" }, { label: "Invite user" }];
  if (path.startsWith("/users/")) return [home, { label: "Users", href: "/users" }, { label: "Account" }];
  return [home];
}

/** First enabled nav destination whose label contains `query` (case-insensitive), for the navbar's "go to page" search. */
export function findDestination(groups: readonly SidebarGroupData[], query: string): SidebarItemData | undefined {
  const needle = query.trim().toLowerCase();
  if (!needle) return undefined;
  const items = groups.flatMap(group => group.items).filter(item => item.href && !item.disabled);
  return items.find(item => item.label.toLowerCase() === needle) ?? items.find(item => item.label.toLowerCase().startsWith(needle)) ?? items.find(item => item.label.toLowerCase().includes(needle));
}

/** Pages for the navbar search: every item matching the text (all when empty). Placeholders are listed but disabled. The id is the page's path. */
export function searchPages(groups: readonly SidebarGroupData[], query: string) {
  const needle = query.trim().toLowerCase();
  return groups.flatMap(group => group.items)
    .filter(item => !needle || item.label.toLowerCase().includes(needle))
    .map(item => ({ id: item.href ?? `soon:${item.label}`, label: item.label, icon: item.icon, hint: item.disabled ? item.hint : undefined, disabled: item.disabled || !item.href }));
}
