import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { activatePlan, paymentScreen, planAction, planReview } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { PLAN_CHANGE_ALREADY, PLAN_CHANGE_MISSING, PLAN_CHANGE_NOT_OPEN, PLAN_CHANGE_PREFIX, requestPlanChange } from "../src/server/plan-change-request";
import { listPaymentTasks, openTaskCount, paymentTaskAction } from "../src/server/payment-tasks";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { letterSummary } from "../src/lib/payment-flow-mail";
import type { LetterInput } from "../src/lib/payment-flow-mail";
import { amountDueMinor, letterPriceProblem, moneyMinor, quoteMinor } from "../src/lib/payment-plan";
import type { Mail } from "../src/lib/approval-notice";
import { PaymentScreenView } from "../src/components/payment-screen";
import { PaymentPlanReview } from "../src/components/payment-plan-review";
import { PaymentTaskList } from "../src/components/payment-task-list";
import { openPortalDb } from "./portal-db";

/*
 * Issue #359 (R2 fix first): the letter email never shows €NaN and shows the agreed amount in the agreed currency; a missing price holds the letter and alerts the admins; the
 * admin's "Full price" is the program price (no card fee); the player cannot change their plan and asks the team instead (a staff task). Local D1 and R2, a fixed clock, no network,
 * a capturing mailer (no real email).
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const rowsText = (rows: ReturnType<typeof letterSummary>) => rows.map(row => `${row[0]}: ${row[1]}`).join("\n");

const LETTER: LetterInput = {
  playerName: "Ana Silva", package: "one_window", windows: "January 2027", offerExpiresOn: "2026-11-30", reference: "FXP-TEST01", paymentOption: "full", btPriceMinor: 250000, standardPriceMinor: 250000,
  savingMinor: 0, splitFirstMinor: null, splitSecondMinor: null, splitDueDate: null, firstFundsOn: null,
};

test("the letter email shows €2,500.00 for One Window, Two Window and Two Window only, and €1,250.00 twice for a split; never NaN or undefined", () => {
  for (const [label, input] of [
    ["One Window", LETTER], ["Two Window", { ...LETTER, package: "two_window", windows: "January 2027 and January 2028" }], ["Two Window only", { ...LETTER, package: "two_window", windows: "January 2028" }],
  ] as const) {
    const text = rowsText(letterSummary(input));
    assert.match(text, /Investment: €2,500\.00 by bank transfer/, label);
    assert.doesNotMatch(text, /NaN|undefined/, label);
  }
  const split = rowsText(letterSummary({ ...LETTER, paymentOption: "split", splitFirstMinor: 125000, splitSecondMinor: 125000, splitDueDate: "2026-12-28" }));
  assert.match(split, /First payment: €1,250\.00 now/); assert.match(split, /Second payment: €1,250\.00 by 28\/12\/2026/); assert.doesNotMatch(split, /NaN|undefined/);
  // A broken amount (as an old row or a bad snapshot could carry) never prints NaN; the send is held before this anyway.
  for (const broken of [Number.NaN, 0, null, undefined, "2500" as unknown]) {
    const text = rowsText(letterSummary({ ...LETTER, btPriceMinor: broken as number }));
    assert.doesNotMatch(text, /NaN|undefined/, String(broken)); assert.match(text, /Investment: to be confirmed/);
    assert.equal(letterPriceProblem({ ...LETTER, btPriceMinor: broken as number }), "price", String(broken));
  }
  assert.equal(letterPriceProblem(LETTER), null);
  assert.equal(letterPriceProblem({ ...LETTER, paymentOption: "split", splitFirstMinor: 125000, splitSecondMinor: Number.NaN }), "split");
  assert.equal(letterPriceProblem({ ...LETTER, paymentOption: "split", schedule: [{ amountMinor: 100000, dueOn: "2026-12-01" }, { amountMinor: Number.NaN, dueOn: "2027-01-01" }] }), "instalments");
});

test("the card price is the program price, the same as a bank transfer: no card fee (issue #596)", () => {
  const plan = { paymentOption: "full", btPriceMinor: 250000, standardPriceMinor: 250000, savingMinor: 0, splitFirstMinor: null, splitSecondMinor: null, paidInFullCard: true };
  assert.equal(amountDueMinor(plan, 1), 250000); assert.equal(amountDueMinor(plan, 2), 0);
  assert.equal(amountDueMinor({ ...plan, paymentOption: "split", btPriceMinor: 260000, splitFirstMinor: 160000, splitSecondMinor: 100000 }, 1), 250000, "a split switched to a card link pays the full program price");
});

async function world(state: SeedState = "awaiting_payment") {
  const opened = await openPortalDb(), { database } = opened, at = "2026-11-01T00:00:00.000Z", id = seedSubmissionId(state);
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-kaz','Kaz Closer','kaz@example.test','closer','active',1)"),
  ]);
  await run(database, seedSettingsSql(at));
  await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25", closerEmail: "kaz@example.test" }));
  const mails: Mail[] = [];
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { mails.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW };
  const player = { id: `seed-pay-${state}`, role: "player", status: "active" }, lore = { id: "lore", role: "admin", status: "active" };
  const post = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", body: JSON.stringify(body), headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" } });
  const ask = (message: unknown) => quietly(() => requestPlanChange(post("/api/player/payment/plan-change-request", { message }), flow, player));
  const review = () => planReview(database, id, { id: "lore", reviewer: true, approver: false, welcomePack: false }, { zone: "UTC", nowMs: NOW });
  const sql = (text: string, ...binds: unknown[]) => database.prepare(text).bind(...binds).run();
  /** The plan as setup leaves it before the letter: not activated, no step done. */
  const unsent = () => database.batch([
    database.prepare("UPDATE payment_plans SET activated_at = NULL, letter_sent_at = NULL, activation_failed_at = NULL WHERE submission_id = ?").bind(id),
    database.prepare("DELETE FROM scheduled_sends WHERE key LIKE ?").bind(`activation:%:${id}`),
  ]);
  return { ...opened, id, flow, mails, player, lore, post, ask, review, sql, unsent };
}

