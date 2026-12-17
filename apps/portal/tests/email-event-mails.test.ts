import assert from "node:assert/strict";
import test from "node:test";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { loadPlan, planAction } from "../src/server/payment-flow";
import { offerReopenedMails } from "../src/server/event-mails";
import type { FlowDeps } from "../src/server/payment-flow";
import { claimMail, launchedAt, mailClaimKey, recipientHash, recipients, sendOnce } from "../src/server/mail-once";
import { captureMailer } from "../src/server/approval-notice";
import { seedEmail, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import type { Mail } from "../src/lib/approval-notice";
import { TEST_MAIL_RECIPIENTS } from "../src/lib/mail-guard";
import { ASK_TO_REOPEN_BUTTON, FULLY_PAID_NEXT_STEPS_LINE, OFFER_ENDED_SUBJECT, OFFER_REOPENED_SUBJECT, fullyPaidMail, offerEndedMail, smallBalanceMail } from "../src/lib/payment-flow-mail";
import { openPortalDb } from "./portal-db";

/*
 * Issue #337, PR B (PRD "Email redesign (Black Card)", section 8): the once-per-event claim and emails 24, 25, 26, 28 and 30, against a local D1 with a recording mailer and a
 * fixed clock. No network, no real mail.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
// The seeds' offers are date-only (2026-11-25), so the deadline is the end of that day in the business zone (UTC).
const DEADLINE = Date.parse("2026-11-26T00:00:00Z");
const REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const jsonRequest = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });

async function world(states: readonly SeedState[], options: { environment?: FlowDeps["environment"]; mailer?: FlowDeps["mailer"] } = {}) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25" }));
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: options.mailer ?? (async mail => { sent.push(mail); }), environment: options.environment ?? "production",
    testRecipients: options.environment && options.environment !== "production" ? TEST_MAIL_RECIPIENTS : [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const linkParent = async (state: SeedState, email: string) => {
    const id = `parent-${state}`;
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?, 'Pat Parent', ?, 'parent', 'active', 1)").bind(id, email).run();
    await database.prepare("UPDATE payment_plans SET parent_account_id = ? WHERE submission_id = ?").bind(id, sub(state)).run();
  };
  const setPayer = (state: SeedState, email: string) => database.prepare("UPDATE payment_plans SET payer_email = ? WHERE submission_id = ?").bind(email, sub(state)).run();
  const setPlayer = (state: SeedState, email: string) => database.prepare("UPDATE onboarding_submissions SET player_email = ? WHERE id = ?").bind(email, sub(state)).run();
  const act = (state: SeedState, body: unknown) => quietly(() => planAction(jsonRequest(`/api/approvals/${sub(state)}/plan`, body), flow, REVIEWER, sub(state)));
  const plan = (state: SeedState) => database.prepare("SELECT * FROM payment_plans WHERE submission_id = ?").bind(sub(state)).first<Record<string, string | number | null>>();
  return { ...opened, sent, flow, linkParent, setPayer, setPlayer, act, plan, jobs: () => quietly(() => runPaymentJobs(flow)), setClock: (ms: number) => { clock = ms; } };
}
const to = (mails: Mail[], subject: string | RegExp) => mails.filter(mail => typeof subject === "string" ? mail.subject === subject : subject.test(mail.subject)).map(mail => mail.to).sort();

/* ---------- The claim (criterion 1) ---------- */

test("recipients: trimmed, lowercased for the comparison, one per address, the first role wins", () => {
  assert.deepEqual(recipients([{ audience: "player", to: " Ana@Example.test " }, { audience: "payer", to: "ana@example.test" }, { audience: "parent", to: "" }, { audience: "parent", to: null }, { audience: "payer", to: "pat@example.test" }]),
    [{ audience: "player", to: "Ana@Example.test" }, { audience: "payer", to: "pat@example.test" }]);
});

test("the claim key holds the SHA-256 of the lowercased address, never the address", async () => {
  const hash = await recipientHash(" Ana@Example.TEST ");
  assert.equal(hash, await recipientHash("ana@example.test"));
  assert.match(hash, /^[0-9a-f]{64}$/);
  const key = mailClaimKey("25", "sub-1:1764115200", hash);
  assert.equal(key, `mail:25:sub-1:1764115200:${hash}`);
  assert.doesNotMatch(key, /@|example/);
});

test("two claims at the same time: one wins; the guard is checked in the claim itself; a failed send after the claim is not sent again", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const input = { email: "25", event: "e-1", to: "ana@example.test" }, at = new Date(NOW).toISOString();
    const wins = await Promise.all(Array.from({ length: 8 }, () => claimMail(database, input, at)));
    assert.equal(wins.filter(Boolean).length, 1, "one of eight parallel claims");
    assert.equal(await claimMail(database, { ...input, to: "ANA@example.test " }, at), false, "the same address in another case is the same claim");
    assert.equal(await claimMail(database, { ...input, event: "e-2" }, at, { sql: "1 = ?", binds: [0] }), false, "a guard that no longer holds claims nothing");
    assert.equal(await claimMail(database, { ...input, event: "e-2" }, at, { sql: "1 = ?", binds: [1] }), true);

    const delivered: string[] = [];
    const targets = recipients([{ audience: "player", to: "ana@example.test" }, { audience: "payer", to: "pat@example.test" }, { audience: "parent", to: "Pat@example.test" }]);
    const send = () => sendOnce(database, { email: "26", event: "e-3", targets, at, deliver: async target => { delivered.push(target.to); } });
    const [a, b] = await Promise.all([send(), send()]);
    assert.equal(a + b, 2, "two runs at once: one claim per address");
    assert.deepEqual(delivered.sort(), ["ana@example.test", "pat@example.test"]);

    let calls = 0;
    const failing = () => quietly(() => sendOnce(database, { email: "28", event: "e-4", targets: [targets[0]!], at, deliver: async () => { calls++; throw new Error("mailer down"); } }));
    assert.equal(await failing(), 1);
    assert.equal(await failing(), 0, "the claimed key stays: no second try");
    assert.equal(calls, 1);
  } finally { await proxy.dispose(); }
});

