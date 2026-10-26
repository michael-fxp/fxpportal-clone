import assert from "node:assert/strict";
import test from "node:test";
import { canOnboard, effectiveHubs, HUB_KEYS, ROLES, validateHubs } from "../src/lib/hubs";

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
  assert.deepEqual(validateHubs("staff"), [...HUB_KEYS]);
  assert.deepEqual(validateHubs("staff", ["recruitment", "closers", "closers"]), ["closers", "recruitment"]);
  assert.deepEqual(effectiveHubs("staff", ["recruitment", "closers"]), ["closers", "recruitment"]);
});
test("staff must pick known hubs and at least one", () => {
  assert.throws(() => validateHubs("staff", []), /at least one hub/);
  assert.throws(() => validateHubs("staff", ["closers", "payroll"]), /Unknown hub: payroll/);
  assert.deepEqual(effectiveHubs("staff", ["payroll"]), []);
});