test("a non-EUR offer: the letter email shows the amount and symbol of the payment screen's first bank block", async () => {
  const w = await world();
  try {
    const locked = JSON.stringify({ rates: { GBP: "1.1765" }, perEur: { GBP: "0.85", USD: "1.1" }, takenAt: "2026-11-17T00:00:00.000Z", source: "test" });
    await w.sql("UPDATE payment_plans SET settlement_currency = 'GBP', fx_rates_json = ?, fx_fixed_at = ? WHERE submission_id = ?", locked, "2026-11-17T00:00:00.000Z", w.id);
    await w.unsent();
    await quietly(() => activatePlan(w.flow, w.id));
    const letter = w.mails.find(mail => /, your FUTXPERFORM Acceptance Letter$/.test(mail.subject));
    assert.ok(letter, "the letter went");
    const screen = (await paymentScreen(w.flow, w.player))!, primary = screen.banks.find(block => block.primary)!;
    assert.equal(primary.currency, "GBP");
    assert.equal(primary.amounts[0], moneyMinor(quoteMinor(250000, "GBP", { GBP: "0.85" })!, "GBP"));
    assert.ok(letter.text.includes(`Investment: ${primary.amounts[0]} by bank transfer`), letter.text);
    assert.doesNotMatch(letter.text, /NaN|undefined/);
  } finally { await w.proxy.dispose(); }
});