test("the launch time is written once, by the first run, and read by every later run", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const [a, b] = await Promise.all([launchedAt(database, "25", "2026-12-01T10:00:00.000Z"), launchedAt(database, "25", "2026-12-01T10:00:01.000Z")]);
    assert.equal(a, b);
    assert.equal(await launchedAt(database, "25", "2026-12-09T00:00:00.000Z"), a);
  } finally { await proxy.dispose(); }
});

/* ---------- Email 24 (criterion 3) ---------- */

test("email 24: the payer, the player and the parent each get one copy in the last 24 hours, with their own wording; a shared address gets one", async () => {
  const w = await world(["awaiting_payment", "awaiting_payment_split"]);
  try {
    await w.linkParent("awaiting_payment", "pat-parent@example.test");
    // awaiting_payment_split: the payer is the parent, so that address gets one copy.
    await w.setPayer("awaiting_payment_split", "pat-shared@example.test");
    await w.linkParent("awaiting_payment_split", "Pat-Shared@example.test");
    await w.jobs();
    w.sent.length = 0;
    w.setClock(DEADLINE - 6 * HOUR);
    const [a, b] = await Promise.all([w.jobs(), w.jobs()]);
    assert.equal(a.reminderCopies + b.reminderCopies, 3, "two runs at once: the player of each plan and the separate parent of the first; the shared payer and parent address is the payer's reminder");
    const ends = w.sent.filter(mail => mail.subject === "Your FUTXPERFORM offer ends soon");
    assert.deepEqual(ends.map(mail => mail.to).sort(), [seedEmail("awaiting_payment"), seedEmail("awaiting_payment_split"), "pat-parent@example.test", "pat-shared@example.test", "payer@example.test"].sort());
    const player = ends.find(mail => mail.to === seedEmail("awaiting_payment"))!, parent = ends.find(mail => mail.to === "pat-parent@example.test")!, payer = ends.find(mail => mail.to === "payer@example.test")!;
    assert.match(player.text, /Your place is held until/); assert.match(player.text, /Complete your payment/);
    assert.match(payer.text, /'s place is held until/); assert.match(parent.text, /'s place is held until/);
    const again = await w.jobs();
    assert.equal(again.reminderCopies + again.reminders, 0, "nothing twice");
  } finally { await w.proxy.dispose(); }
});

