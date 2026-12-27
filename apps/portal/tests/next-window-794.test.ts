import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PaidHomeView } from "../src/components/paid-home";
import { NEXT_WINDOW_DRAFT_FAILED, nextWindowMessage, windowsLine } from "../src/lib/next-window";
import type { PlanWindows } from "../src/lib/next-window";
import { changeTitle } from "../src/lib/player-detail";
import { SUPPORT_PREFILL, supportContextOf, teamThreadSends, threadStart } from "../src/lib/support-target";
import { activityPage } from "../src/server/activity-log";
import { adminNextWindow, nextWindowDraft, nextWindowStart, playerNextWindow } from "../src/server/next-window";
import { saveNextWindow } from "../src/server/next-window-admin";
import { paidHome } from "../src/server/paid-home";
import { seedContactId, seedEmail, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { playerChanges } from "../src/server/player-edit";
import { accountForContact, setPlayerStage } from "../src/server/player-stage";
import { accountTier } from "../src/server/player-tier";
import { seedTestPriceList } from "./onboarding-fixtures";
import { openPortalDb } from "./portal-db";

/*
 * Issue #794 (epic #787): a completed player asks for another window from Home. Here: which button and price the player gets, what the message holds, who may set the placed setting
 * and the price, and that neither notifies the player. The page itself, with both messaging switches on and off, is checked in the browser.
 */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-12-26T10:00:00Z"), ZONE = "Europe/London", ORIGIN = "http://localhost:3000", STATE = "funds_received" as const;
const ID = `seed-pay-${STATE}`, CONTACT = seedContactId(STATE), SUBMISSION = seedSubmissionId(STATE);
const ADMIN = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };

