import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { breadcrumbsFor, buildNav, searchPages } from "../src/lib/nav";
import { HUBS, roleLabels, ROLES, STAFF_HUBS } from "../src/lib/hubs";
import { MANUAL_SUBSECTIONS, userManagement } from "../src/data/manual/user-management";

/* Plan 0099: the admin-only User Manual page. */
const nav = (role: string) => buildNav({ role, hubs: STAFF_HUBS.map(hub => hub.key) });
const items = (role: string) => nav(role).flatMap(group => group.items);

test("admins see User Manual with the book icon, in its own group directly under Users", () => {
  const groups = nav("admin");
  const users = groups.findIndex(group => group.items.some(item => item.href === "/users"));
  assert.deepEqual(groups[users + 1]?.items.map(item => [item.label, item.icon, item.href]), [["User Manual", "book", "/manual"]]);
});

test("staff, closers and players do not see User Manual in the sidebar or the page search", () => {
  for (const role of ["staff", "closer", "player"]) {
    assert.ok(!items(role).some(item => item.href === "/manual"), role);
    assert.ok(!searchPages(nav(role), "manual").some(page => page.id === "/manual"), role);
  }
  assert.ok(searchPages(nav("admin"), "manual").some(page => page.id === "/manual"));
});

test("the breadcrumb is Dashboard > User Manual", () => {
  assert.deepEqual(breadcrumbsFor("/manual", "admin"), [{ label: "Dashboard", href: "/" }, { label: "User Manual" }]);
});

test("the layout sends anyone but an admin to /forbidden", () => {
  const layout = readFileSync(resolve("src/app/(app)/manual/layout.tsx"), "utf8");
  assert.ok(layout.includes('if (current?.user.role !== "admin") redirect("/forbidden");'));
});

test("every role has one part with all five subsections, no empty step, labels from hubs.ts", () => {
  assert.deepEqual(userManagement.roles.map(part => part.role), [...ROLES]);
  for (const part of userManagement.roles) {
    assert.equal(part.label, roleLabels[part.role]);
    for (const [key] of MANUAL_SUBSECTIONS) {
      const steps = part[key] as string[];
      assert.ok(steps.length > 0, `${part.role} ${key}`);
      for (const step of steps) {
        assert.ok(step.trim().length > 0);
        assert.doesNotMatch(step, /\b(should|may)\b|;/i, `${part.role} ${key}: ${step}`);
        for (const sentence of step.split(/(?<=\.)\s+/)) assert.ok(sentence.split(/\s+/).length <= 25, `too long: ${sentence}`);
      }
    }
  }
  assert.deepEqual(userManagement.staffWorkspaces.map(row => row.label), STAFF_HUBS.map(hub => hub.label));
  const staff = userManagement.roles.find(part => part.role === "staff")!.access.join(" ");
  assert.match(staff, /Highlight Editors is off by default/);
  assert.match(staff, new RegExp(`cannot give ${HUBS[0].label} to staff`));
  const player = userManagement.roles.find(part => part.role === "player")!.create.join(" ");
  assert.match(player, /cannot make a player account with Invite user/);
  assert.match(player, /one time only\. It is valid for 24 hours/);
  for (const role of ["admin", "staff", "closer"]) assert.match(userManagement.roles.find(part => part.role === role)!.create.join(" "), /must change the default password at the first sign-in/);
});

test("the page does not show the default password value", () => {
  const page = readFileSync(resolve("src/app/(app)/manual/page.tsx"), "utf8");
  assert.ok(!page.includes("DEFAULT_PASSWORD") && !readFileSync(resolve("src/data/manual/user-management.ts"), "utf8").includes("DEFAULT_PASSWORD"));
});
