import assert from "node:assert/strict";
import test from "node:test";
import { canOnboard, canUseCloserDashboard, DEFAULT_STAFF_HUB_KEYS, effectiveHubs, HUB_KEYS, HUBS, hubBadges, hubOptions, ROLES, STAFF_HUB_KEYS, validateHubs } from "../src/lib/hubs";

test("admins always have every hub and ignore a requested list", () => {
  assert.deepEqual(effectiveHubs("admin", []), [...HUB_KEYS]);
  assert.deepEqual(validateHubs("admin", ["closers"]), [...HUB_KEYS]);
});
test("a closer's only hub is Closers, whatever is stored or requested, and is never stored; closers may onboard, staff may not (plan 0032)", () => {
  assert.deepEqual(ROLES, ["admin", "staff", "closer", "player", "parent", "partner"]);
  assert.deepEqual([effectiveHubs("parent", HUB_KEYS), validateHubs("parent", ["closers"])], [[], []], "a parent has no hubs (plan 0109)");
  assert.deepEqual([effectiveHubs("partner", HUB_KEYS), validateHubs("partner", ["closers"])], [[], []], "a partner has no hubs (issue #268)");
  assert.deepEqual(effectiveHubs("closer", HUB_KEYS), ["closers"]);
  assert.deepEqual(effectiveHubs("closer", []), ["closers"], "nothing needs to be stored");
  assert.deepEqual(validateHubs("closer", ["closers"]), []);
  assert.deepEqual(validateHubs("closer"), []);
  assert.deepEqual([canOnboard("admin"), canOnboard("closer"), canOnboard("staff"), canOnboard("")], [true, true, false, false]);
});
test("staff default to every hub except Highlight Editors, which is opt-in (plan 0076), keep standard order and drop duplicates", () => {
  assert.deepEqual(validateHubs("staff"), ["creatives", "recruitment", "administration"]);
  assert.deepEqual(validateHubs("staff"), [...DEFAULT_STAFF_HUB_KEYS]);
  assert.ok(STAFF_HUB_KEYS.includes("highlight_editors"), "it can still be given");
  assert.deepEqual(validateHubs("staff", ["highlight_editors"]), ["highlight_editors"]);
  assert.deepEqual(validateHubs("staff", ["recruitment", "creatives", "creatives"]), ["creatives", "recruitment"]);
  assert.deepEqual(effectiveHubs("staff", ["recruitment", "creatives"]), ["creatives", "recruitment"]);
});
test("staff must pick known hubs and at least one", () => {
  assert.throws(() => validateHubs("staff", []), /at least one workspace/);
  assert.throws(() => validateHubs("staff", ["creatives", "payroll"]), /Unknown workspace: payroll/);
  assert.throws(() => validateHubs("staff", ["closers"]), /Unknown workspace: closers/, "the Closers hub cannot be given to staff (plan 0031)");
  assert.deepEqual(effectiveHubs("staff", ["payroll"]), []);
});
test("the Closer Dashboard is for admins and closers only; staff cannot hold the Closers hub (plan 0031)", () => {
  assert.deepEqual(["admin", "closer", "staff", ""].map(canUseCloserDashboard), [true, true, false, false]);
  assert.ok(!hubOptions.some(option => option.value === "closers"), "Closers is not offered in Workspace access");
  assert.deepEqual(effectiveHubs("staff", ["closers"]), [], "a leftover Closers row gives staff nothing");
  assert.ok(effectiveHubs("admin", []).includes("closers"), "admins keep the Closers workspace");
});

test("each hub keeps its workspace name (issue #661) and has the short badge name of issue #698", () => {
  assert.deepEqual(HUBS.map(hub => [hub.key, hub.label, hub.badge]), [
    ["closers", "Closers", "Closer"], ["creatives", "CV & Profiles", "CV & Profiles"], ["recruitment", "Opportunities", "Opportunities"],
    ["highlight_editors", "Highlight Editors", "Editor"], ["administration", "Administration", "Admin"],
  ]);
});
test("the sidebar card of a staff member has one badge per hub they hold, in HUBS order (issue #698)", () => {
  assert.deepEqual(hubBadges("staff", ["highlight_editors"]), ["Editor"], "an editor-only member is Staff with an Editor badge");
  assert.deepEqual(hubBadges("staff", [...DEFAULT_STAFF_HUB_KEYS]), ["CV & Profiles", "Opportunities", "Admin"], "three hubs, three badges");
  assert.deepEqual(hubBadges("staff", ["administration", "highlight_editors", "creatives"]), ["CV & Profiles", "Editor", "Admin"], "the order is HUBS, not the order stored");
  assert.deepEqual(hubBadges("staff", [...STAFF_HUB_KEYS]), ["CV & Profiles", "Opportunities", "Editor", "Admin"]);
  assert.deepEqual([hubBadges("staff", []), hubBadges("staff")], [[], []], "no hub, no badge");
  assert.deepEqual(hubBadges("staff", ["closers", "payroll", "recruitment"]), ["Opportunities"], "a leftover Closers row or an unknown hub adds nothing");
});
test("admins, closers and players keep their sidebar card: no hub badges (issue #698)", () => {
  for (const role of ["admin", "closer", "player", "parent", "partner", ""]) assert.deepEqual(hubBadges(role, [...HUB_KEYS]), [], role);
});
