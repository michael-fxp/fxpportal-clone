import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { initials, isActivePath } from "@fxp/design-system";
import { firstName, formatLongDate, greeting, hourIn } from "../src/lib/dashboard";
import { breadcrumbsFor, buildNav, findDestination, searchPages } from "../src/lib/nav";

test("greeting follows the hour of day", () => {
  assert.equal(greeting(0), "Good morning"); assert.equal(greeting(11), "Good morning");
  assert.equal(greeting(12), "Good afternoon"); assert.equal(greeting(17), "Good afternoon");
  assert.equal(greeting(18), "Good evening"); assert.equal(greeting(23), "Good evening");
});
test("hour and date use the business time zone, not the server's", () => {
  const instant = new Date("2026-10-20T20:30:00Z"); // 04:30 on 21 Oct in Manila
  assert.equal(hourIn(instant, "Asia/Manila"), 4);
  assert.equal(hourIn(instant, "UTC"), 20);
  assert.equal(formatLongDate(instant, "Asia/Manila"), "Wed, Oct 21, 2026");
  assert.equal(formatLongDate(instant, "UTC"), "Tue, Oct 20, 2026");
});
test("first name and initials", () => {
  assert.equal(firstName("Mylene Hernandez"), "Mylene"); assert.equal(firstName("  Cher "), "Cher");
  assert.equal(initials("Christian Pecson"), "CP"); assert.equal(initials("cher"), "C"); assert.equal(initials(""), "?");
});
test("active nav matching: root only matches itself, others match children", () => {
  assert.equal(isActivePath("/", "/"), true); assert.equal(isActivePath("/users", "/"), false);
  assert.equal(isActivePath("/users", "/users"), true); assert.equal(isActivePath("/users/abc", "/users"), true);
  assert.equal(isActivePath("/users/", "/users"), true); assert.equal(isActivePath("/usersx", "/users"), false);
  assert.equal(isActivePath("/users?x=1", "/users"), true);
});
test("navigation depends on role and hubs", () => {
  const labels = (groups: ReturnType<typeof buildNav>) => groups.flatMap(g => g.items.map(i => i.label));
  const admin = labels(buildNav({ role: "admin", hubs: [] }));
  assert.ok(admin.includes("Users") && admin.includes("Players") && admin.includes("Dashboard"));
  // Issue #179: the Opportunities log and Window Dates, admins only, above Users.
  assert.deepEqual(admin.slice(0, 16), ["Dashboard", "Players", "Onboard Player", "Approvals", "CV Review", "Videos", "Editing", "Partners", "Messages", "Opportunities", "Opportunity Bank", "Check-ins", "Results", "Window Dates", "Line library", "Users"], "admins have no Closers group: Players, Onboard Player and Approvals are one section under Dashboard (plan 0065)");
  for (const role of ["staff", "closer", "player"]) assert.ok(!labels(buildNav({ role, hubs: [] })).some(label => label === "Opportunities" || label === "Opportunity Bank" || label === "Check-ins" || label === "Results" || label === "Window Dates" || label === "Line library"), `${role}: no journey tables`);
  const adminGroups = buildNav({ role: "admin", hubs: [] });
  for (const role of ["admin", "staff", "closer", "player"]) assert.ok(buildNav({ role, hubs: [] }).every(group => !group.title && !group.collapsible), `${role}: the sidebar has no section headers`);
  assert.deepEqual(adminGroups[1], { pinned: undefined, items: [
    { label: "Players", icon: "players", href: "/players", badge: undefined, disabled: undefined, hint: undefined, nested: undefined },
    { label: "Onboard Player", icon: "user-plus", href: "/onboarding", badge: undefined, disabled: undefined, hint: undefined, nested: true },
    { label: "Approvals", icon: "check-circle", href: "/approvals", badge: undefined, disabled: undefined, hint: undefined, nested: true },
    { label: "CV Review", icon: "file-pdf", href: "/cv-review", badge: undefined, disabled: undefined, hint: undefined, nested: true },
    { label: "Videos", icon: "film", href: "/video", badge: undefined, disabled: undefined, hint: undefined, nested: true },
  ] }, "the player group: Players, with Onboard Player, Approvals, CV Review (plan 0075) and Videos (plan 0076) nested under it");
  assert.equal(adminGroups.at(-1)?.pinned, true, "the last group, Workspaces and Settings, is pinned to the bottom");
  assert.deepEqual(adminGroups.filter(group => group.pinned).flatMap(group => group.items.map(item => item.label)), ["User Manual", "Workspaces", "Settings"], "the User Manual group sits directly above Workspaces (plan 0103)");
  assert.deepEqual(["My Players"].filter(label => admin.includes(label)), [], "the other closer-only items stay hidden from admins");
  assert.deepEqual(buildNav({ role: "admin", hubs: [] }, { pendingApprovals: 4 })[1].items.map(item => item.badge), [undefined, undefined, 4, undefined, undefined], "the pending count is the badge of Approvals");
  assert.deepEqual(adminGroups[0].items.map(item => item.href), ["/"], "Dashboard stands alone");
  assert.equal(adminGroups[2].items[1].label, "Partners", "Players left the last group for the admin section; Editing comes first there (plan 0076)");
  assert.ok(!admin.includes("Assets") && !admin.includes("Requests"), "the Soon placeholders Assets and Requests are gone from the sidebar");
  assert.ok(!admin.includes("Approved Players"), "the item is called Players (plan 0064)");
  const staff = labels(buildNav({ role: "staff", hubs: ["closers"] }));
  assert.ok(!staff.includes("Users")); assert.ok(!staff.includes("My Players") && !staff.includes("Onboard Player"), "the Closers group is not for staff"); assert.ok(!staff.includes("Approved Players") && !staff.includes("Partners"));
  assert.ok(staff.includes("Dashboard") && staff.includes("Workspaces") && staff.includes("Messages"));
});
test("closers see only the Closers group and Settings, in the navigation, the page search and the breadcrumbs (plans 0026, 0031, 0033, 0050, 0053)", () => {
  const closer = buildNav({ role: "closer", hubs: [] });
  assert.deepEqual(closer.flatMap(group => group.items).map(item => item.label), ["Dashboard", "Onboard Player", "My Players", "Approvals", "Settings"]);
  assert.equal(closer.length, 2, "the four Closers items are one group, and Settings is the other");
  assert.deepEqual(closer[0].items.map(item => item.href), ["/closers", "/onboarding", "/closers/players", "/approvals"], "Approvals is the fourth item, after My Players (plan 0053)");
  assert.deepEqual(searchPages(closer, "").map(row => row.id), ["/closers", "/onboarding", "/closers/players", "/approvals", "/settings"]);
  assert.equal(findDestination(closer, "users"), undefined); assert.equal(findDestination(closer, "workspaces"), undefined);
  assert.equal(findDestination(closer, "onboard")?.href, "/onboarding");
  assert.equal(findDestination(closer, "approvals")?.href, "/approvals", "the page search finds it for a closer (plan 0053)");
  assert.equal(findDestination(buildNav({ role: "staff", hubs: ["recruitment"] }), "onboarding"), undefined, "staff are not onboarding users");
  assert.ok(buildNav({ role: "admin", hubs: [] }).flatMap(group => group.items).some(item => item.href === "/onboarding"), "admins have Onboard Player in their own section (plan 0065)");
  assert.deepEqual(breadcrumbsFor("/onboarding"), [{ label: "Dashboard", href: "/" }, { label: "Closers", href: "/closers" }, { label: "Onboarding" }], "the way back from the form without a tab strip");
  assert.deepEqual(breadcrumbsFor("/players/import"), [{ label: "Dashboard", href: "/" }, { label: "Players", href: "/players" }, { label: "Import from GHL" }], "plan 0083: the import page is not a player");
  assert.deepEqual(breadcrumbsFor("/closers/players"), [{ label: "Dashboard", href: "/" }, { label: "Closers", href: "/closers" }, { label: "My Players" }]);
  assert.deepEqual(breadcrumbsFor("/closers/players/"), breadcrumbsFor("/closers/players"), "a trailing slash does not matter");
  assert.equal(findDestination(closer, "my players")?.href, "/closers/players");
  assert.deepEqual(breadcrumbsFor("/closers").map(crumb => crumb.label), ["Dashboard", "Closers"]);
  assert.deepEqual(breadcrumbsFor("/closers/abc").map(crumb => crumb.label), ["Dashboard", "Closers", "Player"]);
  assert.equal(findDestination(closer, "dashboard")?.href, "/closers", "a closer's Dashboard is the Closers one");
  assert.ok(!buildNav({ role: "admin", hubs: [] }).flatMap(group => group.items).some(item => item.href === "/closers"), "admins do not see the Closers items");
});
test("breadcrumbs end at the current page and link back up", () => {
  assert.deepEqual(breadcrumbsFor("/players"), [{ label: "Dashboard", href: "/" }, { label: "Players" }]);
  assert.deepEqual(breadcrumbsFor("/players/c1", "admin", "James T."), [{ label: "Dashboard", href: "/" }, { label: "Players", href: "/players" }, { label: "James T." }], "Player Detail ends at the player's name (plan 0068)");
  assert.equal(breadcrumbsFor("/players/c1/", "admin").at(-1)?.label, "Player", "until the name is known");
  assert.equal(breadcrumbsFor("/players/c1", "admin", "  ").at(-1)?.label, "Player");
  assert.deepEqual(breadcrumbsFor("/"), [{ label: "Dashboard" }]);
  assert.deepEqual(breadcrumbsFor("/users"), [{ label: "Dashboard", href: "/" }, { label: "Users" }]);
  assert.deepEqual(breadcrumbsFor("/users/new/"), [{ label: "Dashboard", href: "/" }, { label: "Users", href: "/users" }, { label: "Invite user" }]);
  assert.equal(breadcrumbsFor("/users/abc").at(-1)?.label, "Account");
  assert.equal(breadcrumbsFor("/workspaces").at(-1)?.label, "Workspaces");
});
test("go-to-page search finds enabled destinations only", () => {
  const groups = buildNav({ role: "admin", hubs: [] });
  assert.equal(findDestination(groups, "users")?.href, "/users");
  assert.equal(findDestination(groups, "  WORK ")?.href, "/workspaces");
  assert.equal(findDestination(groups, "players")?.href, "/players", "an exact label match: Players (plan 0064)");
  assert.equal(findDestination(groups, "approvals")?.href, "/approvals", "admins find Approvals in their section");
  assert.equal(findDestination(groups, "approved players"), undefined, "the old name finds nothing");
  assert.equal(findDestination(groups, "approved"), undefined);
  assert.equal(findDestination(groups, "partners")?.href, "/partners", "issue #140: Partners is a page now");
  assert.equal(findDestination(groups, "messages")?.href, "/messages", "issue #266: Messages is live");
  assert.equal(findDestination(groups, "zzz"), undefined); assert.equal(findDestination(groups, ""), undefined);
  assert.equal(findDestination(buildNav({ role: "staff", hubs: [] }), "users"), undefined);
});

