import type { Crumb, SidebarGroupData, SidebarItemData } from "@fxp/design-system";
import { CLOSER_DASHBOARD_ROLES, ROLES } from "./hubs";
import type { HubKey, Role } from "./hubs";

type NavSpec = SidebarItemData & { hub?: HubKey; adminOnly?: boolean; /** Not shown to admins, though they see every other item. */ hideForAdmin?: boolean; /** Roles that see the item. Closers see only items that list them. */ roles?: readonly Role[]; /** Counts supplied by the layout, shown as the item's badge when above zero. */ count?: Count };
type GroupSpec = { pinned?: boolean; adminOnly?: boolean; /** Hidden from admins (closers only). */ hideForAdmin?: boolean; items: NavSpec[] };

const soon = { disabled: true, hint: "Soon" } as const;
/** Badge counts the layout supplies. The approvals count is the admins' work queue; the unread messages count (issue #266) is the team's, for admins and staff. */
type Count = "pendingApprovals" | "unreadMessages";
const TEAM_COUNTS: readonly Count[] = ["unreadMessages"];

/**
 * Sidebar navigation. Items bound to a hub show only for staff with that hub; admins see everything.
 * Players (the page at /players) and Partners are admin-only (they are no longer hubs). The hub mapping of Assets and Requests is provisional until those pages exist.
 * Groups have no section headers, only the space between them. Admins get a player group under Dashboard (plan 0065): Players, with Onboard Player, Approvals, CV Review (plan 0075) and Videos (plan 0076) nested under it. The closers' group (its Dashboard, Onboard Player, My Players and Approvals, plans 0051 and 0053) is for closers only: admins do not see the group. Settings is for everyone. Workspaces and Settings are pinned to the bottom of the sidebar, with the admins' User Manual directly above them (plan 0103).
 * Players see My profile and Settings, pinned to the bottom in that order (issue #143). Their Home has no item: the wizard's steps at the top of the sidebar open it. Admins do not see My profile (`hideForAdmin`).
 * Closers see only what lists the closer role. Approvals lists it (read only, their own submissions) but staff do not see it, and its pending badge is the admins' work queue: a closer never gets the count.
 */
const GROUPS: GroupSpec[] = [
  { items: [
    { label: "Dashboard", icon: "dashboard", href: "/" },
  ] },
  { adminOnly: true, items: [
    { label: "Players", icon: "players", href: "/players", adminOnly: true },
    { label: "Onboard Player", icon: "user-plus", href: "/onboarding", adminOnly: true, nested: true },
    { label: "Approvals", icon: "check-circle", href: "/approvals", adminOnly: true, count: "pendingApprovals", nested: true },
    { label: "CV Review", icon: "file-pdf", href: "/cv-review", adminOnly: true, nested: true },
    { label: "Videos", icon: "film", href: "/video", adminOnly: true, nested: true },
  ] },
  { hideForAdmin: true, items: [
    { label: "Dashboard", icon: "briefcase", href: "/closers", roles: CLOSER_DASHBOARD_ROLES },
    { label: "Onboard Player", icon: "user-plus", href: "/onboarding", roles: CLOSER_DASHBOARD_ROLES },
    { label: "My Players", icon: "players", href: "/closers/players", roles: CLOSER_DASHBOARD_ROLES },
    { label: "Approvals", icon: "check-circle", href: "/approvals", roles: CLOSER_DASHBOARD_ROLES, count: "pendingApprovals" },
  ] },
  { items: [
    { label: "Editing", icon: "scissors", href: "/video/editing", hub: "highlight_editors" },
    { label: "Assets", icon: "assets", hub: "creatives", ...soon },
    { label: "Requests", icon: "requests", adminOnly: true, ...soon },
    { label: "Partners", icon: "partners", href: "/partners", adminOnly: true },
    // Issue #266: the team's inbox of player threads and the announcements, for admins and staff (closers do not list it); the badge is the unread thread count.
    { label: "Messages", icon: "messages", href: "/messages", count: "unreadMessages" },
  ] },
  // Issues #179 and #184: the unpaid journey's tables, admins only. Issue #199: the Line library (the letter's approved struggle lines) sits with them.
  { adminOnly: true, items: [
    { label: "Opportunities log", icon: "opportunities", href: "/opportunities", adminOnly: true },
    { label: "Results", icon: "trophy", href: "/results", adminOnly: true },
    { label: "Window Dates", icon: "calendar", href: "/window-dates", adminOnly: true },
    { label: "Line library", icon: "quotes", href: "/line-library", adminOnly: true },
  ] },
  // Issue #174: the Price Book (the programs and prices each closer may offer) sits with Users, for admins; issue #275's Activity log too.
  // Issue #279: the players' deletion requests (Privacy requests) sit with Users and the Price Book.
  { adminOnly: true, items: [{ label: "Users", icon: "users", href: "/users", adminOnly: true }, { label: "Price Book", icon: "tag", href: "/price-book", adminOnly: true },
    // Issue #275: every player's activity and who did it, in one log.
    { label: "Activity", icon: "clock", href: "/activity", adminOnly: true },
    { label: "Privacy requests", icon: "shield", href: "/privacy-requests", adminOnly: true }] },
  // Plans 0099 and 0103: the User Manual is for admins only, in its own pinned group directly above Workspaces. The page layout also refuses everyone else.
  { pinned: true, adminOnly: true, items: [{ label: "User Manual", icon: "book", href: "/manual", adminOnly: true }] },
  { pinned: true, items: [
    { label: "Workspaces", icon: "workspaces", href: "/workspaces" },
    { label: "My profile", icon: "user", href: "/player/profile", roles: ["player"], hideForAdmin: true },
    { label: "Settings", icon: "settings", href: "/settings", roles: ROLES },
  ] },
];