test("email 24: a proof uploaded before the last day stops the player's and the parent's copies too", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    await w.linkParent("awaiting_payment", "pat-parent@example.test");
    await w.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('pp-1', ?, 1, ?, ?)").bind(sub("awaiting_payment"), new Date(NOW).toISOString(), new Date(NOW).toISOString()).run();
    w.setClock(DEADLINE - 6 * HOUR);
    const counts = await w.jobs();
    assert.equal(counts.reminderCopies, 0);
    assert.equal(w.sent.filter(mail => mail.subject === "Your FUTXPERFORM offer ends soon").length, 0);
  } finally { await w.proxy.dispose(); }
});

/* ---------- Email 25 (criteria 4 and 5) ---------- */

test("email 25: only deadlines that pass after the first run; once per deadline and recipient, also with two runs at once; the reopen button while the player can ask", async () => {
  const w = await world(["awaiting_payment", "expired"]);
  try {
    await w.linkParent("awaiting_payment", "pat-parent@example.test");
    // The first run after the release: the "expired" seed's offer had already ended, so it gets nothing, now or later.
    await w.jobs();
    w.sent.length = 0;
    w.setClock(DEADLINE + 20 * MINUTE);
    const [a, b] = await Promise.all([w.jobs(), w.jobs()]);
    assert.equal(a.offerEnded + b.offerEnded, 3, "player, payer and parent of the offer that ended after the release");
    assert.deepEqual(to(w.sent, OFFER_ENDED_SUBJECT), [seedEmail("awaiting_payment"), "pat-parent@example.test", "payer@example.test"].sort(), "one copy each, none for the offer that ended before");
    const player = w.sent.find(mail => mail.to === seedEmail("awaiting_payment"))!;
    assert.match(player.text, new RegExp(`${ASK_TO_REOPEN_BUTTON}: ${ORIGIN}/player/payment`));
    assert.match(player.text, /until 23:59 the day after the reopen, your time\./);
    assert.doesNotMatch(player.text + player.html, /24 hours/);
    const payer = w.sent.find(mail => mail.to === "payer@example.test")!;
    assert.match(payer.text, /can ask to reopen it once from their portal/); assert.doesNotMatch(payer.text, new RegExp(ASK_TO_REOPEN_BUTTON));
    // Spec 8.1: the linked parent gets their own wording, once, with the parent page button while a reopen is allowed.
    const parent = w.sent.filter(mail => mail.to === "pat-parent@example.test" && mail.subject === OFFER_ENDED_SUBJECT);
    assert.equal(parent.length, 1, "once per parent");
    assert.match(parent[0].text, /The place held in \w+'s Acceptance Letter ended on \d{2}\/\d{2}\/2026\. \w+ can ask to reopen it once from their portal\. If they do, the place and price are held until 23:59 the next day, \w+'s time \([A-Za-z ]+\)\./);
    assert.match(parent[0].text, new RegExp(`Open your parent page: ${ORIGIN}/parent`)); assert.doesNotMatch(parent[0].text, new RegExp(ASK_TO_REOPEN_BUTTON));
    w.setClock(DEADLINE + 2 * DAY);
    assert.equal((await w.jobs()).offerEnded, 0, "not again for the same deadline");
  } finally { await w.proxy.dispose(); }
});