test("navbar page search lists matches and respects access", () => {
  const admin = buildNav({ role: "admin", hubs: [] });
  assert.equal(searchPages(admin, "").length, admin.flatMap(g => g.items).length, "empty query lists every page");
  assert.deepEqual(searchPages(admin, "user").map(r => [r.id, r.disabled]), [["/users", false], ["/manual", false]], "User Manual (plan 0099) also matches");
  const players = searchPages(admin, "PLAY"); assert.deepEqual(players.map(r => r.id), ["/players", "/onboarding"]);
  assert.deepEqual(searchPages(admin, "approved").map(r => r.id), [], "no page is called Approved any more");
  assert.deepEqual(searchPages(admin, "assets"), [], "the Assets placeholder is gone");
  assert.deepEqual(searchPages(admin, "zzz"), []);
  assert.deepEqual(searchPages(buildNav({ role: "staff", hubs: [] }), "users"), [], "staff never see Users");
});

test("Approvals: shown to admins and closers but not staff; only admins get the pending count as its badge, when it is above zero", () => {
  const item = (groups: ReturnType<typeof buildNav>) => groups.flatMap(group => group.items).find(entry => entry.href === "/approvals");
  assert.equal(item(buildNav({ role: "admin", hubs: [] }, { pendingApprovals: 3 }))?.badge, 3);
  assert.equal(item(buildNav({ role: "admin", hubs: [] }, { pendingApprovals: 0 }))?.badge, undefined, "zero is not shown");
  assert.equal(item(buildNav({ role: "admin", hubs: [] }, { pendingApprovals: null }))?.badge, undefined, "an unreadable count is left out");
  assert.equal(item(buildNav({ role: "staff", hubs: ["closers"] }, { pendingApprovals: 3 })), undefined, "staff never see it");
  assert.equal(item(buildNav({ role: "admin", hubs: [] }))?.href, "/approvals", "admins always see it");
  assert.equal(item(buildNav({ role: "closer", hubs: [] }, { pendingApprovals: 3 }))?.href, "/approvals", "closers see it (plan 0053) ...");
  assert.equal(item(buildNav({ role: "closer", hubs: [] }, { pendingApprovals: 3 }))?.badge, undefined, "... without the admins' pending badge, even if a count is passed");
  assert.equal(item(buildNav({ role: "closer", hubs: [] }))?.badge, undefined);
  assert.equal(item(buildNav({ role: "staff", hubs: [] }, { pendingApprovals: 3 })), undefined);
  assert.deepEqual(breadcrumbsFor("/approvals").map(crumb => crumb.label), ["Dashboard", "Approvals"]);
  assert.deepEqual(breadcrumbsFor("/approvals/abc123").map(crumb => crumb.label), ["Dashboard", "Approvals", "Review"]);
});
test("a player's root is Home at /player/home (issue #143; /player before it, plan 0073); admin, staff and closer sidebars and breadcrumbs do not change", () => {
  assert.deepEqual(breadcrumbsFor("/player/home", "player"), [{ label: "Home" }], "issue #143: Home is /player/home with the wizard; /player redirects there");
  assert.deepEqual(breadcrumbsFor("/player/home", "player", "Payment & approval"), [{ label: "Home", href: "/player/home" }, { label: "Payment & approval" }], "owner, 18 Nov: the step on screen is the last crumb");
  assert.deepEqual(breadcrumbsFor("/player/home/", "player"), [{ label: "Home" }]);
  assert.deepEqual(breadcrumbsFor("/player/profile", "player"), [{ label: "Home", href: "/player/home" }, { label: "My profile" }]);
  assert.deepEqual(breadcrumbsFor("/settings", "player"), [{ label: "Home", href: "/player/home" }, { label: "Settings" }]);
  assert.deepEqual(buildNav({ role: "player", hubs: [] }).map(group => group.items.map(item => [item.label, item.icon, item.href])), [[["My profile", "user", "/player/profile"], ["Settings", "settings", "/settings"]]], "issue #143: no Home item (the sidebar's steps open it); My profile above Settings, pinned");
  assert.equal(buildNav({ role: "player", hubs: [] })[0].pinned, true);
  assert.ok(!buildNav({ role: "admin", hubs: [] }).flatMap(group => group.items).some(item => item.label === "My profile"), "admins see every item but My profile");
  for (const role of ["admin", "staff", "closer"]) {
    assert.deepEqual(breadcrumbsFor("/settings", role), [{ label: "Dashboard", href: "/" }, { label: "Settings" }], role);
    assert.deepEqual(breadcrumbsFor("/player", role), [{ label: "Player Portal" }], role);
    assert.ok(!buildNav({ role, hubs: ["closers"] }).flatMap(group => group.items).some(item => item.href?.startsWith("/player/")), `${role} has no Home item`);
  }
  assert.equal(findDestination(buildNav({ role: "player", hubs: [] }), "profile")?.href, "/player/profile");
  assert.equal(findDestination(buildNav({ role: "player", hubs: [] }), "home"), undefined, "issue #143: Home has no sidebar item; the brand, the Home crumb and the step list open it");
  assert.equal(findDestination(buildNav({ role: "player", hubs: [] }), "players"), undefined);
});
test("the onboarding form lives at /onboarding and the old addresses are gone (plan 0065)", () => {
  const exists = (route: string) => existsSync(new URL(`../src/app/(app)/${route}`, import.meta.url));
  assert.ok(exists("onboarding/page.tsx") && exists("approvals/page.tsx") && exists("approvals/[id]/page.tsx"));
  assert.ok(!exists("closers/onboarding") && !exists("player-approvals"), "no page, and so no redirect, at the old addresses");
  assert.ok(!existsSync(new URL("../src/app/api/player-approvals", import.meta.url)) && existsSync(new URL("../src/app/api/approvals/route.ts", import.meta.url)));
});
test("the onboarding breadcrumb leads back to Players for an admin and to the Closer Dashboard for a closer (plan 0065)", () => {
  assert.deepEqual(breadcrumbsFor("/onboarding", "admin"), [{ label: "Dashboard", href: "/" }, { label: "Players", href: "/players" }, { label: "Onboard Player" }]);
  assert.deepEqual(breadcrumbsFor("/onboarding", "closer"), [{ label: "Dashboard", href: "/" }, { label: "Closers", href: "/closers" }, { label: "Onboarding" }]);
});

