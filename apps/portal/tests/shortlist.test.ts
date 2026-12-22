import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PlayerOpportunitiesView } from "../src/components/player-opportunities";
import { OpportunityRequestsAdminCard } from "../src/components/opportunity-requests-admin-card";
import { ShortlistAdminCard } from "../src/components/shortlist-admin-card";
import { SettleDateCard } from "../src/components/settle-date-card";
import { LOCK_ACTION, PAYMENT_HREF, lockActionLabel } from "../src/lib/opportunities";
import {
  BALANCE_LOCK_TITLE, CONTACT_TEAM_HREF, SETTLE_NOT_ASKED, SETTLE_RANGE_ERROR, SETTLE_STALE_ERROR, STAFF_BALANCE_LOCK_BODY, STAFF_BALANCE_LOCK_LINE, YOUTUBE_ERROR,
  balanceLockMessage, balanceLocks, isShortlisted, normalizeYoutubeUrl, settleRemainingQuestion,
} from "../src/lib/shortlist";
import type { PaymentState } from "../src/lib/shortlist";
import { PLAYER_ID_PENDING, formatPlayerId, parseSheetRow, playerIdText } from "../src/lib/player-id";
import { addDays } from "../src/lib/payment-plan";
import { paidHome } from "../src/server/paid-home";
import { adminPlayerRequests, requestLock, lockOf } from "../src/server/opportunity-requests";
import type { AdminPlayerRequests, PlayerOpportunities } from "../src/server/opportunity-requests";
import { postEntries } from "../src/server/payments-ledger";
import { assignMissingNumbers, playerNumbersFor, readPlayerNumber, setSheetRow } from "../src/server/player-numbers";
import { runPlayerWorkflow } from "../src/server/player-workflow";
import {
  adminShortlist, balanceLock, contactYoutube, markPaymentChecked, owingMinor, paymentCheckRoute, paymentState, playerIdFor, saveSettleDate, saveYoutube, settleCard, settleDateRoute,
  sheetRowRoute, shortlistEnabled, youtubeLinksFor, youtubeNext,
} from "../src/server/shortlist";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { applyMigrationFile, openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #297: the Shortlist. Payment state for both flows, the balance lock (third reason, behind shortlist_v1, owner decision 26 Nov 2026: new-flow split plans with payment 1 in
 * are not locked), the settle date, permanent player numbers in activation order, the sheet row, the YouTube link and the admin's payment check.
 */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-11-25T10:00:00Z"), ZONE = "Europe/London", ORIGIN = "http://localhost:3000", TODAY = "2026-11-25";
const PLAYER = { id: "p-old", role: "player", status: "active" }, ADMIN = { id: "admin-1", role: "admin", status: "active" };
const RECRUITER = { id: "staff-1", role: "staff", status: "active", hubs: ["recruitment"] };
const request = (path: string, method: string, body?: unknown, origin = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin, host: "localhost:3000", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const render = (element: React.ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, element));

const flagOn = (database: D1Database, value = "on") =>
  database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(value, new Date(NOW).toISOString()).run();

