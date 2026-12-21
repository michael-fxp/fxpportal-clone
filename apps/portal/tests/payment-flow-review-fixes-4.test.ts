import { WA_FIELDS, isContactRead, seedContact } from "./whatsapp-ghl-fake";
import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { activatePlan, paymentScreen, planAction, planReview, uploadProof, welcome } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { PaymentScreenView } from "../src/components/payment-screen";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { TEST_PACK, seedWelcomePack } from "./welcome-pack-fixtures";
import { WELCOME_PACK_FILE_NAME, welcomePackKey } from "../src/lib/welcome-pack";
import { receiptFile } from "./onboarding-fixtures";
import { TERMS_VERSION } from "../src/lib/payment-plan";

/*
 * Plan 0108, review fixes round 4 of PR #150 (items 1 to 6), against a local D1 with a recording mailer and no network.
 */
// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React.
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), MIN = 60_000;
const LORE = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const ADA = { id: "admin-2", role: "admin", status: "active", mustChangePassword: false };
const player = (state: SeedState) => ({ id: `seed-pay-${state}`, role: "player", status: "active" });
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const jsonRequest = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };
async function proofRequest() {
  const file = receiptFile(), form = new FormData(); form.set("proof", file, file.name); form.set("terms", TERMS_VERSION);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
}
/** A live GHL whose every call fails (no contact can be made, no tag set). */
const downGhl: GhlConfig = { token: "t", locationId: "L", contactType: "customer", fetchImpl: (async () => new Response("down", { status: 500 })) as typeof fetch, baseUrl: "http://127.0.0.1:9" };
// Issue #155: the per-template fields, and the linked contact (ghl-1) is the funds_received seed player, so the recipient check passes.
const upGhl: GhlConfig = { ...downGhl, fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  return url.pathname.endsWith("/customFields") ? Response.json({ customFields: WA_FIELDS }) : isContactRead(url, init) ? seedContact("ghl-1", "funds_received") : Response.json({});
}) as typeof fetch };

async function setupDb(states: readonly SeedState[]) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('admin-2','Ada','ada@example.test','admin','active',1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }));
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const act = (state: SeedState, body: unknown, user = LORE, deps = flow) => planAction(jsonRequest(`/api/approvals/${sub(state)}/plan`, body), deps, user, sub(state));
  const count = async (state: SeedState, kind: string) => (await database.prepare("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = ?").bind(sub(state), kind).first<{ n: number }>())?.n ?? 0;
  const col = async (state: SeedState, column: string) => (await database.prepare(`SELECT ${column} AS v FROM payment_plans WHERE submission_id = ?`).bind(sub(state)).first<{ v: string | number | null }>())?.v ?? null;
  const key = async (name: string) => await database.prepare("SELECT completed_at FROM scheduled_sends WHERE key = ?").bind(name).first<{ completed_at: string | null }>();
  return { ...opened, sent, flow, act, count, col, key, setClock: (ms: number) => { clock = ms; } };
}
const resetActivation = (database: D1Database, id: string) => database.prepare("UPDATE payment_plans SET activated_at = NULL, letter_sent_at = NULL, invite_sent_at = NULL, created_at = '2026-11-01T00:00:00Z' WHERE submission_id = ?").bind(id).run();
const resetWelcome = (database: D1Database, id: string) => database.prepare("UPDATE payment_plans SET welcome_sent_at = NULL, funds_received_at = '2026-11-15T00:00:00Z' WHERE submission_id = ?").bind(id).run();

