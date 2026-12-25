import assert from "node:assert/strict";
import test from "node:test";
import { adminWindows, answerWindowRoute, playerWindowAlert, saveWindowDatesRoute } from "../src/server/player-windows";
import type { AdminDeps } from "../src/server/player-windows";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #141: POST /api/player/window and PUT /api/players/[id]/window against a local D1. Every refusal changes nothing; each write re-checks its rules at write time
 * (the purge, re-gate and stale-form races run their change between the route's read and its write).
 */
const NOW = Date.parse("2027-02-01T10:00:00Z"), APP = "http://localhost:3000";
const ADMIN = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
const CLOSER = { id: "closer-1", role: "closer", status: "active", mustChangePassword: false };
const PARENT = { id: "parent-1", role: "parent", status: "active", mustChangePassword: false };
const player = (state: SeedState | string) => ({ id: state.startsWith("legacy") || state.startsWith("sib") ? state : `seed-pay-${state}`, role: "player", status: "active", mustChangePassword: false });
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };
const request = (method: string, body: unknown, path = "/api/player/window") => new Request(`${APP}${path}`, { method, headers: { origin: APP, "content-type": "application/json" }, body: JSON.stringify(body) });

async function seeded() {
  const { database, proxy } = await openPortalDb();
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of ["funds_received", "awaiting_payment", "funds_received_split"] as const) await run(seedPlayerSql(state, { passwordHash: "hash", now: "2026-06-01T00:00:00.000Z", offerExpiresOn: "2026-06-10" }));
  // Double Window: funds_received and awaiting_payment (gated). Single Window: funds_received_split.
  await database.prepare("UPDATE payment_plans SET package = 'two_window', activated_at = '2026-05-10T00:00:00.000Z' WHERE submission_id IN (?, ?)").bind(seedSubmissionId("funds_received"), seedSubmissionId("awaiting_payment")).run();
  await database.prepare(`INSERT INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version, created_at, updated_at)
    VALUES (?, 'committed_two', 0, '2027-01', 'Semi pro', 'game_time', 6, 'Low pro', 'half_season', 'two_only', 't', 't')`).bind(seedSubmissionId("funds_received")).run();
  const account = (id: string) => database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES (?,?,?,'player','active',1,0)").bind(id, id, `${id}@example.test`).run();
  const legacy = (id: string, accountId: string, contact: string, program: string, at: string, name = "Lee Gacy") => database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_user_id,submitted_by_email,player_account_id)
    VALUES (?,?,?,?,?,?,?,'[]','approved','closer-1','closer@example.test',?)`).bind(id, at, at, at, `${accountId}@example.test`, contact, JSON.stringify({ program, firstName: name.split(" ")[0], lastName: name.split(" ")[1] }), accountId).run();
  for (const id of ["legacy", "sib-a", "sib-b"]) await account(id);
  await legacy("legacy-sub", "legacy", "legacy-contact", "Double Window", "2026-03-01T00:00:00.000Z");
  await legacy("sib-a-sub", "sib-a", "sib-contact", "Double Window", "2026-03-01T00:00:00.000Z", "Ana Twin");
  await legacy("sib-b-sub", "sib-b", "sib-contact", "Double Window", "2026-03-02T00:00:00.000Z", "Bea Twin");
  const deps = (db: D1Database = database, known = true): AdminDeps => ({ database: db, now: () => NOW, contactKnown: async () => known });
  const put = (contact: string, body: unknown, user: unknown = ADMIN, db?: D1Database, known?: boolean) =>
    quietly(() => saveWindowDatesRoute(request("PUT", body, `/api/players/${contact}/window`), deps(db, known), user as typeof ADMIN, contact));
  const post = (user: unknown, body: unknown, db: D1Database = database) => quietly(() => answerWindowRoute(request("POST", body), { database: db, now: () => NOW }, user as typeof ADMIN));
  const windowRow = (submission: string) => database.prepare("SELECT first_window_ends_on, program_ends_on, preferred_window, answered_at, updated_by_user_id FROM player_windows WHERE submission_id = ?").bind(submission)
    .first<{ first_window_ends_on: string | null; program_ends_on: string | null; preferred_window: string | null; answered_at: string | null; updated_by_user_id: string | null }>();
  const events = async (submission: string, kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(submission, kind).all<{ detail_json: string }>()).results.map(item => JSON.parse(item.detail_json) as Record<string, unknown>);
  const count = async () => (await database.prepare("SELECT COUNT(*) AS n FROM player_windows").first<{ n: number }>())!.n;
  /** A database whose next batch first runs `race` (a change landing between the route's checks and its write). */
  const racing = (race: string): D1Database => new Proxy(database, {
    get(target, key) {
      if (key === "batch") return async (statements: D1PreparedStatement[]) => { await target.prepare(race).run(); return target.batch(statements); };
      const value = Reflect.get(target, key, target) as unknown;
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
  return { database, proxy, put, post, windowRow, events, count, racing };
}

const DATES = { firstWindowEndsOn: "2027-01-31", programEndsOn: "2027-03-17" };
const FUNDS = seedSubmissionId("funds_received"), FUNDS_CONTACT = seedContactId("funds_received");

test("player window API (local D1)", async t => {
  const env = await seeded();
  const { database, put, post, windowRow, events, count, racing } = env;
  try {
    await t.test("admin PUT refusals write nothing", async () => {
      assert.equal((await put("nobody", { submissionId: "x", ...DATES }, ADMIN, undefined, false)).status, 404, "unknown contact");
      assert.equal((await put("ghl-only", { submissionId: "x", ...DATES }, ADMIN, undefined, true)).status, 400, "a GHL-only player is not eligible");
      const single = seedSubmissionId("funds_received_split");
      assert.equal((await put(seedContactId("funds_received_split"), { submissionId: single, ...DATES })).status, 400, "Single Window");
      assert.equal((await put(FUNDS_CONTACT, { submissionId: FUNDS, firstWindowEndsOn: "2027-01-31" })).status, 400, "a missing field");
      assert.equal((await put(FUNDS_CONTACT, { submissionId: FUNDS, firstWindowEndsOn: "2027-02-30", programEndsOn: null })).status, 400, "an impossible date");
      const order = await put(FUNDS_CONTACT, { submissionId: FUNDS, firstWindowEndsOn: "2027-03-17", programEndsOn: "2027-01-31" });
      assert.equal(order.status, 400);
      assert.match(((await order.json()) as { error: string }).error, /program end must be on or after/);
      assert.equal((await put("legacy-contact", { submissionId: FUNDS, ...DATES })).status, 400, "a registration of another contact");
      assert.equal((await put(FUNDS_CONTACT, { submissionId: FUNDS, ...DATES }, player("funds_received"))).status, 403, "a player");
      assert.equal((await put(FUNDS_CONTACT, { submissionId: FUNDS, ...DATES }, CLOSER)).status, 403, "a closer");
      assert.equal((await put(FUNDS_CONTACT, { submissionId: FUNDS, ...DATES }, PARENT)).status, 403, "a parent");
      assert.equal((await put(FUNDS_CONTACT, { submissionId: FUNDS, ...DATES }, { ...ADMIN, mustChangePassword: true })).status, 403, "a password change first");
      assert.equal((await put(FUNDS_CONTACT, { submissionId: FUNDS, ...DATES }, null)).status, 401, "no session");
      assert.equal(await count(), 0);
      assert.deepEqual(await events(FUNDS, "window_dates_set"), []);
    });

    await t.test("before the dates: the admin card pre-fills, the player sees no alert", async () => {
      const [block] = await adminWindows(database, FUNDS_CONTACT);
      assert.deepEqual([block.programEndsOn, block.prefilled, block.plannedLabel, block.preferredLabel], ["2027-11-10", true, "Mid 2027 (Jun to Sep)", "No answer yet"]);
      assert.equal(await playerWindowAlert(database, player("funds_received").id, NOW), null);
      assert.deepEqual(await adminWindows(database, seedContactId("funds_received_split")), [], "Single Window: no card");
    });

    await t.test("admin saves the dates (logged once), the player answers (logged once)", async () => {
      assert.equal((await put(FUNDS_CONTACT, { submissionId: FUNDS, ...DATES })).status, 200);
      assert.equal((await put(FUNDS_CONTACT, { submissionId: FUNDS, ...DATES })).status, 200, "the same dates again");
      assert.deepEqual(await events(FUNDS, "window_dates_set"), [{ firstWindowEndsOn: "2027-01-31", programEndsOn: "2027-03-17" }], "an unchanged save is not logged again");
      const alert = (await playerWindowAlert(database, player("funds_received").id, NOW))!;
      assert.deepEqual([alert.state, alert.days, alert.selected, alert.submissionId], ["ask", 44, "2027-07", FUNDS], "44 days, the planned window pre-selected");
      assert.equal((await windowRow(FUNDS))!.preferred_window, null, "the pre-selection saves nothing");
      assert.equal((await post(CLOSER, { submissionId: FUNDS, window: "2027-07" })).status, 403);
      assert.equal((await post(PARENT, { submissionId: FUNDS, window: "2027-07" })).status, 403);
      assert.equal((await post({ ...player("funds_received"), mustChangePassword: true }, { submissionId: FUNDS, window: "2027-07" })).status, 403);
      assert.equal((await post(null, { submissionId: FUNDS, window: "2027-07" })).status, 401);
      assert.equal((await post(player("funds_received"), { submissionId: FUNDS, window: "2026-07" })).status, 400, "an ended window");
      assert.equal((await post(player("funds_received"), { submissionId: FUNDS, window: "2029-07" })).status, 400, "not one of today's options");
      assert.equal((await post(player("funds_received"), { submissionId: FUNDS, window: "2027-01" })).status, 400, "the first window that is done, although Early 2027 is open until 31 March");
      assert.equal((await post(player("funds_received"), { submissionId: "legacy-sub", window: "2027-07" })).status, 400, "another registration");
      assert.equal((await windowRow(FUNDS))!.preferred_window, null);
      const sent = await post(player("funds_received"), { submissionId: FUNDS, window: "2027-07" });
      assert.equal(sent.status, 200);
      assert.equal((await post(player("funds_received"), { submissionId: FUNDS, window: "2027-07" })).status, 200, "the same answer again");
      const saved = (await windowRow(FUNDS))!;
      assert.deepEqual([saved.preferred_window, saved.answered_at, saved.updated_by_user_id], ["2027-07", new Date(NOW).toISOString(), ADMIN.id]);
      assert.deepEqual(await events(FUNDS, "window_preferred"), [{ window: "2027-07" }], "the answer is logged once");
      assert.equal((await playerWindowAlert(database, player("funds_received").id, NOW))!.state, "answered");
      // An admin date change never touches the answer.
      assert.equal((await put(FUNDS_CONTACT, { submissionId: FUNDS, firstWindowEndsOn: "2027-01-31", programEndsOn: "2027-04-01" })).status, 200);
      assert.equal((await windowRow(FUNDS))!.preferred_window, "2027-07");
      const [block] = await adminWindows(database, FUNDS_CONTACT);
      assert.deepEqual([block.firstWindowEndsOn, block.programEndsOn, block.preferredLabel, block.prefilled], ["2027-01-31", "2027-04-01", "Mid 2027 (Jun to Sep)", false]);
    });

    await t.test("program ended: read only, POST 400; a cleared program end stays empty and hides the alert", async () => {
      await put(FUNDS_CONTACT, { submissionId: FUNDS, firstWindowEndsOn: "2026-12-01", programEndsOn: "2027-01-15" });
      const alert = (await playerWindowAlert(database, player("funds_received").id, NOW))!;
      assert.deepEqual([alert.state, alert.days, alert.preferredLabel], ["closed", 0, "Mid 2027 (Jun to Sep)"]);
      assert.equal((await post(player("funds_received"), { submissionId: FUNDS, window: "2028-01" })).status, 400);
      assert.equal((await windowRow(FUNDS))!.preferred_window, "2027-07");
      assert.equal((await put(FUNDS_CONTACT, { submissionId: FUNDS, firstWindowEndsOn: "2027-01-31", programEndsOn: null })).status, 200);
      assert.equal((await adminWindows(database, FUNDS_CONTACT))[0].programEndsOn, "", "no re-fill");
      assert.equal(await playerWindowAlert(database, player("funds_received").id, NOW), null);
    });

    await t.test("a payment-gated player sees no alert and cannot answer", async () => {
      const gated = seedSubmissionId("awaiting_payment");
      assert.equal((await put(seedContactId("awaiting_payment"), { submissionId: gated, ...DATES })).status, 200);
      assert.equal(await playerWindowAlert(database, player("awaiting_payment").id, NOW), null);
      assert.equal((await post(player("awaiting_payment"), { submissionId: gated, window: "2027-07" })).status, 400);
      assert.equal((await windowRow(gated))!.preferred_window, null);
    });

    await t.test("races between the check and the write change nothing", async () => {
      await put(FUNDS_CONTACT, { submissionId: FUNDS, ...DATES });
      // Re-gated: a payment proof rejection puts the registration back to awaiting payment.
      const regate = racing(`UPDATE onboarding_submissions SET status = 'awaiting_payment' WHERE id = '${FUNDS}'`);
      assert.equal((await post(player("funds_received"), { submissionId: FUNDS, window: "2028-01" }, regate)).status, 400);
      await database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(FUNDS).run();
      // Stale form: a newer registration became current.
      const newer = racing(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,player_account_id) VALUES ('newer','2027-01-20','2027-01-20','2027-01-20','n@example.test','{"program":"Double Window"}','[]','pending_review','seed-pay-funds_received')`);
      assert.equal((await post(player("funds_received"), { submissionId: FUNDS, window: "2028-01" }, newer)).status, 400);
      await database.prepare("DELETE FROM onboarding_submissions WHERE id = 'newer'").run();
      // Purged (the plan's two_window package is retained): both writes refused.
      const purge = racing(`UPDATE onboarding_submissions SET purged_at = '2027-02-01', answers_json = '{}' WHERE id = '${FUNDS}'`);
      assert.equal((await post(player("funds_received"), { submissionId: FUNDS, window: "2028-01" }, purge)).status, 400);
      await database.prepare("UPDATE onboarding_submissions SET purged_at = NULL WHERE id = ?").bind(FUNDS).run();
      assert.equal((await put(FUNDS_CONTACT, { submissionId: FUNDS, firstWindowEndsOn: "2027-01-10", programEndsOn: "2027-05-01" }, ADMIN, purge)).status, 400);
      await database.prepare("UPDATE onboarding_submissions SET purged_at = NULL WHERE id = ?").bind(FUNDS).run();
      const legacyPurge = racing("UPDATE onboarding_submissions SET purged_at = '2027-02-01', answers_json = '{}' WHERE id = 'legacy-sub'");
      assert.equal((await put("legacy-contact", { submissionId: "legacy-sub", ...DATES }, ADMIN, legacyPurge)).status, 400, "a legacy registration purged mid-save");
      await database.prepare("UPDATE onboarding_submissions SET purged_at = NULL, answers_json = ? WHERE id = 'legacy-sub'").bind(JSON.stringify({ program: "Double Window", firstName: "Lee", lastName: "Gacy" })).run();
      const saved = (await windowRow(FUNDS))!;
      assert.deepEqual([saved.first_window_ends_on, saved.program_ends_on, saved.preferred_window], ["2027-01-31", "2027-03-17", "2027-07"]);
      assert.equal(await windowRow("legacy-sub"), null);
    });

    await t.test("siblings on one contact: two blocks, saved separately, each sees only their own", async () => {
      const blocks = await adminWindows(database, "sib-contact");
      assert.deepEqual(blocks.map(block => block.name), ["Bea Twin", "Ana Twin"]);
      assert.equal((await put("sib-contact", { submissionId: "sib-a-sub", ...DATES })).status, 200);
      assert.equal(await windowRow("sib-b-sub"), null);
      assert.equal((await playerWindowAlert(database, "sib-b", NOW)), null);
      assert.equal((await playerWindowAlert(database, "sib-a", NOW))!.submissionId, "sib-a-sub");
      assert.equal((await post(player("sib-b"), { submissionId: "sib-a-sub", window: "2027-07" })).status, 400, "a sibling cannot answer for the other");
      assert.equal((await post(player("sib-a"), { submissionId: "sib-a-sub", window: NOT_SURE_VALUE })).status, 200);
      assert.equal((await windowRow("sib-a-sub"))!.preferred_window, "not_sure");
    });

    await t.test("deleting a legacy registration removes its window row (cascade)", async () => {
      assert.equal((await put("legacy-contact", { submissionId: "legacy-sub", ...DATES })).status, 200);
      assert.ok(await windowRow("legacy-sub"));
      // plan_events has no cascade: a cleanup removes them first, as the seed and e2e cleanups do.
      await database.prepare("DELETE FROM plan_events WHERE submission_id = 'legacy-sub'").run();
      await database.prepare("DELETE FROM onboarding_submissions WHERE id = 'legacy-sub'").run();
      assert.equal(await windowRow("legacy-sub"), null);
    });

    await t.test("a same-origin check guards both routes", async () => {
      const foreign = new Request(`${APP}/api/player/window`, { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" });
      assert.equal((await answerWindowRoute(foreign, { database }, player("funds_received"))).status, 403);
    });
  } finally { await env.proxy.dispose(); }
});
const NOT_SURE_VALUE = "not_sure";