/** An old-flow player: account p-old, contact c-old, approved registration s-old with a ledger price and verified money (minor units). */
async function oldFlowWorld(input: { priceMinor?: number; verifiedMinor?: number; installments?: { seq: number; dueDate: string; amountMinor: number }[]; flag?: boolean } = {}) {
  const opened = await openPortalDb(), { database } = opened;
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('closer-1','Closer','closer@example.test','closer','active',1,0), ('p-old','Old Player','old@example.test','player','active',1,0), ('admin-1','Admin','admin@example.test','admin','active',1,0)").run();
  await database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_user_id,submitted_by_email,player_account_id)
    VALUES ('s-old','2026-09-01T10:00:00.000Z','2026-09-01T10:00:00.000Z','2026-09-01T10:00:00.000Z','old@example.test','c-old','{}','[]','approved','closer-1','closer@example.test','p-old')`).run();
  const common = { submissionId: "s-old", currency: "USD", actorUserId: "closer-1", ghlContactId: "c-old" };
  const entries = [];
  if (input.priceMinor) entries.push({ ...common, entryId: "price", type: "price" as const, amountMinor: input.priceMinor, at: "2026-09-01T10:00:00.000Z" });
  if (input.verifiedMinor) entries.push(
    { ...common, entryId: "pay1", type: "payment_reported" as const, amountMinor: input.verifiedMinor, paidOn: "2026-09-02", at: "2026-09-02T10:00:00.000Z" },
    { ...common, entryId: "ver1", type: "payment_verified" as const, relatedEntryId: "pay1", amountMinor: input.verifiedMinor, paidOn: "2026-09-02", at: "2026-09-04T10:00:00.000Z" });
  if (entries.length) await postEntries(database, entries);
  for (const item of input.installments ?? []) await database.prepare(`INSERT INTO payment_installments(id,submission_id,revision,seq,due_date,amount_minor,requires_approval,created_by_user_id,created_at)
    VALUES (?, 's-old', 1, ?, ?, ?, 0, 'closer-1', '2026-09-01T10:00:00.000Z')`).bind(crypto.randomUUID(), item.seq, item.dueDate, item.amountMinor).run();
  await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES ('c-old','Old','Player','old@example.test','active','apply-1','2026-09-05T10:00:00.000Z','2026-09-05T10:00:00.000Z')").run();
  if (input.flag !== false) await flagOn(database);
  const deps = { database, zone: ZONE, now: () => NOW };
  return { ...opened, deps };
}

async function newFlowWorld(state: SeedState, flag = true) {
  const opened = await openPortalDb(), { database } = opened;
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-12-27" }));
  if (flag) await flagOn(database);
  return { ...opened, deps: { database, zone: ZONE, now: () => NOW }, accountId: `seed-pay-${state}`, submission: seedSubmissionId(state) };
}

/* ---------- Pure rules ---------- */

test("isShortlisted: live and clear, or live and an unknown payment an admin checked, and (issue #702) the form counts; nothing else", () => {
  for (const live of [true, false]) for (const state of ["clear", "partial", "unpaid", "unknown"] as PaymentState[]) for (const checkedUnknown of [true, false]) for (const formDone of [true, false]) {
    const expected = live && formDone && (state === "clear" || (state === "unknown" && checkedUnknown));
    assert.equal(isShortlisted({ live, paymentState: state, checkedUnknown, formDone }), expected, `${live} ${state} ${checkedUnknown} ${formDone}`);
  }
});

test("balanceLocks: new flow only when unpaid (a split with payment 1 in keeps full access); old flow with any balance", () => {
  assert.deepEqual((["clear", "partial", "unpaid", "unknown"] as PaymentState[]).map(state => balanceLocks({ newFlow: true, paymentState: state })), [false, false, true, false]);
  assert.deepEqual((["clear", "partial", "unpaid", "unknown"] as PaymentState[]).map(state => balanceLocks({ newFlow: false, paymentState: state })), [false, true, true, false]);
});

test("normalizeYoutubeUrl: the accepted forms store as watch?v=ID; anything else is refused", () => {
  const id = "dQw4w9WgXcQ", stored = `https://www.youtube.com/watch?v=${id}`;
  for (const url of [`https://www.youtube.com/watch?v=${id}`, `https://youtube.com/watch?v=${id}&t=10s`, `https://m.youtube.com/watch?v=${id}`, `https://youtu.be/${id}`,
    `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`, `  https://youtu.be/${id}?si=abc  `]) assert.equal(normalizeYoutubeUrl(url), stored, url);
  for (const url of [`http://www.youtube.com/watch?v=${id}`, `https://www.youtube.com/watch?v=short`, `https://vimeo.com/${id}`, `https://youtube.com.evil.test/watch?v=${id}`,
    `https://www.youtube.com/channel/${id}`, `https://www.youtube.com/watch?x=${id}`, `https://user@youtu.be/${id}`, `https://youtu.be/${id}/extra`, "", "not a link", 42, null])
    assert.equal(normalizeYoutubeUrl(url), null, String(url));
});

test("formatPlayerId: 5 digits, zero-padded; anything else is pending", () => {
  assert.equal(formatPlayerId(350), "00350");
  assert.equal(formatPlayerId(1), "00001");
  assert.equal(formatPlayerId(99999), "99999");
  for (const value of [0, -1, 1.5, 100000, null, undefined]) assert.equal(formatPlayerId(value), null);
  assert.equal(playerIdText(null), PLAYER_ID_PENDING);
  assert.deepEqual(["2", " 12 ", 9999, "0", "10000", "a", 1.5].map(parseSheetRow), [2, 12, 9999, null, null, null, null]);
});

test("the lock's words name the date: agreed, settle or none", () => {
  assert.equal(balanceLockMessage({ kind: "agreed", on: "2026-11-27" }), "Your balance is outstanding, so new requests are locked. It is due Fri 27 Nov. Pay it to request again.");
  assert.equal(balanceLockMessage({ kind: "settle", on: "2026-12-04" }), "Your balance is outstanding, so new requests are locked. You said you will settle it by Fri 4 Dec 2026.");
  assert.equal(balanceLockMessage(null), "Your balance is outstanding, so new requests are locked. Pay it to request again.");
  assert.equal(LOCK_ACTION.balance_outstanding, "Go to payment");
  assert.equal(lockActionLabel({ reason: "balance_outstanding", href: PAYMENT_HREF }), "Go to payment");
  assert.equal(lockActionLabel({ reason: "balance_outstanding", href: CONTACT_TEAM_HREF }), "Contact the team");
  assert.equal(lockActionLabel({ reason: "payment_overdue", href: PAYMENT_HREF }), "Go to payment");
});

