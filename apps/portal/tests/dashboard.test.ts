import assert from "node:assert/strict";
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
  assert.ok(admin.includes("Users") && admin.includes("Approved Players") && admin.includes("Dashboard"));
  assert.deepEqual(admin.slice(0, 11), ["Dashboard", "Dashboard", "Onboard Player", "My Players", "Player Approvals", "Approved Players", "Assets", "Requests", "Partners", "Messages", "Users"], "the Closers group follows the home Dashboard, and Approved Players sits directly under Player Approvals (plans 0038, 0050, 0051)");
  const adminGroups = buildNav({ role: "admin", hubs: [] });
  assert.deepEqual(adminGroups[1].items.map(item => item.label), ["Dashboard", "Onboard Player", "My Players", "Player Approvals"], "Player Approvals sits in the Closers group after My Players (plan 0051)");
  assert.equal(adminGroups[1].title, "Closers");
  assert.equal(adminGroups[2].items[0].label, "Approved Players", "Approved Players stays top-level, first of the next group");
  assert.ok(!adminGroups[2].items.some(item => item.label === "Player Approvals"));
  assert.ok(!admin.includes("Players"), "the item is called Approved Players");
  const staff = labels(buildNav({ role: "staff", hubs: ["closers"] }));
  assert.ok(!staff.includes("Users")); assert.ok(!staff.includes("Requests") && !staff.includes("My Players") && !staff.includes("Onboard Player"), "the Closers group and Requests are not for staff"); assert.ok(!staff.includes("Approved Players") && !staff.includes("Partners"));
  assert.ok(staff.includes("Dashboard") && staff.includes("Workspaces") && staff.includes("Messages"));
  assert.ok(!buildNav({ role: "staff", hubs: [] }).some(group => group.title === "Administration"));
});
test("closers see only the Closers group and Settings, in the navigation, the page search and the breadcrumbs (plans 0026, 0031, 0033, 0050, 0053)", () => {
  const closer = buildNav({ role: "closer", hubs: [] });
  assert.deepEqual(closer.flatMap(group => group.items).map(item => item.label), ["Dashboard", "Onboard Player", "My Players", "Player Approvals", "Settings"]);
  assert.deepEqual(closer.map(group => group.title), ["Closers", undefined], "the four Closers items sit under a Closers heading");
  assert.deepEqual(closer[0].items.map(item => item.href), ["/closers", "/closers/onboarding", "/closers/players", "/player-approvals"], "Player Approvals is the fourth item, after My Players (plan 0053)");
  assert.ok(closer.every(group => !group.collapsible), "a closer's Closers group stays open and flat");
  const adminGroups = buildNav({ role: "admin", hubs: [] });
  assert.deepEqual(adminGroups.filter(group => group.collapsible).map(group => group.title), ["Closers"], "for admins only the Closers group collapses");
  assert.deepEqual(searchPages(closer, "").map(row => row.id), ["/closers", "/closers/onboarding", "/closers/players", "/player-approvals", "/settings"]);
  assert.equal(findDestination(closer, "users"), undefined); assert.equal(findDestination(closer, "workspaces"), undefined);
  assert.equal(findDestination(closer, "onboard")?.href, "/closers/onboarding");
  assert.equal(findDestination(closer, "approvals")?.href, "/player-approvals", "the page search finds it for a closer (plan 0053)");
  assert.equal(findDestination(buildNav({ role: "staff", hubs: ["recruitment"] }), "onboarding"), undefined, "staff are not onboarding users");
  assert.ok(!buildNav({ role: "admin", hubs: [] }).flatMap(group => group.items).some(item => item.href === "/onboarding"), "admins have no Onboarding item either");
  assert.deepEqual(breadcrumbsFor("/closers/onboarding"), [{ label: "Dashboard", href: "/" }, { label: "Closers", href: "/closers" }, { label: "Onboarding" }], "the way back from the form without a tab strip");
  assert.deepEqual(breadcrumbsFor("/closers/players"), [{ label: "Dashboard", href: "/" }, { label: "Closers", href: "/closers" }, { label: "My Players" }]);
  assert.deepEqual(breadcrumbsFor("/closers/players/"), breadcrumbsFor("/closers/players"), "a trailing slash does not matter");
  assert.equal(findDestination(closer, "my players")?.href, "/closers/players");
  assert.deepEqual(breadcrumbsFor("/closers").map(crumb => crumb.label), ["Dashboard", "Closers"]);
  assert.deepEqual(breadcrumbsFor("/closers/abc").map(crumb => crumb.label), ["Dashboard", "Closers", "Player"]);
  assert.equal(findDestination(closer, "dashboard")?.href, "/closers", "a closer's Dashboard is the Closers one");
  assert.ok(buildNav({ role: "admin", hubs: [] }).flatMap(group => group.items).some(item => item.href === "/closers"), "admins see the Closers items");
});
test("breadcrumbs end at the current page and link back up", () => {
  assert.deepEqual(breadcrumbsFor("/approved-players"), [{ label: "Dashboard", href: "/" }, { label: "Approved Players" }]);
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
  assert.equal(findDestination(groups, "players")?.href, "/closers/players", "the first match in menu order: My Players comes before the approval pages (plan 0050)");
  assert.equal(findDestination(groups, "approved players")?.href, "/approved-players");
  assert.equal(findDestination(groups, "approved")?.href, "/approved-players");
  assert.equal(findDestination(groups, "partners"), undefined); // placeholder, not enabled
  assert.equal(findDestination(groups, "zzz"), undefined); assert.equal(findDestination(groups, ""), undefined);
  assert.equal(findDestination(buildNav({ role: "staff", hubs: [] }), "users"), undefined);
});

