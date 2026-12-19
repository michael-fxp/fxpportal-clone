import assert from "node:assert/strict";
import test from "node:test";
import { LAUNCH_PAGE_TTL_MS, launchMode, launchPageOpen, setLaunchMode } from "../src/server/launch";
import { countD1Calls } from "./d1-calls";
import { openPortalDb } from "./portal-db";

/*
 * Issue #660 (slice 7): /launch keeps the mode it read for LAUNCH_PAGE_TTL_MS in the isolate, so most loads make no D1 call. The APIs' `launchMode` reads D1 every time.
 * One process per test file, so the page's copy starts empty here.
 */
const T0 = Date.UTC(2026, 11, 19, 9, 0, 0);

test("the page reads the mode once per 30 s, a switch in this isolate shows at once, the APIs read every time, and a failed read counts as off without being kept", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('admin-1','Admin','admin-1@example.test','admin','active',1,0,0)").run();
    const failing = new Proxy(database, { get: (target, key) => key === "prepare" ? () => { throw new Error("D1 is down"); } : Reflect.get(target, key, target) });
    const errors = console.error;
    console.error = () => undefined;
    try { assert.equal(await launchPageOpen(failing, T0), false, "a failed read is off"); } finally { console.error = errors; }

    const counted = countD1Calls(database);
    assert.equal(await launchPageOpen(counted.database, T0), false, "no setting is off, read from D1 (the failed read was not kept)");
    assert.equal(counted.calls.length, 1);

    await setLaunchMode(database, "everyone", "admin-1");
    assert.equal(await launchPageOpen(counted.database, T0 + 1), true, "a switch made in this isolate shows on the next load");
    assert.equal(counted.calls.length, 2);

    // Another isolate turns it off: this page keeps its copy until the time is up, then reads again. The APIs see Off at once.
    await database.prepare("UPDATE portal_settings SET value = 'off' WHERE key = 'launch_mode'").run();
    assert.equal(await launchMode(database), "off");
    for (const at of [T0 + 2, T0 + 1 + LAUNCH_PAGE_TTL_MS - 1]) assert.equal(await launchPageOpen(counted.database, at), true, `kept at +${at - T0} ms`);
    assert.equal(counted.calls.length, 2, "no D1 call while the copy is fresh");
    assert.equal(await launchPageOpen(counted.database, T0 + 1 + LAUNCH_PAGE_TTL_MS), false, "read again once 30 s have passed");
    assert.equal(counted.calls.length, 3);
    assert.equal(LAUNCH_PAGE_TTL_MS, 30_000);
  } finally { await proxy.dispose(); }
});