test("a missing price holds the letter and alerts the admins on the record; after the price is set, Retry setup emails sends exactly one letter", async () => {
  const w = await world();
  try {
    await w.unsent();
    // SQLite keeps a text value in the INTEGER column (its CHECK compares text above numbers): the shape an unreadable price reaches the code in.
    await w.sql("UPDATE payment_plans SET bt_price_minor = 'missing' WHERE submission_id = ?", w.id);
    assert.equal(await quietly(() => activatePlan(w.flow, w.id)), "failed");
    assert.equal(w.mails.filter(mail => /Acceptance Letter/.test(mail.subject)).length, 0, "no letter email");
    const held = await w.database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'letter_held'").bind(w.id).all<{ detail_json: string }>();
    assert.deepEqual(held.results.map(row => JSON.parse(row.detail_json)), [{ reason: "price_missing", missing: "price" }]);
    const notices = (await w.database.prepare("SELECT account_id, title, href FROM notifications WHERE kind = 'letter_price_missing' ORDER BY account_id").all<{ account_id: string; title: string; href: string }>()).results;
    assert.deepEqual(notices.map(row => row.account_id), ["closer-kaz", "lore"]);
    assert.match(notices[0].title, /Letter not sent for .+: price missing/); assert.equal(notices[0].href, `/approvals/${w.id}`);
    // The retry job leaves it alone (a second run adds no alert).
    assert.equal(await quietly(() => activatePlan(w.flow, w.id)), "failed");
    assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'letter_price_missing'").first<{ n: number }>())?.n, 2);

    const review = (await w.review())!;
    assert.match(review.letterPriceMissing ?? "", /the agreed price is missing/);
    const markup = renderToStaticMarkup(createElement(PaymentPlanReview, { initial: review, invoicing: false }));
    assert.match(markup, /Letter not sent: price missing/); assert.match(markup, /the agreed price is missing/); assert.match(markup, /Retry setup emails/);

    await w.sql("UPDATE payment_plans SET bt_price_minor = 250000 WHERE submission_id = ?", w.id);
    const retried = await quietly(() => planAction(w.post(`/api/approvals/${w.id}/plan`, { action: "retry_activation" }), w.flow, w.lore, w.id));
    assert.equal(retried.status, 200, await retried.clone().text());
    const sent = w.mails.filter(mail => /, your FUTXPERFORM Acceptance Letter$/.test(mail.subject));
    assert.equal(sent.length, 1, "exactly one letter");
    assert.ok(sent[0].text.includes("Investment: €2,500.00 by bank transfer"));
    assert.equal((await w.review())?.letterPriceMissing, null);
  } finally { await w.proxy.dispose(); }
});

test("admin Payment plan: Full price is the program price, the same for a card (€2,500.00)", async () => {
  const w = await world();
  try {
    const review = (await w.review())!;
    assert.equal(review.price, "€2,500.00"); assert.equal(review.standardPrice, "€2,500.00");
    const markup = renderToStaticMarkup(createElement(PaymentPlanReview, { initial: review, invoicing: false }));
    // Issue #656: each fact once. The price the player pays is the amount due in the summary; "Full price" and "Price" rows return only where they differ from it.
    assert.match(markup, /<dt>Amount due now<\/dt><dd>€2,500\.00<\/dd>/); assert.doesNotMatch(markup, /2,625|\(card\)|Full price/);
    const listed = renderToStaticMarkup(createElement(PaymentPlanReview, { initial: { ...review, standardPrice: "€3,000.00" }, invoicing: false }));
    assert.match(listed, /Full price[\s\S]*?€3,000\.00/, "a program price above the agreed one is still listed");
  } finally { await w.proxy.dispose(); }
});

