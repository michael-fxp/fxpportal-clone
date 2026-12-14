import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { contactSyncCronRoute, readContactSyncCron } from "../src/server/contact-sync-cron";
import { contactSyncCronStatus } from "../src/components/contact-sync-cron-card";
import { SettingsView } from "../src/components/settings-view";
import { ThemeProvider } from "@fxp/design-system";
import { openPortalDb } from "./portal-db";

Object.assign(globalThis, { React });

/* The scheduled contact sync switch in Settings: on until an admin turns it off, admins only, each change audited; the card shows the state. A local D1. */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-12-15T09:05:00Z");
let proxy: Awaited<ReturnType<typeof openPortalDb>>["proxy"], database: D1Database;
before(async () => {
  ({ proxy, database } = await openPortalDb());
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('ana','Ana Cruz','ana@example.test','admin','active',1)").run();
});
after(async () => { await proxy.dispose(); });

const admin = { id: "ana", role: "admin", status: "active", mustChangePassword: false };
const put = (body: unknown, headers: Record<string, string> = { origin: ORIGIN }) => new Request(`${ORIGIN}/api/settings/contact-sync-cron`, { method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const route = (request: Request, user: Parameters<typeof contactSyncCronRoute>[2]) => contactSyncCronRoute(request, { database: async () => database, now: () => NOW }, user);
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log; console.log = () => undefined; try { return await work(); } finally { console.log = log; } };

test("with no row the scheduled sync is on, so nothing changes until an admin turns it off", async () => {
  assert.deepEqual(await readContactSyncCron(database), { on: true, since: null, byName: null });
});

test("the API: 401 signed out, 403 for a closer, 403 cross-site, 400 for a bad body", async () => {
  assert.equal((await route(put({ enabled: false }), null)).status, 401);
  assert.equal((await route(put({ enabled: false }), { id: "c", role: "closer", status: "active" })).status, 403);
  assert.equal((await route(put({ enabled: false }, { origin: "https://evil.test" }), admin)).status, 403);
  assert.equal((await route(put({ enabled: "no" }), admin)).status, 400);
  assert.equal((await readContactSyncCron(database)).on, true, "nothing was stored");
});

test("an admin turns it off and on again; the state names who and when, and each change is one audit row", async () => {
  const off = await quietly(() => route(put({ enabled: false }), admin));
  assert.equal(off.status, 200);
  assert.deepEqual((await off.json() as { cron: unknown }).cron, { on: false, since: "2026-12-15T09:05:00.000Z", byName: "Ana Cruz" });
  const read = await route(new Request(`${ORIGIN}/api/settings/contact-sync-cron`), admin);
  assert.equal((await read.json() as { cron: { on: boolean } }).cron.on, false);
  assert.equal((await (await quietly(() => route(put({ enabled: true }), admin))).json() as { cron: { on: boolean } }).cron.on, true);
  const audit = await database.prepare("SELECT action FROM audit_events WHERE action LIKE 'contact_sync_cron.%' ORDER BY rowid").all<{ action: string }>();
  assert.deepEqual(audit.results.map(row => row.action), ["contact_sync_cron.off", "contact_sync_cron.on"]);
});

test("the card: the switch, its state line and the section in Settings for an admin only", () => {
  const offState = { on: false, since: "2026-12-15T09:05:00.000Z", byName: "Ana Cruz" };
  assert.match(contactSyncCronStatus(offState, "UTC"), /^Off\. The scheduled run skips the sync\. Sync now on the import page still works\. Changed .* by Ana Cruz\.$/);
  assert.equal(contactSyncCronStatus({ on: true, since: null, byName: null }), "On. The scheduled run syncs contacts from GHL.");
  const view = (contactSyncCron: typeof offState | null) => renderToStaticMarkup(React.createElement(ThemeProvider, { initialPreference: "dark" }, React.createElement(SettingsView, { sound: null, payment: null, approver: false, packs: null, ghlSync: null, contactSyncCron, initialOpen: ["contact-sync-cron"] })));
  const shown = view(offState);
  assert.match(shown, /Scheduled contact sync/); assert.match(shown, /OFF/); assert.match(shown, /Run the scheduled contact sync/);
  assert.doesNotMatch(view(null), /Scheduled contact sync/);
});
