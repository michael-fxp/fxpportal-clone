import assert from "node:assert/strict";
import { refreshPlayer } from "../src/server/ghl-copy";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PaidHomeView } from "../src/components/paid-home";
import { balanceDueMessage, ghlBalance, ghlBalanceState, parseDueOn, parseEuroMinor, storedBalance } from "../src/lib/ghl-balance";
import { matchFieldDefs, PLAYING_LEVEL_FIELD_ID } from "../src/lib/players";
import { BALANCE_LOCK_TITLE, CONTACT_TEAM_HREF, SHORTLIST_SETTING } from "../src/lib/shortlist";
import { changeRequestStatus, fitContext, playerRequestRoute, requestLock, requestStatusRoute } from "../src/server/opportunity-requests";
import { paidHome } from "../src/server/paid-home";
import { playerIsLive } from "../src/server/player-stage";
import { runSync } from "../src/server/player-sync";
import { rowToPlayer } from "../src/server/players-store";
import { paymentState } from "../src/server/shortlist";
import { queryPlayers } from "../src/server/players-store";
import { getPlayerDetail } from "../src/server/player-detail";
import { parsePlayerQuery } from "../src/lib/player-query";
import { seedPlayerSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { seedTestPriceList } from "./onboarding-fixtures";
import { wizardSteps } from "../src/lib/player-wizard";
import { ACTIVE, FIELDS, configFor, fakeGhl, ghlFetch, importWorld, person, seedPlayers } from "./player-import-fixtures";
import type { FakeContact, FakeGhl } from "./player-import-fixtures";

Object.assign(globalThis, { React });

/*
 * Issue #501 (epic #500): a migrated player's balance from GHL ("FXP Total Price", "Total Amount Paid", "FXP Next Due Date"), stored in the contact copy by the import and
 * the sync. Owing locks Apply (whatever `shortlist_v1` is) with "Balance of €X due by <date>. Message the team or pay to unlock.", lists the item on Home's unlock card
 * (linking to Messages), and refuses Sent to club (409). Paid in full, empty and unparseable fields never lock.
 */
const NOW = Date.parse("2026-12-10T10:00:00Z"), ZONE = "Europe/London", ORIGIN = "http://localhost:3000";
const DUE = "2026-12-31", DUE_MS = Date.parse(`${DUE}T00:00:00Z`);

test("parse: EUR amounts to minor units, due dates to YYYY-MM-DD; blank is null, garbage is invalid", () => {
  for (const [raw, want] of [[2000, 200000], ["1000", 100000], ["1,000", 100000], ["1,000.50", 100050], ["1.000,50", 100050], ["€ 2,000", 200000], ["2000 EUR", 200000], ["2000.5", 200050], [0, 0], [["1500"], 150000]] as const) {
    assert.equal(parseEuroMinor(raw), want, String(raw));
  }
  for (const raw of ["", "  ", null, undefined, []]) assert.equal(parseEuroMinor(raw), null);
  for (const raw of ["two thousand", "abc", "-5", "1,0000", "12,34,567", -1]) assert.equal(parseEuroMinor(raw), "invalid", String(raw));
  assert.equal(parseDueOn(DUE_MS), DUE);
  assert.equal(parseDueOn(String(DUE_MS)), DUE);
  assert.equal(parseDueOn("2026-12-31T00:00:00.000Z"), DUE);
  assert.equal(parseDueOn(""), null);
  assert.equal(parseDueOn("next friday"), "invalid");
  assert.deepEqual(ghlBalance({ total: "two thousand", paid: "", due: "soon" }), { totalMinor: null, paidMinor: null, dueOn: null, invalid: ["total", "due"] });
  assert.deepEqual(storedBalance({ totalMinor: -1, paidMinor: "x", dueOn: "31/12" }), { totalMinor: null, paidMinor: null, dueOn: null }, "a broken snapshot value is empty");
});

test("state: total 2,000 / paid 1,000 owes 1,000; paid = total is clear; empty total or 0 is unknown (null); empty paid with a total owes all of it", () => {
  assert.deepEqual(ghlBalanceState({ totalMinor: 200000, paidMinor: 100000, dueOn: DUE }), { state: "partial", totalMinor: 200000, paidMinor: 100000, owingMinor: 100000, dueOn: DUE });
  assert.deepEqual(ghlBalanceState({ totalMinor: 200000, paidMinor: 200000, dueOn: DUE }), { state: "clear", totalMinor: 200000, paidMinor: 200000, owingMinor: 0, dueOn: null });
  assert.equal(ghlBalanceState({ totalMinor: null, paidMinor: 100000, dueOn: DUE }), null);
  assert.equal(ghlBalanceState({ totalMinor: 0, paidMinor: null, dueOn: null }), null);
  assert.equal(ghlBalanceState({ totalMinor: 200000, paidMinor: null, dueOn: null })?.state, "unpaid");
  assert.equal(balanceDueMessage(100000, DUE), "Balance of €1,000 due by 31 Dec 2026. Message the team or pay to unlock.");
  assert.equal(balanceDueMessage(100050, null), "Balance of €1,000.50 due. Message the team or pay to unlock.");
});

test("fields: matched by label; paid so far is GHL's \"Total Amount Paid\" (contact.total_amount_paid), never \"FXP Total Amount Paid\"", () => {
  const defs = matchFieldDefs(BALANCE_FIELDS);
  assert.deepEqual(defs.totalPrice.map(field => field.id), ["tp"]);
  assert.deepEqual(defs.amountPaid.map(field => field.id), ["ap"]);
  assert.deepEqual(defs.nextDueDate.map(field => field.id), ["nd"]);
  assert.deepEqual(matchFieldDefs(FIELDS).totalPrice, [], "fields not created yet: nothing matches, the balance is empty");
});

const BALANCE_FIELDS = [
  ...FIELDS,
  { id: "tp", name: "FXP Total Price", fieldKey: "contact.fxp_total_price", dataType: "MONETORY" },
  { id: "ap", name: "Total Amount Paid", fieldKey: "contact.total_amount_paid", dataType: "MONETORY" },
  { id: "fxp-ap", name: "FXP Total Amount Paid", fieldKey: "contact.fxp_total_amount_paid", dataType: "NUMERICAL" },
  { id: "nd", name: "FXP Next Due Date", fieldKey: "contact.fxp_next_due_date", dataType: "DATE" },
  { id: PLAYING_LEVEL_FIELD_ID, name: "What level are you currently playing?", fieldKey: "contact.application_playing_level", dataType: "SINGLE_OPTIONS" },
];
/** An Active contact with the balance fields as given (undefined: not set) and a Semi Pro level, so only the balance can lock. */
const contact = (id: string, balance: { total?: unknown; paid?: unknown; due?: unknown; fxpPaid?: unknown }): FakeContact => {
  const base = person(id, "Pat", id, { tags: ACTIVE });
  const entries: [string, unknown][] = [["tp", balance.total], ["ap", balance.paid], ["nd", balance.due], ["fxp-ap", balance.fxpPaid]];
  return { ...base, customFields: [...base.customFields, { id: PLAYING_LEVEL_FIELD_ID, value: "Semi Pro" }, ...entries.filter(([, value]) => value !== undefined).map(([id, value]) => ({ id, value }))] };
};

let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

/** The four fixtures, imported (accounts created), each with an approved CV and a linked video, and one open Semi Pro role that fits. */
async function world() {
  const opened = await importWorld(), { database } = opened;
  ghl = { ...fakeGhl([
    contact("c-owe", { total: 2000, paid: 1000, due: DUE_MS }),
    contact("c-paid", { total: "2,000", paid: "2000", due: DUE_MS }),
    contact("c-empty", { fxpPaid: 0 }),
    contact("c-bad", { total: "two thousand", paid: "abc", due: "soon" }),
  ]), fields: BALANCE_FIELDS };
  const ids = ["c-owe", "c-paid", "c-empty", "c-bad"];
  await seedPlayers(configFor(ghl), database, { id: "admin-1" }, ids.map(contactId => ({ contactId, status: "active" as const })), { database, environment: "production", testRecipients: [] });
  const account: Record<string, string> = {};
  for (const id of ids) {
    account[id] = (await database.prepare("SELECT account_id FROM player_account_contacts WHERE contact_id = ?").bind(id).first<{ account_id: string }>())!.account_id;
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,created_at,updated_at) VALUES (?,?,'Pat','own','approved','t','t')").bind(id, account[id]).run();
    await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,created_at,updated_at) VALUES (?,?,'Pat','done','t','t')").bind(`v-${id}`, id).run();
    await database.prepare("INSERT INTO player_video_youtube(video_id,url,set_at,set_by) VALUES (?,'https://youtu.be/abc','t','admin-1')").bind(`v-${id}`).run();
  }
  await database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status)
    VALUES ('se','SE','Semi Pro','ST','trial','2026-12-20','any','t','t','Division 2',?, 'open')`).bind(JSON.stringify(["ST"])).run();
  const deps = { database, zone: ZONE, now: () => NOW };
  const ask = async (accountId: string) => {
    const context = await fitContext(database, accountId, { positions: ["ST"], passports: ["Brazil"] }, ZONE, NOW);
    const request = new Request(`${ORIGIN}/api/player/opportunities/requests`, { method: "POST", headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ opportunityId: "se", confirmed: true }) });
    const response = await playerRequestRoute(request, deps, { id: accountId, role: "player", status: "active" }, () => playerIsLive(database, accountId, wizardSteps({ onboarding: null, cv: null, video: null })), async () => context);
    return { status: response.status, body: await response.json() as { error?: string; reasons?: { reason: string }[] } };
  };
  const sync = () => runSync(database, "cron", async () => configFor(ghl));
  // Issue #532 (decision 6): the sync no longer copies profile data; a GHL balance change reaches D1 through Player Detail's Sync with GHL (`refreshPlayer`).
  const refresh = (id: string) => refreshPlayer(configFor(ghl), database, id);
  return { ...opened, deps, account, ask, sync, refresh };
}

test("criteria 1–4 end to end: the seed stores the balance; owing locks Apply (409, Home's unlock item → Messages) whatever shortlist_v1 is; paid, empty and unparseable do not lock; paying in full and a refresh unlocks", async () => {
  const s = await world();
  try {
    assert.equal((await s.sync()).status, "done");
    const snapshot = async (id: string) => rowToPlayer((await s.database.prepare("SELECT contact_id, first_name, last_name, list_json, 1 AS migrated FROM player_contacts WHERE contact_id = ?").bind(id).first<{ contact_id: string; first_name: string; last_name: string; list_json: string; migrated: number }>())!);
    // Criterion 1: the copy keeps the balance and the next due date for staff (Player Detail and the Players list read it).
    assert.deepEqual((await snapshot("c-owe")).balance, { totalMinor: 200000, paidMinor: 100000, dueOn: DUE });
    assert.deepEqual((await snapshot("c-paid")).balance, { totalMinor: 200000, paidMinor: 200000, dueOn: DUE });
    assert.deepEqual((await snapshot("c-empty")).balance, { totalMinor: null, paidMinor: null, dueOn: null }, "FXP Total Amount Paid is not read as paid so far");
    assert.deepEqual((await snapshot("c-bad")).balance, { totalMinor: null, paidMinor: null, dueOn: null }, "unparseable counts as empty");
    assert.equal(await s.database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(SHORTLIST_SETTING).first<string>("value"), null, "shortlist_v1 is off");

    const owe = s.account["c-owe"];
    assert.deepEqual(await paymentState(s.database, owe).then(info => [info.state, info.source, info.priceMinor, info.verifiedMinor, info.migrated]), ["partial", "ghl", 200000, 100000, true]);
    // Criterion 2: Apply refused with the balance reason, the API too.
    const lock = await requestLock(s.deps, owe);
    assert.ok(lock.locked);
    assert.deepEqual(lock.reasons.map(item => item.reason), ["balance_outstanding"]);
    assert.equal(lock.message, "Balance of €1,000 due by 31 Dec 2026. Message the team or pay to unlock.");
    assert.equal(lock.href, CONTACT_TEAM_HREF);
    const refused = await s.ask(owe);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error, "Balance of €1,000 due by 31 Dec 2026. Message the team or pay to unlock.");
    assert.equal(await s.database.prepare("SELECT count(*) AS n FROM opportunity_requests").first<number>("n"), 0);
    // Home: the balance is an unlock-card item linking to Messages, not the one thing today.
    const home = await paidHome(s.deps, { id: owe, name: "Pat" }, { positions: ["ST"], passports: ["Brazil"] }, wizardSteps({ onboarding: null, cv: null, video: null }));
    assert.deepEqual(home.unlock, [{ title: BALANCE_LOCK_TITLE, description: lock.message, icon: "wallet", href: CONTACT_TEAM_HREF, action: "Message the team" }]);
    assert.equal(home.oneThing?.title === lock.message, false, "not repeated as the one thing today");
    assert.equal(home.settle, null);
    const markup = renderToStaticMarkup(createElement(PaidHomeView, { home }));
    assert.ok(markup.includes("Balance of €1,000 due by 31 Dec 2026.") && markup.includes(`href="${CONTACT_TEAM_HREF}"`));

    // Criteria 3 and 4: paid in full, empty and unparseable never lock (empty and unparseable are unknown, treated as paid).
    for (const id of ["c-paid", "c-empty", "c-bad"]) {
      assert.deepEqual(await requestLock(s.deps, s.account[id]), { locked: false }, id);
      assert.equal((await s.ask(s.account[id])).status, 200, `${id} can apply`);
    }
    assert.equal((await paymentState(s.database, s.account["c-empty"])).state, "unknown");
    assert.equal((await paymentState(s.database, s.account["c-bad"])).state, "unknown");

    // The same with shortlist_v1 on.
    await s.database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES (?, 'on', 't')").bind(SHORTLIST_SETTING).run();
    assert.deepEqual((await requestLock(s.deps, owe) as { reasons: { reason: string }[] }).reasons.map(item => item.reason), ["balance_outstanding"]);
    assert.deepEqual(await requestLock(s.deps, s.account["c-paid"]), { locked: false });

    // Criterion 3: GHL records the rest as paid. Issue #532: the sync leaves the copy as it is; Sync with GHL on Player Detail unlocks.
    ghl.contacts[0] = contact("c-owe", { total: 2000, paid: 2000, due: DUE_MS });
    assert.equal((await s.sync()).status, "done");
    assert.equal((await requestLock(s.deps, owe)).locked, true, "the sync copies no profile data (decision 6)");
    assert.ok(typeof (await s.refresh("c-owe")) === "object");
    assert.deepEqual(await requestLock(s.deps, owe), { locked: false });
    assert.equal((await s.ask(owe)).status, 200);
  } finally { await s.proxy.dispose(); }
});

test("criterion 5: Sent to club is refused (409) for a migrated player with a balance owing, also through the route; once paid in full it goes through", async () => {
  const s = await world();
  try {
    await s.sync();
    const owe = s.account["c-owe"];
    await s.database.prepare("INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at) VALUES ('r-1','se',?,'requested','t','t')").bind(owe).run();
    const refused = await changeRequestStatus(s.deps, { id: "admin-1" }, "r-1", "sent_to_club");
    assert.deepEqual(refused, { ok: false, status: 409, error: "Club outreach is locked: the player has a balance of €1,000 owing, due by 31 Dec 2026. Move the request to Sent to club once it is paid in full." });
    const route = await requestStatusRoute(new Request(`${ORIGIN}/api/opportunities/requests/r-1`, { method: "POST", headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ status: "sent_to_club" }) }),
      s.deps, { id: "admin-1", role: "admin", status: "active" } as never, "r-1");
    assert.equal(route.status, 409);
    assert.match((await route.json() as { error: string }).error, /balance of €1,000 owing/);
    assert.equal(await s.database.prepare("SELECT status FROM opportunity_requests WHERE id = 'r-1'").first<string>("status"), "requested", "nothing changed");
    assert.deepEqual(await changeRequestStatus(s.deps, { id: "admin-1" }, "r-1", "not_a_fit"), { ok: true, paused: false }, "other statuses stay open");

    await s.database.prepare("INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at) VALUES ('r-2','se',?,'requested','t','t')").bind(s.account["c-paid"]).run();
    assert.equal((await changeRequestStatus(s.deps, { id: "admin-1" }, "r-2", "sent_to_club")).ok, true, "a paid player goes to the club");

    ghl.contacts[0] = contact("c-owe", { total: 2000, paid: 2000, due: DUE_MS });
    await s.refresh("c-owe");
    await s.database.prepare("UPDATE opportunity_requests SET status = 'requested' WHERE id = 'r-1'").run();
    assert.equal((await changeRequestStatus(s.deps, { id: "admin-1" }, "r-1", "sent_to_club")).ok, true, "paid in full: club outreach starts");
  } finally { await s.proxy.dispose(); }
});

test("QA fix: a fully paid NEW-FLOW player whose GHL fields say owing shows their plan in both staff views (never the GHL amount) and Apply stays open", async () => {
  const s = await world();
  try {
    // c-owe's GHL fields say €1,000 owing; make c-owe a new-flow player with a fully paid plan (flow_version 2, Funds received, club outreach started).
    await seedTestPriceList(s.database);
    const run = (sql: string) => s.database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => s.database.prepare(statement)));
    await run(seedPlayerSql("funds_received", { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-12-27" }));
    const submission = seedSubmissionId("funds_received"), owe = s.account["c-owe"];
    await s.database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = 'c-owe', player_account_id = ?, status = 'approved' WHERE id = ?").bind(owe, submission).run();
    await s.database.prepare("INSERT INTO payment_plan_extras(submission_id, club_outreach_started_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET club_outreach_started_at = excluded.club_outreach_started_at")
      .bind(submission, "2026-12-01T10:00:00Z").run();
    assert.equal((await s.sync()).status, "done");
    assert.deepEqual(await paymentState(s.database, owe).then(info => [info.state, info.source, info.newFlow]), ["clear", "plan", true], "the plan decides");

    // Players list: no GHL balance on the new-flow row (the cell shows the plan's state, as on main); the migrated rows keep theirs.
    const rows = (await queryPlayers(s.database, parsePlayerQuery("tab=active"))).rows;
    const row = (id: string) => rows.find(player => player.id === id)!;
    assert.equal(row("c-owe").balance, undefined);
    assert.equal(row("c-owe").payment?.state, "Paid in full");
    assert.deepEqual(row("c-paid").balance, { totalMinor: 200000, paidMinor: 200000, dueOn: DUE }, "a migrated player keeps the GHL balance");

    // Player Detail: Payment Status from the plan, no Balance or Next due date rows.
    const detail = (await getPlayerDetail(configFor(ghl), s.database, "c-owe"))!;
    assert.equal(detail.player.balance, undefined);
    assert.equal(detail.payment?.label, "Paid in full");
    assert.deepEqual((await getPlayerDetail(configFor(ghl), s.database, "c-paid"))!.player.balance, { totalMinor: 200000, paidMinor: 200000, dueOn: DUE });

    // Apply and Sent to club follow the same rule: no balance reason, club outreach open.
    const lock = await requestLock(s.deps, owe);
    assert.ok(!lock.locked || !lock.reasons.some(item => item.reason === "balance_outstanding"), "no balance lock for a new-flow player");
    await s.database.prepare("INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at) VALUES ('r-nf','se',?,'requested','t','t')").bind(owe).run();
    assert.equal((await changeRequestStatus(s.deps, { id: "admin-1" }, "r-nf", "sent_to_club")).ok, true);
  } finally { await s.proxy.dispose(); }
});
