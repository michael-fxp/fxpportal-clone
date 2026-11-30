import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GHL_SYNC_SETTING, ghlSyncUntil, ghlWriteGate } from "../src/lib/ghl-write-gate";
import type { GhlSyncRead } from "../src/lib/ghl-write-gate";
import type { AppEnvironment } from "../src/lib/version";
import { createContact, ghlConfig, updateTags } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { ghlSyncRoute, readGhlSync, setGhlSync, showsGhlSync } from "../src/server/ghl-sync";
import { activityPage } from "../src/server/activity-log";
import { GHL_SYNC_RISK, GhlSyncCard, ghlSyncStatus } from "../src/components/ghl-sync-card";
import { openPortalDb } from "./portal-db";

/*
 * Issue #329: the GHL sync switch on staging. One pure gate decides read-only; the switch is one portal_settings row with a server-set expiry (60 minutes);
 * on, off and expiry are Activity log entries. fetch is always a fake: nothing here reaches GHL.
 */
Object.assign(globalThis, { React });

const NOW = Date.parse("2026-11-29T02:00:00.000Z"), MINUTE = 60_000;
const set = (until: number): GhlSyncRead => ({ state: "set", until: new Date(until).toISOString() });

test("the write gate: one rule for every environment, the switch counts on staging only", () => {
  const cases: [string, AppEnvironment, string | undefined, GhlSyncRead, boolean, string][] = [
    ["production, no setting: writes", "production", undefined, { state: "absent" }, false, "setting_allows"],
    ["production ignores an unexpired switch", "production", "true", set(NOW + 10 * MINUTE), true, "read_only_setting"],
    ["production ignores a failed read", "production", undefined, { state: "failed" }, false, "setting_allows"],
    ["local with GHL_READ_ONLY true: read-only", "local", "true", { state: "absent" }, true, "read_only_setting"],
    ["local, a mistyped value fails safe", "local", "flase", { state: "absent" }, true, "read_only_setting"],
    ["local and stub runs ignore the switch", "local", "false", set(NOW - MINUTE), false, "setting_allows"],
    ["staging is read-only by default", "staging", undefined, { state: "absent" }, true, "staging_off"],
    ["staging with GHL_READ_ONLY false is still read-only without the switch", "staging", "false", { state: "absent" }, true, "staging_off"],
    ["staging with an unexpired switch writes", "staging", undefined, set(NOW + MINUTE), false, "staging_on"],
    ["staging writes even with GHL_READ_ONLY true in its env (the switch is the one key)", "staging", "true", set(NOW + MINUTE), false, "staging_on"],
    ["staging: a switch at its expiry moment is off", "staging", undefined, set(NOW), true, "staging_expired"],
    ["staging: an expired switch is off", "staging", undefined, set(NOW - MINUTE), true, "staging_expired"],
    ["staging: an unreadable expiry is off", "staging", undefined, { state: "set", until: "soon" }, true, "staging_expired"],
    ["staging: a failed read is off", "staging", undefined, { state: "failed" }, true, "staging_read_failed"],
  ];
  for (const [name, environment, readOnlySetting, sync, readOnly, reason] of cases) assert.deepEqual(ghlWriteGate({ environment, readOnlySetting, sync, now: NOW }), { readOnly, reason }, name);
  assert.equal(ghlSyncUntil(NOW), "2026-11-29T03:00:00.000Z", "60 minutes, set by the server");
});

