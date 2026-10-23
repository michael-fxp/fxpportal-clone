import assert from "node:assert/strict";
import test from "node:test";
import { effectiveHubs, HUB_KEYS, validateHubs } from "../src/lib/hubs";

test("admins always have every hub and ignore a requested list", () => {
  assert.deepEqual(effectiveHubs("admin", []), [...HUB_KEYS]);
  assert.deepEqual(validateHubs("admin", ["closers"]), [...HUB_KEYS]);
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