test("round 4 item 1 (issue #307): an unreadable Welcome Pack holds the player and parent emails, the job's uncounted retries wait up to 60 minutes, then the emails go without it and admins are told", async () => {
  const { proxy, database, sent, flow, key, col, files, setClock } = await setupDb(["funds_received"]);
  try {
    const id = sub("funds_received"), to = "pay-funds-received@example.test", fundsAt = Date.parse("2026-11-15T00:00:00Z");
    await resetWelcome(database, id);
    // A version is uploaded, but its file cannot be read (the bucket lost it).
    await seedWelcomePack(database, files);
    await files.delete(welcomePackKey("pack-v1"));
    setClock(fundsAt + 1 * MIN);
    assert.equal(await quietly(() => welcome(flow, id)), false);
    assert.equal(sent.filter(mail => mail.to === to).length, 0, "no You're in while the pack waits");
    assert.equal(await col("funds_received", "welcome_sent_at"), null);
    assert.equal(await key(`welcome:youre_in:${id}`), null, "the step's key is released for the retry");
    // The 15-minute job: tries at 15, 30 and 45 minutes are not counted toward WELCOME_MAX_ATTEMPTS.
    for (const minutes of [15, 30, 45]) { setClock(fundsAt + minutes * MIN); assert.equal((await quietly(() => runPaymentJobs(flow))).welcomes, 0); }
    assert.equal(await col("funds_received", "welcome_attempts"), 0, "waiting for the pack is not counted");
    assert.equal(sent.filter(mail => mail.to === to).length, 0);
    // At 60 minutes the emails go without the pack: a missing row, the event and a notice to every active admin.
    setClock(fundsAt + 60 * MIN);
    assert.equal((await quietly(() => runPaymentJobs(flow))).welcomes, 1);
    const mails = sent.filter(mail => mail.to === to);
    assert.equal(mails.length, 1);
    assert.equal(mails[0]!.attachments, undefined, "no pack attached");
    assert.doesNotMatch(mails[0]!.text, /Welcome Pack/, "no pack line and no link");
    assert.equal((await database.prepare("SELECT status || ':' || kind AS v FROM welcome_pack_sends WHERE submission_id = ? AND recipient = 'player'").bind(id).first<{ v: string }>())?.v, "missing:welcome");
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = 'welcome_pack_missing'").bind(id).first<{ n: number }>())?.n, 1);
    const notices = (await database.prepare("SELECT account_id, title FROM notifications WHERE kind = 'welcome_pack_missing' ORDER BY account_id").all<{ account_id: string; title: string }>()).results;
    assert.deepEqual(notices.map(row => row.account_id), ["admin-2", "lore"], "every active admin, in the portal");
    assert.match(notices[0]!.title, /^Welcome Pack not attached for /);
  } finally { await proxy.dispose(); }
});