test("email 25: not with a proof sent; after the one reopen is used, the next ending has no reopen button or offer", async () => {
  const w = await world(["awaiting_payment", "awaiting_payment_split"]);
  try {
    await w.jobs();
    await w.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('pp-1', ?, 1, ?, ?)").bind(sub("awaiting_payment_split"), new Date(NOW).toISOString(), new Date(NOW).toISOString()).run();
    await w.database.prepare("UPDATE onboarding_submissions SET status = 'proof_uploaded' WHERE id = ?").bind(sub("awaiting_payment_split")).run();
    w.sent.length = 0;
    // The player asks to reopen; the job reopens 25 minutes later (email 26), and the reopened offer ends too (email 25, no reopen).
    w.setClock(DEADLINE + HOUR);
    await w.jobs();
    assert.deepEqual(to(w.sent, OFFER_ENDED_SUBJECT), [seedEmail("awaiting_payment"), "payer@example.test"].sort(), "the plan with a proof gets nothing");
    await w.database.prepare("UPDATE payment_plans SET reopen_requested_at = ? WHERE submission_id = ?").bind(new Date(DEADLINE + HOUR).toISOString(), sub("awaiting_payment")).run();
    w.sent.length = 0;
    w.setClock(DEADLINE + HOUR + 30 * MINUTE);
    const reopened = await w.jobs();
    assert.equal(reopened.reopens, 1);
    assert.deepEqual(to(w.sent, OFFER_REOPENED_SUBJECT), [seedEmail("awaiting_payment"), "payer@example.test"].sort(), "email 26 to the player and the payer");
    const plan = (await w.plan("awaiting_payment"))!;
    w.sent.length = 0;
    w.setClock(Date.parse(String(plan.offer_deadline_at)) + 20 * MINUTE);
    await w.jobs();
    const ended = w.sent.filter(mail => mail.subject === OFFER_ENDED_SUBJECT);
    assert.equal(ended.length, 2, "the second ending, once per recipient");
    for (const mail of ended) { assert.doesNotMatch(mail.text + mail.html, /reopen it once|Ask to reopen/i); assert.match(mail.text, /can't be reopened/); }
  } finally { await w.proxy.dispose(); }
});

/* ---------- Email 26 (criterion 6) ---------- */

test("email 26: the new deadline in the player's wording and the player's first name and city for the copy; once, also with two runs at once", async () => {
  const w = await world(["awaiting_payment", "awaiting_payment_split"]);
  try {
    await w.jobs();
    w.setClock(DEADLINE + HOUR);
    for (const state of ["awaiting_payment", "awaiting_payment_split"] as const) await w.database.prepare("UPDATE payment_plans SET reopen_requested_at = ? WHERE submission_id = ?").bind(new Date(DEADLINE + HOUR).toISOString(), sub(state)).run();
    w.sent.length = 0;
    w.setClock(DEADLINE + HOUR + 30 * MINUTE);
    const [a, b] = await Promise.all([w.jobs(), w.jobs()]);
    assert.equal(a.reopens + b.reopens, 2);
    const reopened = w.sent.filter(mail => mail.subject === OFFER_REOPENED_SUBJECT);
    assert.equal(reopened.length, 4, "two plans, player and payer, one copy each");
    const player = reopened.find(mail => mail.to === seedEmail("awaiting_payment"))!, payer = reopened.find(mail => mail.to === "payer@example.test")!;
    assert.match(player.text, /Complete your payment before \d{2}\/\d{2}\/2026, 23:59 your time\./);
    assert.match(payer.text, /Complete the payment before \d{2}\/\d{2}\/2026, 23:59 \w+'s time \([A-Za-z ]+\)\./);
    assert.match(player.text, /Open until: \d{2}\/\d{2}\/2026/);
    assert.doesNotMatch(player.subject + player.text, /24 hours/);
  } finally { await w.proxy.dispose(); }
});

test("email 26: not sent when a proof was sent, or the plan was paid, before the send", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    const deadline = { date: "2026-11-27", ms: Date.parse("2026-11-27T23:59:00Z"), zone: "Europe/London" };
    await w.database.prepare("UPDATE payment_plans SET offer_expires_on = ?, offer_deadline_at = ? WHERE submission_id = ?").bind(deadline.date, new Date(deadline.ms).toISOString(), sub("awaiting_payment")).run();
    const plan = (await loadPlan(w.database, sub("awaiting_payment")))!;
    await w.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('pp-1', ?, 1, ?, ?)").bind(sub("awaiting_payment"), new Date(NOW).toISOString(), new Date(NOW).toISOString()).run();
    assert.equal(await offerReopenedMails(w.flow, plan, deadline), 0, "a proof waits: nothing");
    await w.database.prepare("DELETE FROM plan_payments WHERE id = 'pp-1'").run();
    await w.database.prepare("UPDATE payment_plans SET funds_received_at = ? WHERE submission_id = ?").bind(new Date(NOW).toISOString(), sub("awaiting_payment")).run();
    assert.equal(await offerReopenedMails(w.flow, plan, deadline), 0, "paid: nothing");
    await w.database.prepare("UPDATE payment_plans SET funds_received_at = NULL WHERE submission_id = ?").bind(sub("awaiting_payment")).run();
    assert.equal(await quietly(() => offerReopenedMails(w.flow, plan, deadline)), 2, "still unpaid: the player and the payer");
    assert.equal(w.sent.length, 2);
  } finally { await w.proxy.dispose(); }
});

/* ---------- Emails 28 and 30 (criteria 7 and 8) ---------- */

test("email 28 (issues #344, #594): no email within the tolerance; over it, it goes at once with the same reference, once; a later instalment drops \"we'll confirm your place\"; the player and the payer each get one", async () => {
  const w = await world(["proof_uploaded", "funds_received_split"]);
  try {
    const due = Number((await w.plan("proof_uploaded"))!.bt_price_minor);
    const euros = (minor: number) => (minor / 100).toFixed(2);
    // €15 short exactly: within the tolerance, no email and no task.
    assert.equal((await w.act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: euros(due - 1500), receivedOn: "2026-11-18" })).status, 200);
    assert.equal(w.sent.filter(mail => /small balance/.test(mail.subject)).length, 0, "€15.00 short: no email");
    await w.setPlayer("funds_received_split", "payer@example.test");
    const plan = (await w.plan("funds_received_split"))!, second = Number(plan.next_due_minor ?? plan.split_second_minor);
    assert.equal((await w.act("funds_received_split", { action: "record_payment", seq: 2, method: "bank_transfer", amount: euros(second - 1501), receivedOn: "2026-12-10" })).status, 200);
    const task = await w.database.prepare("SELECT id FROM payment_tasks WHERE submission_id = ? AND kind = 'short_payment' AND status = 'open'").bind(sub("funds_received_split")).first<{ id: string }>();
    assert.ok(task, "a short payment task for a funds reviewer");
    const short = w.sent.filter(mail => /small balance/.test(mail.subject));
    assert.equal(short.length, 1, "over the tolerance: one email at once (the player and the payer are one address)");
    assert.equal(short[0]!.to, "payer@example.test");
    assert.equal(short[0]!.subject, "Ana, a small balance is due".replace("Ana", short[0]!.subject.split(",")[0]!), "the player pays here: the player's wording");
    assert.match(short[0]!.text, /Send the remaining €15\.01 with the same reference\./);
    assert.doesNotMatch(short[0]!.text, /confirm your place/);
    // The rest arrives: email 30, once.
    assert.equal((await w.act("funds_received_split", { action: "record_payment", seq: 2, method: "bank_transfer", amount: euros(1501), receivedOn: "2026-12-11" })).status, 200);
    const paid = w.sent.filter(mail => /fully paid/.test(mail.subject));
    assert.equal(paid.length, 1);
    assert.match(paid[0]!.text, /We've received your second payment, so your program is fully paid\./);
    assert.ok(paid[0]!.text.includes(FULLY_PAID_NEXT_STEPS_LINE));
  } finally { await w.proxy.dispose(); }
});

