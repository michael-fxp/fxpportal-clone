import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Mail } from "../src/lib/approval-notice";
import { PaymentScreenView } from "../src/components/payment-screen";
import { fullToSplitTotals, planChangedNote, updatedLetterMail } from "../src/lib/payment-flow-mail";
import { moneyMinor, quoteMinor } from "../src/lib/payment-plan";
import { letterMoney, loadPlan, paymentScreen } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { changePlan, decidePlanChangeApproval } from "../src/server/plan-change";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

Object.assign(globalThis, { React });

/*
 * Issue #449 (R2 §5.2, "Full to split"): after an approved change from paying in full to a split, email 27 (player, payer and parent copies) and the payment screen show the old
 * total next to the new one, read from the stored plan versions, in the agreed currency. Other changes keep today's email 27 and screen; a declined change sends nothing.
 * Local D1 and R2, a fixed clock, a capturing mailer, no network.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), AT = "2026-11-01T00:00:00.000Z";
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const post = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", body: JSON.stringify(body), headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" } });

/** Jaden: funds reviewer and approver. Kaz: the closer who onboarded the player. */
const STAFF = { jaden: { id: "jaden", role: "admin", status: "active" }, kaz: { id: "closer-kaz", role: "closer", status: "active" } };
type Who = keyof typeof STAFF;

async function world(state: "awaiting_payment" | "awaiting_payment_split" = "awaiting_payment") {
  const opened = await openPortalDb(), { database, files } = opened, id = seedSubmissionId(state);
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer,is_funds_approver) VALUES ('jaden','Jaden','jaden@example.test','admin','active',1,1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-kaz','Kaz Closer','kaz@example.test','closer','active',1)"),
    database.prepare("INSERT INTO price_lists(id, name, created_at, updated_at) VALUES ('pl-up', 'Up', ?, ?)").bind(AT, AT),
    database.prepare(`INSERT INTO price_book_rows(id, list_id, program, full_minor, first_minor, second_minor, created_at, updated_at) VALUES
      ('pr-up-one', 'pl-up', 'one_window', 160000, 90000, 80000, ?, ?), ('pr-up-two', 'pl-up', 'two_window', 250000, 160000, 100000, ?, ?)`).bind(AT, AT, AT, AT),
    database.prepare("INSERT INTO price_list_closers(account_id, list_id, assigned_at) VALUES ('closer-kaz', 'pl-up', ?)").bind(AT),
  ]);
  await run(database, seedSettingsSql(AT));
  await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25", closerEmail: "kaz@example.test" }));
  await database.batch([
    database.prepare("UPDATE payment_plans SET price_row_id = 'pr-up-one', price_list_name = 'Up', bt_price_minor = 160000, standard_price_minor = 160000, saving_minor = 0 WHERE submission_id = ? AND payment_option = 'full'").bind(id),
    database.prepare(`INSERT INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version,
      one_window_minor, two_window_minor, created_at, updated_at) VALUES (?, 'undecided', 0, '2027-01', 'Semi Pro', 'mens_minutes', 12, 'Entry Pro', 'full_season', 'full', 160000, 250000, ?, ?)`).bind(id, AT, AT),
    database.prepare("INSERT INTO letter_files(submission_id, object_key, values_hash, stored_at) VALUES (?, ?, 'h1', ?)").bind(id, `letters/${id}/FXP-FIRST.pdf`, AT),
    database.prepare("INSERT INTO scheduled_sends(key, sent_at, completed_at) VALUES (?, ?, ?)").bind(`activation:letter:${id}`, AT, AT),
  ]);
  await files.put(`letters/${id}/FXP-FIRST.pdf`, new TextEncoder().encode("%PDF-first"));
  const mails: Mail[] = [];
  const flow: FlowDeps = { database, files, mailer: async mail => { mails.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW };
  const answer = async (response: Response) => ({ status: response.status, body: await response.json() as Record<string, unknown> });
  const change = (who: Who, body: Record<string, unknown>) => quietly(async () => answer(await changePlan(post(`/api/approvals/${id}/plan-change`, body), flow, STAFF[who], id)));
  const decide = (who: Who, body: Record<string, unknown>) => quietly(async () => answer(await decidePlanChangeApproval(post(`/api/approvals/${id}/plan-change/approval`, body), flow, STAFF[who], id)));
  const updated = () => mails.filter(mail => /updated Acceptance Letter/.test(mail.subject));
  const screen = async () => (await quietly(() => paymentScreen(flow, { id: `seed-pay-${state}`, role: "player", status: "active" })))!;
  const html = async () => renderToStaticMarkup(createElement(PaymentScreenView, { screen: await screen(), embedded: true }));
  /** The closer asks for Two Window as a split (€2,600.00 in 2 payments) and the funds approver approves it. */
  const fullToSplit = async () => {
    const asked = await change("kaz", { planVersion: 1, priceRowId: "pr-up-two", paymentOption: "split" });
    assert.equal(asked.status, 200, JSON.stringify(asked.body));
    const approved = await decide("jaden", { approvalId: (asked.body.approval as { id: string }).id, decision: "approve" });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
  };
  return { ...opened, id, flow, mails, change, decide, updated, screen, html, fullToSplit };
}