test("issue #307: with a readable pack the player's You're in carries it as FUTXPERFORM-Welcome-Pack.pdf, the payer copy and WhatsApp carry none; a retry and the second payment send no second pack", async () => {
  const { proxy, database, sent, flow, files } = await setupDb(["funds_received"]);
  try {
    const id = sub("funds_received"), to = "pay-funds-received@example.test";
    await resetWelcome(database, id);
    await seedWelcomePack(database, files);
    const payerFails: FlowDeps = { ...flow, mailer: async mail => { if (mail.to === "payer@example.test") throw new Error("mail down"); sent.push(mail); } };
    assert.equal(await quietly(() => welcome(payerFails, id)), false, "the payer copy fails: the plan stays open");
    assert.equal(await quietly(() => welcome(flow, id)), true);
    const player = sent.filter(mail => mail.to === to), payer = sent.filter(mail => mail.to === "payer@example.test");
    assert.equal(player.length, 1, "the player is not sent twice");
    assert.deepEqual(player[0]!.attachments?.map(file => file.filename), [WELCOME_PACK_FILE_NAME]);
    assert.equal(Buffer.from(player[0]!.attachments![0]!.content, "base64").toString("latin1"), Buffer.from(TEST_PACK).toString("latin1"));
    assert.ok(player[0]!.text.includes("Your Welcome Pack is attached.")); assert.doesNotMatch(player[0]!.text, /\/welcome\//, "no pack link");
    assert.equal(payer.length, 1); assert.equal(payer[0]!.attachments, undefined); assert.doesNotMatch(payer[0]!.text, /Welcome Pack|\/welcome\//);
    const evidence = (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'email_sent' AND json_extract(detail_json, '$.template') = 'youre_in'").bind(id).first<{ detail_json: string }>())!;
    assert.deepEqual((JSON.parse(evidence.detail_json) as { attachments: string[] }).attachments, [WELCOME_PACK_FILE_NAME], "the evidence log names the attachment");
    const whatsapp = await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind LIKE 'whatsapp%' AND detail_json LIKE '%youre_in%'").bind(id).first<{ detail_json: string }>();
    if (whatsapp) assert.doesNotMatch(whatsapp.detail_json, /welcomePackUrl|\/welcome\//, "the WhatsApp request carries no pack link");
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM welcome_pack_sends WHERE submission_id = ?").bind(id).first<{ n: number }>())?.n, 1);
    // The partial unique index: a second automatic pack for the same recipient is refused.
    await assert.rejects(database.prepare("INSERT INTO welcome_pack_sends(id, submission_id, recipient, kind, status, version_id, sent_at) VALUES ('x', ?, 'player', 'parent_invite', 'attached', 'pack-v1', '2026-11-18')").bind(id).run());
    // The second payment of a split plan: welcome_sent_at is already stamped, so nothing more goes.
    sent.length = 0;
    assert.equal(await quietly(() => welcome(flow, id)), false);
    assert.equal(sent.length, 0, "no second pack");
  } finally { await proxy.dispose(); }
});

test("round 4 item 2: an unfinished setup delivery is finished after the player moved on to Proof uploaded; completed steps are not sent again", async () => {
  const { proxy, database, sent, flow, count, col, setClock } = await setupDb(["awaiting_payment"]);
  try {
    const id = sub("awaiting_payment"), to = "pay-awaiting-payment@example.test";
    await resetActivation(database, id);
    const letterFails: FlowDeps = { ...flow, mailer: async mail => { if (mail.to === to && mail.attachments?.length) throw new Error("mail down"); sent.push(mail); } };
    assert.equal(await quietly(() => activatePlan(letterFails, id)), "failed");
    // Issue #152 (Letter snapshot, Order): the payer's copy waits until the player letter succeeded.
    assert.equal(sent.filter(mail => mail.to === "payer@example.test").length, 0, "no copy before the player letter");
    // The player pays and uploads a proof meanwhile.
    await database.prepare("UPDATE onboarding_submissions SET status = 'proof_uploaded' WHERE id = ?").bind(id).run();
    setClock(NOW + 11 * MIN);
    const counts = await quietly(() => runPaymentJobs(flow));
    assert.equal(counts.activations, 1, "the job retries outside Awaiting payment");
    assert.ok(await col("awaiting_payment", "activated_at"));
    assert.equal(sent.filter(mail => mail.to === to && mail.attachments?.length).length, 1, "the letter goes once");
    assert.equal(sent.filter(mail => mail.to === "payer@example.test").length, 1, "the payer copy goes once, after the letter");
    assert.equal(await count("awaiting_payment", "account_created"), 1);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(id).first<{ status: string }>())?.status, "proof_uploaded");
  } finally { await proxy.dispose(); }
});

test("round 4 item 3: a WhatsApp request that failed or found no contact is a failed step and is retried; the stub completes", async () => {
  const { proxy, database, flow, key, col } = await setupDb(["awaiting_payment", "funds_received"]);
  try {
    resetFieldCache();
    // Activation: live GHL down, no contact yet: no_contact.
    const id = sub("awaiting_payment");
    await resetActivation(database, id);
    await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = NULL WHERE id = ?").bind(id).run();
    assert.equal(await quietly(() => activatePlan({ ...flow, ghl: async () => downGhl }, id)), "failed_no_contact", "round 7: no_contact was the only failed step");
    assert.equal(await col("awaiting_payment", "activated_at"), null);
    assert.equal(await key(`activation:whatsapp_letter:${id}`), null, "no_contact released the step");
    assert.ok((await key(`activation:letter:${id}`))?.completed_at, "the email step completed");
    // Without live GHL the request is the stub: done.
    assert.equal(await quietly(() => activatePlan(flow, id)), "activated");
    assert.ok((await key(`activation:whatsapp_letter:${id}`))?.completed_at);

    // Welcome: a live contact, GHL down: failed.
    const paid = sub("funds_received");
    await resetWelcome(database, paid);
    await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = 'ghl-1' WHERE id = ?").bind(paid).run();
    assert.equal(await quietly(() => welcome({ ...flow, ghl: async () => downGhl }, paid)), false);
    assert.equal(await col("funds_received", "welcome_sent_at"), null);
    assert.equal(await key(`welcome:whatsapp:${paid}`), null);
    resetFieldCache();
    assert.equal(await quietly(() => welcome({ ...flow, ghl: async () => upGhl }, paid)), true, "requested on the retry");
    assert.ok(await col("funds_received", "welcome_sent_at"));
  } finally { await proxy.dispose(); }
});

test("round 4 item 4: a short first payment in Proof uploaded shows the bank block with the remaining balance and takes one more proof", async () => {
  const { proxy, database, flow, act } = await setupDb(["proof_uploaded"]);
  try {
    const id = sub("proof_uploaded"), payer = player("proof_uploaded");
    await paymentScreen(flow, payer);
    let screen = await paymentScreen(flow, payer);
    assert.equal(screen?.canUpload, false, "a proof waits: no upload");
    assert.equal((await quietly(async () => uploadProof(await proofRequest(), flow, payer))).status, 409);
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "500", receivedOn: "2026-11-18" })).status, 200);
    screen = await paymentScreen(flow, payer);
    const due = Number((await database.prepare("SELECT bt_price_minor AS v FROM payment_plans WHERE submission_id = ?").bind(id).first<{ v: number }>())!.v);
    assert.equal(screen?.canUpload, true);
    assert.ok(screen?.banks.find(block => block.currency === "EUR")?.amounts.length === 1, "only the rest of the first payment");
    const html = renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen!, playerName: "Pay" }));
    assert.ok(html.includes("Pay the rest"));
    assert.ok(html.includes(screen!.reference));
    assert.ok(html.includes(screen!.banks.find(block => block.currency === "EUR")!.amounts[0]!), "the remaining balance in EUR");
    assert.ok(screen!.banks.some(block => block.currency !== "EUR" && block.amounts.length && html.includes(block.amounts[0]!)), "and the converted amount");
    assert.equal((await quietly(async () => uploadProof(await proofRequest(), flow, payer))).status, 200);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(id).first<{ status: string }>())?.status, "proof_uploaded");
    assert.equal((await paymentScreen(flow, payer))?.canUpload, false, "one proof waits at a time");
    assert.equal((await quietly(async () => uploadProof(await proofRequest(), flow, payer))).status, 409);
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: String((due - 50000) / 100), receivedOn: "2026-11-18" })).status, 200);
    assert.equal((await paymentScreen(flow, payer))?.canUpload, false, "covered: no further upload");
    assert.equal((await planReview(database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))?.canFundsReceived, true);
  } finally { await proxy.dispose(); }
});