test("Request a change to my plan: a staff task in the Payment tasks queue and a notice; Change requested while open; closed by Mark as handled; refused after payment", async () => {
  const w = await world();
  try {
    const before = await w.database.prepare("SELECT package, payment_option, bt_price_minor FROM payment_plans WHERE submission_id = ?").bind(w.id).first();
    assert.equal(await openTaskCount(w.database), 0);
    const blank = await w.ask("   ");
    assert.equal(blank.status, 400); assert.equal(((await blank.json()) as { error: string }).error, PLAN_CHANGE_MISSING);

    const asked = await w.ask("I want to pay in two parts.");
    assert.equal(asked.status, 200, await asked.clone().text());
    const text = `${PLAN_CHANGE_PREFIX}I want to pay in two parts.`;
    assert.equal(((await asked.json()) as { request: { text: string } }).request.text, text);
    assert.equal(await openTaskCount(w.database), 1, "the Payment tasks count");
    const [task] = await listPaymentTasks(w.database, "open");
    assert.deepEqual([task.kind, task.kindLabel, task.submissionId, task.request], ["plan_change_request", "Plan change request", w.id, text]);
    const notices = (await w.database.prepare("SELECT account_id, title, body FROM notifications WHERE kind = 'plan_change_request' ORDER BY account_id").all<{ account_id: string; title: string; body: string }>()).results;
    assert.deepEqual(notices.map(row => row.account_id), ["closer-kaz", "lore"]);
    assert.match(notices[0].title, /asked to change their plan/); assert.equal(notices[0].body, text);
    assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = 'plan_change_requested'").bind(w.id).first<{ n: number }>())?.n, 1);
    assert.deepEqual(await w.database.prepare("SELECT package, payment_option, bt_price_minor FROM payment_plans WHERE submission_id = ?").bind(w.id).first(), before, "the plan does not change");

    // While it is open: Change requested, and no second request.
    const again = await w.ask("Something else.");
    assert.equal(again.status, 409); assert.equal(((await again.json()) as { error: string }).error, PLAN_CHANGE_ALREADY);
    const screen = (await paymentScreen(w.flow, w.player))!;
    assert.equal(screen.planChangeRequest?.text, text);
    const markup = renderToStaticMarkup(createElement(PaymentScreenView, { screen, embedded: true }));
    assert.match(markup, /Change requested/); assert.doesNotMatch(markup, /Request a change to my plan/);
    const card = renderToStaticMarkup(createElement(PaymentTaskList, { tasks: [task], approver: false, onAnswer: () => undefined }));
    assert.match(card, /Plan change request/); assert.match(card, /I&#x27;d like to change my plan: I want to pay in two parts\./); assert.match(card, /Mark as handled/); assert.doesNotMatch(card, /First payment/);

    // A funds reviewer marks it handled with a note: the player can ask again.
    const handled = await quietly(() => paymentTaskAction(w.post(`/api/payment-tasks/${task.id}`, { action: "resolve", reason: "Spoke with Ana, the plan stays." }), w.flow, w.lore, task.id));
    assert.equal(handled.status, 200, await handled.clone().text());
    assert.equal(((await handled.json()) as { message: string }).message, "Marked as handled. The plan did not change.");
    assert.equal(await openTaskCount(w.database), 0);
    assert.equal((await paymentScreen(w.flow, w.player))?.planChangeRequest, null);
    assert.equal((await w.ask("Two parts please.")).status, 200, "a new request after the first closed");
  } finally { await w.proxy.dispose(); }
  const paid = await world("funds_received");
  try {
    const refused = await paid.ask("Change it.");
    assert.equal(refused.status, 409); assert.equal(((await refused.json()) as { error: string }).error, PLAN_CHANGE_NOT_OPEN);
    assert.equal(await openTaskCount(paid.database), 0);
  } finally { await paid.proxy.dispose(); }
});

test("the payment wizard: Request a change to my plan on Your plan and on Review and send; only the Proof section has a Change link", async () => {
  const w = await world();
  try {
    const markup = renderToStaticMarkup(createElement(PaymentScreenView, { screen: (await paymentScreen(w.flow, w.player))!, embedded: true }));
    assert.equal(markup.match(/Request a change to my plan/g)?.length, 2, "Your plan step and the Plan section of Review and send");
    const changes = [...markup.matchAll(/class="link pay-review__change"[^>]*>Change<span class="sr-only"> ([a-z ]+)<\/span>/g)].map(match => match[1]);
    assert.deepEqual(changes, ["proof"]);
  } finally { await w.proxy.dispose(); }
});
