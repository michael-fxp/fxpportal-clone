import assert from "node:assert/strict";
import { applyEmailImport } from "../src/server/player-import-email";
import test from "node:test";
import { activatePlan } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { resolveOwnContact } from "../src/server/own-contact";
import { getOwnPlayerDetail, getOwnPlayerJourney, getPlayerDetail } from "../src/server/player-detail";
import { contactBalance, migratedBalance, migratedContactIds, migratedContactSql, migratedLocks, readOnlyAccount, readOnlyMembership } from "../src/server/migrated-access";
import { migratedLiveSql } from "../src/lib/player-stage";
import { accountTier } from "../src/server/player-tier";
import { playerIsLive, readLiveState, readMigratedLiveAt } from "../src/server/player-stage";
import { runSync, syncGhlStatuses } from "../src/server/player-sync";
import { runCheckinJobs } from "../src/server/checkins";
import { launchAccount, launchCounts, launchPilotList, PilotError, setLaunchPilot } from "../src/server/launch";
import { readinessPlayers, readinessSummary } from "../src/server/launch-readiness";
import { NEW_FLOW_COPY_SOURCE } from "../src/server/ghl-copy";
import { WHATSAPP_TEMPLATES, whatsappFieldName } from "../src/server/payment-flow-contact";
import { ghlConfig, resetFieldCache } from "../src/server/ghl";
import { GET as videoCard } from "../src/app/api/player/video/route";
import { openPortalDb, sessionCookieFor } from "./portal-db";
import { ACTIVE, configFor, fakeGhl, importWorld, person, statuses, seedPlayers } from "./player-import-fixtures";

/*
 * Issue #516: a new-flow player gets their `player_contacts` row and GHL contact copy when setup creates their account and links their real GHL contact, so their Home and
 * video pages read D1, not GHL live. The copy never makes them "migrated": the live rule, `migratedContactSql`, the GHL balance and the GHL status sync all still treat them
 * as new-flow. A GHL failure never blocks setup.
 */

const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", NOW = Date.parse("2026-12-10T02:00:00Z");
const CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB };
const ID = seedSubmissionId("awaiting_payment"), ACCOUNT = { id: "seed-pay-awaiting_payment", email: "pay-awaiting-payment@example.test", name: "Pay awaiting payment" };
const CONTACT_ID = "ghl-516";
/** The player's GHL contact: player type, tagged as setup tags it, no Program Status (the GHL rule gives Onboarding). Fictional values only. */
const CONTACT = { id: CONTACT_ID, type: "customer", firstName: "Pay", lastName: "Awaiting", email: ACCOUNT.email, phone: "+12025550100", tags: ["pro_pathway"], customFields: [] };
/** The player fields plus the WhatsApp message fields setup writes (issue #155). */
const FIELDS = [{ id: "f-level", name: "Level", fieldKey: "contact.level", dataType: "TEXT" }, { id: "f-ps", name: "Program Status", fieldKey: "contact.program_status", dataType: "TEXT" }, ...WHATSAPP_TEMPLATES.map(template => ({ id: `f-${template}`, name: whatsappFieldName(template), fieldKey: `contact.f_${template}`, dataType: "TEXT" }))];

const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };

const realFetch = globalThis.fetch;
/** Every GHL call the stub answered (method and path), and how many of the next contact reads fail (503). */
const ghl = { calls: [] as string[], failReads: 0, contact: CONTACT as Record<string, unknown> };
const contactReads = () => ghl.calls.filter(call => call === `GET /contacts/${CONTACT_ID}`).length;