test("round 4 item 5: after the activation retries gave up a funds reviewer can Retry setup emails", async () => {
  const { proxy, database, sent, flow, act, count, col } = await setupDb(["awaiting_payment"]);
  try {
    const id = sub("awaiting_payment"), to = "pay-awaiting-payment@example.test";
    await resetActivation(database, id);
    const failing: FlowDeps = { ...flow, mailer: async mail => { if (mail.to === to) throw new Error("mail down"); sent.push(mail); } };
    for (let attempt = 0; attempt < 5; attempt++) await quietly(() => runPaymentJobs(failing));
    assert.ok(await col("awaiting_payment", "activation_failed_at"));
    const notice = await database.prepare("SELECT body FROM notifications WHERE account_id = 'lore' AND kind = 'payment_activation_failed'").first<{ body: string }>();
    assert.ok(notice?.body.includes("Retry setup emails"));
    assert.ok((await planReview(database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))?.activationFailedAt);
    assert.equal((await act("awaiting_payment", { action: "retry_activation" }, ADA)).status, 403, "funds reviewers only");
    assert.equal((await quietly(() => act("awaiting_payment", { action: "retry_activation" }))).status, 200);
    assert.equal(await count("awaiting_payment", "activation_retried"), 1);
    assert.equal(await col("awaiting_payment", "activation_failed_at"), null);
    assert.equal(await col("awaiting_payment", "activation_attempts"), 0);
    assert.ok(await col("awaiting_payment", "activated_at"), "activatePlan ran");
    assert.equal(sent.filter(mail => mail.to === to && mail.attachments?.length).length, 1);
    assert.equal((await act("awaiting_payment", { action: "retry_activation" })).status, 409, "nothing to retry");
  } finally { await proxy.dispose(); }
});

