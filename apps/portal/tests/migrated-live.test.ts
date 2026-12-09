import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { wizardSteps } from "../src/lib/player-wizard";
import type { WizardStep } from "../src/lib/player-wizard";
import { MIGRATED_LIVE_STATUSES, migratedLiveLine, oldFlowComplete, oldFlowLive } from "../src/lib/player-stage";
import { playerAdminSlots } from "../src/components/player-admin-slots";
import { PaidHomeView } from "../src/components/paid-home";
import { paidHome } from "../src/server/paid-home";
import { adminStage, playerIsLive, readLiveState } from "../src/server/player-stage";
import { playerMarket } from "../src/server/market";
import { applyImport } from "../src/server/player-import";
import { applyEmailImport } from "../src/server/player-import-email";
import { runSync } from "../src/server/player-sync";
import { MIGRATED_CONTACT_ID, seedStatements } from "../scripts/lib/staging-seed-data";
import { ACTIVE, COMPLETED, ONBOARDING, configFor, fakeGhl, ghlFetch, importWorld, person } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";
import { applyMigrationFile, openPortalDb } from "./portal-db";

Object.assign(globalThis, { React });

/*
 * Issue #487: migrated existing players (imported Active, Completed or Paused, no new-flow registration) land on the live Home. One live rule (`oldFlowLive` through
 * `playerIsLive`), the 0098 backfill, the imports that set the flag, the stage date and Player Detail's staff flag.
 */
const MIGRATED_AT = "2026-12-01T09:00:00.000Z";
/** An imported existing player's steps: no registration (payment done), no CV row, no video. */
const importedSteps = (): WizardStep[] => wizardSteps({ onboarding: null, cv: null, video: null });
const newFlowSteps: WizardStep[] = [{ id: "welcome", title: "Welcome", phase: "done", state: "done" }];

test("the pure live rule: old flow complete, or migrated; a new-flow player is never live by the migrated flag", () => {
  assert.equal(oldFlowLive(importedSteps(), null), false, "an imported player with open CV and video steps and no flag");
  assert.equal(oldFlowLive(importedSteps(), MIGRATED_AT), true, "migrated: live with the CV and video steps still open");
  assert.equal(oldFlowLive(wizardSteps({ onboarding: "approved", cv: "approved", video: "done" }), null), true, "old flow complete, as before");
  assert.equal(oldFlowLive(newFlowSteps, MIGRATED_AT), false, "new flow: profile_live_at only");
  assert.equal(oldFlowLive(undefined, MIGRATED_AT), true, "the flag is D1's own fact; a failed step read does not hide it");
  assert.equal(oldFlowLive(undefined, null), false);
  assert.deepEqual([...MIGRATED_LIVE_STATUSES], ["active", "completed", "paused", "onboarding"], "owner decision 8 Dec 2026, widened to Onboarding by issue #502");
  assert.equal(migratedLiveLine(MIGRATED_AT, "Asia/Manila"), "Migrated live player since 1 Dec 2026");
  assert.equal(migratedLiveLine("not a date", "Asia/Manila"), "Migrated live player");
  // The imported player's step list: payment done (no registration), CV and video open, so ?step=cv and ?step=video still have something to open.
  assert.deepEqual(importedSteps().filter(step => step.phase !== "soon").map(step => [step.id, step.phase === "done"]), [["onboarding", true], ["cv", false], ["video", false]]);
  assert.equal(oldFlowComplete(importedSteps()), false);
});

test("one live check: no page, route or server module decides 'live' by oldFlowComplete; every live caller uses playerIsLive", () => {
  const files: string[] = [];
  const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (/\.tsx?$/.test(name)) files.push(path); } };
  walk("src");
  const allowed = new Set(["src/lib/player-stage.ts", "src/server/player-stage.ts"]);
  const offenders = files.filter(file => !allowed.has(relative(".", file)) && /\boldFlowComplete\b/.test(readFileSync(file, "utf8")));
  assert.deepEqual(offenders, [], "oldFlowComplete is read only inside the shared live rule");
  for (const file of ["src/app/(app)/layout.tsx", "src/app/(app)/player/home/page.tsx", "src/app/(app)/player/market/page.tsx", "src/app/(app)/player/opportunities/page.tsx",
    "src/app/api/player/opportunities/requests/route.ts", "src/server/shortlist.ts"]) {
    assert.match(readFileSync(file, "utf8"), /\bplayerIsLive\(/, `${file} decides live through playerIsLive`);
  }
});

