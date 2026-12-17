import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DEFAULT_PASSWORD_SETTING, defaultPassword, defaultPasswordIfSet } from "../src/server/default-password";
import { INVITED_SQL, invitedCount } from "../scripts/invited-count";
import type { Runner } from "../scripts/lib/release-target";

/** Runs `work` with DEFAULT_INVITE_PASSWORD set to `value` (undefined: unset), then puts the test value back. */
function withSetting<T>(value: string | undefined, work: () => T): T {
  const saved = process.env[DEFAULT_PASSWORD_SETTING];
  if (value === undefined) delete process.env[DEFAULT_PASSWORD_SETTING]; else process.env[DEFAULT_PASSWORD_SETTING] = value;
  try { return work(); } finally { if (saved === undefined) delete process.env[DEFAULT_PASSWORD_SETTING]; else process.env[DEFAULT_PASSWORD_SETTING] = saved; }
}

test("the default invite password comes from DEFAULT_INVITE_PASSWORD, and a missing one fails loudly without a value", () => {
  assert.equal(DEFAULT_PASSWORD_SETTING, "DEFAULT_INVITE_PASSWORD");
  assert.equal(withSetting("Made-up-invite-1", defaultPassword), "Made-up-invite-1");
  withSetting(undefined, () => {
    assert.throws(defaultPassword, /DEFAULT_INVITE_PASSWORD is not set/);
    assert.equal(defaultPasswordIfSet(), undefined, "a comparison sees no default when it is unset");
  });
});

test("no default password value is in the code: every reader goes through the setting", () => {
  const source = readFileSync("src/server/default-password.ts", "utf8");
  assert.ok(!/export const DEFAULT_PASSWORD\b/.test(source), "the old hard-coded constant is gone");
  for (const file of ["src/server/account-auth.ts", "src/server/launch.ts", "src/server/reset-default-password.ts", "src/app/(app)/users/page.tsx", "src/app/(app)/users/new/page.tsx", "scripts/staging-seed.ts"]) {
    const text = readFileSync(file, "utf8");
    assert.ok(/defaultPassword(IfSet)?\(\)/.test(text), `${file} reads the setting`);
    assert.ok(!text.includes("DEFAULT_PASSWORD }"), `${file} no longer imports the constant`);
  }
});

test("invited:count runs one read-only query and prints the count and the ids only", async () => {
  const calls: string[][] = [];
  const run: Runner = async args => { calls.push(args); return { status: 0, stderr: "", stdout: JSON.stringify([{ results: [{ id: "acc-1" }, { id: "acc-2" }] }]) }; };
  assert.deepEqual(await invitedCount(run, "production"), ["Invited accounts still on the default password (production): 2", "- acc-1", "- acc-2"]);
  assert.equal(calls.length, 1);
  const sql = calls[0][calls[0].indexOf("--command") + 1];
  assert.equal(sql, INVITED_SQL);
  assert.match(sql, /^SELECT id FROM account WHERE status='invited' AND must_change_password=1 /, "ids only, read-only");
  assert.ok(calls[0].includes("--remote") && calls[0].includes("production"));
  const failed: Runner = async () => ({ status: 1, stderr: "boom", stdout: "" });
  assert.equal(await invitedCount(failed, "staging"), null, "an unreadable database is not a count of zero");
});