test("round 4 item 6: the welcome job counts attempts and gives up after 5 with evidence and a reviewer notice; Retry welcome restarts it", async () => {
  const { proxy, database, sent, flow, act, count, col } = await setupDb(["funds_received", "funds_received_split"]);
  try {
    const id = sub("funds_received"), other = sub("funds_received_split");
    await resetWelcome(database, id);
    await resetWelcome(database, other);
    await database.prepare("UPDATE payment_plans SET welcome_attempts = 3 WHERE submission_id = ?").bind(other).run();
    const failing: FlowDeps = { ...flow, mailer: async mail => { if (mail.to === "payer@example.test") throw new Error("mail down"); sent.push(mail); } };
    // The fewest-tried plan runs first (a LIMIT would reach it before the other).
    const order: string[] = [];
    const watching: FlowDeps = { ...failing, database: new Proxy(database, { get(target, prop) {
      if (prop === "prepare") return (sql: string) => { const real = target.prepare(sql); if (!sql.startsWith("UPDATE payment_plans SET welcome_attempts")) return real; return { bind: (...values: unknown[]) => { order.push(String(values[0])); return real.bind(...values); } } as unknown as D1PreparedStatement; };
      const value = (target as unknown as Record<string | symbol, unknown>)[prop]; return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    } }) };
    await quietly(() => runPaymentJobs(watching));
    assert.deepEqual(order.slice(0, 2), [id, other]);
    for (let attempt = 0; attempt < 4; attempt++) await quietly(() => runPaymentJobs(failing));
    assert.equal(await col("funds_received", "welcome_attempts"), 5);
    assert.ok(await col("funds_received", "welcome_failed_at"));
    assert.equal(await count("funds_received", "welcome_failed"), 1);
    const notice = await database.prepare("SELECT title, body FROM notifications WHERE account_id = 'lore' AND kind = 'payment_welcome_failed' AND href = ?").bind(`/approvals/${id}`).first<{ title: string; body: string }>();
    assert.ok(notice?.body.includes("Retry welcome"));
    const after = await quietly(() => runPaymentJobs(failing));
    assert.equal(after.welcomeFailures, 0);
    assert.equal(await col("funds_received", "welcome_attempts"), 5, "no more attempts");
    assert.ok((await planReview(database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))?.welcomeFailedAt);
    assert.equal((await act("funds_received", { action: "retry_welcome" }, ADA)).status, 403);
    assert.equal((await quietly(() => act("funds_received", { action: "retry_welcome" }))).status, 200);
    assert.equal(await count("funds_received", "welcome_retried"), 1);
    assert.equal(await col("funds_received", "welcome_attempts"), 0);
    assert.ok(await col("funds_received", "welcome_sent_at"), "the welcome finished");
    assert.equal(sent.filter(mail => mail.to === "pay-funds-received@example.test").length, 1, "the player's email went once");
    assert.equal((await act("funds_received", { action: "retry_welcome" })).status, 409);
  } finally { await proxy.dispose(); }
});
