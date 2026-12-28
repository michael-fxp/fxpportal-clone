import type { Crumb, SidebarGroupData, SidebarItemData } from "@fxp/design-system";
import { can, isEditorOnly, roleCan } from "./permissions";
import type { Action, PermissionUser } from "./permissions";

/** `action`: the item shows only when `can()` allows it (issue #274). No action: everyone signed in to the staff shell sees it (Settings). */
type NavSpec = SidebarItemData & { action?: Action; /** Counts supplied by the layout, shown as the item's badge when above zero. */ count?: Count };
/** `hideWhen`: the group is hidden from anyone who may do this action (the closers' group is hidden from admins, who see the player group instead). */
type GroupSpec = { pinned?: boolean; hideWhen?: Action; items: NavSpec[] };

/** The Editor Portal's board (portal 0.147.1): `/video/editing`, named Editor's Task Board in the editor-only sidebar and in every breadcrumb (admins' and multi-hub staff's sidebar item stays Editing). */
export const EDITOR_HOME = "/video/editing", EDITOR_BOARD_LABEL = "Editor's Task Board";
/** Badge counts the layout supplies, each shown only to those who may do its action. The approvals count is the admins' work queue (a closer never gets it); the unread messages count (issue #266) is the team's. */
type Count = "pendingApprovals" | "unreadMessages" | "paymentTasks" | "opportunityWork";
const COUNT_ACTIONS: Record<Count, Action> = { pendingApprovals: "registrations.all", unreadMessages: "messages.inbox", paymentTasks: "funds.review", opportunityWork: "opportunities.manage" };

/**
 * Sidebar navigation. Every item names the action of its page in `lib/permissions.ts`, so an item shows only when `can()` lets the user open the page (issue #274).
 * Groups have no section headers, only the space between them. Admins get a player group under Dashboard (plan 0065): Players, with Onboard Player, Approvals, CV Review (plan 0075) and Videos (plan 0076) nested under it.
 * Staff with the Creatives hub see CV Review there without the Players parent (issue #274), so it is not indented. The closers' group (its Dashboard, Onboard Player, My Players and Approvals, plans 0051 and 0053)
 * is hidden from admins. Settings is for everyone. Workspaces and Settings are pinned to the bottom of the sidebar, with the admins' User Manual directly above them (plan 0103).
 * Players use `playerNav`; My profile is listed here for a locked player's nav (issue #143).
 */
const GROUPS: GroupSpec[] = [
  { items: [
    { label: "Dashboard", icon: "dashboard", href: "/", action: "team.home" },
  ] },
  { items: [
    { label: "Players", icon: "players", href: "/players", action: "players.list" },
    { label: "Onboard Player", icon: "user-plus", href: "/onboarding", action: "players.list", nested: true },
    { label: "Approvals", icon: "check-circle", href: "/approvals", action: "registrations.all", count: "pendingApprovals", nested: true },
    // Issue #344: the payment tasks of the funds reviewers (the layout reads the funds reviewer setting); the badge is the open count.
    { label: "Payment tasks", icon: "hand-coins", href: "/payment-tasks", action: "funds.review", count: "paymentTasks", nested: true },
    { label: "CV Review", icon: "file-pdf", href: "/cv-review", action: "cv.review", nested: true },
    { label: "Videos", icon: "film", href: "/video", action: "videos.manage", nested: true },
  ] },
  { hideWhen: "registrations.all", items: [
    { label: "Dashboard", icon: "briefcase", href: "/closers", action: "closers.dashboard" },
    { label: "Onboard Player", icon: "user-plus", href: "/onboarding", action: "onboarding.submit" },
    { label: "My Players", icon: "players", href: "/closers/players", action: "closers.dashboard" },
    { label: "Approvals", icon: "check-circle", href: "/approvals", action: "closers.dashboard", count: "pendingApprovals" },
  ] },
  { items: [
    { label: "Editing", icon: "scissors", href: "/video/editing", action: "videos.edit" },
    { label: "Partners", icon: "partners", href: "/partners", action: "partners.manage" },
    // Issue #266: the team's inbox of player threads and the announcements; the badge is the unread thread count.
    { label: "Messages", icon: "messages", href: "/messages", action: "messages.inbox", count: "unreadMessages" },
  ] },
  // Issues #179 and #184: the unpaid journey's tables. Issue #199: the Line library (the letter's approved struggle lines) sits with them. Issue #274: Recruitment staff see Opportunities.
  { items: [
    // Issue #862: the badge is what waits for the team there: unanswered player requests and undecided partner submissions.
    { label: "Opportunities", icon: "opportunities", href: "/opportunities", action: "opportunities.manage", count: "opportunityWork" },
    // Issue #462: Recruitment's research on clubs looking for players (pay included), for the same people as the log.
    { label: "Opportunity Bank", icon: "globe", href: "/opportunity-bank", action: "opportunities.manage" },
    // Issue #265: the players' bi-weekly check-ins and the missed check-in rules (admins and Recruitment staff).
    { label: "Check-ins", icon: "checkins", href: "/checkins", action: "checkins.manage" },
    { label: "Results", icon: "trophy", href: "/results", action: "results.manage" },
    { label: "Window Dates", icon: "calendar", href: "/window-dates", action: "windowDates.manage" },
    { label: "Line library", icon: "quotes", href: "/line-library", action: "lineLibrary.manage" },
  ] },
  // Issue #174: the Price Book sits with Users; issue #275's Activity log and issue #279's Privacy requests too.
  { items: [{ label: "Users", icon: "users", href: "/users", action: "users.manage" }, { label: "Price Book", icon: "tag", href: "/price-book", action: "priceBook.manage" },
    // Issue #275: every player's activity and who did it, in one log.
    { label: "Activity", icon: "clock", href: "/activity", action: "activity.view" },
    // Issue #592: the admin flags (short payment, missed check-ins, declines, late payments), each with the player, what happened and when.
    { label: "Flags", icon: "flag", href: "/flags", action: "flags.manage" },
    // Issue #797: who referred whom and what they earned: cash paid, credit used, removed rewards.
    { label: "Referrals", icon: "share", href: "/referrals", action: "referrals.manage" },
    { label: "Privacy requests", icon: "shield", href: "/privacy-requests", action: "privacy.requests" }] },
  // Plans 0099 and 0103: the User Manual, in its own pinned group directly above Workspaces. The page layout also refuses everyone else.
  { pinned: true, items: [{ label: "User Manual", icon: "book", href: "/manual", action: "manual.view" }] },
  { pinned: true, items: [
    { label: "Workspaces", icon: "workspaces", href: "/workspaces", action: "team.home" },
    { label: "My profile", icon: "user", href: "/player/profile", action: "player.self" },
    { label: "Settings", icon: "settings", href: "/settings" },
  ] },
];