/* ---------- Payment state ---------- */

test("paymentState, old flow: unknown without a price, unpaid at 0, partial below the price, clear at the price; no registration is unknown", async () => {
  const cases: [number | undefined, number | undefined, PaymentState][] = [[undefined, undefined, "unknown"], [120000, undefined, "unpaid"], [120000, 40000, "partial"], [120000, 120000, "clear"]];
  for (const [priceMinor, verifiedMinor, expected] of cases) {
    const s = await oldFlowWorld({ priceMinor, verifiedMinor });
    try {
      const info = await paymentState(s.database, "p-old");
      assert.equal(info.state, expected, `${priceMinor}/${verifiedMinor}`);
      assert.equal(info.newFlow, false);
      assert.equal(info.submissionId, "s-old");
    } finally { await s.proxy.dispose(); }
  }
  const s = await oldFlowWorld();
  try {
    assert.deepEqual(await paymentState(s.database, "nobody"), { state: "unknown", newFlow: false, submissionId: null, plan: null, priceMinor: 0, verifiedMinor: 0, source: "none", migrated: false, currency: "" });
    // A correction replaces the registration: the newest one that is not replaced counts.
    await s.database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_user_id,submitted_by_email,player_account_id,resubmitted_from)
      VALUES ('s-fix','2026-09-03T10:00:00.000Z','2026-09-03T10:00:00.000Z','2026-09-03T10:00:00.000Z','old@example.test','c-old','{}','[]','pending_review','closer-1','closer@example.test','p-old','s-old')`).run();
    assert.equal((await paymentState(s.database, "p-old")).submissionId, "s-fix");
  } finally { await s.proxy.dispose(); }
});

test("paymentState, new flow: unpaid before Funds received, partial after it, clear once fully paid", async () => {
  const unpaid = await newFlowWorld("awaiting_payment");
  try { assert.deepEqual([(await paymentState(unpaid.database, unpaid.accountId)).state, (await paymentState(unpaid.database, unpaid.accountId)).newFlow], ["unpaid", true]); }
  finally { await unpaid.proxy.dispose(); }
  const split = await newFlowWorld("funds_received_split");
  try {
    assert.equal((await paymentState(split.database, split.accountId)).state, "partial");
    await split.database.prepare("INSERT INTO payment_plan_extras(submission_id, club_outreach_started_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET club_outreach_started_at = excluded.club_outreach_started_at")
      .bind(split.submission, "2026-11-24T10:00:00Z").run();
    assert.equal((await paymentState(split.database, split.accountId)).state, "clear");
  } finally { await split.proxy.dispose(); }
});

/* ---------- The lock ---------- */

test("old flow with a balance: locked as balance_outstanding with the team's link, only while shortlist_v1 is on; paying in full lifts it", async () => {
  const s = await oldFlowWorld({ priceMinor: 120000, verifiedMinor: 40000, flag: false });
  try {
    assert.equal(await shortlistEnabled(s.database), false);
    assert.deepEqual(await requestLock(s.deps, "p-old"), { locked: false }, "flag unset: today's behaviour, no lock");
    await flagOn(s.database, "off");
    assert.deepEqual(await requestLock(s.deps, "p-old"), { locked: false }, "flag off");
    await flagOn(s.database);
    const message = balanceLockMessage(null);
    assert.deepEqual(await requestLock(s.deps, "p-old"), lockOf([{ reason: "balance_outstanding", title: BALANCE_LOCK_TITLE, message, href: CONTACT_TEAM_HREF }]));
    const staff = await adminPlayerRequests(s.database, "c-old", s.deps);
    assert.equal(staff?.locked, STAFF_BALANCE_LOCK_LINE, "the admin's locked line");
    assert.equal(staff?.lockReason, "balance_outstanding");
    const home = await paidHome(s.deps, { id: "p-old", name: "Old Player" }, { positions: [], passports: [] }, undefined);
    assert.deepEqual(home.oneThing, { title: message, action: { label: "Contact the team", href: CONTACT_TEAM_HREF } }, "Home's one thing");
    assert.equal(home.settle?.canSet, true, "the settle question shows on Home");
    assert.equal((await s.database.prepare("SELECT count(*) AS n FROM plan_events").first<{ n: number }>())?.n, 0, "computed: no event written");
    await postEntries(s.database, [
      { submissionId: "s-old", currency: "USD", actorUserId: "closer-1", entryId: "pay2", type: "payment_reported", amountMinor: 80000, paidOn: "2026-11-20", at: "2026-11-20T10:00:00.000Z" },
      { submissionId: "s-old", currency: "USD", actorUserId: "closer-1", entryId: "ver2", type: "payment_verified", relatedEntryId: "pay2", amountMinor: 80000, paidOn: "2026-11-20", at: "2026-11-21T10:00:00.000Z" },
    ]);
    assert.deepEqual(await requestLock(s.deps, "p-old"), { locked: false }, "paid in full: unlocked");
  } finally { await s.proxy.dispose(); }
});

test("old flow unpaid is locked; unknown (no price) is not", async () => {
  const unpaid = await oldFlowWorld({ priceMinor: 120000 });
  try { assert.equal((await balanceLock(unpaid.deps, "p-old"))?.reason, "balance_outstanding"); assert.equal(await settleCard(unpaid.deps, "p-old"), null, "nothing in: no settle question"); }
  finally { await unpaid.proxy.dispose(); }
  const unknown = await oldFlowWorld();
  try { assert.deepEqual(await requestLock(unknown.deps, "p-old"), { locked: false }); } finally { await unknown.proxy.dispose(); }
});

test("new flow: a split with payment 1 in and nothing overdue is locked as not fully paid (issue #598 reverses the 25 Nov rule); an overdue payment still comes first; unpaid locks", async () => {
  const split = await newFlowWorld("funds_received_split");
  try { assert.equal((await requestLock(split.deps, split.accountId) as { reason?: string }).reason, "plan_not_paid", "not fully paid: no club outreach"); }
  finally { await split.proxy.dispose(); }
  const overdue = await newFlowWorld("overdue");
  try { assert.equal((await requestLock(overdue.deps, overdue.accountId) as { reason?: string }).reason, "payment_overdue", "payment_overdue before balance_outstanding"); }
  finally { await overdue.proxy.dispose(); }
  const unpaid = await newFlowWorld("awaiting_payment");
  try {
    const lock = await requestLock(unpaid.deps, unpaid.accountId);
    assert.ok(lock.locked && lock.reason === "balance_outstanding" && lock.href === PAYMENT_HREF, "unpaid: locked, linked to the payment page");
  } finally { await unpaid.proxy.dispose(); }
});

test("each consumer's words for balance_outstanding: the Opportunities line and link, the settle card below it, the admin card body", () => {
  const card = { id: "se", title: "Sweden · Division 2", detail: "Striker · Trial", chips: [], fits: true, strong: false, request: null } as unknown as PlayerOpportunities["fits"][number];
  const message = balanceLockMessage(null);
  const settle = { submissionId: "s-old", agreedOn: null, settleOn: null, canSet: true, min: "2026-11-26", max: "2027-11-25" };
  const page = render(createElement(PlayerOpportunitiesView, { data: { fits: [card], all: [card], requested: [], pause: { paused: false, reason: null, automatic: false, pausedAt: null },
    lock: lockOf([{ reason: "balance_outstanding", message, title: BALANCE_LOCK_TITLE, href: CONTACT_TEAM_HREF }]), settle } }));
  assert.ok(page.includes(message) && page.includes(BALANCE_LOCK_TITLE));
  assert.ok(page.includes(`href="${CONTACT_TEAM_HREF}"`) && page.includes("Contact the team") && !page.includes("Go to payment"), "the old-flow link is the team, not a payment page");
  assert.ok(page.includes("When will you settle your balance?") && page.indexOf(message) < page.indexOf("When will you settle"), "the question sits below the line");
  assert.match(page, /<button[^>]*disabled=""[^>]*>Request this opportunity<\/button>/);
  const data: AdminPlayerRequests = { requests: [], pause: { paused: false, reason: null, automatic: false, pausedAt: null }, mismatches: 0, locked: STAFF_BALANCE_LOCK_LINE, lockReason: "balance_outstanding", lockReasons: [],
    record: { guarantee: { status: "active", changedAt: null, changedBy: null, reason: null }, presentations: [], declines: [], matchable: [] } };
  const admin = render(createElement(OpportunityRequestsAdminCard, { contactId: "c-old", data }));
  assert.ok(admin.includes(STAFF_BALANCE_LOCK_LINE) && admin.includes(STAFF_BALANCE_LOCK_BODY) && !admin.includes("overdue payment"));
  const agreed = render(createElement(SettleDateCard, { card: { ...settle, canSet: false, agreedOn: "2026-11-27" } }));
  assert.ok(agreed.includes("Agreed due date: Fri 27 Nov") && !agreed.includes("Save"), "an agreed date: no question");
});

/* ---------- Settle date ---------- */

test("settle date: tomorrow to 365 days ahead; a stale registration is 409; saved once logged; shown in the lock's words", async () => {
  const s = await oldFlowWorld({ priceMinor: 120000, verifiedMinor: 40000 });
  try {
    const card = await settleCard(s.deps, "p-old");
    assert.deepEqual(card, { submissionId: "s-old", agreedOn: null, settleOn: null, canSet: true, min: addDays(TODAY, 1), max: addDays(TODAY, 365) });
    for (const settleOn of [TODAY, addDays(TODAY, 366), "2026-02-30", "soon", undefined]) assert.deepEqual(await saveSettleDate(s.deps, PLAYER, { submissionId: "s-old", settleOn }), { ok: false, status: 400, error: SETTLE_RANGE_ERROR }, String(settleOn));
    assert.deepEqual(await saveSettleDate(s.deps, PLAYER, { submissionId: "s-other", settleOn: "2026-12-04" }), { ok: false, status: 409, error: SETTLE_STALE_ERROR });
    assert.deepEqual(await saveSettleDate(s.deps, PLAYER, { submissionId: "s-old", settleOn: addDays(TODAY, 365) }), { ok: true, settleOn: addDays(TODAY, 365) });
    assert.deepEqual(await saveSettleDate(s.deps, PLAYER, { submissionId: "s-old", settleOn: "2026-12-04" }), { ok: true, settleOn: "2026-12-04" }, "it can be changed");
    assert.equal((await settleCard(s.deps, "p-old"))?.settleOn, "2026-12-04");
    assert.equal((await requestLock(s.deps, "p-old") as { message?: string }).message, balanceLockMessage({ kind: "settle", on: "2026-12-04" }));
    assert.equal((await s.database.prepare("SELECT count(*) AS n FROM plan_events WHERE kind = 'balance_settle_date_set'").first<{ n: number }>())?.n, 2);
  } finally { await s.proxy.dispose(); }
});

test("settle date: an agreed instalment date means no question (409) and the agreed date shows instead", async () => {
  const s = await oldFlowWorld({ priceMinor: 120000, verifiedMinor: 40000, installments: [{ seq: 1, dueDate: "2026-11-27", amountMinor: 80000 }] });
  try {
    assert.deepEqual(await saveSettleDate(s.deps, PLAYER, { submissionId: "s-old", settleOn: "2026-12-04" }), { ok: false, status: 409, error: SETTLE_NOT_ASKED });
    assert.deepEqual(await settleCard(s.deps, "p-old"), { submissionId: "s-old", agreedOn: "2026-11-27", settleOn: null, canSet: false, min: addDays(TODAY, 1), max: addDays(TODAY, 365) });
    assert.equal((await requestLock(s.deps, "p-old") as { message?: string }).message, balanceLockMessage({ kind: "agreed", on: "2026-11-27" }));
  } finally { await s.proxy.dispose(); }
});

test("settle-date route: player.self only, same origin on PUT, 404 while the flag is off", async () => {
  const s = await oldFlowWorld({ priceMinor: 120000, verifiedMinor: 40000, flag: false });
  try {
    const put = (user: Parameters<typeof settleDateRoute>[2], origin = ORIGIN) => settleDateRoute(request("/api/player/settle-date", "PUT", { submissionId: "s-old", settleOn: "2026-12-04" }, origin), s.deps, user);
    assert.equal((await put(PLAYER)).status, 404, "flag off");
    await flagOn(s.database);
    assert.equal((await put(null)).status, 401);
    assert.equal((await put(ADMIN)).status, 403, "an admin is not the player");
    assert.equal((await put(PLAYER, "https://evil.test")).status, 403, "another origin");
    const ok = await put(PLAYER);
    assert.deepEqual([ok.status, await ok.json()], [200, { settleOn: "2026-12-04" }]);
    const read = await settleDateRoute(request("/api/player/settle-date", "GET"), s.deps, PLAYER);
    assert.equal(((await read.json()) as { card: { settleOn: string } }).card.settleOn, "2026-12-04");
  } finally { await s.proxy.dispose(); }
});

/* ---------- Player numbers ---------- */

test("migration 0075 numbers the players already activated in activation order (ties by account creation), and nobody else", async () => {
  const opened = await openPortalDb("0074_player_windows.sql"), { database } = opened;
  try {
    const contact = (id: string, status: string, created: string) => database.prepare("INSERT INTO player_contacts(contact_id,status,added_by,created_at,updated_at) VALUES (?,?,'seed',?,?)").bind(id, status, created, created).run();
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,createdAt) VALUES ('admin-1','A','a@example.test','admin','active',1,0,'2026-01-01 00:00:00'), ('acc-x','X','x@example.test','player','active',1,0,'2026-02-02 00:00:00'), ('acc-y','Y','y@example.test','player','active',1,0,'2026-02-01 00:00:00')").run();
    await contact("c-import", "active", "2026-03-01T00:00:00.000Z");     // added already active: activation = the row's time
    await contact("c-late", "completed", "2026-01-01T00:00:00.000Z");    // activated by hand later
    await contact("c-x", "paused", "2026-03-05T00:00:00.000Z");
    await contact("c-y", "active", "2026-03-05T00:00:00.000Z");          // same time as c-x; its account is older
    await contact("c-waiting", "onboarding", "2026-01-01T00:00:00.000Z");
    await database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES ('acc-x','c-x','admin-1'), ('acc-y','c-y','admin-1')").run();
    await database.prepare("INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES ('e1','admin-1','player.activate','admin-1',?, '2026-04-01 09:00:00')")
      .bind(JSON.stringify({ contactId: "c-late", from: "onboarding", to: "active" })).run();
    await applyMigrationFile(database, "0075_shortlist.sql");
    const rows = (await database.prepare("SELECT contact_id, player_number, program_start FROM player_numbers ORDER BY player_number").all<{ contact_id: string; player_number: number; program_start: string }>()).results;
    assert.deepEqual(rows.map(row => [row.contact_id, row.player_number]), [["c-import", 1], ["c-y", 2], ["c-x", 3], ["c-late", 4]]);
    assert.equal(rows[3].program_start, "2026-04-01T09:00:00.000Z", "the first activation, in ISO form");
  } finally { await opened.proxy.dispose(); }
});

test("assignMissingNumbers: the next numbers in activation order, idempotent; numbers never change; Activate assigns one in the same batch", async () => {
  const s = await oldFlowWorld({ flag: false });
  try {
    const db = s.database;
    assert.equal((await readPlayerNumber(db, "c-old"))?.playerNumber, undefined, "added after the migration ran: no number yet");
    await db.batch([assignMissingNumbers(db, "test")]);
    assert.equal((await readPlayerNumber(db, "c-old"))?.playerNumber, 1);
    await db.batch([assignMissingNumbers(db, "test")]);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM player_numbers").first<{ n: number }>())?.n, 1, "a rerun changes nothing");
    await db.prepare("INSERT INTO player_contacts(contact_id,status,added_by,created_at,updated_at) VALUES ('c-new','onboarding','apply-1','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')").run();
    await runPlayerWorkflow(db, { id: "admin-1" }, "c-new", "pause").catch(() => undefined);
    assert.equal(await readPlayerNumber(db, "c-new"), null, "onboarding: no number");
    await runPlayerWorkflow(db, { id: "admin-1" }, "c-new", "activate");
    assert.equal((await readPlayerNumber(db, "c-new"))?.playerNumber, 2, "the next number, from Activate's batch");
    await runPlayerWorkflow(db, { id: "admin-1" }, "c-old", "pause", "Injured");
    await runPlayerWorkflow(db, { id: "admin-1" }, "c-old", "complete");
    assert.equal((await readPlayerNumber(db, "c-old"))?.playerNumber, 1, "permanent across status changes");
    assert.deepEqual(Object.fromEntries(Object.entries(await playerNumbersFor(db, ["c-old", "c-new", "c-none"])).map(([id, row]) => [id, row.playerNumber])), { "c-old": 1, "c-new": 2 });
    assert.equal(await playerIdFor(db, "c-old"), undefined, "flag off: no ID shown");
    await flagOn(db);
    assert.equal(await playerIdFor(db, "c-old"), "00001");
    assert.equal(await playerIdFor(db, "c-none"), null, "pending");
  } finally { await s.proxy.dispose(); }
});

test("sheet row: set and change, never cleared; another player's row is 409; no number is 404; players.list only; 404 while the flag is off", async () => {
  const s = await oldFlowWorld({ flag: false });
  try {
    const db = s.database;
    await db.prepare("INSERT INTO player_contacts(contact_id,status,added_by,created_at,updated_at) VALUES ('c-two','active','apply-1','2026-10-01T00:00:00.000Z','2026-10-01T00:00:00.000Z')").run();
    await db.batch([assignMissingNumbers(db, "test")]);
    const put = (user: Parameters<typeof sheetRowRoute>[2], contactId: string, sheetRow: unknown) => sheetRowRoute(request(`/api/players/${contactId}/player-number`, "PUT", { sheetRow }), s.deps, user, contactId);
    assert.equal((await put(ADMIN, "c-old", 2)).status, 404, "flag off");
    await flagOn(db);
    assert.equal((await put(RECRUITER, "c-old", 2)).status, 403);
    assert.equal((await put(PLAYER, "c-old", 2)).status, 403);
    assert.equal((await put(ADMIN, "c-old", 2)).status, 200);
    assert.equal((await put(ADMIN, "c-old", 3)).status, 200, "changed");
    assert.equal((await put(ADMIN, "c-old", null)).status, 400, "not cleared");
    const taken = await put(ADMIN, "c-two", 3);
    assert.deepEqual([taken.status, ((await taken.json()) as { error: string }).error], [409, "Another player already has this sheet row."]);
    assert.equal((await put(ADMIN, "c-nobody", 4)).status, 404);
    assert.deepEqual(await setSheetRow(s.deps, ADMIN, "c-old", { sheetRow: 3 }), { ok: true, sheetRow: 3 }, "the same row again: no change");
    assert.equal((await readPlayerNumber(db, "c-old"))?.sheetRow, 3);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM audit_events WHERE action = 'player.sheet_row'").first<{ n: number }>())?.n, 2);
  } finally { await s.proxy.dispose(); }
});

/* ---------- YouTube link and the admin card ---------- */

test("YouTube link: only once the video is done; any other link is 400; stored normalized; read for the admin and the Players table", async () => {
  const s = await oldFlowWorld();
  try {
    const db = s.database, at = "2026-11-01T00:00:00.000Z";
    await db.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v1', 'c-old', 'Old Player', 'editing', ?, ?)").bind(at, at).run();
    await assert.rejects(saveYoutube(db, "c-old", PLAYER, { url: "https://youtu.be/dQw4w9WgXcQ" }), (error: Error & { status?: number }) => error.status === 409);
    await db.prepare("UPDATE player_videos SET status = 'done' WHERE id = 'v1'").run();
    await assert.rejects(saveYoutube(db, "c-old", PLAYER, { url: "https://vimeo.com/1" }), (error: Error & { status?: number }) => error.status === 400 && error.message === YOUTUBE_ERROR);
    assert.equal(await saveYoutube(db, "c-old", PLAYER, { url: "https://youtu.be/dQw4w9WgXcQ" }), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    assert.equal(await contactYoutube(db, "c-old"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    assert.deepEqual(await youtubeLinksFor(db, ["c-old", "c-none"]), { "c-old": "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
  } finally { await s.proxy.dispose(); }
});

test("admin card: unknown payment checked by an admin shortlists a live player; the check counts only for the registration it named; players.list only", async () => {
  const s = await oldFlowWorld();
  try {
    const db = s.database;
    const card = await adminShortlist(s.deps, "c-old");
    assert.ok(card);
    assert.deepEqual([card.paymentState, card.checked, card.shortlisted, card.submissionId], ["unknown", false, false, "s-old"]);
    const post = (user: Parameters<typeof paymentCheckRoute>[2], body: unknown) => paymentCheckRoute(request("/api/players/c-old/payment-check", "POST", body), s.deps, user, "c-old");
    assert.equal((await post(RECRUITER, { submissionId: "s-old" })).status, 403);
    assert.equal((await post(ADMIN, { submissionId: "s-gone" })).status, 409, "stale");
    assert.equal((await post(ADMIN, { submissionId: "s-old" })).status, 200);
    assert.equal((await adminShortlist(s.deps, "c-old"))?.checked, true);
    // A new registration: the old check no longer counts.
    await db.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_user_id,submitted_by_email,player_account_id)
      VALUES ('s-again','2026-11-01T10:00:00.000Z','2026-11-01T10:00:00.000Z','2026-11-01T10:00:00.000Z','old@example.test','c-old','{}','[]','approved','closer-1','closer@example.test','p-old')`).run();
    assert.equal((await adminShortlist(s.deps, "c-old"))?.checked, false);
    assert.deepEqual(await markPaymentChecked(s.deps, ADMIN, "c-nobody", {}), { ok: false, status: 404, error: "This player has no portal account." });
    const html = render(createElement(ShortlistAdminCard, { contactId: "c-old", data: (await adminShortlist(s.deps, "c-old"))!, manage: true }));
    assert.ok(html.includes("Not shortlisted") && html.includes("Payment checked") && html.includes(PLAYER_ID_PENDING));
    const staffView = render(createElement(ShortlistAdminCard, { contactId: "c-old", data: (await adminShortlist(s.deps, "c-old"))!, manage: false }));
    assert.ok(!staffView.includes("Payment checked") && !staffView.includes("Save sheet row"), "staff see the card, not the admin actions");
    await flagOn(db, "off");
    assert.equal(await adminShortlist(s.deps, "c-old"), null, "flag off: no card");
    assert.equal((await post(ADMIN, { submissionId: "s-again" })).status, 404);
  } finally { await s.proxy.dispose(); }
});

