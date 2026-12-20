import assert from "node:assert/strict";
import test from "node:test";
import { notifyApprovers } from "../src/server/approval-notice";
import type { Mailer } from "../src/server/approval-notice";
import { NOTHING_LEFT_TO_PAY, PAYMENT_LINK_INVALID, PAYMENT_LINK_SUBJECT } from "../src/lib/payment-link";
import { MAX_RECEIPT_BYTES } from "../src/lib/receipt";
import { getCloserPlayer } from "../src/server/closers";
import { decideApproval, getApproval, listApprovals, pendingApprovalCount, sendApprovalPaymentLink } from "../src/server/player-approvals";
import type { ApprovalDeps } from "../src/server/player-approvals";
import { HUB_KEYS } from "../src/lib/hubs";
import type { ApprovalViewer } from "../src/lib/player-approvals";
import { editPrice, listPayments, reversePayment, verifyPayment } from "../src/server/payments";
import { LEDGER_CHECK_SQL, loadLedger, postEntries } from "../src/server/payments-ledger";
import { summarize } from "../src/lib/payments";
import type { PaymentsDetail } from "../src/lib/payments";
import { issuePaymentLink, readPayLink, sendPaymentLink, uploadReceipt } from "../src/server/payment-links";
import type { IssueDeps, PayDeps, SendDeps } from "../src/server/payment-links";
import { tokenHash } from "../src/server/password";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { SIGNATURES, receiptFile, validAnswers } from "./onboarding-fixtures";
import { openPortalDb } from "./portal-db";
import { countD1Calls } from "./d1-calls";

/*
 * Plan 0063: the one-time payment link. Every email goes to a fake mailer and a guard on global fetch fails the test if anything tries to reach the network. The player's page and
 * the upload run the real handlers on a local D1 and R2: used, expired, revoked and unknown tokens, the file rules, resend, the approver notice and who may send.
 */
const ORIGIN = "https://portal.test", BASE = "https://portal.example", NOW = Date.parse("2026-10-29T10:00:00.000Z"), HOUR = 3_600_000;
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = (async (input: unknown) => { throw new Error(`Network is off in tests: ${String(input)}`); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

type Sent = { to: string; subject: string; text: string; html: string };
function fakeMailer(fail = false) {
  const sent: Sent[] = [];
  const mailer: Mailer = async mail => { if (fail) throw new Error("mail service down for ana.player@example.com with key re_secret"); sent.push(mail); return { id: `msg-${sent.length}` }; };
  return { sent, mailer };
}
const logs = () => { const lines: string[] = [], errors = console.error, log = console.log; console.error = (...args: unknown[]) => { lines.push(args.join(" ")); }; console.log = (...args: unknown[]) => { lines.push(args.join(" ")); }; return { lines, restore: () => { console.error = errors; console.log = log; } }; };
const count = async (database: D1Database, sql: string, ...values: unknown[]) => (await database.prepare(sql).bind(...values).first<{ n: number }>())!.n;
const tokenIn = (text: string) => text.match(/\/pay\/([a-f0-9]{64})/)![1];

const ANN = { id: "ann", email: "ann@example.test", name: "Ann Closer", role: "closer", status: "active", mustChangePassword: false };
const BOB = { ...ANN, id: "bob", email: "bob@example.test", name: "Bob Closer" };
const ADMIN = { ...ANN, id: "admin-1", email: "admin@example.test", name: "Ada Admin", role: "admin" };
const STAFF = { ...ANN, id: "staff-1", email: "staff@example.test", name: "Sam Staff", role: "staff" };
type Viewer = typeof ANN;

async function saved(database: D1Database, id = "s1", status = "awaiting_payment", by = "ann", email = "ana.player@example.com", files = "[]") {
  const answers = validAnswers({ firstName: "Ana", lastName: "Player", playerEmail: email, currency: "USD", totalPrice: "1200", amountPaid: "500", paymentPlan: "full", paymentNotes: "Internal note: owes a favour" });
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,version,submitted_by_user_id,submitted_by_email,ghl_contact_id) VALUES (?,?,?,?,?,?,?,?,1,?,?,?)")
    .bind(id, "2026-10-20T09:00:00.000Z", "2026-10-20T09:00:00.000Z", "2026-10-20T09:00:00.000Z", email, JSON.stringify(answers), files, status, by, `${by}@example.test`, status === "approved" ? "ghl-1" : null).run();
  return id;
}
const issueDeps = (database: D1Database, mailer: Mailer | undefined, environment: IssueDeps["environment"] = "production", now = NOW, testRecipients: string[] = []): IssueDeps => ({ database, mailer, environment, testRecipients, baseUrl: BASE, now: () => now });
const sendDeps = (database: D1Database, viewer: Viewer | null, issue: IssueDeps): SendDeps => ({ database, session: async () => viewer, now: () => issue.now?.() ?? NOW, issue: async () => issue });
const sendRequest = (id: string, body: unknown = {}, headers: Record<string, string> = {}) => new Request(`${ORIGIN}/api/closers/players/${id}/payment-link`, { method: "POST", body: JSON.stringify(body), headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json", ...headers } });
const send = (database: D1Database, viewer: Viewer | null, id: string, body: unknown, issue: IssueDeps, headers: Record<string, string> = {}) => sendPaymentLink(sendRequest(id, body, headers), sendDeps(database, viewer, issue), id);
async function link(database: D1Database, mailer: Mailer, id = "s1", now = NOW) {
  await issuePaymentLink(issueDeps(database, mailer, "production", now), { submissionId: id, createdBy: "ann", to: "ana.player@example.com", firstName: "Ana", paymentUrl: null });
}
function payDeps(database: D1Database, files: R2Bucket | undefined, extra: Partial<PayDeps> = {}): PayDeps { return { database, files, now: () => NOW, ...extra }; }
async function upload(database: D1Database, files: R2Bucket | undefined, token: string, parts: { receipt?: File | null; consent?: string | null } = {}, extra: Partial<PayDeps> = {}, headers: Record<string, string> = {}) {
  const form = new FormData(), receipt = parts.receipt === undefined ? receiptFile() : parts.receipt, consent = parts.consent === undefined ? "true" : parts.consent;
  if (receipt) form.set("receipt", receipt);
  if (consent !== null) form.set("consent", consent);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  const request = new Request(`${ORIGIN}/api/pay/${token}`, { method: "POST", body, headers: { host: "portal.test", origin: ORIGIN, "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), "cf-connecting-ip": "203.0.113.7", ...headers } });
  return uploadReceipt(request, payDeps(database, files, extra), token);
}
/** The price and the form's amount as a registration posts them. `verified: false` is one from before plan 0079. */
async function ledger(database: D1Database, input: { id?: string; paid?: number; verified?: boolean } = {}) {
  const submissionId = input.id ?? "s1", paid = input.paid ?? 50000, common = { submissionId, currency: "USD", actorUserId: "ann", at: "2026-10-20T09:00:00.000Z" };
  await postEntries(database, [
    { ...common, entryId: `${submissionId}-price`, type: "price", amountMinor: 120000 }, { ...common, entryId: `${submissionId}-paid`, type: "payment_reported", amountMinor: paid, paidOn: "2026-10-20", entryKey: `open-paid:${submissionId}` },
    ...(input.verified ? [{ ...common, entryId: `${submissionId}-verified`, type: "payment_verified" as const, relatedEntryId: `${submissionId}-paid`, amountMinor: paid, paidOn: "2026-10-20", entryKey: `open-verified:${submissionId}`, actorUserId: "system:onboarding-form" }] : []),
  ]);
}
const viewerRead = (database: D1Database) => async (id = "s1") => (await (await listPayments(new Request(`${ORIGIN}/api/closers/players/${id}/payments`, { headers: { host: "portal.test" } }), { database, session: async () => ADMIN }, id)).json()) as PaymentsDetail;
/** A fresh link at this time and the player's upload through it. */
async function uploadWith(database: D1Database, files: R2Bucket, id: string, now: number) {
  const mail = fakeMailer();
  await link(database, mail.mailer, id, now);
  return upload(database, files, tokenIn(mail.sent[0].text), {}, { now: () => now });
}
async function editPriceTo(database: D1Database, minor: number) {
  const response = await editPrice(new Request(`${ORIGIN}/x`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ amount: String(minor / 100), reason: "Upgraded" }) }), { database, session: async () => ADMIN }, "s1");
  assert.equal(response.status, 200, "the price edit goes through");
}
const statusOf = async (database: D1Database, id = "s1") => (await database.prepare("SELECT status, version, files_json FROM onboarding_submissions WHERE id = ?").bind(id).first<{ status: string; version: number; files_json: string }>())!;
const storedKeys = async (files: R2Bucket) => (await files.list({ prefix: "submissions/" })).objects.map(object => object.key);

test("R3 4.4: a link with a held date works to that date at 23:59 in the player's zone and never under 72 hours; the email names the date, the player's first name and city, and the rows", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const id = seedSubmissionId("awaiting_payment");
    for (const sql of [seedSettingsSql("2026-10-01T00:00:00Z"), seedPlayerSql("awaiting_payment", { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-10" })])
      await database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
    const issue = async (on: string, input: { playerName?: string; amount?: string } = {}) => {
      await database.prepare("UPDATE payment_plans SET offer_expires_on = ?, offer_deadline_at = ?, offer_zone = 'Europe/Lisbon' WHERE submission_id = ?").bind(on, `${on}T23:59:00.000Z`, id).run();
      const { sent, mailer } = fakeMailer();
      await issuePaymentLink(issueDeps(database, mailer), { submissionId: id, createdBy: "ann", to: "ana.player@example.com", firstName: "Ana", paymentUrl: null, ...input });
      const expires = (await database.prepare("SELECT expires_at FROM payment_links WHERE revoked_at IS NULL AND used_at IS NULL").first<{ expires_at: string }>())!.expires_at;
      return { text: sent[0].text, expires };
    };
    const far = await issue("2026-11-10", { playerName: "Ana Silva", amount: "€2,500.00" });
    assert.equal(far.expires, "2026-11-10T23:59:00.000Z", "to the held date at 23:59 in Lisbon");
    assert.match(far.text, /This link works until 10\/11\/2026, 23:59 Ana's time \(Lisbon\) and stops working once the receipt is uploaded\./);
    for (const row of ["Player: Ana Silva", "Amount: €2,500.00", "Reference: FXP-", "Pay before: 10/11/2026"]) assert.ok(far.text.includes(row), row);
    assert.ok(!far.text.includes("Europe/Lisbon"));
    const near = await issue("2026-10-30");
    assert.equal(Date.parse(near.expires) - NOW, 72 * HOUR, "the held date is under 72 hours away: the link works 72 hours");
    // A link sent after the deadline has no held date left: 30 days, the 30-day line and no "Pay before" row (never a date in the past).
    const late = await issue("2026-10-20");
    assert.equal(Date.parse(late.expires) - NOW, 30 * 24 * HOUR, "the held date has passed: 30 days");
    assert.match(late.text, /This link works for 30 days and stops working once the receipt is uploaded\./); assert.ok(!late.text.includes("Pay before") && !late.text.includes("20/10/2026"));
  } finally { await proxy.dispose(); }
});

test("sending makes a link that works 30 days with no held date: only the token's SHA-256 is stored, the email goes to the player with the exact link, and nothing but the first name is in it", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer();
    const result = await issuePaymentLink(issueDeps(database, mailer), { submissionId: "s1", createdBy: "ann", to: "ana.player@example.com", firstName: "Ana", paymentUrl: "https://pay.example.test/invoice/42" });
    assert.deepEqual(result, { status: "sent" }, "no link leaves the function in production");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, PAYMENT_LINK_SUBJECT);
    assert.equal(sent[0].to, "ana.player@example.com");
    const token = tokenIn(sent[0].text);
    assert.ok(sent[0].text.includes(`${BASE}/pay/${token}`) && sent[0].html.includes(`${BASE}/pay/${token}`));
    assert.match(sent[0].text, /^Your payment page is ready\./); assert.doesNotMatch(sent[0].text, /Ana/, "issue #337, design 09: no name"); assert.match(sent[0].text, /This link works for 30 days and stops working once the receipt is uploaded/);
    // The random token is taken out first: a hex token can contain "1200" by chance.
    assert.doesNotMatch((sent[0].text + sent[0].html).replaceAll(token, "<token>"), /1200|USD|Single Window|pay\.example\.test|password(?!s)\s*:|Internal note/i, "no amount, program, payment URL or note, and no password");
    const row = await database.prepare("SELECT * FROM payment_links").first<Record<string, string | null>>();
    assert.equal(row!.token_hash, await tokenHash(token));
    assert.equal(row!.submission_id, "s1"); assert.equal(row!.created_by_user_id, "ann");
    assert.equal(row!.payment_url, "https://pay.example.test/invoice/42");
    assert.ok(row!.sent_at && row!.send_error === null && row!.used_at === null && row!.revoked_at === null);
    assert.equal(Date.parse(row!.expires_at!) - NOW, 30 * 24 * HOUR, "expires 30 days after sending when no date is held");
    assert.ok(!JSON.stringify((await database.prepare("SELECT * FROM payment_links").all()).results).includes(token), "the plain token is nowhere in the database");
  } finally { await proxy.dispose(); }
});

test("one open link per submission: a new one revokes the old one, which stops working; used and revoked links stay as history", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer();
    await link(database, mailer); await link(database, mailer);
    const [first, second] = sent.map(mail => tokenIn(mail.text));
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links"), 2);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links WHERE revoked_at IS NULL AND used_at IS NULL"), 1, "exactly one is open");
    assert.equal((await readPayLink(payDeps(database, files), first, "a")).state, "invalid", "the old link no longer works");
    assert.equal((await readPayLink(payDeps(database, files), second, "a")).state, "ready");
    const old = await upload(database, files, first);
    assert.equal(old.status, 410);
    assert.deepEqual(await statusOf(database), { status: "awaiting_payment", version: 1, files_json: "[]" }, "nothing changed");
  } finally { await proxy.dispose(); }
});