async function world(status: "active" | "paused" | "completed" = "completed") {
  const opened = await openPortalDb(), { database } = opened;
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,'admin','active',1)").bind(ADMIN.id, "Lore", "lore@example.test").run();
  await run(seedPlayerSql(STATE, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2027-01-27" }));
  await database.prepare("UPDATE payment_plans SET playing_level = 'Semi Pro', profile_json = ? WHERE submission_id = ?").bind(JSON.stringify({ positions: ["RW", "ST"] }), SUBMISSION).run();
  await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at, club_outreach_started_at) VALUES (?1, ?2, ?2) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = ?2, club_outreach_started_at = ?2").bind(SUBMISSION, "2026-11-01T00:00:00Z").run();
  await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES (?1,'Wim','Winger',?3,?2,'portal','t','t') ON CONFLICT(contact_id) DO UPDATE SET status = excluded.status, email = excluded.email").bind(CONTACT, status, seedEmail(STATE)).run();
  const home = () => paidHome({ database, zone: ZONE, now: () => NOW }, { id: ID, name: "Wim Winger" }, { positions: [], passports: [] }, undefined);
  const save = async (body: unknown, { user = ADMIN as object | null, contact = CONTACT, origin = ORIGIN } = {}) => {
    const request = new Request(`${ORIGIN}/api/players/${contact}/next-window`, { method: "PUT", headers: { origin, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify(body) });
    const response = await saveNextWindow(request, { database, now: () => NOW }, user as never, contact);
    return { status: response.status, body: await response.json() as { error?: string; placed?: string; priceMinor?: number | null } };
  };
  const count = async (table: string) => (await database.prepare(`SELECT count(*) AS n FROM ${table}`).first<number>("n"))!;
  const signed = () => setPlayerStage({ database, now: () => NOW }, ADMIN, CONTACT, 5);
  return { ...opened, run, home, save, count, signed, draft: () => nextWindowDraft(database, { id: ID, name: "Wim Winger" }, []) };
}
const markup = (home: Awaited<ReturnType<typeof paidHome>>) => renderToStaticMarkup(createElement(PaidHomeView, { home }));

test("the button follows the Signed stage, then the admin's setting; the price is the player's own, else €1,200 when placed, else none at all", async () => {
  const s = await world();
  try {
    const talk = await s.home();
    assert.deepEqual(talk.nextWindow, { label: "Talk to us about your next window" });
    assert.ok(markup(talk).includes("Talk to us about your next window") && !JSON.stringify(talk).includes("€") && !markup(talk).includes("€"), "no price in the data or the page");

    await s.save({ priceMinor: 95_050 });
    assert.deepEqual((await s.home()).nextWindow, { label: "Talk to us about your next window", price: "€950.50" });
    await s.save({ priceMinor: null });
    assert.deepEqual((await s.home()).nextWindow, { label: "Talk to us about your next window" }, "removed again");

    assert.equal((await s.signed()).ok, true);
    const placed = await s.home();
    assert.deepEqual(placed.nextWindow, { label: "Start my next window", price: "€1,200" });
    assert.match(markup(placed), /€1,200[\s\S]*href="\/player\/messages\/team\?from=next-window"[^>]*>Start my next window</);
    await s.save({ priceMinor: 100_000 });
    assert.deepEqual((await s.home()).nextWindow, { label: "Start my next window", price: "€1,000" });
    assert.deepEqual(await playerNextWindow(s.database, ID), { placed: true, priceMinor: 100_000 });

    await s.save({ placed: "not_placed", priceMinor: null });
    assert.deepEqual((await s.home()).nextWindow, { label: "Talk to us about your next window" }, "not placed over Signed");
    await s.save({ placed: "stage" });
    assert.deepEqual((await s.home()).nextWindow, { label: "Start my next window", price: "€1,200" });
  } finally { await s.proxy.dispose(); }
});

for (const status of ["active", "paused"] as const) {
  test(`${status}: no button, no price and no message, even when placed with a price`, async () => {
    const s = await world(status);
    try {
      await s.save({ placed: "placed", priceMinor: 90_000 });
      const home = await s.home();
      assert.equal("nextWindow" in home, false);
      assert.ok(!markup(home).includes("next window") && !markup(home).includes("€900"));
      assert.equal(await s.draft(), null);
    } finally { await s.proxy.dispose(); }
  });
}

test("the message holds the player's details, with the price only when one shows; opening it writes nothing", async () => {
  const s = await world();
  try {
    await s.database.prepare(`INSERT INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version, created_at, updated_at)
      VALUES (?, 'leaning_one', 0, '2026-07', 'Semi Pro', 'game_time', 6, 'Entry Pro', 'half_season', 'full', 't', 't')`).bind(SUBMISSION).run();
    const tables = ["messages", "notifications", "plan_payments", "plan_invoices", "payment_links", "plan_events", "audit_events"], counts = () => Promise.all(tables.map(s.count)), before = await counts();
    const details = "Name: Wim Winger\nPosition: Right Winger, Striker\nLevel: Semi Pro\nLast window: Mid 2026 (Jun to Sep)";
    assert.equal(await s.draft(), `I'd like to talk about my next window.\n\n${details}`);
    await s.home();
    assert.deepEqual(await counts(), before);
    await s.save({ placed: "placed" });
    assert.equal(await s.draft(), `I'd like to start my next window.\n\n${details}\nPrice: €1,200`);
  } finally { await s.proxy.dispose(); }
});

test("a line with no data is left out", () => {
  const nobody = { name: " ", positions: [], level: null, windows: null };
  assert.equal(nextWindowMessage({ placed: false, priceMinor: null }, nobody), "I'd like to talk about my next window.");
  assert.equal(nextWindowMessage({ placed: true, priceMinor: 120_000 }, { ...nobody, name: "Wim" }), "I'd like to start my next window.\n\nName: Wim\nPrice: €1,200");
});

test("the plan's windows: window 1 is the last window of a One Window plan; a Two Window plan sends its own windows, as the last one played is not recorded", async () => {
  const plan: PlanWindows = { package: "one_window", windows: "Winter 2026", window1: "2026-01" };
  assert.deepEqual(windowsLine(plan), ["Last window", "Early 2026 (Jan to Mar)"]);
  assert.deepEqual(windowsLine({ ...plan, window1: null }), ["Last window", "Winter 2026"], "saved without a pathway");
  assert.deepEqual(windowsLine({ ...plan, package: "two_window", windows: "Early 2026 (Jan to Mar) and window 2" }), ["Windows on my plan", "Early 2026 (Jan to Mar) and window 2"]);
  const s = await world();
  try {
    await s.database.prepare("UPDATE payment_plans SET package = 'two_window', windows = 'Early 2026 (Jan to Mar) and window 2' WHERE submission_id = ?").bind(SUBMISSION).run();
    await s.database.prepare("INSERT INTO player_windows(submission_id, preferred_window, updated_at) VALUES (?, '2026-07', 't')").bind(SUBMISSION).run();
    const draft = await s.draft();
    assert.match(draft!, /\nWindows on my plan: Early 2026 \(Jan to Mar\) and window 2$/);
    assert.doesNotMatch(draft!, /Last window|Mid 2026/, "a preference is not a window played");
  } finally { await s.proxy.dispose(); }
});

test("the level is the plan's: the one an admin set for matching never shows, and with no plan level there is no line", async () => {
  const s = await world();
  try {
    await s.database.prepare("UPDATE player_contacts SET list_json = ? WHERE contact_id = ?").bind(JSON.stringify({ level: "Mid-Level Pro" }), CONTACT).run();
    await s.database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_at, created_by) VALUES (?, ?, 't', 'test')").bind(ID, CONTACT).run();
    assert.equal(await accountTier(s.database, ID, "Semi Pro"), "Mid-Level Pro", "the level matching uses");
    assert.match((await s.draft())!, /\nLevel: Semi Pro\n/);
    assert.doesNotMatch((await s.draft())!, /Mid-Level Pro/);
    await s.database.prepare("UPDATE payment_plans SET playing_level = NULL WHERE submission_id = ?").bind(SUBMISSION).run();
    assert.doesNotMatch((await s.draft())!, /Level|Mid-Level Pro/);
  } finally { await s.proxy.dispose(); }
});