/** Admins see everything. A closer sees only items that list the closer role. Staff see items with no role list, unless admin-only or outside their hubs. */
function visible(item: NavSpec, user: { role: string; hubs: readonly string[] }) {
  if (user.role === "admin") return !item.hideForAdmin;
  if (item.roles) return (item.roles as readonly string[]).includes(user.role);
  return user.role === "staff" && !item.adminOnly && (!item.hub || user.hubs.includes(item.hub));
}

export function buildNav(user: { role: string; hubs: readonly string[] }, counts: Partial<Record<Count, number | null>> = {}): SidebarGroupData[] {
  const admin = user.role === "admin";
  return GROUPS
    .filter(group => admin ? !group.hideForAdmin : !group.adminOnly)
    .map(({ pinned, items }) => ({
      pinned,
      items: items.filter(item => visible(item, user)).map(item => {
        const count = item.count && (admin || TEAM_COUNTS.includes(item.count)) ? counts[item.count] : undefined;
        return { label: item.label, icon: item.icon, href: item.href, badge: item.badge ?? (count ? count : undefined), disabled: item.disabled, hint: item.hint, nested: item.nested };
      }),
    }))
    .filter(group => group.items.length);
}

/** Breadcrumb trail for a path. The last crumb is the current page. `title` names a detail page once it is known (the player's name on /players/<id>, plan 0068). */
export function breadcrumbsFor(pathname: string, role?: string, title?: string): Crumb[] {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  // A player's root is their own Home at /player/home (issue #143; /player before it, plan 0073); other roles do not change.
  const home: Crumb = role === "player" ? { label: "Home", href: "/player/home" } : { label: "Dashboard", href: "/" };
  if (path === "/") return [{ label: "Dashboard" }];
  if (path === "/workspaces") return [home, { label: "Workspaces" }];
  if (path === "/users") return [home, { label: "Users" }];
  if (path === "/opportunities") return [home, { label: "Opportunities log" }];
  if (path === "/results") return [home, { label: "Results" }];
  if (path === "/window-dates") return [home, { label: "Window Dates" }];
  if (path === "/line-library") return [home, { label: "Line library" }];
  if (path === "/partners") return [home, { label: "Partners" }];
  if (path === "/activity") return [home, { label: "Activity" }];
  if (path === "/privacy-requests") return [home, { label: "Privacy requests" }];
  if (path === "/manual") return [home, { label: "User Manual" }];
  if (path.startsWith("/manual/")) return [home, { label: "User Manual", href: "/manual" }, { label: title?.trim() || "Manual" }];
  if (path === "/settings") return [home, { label: "Settings" }];
  if (path === "/price-book") return [home, { label: "Price Book" }];
  if (path === "/notifications") return [home, { label: "Notifications" }];
  if (path === "/messages") return [home, { label: "Messages" }];
  if (path.startsWith("/messages/")) return [home, { label: "Messages", href: "/messages" }, { label: title?.trim() || "Conversation" }];
  if (path === "/player/messages") return [home, { label: "Messages" }];
  if (path === "/player") return [{ label: "Player Portal" }];
  // The player's Home names the wizard step on screen (owner, 18 Nov): Home / Payment & approval. Without a step yet, Home alone.
  if (path === "/player/home") return title?.trim() ? [home, { label: title.trim() }] : [{ label: "Home" }];
  if (path === "/player/profile") return [home, { label: "My profile" }];
  if (path === "/player/membership") return [home, { label: "My profile", href: "/player/profile" }, { label: "Membership" }];
  if (path === "/players") return [home, { label: "Players" }];
  if (path === "/players/import") return [home, { label: "Players", href: "/players" }, { label: "Import from GHL" }];
  if (path === "/players/field-check") return [home, { label: "Players", href: "/players" }, { label: "Field check" }];
  if (path.startsWith("/players/")) return [home, { label: "Players", href: "/players" }, { label: title?.trim() || "Player" }];
  if (path === "/closers") return [home, { label: "Closers" }];
  if (path === "/closers/players") return [home, { label: "Closers", href: "/closers" }, { label: "My Players" }];
  if (path === "/onboarding") return role === "admin" ? [home, { label: "Players", href: "/players" }, { label: "Onboard Player" }] : [home, { label: "Closers", href: "/closers" }, { label: "Onboarding" }];
  if (path.startsWith("/closers/")) return [home, { label: "Closers", href: "/closers" }, { label: "Player" }];
  if (path === "/video") return [home, { label: "Videos" }];
  if (path === "/video/editing") return [home, { label: "Editing" }];
  if (path === "/approvals") return [home, { label: "Approvals" }];
  if (path.startsWith("/approvals/")) return [home, { label: "Approvals", href: "/approvals" }, { label: "Review" }];
  if (path === "/cv-review") return [home, { label: "CV Review" }];
  if (path.startsWith("/cv-review/")) return [home, { label: "CV Review", href: "/cv-review" }, { label: title?.trim() || "Review" }];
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