/** A seeded Awaiting payment new-flow player just before setup (no contact, nothing sent), with GHL stubbed through the runtime config, as the portal reads it. */
async function setup(body: (input: { database: D1Database; flow: FlowDeps }) => Promise<void>) {
  const opened = await openPortalDb(), { database, proxy } = opened;
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { ...ENV, DB: database, PORTAL_FILES: opened.files }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input)), method = (init?.method ?? "GET").toUpperCase();
    if (!String(input).startsWith(STUB)) throw new Error("Network is off in tests.");
    ghl.calls.push(`${method} ${url.pathname}`);
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: FIELDS });
    if (url.pathname === "/contacts/search/duplicate") return Response.json({ contact: { id: CONTACT_ID } });
    if (url.pathname === `/contacts/${CONTACT_ID}` && method === "GET") { if (ghl.failReads > 0) { ghl.failReads--; return new Response("down", { status: 503 }); } return Response.json({ contact: ghl.contact }); }
    return Response.json({});
  }) as typeof fetch;
  ghl.calls.length = 0; ghl.failReads = 0; ghl.contact = CONTACT; resetFieldCache();
  try {
    await run(database, seedSettingsSql("2026-12-01T00:00:00Z"));
    await run(database, seedPlayerSql("awaiting_payment", { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-12-30" }));
    await database.batch([
      database.prepare("UPDATE payment_plans SET activated_at = NULL WHERE submission_id = ?").bind(ID),
      database.prepare("DELETE FROM player_contacts WHERE contact_id IN (SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?)").bind(ID),
      database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = NULL WHERE id = ?").bind(ID),
      database.prepare("DELETE FROM ghl_fields"),
    ]);
    const flow: FlowDeps = { database, files: opened.files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW, ghl: ghlConfig };
    await body({ database, flow });
  } finally { globalThis.fetch = realFetch; global[CONTEXT] = previous; resetFieldCache(); await proxy.dispose(); }
}

/** After setup: the first payment is in and the invoice details are sent, so Home's steps and the video page open (issue #176). */
async function paid(database: D1Database) {
  await database.batch([
    database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(ID),
    database.prepare("INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at) VALUES (?, ?, 'Pay', '1 St', 'Town', '1', 'US', 'pay@example.test', 'x', '2026-12-10')").bind(ID, ACCOUNT.id),
  ]);
}

/** The GHL calls of one Home load (the contact, the record and the sidebar's steps, as `ownPlayerPage` and `ownPlayerJourney` read them) and one video page load (its card API). */
async function pageCalls(database: D1Database) {
  resetFieldCache();
  const before = ghl.calls.length, config = await ghlConfig();
  const own = await resolveOwnContact(config, database, ACCOUNT, { quiet: true });
  assert.equal(own.status, "ready", "Home finds the player's own contact");
  assert.equal((await getOwnPlayerDetail(config, database, ACCOUNT, own)).status, "ready");
  await getOwnPlayerJourney(config, database, ACCOUNT, own);
  const home = ghl.calls.length - before;
  resetFieldCache();
  const cookie = await sessionCookieFor(database, ACCOUNT.id, LOCAL);
  const response = await videoCard(new Request(`${ORIGIN}/api/player/video`, { headers: { host: "portal.test", cookie } }));
  assert.equal(response.status, 200, "the video page's card loads");
  return { home, video: ghl.calls.length - before - home };
}

test("setup copies a new-flow player's GHL contact into player_contacts: never migrated, Onboarding, the same copy shape as the import", async () => {
  await setup(async ({ database, flow }) => {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.equal((await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?").bind(ID).first<{ ghl_contact_id: string }>())?.ghl_contact_id, CONTACT_ID);
    const row = await database.prepare("SELECT status, added_by, migrated_live_at, ghl_status, contact_copied_at, contact_json, list_json, email FROM player_contacts WHERE contact_id = ?").bind(CONTACT_ID)
      .first<{ status: string; added_by: string; migrated_live_at: string | null; ghl_status: string | null; contact_copied_at: string | null; contact_json: string; list_json: string; email: string }>();
    assert.ok(row, "a player_contacts row at account creation");
    assert.equal(row.added_by, NEW_FLOW_COPY_SOURCE);
    assert.equal(row.status, "onboarding", "the GHL rule's status for a pro_pathway contact");
    assert.equal(row.migrated_live_at, null, "never migrated");
    assert.equal(row.email, ACCOUNT.email);
    assert.equal(row.contact_copied_at, new Date(NOW).toISOString());
    assert.equal((JSON.parse(row.contact_json) as { email?: string }).email, ACCOUNT.email, "the contact copy");
    assert.equal((JSON.parse(row.list_json) as { name?: string }).name, "Pay Awaiting", "the list columns, as importContact maps them");
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM ghl_fields").first("n"), FIELDS.length, "the field list is stored with it");
  });
});

test("after setup a new-flow player's Home and video page make no live GHL read (before #516 each page read GHL)", async () => {
  await setup(async ({ database, flow }) => {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    await paid(database);
    const after = await quietly(() => pageCalls(database));
    assert.deepEqual(after, { home: 0, video: 0 }, "zero GHL calls with the copy");
    // Before #516: the same player with no player_contacts row reads GHL live on each page.
    await database.prepare("DELETE FROM player_contacts WHERE contact_id = ?").bind(CONTACT_ID).run();
    await database.prepare("DELETE FROM ghl_fields").run();
    const before = await quietly(() => pageCalls(database));
    assert.ok(before.home > 0 && before.video > 0, `without the copy each page reads GHL (${JSON.stringify(before)})`);
    console.log(JSON.stringify({ event: "ghl_calls_516", before, after }));
  });
});

test("the copy never makes a new-flow player migrated: migratedLiveSql, migratedContactSql, the GHL balance, the #505 readiness counts and the live rule", async () => {
  await setup(async ({ database, flow }) => {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    await paid(database);
    // The stored login link too, so the account-side rules (`migratedContactSql`'s second clause, `readMigratedLiveAt`) see the contact.
    await database.prepare("INSERT INTO player_account_contacts (account_id, contact_id, created_by) VALUES (?, ?, 'test')").bind(ACCOUNT.id, CONTACT_ID).run();
    // migratedLiveSql: an Active contact with this flow-2 registration gets no `migrated_live_at`.
    const live = await database.prepare(`SELECT ${migratedLiveSql("'active'", "?")} AS at`).bind(CONTACT_ID, CONTACT_ID, "2026-12-10T00:00:00Z").first<{ at: string | null }>();
    assert.equal(live?.at, null, "migratedLiveSql stays NULL");
    // migratedContactSql: false, even with migrated_live_at forced on (the flow-2 registration wins).
    const count = () => database.prepare(`SELECT COUNT(*) AS n FROM player_contacts c WHERE c.contact_id = ? AND ${migratedContactSql("c")}`).bind(CONTACT_ID).first<{ n: number }>();
    assert.equal((await count())?.n, 0);
    await database.prepare("UPDATE player_contacts SET migrated_live_at = '2026-12-10T00:00:00Z' WHERE contact_id = ?").bind(CONTACT_ID).run();
    assert.equal((await count())?.n, 0, "false even with migrated_live_at set: the flow-2 registration wins");
    await database.prepare("UPDATE player_contacts SET migrated_live_at = NULL WHERE contact_id = ?").bind(CONTACT_ID).run();
    assert.equal((await migratedContactIds(database)).has(CONTACT_ID), false, "not in the migrated set");
    // #505: the launch-readiness panel counts migrated players only, so the copy adds nothing to its total or lists.
    assert.equal((await readinessPlayers(database)).some(player => player.contactId === CONTACT_ID), false, "not in the readiness lists");
    assert.equal((await readinessSummary(database)).total, 0, "the readiness total stays 0");
    // Payment state from the plan, never the GHL balance (#501), even with a balance in the copy.
    await database.prepare("UPDATE player_contacts SET list_json = json_set(list_json, '$.balance', json('{\"total\":2500,\"paid\":0}')) WHERE contact_id = ?").bind(CONTACT_ID).run();
    assert.equal(await contactBalance(database, CONTACT_ID), null, "no GHL balance for a new-flow contact");
    assert.equal(await migratedBalance(database, ACCOUNT.id), null);
    const staff = await quietly(() => getPlayerDetail(ghlConfigSync(), database, CONTACT_ID));
    assert.ok(staff, "staff Player Detail loads");
    assert.equal(staff.player.balance, undefined, "staff Player Detail shows the plan, not a GHL balance");
    // Not live early: live by `profile_live_at` only.
    assert.equal(await readMigratedLiveAt(database, ACCOUNT.id), null);
    const state = await readLiveState(database, ACCOUNT.id);
    assert.equal(state.newFlow, true);
    assert.equal(state.liveAt, null);
    const steps = (await getOwnPlayerJourney(ghlConfigSync(), database, ACCOUNT)).steps;
    assert.equal(await playerIsLive(database, ACCOUNT.id, steps), false, "not live until their own steps are done");
  });
});

test("the GHL status sync only records GHL's status for a new-flow player with a copy, never applies it (#502 decision 2)", async () => {
  await setup(async ({ database, flow }) => {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    const result = await syncGhlStatuses(database, [{ contactId: CONTACT_ID, ghl: "active" }], "2026-12-10T03:00:00Z");
    assert.deepEqual(result, { changed: 0, recorded: 1 });
    const row = await database.prepare("SELECT status, ghl_status, migrated_live_at FROM player_contacts WHERE contact_id = ?").bind(CONTACT_ID).first<{ status: string; ghl_status: string | null; migrated_live_at: string | null }>();
    assert.deepEqual({ ...row }, { status: "onboarding", ghl_status: "active", migrated_live_at: null });
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_status_events").first("n"), 0, "no status event");
  });
});

test("a GHL failure on the contact read never blocks setup: the account is created, no row, and the event is logged", async () => {
  await setup(async ({ database, flow }) => {
    // The copy's read is the first contact read of setup; GHL retries a 503, so every try of that one read fails. The WhatsApp identity check after it succeeds.
    ghl.failReads = 3;
    const events: string[] = [];
    const result = await quietly(async () => { console.error = (line: unknown) => { events.push(String(line)); }; return activatePlan(flow, ID); });
    assert.equal(result, "activated", "setup still finishes");
    assert.equal((await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?").bind(ID).first<{ ghl_contact_id: string }>())?.ghl_contact_id, CONTACT_ID, "the contact is linked");
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_contacts WHERE contact_id = ?").bind(CONTACT_ID).first("n"), 0, "no copy: the nightly sync adds it");
    assert.ok(events.some(line => line.includes("new_flow_copy_failed")), "the failure is logged");
    assert.ok(contactReads() > 0);
  });
});

test("QA F1: a new-flow player whose GHL contact says Paused or Completed at setup is added as Onboarding: no Paused badge or tab, no pause, check-ins still run", async () => {
  for (const [label, contact, seen] of [
    ["Paused", { ...CONTACT, customFields: [{ id: "f-ps", value: "Pause" }] }, "paused"],
    ["Completed", { ...CONTACT, tags: ["program_completed"] }, "completed"],
  ] as const) {
    await setup(async ({ database, flow }) => {
      ghl.contact = contact;
      assert.equal(await quietly(() => activatePlan(flow, ID)), "activated", label);
      const row = await database.prepare("SELECT status, ghl_status FROM player_contacts WHERE contact_id = ?").bind(CONTACT_ID).first<{ status: string; ghl_status: string | null }>();
      assert.deepEqual({ ...row }, { status: "onboarding", ghl_status: seen }, `${label} in GHL: the portal's own status, GHL's only recorded as seen`);
      assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_pause WHERE contact_id = ?").bind(CONTACT_ID).first("n"), 0, `${label}: no pause`);
      // Live and paid: the weekly check-in still goes out (checkins.ts skips only Paused or Completed contacts).
      await paid(database);
      await database.prepare("INSERT INTO payment_plan_extras (submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT (submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at").bind(ID, "2026-11-01T00:00:00Z").run();
      const counts = await quietly(() => runCheckinJobs({ ...flow, mailer: async () => undefined }));
      assert.equal(counts.checkinsSent + counts.checkinsSkipped, 1, `${label}: a check-in cycle for the player`);
      assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM checkins WHERE account_id = ?").bind(ACCOUNT.id).first("n"), 1);
    });
  }
});

test("issue #532: the sync adds no contact, new-flow or migrated, whatever GHL says", async () => {
  const { proxy, database } = await importWorld();
  try {
    const world = fakeGhl([person("c-seed", "Sid", "Seed", { tags: ACTIVE })]);
    await seedPlayers(configFor(world), database, { id: "admin-1" }, [{ contactId: "c-seed", status: "active" }]);
    await database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,version,submitted_by_user_id,submitted_by_email,flow_version)
      VALUES ('s-nf', 't', 't', 't', 'nf@example.test', 'c-nf', '{}', '[]', 'funds_received', 1, 'admin-1', 'admin-1@example.test', 2)`).run();
    world.contacts.push(person("c-nf", "New", "Flow", { tags: ACTIVE, ps: "Pause" }), person("c-m", "Mig", "Rated", { tags: ACTIVE, ps: "Pause" }), person("c-mc", "Mia", "Done", { tags: ["program_completed"] }));
    assert.equal((await quietly(() => runSync(database, "cron", async () => configFor(world)))).status, "done");
    assert.deepEqual(await statuses(database), { "c-seed": "active" });
  } finally { await proxy.dispose(); }
});

test("QA F2: setup reads the player's GHL contact once (the copy's read is re-used by the WhatsApp recipient checks)", async () => {
  await setup(async ({ flow }) => {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.equal(contactReads(), 1, `one contact read at setup (${ghl.calls.join(", ")})`);
  });
});

test("QA round 2, F2: a fresh invited account (set-password and acceptance-letter WhatsApp checks) also reads the contact once", async () => {
  await setup(async ({ database, flow }) => {
    await database.batch([
      database.prepare("UPDATE account SET status = 'invited', password_hash = NULL WHERE id = ?").bind(ACCOUNT.id),
      database.prepare("DELETE FROM credential WHERE userId = ?").bind(ACCOUNT.id),
    ]);
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    const sent = await database.prepare("SELECT COUNT(*) AS n FROM scheduled_sends WHERE key IN (?, ?) AND completed_at IS NOT NULL").bind(`activation:whatsapp_set_password:${ID}`, `activation:whatsapp_letter:${ID}`).first<{ n: number }>();
    assert.equal(sent?.n, 2, "both WhatsApp steps ran");
    assert.equal(contactReads(), 1, `one contact read at setup (${ghl.calls.join(", ")})`);
  });
});

test("QA F3: the launch pilot picker leaves new-flow players out and refuses to tick one; migrated players stay", async () => {
  await setup(async ({ database, flow }) => {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('admin-516','Admin','admin-516@example.test','admin','active',1,0,0)").run();
    await database.prepare("INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, migrated_live_at) VALUES ('c-mig', 'Mig', 'Rated', 'mig@example.test', 'active', '{}', 'test', 't', 't', 't')").run();
    const ids = (await launchPilotList(database)).map(row => row.contactId);
    assert.ok(ids.includes("c-mig"), "a migrated player is listed");
    assert.equal(ids.includes(CONTACT_ID), false, "the new-flow player is not");
    await assert.rejects(setLaunchPilot(database, CONTACT_ID, true, "admin-516"), (error: unknown) => error instanceof PilotError && error.status === 404);
    assert.deepEqual(await setLaunchPilot(database, "c-mig", true, "admin-516"), { picked: true, changed: true });
  });
});

/** The stub's config, for calls that need one synchronously in an assertion. */
function ghlConfigSync() { return { token: "test-token", locationId: "loc", contactType: "customer", baseUrl: STUB }; }

/** A player login for the account-linked fixtures. */
const addAccount = (database: D1Database, id: string, status = "active") => database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES (?,?,?,'player',?,1,0,0)")
  .bind(id, id, `${id}@example.test`, status).run();
/** A flow-2 registration on the account only (no contact ID on it): the player is new-flow through their login link (`player_account_contacts`). */
const accountOnlyFlow2 = (database: D1Database, id: string, accountId: string) => database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,version,submitted_by_user_id,submitted_by_email,flow_version,player_account_id)
  VALUES (?, 't', 't', 't', ?, NULL, '{}', '[]', 'funds_received', 1, 'admin-1', 'admin-1@example.test', 2, ?)`).bind(id, `${accountId}@example.test`, accountId).run();
const link = (database: D1Database, accountId: string, contactId: string) => database.prepare("INSERT INTO player_account_contacts (account_id, contact_id, created_by) VALUES (?, ?, 'test')").bind(accountId, contactId).run();

test("QA round 2: an account-linked flow-2 player is never migrated and the sync never applies GHL Paused, Completed or Active; a migrated control still follows GHL", async () => {
  const { proxy, database } = await importWorld();
  try {
    await addAccount(database, "acc-al");
    await accountOnlyFlow2(database, "s-al", "acc-al");
    await link(database, "acc-al", "c-al");
    // The seed adds the migrated control Paused; the account-linked player comes in by Import by email as Onboarding (issue #532: the sync adds nobody).
    const world = fakeGhl([person("c-seed", "Sid", "Seed", { tags: ACTIVE }), person("c-m", "Mig", "Rated", { tags: ACTIVE, ps: "Pause" }), person("c-al", "Acc", "Linked", { tags: ACTIVE, ps: "Pause" })]);
    await seedPlayers(configFor(world), database, { id: "admin-1" }, [{ contactId: "c-seed", status: "active" }, { contactId: "c-m", status: "paused" }]);
    await quietly(() => applyEmailImport(configFor(world), database, { id: "admin-1" }, { contactId: "c-al", status: "onboarding" }));
    const sync = async () => assert.equal((await quietly(() => runSync(database, "cron", async () => configFor(world)))).status, "done");
    const row = (id: string) => database.prepare("SELECT status, ghl_status, migrated_live_at FROM player_contacts WHERE contact_id = ?").bind(id).first<{ status: string; ghl_status: string | null; migrated_live_at: string | null }>();
    const events = (id: string) => database.prepare("SELECT COUNT(*) AS n FROM player_status_events WHERE contact_id = ?").bind(id).first("n");
    await sync();
    assert.equal((await row("c-al"))?.status, "onboarding", "added as Onboarding");
    assert.equal((await row("c-al"))?.migrated_live_at, null, "never migrated (migratedLiveSql through the account link)");
    assert.equal((await row("c-m"))?.status, "paused");
    assert.ok((await row("c-m"))?.migrated_live_at, "the control is migrated");
    for (const [label, change, ghlStatus] of [["Completed", { tags: ["program_completed"], customFields: [] }, "completed"], ["Paused", { tags: ACTIVE, customFields: [{ id: "ps", value: "Paused" }] }, "paused"], ["Active", { tags: ACTIVE, customFields: [] }, "active"]] as const) {
      for (const contact of world.contacts.filter(contact => contact.id !== "c-seed")) Object.assign(contact, change);
      await sync();
      assert.deepEqual({ ...(await row("c-al")) }, { status: "onboarding", ghl_status: ghlStatus, migrated_live_at: null }, `${label} in GHL: recorded, never applied to the new-flow player`);
      assert.equal((await row("c-m"))?.status, ghlStatus, `${label} in GHL: the migrated control follows`);
    }
    assert.equal(await events("c-al"), 0, "no status event for the new-flow player");
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_pause WHERE contact_id = 'c-al'").first("n"), 0, "no pause for the new-flow player");
    assert.equal(await events("c-m"), 3, "the control: three GHL moves");
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_pause WHERE contact_id = 'c-m' AND resumed_at IS NULL").first("n"), 0, "the control's pause opened and closed");
  } finally { await proxy.dispose(); }
});

test("QA round 2: every migrated read uses the shared new-flow rule, so an account-linked flow-2 row with a stray migration date and Paused stays new-flow", async () => {
  const { proxy, database } = await importWorld();
  try {
    await addAccount(database, "acc-al", "invited");
    await addAccount(database, "acc-m", "invited");
    await accountOnlyFlow2(database, "s-al", "acc-al");
    const level = JSON.stringify({ level: "Semi pro" });
    await database.prepare(`INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, migrated_live_at)
      VALUES ('c-al', 'Acc', 'Linked', 'acc-al@example.test', 'paused', ?1, 'test', 't', 't', 't'), ('c-m', 'Mig', 'Rated', 'acc-m@example.test', 'paused', ?1, 'test', 't', 't', 't')`).bind(level).run();
    await link(database, "acc-al", "c-al");
    await link(database, "acc-m", "c-m");
    assert.equal(await readMigratedLiveAt(database, "acc-al"), null, "readMigratedLiveAt (paid Home's migrated flag, the old-flow live fallback)");
    assert.equal(await readMigratedLiveAt(database, "acc-m"), "t");
    assert.equal(await readOnlyMembership(database, "c-al"), null, "readOnlyMembership (Me self-service)");
    assert.equal(await readOnlyMembership(database, "c-m"), "paused");
    assert.equal(await readOnlyAccount(database, "acc-al"), null);
    assert.equal(await readOnlyAccount(database, "acc-m"), "paused");
    // Issue #635: the GHL tier is read for every player (it comes before the plan's), so the new-flow login has its stored tier too.
    assert.deepEqual([await accountTier(database, "acc-al", null), await accountTier(database, "acc-m", null)], ["Semi pro", "Semi pro"], "accountTier");
    assert.deepEqual(await migratedLocks(database, "acc-al"), [], "no migrated locks");
    assert.deepEqual(await launchCounts(database), { finished: 0, total: 1, pilots: 0 }, "the launch denominator counts the migrated login only");
    assert.equal((await launchAccount(database, "acc-al@example.test")).kind, "none", "the flow-2 login cannot launch");
    assert.equal((await launchAccount(database, "acc-m@example.test")).kind, "eligible");
  } finally { await proxy.dispose(); }
});

/** The registration's `created_at` moved by `ms` (ISO), for rows added before or after it. */
const aroundRegistration = async (database: D1Database, ms: number) =>
  new Date(Date.parse((await database.prepare("SELECT created_at FROM onboarding_submissions WHERE id = ?").bind(ID).first<{ created_at: string }>())!.created_at) + ms).toISOString();

test("QA round 2, insert order: a row the sync added (as migrated, Paused) after the registration and before setup linked it is reset at setup and never applied by the sync after", async () => {
  await setup(async ({ database, flow }) => {
    const added = await aroundRegistration(database, 60_000);
    await database.batch([
      database.prepare(`INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, migrated_live_at, ghl_status, ghl_status_rule)
        VALUES (?, 'Pay', 'Awaiting', ?, 'paused', '{}', 'sync', ?3, ?3, ?3, 'paused', 1)`).bind(CONTACT_ID, ACCOUNT.email, added),
      database.prepare("INSERT INTO player_pause (id, contact_id, reason, started_at, actor_user_id) VALUES ('pause-516', ?, 'Changed in GHL', 't', 'ghl_sync')").bind(CONTACT_ID),
    ]);
    ghl.contact = { ...CONTACT, customFields: [{ id: "f-ps", value: "Pause" }] };
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    const row = () => database.prepare("SELECT status, migrated_live_at FROM player_contacts WHERE contact_id = ?").bind(CONTACT_ID).first<{ status: string; migrated_live_at: string | null }>();
    assert.deepEqual({ ...(await row()) }, { status: "onboarding", migrated_live_at: null }, "reset to a new-flow player's state");
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_pause WHERE contact_id = ? AND resumed_at IS NULL").bind(CONTACT_ID).first("n"), 0, "the GHL pause is closed");
    for (const ghlStatus of ["completed", "paused", "active"] as const) {
      await syncGhlStatuses(database, [{ contactId: CONTACT_ID, ghl: ghlStatus }], "2026-12-10T03:00:00Z");
      assert.equal((await row())?.status, "onboarding", `GHL ${ghlStatus}: never applied after setup`);
    }
  });
});

test("QA round 2: a status the portal set for a new-flow player (no migration date) is left alone at a later link", async () => {
  await setup(async ({ database, flow }) => {
    await database.prepare(`INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, migrated_live_at)
      VALUES (?, 'Pay', 'Awaiting', ?, 'paused', '{}', ?, 't', 't', NULL)`).bind(CONTACT_ID, ACCOUNT.email, NEW_FLOW_COPY_SOURCE).run();
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.equal(await database.prepare("SELECT status FROM player_contacts WHERE contact_id = ?").bind(CONTACT_ID).first("status"), "paused");
  });
});

test("Opus QA O1: a long-standing migrated player (row older than the flow-2 registration) is left as it is at setup, with a warning for staff", async () => {
  await setup(async ({ database, flow }) => {
    const added = await aroundRegistration(database, -30 * 86_400_000);
    await database.prepare(`INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, migrated_live_at, ghl_status, ghl_status_rule)
      VALUES (?, 'Pay', 'Awaiting', ?, 'active', '{}', 'seed', ?3, ?3, ?3, 'active', 1)`).bind(CONTACT_ID, ACCOUNT.email, added).run();
    const warnings: string[] = [];
    const result = await quietly(async () => { console.warn = (line: unknown) => { warnings.push(String(line)); }; return activatePlan(flow, ID); });
    assert.equal(result, "activated");
    const row = await database.prepare("SELECT status, migrated_live_at FROM player_contacts WHERE contact_id = ?").bind(CONTACT_ID).first<{ status: string; migrated_live_at: string | null }>();
    assert.deepEqual({ ...row }, { status: "active", migrated_live_at: added }, "the migrated player's status and migration date are kept");
    assert.ok(warnings.some(line => { const parsed = JSON.parse(line) as { event?: string; contactId?: string }; return parsed.event === "new_flow_on_migrated_row" && parsed.contactId === CONTACT_ID; }), "the warning names the contact");
  });
});