test("CV Review's breadcrumbs (plan 0075)", () => {
  assert.deepEqual(breadcrumbsFor("/cv-review"), [{ label: "Dashboard", href: "/" }, { label: "CV Review" }]);
  assert.deepEqual(breadcrumbsFor("/cv-review/c1", "admin", "Ana P."), [{ label: "Dashboard", href: "/" }, { label: "CV Review", href: "/cv-review" }, { label: "Ana P." }]);
});

test("issue #390: the sidebar per role is unchanged: the reference's order without the Assets and Requests placeholders, and Payment tasks with its count for funds reviewers only", () => {
  const nav = (user: Parameters<typeof buildNav>[0]) => buildNav(user, { pendingApprovals: 3, unreadMessages: 2, paymentTasks: 4, opportunityWork: 5 }).flatMap(group => group.items.map(item => item.badge ? `${item.label} (${item.badge})` : item.label));
  const admin = ["Dashboard", "Players", "Onboard Player", "Approvals (3)", "CV Review", "Videos", "Editing", "Partners", "Messages (2)", "Opportunities (5)", "Opportunity Bank", "Check-ins", "Results",
    "Window Dates", "Line library", "Users", "Price Book", "Activity", "Flags", "Referrals", "Privacy requests", "User Manual", "Workspaces", "Settings"];
  assert.deepEqual(nav({ role: "admin", hubs: [], fundsReviewer: true }), [...admin.slice(0, 4), "Payment tasks (4)", ...admin.slice(4)], "a funds reviewer: the reference's list");
  assert.deepEqual(nav({ role: "admin", hubs: [] }), admin, "an admin who is not a funds reviewer: no Payment tasks item (the Dashboard shows the card locked)");
  assert.deepEqual(nav({ role: "staff", hubs: ["creatives"] }), ["Dashboard", "CV Review", "Messages (2)", "Workspaces", "Settings"]);
  assert.deepEqual(nav({ role: "staff", hubs: ["recruitment"] }), ["Dashboard", "Messages (2)", "Opportunities (5)", "Opportunity Bank", "Check-ins", "Workspaces", "Settings"]);
  // Editor Portal (portal 0.147.1): editor-only staff get the two-item editor sidebar; an editor with another hub keeps the staff sidebar.
  assert.deepEqual(nav({ role: "staff", hubs: ["highlight_editors"] }), ["Editor's Task Board", "Messages (2)", "Workspaces", "Settings"]);
  assert.deepEqual(nav({ role: "staff", hubs: ["highlight_editors", "creatives"] }), ["Dashboard", "CV Review", "Editing", "Messages (2)", "Workspaces", "Settings"]);
  assert.deepEqual(nav({ role: "staff", hubs: [], fundsReviewer: true }), ["Dashboard", "Messages (2)", "Workspaces", "Settings"], "the flag on a non-admin grants nothing");
  assert.deepEqual(nav({ role: "closer", hubs: [] }), ["Dashboard", "Onboard Player", "My Players", "Approvals", "Settings"], "closers: their own group, no counts");
  const items = buildNav({ role: "admin", hubs: [] }).flatMap(group => group.items);
  assert.deepEqual(items.filter(item => item.hint === "Soon" || item.disabled), [], "no Soon placeholders left in the sidebar");
});