test("outside production only the listed test addresses are emailed: staging refuses anyone else before a link exists, a local sender gets the link in the response and never in a log; no mail settings and a failed send leave no open link", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer();
    const input = { submissionId: "s1", createdBy: "ann", to: "ana.player@example.com", firstName: "Ana", paymentUrl: null };
    const open = () => count(database, "SELECT COUNT(*) n FROM payment_links WHERE revoked_at IS NULL AND used_at IS NULL");

    // Staging, address not listed (nothing listed at all, then another address listed): refused, nothing sent, no link made, only the event name logged.
    for (const testRecipients of [[], ["someone.else@example.com"]]) {
      const refused = logs();
      let result;
      try { result = await issuePaymentLink(issueDeps(database, mailer, "staging", NOW, testRecipients), input); } finally { refused.restore(); }
      assert.deepEqual(result, { status: "refused" });
      assert.equal(sent.length, 0);
      assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links"), 0, "a refused send leaves no link, open or not");
      assert.ok(refused.lines.join("\n").includes("payment_link_refused"));
      assert.ok(!refused.lines.join("\n").match(/pay\/|[a-f0-9]{64}|ana\.player/), "no token, link or address in the log");
    }

    // Staging, address listed (any case): sent, and the link is not in the result.
    const listed = await issuePaymentLink(issueDeps(database, mailer, "staging", NOW, ["ANA.Player@Example.com"]), input);
    assert.deepEqual(listed, { status: "sent" });
    assert.equal(sent.length, 1); assert.equal(await open(), 1);

    // Staging without mail settings: not configured, and no new link (the open one stays).
    assert.deepEqual(await issuePaymentLink(issueDeps(database, undefined, "staging", NOW, ["ana.player@example.com"]), input), { status: "not_configured" });
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links"), 1);

    // Local, address not listed: nothing is emailed even with a mailer in hand; the sender gets the link, and it is not logged.
    const local = logs();
    let localResult;
    try { localResult = await issuePaymentLink(issueDeps(database, mailer, "local"), input); } finally { local.restore(); }
    assert.equal(sent.length, 1, "local sends nothing to an address that is not listed");
    assert.equal(localResult.status, "not_sent");
    assert.match(localResult.link!, /^https:\/\/portal\.example\/pay\/[a-f0-9]{64}$/, "the sender can open it");
    assert.ok(!local.lines.join("\n").match(/pay\/|[a-f0-9]{64}/), "but it is not logged");
    assert.equal((await database.prepare("SELECT send_error FROM payment_links WHERE revoked_at IS NULL").first<{ send_error: string }>())?.send_error, "not_sent_environment");
    // Local, address listed: it is emailed like staging, and the link is still returned.
    const localListed = await issuePaymentLink(issueDeps(database, mailer, "local", NOW, ["ana.player@example.com"]), input);
    assert.equal(localListed.status, "sent"); assert.ok(localListed.link); assert.equal(sent.length, 2);

    // Production without mail settings: nothing is made.
    const before = await count(database, "SELECT COUNT(*) n FROM payment_links");
    const none = logs();
    let unconfigured;
    try { unconfigured = await issuePaymentLink(issueDeps(database, undefined), input); } finally { none.restore(); }
    assert.deepEqual(unconfigured, { status: "not_configured" });
    assert.ok(none.lines.join("\n").includes("payment_link_mail_unconfigured"));
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links"), before, "no link without a way to send it");

    // Production, the email fails: the new link is revoked again, so no open link is left that nobody has; the log names the event only.
    const down = fakeMailer(true), failing = logs();
    let failed;
    try { failed = await issuePaymentLink(issueDeps(database, down.mailer), input); } finally { failing.restore(); }
    assert.deepEqual(failed, { status: "failed" });
    assert.ok(failing.lines.join("\n").includes("payment_link_send_failed"));
    assert.ok(!failing.lines.join("\n").match(/@|re_secret|mail service/), "the log names the event only: no address, no key, no provider message");
    assert.equal(await open(), 0, "an email failure leaves no open link");
    assert.equal((await database.prepare("SELECT send_error FROM payment_links ORDER BY created_at DESC, rowid DESC LIMIT 1").first<{ send_error: string }>())?.send_error, "send_failed");
  } finally { await proxy.dispose(); }
});

test("who may send: an admin, and the closer who submitted the player. Another closer, staff, a signed-out caller and a cross-site request are refused by the API and nothing is created", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer(), issue = issueDeps(database, mailer);
    const body = {};
    assert.equal((await send(database, null, "s1", body, issue)).status, 401, "signed out");
    assert.equal((await send(database, STAFF, "s1", body, issue)).status, 403, "staff");
    assert.equal((await send(database, { ...ANN, mustChangePassword: true }, "s1", body, issue)).status, 403, "a closer on the default password");
    assert.equal((await send(database, BOB, "s1", body, issue)).status, 404, "another closer gets the same answer as for an unknown player");
    assert.equal((await send(database, ANN, "s1", body, issue, { "sec-fetch-site": "cross-site", origin: "https://evil.test" })).status, 403, "another site");
    assert.equal((await send(database, ANN, "nope", body, issue)).status, 404);
    assert.equal((await send(database, ANN, "bad id!", body, issue)).status, 404);
    assert.equal(sent.length, 0); assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links"), 0);
    assert.equal((await send(database, ANN, "s1", body, issue)).status, 200, "the submitting closer");
    assert.equal((await send(database, ADMIN, "s1", body, issue)).status, 200, "an admin, for anyone's player");
    assert.equal(sent.length, 2);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links WHERE revoked_at IS NULL"), 1, "the second send replaced the first");
    // The same rule decides whether the page offers the button.
    const player = await (await (await import("../src/server/closers")).getCloserPlayer(new Request(`${ORIGIN}/api/closers/players/s1`, { headers: { host: "portal.test" } }), { database, session: async () => ANN, now: () => NOW }, "s1")).json() as { paymentLink: { canSend: boolean; latest: { state: string } | null } };
    assert.deepEqual([player.paymentLink.canSend, player.paymentLink.latest?.state], [true, "sent"]);
    const other = await (await (await import("../src/server/closers")).getCloserPlayer(new Request(`${ORIGIN}/api/closers/players/s1`, { headers: { host: "portal.test" } }), { database, session: async () => ADMIN, now: () => NOW }, "s1")).json() as { paymentLink: { canSend: boolean } };
    assert.equal(other.paymentLink.canSend, true);
  } finally { await proxy.dispose(); }
});