test("navbar page search lists matches, keeps placeholders disabled and respects access", () => {
  const admin = buildNav({ role: "admin", hubs: [] });
  assert.equal(searchPages(admin, "").length, admin.flatMap(g => g.items).length, "empty query lists every page");
  assert.deepEqual(searchPages(admin, "user").map(r => [r.id, r.disabled]), [["/users", false]]);
  const players = searchPages(admin, "PLAY"); assert.deepEqual(players.map(r => r.id), ["/closers/onboarding", "/closers/players", "/player-approvals", "/approved-players"]);
  assert.deepEqual(searchPages(admin, "approved").map(r => r.id), ["/approved-players"]);
  const soon = searchPages(admin, "assets"); assert.equal(soon[0].disabled, true); assert.equal(soon[0].hint, "Soon");
  assert.deepEqual(searchPages(admin, "zzz"), []);
  assert.deepEqual(searchPages(buildNav({ role: "staff", hubs: [] }), "users"), [], "staff never see Users");
});

test("Player Approvals: shown to admins and closers but not staff; only admins get the pending count as its badge, when it is above zero", () => {
  const item = (groups: ReturnType<typeof buildNav>) => groups.flatMap(group => group.items).find(entry => entry.href === "/player-approvals");
  assert.equal(item(buildNav({ role: "admin", hubs: [] }, { pendingApprovals: 3 }))?.badge, 3);
  assert.equal(item(buildNav({ role: "admin", hubs: [] }, { pendingApprovals: 0 }))?.badge, undefined, "zero is not shown");
  assert.equal(item(buildNav({ role: "admin", hubs: [] }, { pendingApprovals: null }))?.badge, undefined, "an unreadable count is left out");
  assert.equal(item(buildNav({ role: "staff", hubs: ["closers"] }, { pendingApprovals: 3 })), undefined, "staff never see it");
  assert.equal(item(buildNav({ role: "admin", hubs: [] }))?.href, "/player-approvals", "admins always see it");
  assert.equal(item(buildNav({ role: "closer", hubs: [] }, { pendingApprovals: 3 }))?.href, "/player-approvals", "closers see it (plan 0053) ...");
  assert.equal(item(buildNav({ role: "closer", hubs: [] }, { pendingApprovals: 3 }))?.badge, undefined, "... without the admins' pending badge, even if a count is passed");
  assert.equal(item(buildNav({ role: "closer", hubs: [] }))?.badge, undefined);
  assert.equal(item(buildNav({ role: "staff", hubs: [] }, { pendingApprovals: 3 })), undefined);
  assert.deepEqual(breadcrumbsFor("/player-approvals").map(crumb => crumb.label), ["Dashboard", "Player Approvals"]);
  assert.deepEqual(breadcrumbsFor("/player-approvals/abc123").map(crumb => crumb.label), ["Dashboard", "Player Approvals", "Review"]);
});
test("the old /onboarding route redirects to the Onboarding tab of Closers and keeps a valid correction id (plan 0033)", async () => {
  const { default: Onboarding } = await import("../src/app/(app)/onboarding/page");
  const target = async (from?: string) => { try { await Onboarding({ searchParams: Promise.resolve({ from }) }); } catch (error) { return String((error as { digest?: string }).digest).split(";")[2]; } };
  assert.equal(await target(), "/closers/onboarding");
  assert.equal(await target("abc-123"), "/closers/onboarding?from=abc-123");
  assert.equal(await target("../x?y"), "/closers/onboarding", "an invalid id is dropped");
});