/** A GHL fake that records what was sent. */
function fake(config: Partial<GhlConfig>) {
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${String(input).replace("https://services.leadconnectorhq.com", "")}`);
    return Response.json(init?.method === "POST" && String(input).endsWith("/contacts/") ? { contact: { id: "real-new-id" } } : {});
  }) as typeof fetch;
  return { config: { token: "token-xyz", locationId: "loc-1", contactType: "customer", fetchImpl, ...config } as GhlConfig, calls };
}
async function logged(run: () => Promise<unknown>) {
  const lines: string[] = [], original = console.log;
  console.log = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  try { await run(); } finally { console.log = original; }
  return lines.map(line => JSON.parse(line) as { event: string; method?: string; path?: string });
}

test("ghl(): staging with the switch on sends writes and logs each by method and path; off skips them", async () => {
  const on = fake({ readOnly: false, stagingWrites: true });
  const lines = await logged(async () => {
    assert.deepEqual(await createContact(on.config, { firstName: "Zed", email: "zed@example.test" }), { id: "real-new-id" }, "the real GHL id");
    await updateTags(on.config, "c1", "add", ["pro_pathway"]);
  });
  assert.deepEqual(on.calls, ["POST /contacts/", "POST /contacts/c1/tags"]);
  assert.deepEqual(lines.map(line => `${line.event} ${line.method} ${line.path}`), ["ghl_write_sent_staging POST /contacts/", "ghl_write_sent_staging POST /contacts/c1/tags"]);
  for (const line of lines) assert.doesNotMatch(JSON.stringify(line), /Zed|zed@|pro_pathway|token/);
  const off = fake({ readOnly: true });
  const skipped = await logged(async () => { assert.match((await createContact(off.config, { firstName: "Zed" })).id, /^skipped-/); });
  assert.deepEqual(off.calls, []);
  assert.deepEqual(skipped.map(line => line.event), ["ghl_write_skipped"]);
});

let database: D1Database, dispose: () => Promise<void>;
before(async () => {
  const opened = await openPortalDb();
  database = opened.database; dispose = () => opened.proxy.dispose();
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('ana','Ana Cruz','ana@example.test','admin','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('sam','Sam Staff','sam@example.test','staff','active',1)"),
  ]);
});
after(async () => { await dispose?.(); });

const clear = () => database.batch([database.prepare("DELETE FROM portal_settings WHERE key = ?").bind(GHL_SYNC_SETTING), database.prepare("DELETE FROM audit_events WHERE action LIKE 'ghl_sync.%'")]);
const auditKinds = async () => (await database.prepare("SELECT action FROM audit_events WHERE action LIKE 'ghl_sync.%' ORDER BY created_at, rowid").all<{ action: string }>()).results.map(row => row.action);

test("the setting: on stores a server-set expiry, off deletes the row, an expired read ends it once", async () => {
  await clear();
  assert.deepEqual(await readGhlSync(database, NOW), { read: { state: "absent" }, state: { on: false } });
  const on = await setGhlSync(database, "ana", true, NOW);
  assert.deepEqual(on, { on: true, until: "2026-11-29T03:00:00.000Z", since: "2026-11-29T02:00:00.000Z", byId: "ana", byName: "Ana Cruz" });
  const row = await database.prepare("SELECT value, updated_by FROM portal_settings WHERE key = ?").bind(GHL_SYNC_SETTING).first();
  assert.deepEqual(row, { value: "2026-11-29T03:00:00.000Z", updated_by: "ana" });
  assert.deepEqual(await setGhlSync(database, "ana", false, NOW + MINUTE), { on: false });
  assert.equal(await database.prepare("SELECT 1 FROM portal_settings WHERE key = ?").bind(GHL_SYNC_SETTING).first(), null, "off deletes the row");
  await setGhlSync(database, "ana", false, NOW + 2 * MINUTE);
  assert.deepEqual(await auditKinds(), ["ghl_sync.on", "ghl_sync.off"], "turning off what is already off writes nothing");
  await setGhlSync(database, "ana", true, NOW + 3 * MINUTE);
  const later = NOW + 64 * MINUTE;
  assert.deepEqual((await readGhlSync(database, later)).state, { on: false }, "60 minutes later it counts as off");
  assert.deepEqual((await readGhlSync(database, later)).read, { state: "absent" }, "and the row is gone");
  await readGhlSync(database, later + MINUTE);
  assert.deepEqual(await auditKinds(), ["ghl_sync.on", "ghl_sync.off", "ghl_sync.on", "ghl_sync.expired"], "one expiry entry");
});

test("the Activity log shows on, off and expiry with the admin and the time", async () => {
  await clear();
  await setGhlSync(database, "ana", true, NOW);
  await setGhlSync(database, "ana", false, NOW + 5 * MINUTE);
  await setGhlSync(database, "ana", true, NOW + 10 * MINUTE);
  await readGhlSync(database, NOW + 71 * MINUTE);
  const page = await activityPage(database, { page: 1, size: 25 });
  const rows = page.entries.filter(entry => entry.id.startsWith("ghl-sync-")).map(entry => [entry.title, entry.actor, entry.at]);
  assert.deepEqual(rows, [
    ["GHL sync on staging turned off: 60 minutes passed", "System", "2026-11-29T03:11:00.000Z"],
    ["GHL sync on staging turned on until 29/11/2026 11:10", "Ana Cruz", "2026-11-29T02:10:00.000Z"],
    ["GHL sync on staging turned off", "Ana Cruz", "2026-11-29T02:05:00.000Z"],
    ["GHL sync on staging turned on until 29/11/2026 11:00", "Ana Cruz", "2026-11-29T02:00:00.000Z"],
  ]);
});

const ORIGIN = "https://staging.example.test";
const admin = { id: "ana", role: "admin", status: "active", mustChangePassword: false };
const put = (body: unknown, headers: Record<string, string> = { origin: ORIGIN }) => new Request(`${ORIGIN}/api/settings/ghl-sync`, { method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const get = () => new Request(`${ORIGIN}/api/settings/ghl-sync`);
const route = (request: Request, user: Parameters<typeof ghlSyncRoute>[2], environment: AppEnvironment = "staging") => ghlSyncRoute(request, { environment, database: async () => database, now: () => NOW }, user);

test("the API: 404 outside staging, 401 signed out, 403 for anyone but an active admin", async () => {
  await clear();
  for (const environment of ["production", "local"] as const) for (const request of [get(), put({ enabled: true })]) assert.equal((await route(request, admin, environment)).status, 404, environment);
  assert.equal((await route(get(), null)).status, 401);
  assert.equal((await route(put({ enabled: true }), null)).status, 401);
  assert.equal((await route(get(), { ...admin, status: "disabled" })).status, 401);
  for (const role of ["staff", "closer", "player", "parent", "partner"]) {
    assert.equal((await route(get(), { ...admin, id: "sam", role, hubs: ["recruitment", "creatives", "highlight_editors"] })).status, 403, role);
    assert.equal((await route(put({ enabled: true }), { ...admin, id: "sam", role })).status, 403, role);
  }
  assert.equal((await route(put({ enabled: true }), { ...admin, mustChangePassword: true })).status, 403, "an admin on the default password");
  assert.equal((await route(put({ enabled: true }, { origin: "https://evil.example" }), admin)).status, 403, "another origin");
  assert.equal(await database.prepare("SELECT 1 FROM portal_settings WHERE key = ?").bind(GHL_SYNC_SETTING).first(), null, "nothing was turned on");
});

test("the API: PUT on sets the expiry on the server, PUT off deletes the row, a bad body is 400", async () => {
  await clear();
  for (const body of [{}, { enabled: "yes" }, { enabled: true, until: "2099-01-01T00:00:00Z" }]) assert.equal((await route(put(body), admin)).status, 400, JSON.stringify(body));
  const on = await route(put({ enabled: true }), admin);
  assert.equal(on.status, 200);
  assert.deepEqual(await on.json(), { sync: { on: true, until: "2026-11-29T03:00:00.000Z", since: "2026-11-29T02:00:00.000Z", byId: "ana", byName: "Ana Cruz" } });
  assert.deepEqual(((await (await route(get(), admin)).json()) as { sync: { on: boolean } }).sync.on, true);
  const off = await route(put({ enabled: false }), admin);
  assert.deepEqual(await off.json(), { sync: { on: false } });
  assert.equal(await database.prepare("SELECT 1 FROM portal_settings WHERE key = ?").bind(GHL_SYNC_SETTING).first(), null);
});

test("ghlConfig on staging follows the switch: read-only when off, expired or unreadable; writable while on", async () => {
  await clear();
  const context = Symbol.for("__cloudflare-context__"), global = globalThis as unknown as Record<symbol, unknown>, previous = global[context];
  const saved = process.env.GHL_READ_ONLY;
  delete process.env.GHL_READ_ONLY;
  const use = (env: Record<string, unknown>) => { global[context] = { env: { GHL_PRIVATE_TOKEN: "token-xyz", GHL_LOCATION_ID: "loc-1", ...env }, cf: {}, ctx: { waitUntil: () => undefined } }; };
  try {
    use({ APP_ENV: "staging", DB: database });
    assert.deepEqual(await ghlConfig().then(config => [config.readOnly, config.stagingWrites]), [true, false], "off by default");
    await setGhlSync(database, "ana", true, Date.now());
    assert.deepEqual(await ghlConfig().then(config => [config.readOnly, config.stagingWrites]), [false, true], "on: writes go to GHL (and the payment-flow contact is live, not stubbed)");
    await database.prepare("UPDATE portal_settings SET value = ? WHERE key = ?").bind(new Date(Date.now() - MINUTE).toISOString(), GHL_SYNC_SETTING).run();
    assert.equal((await ghlConfig()).readOnly, true, "expired");
    use({ APP_ENV: "staging", DB: { prepare: () => { throw new Error("D1 down"); } } });
    assert.equal((await ghlConfig()).readOnly, true, "a failed read");
    await setGhlSync(database, "ana", true, Date.now());
    use({ APP_ENV: "production", DB: database });
    assert.deepEqual(await ghlConfig().then(config => [config.readOnly, config.stagingWrites]), [false, false], "production: GHL_READ_ONLY alone decides");
    use({ APP_ENV: "production", DB: database, GHL_READ_ONLY: "true" });
    assert.equal((await ghlConfig()).readOnly, true, "production ignores the switch");
  } finally {
    global[context] = previous;
    if (saved === undefined) delete process.env.GHL_READ_ONLY; else process.env.GHL_READ_ONLY = saved;
  }
});

test("the Settings card shows for an active admin on staging only", () => {
  const user = (role: string, extra: Record<string, unknown> = {}) => ({ id: "x", role, status: "active", mustChangePassword: false, ...extra });
  assert.equal(showsGhlSync(user("admin"), "staging"), true);
  for (const environment of ["production", "local"] as const) assert.equal(showsGhlSync(user("admin"), environment), false, environment);
  for (const role of ["staff", "closer", "player", "parent", "partner"]) assert.equal(showsGhlSync(user(role, { hubs: ["recruitment", "creatives", "highlight_editors"] }), "staging"), false, role);
  assert.equal(showsGhlSync(user("admin", { status: "disabled" }), "staging"), false);
  assert.equal(showsGhlSync(null, "staging"), false);
});

test("the card: the switch, the status line, the made-up ids note; on shows who and until when", () => {
  const off = renderToStaticMarkup(React.createElement(GhlSyncCard, { initial: { on: false } }));
  assert.match(off, /GHL sync/);
  assert.match(off, /aria-label="Allow sync to GHL"/);
  assert.match(off, /aria-checked="false"/);
  assert.match(off, /skipped-…/);
  assert.match(off, /keep their made-up/);
  const state = { on: true as const, until: "2026-11-29T03:00:00.000Z", since: "2026-11-29T02:00:00.000Z", byId: "ana", byName: "Ana Cruz" };
  const on = renderToStaticMarkup(React.createElement(GhlSyncCard, { initial: state }));
  assert.match(on, /aria-checked="true"/);
  assert.equal(ghlSyncStatus(state), "On since 29/11/2026 10:00 by Ana Cruz. Turns off at 29/11/2026 11:00.");
  assert.match(on, /On since 29\/11\/2026 10:00 by Ana Cruz/);
  assert.equal(GHL_SYNC_RISK, "Staging uses the production GHL location. Writes change real contacts.");
});