test("email 28 on the first payment says \"we'll confirm the place\"; the payer gets the payer's wording; every version carries the currency and OUR line", () => {
  const first = smallBalanceMail({ to: "ana@example.test", playerName: "Ana Silva", payer: false, due: "€2,500.00", received: "€2,470.00", balance: "€30.00", reference: "FXP-TRGYT4", converted: true, later: false, baseUrl: ORIGIN });
  assert.equal(first.subject, "Ana, a small balance is due");
  assert.match(first.text, /Ana, your payment arrived, but after currency conversion it came to €2,470\.00\. Send the remaining €30\.00 with the same reference and we'll confirm your place\./);
  const payer = smallBalanceMail({ to: "pat@example.test", playerName: "Ana Silva", payer: true, due: "€2,500.00", received: "€2,470.00", balance: "€30.00", converted: false, later: false, baseUrl: ORIGIN });
  assert.equal(payer.subject, "A small balance is due for Ana");
  assert.match(payer.text, /The payment for Ana arrived, but after currency conversion or bank fees it came to €2,470\.00\. Send the remaining €30\.00 with the same reference and we'll confirm the place\./);
  const later = smallBalanceMail({ to: "pat@example.test", playerName: "Ana Silva", payer: true, due: "€1,000.00", received: "€950.00", balance: "€50.00", converted: false, later: true, baseUrl: ORIGIN });
  assert.match(later.text, /The payment for Ana arrived, but after currency conversion or bank fees it came to €950\.00\. Send the remaining €50\.00 with the same reference\./);
  for (const mail of [first, payer, later]) assert.ok(mail.text.includes("To avoid another shortfall, send it in the currency shown on your payment screen and choose the option where you pay the transfer fees (often called OUR)."));
});

test("email 30: a separate payer gets it for the second payment (issue #344: also within the tolerance); nothing for a part payment; a Custom plan's last (3 or later) says final", async () => {
  const w = await world(["funds_received_split"]);
  try {
    const plan = (await w.plan("funds_received_split"))!, second = Number(plan.next_due_minor ?? plan.split_second_minor), euros = (minor: number) => (minor / 100).toFixed(2);
    assert.equal((await w.act("funds_received_split", { action: "record_payment", seq: 2, method: "bank_transfer", amount: euros(second - 5000), receivedOn: "2026-12-10" })).status, 200);
    assert.equal(w.sent.filter(mail => /fully paid/.test(mail.subject)).length, 0, "€50 short: not 30");
    assert.ok(w.sent.some(mail => /small balance/.test(mail.subject)), "€50 short: email 28 goes at once (issue #594)");
    w.sent.length = 0;
    // Issue #344: €10 short of the rest is within the tolerance, so the plan is fully paid now.
    assert.equal((await w.act("funds_received_split", { action: "record_payment", seq: 2, method: "bank_transfer", amount: euros(4000), receivedOn: "2026-12-11" })).status, 200);
    assert.deepEqual(w.sent.map(mail => [mail.to, mail.subject]), [["payer@example.test", `${w.sent[0]!.subject.split(" ")[0]} is fully paid`]]);
    assert.match(w.sent[0]!.text, /We've received your second payment for .+, so the program is fully paid\. .+ can follow the next steps in their Player Portal\./);
  } finally { await w.proxy.dispose(); }
  const custom = fullyPaidMail({ to: "ana@example.test", playerName: "Ana Silva", payer: false, final: true, paid: "€2,500.00", baseUrl: ORIGIN });
  assert.equal(custom.subject, "Ana, you're fully paid");
  assert.match(custom.text, /We've received your final payment, so your program is fully paid\. Open your portal to see your next steps\./);
});

/* ---------- The mail guard (criterion 10) ---------- */

test("outside production every new email goes through the recipient guard and gets the subject prefix", async () => {
  const captured: { subject: string }[] = [];
  const mailer = captureMailer("staging", TEST_MAIL_RECIPIENTS, line => { captured.push(JSON.parse(line) as { subject: string }); });
  const w = await world(["awaiting_payment", "awaiting_payment_split"], { environment: "staging", mailer });
  try {
    await w.setPlayer("awaiting_payment", "delivered+ana@resend.dev");
    await w.setPayer("awaiting_payment", "delivered+payer@resend.dev");
    await w.jobs();
    w.setClock(DEADLINE - 6 * HOUR);
    await w.jobs();
    w.setClock(DEADLINE + 20 * MINUTE);
    await w.jobs();
    const subjects = captured.map(line => line.subject);
    assert.ok(subjects.includes("[staging] Your FUTXPERFORM offer ends soon"));
    assert.equal(subjects.filter(subject => subject === `[staging] ${OFFER_ENDED_SUBJECT}`).length, 2, "the test inboxes only");
    assert.ok(subjects.every(subject => subject.startsWith("[staging] ")));
    // awaiting_payment_split keeps real-looking addresses: refused and logged as skipped, never sent.
    const skipped = (await w.database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'email_skipped'").bind(sub("awaiting_payment_split")).all<{ detail_json: string }>()).results.map(row => JSON.parse(row.detail_json) as { template: string; reason: string });
    assert.ok(skipped.some(row => row.template === "offer_ended" && row.reason === "mail_guard"));
    assert.ok(skipped.some(row => row.template === "reminder_expiry_player" && row.reason === "mail_guard"));
  } finally { await w.proxy.dispose(); }
  const local: string[] = [];
  await captureMailer("local", TEST_MAIL_RECIPIENTS, line => { local.push((JSON.parse(line) as { subject: string }).subject); })({ ...offerEndedMail({ to: "delivered@resend.dev", playerName: "Ana", copy: false, endedOn: "Monday 30 November 2026", canReopen: true, city: "Lisbon", baseUrl: ORIGIN }) });
  assert.deepEqual(local, [`[local] ${OFFER_ENDED_SUBJECT}`]);
});
