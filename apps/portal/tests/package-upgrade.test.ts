import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UPGRADE_CLOSED, paymentScreen, upgradePackage, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { upgradeBlock } from "../src/lib/package-upgrade";
import type { UpgradeFacts } from "../src/lib/package-upgrade";
import { TERMS_VERSION, quoteMinor } from "../src/lib/payment-plan";
import { PaymentScreenView } from "../src/components/payment-screen";
import { openPortalDb } from "./portal-db";
import { receiptFile } from "./onboarding-fixtures";

/*
 * Issue #226: "Add window 2 before you pay". The card shows only on a One Window plan with the Full letter, before any payment, and the upgrade (one guarded batch) moves the
 * plan to Two Window at the frozen price. Local D1 and R2, a fixed clock, no network, no real mail.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const LOCKED = JSON.stringify({ rates: { USD: "0.9" }, perEur: { USD: "1.1", GBP: "0.85" }, takenAt: "2026-11-17T00:00:00.000Z", source: "test" });

const FACTS: UpgradeFacts = {
  status: "awaiting_payment", package: "one_window", paymentOption: "full", splitCustom: 0, priceOverride: 0, scheduleJson: null, paidInFullCard: 0, paidInFullAt: null,
  letterVersion: "full", oneWindowMinor: 160000, twoWindowMinor: 250000, expired: false, reopenRequestedAt: null, reopenedAt: null, openPayments: 0, splitRow: null,
};

test("the upgrade rule: shown on a One Window Full letter before any payment; each condition hides it", () => {
  assert.equal(upgradeBlock(FACTS), null, "full payment");
  assert.equal(upgradeBlock({ ...FACTS, paymentOption: "split", splitRow: { id: "r", firstMinor: 1, secondMinor: 1 } }), null, "plain split with a Two Window row");
  const hidden: [Partial<UpgradeFacts>, string][] = [
    [{ letterVersion: "two_only" }, "not_full_letter"], [{ letterVersion: null }, "not_full_letter"], [{ package: "two_window" }, "not_one_window"],
    [{ oneWindowMinor: null }, "no_prices"], [{ twoWindowMinor: null }, "no_prices"], [{ twoWindowMinor: 160000 }, "no_prices"],
    [{ status: "proof_uploaded" }, "status"], [{ status: "card_requested" }, "status"], [{ status: "card_link_sent" }, "status"], [{ status: "funds_received" }, "status"],
    [{ expired: true }, "expired"], [{ reopenRequestedAt: "2026-11-17T00:00:00Z" }, "reopen_pending"], [{ openPayments: 1 }, "payment"],
    [{ priceOverride: 1 }, "custom"], [{ scheduleJson: "[]" }, "custom"], [{ splitCustom: 1 }, "custom"], [{ paidInFullAt: "2026-11-17T00:00:00Z" }, "paid_in_full"],
    [{ paymentOption: "split" }, "no_split_row"],
  ];
  for (const [change, reason] of hidden) assert.equal(upgradeBlock({ ...FACTS, ...change }), reason, JSON.stringify(change));
  assert.equal(upgradeBlock({ ...FACTS, reopenRequestedAt: "2026-11-17T00:00:00Z", reopenedAt: "2026-11-17T00:25:00Z" }), null, "a reopened offer shows it again");
});

async function world(state: SeedState, pathway: { version?: string; one?: number | null; two?: number | null } | null = {}) {
  const opened = await openPortalDb(), { database } = opened;
  const at = "2026-11-01T00:00:00.000Z";
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-kaz','Kaz Closer','kaz@example.test','closer','active',1)"),
    database.prepare("INSERT INTO price_lists(id, name, created_at, updated_at) VALUES ('pl-up', 'Up', ?, ?)").bind(at, at),
    database.prepare(`INSERT INTO price_book_rows(id, list_id, program, full_minor, first_minor, second_minor, created_at, updated_at) VALUES
      ('pr-up-one', 'pl-up', 'one_window', 160000, 90000, 80000, ?, ?), ('pr-up-two', 'pl-up', 'two_window', 250000, 140000, 120000, ?, ?)`).bind(at, at, at, at),
  ]);
  await run(database, seedSettingsSql(at));
  await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25", closerEmail: "kaz@example.test" }));
  const id = sub(state), split = state === "awaiting_payment_split";
  // The plan as the closer form saves a One Window offer from the "Up" list (#223): €1,600 in full, or €900 + €800; the letter snapshot is already sent.
  await database.batch([
    database.prepare(`UPDATE payment_plans SET price_row_id = 'pr-up-one', price_list_name = 'Up', bt_price_minor = ?, standard_price_minor = 160000, split_first_minor = ?, split_second_minor = ?,
      fx_rates_json = ?, letter_snapshot_json = '{"sent":true}' WHERE submission_id = ?`).bind(split ? 170000 : 160000, split ? 90000 : null, split ? 80000 : null, LOCKED, id),
    ...(pathway ? [database.prepare(`INSERT INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version,
      one_window_minor, two_window_minor, created_at, updated_at) VALUES (?, 'undecided', 0, '2027-01', 'Semi pro', 'mens_minutes', 12, 'Low pro', 'full_season', ?, ?, ?, ?, ?)`)
      .bind(id, pathway.version ?? "full", pathway.one === undefined ? 160000 : pathway.one, pathway.two === undefined ? 250000 : pathway.two, at, at)] : []),
  ]);
  let clock = NOW;
  const mails: string[] = [];
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { mails.push(mail.to); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const player = { id: `seed-pay-${state}`, role: "player", status: "active" };
  const upgrade = () => quietly(() => upgradePackage(new Request(`${ORIGIN}/api/player/payment/upgrade`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test" } }), flow, player));
  const upload = async () => {
    const file = receiptFile(), form = new FormData(); form.set("proof", file, file.name); form.set("terms", TERMS_VERSION);
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    return quietly(() => uploadProof(new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), flow, player));
  };
  const plan = () => database.prepare("SELECT * FROM payment_plans WHERE submission_id = ?").bind(id).first<Record<string, string | number | null>>();
  const events = async (kind: string) => (await database.prepare("SELECT actor_user_id, detail_json FROM plan_events WHERE submission_id = ? AND kind = ?").bind(id, kind).all<{ actor_user_id: string | null; detail_json: string }>()).results;
  const screen = () => paymentScreen(flow, player);
  const markup = async () => renderToStaticMarkup(createElement(PaymentScreenView, { screen: (await screen())!, embedded: true }));
  const sql = (text: string, ...binds: unknown[]) => database.prepare(text).bind(...binds).run();
  return { ...opened, id, flow, player, mails, upgrade, upload, plan, events, screen, markup, sql, setClock: (ms: number) => { clock = ms; } };
}

test("the card shows the upgrade amount and the price after paying; it is hidden for Two Window, Two Window only letters, legacy plans, a waiting proof, Custom plans and after expiry", async () => {
  const w = await world("awaiting_payment");
  try {
    const shown = await w.markup();
    assert.match(shown, /Before you pay/); assert.match(shown, /One Window covers window 1 only/); assert.match(shown, /Add window 2 before you pay/);
    assert.match(shown, /€900/); assert.match(shown, /<s[^>]*>€1,600 after you pay<\/s>/); assert.match(shown, /Upgrade to Two Window/);
    assert.match(shown, /Only available before you pay\. Once One Window is paid, window 2 is full price\./); assert.match(shown, /January 2027/); assert.match(shown, /Not covered yet/);
    assert.deepEqual((await w.screen())?.upgrade, { amount: "€900", after: "€1,600", total: "€2,500.00", totalLocal: "$2,750.00", split: null, window1: "January 2027", window2: "January 2028", window2Months: 12 });

    // A waiting proof hides it; once that proof is rejected it shows again.
    await w.sql("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('pp-1', ?, 1, '2026-11-17T00:00:00Z', '2026-11-17T00:00:00Z')", w.id);
    assert.equal((await w.screen())?.upgrade, null, "a proof waiting");
    await w.sql("UPDATE plan_payments SET rejected_at = '2026-11-17T01:00:00Z', reject_reason = 'Blurry' WHERE id = 'pp-1'");
    assert.ok((await w.screen())?.upgrade, "a rejected proof shows it again");

    for (const [change, label] of [["price_override = 1", "custom price"], ["schedule_json = '[{\"amountMinor\":1,\"dueOn\":\"2026-12-01\"}]'", "instalments"], ["split_custom = 1", "custom split"],
      ["reopen_requested_at = '2026-11-17T00:00:00Z'", "reopen waiting"], ["package = 'two_window'", "Two Window"]] as const) {
      await w.sql(`UPDATE payment_plans SET ${change} WHERE submission_id = ?`, w.id);
      assert.equal((await w.screen())?.upgrade, null, label);
      await w.sql("UPDATE payment_plans SET price_override = 0, schedule_json = NULL, split_custom = 0, reopen_requested_at = NULL, package = 'one_window' WHERE submission_id = ?", w.id);
    }
    await w.sql("UPDATE plan_pathway SET letter_version = 'two_only' WHERE submission_id = ?", w.id);
    assert.equal((await w.screen())?.upgrade, null, "Two Window only letter");
    await w.sql("UPDATE plan_pathway SET letter_version = 'full' WHERE submission_id = ?", w.id);
    w.setClock(Date.parse("2026-11-27T00:00:00Z"));
    assert.equal((await w.screen())?.upgrade, null, "expired");
    assert.equal((await w.upgrade()).status, 409, "the server refuses an expired offer");
  } finally { await w.proxy.dispose(); }
  const legacy = await world("awaiting_payment", null);
  try { assert.equal((await legacy.screen())?.upgrade, null, "a plan without a pathway"); } finally { await legacy.proxy.dispose(); }
  for (const state of ["proof_uploaded", "card_requested", "card_link_sent", "funds_received"] as const) {
    const other = await world(state);
    try { assert.equal((await other.screen())?.upgrade, null, state); assert.equal((await other.upgrade()).status, 409, `${state}: refused`); } finally { await other.proxy.dispose(); }
  }
});

test("the upgrade moves a full-payment plan to Two Window at the frozen price, once; logged, notified and emailed; the sent letter stays", async () => {
  const w = await world("awaiting_payment");
  try {
    const versionBefore = (await w.database.prepare("SELECT version FROM onboarding_submissions WHERE id = ?").bind(w.id).first<{ version: number }>())!.version;
    const response = await w.upgrade();
    assert.equal(response.status, 200, await response.clone().text());
    const plan = (await w.plan())!;
    assert.equal(plan.package, "two_window"); assert.equal(plan.windows, "January 2027 and January 2028");
    assert.equal(plan.bt_price_minor, 250000); assert.equal(plan.standard_price_minor, 250000); assert.equal(plan.split_first_minor, null);
    assert.equal(plan.price_row_id, "pr-up-two"); assert.equal(plan.fx_rates_json, LOCKED, "the locked rates stay");
    assert.equal(plan.letter_snapshot_json, '{"sent":true}', "the sent letter is not changed");
    assert.equal((await w.database.prepare("SELECT version FROM onboarding_submissions WHERE id = ?").bind(w.id).first<{ version: number }>())!.version, versionBefore + 1, "reminders decide again");

    const [event] = await w.events("package_upgraded");
    assert.equal(event.actor_user_id, w.player.id);
    const detail = JSON.parse(event.detail_json) as Record<string, unknown>;
    assert.deepEqual(detail.from, { package: "one_window", windows: "Winter 2027", price: "€1,600.00", split: null, priceRowId: "pr-up-one" });
    assert.deepEqual(detail.to, { package: "two_window", windows: "January 2027 and January 2028", price: "€2,500.00", split: null, priceRowId: "pr-up-two" });
    assert.equal(detail.by, "player"); assert.equal(detail.upgrade, "€900.00");

    const notified = (await w.database.prepare("SELECT account_id FROM notifications WHERE kind = 'package_upgraded' ORDER BY account_id").all<{ account_id: string }>()).results.map(row => row.account_id);
    assert.deepEqual(notified, ["closer-kaz", "lore", w.player.id].sort(), "the closer, the funds reviewer and the player");
    const sent = (await w.events("email_sent")).map(row => JSON.parse(row.detail_json) as { template: string; recipient: string; subject: string });
    assert.deepEqual(sent.map(row => [row.template, row.recipient]), [["package_upgraded", "player"], ["package_upgraded_copy", "payer"]]);
    assert.equal(sent[0].subject, "You upgraded to Two Window");

    // The screen and every currency follow the new price at the locked rate; the card is gone.
    const screen = (await w.screen())!;
    assert.equal(screen.price, "€2,500.00"); assert.equal(screen.packageLabel, "Two Window"); assert.equal(screen.upgrade, null);
    const usd = screen.banks.find(block => block.currency === "USD");
    assert.equal(usd?.amounts[0], "$2,750.00", "€2,500 at the locked 1.1");

    const again = await w.upgrade();
    assert.equal(again.status, 409); assert.equal(((await again.json()) as { error: string }).error, UPGRADE_CLOSED);
    assert.equal((await w.events("package_upgraded")).length, 1, "no double upgrade");
  } finally { await w.proxy.dispose(); }
});

test("a split plan takes the Two Window row's payments and moves its price row; without such a row there is no card", async () => {
  const w = await world("awaiting_payment_split");
  try {
    assert.deepEqual((await w.screen())?.upgrade?.split, { first: "€1,400.00", second: "€1,200.00" });
    assert.equal((await w.upgrade()).status, 200);
    const plan = (await w.plan())!;
    assert.deepEqual([plan.package, plan.bt_price_minor, plan.standard_price_minor, plan.split_first_minor, plan.split_second_minor, plan.price_row_id], ["two_window", 260000, 250000, 140000, 120000, "pr-up-two"]);
    assert.equal(plan.payment_option, "split");
  } finally { await w.proxy.dispose(); }
  const none = await world("awaiting_payment_split", { two: 240000 });
  try {
    assert.equal((await none.screen())?.upgrade, null, "no Two Window row at the frozen price");
    assert.equal((await none.upgrade()).status, 409);
    assert.equal((await none.plan())?.package, "one_window");
  } finally { await none.proxy.dispose(); }
});

test("after a proof is sent the upgrade is refused and nothing changes; a proof after an upgrade declares the new price", async () => {
  const w = await world("awaiting_payment");
  try {
    assert.equal((await w.upload()).status, 200);
    const refused = await w.upgrade();
    assert.equal(refused.status, 409);
    const plan = (await w.plan())!;
    assert.deepEqual([plan.package, plan.bt_price_minor], ["one_window", 160000]);
    assert.equal((await w.events("package_upgraded")).length, 0);
  } finally { await w.proxy.dispose(); }
  const u = await world("awaiting_payment");
  try {
    assert.equal((await u.upgrade()).status, 200);
    assert.equal((await u.upload()).status, 200);
    const proof = await u.database.prepare("SELECT declared_currency, declared_amount_minor FROM plan_payments WHERE submission_id = ?").bind(u.id).first<{ declared_currency: string; declared_amount_minor: number }>();
    assert.equal(proof?.declared_amount_minor, quoteMinor(250000, proof!.declared_currency, { USD: "1.1", GBP: "0.85" }));
  } finally { await u.proxy.dispose(); }
});