/* ---------- The step after the YouTube link (issue #701) ---------- */

const verify = (database: D1Database, entryId: string, amountMinor: number) => postEntries(database, [
  { submissionId: "s-old", currency: "USD", actorUserId: "closer-1", entryId: `${entryId}-pay`, type: "payment_reported", amountMinor, paidOn: "2026-11-20", at: "2026-11-20T10:00:00.000Z" },
  { submissionId: "s-old", currency: "USD", actorUserId: "closer-1", entryId: `${entryId}-ver`, type: "payment_verified", relatedEntryId: `${entryId}-pay`, amountMinor, paidOn: "2026-11-20", at: "2026-11-21T10:00:00.000Z" },
]);

test("youtubeNext, old flow: a balance asks for the settle date and says how much is left; paying in full goes to the Shortlist form; unpaid and no price on record show nothing", async () => {
  const s = await oldFlowWorld({ priceMinor: 120000, verifiedMinor: 40000 });
  try {
    const next = await youtubeNext(s.deps, "p-old");
    assert.deepEqual(next, { kind: "settle", owingMinor: 80000, currency: "USD", card: { submissionId: "s-old", agreedOn: null, settleOn: null, canSet: true, min: "2026-11-26", max: "2027-11-25" } });
    assert.ok(next?.kind === "settle");
    assert.equal(settleRemainingQuestion(next.owingMinor, next.currency), "When can you settle the remaining $800.00?", "a USD ledger asks in dollars, not euros");
    assert.equal((await saveSettleDate(s.deps, PLAYER, { submissionId: "s-old", settleOn: "2026-12-20" })).ok, true);
    assert.deepEqual(await youtubeNext(s.deps, "p-old"), { kind: "settle", owingMinor: 80000, currency: "USD", card: { submissionId: "s-old", agreedOn: null, settleOn: "2026-12-20", canSet: true, min: "2026-11-26", max: "2027-11-25" } }, "a date already given shows again, to change");
    await verify(s.database, "rest", 80000);
    assert.deepEqual(await youtubeNext(s.deps, "p-old"), { kind: "shortlist", form: null });
  } finally { await s.proxy.dispose(); }
  const unpaid = await oldFlowWorld({ priceMinor: 120000 });
  try { assert.equal(await youtubeNext(unpaid.deps, "p-old"), undefined, "nothing paid: neither card"); } finally { await unpaid.proxy.dispose(); }
  const unknown = await oldFlowWorld();
  try {
    assert.equal(await youtubeNext(unknown.deps, "p-old"), undefined, "no price on record: neither card");
    assert.equal((await markPaymentChecked(unknown.deps, ADMIN, "c-old", { submissionId: "s-old" })).ok, true);
    assert.deepEqual(await youtubeNext(unknown.deps, "p-old"), { kind: "shortlist", form: null }, "an admin checked it: the same as paid in full");
  } finally { await unknown.proxy.dispose(); }
});

