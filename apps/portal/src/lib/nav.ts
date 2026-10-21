import type { SidebarGroupData, SidebarItemData } from "@fxp/design-system";
import type { HubKey } from "./hubs";

type NavSpec = SidebarItemData & { hub?: HubKey; adminOnly?: boolean };
type GroupSpec = { title?: string; adminOnly?: boolean; items: NavSpec[] };

const soon = { disabled: true, hint: "Soon" } as const;

/**
 * Sidebar navigation. Items bound to a hub show only for staff with that hub; admins see everything.
 * The hub mapping is provisional until the Players, Assets, Requests and Partners pages exist.
 */
const GROUPS: GroupSpec[] = [
  { items: [
    { label: "Dashboard", icon: "dashboard", href: "/" },
    { label: "Players", icon: "players", hub: "player_management", ...soon },
    { label: "Assets", icon: "assets", hub: "creatives", ...soon },
    { label: "Requests", icon: "requests", hub: "closers", ...soon },
    { label: "Partners", icon: "partners", hub: "affiliates", ...soon },
    { label: "Messages", icon: "messages", ...soon },
  ] },
  { title: "Administration", adminOnly: true, items: [{ label: "Users", icon: "users", href: "/users", adminOnly: true }] },
  { items: [
    { label: "Workspaces", icon: "workspaces", href: "/workspaces" },
    { label: "Settings", icon: "settings", ...soon },
  ] },
];

export function buildNav(user: { role: string; hubs: readonly string[] }): SidebarGroupData[] {
  const admin = user.role === "admin";
  return GROUPS
    .filter(group => admin || !group.adminOnly)
    .map(({ title, items }) => ({
      title,
      items: items.filter(item => admin || (!item.adminOnly && (!item.hub || user.hubs.includes(item.hub)))).map(item => ({ label: item.label, icon: item.icon, href: item.href, badge: item.badge, disabled: item.disabled, hint: item.hint })),
    }))
    .filter(group => group.items.length);
}