// Issue #722: sibling A registered with the guardian's details, so the match put A's newer registration on B's contact. B has no login link, only their own registration.
test("a family contact: the admin's save is refused and writes nothing, and a sibling gets no card and no message from the other's Completed; its own player still does", async () => {
  const s = await world();
  try {
    const A = "seed-pay-proof_uploaded", sibling = { id: A, name: "Sam Sibling" };
    await s.run(seedPlayerSql("proof_uploaded", { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2027-01-27" }));
    await s.database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = ?, submitted_at = '2027-01-01T00:00:00Z' WHERE id = ?").bind(CONTACT, seedSubmissionId("proof_uploaded")).run();
    assert.equal(await accountForContact(s.database, CONTACT), A, "the page's contact leads to A");
    const refused = await s.save({ placed: "placed", priceMinor: 90_000 });
    assert.deepEqual([refused.status, refused.body.error], [409, "This contact may belong to a family member, so the setting cannot be saved here."]);
    assert.deepEqual([await s.count("player_next_window"), await s.count("audit_events")], [0, 0]);
    assert.equal(await adminNextWindow(s.database, A, CONTACT), null, "no card on the page");

    await s.database.prepare("INSERT INTO player_next_window(account_id, placed, price_minor, updated_at, updated_by) VALUES (?, 'placed', 90000, 't', 'admin-1')").bind(A).run();
    const home = await paidHome({ database: s.database, zone: ZONE, now: () => NOW }, sibling, { positions: [], passports: [] }, undefined);
    assert.equal("nextWindow" in home, false);
    assert.ok(!markup(home).includes("next window") && !markup(home).includes("€900"));
    assert.equal(await nextWindowDraft(s.database, sibling, []), null);
    assert.ok((await s.home()).nextWindow && await s.draft(), "B, matched by their own email");
  } finally { await s.proxy.dispose(); }
});

test("a completed player with a login link and another stored email still has the card, the message and the admin's setting", async () => {
  const s = await world();
  try {
    await s.database.prepare("UPDATE player_contacts SET email = 'parent@example.test' WHERE contact_id = ?").bind(CONTACT).run();
    assert.equal("nextWindow" in await s.home(), false, "neither the link nor the email");
    await s.database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_at, created_by) VALUES (?, ?, 't', 'test')").bind(ID, CONTACT).run();
    assert.equal((await s.save({ placed: "placed" })).status, 200);
    assert.deepEqual((await s.home()).nextWindow, { label: "Start my next window", price: "€1,200" });
    assert.match((await s.draft())!, /^I'd like to start my next window\./);
  } finally { await s.proxy.dispose(); }
});

test("the thread page opens unless both messaging switches are off; then the Messages tab gets the button's link", () => {
  for (const [live, support] of [[true, true], [true, false], [false, true]]) assert.equal(teamThreadSends(live, support, "next-window"), null);
  assert.equal(teamThreadSends(false, false, "next-window"), "/player/messages?from=next-window");
  for (const from of ["released", null] as const) assert.equal(teamThreadSends(false, false, from), "/player/messages");
});

test("a message that cannot be read leaves the composer empty with a line, and logs the event name only", async () => {
  const s = await world(), logged: unknown[] = [], real = console.error;
  console.error = (...line: unknown[]) => { logged.push(...line); };
  try {
    const start = (database: D1Database) => nextWindowStart(database, { id: ID, name: "Wim Winger" }, []);
    assert.deepEqual(await start(s.database), { prefill: await s.draft(), note: "" });
    const broken = { prepare: () => { throw new Error("secret detail"); } } as unknown as D1Database;
    assert.deepEqual(await start(broken), { prefill: "", note: NEXT_WINDOW_DRAFT_FAILED });
    assert.deepEqual(logged, ['{"event":"next_window_draft_failed"}']);
  } finally { console.error = real; await s.proxy.dispose(); }
});

test("the thread starts with the next window message with the setting on or off; without one, or for the other screens, nothing changes", () => {
  const from = supportContextOf("next-window");
  assert.equal(from, "next-window");
  for (const support of [true, false]) {
    assert.deepEqual(threadStart(from, support, "DRAFT"), { context: "next-window", prefill: "DRAFT" });
    assert.deepEqual(threadStart(from, support, null), { context: null, prefill: "" }, "not completed: the link is typed by hand");
    assert.deepEqual(threadStart(null, support, null), { context: null, prefill: "" });
  }
  assert.deepEqual(threadStart("released", true, null), { context: "released", prefill: SUPPORT_PREFILL.released });
  assert.deepEqual(threadStart("released", false, null), { context: null, prefill: "" });
});

test("only an admin changes the price or the placed setting; every refusal and every bad value writes nothing", async () => {
  const s = await world();
  try {
    const user = (role: string, extra = {}) => ({ id: `${role}-1`, role, status: "active", mustChangePassword: false, ...extra });
    const hubs = ["administration", "recruitment", "creatives", "highlight_editors"];
    for (const who of [user("staff", { hubs }), user("closer", { hubs: ["closers"] }), { ...user("player"), id: ID }, user("parent"), user("partner"), { ...ADMIN, mustChangePassword: true }]) {
      for (const body of [{ priceMinor: 100 }, { placed: "placed" }]) assert.equal((await s.save(body, { user: who })).status, 403, `${who.role} ${JSON.stringify(body)}`);
    }
    for (const who of [null, { ...ADMIN, status: "disabled" }]) assert.equal((await s.save({ placed: "placed" }, { user: who })).status, 401);
    assert.equal((await s.save({ placed: "placed" }, { origin: "https://evil.example" })).status, 403);
    assert.equal((await s.save({ placed: "placed" }, { contact: "nobody" })).status, 404);
    for (const body of [null, {}, { placed: "signed" }, { priceMinor: 0 }, { priceMinor: -1 }, { priceMinor: 1.5 }, { priceMinor: 5_000_001 }, { priceMinor: "1200" }, { placed: "placed", stage: 5 }, { placed: "placed", priceMinor: 0 }]) {
      const refused = await s.save(body);
      assert.equal(refused.status, 400, JSON.stringify(body)); assert.ok(refused.body.error);
    }
    assert.equal(await s.count("player_next_window"), 0);
    assert.equal(await s.count("audit_events"), 0);
    assert.equal((await s.save({ priceMinor: 5_000_000 })).status, 200, "the limit itself");
  } finally { await s.proxy.dispose(); }
});

test("a change records who, when, from and to, shows in both activity logs, changes only what was sent, and neither moves the stage nor notifies the player", async () => {
  const s = await world();
  try {
    const notices = await s.count("notifications"), stages = await s.count("player_stage_history");
    const first = await s.save({ placed: "placed" });
    assert.deepEqual({ placed: first.body.placed, priceMinor: first.body.priceMinor }, { placed: "placed", priceMinor: null });
    const second = await s.save({ priceMinor: 100_000 });
    assert.deepEqual({ placed: second.body.placed, priceMinor: second.body.priceMinor }, { placed: "placed", priceMinor: 100_000 }, "the placed setting stays");
    await s.save({ placed: "placed", priceMinor: 100_000 });
    const { results } = await s.database.prepare("SELECT actor_user_id, created_at, metadata_json FROM audit_events ORDER BY rowid").all<{ actor_user_id: string; created_at: string; metadata_json: string }>();
    assert.deepEqual(results.map(row => ({ ...row, metadata_json: JSON.parse(row.metadata_json) as unknown })), [
      { actor_user_id: ADMIN.id, created_at: new Date(NOW).toISOString(), metadata_json: { contactId: CONTACT, fields: ["Next window: placed"], from: "stage", to: "placed" } },
      { actor_user_id: ADMIN.id, created_at: new Date(NOW).toISOString(), metadata_json: { contactId: CONTACT, fields: ["Next window: price"], from: null, to: 100_000 } },
    ], "the same values again record nothing");
    assert.deepEqual((await playerChanges(s.database, CONTACT)).map(changeTitle).sort(), ["Edited player details: Next window: placed by Lore", "Edited player details: Next window: price by Lore"]);
    assert.ok(JSON.stringify(await activityPage(s.database, { contactId: CONTACT, page: 1, size: 50 })).includes("Next window: price"));
    assert.equal(await s.count("notifications"), notices);
    assert.equal(await s.count("player_stage_history"), stages);
    assert.equal(await s.count("player_stages"), 0);
  } finally { await s.proxy.dispose(); }
});