test("with no ledger price a link can be sent only while a receipt is expected or can be replaced: awaiting payment, pending review and changes requested; approved, rejected and a corrected submission are 409 or 404", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const { mailer } = fakeMailer(), issue = issueDeps(database, mailer);
    for (const status of ["awaiting_payment", "pending_review", "changes_requested"]) {
      const id = `ok-${status.replace("_", "-")}`;
      await saved(database, id, status, "ann", `${status}@example.test`);
      assert.equal((await send(database, ANN, id, {}, issue)).status, 200, status);
    }
    for (const status of ["approved", "rejected"]) {
      await saved(database, `no-${status}`, status, "ann", `${status}@example.test`);
      const response = await send(database, ANN, `no-${status}`, {}, issue);
      assert.equal(response.status, 409, status);
      assert.match(((await response.json()) as { error: string }).error, /cannot be sent while the registration is/);
    }
    await saved(database, "old", "changes_requested", "ann", "old@example.test");
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,resubmitted_from) VALUES ('new','old@example.test','{}','[]','awaiting_payment','old')").run();
    assert.equal((await send(database, ANN, "old", {}, issue)).status, 409, "a submission a correction has replaced has no link to send");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links WHERE submission_id IN ('no-approved','no-rejected','old')"), 0);
  } finally { await proxy.dispose(); }
});

test("the optional payment URL is https only: http, other schemes, credentials, spaces and a very long link are 400 and create nothing; a good one is stored and shown as Pay now", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer(), issue = issueDeps(database, mailer);
    for (const bad of ["http://pay.example.test/x", "javascript:alert(1)", "ftp://x.test/a", "https://user:pw@pay.example.test/x", "https://", "pay.example.test/x", "https://pay.example.test/a b", `https://pay.example.test/${"a".repeat(2100)}`, 42]) {
      const response = await send(database, ANN, "s1", { paymentUrl: bad }, issue);
      assert.equal(response.status, 400, String(bad).slice(0, 40));
    }
    assert.equal((await send(database, ANN, "s1", { paymentUrl: "x", extra: 1 }, issue)).status, 400, "unknown keys");
    assert.equal(sent.length, 0); assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links"), 0);
    assert.equal((await send(database, ANN, "s1", { paymentUrl: "  https://pay.example.test/invoice/42  " }, issue)).status, 200);
    assert.equal((await send(database, ANN, "s1", {}, issue)).status, 200, "blank is fine: no Pay now button");
    const first = await readPayLink(payDeps(database, files), tokenIn(sent[1].text), "a");
    assert.equal(first.state === "ready" && first.view.paymentUrl, null);
    const url = await database.prepare("SELECT payment_url FROM payment_links WHERE sent_at IS NOT NULL ORDER BY created_at, rowid").all<{ payment_url: string | null }>();
    assert.deepEqual(url.results.map(row => row.payment_url), ["https://pay.example.test/invoice/42", null]);
    await send(database, ANN, "s1", { paymentUrl: "https://pay.example.test/invoice/42" }, issue);
    const ready = await readPayLink(payDeps(database, files), tokenIn(sent[2].text), "a");
    assert.equal(ready.state === "ready" && ready.view.paymentUrl, "https://pay.example.test/invoice/42");
  } finally { await proxy.dispose(); }
});

test("the player's page shows their prefilled details read-only and nothing internal; a used, revoked, expired, unknown or malformed token all read the same", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer();
    await link(database, mailer);
    const token = tokenIn(sent[0].text);
    const read = await readPayLink(payDeps(database, files), token, "a");
    assert.equal(read.state, "ready");
    if (read.state !== "ready") return;
    const text = JSON.stringify(read.view);
    for (const shown of ["Ana Player", "ana.player@example.com", "Single Window", "Full", "$1,200.00", "$500.00"]) assert.ok(text.includes(shown), shown);
    assert.doesNotMatch(text, /Internal note|ann@example|Ann Closer|admin|token|hash|submissions\/|Payment method|Wise/i, "no note, closer, token, storage path or payment method");
    assert.equal(read.view.firstName, "Ana"); assert.equal(read.view.replacing, false);
    assert.equal(Date.parse(read.view.expiresAt) - NOW, 30 * 24 * HOUR);

    const states = async (at: number, value = token) => (await readPayLink(payDeps(database, files, { now: () => at }), value, "b")).state;
    assert.equal(await states(NOW + 30 * 24 * HOUR - 1), "ready", "still valid just before 30 days");
    assert.equal(await states(NOW + 30 * 24 * HOUR), "invalid", "expired at 30 days");
    assert.equal(await states(NOW, "f".repeat(64)), "invalid", "an unknown token");
    for (const odd of ["", "abc", token.toUpperCase(), `${token}0`, "../etc/passwd", "%00"]) assert.equal(await states(NOW, odd), "invalid", odd);
    await database.prepare("UPDATE payment_links SET revoked_at = ?").bind(new Date(NOW).toISOString()).run();
    assert.equal(await states(NOW), "invalid", "revoked");
    await database.prepare("UPDATE payment_links SET revoked_at = NULL, used_at = ?").bind(new Date(NOW).toISOString()).run();
    assert.equal(await states(NOW), "invalid", "used");
    await database.prepare("UPDATE payment_links SET used_at = NULL").run();
    assert.equal(await states(NOW), "ready");
    for (const status of ["approved", "rejected"]) {
      await database.prepare("UPDATE onboarding_submissions SET status = ?, ghl_contact_id = 'g' WHERE id = 's1'").bind(status).run();
      assert.equal(await states(NOW), "invalid", `a ${status} registration has no open link`);
    }
  } finally { await proxy.dispose(); }
});

test("an upload with a valid receipt stores it privately, uses the link, moves the submission to pending_review and the same link then reads as no longer valid", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer();
    await link(database, mailer);
    const token = tokenIn(sent[0].text);
    const quiet = logs();
    let response;
    try { response = await upload(database, files, token); } finally { quiet.restore(); }
    assert.equal(response.status, 200); assert.deepEqual(await response.json(), { ok: true });
    const row = await statusOf(database);
    assert.equal(row.status, "pending_review"); assert.equal(row.version, 2, "the version moves, so an approver's open view goes stale");
    const keys = await storedKeys(files);
    assert.equal(keys.length, 1);
    assert.match(keys[0], /^submissions\/s1\/[0-9a-f]{32}\.png$/, "private key: submission folder, random name, no original file name");
    assert.deepEqual(JSON.parse(row.files_json), [{ key: keys[0], name: "receipt.png", size: 1024, type: "image/png" }]);
    assert.equal((await files.get(keys[0]))?.httpMetadata?.contentType, "image/png");
    assert.equal((await database.prepare("SELECT used_at FROM payment_links").first<{ used_at: string }>())?.used_at, new Date(NOW).toISOString());
    assert.ok(!quiet.lines.join("\n").match(/[a-f0-9]{64}|receipt\.png|submissions\/|ana\.player/), "no token, file name, key or address in the logs");

    const again = await upload(database, files, token);
    assert.equal(again.status, 410); assert.deepEqual(await again.json(), { error: PAYMENT_LINK_INVALID });
    assert.equal((await readPayLink(payDeps(database, files), token, "c")).state, "invalid");
    assert.equal((await storedKeys(files)).length, 1, "the second attempt stored nothing"); assert.equal((await statusOf(database)).version, 2);
  } finally { await proxy.dispose(); }
});

test("a used, revoked, expired, unknown or malformed token is the same 410 with the same words; nothing is stored or changed, and no body is read for it", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer();
    await link(database, mailer);
    const token = tokenIn(sent[0].text);
    const bodies = new Set<string>();
    const attempt = async (value: string, extra: Partial<PayDeps> = {}) => { const response = await upload(database, files, value, {}, extra); bodies.add(`${response.status} ${await response.text()}`); return response.status; };
    assert.equal(await attempt("e".repeat(64)), 410, "unknown");
    assert.equal(await attempt("not-a-token"), 410, "malformed");
    assert.equal(await attempt(token, { now: () => NOW + 31 * 24 * HOUR }), 410, "expired");
    await database.prepare("UPDATE payment_links SET revoked_at = '2026-10-29T10:01:00.000Z'").run();
    assert.equal(await attempt(token), 410, "revoked");
    await database.prepare("UPDATE payment_links SET revoked_at = NULL, used_at = '2026-10-29T10:01:00.000Z'").run();
    assert.equal(await attempt(token), 410, "used");
    assert.deepEqual([...bodies], [`410 ${JSON.stringify({ error: PAYMENT_LINK_INVALID })}`], "one status and one body for every case");
    assert.deepEqual(await statusOf(database), { status: "awaiting_payment", version: 1, files_json: "[]" });
    assert.equal((await storedKeys(files)).length, 0);
  } finally { await proxy.dispose(); }
});

test("the file rules apply: a renamed file, a wrong type, an empty or oversize file and a missing consent are refused with the link still usable and nothing stored", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer();
    await link(database, mailer);
    const token = tokenIn(sent[0].text);
    const refused: [string, { receipt?: File | null; consent?: string | null }, number, string][] = [
      ["a PDF renamed to .png", { receipt: receiptFile({ name: "receipt.png", type: "image/png", head: SIGNATURES.pdf }) }, 415, "receipt"],
      ["text renamed to .pdf", { receipt: receiptFile({ name: "receipt.pdf", type: "application/pdf", head: [0x68, 0x65, 0x6c, 0x6c, 0x6f] }) }, 415, "receipt"],
      ["a GIF", { receipt: receiptFile({ name: "receipt.gif", type: "image/gif", head: [0x47, 0x49, 0x46, 0x38] }) }, 415, "receipt"],
      ["a PNG with no declared type", { receipt: receiptFile({ type: "" }) }, 415, "receipt"],
      ["an empty file", { receipt: new File([], "receipt.png", { type: "image/png" }) }, 400, "receipt"],
      ["no file", { receipt: null }, 400, "receipt"],
      ["a file over 10 MB", { receipt: receiptFile({ size: MAX_RECEIPT_BYTES + 1 }) }, 413, "receipt"],
      ["no consent", { consent: null }, 400, "consent"],
      ["consent that is not true", { consent: "yes" }, 400, "consent"],
    ];
    for (const [label, parts, status, field] of refused) {
      const response = await upload(database, files, token, parts);
      assert.equal(response.status, status, label);
      const body = await response.json() as { error: string; fields: Record<string, string> };
      assert.ok(body.fields[field], label);
      assert.doesNotMatch(JSON.stringify(body), /receipt\.(png|pdf|gif)/, "the file name is not echoed");
    }
    assert.deepEqual(await statusOf(database), { status: "awaiting_payment", version: 1, files_json: "[]" });
    assert.equal((await storedKeys(files)).length, 0);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links WHERE used_at IS NULL AND revoked_at IS NULL"), 1, "the link is still usable after a wrong file");
    const exact = await upload(database, files, token, { receipt: receiptFile({ size: MAX_RECEIPT_BYTES }) });
    assert.equal(exact.status, 200, "exactly 10 MB fits");
  } finally { await proxy.dispose(); }
});