const visible = (item: NavSpec, user: PermissionUser) => !item.action || can(user, item.action);

/** Where an editor-only staff member lands from `/` (the Dashboard is not theirs); null for everyone else. */
export const editorLanding = (user: PermissionUser): string | null => (isEditorOnly(user) ? EDITOR_HOME : null);

/** Issue #537: the counts are still streaming. Every item that would carry a count gets a badge-sized placeholder (`badgeLoading`) in its place. */
export const COUNTS_PENDING = "pending" as const;
type Counts = Partial<Record<Count, number | null>> | typeof COUNTS_PENDING;

export function buildNav(user: PermissionUser & { hubs: readonly string[] }, counts: Counts = {}): SidebarGroupData[] {
  // Editor Portal (portal 0.147.1): staff with only the Highlight Editors hub get exactly two items, then the pinned groups (Workspaces, Settings) as everyone does. No Dashboard.
  if (isEditorOnly(user)) {
    const counted = can(user, COUNT_ACTIONS.unreadMessages), unread = counted && counts !== COUNTS_PENDING ? counts.unreadMessages : undefined;
    return [
      { items: [{ label: EDITOR_BOARD_LABEL, icon: "scissors", href: EDITOR_HOME }, { label: "Messages", icon: "messages", href: "/messages", badge: unread ? unread : undefined, ...(counted && counts === COUNTS_PENDING ? { badgeLoading: true } : {}) }] },
      ...staffNav(user, counts).filter(group => group.pinned),
    ];
  }
  return staffNav(user, counts);
}

function staffNav(user: PermissionUser & { hubs: readonly string[] }, counts: Counts): SidebarGroupData[] {
  return GROUPS
    .filter(group => !group.hideWhen || !can(user, group.hideWhen))
    .map(({ pinned, items }) => {
      // A nested item is indented under the group's first item; without that parent it stands alone.
      const parentShown = visible(items[0], user);
      return {
        pinned,
        items: items.filter(item => visible(item, user)).map(item => {
          const counted = !!item.count && can(user, COUNT_ACTIONS[item.count]), count = counted && counts !== COUNTS_PENDING ? counts[item.count!] : undefined;
          const loading = counted && counts === COUNTS_PENDING && item.badge === undefined;
          return { label: item.label, icon: item.icon, href: item.href, badge: item.badge ?? (count ? count : undefined), disabled: item.disabled, hint: item.hint, nested: item.nested && parentShown ? true : undefined, ...(loading ? { badgeLoading: true } : {}) };
        }),
      };
    })
    .filter(group => group.items.length);
}

/** Issue #398: the partner portal's pages, the only ones a partner session has. */
export const PARTNER_HOME = "/partner", PARTNER_SETTINGS_PATH = "/partner/settings";
/**
 * Issue #398: the partner portal's sidebar, built on its own and never from `buildNav`, so no staff item can reach a partner: My players and Opportunities, and
 * Settings pinned to the bottom. No badges (no counts exist for partners).
 */