test("the totals: full to split only, in the agreed currency, a Custom plan counts its instalments, a bad amount shows nothing", () => {
  assert.deepEqual(fullToSplitTotals({ paymentOption: "full", btPriceMinor: 250000 }, { paymentOption: "split", btPriceMinor: 260000 }), { before: "€2,500.00 in full", now: "€2,600.00 in 2 payments" });
  assert.deepEqual(fullToSplitTotals({ paymentOption: "full", btPriceMinor: 250000 }, { paymentOption: "split", btPriceMinor: 270000, schedule: [{}, {}, {}] }, minor => `£${minor / 100}`),
    { before: "£2500 in full", now: "£2700 in 3 payments" });
  assert.equal(planChangedNote({ before: "€2,500.00 in full", now: "€2,600.00 in 2 payments" }), "Your plan changed from €2,500.00 in full to €2,600.00 in 2 payments.");
  for (const [before, after] of [
    [{ paymentOption: "split", btPriceMinor: 260000 }, { paymentOption: "full", btPriceMinor: 250000 }],
    [{ paymentOption: "full", btPriceMinor: 160000 }, { paymentOption: "full", btPriceMinor: 250000 }],
    [{ paymentOption: "split", btPriceMinor: 170000 }, { paymentOption: "split", btPriceMinor: 260000 }],
    [{ paymentOption: "full", btPriceMinor: Number.NaN }, { paymentOption: "split", btPriceMinor: 260000 }],
    [{ paymentOption: "full" }, { paymentOption: "split", btPriceMinor: 260000 }],
    [{ paymentOption: "full", btPriceMinor: 250000 }, { paymentOption: "split", btPriceMinor: "2600" }],
    [null, { paymentOption: "split", btPriceMinor: 260000 }],
  ] as const) assert.equal(fullToSplitTotals(before, after), null, JSON.stringify([before, after]));
});

test("email 27 without totals is today's email; with totals it adds Before and Now rows", () => {
  const input = { to: "ana@example.test", playerName: "Ana Silva", copy: false, program: "Two Window", payment: "In full", investment: "€2,500.00", heldUntilOn: "2026-11-30", baseUrl: ORIGIN };
  const plain = updatedLetterMail(input);
  assert.deepEqual(updatedLetterMail({ ...input, totals: null }), plain);
  assert.doesNotMatch(plain.text, /Before|in full/);
  const split = updatedLetterMail({ ...input, totals: { before: "€2,500.00 in full", now: "€2,600.00 in 2 payments" } });
  assert.ok(split.text.includes("€2,500.00 in full") && split.text.includes("€2,600.00 in 2 payments"), split.text);
  assert.match(split.html, /Before[\s\S]*€2,500\.00 in full[\s\S]*Now[\s\S]*€2,600\.00 in 2 payments/);
  assert.equal(split.subject, plain.subject);
});