/** A fresh D1 just before 0098 with contacts in every status, one with a new-flow registration, one with an old-flow one. */
test("migration 0098: adds migrated_live_at and backfills Active, Completed and Paused only, never a contact with a new-flow registration; idempotent", async () => {
  const { proxy, database } = await openPortalDb("0097_opportunity_bank.sql");
  try {
    const contact = (id: string, status: string) => database.prepare("INSERT INTO player_contacts(contact_id,status,added_by,created_at,updated_at) VALUES (?,?,'seed','2026-11-01',?)").bind(id, status, `2026-11-0${id.length % 9}`).run();
    for (const [id, status] of [["c-act", "active"], ["c-comp", "completed"], ["c-pau", "paused"], ["c-onb", "onboarding"], ["c-new", "active"], ["c-old", "active"]]) await contact(id, status);
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer','Closer','closer@example.test','closer','active',1)").run();
    const submission = (id: string, contactId: string, flow: number) => database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,version,submitted_by_user_id,submitted_by_email,flow_version)
      VALUES (?, 't', 't', 't', ?, ?, '{}', '[]', 'approved', 1, 'closer', 'closer@example.test', ?)`).bind(id, `${contactId}@example.test`, contactId, flow).run();
    await submission("s-new", "c-new", 2); await submission("s-old", "c-old", 1);
    await applyMigrationFile(database, "0098_migrated_live_players.sql");
    const flags = async () => Object.fromEntries((await database.prepare("SELECT contact_id, migrated_live_at, updated_at FROM player_contacts ORDER BY contact_id").all<{ contact_id: string; migrated_live_at: string | null; updated_at: string }>()).results
      .map(row => [row.contact_id, row.migrated_live_at === null ? null : row.migrated_live_at === row.updated_at ? "updated_at" : row.migrated_live_at]));
    assert.deepEqual(await flags(), { "c-act": "updated_at", "c-comp": "updated_at", "c-new": null, "c-old": "updated_at", "c-onb": null, "c-pau": "updated_at" });
    // A later status change never clears it, and the backfill run again changes nothing.
    await database.prepare("UPDATE player_contacts SET status = 'onboarding', updated_at = '2026-12-09' WHERE contact_id = 'c-act'").run();
    const backfill = readFileSync("migrations/0098_migrated_live_players.sql", "utf8").replace(/--[^\n]*/g, "").split(";").map(part => part.trim()).find(part => part.startsWith("UPDATE"))!;
    await database.prepare(backfill).run();
    const act = await database.prepare("SELECT migrated_live_at FROM player_contacts WHERE contact_id = 'c-act'").first<{ migrated_live_at: string }>();
    assert.equal(act?.migrated_live_at, "2026-11-05", "kept from the first backfill");
  } finally { await proxy.dispose(); }
});

/** A migrated Active player with an account and a login link, as the import leaves them (no registration, no CV row, no video). */
async function migratedWorld() {
  const opened = await openPortalDb(), { database } = opened;
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('p-mig','Mika Migrated','mika@example.test','player','active',1)").run();
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('p-onb','Onni Onboarding','onni@example.test','player','active',1)").run();
  await database.prepare(`INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,migrated_live_at) VALUES
    ('c-mig','Mika','Migrated','mika@example.test','active','import','t','t',?), ('c-onb','Onni','Onboarding','onni@example.test','onboarding','import','t','t',NULL)`).bind(MIGRATED_AT).run();
  await database.prepare("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('p-mig','c-mig','admin'), ('p-onb','c-onb','admin')").run();
  return opened;
}

test("a migrated player is live for Home, the nav, Market, Opportunities and the requests API; an imported Onboarding player is not; stage 1 is dated by the migration, a stored stage wins", async () => {
  const { proxy, database } = await migratedWorld();
  try {
    assert.equal(await playerIsLive(database, "p-mig", importedSteps()), true, "the one check every live caller uses");
    assert.equal(await playerIsLive(database, "p-onb", importedSteps()), false, "no migrated flag (not added by the import rule): the step list, CV and video open");
    assert.equal(await playerIsLive(database, "p-mig", newFlowSteps), false, "a new-flow step list is decided by profile_live_at only");
    assert.deepEqual(await readLiveState(database, "p-mig"), { newFlow: false, liveAt: null, fullyPaid: true, migratedLiveAt: MIGRATED_AT });

    const home = () => paidHome({ database, zone: "Europe/London", now: () => Date.parse("2026-12-08T10:00:00Z") }, { id: "p-mig", name: "Mika Migrated" }, { positions: [], passports: [] }, importedSteps());
    const first = await home();
    assert.deepEqual(first.status, { stage: 1, title: "Profile live", meta: "Stage 1 of 5 · updated 1 Dec" });
    assert.equal(first.unpaidLine, null);
    const markup = renderToStaticMarkup(createElement(PaidHomeView, { home: first }));
    assert.match(markup, /Stage 1 of 5 · updated 1 Dec/);
    assert.doesNotMatch(markup, /Secure my spot|Payment/i, "no payment step on the live Home");
    const market = await playerMarket(database, "p-mig", "Europe/London");
    assert.equal(market.title, "Profile live"); assert.equal(market.timeline[0].date, "Now");

    await database.prepare("INSERT INTO player_stages(account_id, stage, set_at, set_by) VALUES ('p-mig', 3, '2026-12-05T08:00:00Z', NULL)").run();
    assert.deepEqual((await home()).status, { stage: 3, title: "In discussions", meta: "Stage 3 of 5 · updated 5 Dec" });

    const staff = await adminStage(database, "c-mig");
    assert.deepEqual([staff?.stage.stage, staff?.migratedLiveAt, staff?.blocked], [3, MIGRATED_AT, null]);
    assert.equal((await adminStage(database, "c-onb"))?.migratedLiveAt, null);
  } finally { await proxy.dispose(); }
});

test("Player Detail shows the migrated flag and date to staff on the status card and its summary", () => {
  const stage = { accountId: "p-mig", stage: { stage: 1 as const, at: MIGRATED_AT }, blocked: null, migratedLiveAt: MIGRATED_AT };
  const admin = { role: "admin", hubs: [] };
  const { slots, summaries } = playerAdminSlots({ user: admin, contactId: "c-mig", playerName: "Mika", today: "2026-12-08", stage, market: null, requests: null, shortlist: null, checkins: null, windows: [], managed: null, zone: "Asia/Manila" });
  assert.equal(summaries.stage, "Stage 1 of 5: Profile live · Migrated live player since 1 Dec 2026");
  assert.equal((slots.stage as React.ReactElement<{ migrated: string | null }>).props.migrated, "Migrated live player since 1 Dec 2026", "the status card shows the line");
  const plain = playerAdminSlots({ user: admin, contactId: "c-x", playerName: "X", today: "2026-12-08", stage: { ...stage, migratedLiveAt: null }, market: null, requests: null, shortlist: null, checkins: null, windows: [], managed: null, zone: "Asia/Manila" });
  assert.equal(plain.summaries.stage, "Stage 1 of 5: Profile live");
  assert.equal((plain.slots.stage as React.ReactElement<{ migrated: string | null }>).props.migrated, null);
});

let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });
const flagOf = async (database: D1Database) => Object.fromEntries((await database.prepare("SELECT contact_id, migrated_live_at FROM player_contacts ORDER BY contact_id").all<{ contact_id: string; migrated_live_at: string | null }>()).results.map(row => [row.contact_id, row.migrated_live_at !== null]));

test("imports set the flag on contacts they add with any status (Onboarding since #502; no new-flow registration); a refresh or a later status change keeps it", async () => {
  const { proxy, database } = await importWorld();
  try {
    ghl = fakeGhl([person("c-a", "Ann", "Act", { tags: ACTIVE }), person("c-c", "Cal", "Comp", { tags: COMPLETED }), person("c-p", "Pia", "Pause", { tags: ACTIVE, ps: "Pause" }), person("c-o", "Oli", "Onb", { tags: ONBOARDING })]);
    const report = await applyImport(configFor(ghl), database, { id: "admin-1" }, { seed: true, newRows: [{ contactId: "c-a", status: "active" }, { contactId: "c-c", status: "completed" }, { contactId: "c-p", status: "paused" }, { contactId: "c-o", status: "onboarding" }], refreshIds: [] });
    assert.equal(report.added, 4);
    assert.deepEqual(await flagOf(database), { "c-a": true, "c-c": true, "c-o": true, "c-p": true }, "issue #502: Onboarding too");
    const before = await database.prepare("SELECT migrated_live_at FROM player_contacts WHERE contact_id = 'c-a'").first<{ migrated_live_at: string }>();
    await applyImport(configFor(ghl), database, { id: "admin-1" }, { seed: false, newRows: [], refreshIds: ["c-a", "c-o"] });
    await database.prepare("UPDATE player_contacts SET status = 'paused' WHERE contact_id = 'c-a'").run();
    const after = await database.prepare("SELECT migrated_live_at FROM player_contacts WHERE contact_id = 'c-a'").first<{ migrated_live_at: string }>();
    assert.equal(after?.migrated_live_at, before?.migrated_live_at, "a refresh and a status change keep it");
    assert.equal((await flagOf(database))["c-o"], true, "an Onboarding contact refreshed keeps the flag");

    // The single-email import and the nightly sync add with the same rule; a contact with a new-flow registration is never flagged.
    await database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,version,submitted_by_user_id,submitted_by_email,flow_version)
      VALUES ('s-new', 't', 't', 't', 'nf@example.test', 'c-nf', '{}', '[]', 'approved', 1, 'admin-1', 'admin-1@example.test', 2)`).run();
    ghl.contacts.push(person("c-e", "Eve", "Email", { tags: ACTIVE }), person("c-nf", "New", "Flow", { tags: ACTIVE }), person("c-s", "Sam", "Sync", { tags: COMPLETED }), person("c-so", "Sol", "Sync", { tags: ONBOARDING }));
    await applyEmailImport(configFor(ghl), database, { id: "admin-1" }, { contactId: "c-e", status: "active" });
    await applyEmailImport(configFor(ghl), database, { id: "admin-1" }, { contactId: "c-nf", status: "active" });
    const run = await runSync(database, "cron", async () => configFor(ghl));
    assert.equal(run.status, "done");
    const flags = await flagOf(database);
    assert.deepEqual([flags["c-e"], flags["c-nf"], flags["c-s"], flags["c-so"]], [true, false, true, true], "issue #502: an Onboarding add is migrated too; a new-flow contact never");
  } finally { await proxy.dispose(); }
});

test("the staging seed has a migrated live player who is live with no CV or video", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const tables = (await database.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{ name: string }>()).results.map(row => row.name);
    const statements = seedStatements({ passwordHash: "hash", defaultPasswordHash: "hash", at: MIGRATED_AT, tables });
    await database.batch(statements.map(sql => database.prepare(sql)));
    await database.batch(statements.map(sql => database.prepare(sql)));
    const row = await database.prepare("SELECT status, migrated_live_at FROM player_contacts WHERE contact_id = ?").bind(MIGRATED_CONTACT_ID).first<{ status: string; migrated_live_at: string }>();
    assert.deepEqual(row, { status: "active", migrated_live_at: MIGRATED_AT });
    assert.equal(await playerIsLive(database, "seed-player-migrated", importedSteps()), true);
  } finally { await proxy.dispose(); }
});
