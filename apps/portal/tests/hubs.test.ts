import assert from "node:assert/strict";
import test from "node:test";
import { canOnboard, canUseCloserDashboard, closerDashboardAccess, effectiveHubs, HUB_KEYS, hubOptions, ROLES, STAFF_HUB_KEYS, validateHubs } from "../src/lib/hubs";

test("admins always have every hub and ignore a requested list", () => {
  assert.deepEqual(effectiveHubs("admin", []), [...HUB_KEYS]);
  assert.deepEqual(validateHubs("admin", ["closers"]), [...HUB_KEYS]);
});
test("closers have no hubs, whatever is stored or requested, and may onboard; staff may not", () => {
  assert.deepEqual(ROLES, ["admin", "staff", "closer"]);
  assert.deepEqual(effectiveHubs("closer", HUB_KEYS), []);
  assert.deepEqual(validateHubs("closer", ["closers"]), []);
  assert.deepEqual(validateHubs("closer"), []);
  assert.deepEqual([canOnboard("admin"), canOnboard("closer"), canOnboard("staff"), canOnboard("")], [true, true, false, false]);
});
test("staff default to every hub, keep standard order and drop duplicates", () => {
  assert.deepEqual(validateHubs("staff"), [...STAFF_HUB_KEYS]);
  assert.deepEqual(validateHubs("staff", ["recruitment", "creatives", "creatives"]), ["creatives", "recruitment"]);
  assert.deepEqual(effectiveHubs("staff", ["recruitment", "creatives"]), ["creatives", "recruitment"]);
});
test("staff must pick known hubs and at least one", () => {
  assert.throws(() => validateHubs("staff", []), /at least one hub/);
  assert.throws(() => validateHubs("staff", ["creatives", "payroll"]), /Unknown hub: payroll/);
  assert.throws(() => validateHubs("staff", ["closers"]), /Unknown hub: closers/, "the Closers hub cannot be given to staff (plan 0031)");
  assert.deepEqual(effectiveHubs("staff", ["payroll"]), []);
});
test("the Closer Dashboard is for admins and closers only; staff cannot hold the Closers hub (plan 0031)", () => {
  assert.deepEqual(["admin", "closer", "staff", ""].map(canUseCloserDashboard), [true, true, false, false]);
  assert.equal(closerDashboardAccess("admin"), "Yes, Admin role");
  assert.equal(closerDashboardAccess("closer"), "Yes, Closer role");
  assert.equal(closerDashboardAccess("staff"), "No, admin and Closer roles only");
  assert.ok(!hubOptions.some(option => option.value === "closers"), "Closers is not offered in Hub access");
  assert.deepEqual(effectiveHubs("staff", ["closers"]), [], "a leftover Closers row gives staff nothing");
  assert.ok(effectiveHubs("admin", []).includes("closers"), "admins keep the Closers workspace");
});