test("only the receipt and the consent are accepted: a stray part, a wrong content type and a missing or lying length are refused before anything is stored; another site is 403", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer();
    await link(database, mailer);
    const token = tokenIn(sent[0].text);
    const raw = (body: BodyInit, headers: Record<string, string>) => uploadReceipt(new Request(`${ORIGIN}/api/pay/${token}`, { method: "POST", body, headers: { host: "portal.test", origin: ORIGIN, ...headers } }), payDeps(database, files), token);
    const form = new FormData(); form.set("receipt", receiptFile()); form.set("consent", "true"); form.set("status", "approved");
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer()), type = encoded.headers.get("content-type")!;
    assert.equal((await raw(body, { "content-type": type, "content-length": String(body.byteLength) })).status, 400, "a stray part");
    assert.equal((await raw("{}", { "content-type": "application/json", "content-length": "2" })).status, 400, "not multipart");
    assert.equal((await raw(body, { "content-type": type })).status, 411, "no length");
    assert.equal((await raw(new Uint8Array(MAX_RECEIPT_BYTES + 200_000), { "content-type": type, "content-length": "100" })).status, 413, "a lying content-length does not get past the cap");
    assert.equal((await raw(body, { "content-type": type, "content-length": String(body.byteLength), origin: "https://evil.test" })).status, 403, "another site");
    assert.deepEqual(await statusOf(database), { status: "awaiting_payment", version: 1, files_json: "[]" });
    assert.equal((await storedKeys(files)).length, 0);
  } finally { await proxy.dispose(); }
});

test("rate limited per address like the invitation accept: the 41st request in an hour is a 429 for page and upload together, another address is unaffected, and a new hour starts again", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer();
    await link(database, mailer);
    const token = tokenIn(sent[0].text);
    for (let attempt = 0; attempt < 40; attempt++) assert.equal((await readPayLink(payDeps(database, files), "d".repeat(64), "198.51.100.9")).state, "invalid");
    assert.equal((await readPayLink(payDeps(database, files), token, "198.51.100.9")).state, "limited", "even a good token is refused once the address is over the limit");
    const limited = await upload(database, files, token, {}, {}, { "cf-connecting-ip": "198.51.100.9" });
    assert.equal(limited.status, 429); assert.ok(limited.headers.get("retry-after"));
    assert.equal((await readPayLink(payDeps(database, files), token, "198.51.100.10")).state, "ready", "another address");
    assert.equal((await readPayLink(payDeps(database, files, { now: () => NOW + HOUR }), token, "198.51.100.9")).state, "ready", "a new hour");
    assert.deepEqual(await statusOf(database), { status: "awaiting_payment", version: 1, files_json: "[]" });
  } finally { await proxy.dispose(); }
});

test("resend: a wrong receipt is replaced through a new link, the old link is revoked, the earlier file stays listed, and the submission is pending review again; the approver is not told twice", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database);
    await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,is_player_approver,password_reset_required) VALUES ('a1','Ada','approver@example.test',1,'admin','active',1,0)").run();
    const { sent, mailer } = fakeMailer(), approvers = fakeMailer();
    const notifier = (notice: Parameters<NonNullable<PayDeps["notifier"]>>[0]) => notifyApprovers(database, approvers.mailer, { ...notice, baseUrl: BASE });
    await link(database, mailer);
    const first = tokenIn(sent[0].text);
    assert.equal((await upload(database, files, first, { receipt: receiptFile({ name: "wrong.png" }) }, { notifier })).status, 200);
    assert.equal(approvers.sent.length, 1, "the approver is told when the receipt arrives");
    const afterFirst = await statusOf(database);
    assert.equal(afterFirst.status, "pending_review");

    // The closer sends a new link from the player page: the open one is revoked (a used link stays as history).
    const response = await send(database, ANN, "s1", {}, issueDeps(database, mailer));
    assert.equal(response.status, 200, "resend is offered while pending review");
    const second = tokenIn(sent[1].text);
    assert.notEqual(first, second);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links WHERE used_at IS NULL AND revoked_at IS NULL"), 1);
    assert.equal((await upload(database, files, first)).status, 410, "the old link is dead");
    const right = receiptFile({ name: "right.pdf", type: "application/pdf", head: SIGNATURES.pdf });
    assert.equal((await upload(database, files, second, { receipt: right }, { notifier })).status, 200);
    const row = await statusOf(database), listed = JSON.parse(row.files_json) as { name: string; type: string }[];
    assert.equal(row.status, "pending_review"); assert.equal(row.version, afterFirst.version + 1);
    assert.deepEqual(listed.map(file => file.name), ["right.pdf", "wrong.png"], "the new file first, the earlier one still listed");
    assert.equal((await storedKeys(files)).length, 2, "both files are kept");
    assert.equal(approvers.sent.length, 1, "a replacement for a receipt already waiting for review is not announced again");
  } finally { await proxy.dispose(); }
});

test("changes requested: the closer resends, the upload reopens the review and the approver is told; the reason is cleared from the row but stays in the decision history", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database, "s1", "changes_requested");
    await database.prepare("UPDATE onboarding_submissions SET decided_at = '2026-10-21T09:00:00.000Z', decision_reason = 'Receipt is blurry', reviewed_by_user_id = 'a1' WHERE id = 's1'").run();
    await database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at) VALUES ('d1','s1','changes_requested','pending_review','Receipt is blurry','a1','2026-10-21T09:00:00.000Z')").run();
    await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,is_player_approver,password_reset_required) VALUES ('a1','Ada','approver@example.test',1,'admin','active',1,0)").run();
    const { sent, mailer } = fakeMailer(), approvers = fakeMailer();
    assert.equal((await send(database, ANN, "s1", {}, issueDeps(database, mailer))).status, 200, "request changes also offers the resend");
    const token = tokenIn(sent[0].text);
    assert.equal((await upload(database, files, token, {}, { notifier: notice => notifyApprovers(database, approvers.mailer, { ...notice, baseUrl: BASE }) })).status, 200);
    assert.deepEqual(await database.prepare("SELECT status, decided_at, decision_reason, reviewed_by_user_id FROM onboarding_submissions").first(), { status: "pending_review", decided_at: null, decision_reason: null, reviewed_by_user_id: null });
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_decisions"), 1, "the history is kept");
    assert.equal(approvers.sent.length, 1);
    assert.ok(approvers.sent[0].text.includes(`${BASE}/approvals/s1`));
  } finally { await proxy.dispose(); }
});

test("the approvers are emailed after the receipt is saved and it never blocks it: a failing mailer, no mailer, a throwing notifier and a deferred runtime all still answer 200", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,is_player_approver,password_reset_required) VALUES ('a1','Ada','approver@example.test',1,'admin','active',1,0)").run();
    const run = async (id: string, extra: Partial<PayDeps>) => {
      await saved(database, id, "awaiting_payment", "ann", `${id}@example.test`);
      const { sent, mailer } = fakeMailer();
      await issuePaymentLink(issueDeps(database, mailer), { submissionId: id, createdBy: "ann", to: `${id}@example.test`, firstName: "Ana", paymentUrl: null });
      const quiet = logs();
      try { const response = await upload(database, files, tokenIn(sent[0].text), {}, extra); return { status: response.status, saved: (await statusOf(database, id)).status, logs: quiet.lines.join("\n") }; } finally { quiet.restore(); }
    };
    const failing = fakeMailer(true);
    const refused = await run("m1", { notifier: notice => notifyApprovers(database, failing.mailer, { ...notice, baseUrl: BASE }) });
    assert.deepEqual([refused.status, refused.saved], [200, "pending_review"]);
    assert.match(refused.logs, /approval_email_failed/); assert.doesNotMatch(refused.logs, /@|re_secret|mail service/);
    const none = await run("m2", { notifier: notice => notifyApprovers(database, undefined, { ...notice, baseUrl: BASE }) });
    assert.deepEqual([none.status, none.saved], [200, "pending_review"]); assert.match(none.logs, /approval_email_skipped/);
    const boom = await run("m3", { notifier: async () => { throw new Error("boom"); } });
    assert.deepEqual([boom.status, boom.saved], [200, "pending_review"]);
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; }), deferred: Promise<unknown>[] = [];
    const waiting: Mailer = async () => { await hold; };
    const result = await run("m4", { notifier: notice => notifyApprovers(database, waiting, { ...notice, baseUrl: BASE }), defer: work => { deferred.push(work); } });
    assert.deepEqual([result.status, result.saved, deferred.length], [200, "pending_review", 1], "answered while the mailer is still busy");
    release(); await Promise.all(deferred);
  } finally { await proxy.dispose(); }
});