test("youtubeNext, new flow: a split with payment 1 in follows its second payment; paid in full goes to the Shortlist form; unpaid shows nothing", async () => {
  const split = await newFlowWorld("funds_received_split");
  try {
    const second = (await split.database.prepare("SELECT split_second_minor AS minor FROM payment_plans WHERE submission_id = ?").bind(split.submission).first<{ minor: number }>())!.minor;
    const next = await youtubeNext(split.deps, split.accountId);
    assert.ok(next?.kind === "settle", "a balance follows");
    assert.equal(next.owingMinor, second, "the amount left is the second payment");
    assert.equal(await owingMinor(split.database, await paymentState(split.database, split.accountId)), second);
    assert.equal(next.currency, "EUR");
    assert.equal(next.card.canSet, false, "a new-flow split has an agreed second payment date, so nothing is asked (#297 item 2)");
    assert.match(String(next.card.agreedOn), /^\d{4}-\d{2}-\d{2}$/, "the agreed date is shown instead");
    await split.database.prepare("INSERT INTO payment_plan_extras(submission_id, club_outreach_started_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET club_outreach_started_at = excluded.club_outreach_started_at")
      .bind(split.submission, "2026-11-24T10:00:00Z").run();
    assert.deepEqual(await youtubeNext(split.deps, split.accountId), { kind: "shortlist", form: null });
  } finally { await split.proxy.dispose(); }
  const full = await newFlowWorld("funds_received");
  try {
    assert.equal((await paymentState(full.database, full.accountId)).plan?.payment_option, "full");
    // Funds received on a pay-in-full plan stamps it fully paid (the seed does not run that action).
    await full.database.prepare("INSERT INTO payment_plan_extras(submission_id, club_outreach_started_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET club_outreach_started_at = excluded.club_outreach_started_at")
      .bind(full.submission, "2026-11-24T10:00:00Z").run();
    assert.deepEqual(await youtubeNext(full.deps, full.accountId), { kind: "shortlist", form: null }, "a plan paid in full at Funds received");
  } finally { await full.proxy.dispose(); }
  const unpaid = await newFlowWorld("awaiting_payment");
  try { assert.equal(await youtubeNext(unpaid.deps, unpaid.accountId), undefined); } finally { await unpaid.proxy.dispose(); }
});