test("the top bar names the page with the breadcrumbs only: the current page is the trail's last crumb", () => {
  const current = (path: string, role?: string, title?: string) => breadcrumbsFor(path, role, title).at(-1)?.label;
  assert.deepEqual(breadcrumbsFor("/"), [{ label: "Dashboard" }], "the Dashboard keeps its one crumb");
  assert.equal(current("/players"), "Players");
  assert.equal(current("/players/c1", "admin", "James T."), "James T.", "a detail page takes its name once known");
  assert.equal(current("/players/c1", "admin"), "Player");
  assert.equal(current("/payment-tasks"), "Payment tasks");
  assert.equal(current("/onboarding", "admin"), "Onboard Player");
  const shell = readFileSync("src/components/portal-shell.tsx", "utf8");
  assert.match(shell, /<Navbar start=\{<SidebarToggle \/>\} breadcrumbs=\{breadcrumbsFor\(pathname, user\.key, crumbTitle, user\.hubs\)\}/, "the shell passes the breadcrumbs");
  assert.ok(!/<Navbar[^>]*\btitle=/.test(shell) && !shell.includes("pageTitleFor"), "and no page title");
});

test("Settings spans the full content width like other pages", () => {
  const rule = readFileSync("src/app/globals.css", "utf8").match(/\.settings-page\{[^}]*\}/)?.[0] ?? "";
  assert.ok(rule.includes("gap:var(--space-6)") && rule.includes("width:100%"), rule);
  assert.ok(!rule.includes("max-width") && !rule.includes("margin-inline"), "no centred max width");
});