test("a submission decided while the player uploads is left alone: the file is removed, the link is not used and the player gets the generic message", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer();
    await link(database, mailer);
    // The approver's decision lands between the link lookup and the batch that saves (the third: the rate limit and the lookup are batches too, issue #660).
    let batches = 0;
    const racing = new Proxy(database, { get(target, property) {
      if (property === "batch") return async (statements: D1PreparedStatement[]) => { if (++batches === 3) await target.prepare("UPDATE onboarding_submissions SET version = version + 1, status = 'rejected' WHERE id = 's1'").run(); return target.batch(statements); };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    } }) as D1Database;
    const quiet = logs();
    let response;
    try { response = await upload(racing, files, tokenIn(sent[0].text)); } finally { quiet.restore(); }
    assert.equal(response.status, 410);
    assert.equal((await statusOf(database)).status, "rejected");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links WHERE used_at IS NOT NULL"), 0, "the link was not used up");
    assert.equal((await storedKeys(files)).length, 0, "the file was removed again");
  } finally { await proxy.dispose(); }
});

test("two uploads with the same link at the same moment: one wins, the other is the generic 410 and its file is removed", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer();
    await link(database, mailer);
    const token = tokenIn(sent[0].text);
    const [a, b] = await Promise.all([upload(database, files, token, { receipt: receiptFile({ name: "one.png" }) }), upload(database, files, token, { receipt: receiptFile({ name: "two.png" }) })]);
    assert.deepEqual([a.status, b.status].sort(), [200, 410]);
    const row = await statusOf(database);
    assert.equal(row.status, "pending_review"); assert.equal(JSON.parse(row.files_json).length, 1, "exactly one receipt was recorded");
    assert.equal((await storedKeys(files)).length, 1, "and exactly one file is kept");
    assert.equal(row.version, 2);
  } finally { await proxy.dispose(); }
});

test("storage failures never mark the link used: an unconfigured or failing bucket answers 503 or 500 and the link stays open", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database);
    const { sent, mailer } = fakeMailer();
    await link(database, mailer);
    const token = tokenIn(sent[0].text);
    const quiet = logs();
    try {
      assert.equal((await upload(database, undefined, token)).status, 503);
      const broken = Object.assign(Object.create(files), { put: async () => { throw new Error("r2 down"); } }) as R2Bucket;
      const response = await upload(database, broken, token);
      assert.equal(response.status, 500); assert.doesNotMatch(await response.text(), /r2|down/i);
    } finally { quiet.restore(); }
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links WHERE used_at IS NULL AND revoked_at IS NULL"), 1);
    assert.equal((await statusOf(database)).status, "awaiting_payment");
  } finally { await proxy.dispose(); }
});

test("awaiting payment has its own tab in Approvals but is not in the pending badge, and it cannot be decided: approve, reject and request changes are 409 and GHL is never called; once the receipt is in it can be decided", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database, "w1", "awaiting_payment", "ann", "w1@example.test");
    await saved(database, "p1", "pending_review", "ann", "p1@example.test");
    const approver: ApprovalViewer = { id: "admin-1", email: "admin@example.test", name: "Ada", role: "admin", status: "active", mustChangePassword: false, hubs: HUB_KEYS, isPlayerApprover: true };
    await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,is_player_approver,password_reset_required) VALUES ('admin-1','Ada','admin@example.test',1,'admin','active',1,0)").run();
    let ghlCalls = 0;
    const deps: ApprovalDeps = { database, files, session: async () => approver, ghl: async () => { ghlCalls++; throw new Error("GHL must not be called"); } };
    const get = (query: string) => new Request(`${ORIGIN}/api/approvals?${query}`, { headers: { host: "portal.test" } });
    const queue = await (await listApprovals(get("view=pending_review"), deps)).json() as { rows: { id: string }[]; counts: Record<string, number> };
    assert.deepEqual(queue.rows.map(row => row.id), ["p1"], "the awaiting registration is not in the Pending tab");
    assert.deepEqual(queue.counts, { pending_review: 1, awaiting_payment: 1, approved: 0, changes_requested: 0, rejected: 0, payments_to_check: 0 }, "it has its own count");
    const awaiting = await (await listApprovals(get("view=awaiting_payment"), deps)).json() as { rows: { id: string; status: string; receipt: unknown }[]; total: number };
    assert.deepEqual(awaiting.rows.map(row => [row.id, row.status, row.receipt]), [["w1", "awaiting_payment", null]], "its own tab lists it, with no receipt yet");
    assert.equal(await pendingApprovalCount(database), 1, "the sidebar badge ignores it");
    for (const decision of [{ decision: "approve", version: 1, paymentCheck: true }, { decision: "reject", version: 1, reason: "No" }, { decision: "request_changes", version: 1, reason: "More" }]) {
      const response = await decideApproval(new Request(`${ORIGIN}/api/approvals/w1/decision`, { method: "POST", body: JSON.stringify(decision), headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json" } }), deps, "w1");
      assert.equal(response.status, 409, decision.decision);
      assert.match(((await response.json()) as { error: string }).error, /waiting for the player's payment receipt/);
    }
    assert.equal(ghlCalls, 0); assert.equal((await statusOf(database, "w1")).status, "awaiting_payment");
    const { sent, mailer } = fakeMailer();
    await link(database, mailer, "w1");
    assert.equal((await upload(database, files, tokenIn(sent[0].text))).status, 200);
    const after = await (await listApprovals(get("view=pending_review"), deps)).json() as { rows: { id: string }[]; counts: Record<string, number> };
    assert.deepEqual(after.rows.map(row => row.id).sort(), ["p1", "w1"], "after the upload it is in the Pending tab");
    assert.equal(after.counts.pending_review, 2); assert.equal(after.counts.awaiting_payment, 0);
    assert.equal(await pendingApprovalCount(database), 2);
  } finally { await proxy.dispose(); }
});

test("a correction (Edit and resubmit) revokes the payment link the replaced submission still had open", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await saved(database, "old", "changes_requested", "ann", "fix@example.test");
    const { mailer } = fakeMailer();
    await link(database, mailer, "old");
    const { handleOnboarding } = await import("../src/server/onboarding");
    const form = new FormData(); form.set("answers", JSON.stringify(validAnswers({ playerEmail: "fix@example.test" }))); form.set("from", "old");
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const response = await handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), { database, session: async () => ANN, newId: () => "new-1" });
    assert.equal(response.status, 200);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links WHERE submission_id = 'old' AND revoked_at IS NOT NULL"), 1);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links WHERE used_at IS NULL AND revoked_at IS NULL"), 0, "the replaced submission has no open link");
  } finally { await proxy.dispose(); }
});

/* ---------- Approvals: the admin's Send payment link (plan 0067) ---------- */

const APPROVER: ApprovalViewer = { id: "admin-1", email: "admin@example.test", name: "Ada Admin", role: "admin", status: "active", mustChangePassword: false, hubs: HUB_KEYS, isPlayerApprover: true };
const CLOSER_VIEWER: ApprovalViewer = { ...APPROVER, id: "ann", email: "ann@example.test", name: "Ann Closer", role: "closer", hubs: [], isPlayerApprover: false };
const approvalDeps = (database: D1Database, files: R2Bucket, viewer: ApprovalViewer | null): ApprovalDeps => ({ database, files, session: async () => viewer, now: () => NOW, ghl: async () => { throw new Error("GHL must not be called"); } });
const approvalSend = (database: D1Database, files: R2Bucket, viewer: ApprovalViewer | null, id: string, issue: IssueDeps, body: unknown = {}, headers: Record<string, string> = {}) =>
  sendApprovalPaymentLink(new Request(`${ORIGIN}/api/approvals/${id}/payment-link`, { method: "POST", body: JSON.stringify(body), headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json", ...headers } }),
    approvalDeps(database, files, viewer), id, async () => issue);

test("Approvals: only an admin sends the link from the review page; a closer's read-only view is 403, a decided or replaced registration is 409, and no mail settings is 503 with nothing created", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database, "w1", "awaiting_payment", "ann", "w1@example.test");
    const { sent, mailer } = fakeMailer(), issue = issueDeps(database, mailer);
    assert.equal((await approvalSend(database, files, null, "w1", issue)).status, 401, "signed out");
    assert.equal((await approvalSend(database, files, CLOSER_VIEWER, "w1", issue)).status, 403, "the closer who submitted it is read only here");
    assert.equal((await approvalSend(database, files, { ...APPROVER, role: "staff", hubs: [] }, "w1", issue)).status, 403, "staff");
    assert.equal((await approvalSend(database, files, { ...APPROVER, role: "player", hubs: [] }, "w1", issue)).status, 403, "a player");
    assert.equal((await approvalSend(database, files, { ...APPROVER, mustChangePassword: true }, "w1", issue)).status, 403, "an admin on the default password");
    assert.equal((await approvalSend(database, files, APPROVER, "w1", issue, {}, { origin: "https://evil.test" })).status, 403, "another site");
    assert.equal((await approvalSend(database, files, APPROVER, "nope", issue)).status, 404);
    assert.equal((await approvalSend(database, files, APPROVER, "bad id!", issue)).status, 404);
    assert.equal((await approvalSend(database, files, APPROVER, "w1", issue, { paymentUrl: "http://pay.example.test" })).status, 400, "https only");
    assert.equal(sent.length, 0); assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links"), 0, "every refusal created nothing");

    const ok = await approvalSend(database, files, APPROVER, "w1", issue, { paymentUrl: "https://pay.example.test/x" });
    assert.equal(ok.status, 200); assert.deepEqual(await ok.json(), { ok: true, result: "sent" }, "no link in the response in production");
    assert.equal(sent.length, 1); assert.equal(sent[0].to, "w1@example.test");
    const again = await approvalSend(database, files, APPROVER, "w1", issue);
    assert.equal(again.status, 200);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links WHERE revoked_at IS NULL AND used_at IS NULL"), 1, "resending revokes the old link");
    assert.equal((await readPayLink(payDeps(database, files), tokenIn(sent[0].text), "a")).state, "invalid", "the first link is dead");
    assert.equal((await readPayLink(payDeps(database, files), tokenIn(sent[1].text), "a")).state, "ready");

    // No mail settings: 503 and no new link (the open one stays).
    const nothing = await approvalSend(database, files, APPROVER, "w1", issueDeps(database, undefined));
    assert.equal(nothing.status, 503); assert.match(((await nothing.json()) as { error: string }).error, /Email is not set up/);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links"), 2);

    // The email fails: 502 and the new link is revoked again, so none is open.
    const down = fakeMailer(true), quiet = logs();
    try { assert.equal((await approvalSend(database, files, APPROVER, "w1", issueDeps(database, down.mailer))).status, 502); } finally { quiet.restore(); }
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links WHERE revoked_at IS NULL AND used_at IS NULL"), 0, "an email failure leaves no open link");

    // A decided registration and a replaced one are 409.
    await saved(database, "done", "approved", "ann", "done@example.test");
    const decided = await approvalSend(database, files, APPROVER, "done", issue);
    assert.equal(decided.status, 409); assert.match(((await decided.json()) as { error: string }).error, /cannot be sent while the registration is Approved/);
    await saved(database, "old", "changes_requested", "ann", "old@example.test");
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,resubmitted_from) VALUES ('new','old@example.test','{}','[]','awaiting_payment','old')").run();
    assert.equal((await approvalSend(database, files, APPROVER, "old", issue)).status, 409);
    for (const status of ["pending_review", "changes_requested"]) {
      const again = `again-${status.replace("_", "-")}`;
      await saved(database, again, status, "ann", `${status}@example.test`);
      assert.equal((await approvalSend(database, files, APPROVER, again, issue)).status, 200, `${status}: a wrong receipt or a change request can get a new link`);
    }
  } finally { await proxy.dispose(); }
});

