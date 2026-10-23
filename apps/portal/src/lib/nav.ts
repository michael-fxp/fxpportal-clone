import type { Crumb, SidebarGroupData, SidebarItemData } from "@fxp/design-system";
import type { HubKey } from "./hubs";

type NavSpec = SidebarItemData & { hub?: HubKey; adminOnly?: boolean; /** Counts supplied by the layout, shown as the item's badge when above zero. */ count?: "pendingApprovals" };
type GroupSpec = { title?: string; adminOnly?: boolean; items: NavSpec[] };

const soon = { disabled: true, hint: "Soon" } as const;

/**
 * Sidebar navigation. Items bound to a hub show only for staff with that hub; admins see everything.
 * Players, Player Approvals and Partners are admin-only (they are no longer hubs). The hub mapping of Assets and Requests is provisional until those pages exist.
 */
const GROUPS: GroupSpec[] = [
  { items: [
    { label: "Dashboard", icon: "dashboard", href: "/" },
    { label: "Players", icon: "players", href: "/players", adminOnly: true },
    { label: "Player Approvals", icon: "check-circle", href: "/player-approvals", adminOnly: true, count: "pendingApprovals" },
    { label: "Assets", icon: "assets", hub: "creatives", ...soon },
    { label: "Requests", icon: "requests", hub: "closers", ...soon },
    { label: "Partners", icon: "partners", adminOnly: true, ...soon },
    { label: "Messages", icon: "messages", ...soon },
  ] },
  { title: "Administration", adminOnly: true, items: [{ label: "Users", icon: "users", href: "/users", adminOnly: true }] },
  { items: [
    { label: "Workspaces", icon: "workspaces", href: "/workspaces" },
    { label: "Settings", icon: "settings", href: "/settings" },
  ] },
];

export function buildNav(user: { role: string; hubs: readonly string[] }, counts: Partial<Record<"pendingApprovals", number | null>> = {}): SidebarGroupData[] {
  const admin = user.role === "admin";
  return GROUPS
    .filter(group => admin || !group.adminOnly)
    .map(({ title, items }) => ({
      title,
      items: items.filter(item => admin || (!item.adminOnly && (!item.hub || user.hubs.includes(item.hub)))).map(item => {
        const count = item.count ? counts[item.count] : undefined;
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
  if (path === "/players") return [home, { label: "Players" }];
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