test("an approved full to split: email 27 (player and payer) and the payment screen show the old and the new total until a proof is sent", async () => {
  const w = await world();
  try {
    assert.equal((await w.screen()).planChanged, null, "no change, no note");
    await w.fullToSplit();
    // The seeded offer is in USD at a locked rate: the agreed currency, as the payment screen's first bank block shows it.
    const money = await letterMoney(w.database, (await loadPlan(w.database, w.id))!), before = `${money(160000)} in full`, now = `${money(260000)} in 2 payments`;
    assert.match(before, /^\$1,\d{3}\.\d{2} in full$/);
    const mails = w.updated();
    assert.ok(mails.length >= 2, "the player and the payer");
    for (const mail of mails) {
      assert.ok(mail.text.includes(`Before: ${before}`), mail.text);
      assert.ok(mail.text.includes(`Now: ${now}`), mail.text);
      assert.doesNotMatch(mail.text, /NaN|undefined/);
      assert.match(mail.text, /Place held until: 25\/11\/2026/, "DD/MM/YYYY dates");
    }
    const note = `Your plan changed from ${before} to ${now}.`;
    assert.equal((await w.screen()).planChanged, note);
    assert.ok((await w.html()).includes(note));
    // A rejected proof keeps the note; a proof waiting removes it.
    await w.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at, rejected_at, reject_reason) VALUES ('pp-x', ?, 1, ?, ?, ?, 'Unreadable')").bind(w.id, AT, AT, AT).run();
    assert.equal((await w.screen()).planChanged, note);
    await w.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('pp-1', ?, 1, ?, ?)").bind(w.id, AT, AT).run();
    assert.equal((await w.screen()).planChanged, null);
  } finally { await w.proxy.dispose(); }
});

test("a non-EUR offer: both totals in the agreed currency at the locked rate", async () => {
  const w = await world();
  try {
    const locked = JSON.stringify({ rates: { GBP: "1.1765" }, perEur: { GBP: "0.85", USD: "1.1" }, takenAt: "2026-11-17T00:00:00.000Z", source: "test" });
    await w.database.prepare("UPDATE payment_plans SET settlement_currency = 'GBP', fx_rates_json = ?, fx_fixed_at = ? WHERE submission_id = ?").bind(locked, "2026-11-17T00:00:00.000Z", w.id).run();
    await w.fullToSplit();
    const gbp = (minor: number) => moneyMinor(quoteMinor(minor, "GBP", { GBP: "0.85" })!, "GBP");
    const player = w.updated()[0]!;
    assert.ok(player.text.includes(`${gbp(160000)} in full`) && player.text.includes(`${gbp(260000)} in 2 payments`), player.text);
    assert.equal((await w.screen()).planChanged, `Your plan changed from ${gbp(160000)} in full to ${gbp(260000)} in 2 payments.`);
  } finally { await w.proxy.dispose(); }
});

test("other changes keep today's email 27 and screen; a declined full to split sends nothing", async () => {
  const w = await world();
  try {
    // Declined: no version, no email, no note.
    const asked = await w.change("kaz", { planVersion: 1, priceRowId: "pr-up-two", paymentOption: "split" });
    const declined = await w.decide("jaden", { approvalId: (asked.body.approval as { id: string }).id, decision: "decline", reason: "Pay in full as agreed." });
    assert.equal(declined.status, 200);
    assert.equal(w.updated().length, 0); assert.equal((await w.screen()).planChanged, null);
    // A program change (in full to in full): email 27 as today.
    assert.equal((await w.change("kaz", { planVersion: 1, priceRowId: "pr-up-two", paymentOption: "full" })).status, 200);
    for (const mail of w.updated()) assert.doesNotMatch(mail.text, /Before|in 2 payments/);
    assert.equal((await w.screen()).planChanged, null);
  } finally { await w.proxy.dispose(); }
  const s = await world("awaiting_payment_split");
  try {
    // Split to full: email 27 as today.
    const done = await s.change("jaden", { priceRowId: "pr-up-one", paymentOption: "full" });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.ok(s.updated().length > 0);
    for (const mail of s.updated()) assert.doesNotMatch(mail.text, /Before|in 2 payments/);
    assert.equal((await s.screen()).planChanged, null);
  } finally { await s.proxy.dispose(); }
});