test("Approvals: from staging the link is delivered only to a listed address; any other gets the refusal message (422) and no link; a local run returns the link in the response", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database, "w1", "awaiting_payment", "ann", "w1@example.test");
    const { sent, mailer } = fakeMailer();
    const refused = await approvalSend(database, files, APPROVER, "w1", issueDeps(database, mailer, "staging", NOW, ["tester@example.test"]));
    assert.equal(refused.status, 422); assert.equal(((await refused.json()) as { error: string }).error, "Staging only emails the Resend test address (delivered@resend.dev) and the owner's labelled test addresses.");
    const nothing = await approvalSend(database, files, APPROVER, "w1", issueDeps(database, mailer, "staging", NOW, []));
    assert.equal(nothing.status, 422, "nothing listed: nothing is sent");
    assert.equal(sent.length, 0); assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links"), 0, "no open link, no link at all");
    await database.prepare("UPDATE onboarding_submissions SET player_email = 'tester@example.test' WHERE id = 'w1'").run();
    const listed = await approvalSend(database, files, APPROVER, "w1", issueDeps(database, mailer, "staging", NOW, ["Tester@Example.test"]));
    assert.equal(listed.status, 200); assert.equal(sent.length, 1);
    const local = await approvalSend(database, files, APPROVER, "w1", issueDeps(database, mailer, "local"));
    const body = await local.json() as { result: string; link: string };
    assert.equal(local.status, 200); assert.equal(body.result, "not_sent"); assert.match(body.link, /\/pay\/[a-f0-9]{64}$/);
  } finally { await proxy.dispose(); }
});

test("Approvals detail: the admin gets the send button while a link makes sense and the newest link's state; a closer's read-only view never offers it and sees no link state", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database, "w1", "awaiting_payment", "ann", "w1@example.test");
    await saved(database, "p1", "pending_review", "ann", "p1@example.test");
    await saved(database, "a1", "approved", "ann", "a1@example.test");
    const read = async (viewer: ApprovalViewer, id: string) => (await getApproval(new Request(`${ORIGIN}/api/approvals/${id}`, { headers: { host: "portal.test" } }), approvalDeps(database, files, viewer), id)).json() as Promise<{ status: string; hasReceipt: boolean; paymentLink: { canSend: boolean; latest: { state: string } | null } }>;
    const fresh = await read(APPROVER, "w1");
    assert.deepEqual([fresh.status, fresh.hasReceipt, fresh.paymentLink], ["awaiting_payment", false, { canSend: true, latest: null }], "no receipt yet, nothing sent yet");
    assert.equal((await read(APPROVER, "p1")).paymentLink.canSend, true, "a wrong receipt can get a new link");
    assert.equal((await read(APPROVER, "a1")).paymentLink.canSend, false, "an approved registration cannot");
    const { mailer } = fakeMailer();
    await link(database, mailer, "w1");
    assert.deepEqual((await read(APPROVER, "w1")).paymentLink, { canSend: true, latest: { state: "sent", sentAt: new Date(NOW).toISOString(), expiresAt: new Date(NOW + 30 * 24 * HOUR).toISOString(), usedAt: null, paymentUrl: null } });
    const asCloser = await read(CLOSER_VIEWER, "w1");
    assert.deepEqual(asCloser.paymentLink, { canSend: false, latest: null }, "read only: no button, no state");
    assert.doesNotMatch(JSON.stringify(asCloser), /[a-f0-9]{64}/, "no token or hash in the page's data");
  } finally { await proxy.dispose(); }
});

test("each upload is listed by time only, with a replacement as its own and only for that submission; one money entry stands for the first (plan 0079)", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database); await saved(database, "s2", "awaiting_payment", "ann", "other.player@example.com");
    await ledger(database);
    const read = viewerRead(database);
    const before = await read();
    assert.deepEqual(before.uploads, []); assert.equal(before.summary.reportedMinor, 50000);

    await uploadWith(database, files, "s1", NOW);
    // Plan 0095 (Q6): the Provisional entry covers the balance, so a link sent while it waits is dead (same 410 as any dead link).
    assert.equal((await uploadWith(database, files, "s1", NOW + HOUR)).status, 410, "nothing left to report while the entry waits");
    // Once the admin reverses that entry the balance is back and a replacement goes through.
    const entry = (await read()).entries.find(row => row.source === "link")!;
    assert.equal((await reversePayment(new Request(`${ORIGIN}/x`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ reason: "Wrong receipt" }) }), { database, session: async () => ADMIN }, "s1", entry.entryId)).status, 200);
    assert.equal((await uploadWith(database, files, "s1", NOW + 2 * HOUR)).status, 200, "a replacement after the reversal is allowed");

    const after = await read();
    assert.deepEqual(after.uploads, [{ at: new Date(NOW).toISOString() }, { at: new Date(NOW + 2 * HOUR).toISOString(), entered: true }], "two uploads, oldest first; the reversed entry no longer stands for the first");
    assert.deepEqual((await read("s2")).uploads, [], "another submission lists only its own");
    const third = fakeMailer();
    await link(database, third.mailer, "s2");
    assert.deepEqual((await read("s2")).uploads, [], "a link that was sent and not used is no upload");
    assert.deepEqual((await read()).uploads.length, 2);
  } finally { await proxy.dispose(); }
});

test("plan 0079: an upload posts the unpaid balance in its batch, Provisional under a system actor, dated in business time; Remaining falls only when an admin verifies", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database); await ledger(database, { verified: true });
    const read = viewerRead(database), before = await read();
    assert.deepEqual([before.summary.verifiedMinor, before.summary.remainingMinor], [50000, 70000]);
    const late = Date.parse("2026-10-29T20:00:00.000Z"); // already 30 Oct in Manila
    assert.equal((await uploadWith(database, files, "s1", late)).status, 200);
    assert.equal((await statusOf(database)).status, "pending_review");
    const lines = await loadLedger(database, "s1"), debit = lines.filter(line => line.entryKey?.startsWith("link-paid:") && line.side === "debit");
    assert.deepEqual(debit.map(line => [line.entryType, line.amountMinor, line.paidOn, line.actorUserId, line.createdAt]), [["payment_reported", 70000, "2026-10-30", "system:payment-link", new Date(late).toISOString()]]);
    const row = await database.prepare("SELECT used_at FROM payment_links WHERE submission_id = 's1'").first<{ used_at: string }>();
    assert.equal(debit[0].createdAt, row?.used_at, "the entry and the upload are one moment");
    assert.deepEqual((await database.prepare(LEDGER_CHECK_SQL).all()).results, []);

    const after = await read(), entry = after.entries.find(item => item.source === "link")!;
    assert.deepEqual([entry.state, entry.canVerify, entry.enteredBy], ["provisional", true, "Player"]);
    assert.deepEqual([after.summary.provisionalMinor, after.summary.reportedMinor, after.summary.remainingMinor, after.summary.unreportedMinor], [70000, 120000, 70000, 0], "Remaining stays until an admin verifies");
    const deps = { database, session: async () => ADMIN };
    const post = new Request(`${ORIGIN}/x`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN } });
    assert.equal((await verifyPayment(post, deps, "s1", entry.entryId)).status, 200);
    const verified = await read();
    assert.deepEqual([verified.summary.verifiedMinor, verified.summary.remainingMinor, verified.status], [120000, 0, "Fully Paid"]);
  } finally { await proxy.dispose(); }
});

test("plan 0079: a registration in Changes requested takes the upload, and the ledger guards read the status the batch has just set", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database, "s1", "changes_requested"); await ledger(database, { verified: true });
    assert.equal((await uploadWith(database, files, "s1", NOW)).status, 200);
    assert.deepEqual([(await statusOf(database)).status, (await statusOf(database)).version], ["pending_review", 2]);
    assert.equal(summarize(await loadLedger(database, "s1")).provisionalMinor, 70000);
  } finally { await proxy.dispose(); }
});

test("plan 0079: a replacement adds no second entry while one waits, even after a price rise; once verified or reversed the next upload posts the balance again", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database); await ledger(database, { verified: true });
    const read = viewerRead(database), links = async () => (await read()).entries.filter(row => row.source === "link" && row.kind === "payment");
    await uploadWith(database, files, "s1", NOW);
    const first = (await links())[0];
    await uploadWith(database, files, "s1", NOW + HOUR);
    assert.equal((await links()).length, 1, "a replacement: no second entry");
    await editPriceTo(database, 150000);
    assert.equal(summarize(await loadLedger(database, "s1")).unreportedMinor, 30000, "there is room now");
    await uploadWith(database, files, "s1", NOW + 2 * HOUR);
    assert.equal((await links()).length, 1, "still none while the first one waits");

    const deps = { database, session: async () => ADMIN }, post = (body = {}) => new Request(`${ORIGIN}/x`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await verifyPayment(post(), deps, "s1", first.entryId)).status, 200);
    await uploadWith(database, files, "s1", NOW + 3 * HOUR);
    assert.deepEqual((await links()).map(row => row.amountMinor), [70000, 30000], "verified: the rest of the new price");
    const second = (await links())[1];
    assert.equal((await reversePayment(post({ reason: "Wrong amount" }), deps, "s1", second.entryId)).status, 200);
    await uploadWith(database, files, "s1", NOW + 4 * HOUR);
    assert.deepEqual((await links()).filter(row => row.state !== "reversed").map(row => row.amountMinor), [70000, 30000], "reversed: posted again");
    assert.deepEqual((await database.prepare(LEDGER_CHECK_SQL).all()).results, []);
  } finally { await proxy.dispose(); }
});