export function partnerNav(): SidebarGroupData[] {
  return [
    { items: [{ label: "My players", icon: "players", href: PARTNER_HOME }, { label: "Opportunities", icon: "opportunities", href: "/partner/opportunities" }] },
    { pinned: true, items: [{ label: "Settings", icon: "settings", href: PARTNER_SETTINGS_PATH }] },
  ];
}

/** Breadcrumb trail for a path. The last crumb is the current page. `title` names a detail page once it is known (the player's name on /players/<id>, plan 0068). */
export function breadcrumbsFor(pathname: string, role?: string, title?: string, hubs?: readonly string[] | null): Crumb[] {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  // Editor Portal (portal 0.147.1): an editor-only staff member's root is the board, never the Dashboard they cannot use, so no crumb leads back to `/`.
  if (role !== undefined && isEditorOnly({ role, hubs })) {
    if (path === EDITOR_HOME || path === "/") return [{ label: EDITOR_BOARD_LABEL }];
    const trail = breadcrumbsFor(pathname, role, title);
    return [{ label: EDITOR_BOARD_LABEL, href: EDITOR_HOME }, ...trail.slice(1)];
  }
  // A player's root is their own Home at /player/home (issue #143; /player before it, plan 0073); other roles do not change.
  const home: Crumb = role !== undefined && roleCan(role, "player.self") ? { label: "Home", href: "/player/home" } : { label: "Dashboard", href: "/" };
  // Issue #398: a partner's trail starts at My players and names only the partner pages.
  if (role !== undefined && roleCan(role, "partner.self")) {
    const mine: Crumb = { label: "My players", href: PARTNER_HOME };
    if (path === "/partner/opportunities") return [mine, { label: "Opportunities" }];
    if (path === PARTNER_SETTINGS_PATH) return [mine, { label: "Settings" }];
    if (path.startsWith("/partner/players/")) return [mine, { label: title?.trim() || "Player" }];
    return [{ label: "My players" }];
  }
  if (path === "/") return [{ label: "Dashboard" }];
  if (path === "/workspaces") return [home, { label: "Workspaces" }];
  if (path === "/users") return [home, { label: "Users" }];
  if (path === "/opportunities") return [home, { label: "Opportunities" }];
  if (path === "/opportunity-bank") return [home, { label: "Opportunity Bank" }];
  if (path === "/results") return [home, { label: "Results" }];
  if (path === "/checkins") return [home, { label: "Check-ins" }];
  if (path === "/player/check-in") return [home, { label: "Check-in" }];
  if (path === "/window-dates") return [home, { label: "Window Dates" }];
  if (path === "/line-library") return [home, { label: "Line library" }];
  if (path === "/partners") return [home, { label: "Partners" }];
  if (path === "/activity") return [home, { label: "Activity" }];
  if (path === "/flags") return [home, { label: "Flags" }];
  if (path === "/referrals") return [home, { label: "Referrals" }];
  if (path === "/privacy-requests") return [home, { label: "Privacy requests" }];
  if (path === "/manual") return [home, { label: "User Manual" }];
  if (path.startsWith("/manual/")) return [home, { label: "User Manual", href: "/manual" }, { label: title?.trim() || "Manual" }];
  if (path === "/settings") return [home, { label: "Settings" }];
  if (path === "/price-book") return [home, { label: "Price Book" }];
  if (path === "/notifications") return [home, { label: "Notifications" }];
  if (path === "/messages") return [home, { label: "Messages" }];
  if (path.startsWith("/messages/")) return [home, { label: "Messages", href: "/messages" }, { label: title?.trim() || "Conversation" }];
  if (path === "/player/messages") return [home, { label: "Messages" }];
  // Issue #375: the player's thread with the FXP team and their groups, under Messages.
  if (path.startsWith("/player/messages/")) return [home, { label: "Messages", href: "/player/messages" }, { label: title?.trim() || (path === "/player/messages/team" ? "FXP team" : "Group") }];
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
  if (path === "/onboarding") return role !== undefined && roleCan(role, "players.list") ? [home, { label: "Players", href: "/players" }, { label: "Onboard Player" }] : [home, { label: "Closers", href: "/closers" }, { label: "Onboarding" }];
  if (path.startsWith("/closers/")) return [home, { label: "Closers", href: "/closers" }, { label: "Player" }];
  if (path === "/video") return [home, { label: "Videos" }];
  if (path === EDITOR_HOME) return [home, { label: EDITOR_BOARD_LABEL }];
  if (path === "/approvals") return [home, { label: "Approvals" }];
  if (path === "/payment-tasks") return [home, { label: "Payment tasks" }];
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