test("plan 0079: an entry cannot post twice, a lost upload posts nothing, and a balance that moved keeps the receipt but not the entry", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database); await ledger(database, { verified: true });
    const mail = fakeMailer();
    await link(database, mail.mailer);
    const token = tokenIn(mail.sent[0].text), entries = () => count(database, "SELECT COUNT(*) n FROM payments WHERE entry_key LIKE 'link-paid:%'");
    assert.equal((await upload(database, files, token)).status, 200);
    assert.equal(await entries(), 2);
    assert.equal((await upload(database, files, token)).status, 410, "the link is used");
    assert.equal(await entries(), 2);

    // The same entry again, even with its guards met: the key refuses it.
    const row = await database.prepare("SELECT id, used_at FROM payment_links WHERE submission_id = 's1'").first<{ id: string; used_at: string }>();
    await postEntries(database, [{ entryId: "repeat", type: "payment_reported", submissionId: "s1", currency: "USD", amountMinor: 100, actorUserId: "system:payment-link", at: row!.used_at, entryKey: `link-paid:${row!.id}` }]);
    assert.equal(await entries(), 2);

    // A submission decided between the read and the batch: nothing is posted.
    await saved(database, "s2", "awaiting_payment", "ann", "decided.player@example.com"); await ledger(database, { id: "s2", verified: true });
    const second = fakeMailer();
    await link(database, second.mailer, "s2");
    // The upload's save is its third batch: the rate limit and the link read are batches too (issue #660).
    const beforeBatch = (work: () => Promise<unknown>) => { let batches = 0; return new Proxy(database, { get(target, property) {
      if (property === "batch") return async (statements: D1PreparedStatement[]) => { if (++batches === 3) await work(); return target.batch(statements); };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    } }) as D1Database; };
    const quiet = logs();
    try {
      assert.equal((await upload(beforeBatch(() => database.prepare("UPDATE onboarding_submissions SET status = 'approved' WHERE id = 's2'").run()), files, tokenIn(second.sent[0].text))).status, 410);
    } finally { quiet.restore(); }
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payments WHERE submission_id = 's2' AND entry_key LIKE 'link-paid:%'"), 0);

    // A payment added between the read and the batch: the receipt stays, the entry is left out, and the event name says so with no amount.
    await saved(database, "s3", "awaiting_payment", "ann", "moved.player@example.com"); await ledger(database, { id: "s3", verified: true });
    const third = fakeMailer();
    await link(database, third.mailer, "s3");
    const moving = beforeBatch(() => postEntries(database, [{ entryId: "late", type: "payment_reported", submissionId: "s3", currency: "USD", amountMinor: 10000, paidOn: "2026-10-29", actorUserId: "ann", at: new Date(NOW).toISOString(), entryKey: "late" }]));
    const captured = logs();
    try {
      assert.equal((await upload(moving, files, tokenIn(third.sent[0].text))).status, 200);
    } finally { captured.restore(); }
    assert.equal((await statusOf(database, "s3")).status, "pending_review");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payments WHERE submission_id = 's3' AND entry_key LIKE 'link-paid:%'"), 0);
    assert.match(captured.lines.join("\n"), /pay_upload_failed_entry_skipped/);
    assert.doesNotMatch(captured.lines.join("\n"), /700|600|USD/);
    assert.deepEqual((await database.prepare(LEDGER_CHECK_SQL).all()).results, []);
  } finally { await proxy.dispose(); }
});

test("plan 0079: no money entry with no price or nothing left to pay, and the upload still shows; an old Provisional amount is not counted twice", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const entries = (id: string) => count(database, "SELECT COUNT(*) n FROM payments WHERE submission_id = ? AND entry_key LIKE 'link-paid:%'", id), read = viewerRead(database);
    await saved(database, "none"); // no ledger price
    await uploadWith(database, files, "none", NOW);
    assert.equal(await entries("none"), 0);
    assert.deepEqual((await read("none")).uploads, [{ at: new Date(NOW).toISOString() }]);

    await saved(database, "zero", "awaiting_payment", "ann", "zero.player@example.com"); await ledger(database, { id: "zero", paid: 120000, verified: true });
    assert.equal((await uploadWith(database, files, "zero", NOW)).status, 410, "plan 0095: nothing left to pay, so the link is dead");
    assert.equal(await entries("zero"), 0, "the balance is 0");
    assert.deepEqual((await read("zero")).uploads, []);

    await saved(database, "old", "awaiting_payment", "ann", "old.player@example.com"); await ledger(database, { id: "old" });
    await uploadWith(database, files, "old", NOW);
    const old = await read("old");
    assert.deepEqual(old.entries.map(row => [row.amountMinor, row.state, row.canVerify, row.source]), [[50000, "provisional", true, undefined], [70000, "provisional", true, "link"]], "both can be verified, and the opening entry is unchanged");
    assert.deepEqual([old.summary.reportedMinor, old.summary.verifiedMinor, old.summary.remainingMinor], [120000, 0, 120000]);
  } finally { await proxy.dispose(); }
});

test("plan 0079: the pay page shows the ledger's money, not the answers, and every unusable token still gets the same answer", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database, "s1", "pending_review"); await ledger(database, { verified: true });
    const mail = fakeMailer();
    await link(database, mail.mailer);
    const token = tokenIn(mail.sent[0].text), money = async (value = token) => {
      const page = await readPayLink(payDeps(database, files), value, "1.2.3.4");
      assert.equal(page.state, "ready");
      return page.state === "ready" ? [...page.view.receipt.details, ...(page.view.receipt.total ? [page.view.receipt.total] : [])] : [];
    };
    const row = (rows: { label: string; value: string }[], label: string) => rows.find(item => item.label === label)?.value;
    const captured = logs();
    let rows;
    try { rows = await money(); } finally { captured.restore(); }
    assert.equal(rows.at(-1)?.label, "Remaining balance", "the closing total");
    assert.deepEqual([row(rows, "Remaining balance"), row(rows, "Total program price"), row(rows, "Amount paid so far")], ["$700.00", "$1,200.00", "$500.00"]);
    assert.doesNotMatch(captured.lines.join("\n"), /700|1,200/, "nothing about the money in a log");

    await editPriceTo(database, 150000);
    rows = await money();
    assert.deepEqual([row(rows, "Remaining balance"), row(rows, "Total program price"), row(rows, "Amount paid so far")], ["$1,000.00", "$1,500.00", "$500.00"], "the answers still say 1200; the page follows the ledger");
    assert.equal(await upload(database, files, token).then(response => response.status), 200);
    assert.deepEqual(await readPayLink(payDeps(database, files), token, "1.2.3.4"), { state: "invalid" }, "used");
    assert.deepEqual(await readPayLink(payDeps(database, files), "b".repeat(64), "1.2.3.4"), { state: "invalid" }, "unknown: the same answer");

    // Plan 0095 (Q6): a link made while the entry waits reads like any dead link, because the Provisional entry covers the balance.
    const again = fakeMailer();
    await link(database, again.mailer, "s1", NOW + HOUR);
    assert.deepEqual(await readPayLink(payDeps(database, files, { now: () => NOW + HOUR }), tokenIn(again.sent[0].text), "1.2.3.4"), { state: "invalid" });

    await saved(database, "typed", "awaiting_payment", "ann", "typed.player@example.com");
    const typedMail = fakeMailer();
    await link(database, typedMail.mailer, "typed");
    const typed = await money(tokenIn(typedMail.sent[0].text));
    assert.equal(row(typed, "Remaining balance"), undefined, "no price in the ledger: no row");
    assert.equal(row(typed, "Amount paid so far"), "$500.00", "as typed");
  } finally { await proxy.dispose(); }
});

/* ---------- Plan 0095: the link stays while something is left to pay ---------- */

const closerPage = async (database: D1Database, viewer: Viewer, id: string) => {
  const response = await getCloserPlayer(new Request(`${ORIGIN}/api/closers/players/${id}`, { headers: { host: "portal.test" } }), { database, session: async () => viewer, now: () => NOW }, id);
  return { status: response.status, body: response.status === 200 ? (await response.json()) as { paymentLink: { canSend: boolean } } : null };
};
const approvalCanSend = async (database: D1Database, files: R2Bucket, id: string) =>
  ((await (await getApproval(new Request(`${ORIGIN}/api/approvals/${id}`, { headers: { host: "portal.test" } }), approvalDeps(database, files, APPROVER), id)).json()) as { paymentLink: { canSend: boolean } }).paymentLink.canSend;
const adminPost = () => new Request(`${ORIGIN}/x`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ reason: "Wrong receipt" }) });

test("plan 0095: an approved player with a balance gets the button on both pages and the link sends; another closer, staff and the closer's read-only Approvals view do not", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database, "a1", "approved"); await ledger(database, { id: "a1", verified: true });
    assert.equal((await closerPage(database, ANN, "a1")).body?.paymentLink.canSend, true, "the submitting closer");
    assert.equal(await approvalCanSend(database, files, "a1"), true, "an admin on Approval detail");
    assert.equal((await closerPage(database, BOB, "a1")).status, 404, "another closer cannot see the player");
    assert.equal((await closerPage(database, STAFF, "a1")).status, 403, "staff");
    const asCloser = (await (await getApproval(new Request(`${ORIGIN}/api/approvals/a1`, { headers: { host: "portal.test" } }), approvalDeps(database, files, CLOSER_VIEWER), "a1")).json()) as { paymentLink: { canSend: boolean } };
    assert.equal(asCloser.paymentLink.canSend, false);

    const { sent, mailer } = fakeMailer(), issue = issueDeps(database, mailer);
    assert.equal((await send(database, BOB, "a1", {}, issue)).status, 404, "another closer is refused");
    assert.equal((await send(database, STAFF, "a1", {}, issue)).status, 403, "staff is refused");
    assert.equal(sent.length, 0);
    assert.equal((await send(database, ANN, "a1", {}, issue)).status, 200, "the closer sends");
    assert.equal((await approvalSend(database, files, APPROVER, "a1", issue)).status, 200, "the admin resends");
    assert.equal(sent.length, 2);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payment_links WHERE submission_id = 'a1' AND used_at IS NULL AND revoked_at IS NULL"), 1, "one open link at a time");
    const page = (await closerPage(database, ANN, "a1")).body as { paymentLink: { canSend: boolean; latest: { state: string } } };
    assert.deepEqual([page.paymentLink.canSend, page.paymentLink.latest.state], [true, "sent"], "Resend with the latest state");
  } finally { await proxy.dispose(); }
});

test("plan 0095: an approved player's upload keeps them approved, lists the receipt first and posts one Provisional entry; the button hides while it waits, returns on reversal and stays hidden once verified to zero", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database, "a1", "approved", "ann", "ana.player@example.com", JSON.stringify([{ key: "submissions/a1/old.pdf", name: "first.pdf", size: 10, type: "application/pdf" }]));
    await database.prepare("UPDATE onboarding_submissions SET decided_at = '2026-10-21T09:00:00.000Z', decision_reason = 'ok', reviewed_by_user_id = 'admin-1' WHERE id = 'a1'").run();
    await ledger(database, { id: "a1", verified: true });
    const before = await database.prepare("SELECT decided_at, decision_reason, reviewed_by_user_id, ghl_contact_id FROM onboarding_submissions WHERE id = 'a1'").first();
    const notices: string[] = [], notifier = async (notice: { submissionId: string }) => { notices.push(notice.submissionId); };
    const mail = fakeMailer();
    await link(database, mail.mailer, "a1");
    const token = tokenIn(mail.sent[0].text);
    assert.equal((await readPayLink(payDeps(database, files), token, "1.2.3.4")).state, "ready");
    assert.equal((await upload(database, files, token, { receipt: receiptFile({ name: "second.png" }) }, { notifier })).status, 200);

    const row = await statusOf(database, "a1");
    assert.deepEqual([row.status, row.version], ["approved", 2], "stays approved; the version moves so the batch cannot replay");
    assert.deepEqual(JSON.parse(row.files_json).map((file: { name: string }) => file.name), ["second.png", "first.pdf"], "the new receipt first");
    assert.deepEqual(await database.prepare("SELECT decided_at, decision_reason, reviewed_by_user_id, ghl_contact_id FROM onboarding_submissions WHERE id = 'a1'").first(), before, "decision and GHL link untouched");
    assert.deepEqual(notices, ["a1"], "the approvers are told");
    const read = viewerRead(database), waiting = await read("a1"), entry = waiting.entries.find(item => item.source === "link")!;
    assert.deepEqual([entry.amountMinor, entry.state], [70000, "provisional"]);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM payments WHERE submission_id = 'a1' AND entry_key LIKE 'link-paid:%'"), 2, "one entry (two lines)");
    assert.equal(await upload(database, files, token).then(response => response.status), 410, "a used link cannot be used again");

    // While the Provisional payment waits: no button, and the API agrees.
    assert.equal((await closerPage(database, ANN, "a1")).body?.paymentLink.canSend, false);
    assert.equal(await approvalCanSend(database, files, "a1"), false);
    const { mailer } = fakeMailer(), refused = await send(database, ANN, "a1", {}, issueDeps(database, mailer));
    assert.equal(refused.status, 409);
    assert.equal(((await refused.json()) as { error: string }).error, NOTHING_LEFT_TO_PAY);

    // Reversed: the button returns.
    assert.equal((await reversePayment(adminPost(), { database, session: async () => ADMIN }, "a1", entry.entryId)).status, 200);
    assert.equal((await closerPage(database, ANN, "a1")).body?.paymentLink.canSend, true);
    assert.equal(await approvalCanSend(database, files, "a1"), true);

    // A new upload, then verified: the balance is zero and the button stays hidden.
    assert.equal((await uploadWith(database, files, "a1", NOW + HOUR)).status, 200);
    assert.equal((await statusOf(database, "a1")).status, "approved");
    const second = (await read("a1")).entries.find(item => item.source === "link" && item.state === "provisional")!;
    assert.equal((await verifyPayment(new Request(`${ORIGIN}/x`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN } }), { database, session: async () => ADMIN }, "a1", second.entryId)).status, 200);
    assert.equal((await read("a1")).summary.remainingMinor, 0);
    assert.equal((await closerPage(database, ANN, "a1")).body?.paymentLink.canSend, false);
    assert.equal(await approvalCanSend(database, files, "a1"), false);
    assert.deepEqual((await database.prepare(LEDGER_CHECK_SQL).all()).results, []);
  } finally { await proxy.dispose(); }
});

test("plan 0095: a link sent before the balance reached zero reads like an unknown token afterwards; On Hold and replaced show no button even with a balance; no price keeps today's rule", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database, "s1", "awaiting_payment"); await ledger(database);
    const mail = fakeMailer();
    await link(database, mail.mailer);
    const token = tokenIn(mail.sent[0].text);
    // The rest is paid another way and verified: nothing left to pay.
    const common = { submissionId: "s1", currency: "USD", actorUserId: "admin-1", at: "2026-10-29T09:00:00.000Z", paidOn: "2026-10-29" };
    await postEntries(database, [
      { ...common, entryId: "s1-rest", type: "payment_reported", amountMinor: 70000, entryKey: "manual:s1-rest" },
      { ...common, entryId: "s1-rest-ok", type: "payment_verified", relatedEntryId: "s1-rest", amountMinor: 70000 }, { ...common, entryId: "s1-open-ok", type: "payment_verified", relatedEntryId: "s1-paid", amountMinor: 50000 },
    ]);
    const read = viewerRead(database);
    assert.equal((await read()).summary.remainingMinor, 0);
    assert.deepEqual(await readPayLink(payDeps(database, files), token, "1.2.3.4"), { state: "invalid" });
    const dead = await upload(database, files, token);
    assert.equal(dead.status, 410);
    assert.equal(((await dead.json()) as { error: string }).error, PAYMENT_LINK_INVALID, "the same words as any dead link");
    assert.equal(await approvalCanSend(database, files, "s1"), false);

    await saved(database, "r1", "rejected", "ann", "r1@example.test"); await ledger(database, { id: "r1", verified: true });
    assert.equal((await closerPage(database, ANN, "r1")).body?.paymentLink.canSend, false, "On Hold");
    const { mailer } = fakeMailer(), onHold = await send(database, ANN, "r1", {}, issueDeps(database, mailer));
    assert.equal(onHold.status, 409);
    assert.match(((await onHold.json()) as { error: string }).error, /cannot be sent while the registration is/);

    await saved(database, "old", "approved", "ann", "old@example.test"); await ledger(database, { id: "old", verified: true });
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,resubmitted_from) VALUES ('new','old@example.test','{}','[]','awaiting_payment','old')").run();
    assert.equal((await closerPage(database, ANN, "old")).body?.paymentLink.canSend, false, "replaced");
    assert.equal((await send(database, ANN, "old", {}, issueDeps(database, mailer))).status, 409);

    await saved(database, "typed", "approved", "ann", "typed@example.test");
    assert.equal((await closerPage(database, ANN, "typed")).body?.paymentLink.canSend, false, "no price: approved keeps today's rule");
    await saved(database, "typed2", "changes_requested", "ann", "typed2@example.test");
    assert.equal((await closerPage(database, ANN, "typed2")).body?.paymentLink.canSend, true, "no price: changes requested keeps today's rule");
  } finally { await proxy.dispose(); }
});

test("issue #660: the pay page makes at most 2 D1 calls, the rate limit and one read, for a valid, used, expired, unknown or malformed token and once limited", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await saved(database);
    await ledger(database);
    const { sent, mailer } = fakeMailer();
    await link(database, mailer);
    const token = tokenIn(sent[0].text);
    const read = async (value: string, address: string, at = NOW) => {
      const counted = countD1Calls(database);
      const page = await readPayLink(payDeps(counted.database, files, { now: () => at }), value, address);
      return { page, calls: counted.calls };
    };

    const valid = await read(token, "192.0.2.1");
    assert.equal(valid.page.state, "ready");
    assert.deepEqual(valid.calls, ["batch of 2", "batch of 2"], "the rate limit, then the link and its ledger");
    if (valid.page.state === "ready") for (const shown of ["$1,200.00", "$500.00"]) assert.ok(JSON.stringify(valid.page.view.receipt).includes(shown), `the ledger's ${shown}`);

    for (const [label, value, at, calls] of [["unknown", "f".repeat(64), NOW, 2], ["malformed", "perf-auth-invalid-token", NOW, 1], ["expired", token, NOW + 30 * 24 * HOUR, 2]] as const) {
      const result = await read(value, "192.0.2.3", at);
      assert.deepEqual(result.page, { state: "invalid" }, label);
      assert.equal(result.calls.length, calls, `${label}: ${result.calls.join(" | ")}`);
    }
    await database.prepare("UPDATE payment_links SET used_at = ?").bind(new Date(NOW).toISOString()).run();
    const used = await read(token, "192.0.2.3");
    assert.deepEqual(used.page, { state: "invalid" }, "used");
    assert.equal(used.calls.length, 2);
    await database.prepare("UPDATE payment_links SET used_at = NULL").run();

    // 40 loads an hour per address, as before: the 41st is limited after the rate limit's one call and reads nothing else.
    for (let attempt = 0; attempt < 40; attempt++) assert.equal((await read(token, "192.0.2.9")).page.state, "ready", `load ${attempt + 1}`);
    const limited = await read(token, "192.0.2.9");
    assert.deepEqual(limited.page, { state: "limited" });
    assert.deepEqual(limited.calls, ["batch of 2"]);
    assert.equal((await read(token, "192.0.2.9", NOW + HOUR)).page.state, "ready", "a new hour");
  } finally { await proxy.dispose(); }
});
