import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createAccountAuth } from "../src/server/account-auth";
import { hashPassword } from "../src/server/password";
import { withinRateLimit } from "../src/server/onboarding";
import { listPayments } from "../src/server/payments";
import { GET as readPayments, POST as postPayment } from "../src/app/api/closers/players/[id]/payments/route";
import { POST as verifyRoute } from "../src/app/api/closers/players/[id]/payments/[entryId]/verify/route";
import { POST as reverseRoute } from "../src/app/api/closers/players/[id]/payments/[entryId]/reverse/route";
import { POST as priceRoute } from "../src/app/api/closers/players/[id]/payments/price/route";
import { GET as listPlayers } from "../src/app/api/closers/players/route";
import { GET as readPlayer } from "../src/app/api/closers/players/[id]/route";
import { POST as proposeRoute } from "../src/app/api/closers/players/[id]/schedule/route";
import { POST as approveRoute } from "../src/app/api/closers/players/[id]/schedule/approve/route";
import { POST as submitOnboarding } from "../src/app/api/onboarding/route";
import { addDays, businessToday, summarize } from "../src/lib/payments";
import type { PaymentsDetail } from "../src/lib/payments";
import type { CloserListing, CloserPlayerDetail } from "../src/lib/closers";
import type { OnboardingAnswers } from "../src/lib/onboarding";
import { LEDGER_CHECK_SQL, loadInstallments, loadLedger } from "../src/server/payments-ledger";
import { inlineSql, runBackfill } from "../src/server/payments-backfill";
import { openPortalDb, carryOverPasswords } from "./portal-db";
import { issuePaymentLink, uploadReceipt } from "../src/server/payment-links";
import { receiptFile, receiptUploaded, seedVerificationForCookie, validAnswers } from "./onboarding-fixtures";

/*
 * Payments API (plan 0037) through the real route handlers with real sessions from the local D1: access, admin-only actions, the schedule, opening
 * entries with a new submission, the correction flow and the backfill. Every flow runs with the network blocked: nothing may call GHL.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", PASSWORD = "closer-test-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const TODAY = businessToday("Asia/Manila");

type Env = { DB: D1Database; PORTAL_FILES: R2Bucket };
async function scenario(run: (env: Env, calls: string[]) => Promise<void>) {
  const { proxy, database, files } = await openPortalDb(), calls: string[] = [];
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT], originalFetch = globalThis.fetch, originalError = console.error;
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  globalThis.fetch = (async (input: string | URL | Request) => { calls.push(String(input instanceof Request ? input.url : input)); return new Response("blocked", { status: 599 }); }) as typeof fetch;
  console.error = () => undefined;
  try { await run({ DB: database, PORTAL_FILES: files }, calls); assert.deepEqual(calls, [], "nothing called GHL or any other service"); }
  finally { globalThis.fetch = originalFetch; console.error = originalError; global[CONTEXT] = previous; await proxy.dispose(); }
}

async function signedIn(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)")
    .bind(id, id, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, {
    method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }),
  }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}

const params = (id: string, entryId?: string) => ({ params: Promise.resolve({ id, entryId: entryId ?? "" }) });
const read = (id: string, cookie = "", extra: Record<string, string> = {}) => readPayments(new Request(`${ORIGIN}/api/closers/players/${id}/payments`, { headers: { host: "portal.test", ...(cookie ? { cookie } : {}), ...extra } }), params(id));
const detailOf = async (id: string, cookie: string) => { const response = await read(id, cookie); assert.equal(response.status, 200); return await response.json() as PaymentsDetail; };
const postJson = (path: string, cookie: string, payload: unknown, extra: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, {
  method: "POST", headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json", ...(cookie ? { cookie } : {}), ...extra }, body: JSON.stringify(payload),
});
const add = (id: string, cookie: string, payload: Record<string, string>) => postPayment(postJson(`/api/closers/players/${id}/payments`, cookie, payload), params(id));
const verify = (id: string, entryId: string, cookie: string) => verifyRoute(postJson(`/api/closers/players/${id}/payments/${entryId}/verify`, cookie, {}), params(id, entryId));
const reverse = (id: string, entryId: string, cookie: string, payload: unknown = { reason: "Entered by mistake" }) => reverseRoute(postJson(`/api/closers/players/${id}/payments/${entryId}/reverse`, cookie, payload), params(id, entryId));
const editPrice = (id: string, cookie: string, payload: unknown, extra: Record<string, string> = {}) => priceRoute(postJson(`/api/closers/players/${id}/payments/price`, cookie, payload, extra), params(id));
const propose = (id: string, cookie: string, installments: { dueDate: string; amount: string }[]) => proposeRoute(postJson(`/api/closers/players/${id}/schedule`, cookie, { installments }), params(id));
const approve = (id: string, cookie: string, revision: number) => approveRoute(postJson(`/api/closers/players/${id}/schedule/approve`, cookie, { revision }), params(id));

/** A registration saved through the real onboarding route, as it is saved now: the form's amount is reported and verified (plan 0079). */
async function submitNew(database: D1Database, cookie: string, tag: string, patch: Partial<OnboardingAnswers> = {}, from?: string) {
  const form = new FormData();
  form.set("answers", JSON.stringify(validAnswers({ playerEmail: `${tag}@example.test`, currency: "USD", totalPrice: "1200", amountPaid: "500", paymentPlan: "full", ...patch })));
  if (from !== undefined) form.set("from", from);
  form.set("emailVerification", await seedVerificationForCookie(database, cookie, `${tag}@example.test`)); // plan 0106
  const probe = new Request(`${ORIGIN}/x`, { method: "POST", body: form }), bytes = new Uint8Array(await probe.arrayBuffer());
  const response = await submitOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, cookie, "content-type": probe.headers.get("content-type")!, "content-length": String(bytes.length) }, body: bytes }));
  const row = await database.prepare("SELECT id FROM onboarding_submissions WHERE player_email = ?").bind(`${tag}@example.test`).first<{ id: string }>();
  if (row) await receiptUploaded(database, row.id); // the player's upload (plan 0063): the registration is then pending, as the payment rules below expect
  return { status: response.status, id: row?.id ?? "", body: await response.clone().json() as { error?: string } };
}
/** A registration from before plan 0079: the same, without the form's automatic verification, so its opening payment is Provisional and an admin can verify it. The rules below are about those. */
async function submit(database: D1Database, cookie: string, tag: string, patch: Partial<OnboardingAnswers> = {}, from?: string) {
  const result = await submitNew(database, cookie, tag, patch, from);
  if (result.id) await database.prepare("DELETE FROM payments WHERE entry_key = ?").bind(`open-verified:${result.id}`).run();
  return result;
}
const check = async (database: D1Database) => assert.deepEqual((await database.prepare(LEDGER_CHECK_SQL).all()).results, [], "the ledger check query returns no rows");
const paymentId = async (id: string, cookie: string, index = 0) => (await detailOf(id, cookie)).entries.filter(row => row.kind === "payment")[index].entryId;

/** The player's upload through a real link (local run: no mail), on a registration that takes one. */
async function uploadByLink(database: D1Database, files: R2Bucket, id: string) {
  const { link } = await issuePaymentLink({ database, mailer: undefined, environment: "local", testRecipients: [], baseUrl: ORIGIN }, { submissionId: id, createdBy: "ann", to: "player@example.test", firstName: "Ana", paymentUrl: null });
  const token = link!.split("/pay/")[1], form = new FormData();
  form.set("receipt", receiptFile()); form.set("consent", "true");
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  const response = await uploadReceipt(new Request(`${ORIGIN}/api/pay/${token}`, { method: "POST", body, headers: { host: "portal.test", origin: ORIGIN, "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength) } }), { database, files }, token);
  assert.equal(response.status, 200, "the upload goes through");
}
const sendBack = (database: D1Database, id: string) => database.prepare("UPDATE onboarding_submissions SET status='changes_requested' WHERE id=?").bind(id).run();

test("plan 0079: the form's amount is reported and verified in one batch, with no Verify; Remaining falls by it; a Split second payment is unchanged; a closer needs an admin to reverse it", async () => {
  await scenario(async ({ DB: database, PORTAL_FILES: files }) => {
    const [ann, admin] = [await signedIn(database, "ann", "closer"), await signedIn(database, "ada", "admin")];
    const full = await submitNew(database, ann, "full", { paymentDate: "2026-10-01" }), lines = await loadLedger(database, full.id);
    assert.deepEqual(lines.map(line => [line.entryType, line.side, line.account, line.amountMinor]), [
      ["price", "debit", "receivable", 120000], ["price", "credit", "sales", 120000], ["payment_reported", "debit", "unverified_receipts", 50000], ["payment_reported", "credit", "receivable", 50000],
      ["payment_verified", "debit", "bank", 50000], ["payment_verified", "credit", "unverified_receipts", 50000],
    ]);
    assert.deepEqual([...new Set(lines.map(line => line.entryKey))], [`open-price:${full.id}`, `open-paid:${full.id}`, `open-verified:${full.id}`]);
    assert.equal(lines.at(-1)?.actorUserId, "system:onboarding-form", "no person verified it");
    assert.equal(lines.at(-1)?.paidOn, "2026-10-01");
    const detail = await detailOf(full.id, admin);
    assert.deepEqual([detail.summary.verifiedMinor, detail.summary.provisionalMinor, detail.summary.remainingMinor, detail.summary.unreportedMinor, detail.status], [50000, 0, 70000, 70000, "Partially Paid"]);
    assert.deepEqual(detail.entries.map(row => [row.kind, row.state, row.canVerify, row.source, row.enteredBy]), [["payment", "verified", false, "form", "ann"], ["verification", "verified", false, "form", "System"]]);
    assert.equal((await verify(full.id, detail.entries[0].entryId, admin)).status, 409, "nothing left to verify");
    assert.equal((await reverse(full.id, detail.entries[0].entryId, ann)).status, 403, "verified: an admin reverses it");
    assert.equal((await reverse(full.id, detail.entries[0].entryId, admin)).status, 200);
    assert.deepEqual([(await detailOf(full.id, admin)).summary.reportedMinor, (await detailOf(full.id, admin)).summary.remainingMinor], [0, 120000]);

    const split = await submitNew(database, ann, "split", { paymentPlan: "split", paymentDate: "2026-10-01" });
    assert.deepEqual((await loadInstallments(database, split.id)).map(row => [row.revision, row.dueDate, row.amountMinor, row.requiresApproval]), [[1, "2026-10-29", 70000, false]], "500 paid on 1200: 700, due in 28 days");
    await uploadByLink(database, files, split.id);
    assert.equal((await loadInstallments(database, split.id)).length, 1, "the upload leaves the schedule alone");
    const splitEntry = (await detailOf(split.id, admin)).entries.find(row => row.source === "link")!;
    assert.equal(splitEntry.amountMinor, 70000);
    assert.equal((await verify(split.id, splitEntry.entryId, admin)).status, 200);
    assert.deepEqual((await detailOf(split.id, admin)).schedule.items.map(item => item.covered), [true], "verified: the second payment is covered");
    const blank = await submitNew(database, ann, "blank", { amountPaid: "" });
    assert.deepEqual([...new Set((await loadLedger(database, blank.id)).map(line => line.entryType))], ["price"], "no amount, no payment");
    const above = await submitNew(database, ann, "above", { amountPaid: "1300" });
    assert.deepEqual([...new Set((await loadLedger(database, above.id)).map(line => line.entryType))], ["price"], "an amount above the price leaves out the report and its verification");
    await check(database);
  });
});

test("plan 0079: a correction reverses the form's verification and report; the new form amount is verified; an admin's verification and a verified link entry still block it", async () => {
  await scenario(async ({ DB: database, PORTAL_FILES: files }) => {
    const [ann, admin] = [await signedIn(database, "ann", "closer"), await signedIn(database, "ada", "admin")];
    const old = (await submitNew(database, ann, "c1", { paymentPlan: "split", paymentDate: "2026-10-01" })).id;
    assert.equal((await add(old, ann, { amount: "100", paidOn: "2026-10-05", note: "second" })).status, 200);
    await sendBack(database, old);
    const fixed = await submitNew(database, ann, "c2", { paymentPlan: "split", amountPaid: "450", totalPrice: "1300", paymentDate: "2026-10-02" }, old);
    assert.equal(fixed.status, 200, "a verified opening entry does not block Edit and resubmit");
    const stale = await loadLedger(database, old), oldFigures = summarize(stale);
    assert.deepEqual([oldFigures.priceMinor, oldFigures.reportedMinor, oldFigures.verifiedMinor], [0, 0, 0], "the replaced submission nets to zero");
    assert.equal(stale.filter(line => line.entryType === "reversal" && line.side === "debit").length, 4, "the verification, the report, the added payment and the price");
    const next = await detailOf(fixed.id, admin);
    assert.deepEqual([next.summary.priceMinor, next.summary.verifiedMinor, next.summary.provisionalMinor, next.summary.remainingMinor], [130000, 45000, 10000, 85000]);
    assert.deepEqual(next.entries.filter(row => row.kind === "payment").map(row => [row.amountMinor, row.state, row.note, row.canVerify]), [[45000, "verified", "", false], [10000, "provisional", "second", true]], "the added payment moved over, unverified");
    assert.deepEqual((await loadInstallments(database, fixed.id)).map(row => [row.dueDate, row.amountMinor]), [["2026-10-30", 85000]]);
    await check(database);

    // Blank on the correction: the old amount is gone and nothing replaces it.
    const blankOld = (await submitNew(database, ann, "b1")).id;
    await sendBack(database, blankOld);
    const blank = await submitNew(database, ann, "b2", { amountPaid: "" }, blankOld);
    assert.equal(blank.status, 200);
    assert.equal(summarize(await loadLedger(database, blank.id)).reportedMinor, 0);

    // An unverified link entry is reversed and not moved: the new registration reports its own balance when its own receipt comes.
    const linked = (await submitNew(database, ann, "l1")).id;
    await uploadByLink(database, files, linked);
    assert.equal(summarize(await loadLedger(database, linked)).provisionalMinor, 70000);
    await sendBack(database, linked);
    const relinked = await submitNew(database, ann, "l2", { totalPrice: "1000" }, linked);
    assert.equal(relinked.status, 200, "a lower price is no problem: the entry does not move");
    const oldLink = summarize(await loadLedger(database, linked));
    assert.deepEqual([oldLink.priceMinor, oldLink.reportedMinor], [0, 0]);
    const beforeUpload = await detailOf(relinked.id, admin);
    assert.deepEqual([beforeUpload.summary.provisionalMinor, beforeUpload.summary.verifiedMinor, beforeUpload.entries.filter(row => row.source === "link").length], [0, 50000, 0]);
    await uploadByLink(database, files, relinked.id);
    const afterUpload = await detailOf(relinked.id, admin);
    assert.deepEqual([afterUpload.summary.provisionalMinor, afterUpload.summary.verifiedMinor, afterUpload.summary.remainingMinor], [50000, 50000, 50000], "the corrected balance, once");
    await check(database);

    // A verified link entry keeps blocking.
    const paid = (await submitNew(database, ann, "v1")).id;
    await uploadByLink(database, files, paid);
    const entry = (await detailOf(paid, admin)).entries.find(row => row.source === "link")!;
    assert.equal(entry.enteredBy, "Player");
    assert.equal((await verify(paid, entry.entryId, admin)).status, 200);
    await sendBack(database, paid);
    const refused = await submitNew(database, ann, "v2", {}, paid);
    assert.equal(refused.status, 409); assert.match(refused.body.error ?? "", /verified/);
    assert.equal(refused.id, "", "nothing stored");
    assert.equal(summarize(await loadLedger(database, paid)).verifiedMinor, 120000, "nothing reversed");
    await check(database);
  });
});

test("a registration from before plan 0079 keeps its Provisional opening entry and Verify, and posts the price and payment as they were; Split also gets its second payment 28 days later", async () => {
  await scenario(async ({ DB: database }) => {
    const ann = await signedIn(database, "ann", "closer");
    const full = await submit(database, ann, "full", { paymentDate: "2026-10-01" });
    assert.equal(full.status, 200);
    const lines = await loadLedger(database, full.id);
    assert.deepEqual(lines.map(line => [line.entryType, line.side, line.account, line.amountMinor]), [
      ["price", "debit", "receivable", 120000], ["price", "credit", "sales", 120000], ["payment_reported", "debit", "unverified_receipts", 50000], ["payment_reported", "credit", "receivable", 50000],
    ]);
    assert.deepEqual(lines.filter(line => line.entryType === "payment_reported").map(line => [line.paidOn, line.actorUserId]), [["2026-10-01", "ann"], ["2026-10-01", "ann"]]);
    assert.deepEqual(lines.map(line => line.entryKey).filter(Boolean).sort(), [`open-paid:${full.id}`, `open-paid:${full.id}`, `open-price:${full.id}`, `open-price:${full.id}`]);
    const detail = await detailOf(full.id, ann);
    assert.deepEqual([detail.summary.priceMinor, detail.summary.verifiedMinor, detail.summary.provisionalMinor, detail.summary.remainingMinor, detail.status], [120000, 0, 50000, 120000, "Unverified"]);
    assert.deepEqual(detail.entries.map(row => [row.kind, row.state, row.enteredBy]), [["payment", "provisional", "ann"]]);
    assert.equal(detail.schedule.items.length, 0, "Full has no schedule");

    const split = await submit(database, ann, "split", { paymentPlan: "split", paymentDate: "2026-01-31" });
    assert.deepEqual((await loadInstallments(database, split.id)).map(row => [row.revision, row.seq, row.dueDate, row.amountMinor, row.requiresApproval]), [[1, 1, "2026-02-28", 70000, false]], "price minus the first payment, due 28 days after it");
    assert.equal((await detailOf(split.id, ann)).status, "Overdue", "the second payment is long past due and nothing is verified");

    const none = await submit(database, ann, "none", { currency: "", totalPrice: "", amountPaid: "" });
    assert.equal(none.status, 200); assert.equal((await loadLedger(database, none.id)).length, 0, "no price, no entries");
    const priceOnly = await submit(database, ann, "priceonly", { amountPaid: "" });
    assert.deepEqual((await loadLedger(database, priceOnly.id)).map(line => line.entryType), ["price", "price"]);
    const over = await submit(database, ann, "over", { amountPaid: "1500" });
    assert.equal(over.status, 200, "the submission is stored even when the amount does not fit");
    assert.deepEqual((await loadLedger(database, over.id)).map(line => line.entryType), ["price", "price"], "an amount above the price is left out of the ledger");
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM onboarding_submissions").first<{ n: number }>())?.n, 5);
    await check(database);
  });
});

test("closers reach only their own players; staff, signed-out, cross-site and default-password callers are refused", async () => {
  await scenario(async ({ DB: database }) => {
    const [ann, bob, admin, staff] = [await signedIn(database, "ann", "closer"), await signedIn(database, "bob", "closer"), await signedIn(database, "ada", "admin"), await signedIn(database, "sam", "staff")];
    const a = (await submit(database, ann, "a1")).id, b = (await submit(database, bob, "b1")).id;
    assert.equal((await read(a, ann)).status, 200);
    assert.equal((await read(b, ann)).status, 404, "another closer's player looks like a missing one");
    assert.equal((await read("nope", ann)).status, 404);
    assert.equal((await read("..%2Fx", ann)).status, 404);
    assert.equal((await read(b, admin)).status, 200, "an admin may open any");
    assert.equal((await read(a, staff)).status, 403);
    assert.equal((await read(a)).status, 401);
    assert.equal((await read(a, ann, { "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await add(b, ann, { amount: "10", paidOn: TODAY })).status, 404, "a closer cannot post on another's player");
    assert.equal((await add(a, staff, { amount: "10", paidOn: TODAY })).status, 403);
    assert.equal((await add(a, "", { amount: "10", paidOn: TODAY })).status, 401);
    assert.equal((await postPayment(postJson(`/api/closers/players/${a}/payments`, ann, { amount: "10", paidOn: TODAY }, { origin: "https://evil.test" }), params(a))).status, 403, "cross-origin write");
    assert.equal((await verify(b, "x", ann)).status, 403);
    await database.prepare("UPDATE account SET must_change_password=1 WHERE id='ann'").run();
    assert.equal((await read(a, ann)).status, 403, "a closer on the default password is refused");
    assert.equal((await add(a, ann, { amount: "10", paidOn: TODAY })).status, 403);
    // Nothing above wrote to the ledger.
    assert.equal((await loadLedger(database, a)).length, 4); assert.equal((await loadLedger(database, b)).length, 4);
  });
});

test("rate limit: the 601st request in an hour is a 429, shared with the dashboard's bucket", async () => {
  await scenario(async ({ DB: database }) => {
    const ann = await signedIn(database, "ann", "closer"), id = (await submit(database, ann, "a1")).id, now = Date.now();
    const deps = { database, now: () => now, session: async () => ({ id: "ann", email: "ann@example.test", name: "ann", role: "closer", status: "active", mustChangePassword: false }) };
    const request = () => new Request(`${ORIGIN}/api/closers/players/${id}/payments`, { headers: { host: "portal.test" } });
    for (let n = 0; n < 600; n++) assert.ok(await withinRateLimit(database, "ann", now, "closers", 600));
    assert.equal((await listPayments(request(), deps, id)).status, 429);
  });
});

test("a closer adds payments to their own player: unverified, capped by the price, in its currency, not dated in the future", async () => {
  await scenario(async ({ DB: database }) => {
    const ann = await signedIn(database, "ann", "closer"), id = (await submit(database, ann, "a1")).id;
    const body = async (response: Response) => (await response.json() as { error?: string }).error ?? "";
    assert.match(await body(await add(id, ann, { amount: "700.01", paidOn: TODAY })), /at most USD 700/, "one cent over what is left");
    assert.equal((await add(id, ann, { amount: "100", paidOn: TODAY, currency: "EUR" })).status, 400, "wrong currency");
    assert.match(await body(await add(id, ann, { amount: "100", paidOn: addDays(TODAY, 1) })), /future/);
    assert.equal((await add(id, ann, { amount: "100", paidOn: "2026-02-30" })).status, 400);
    assert.equal((await add(id, ann, { amount: "0", paidOn: TODAY })).status, 400);
    assert.equal((await add(id, ann, { amount: "12.345", paidOn: TODAY })).status, 400);
    assert.equal((await add(id, ann, { amount: "100", paidOn: TODAY, method: "cash" })).status, 400, "a payment method is no longer accepted (plan 0067)");
    assert.equal((await add(id, ann, { amount: "100", paidOn: TODAY, extra: "x" })).status, 400, "unknown fields are refused");
    assert.equal((await loadLedger(database, id)).length, 4, "every refusal wrote nothing");

    const ok = await add(id, ann, { amount: "100.50", paidOn: TODAY, note: "Ref 123", currency: "USD" });
    assert.equal(ok.status, 200);
    let detail = await detailOf(id, ann);
    assert.deepEqual([detail.summary.provisionalMinor, detail.summary.verifiedMinor, detail.summary.remainingMinor, detail.can.maxMinor, detail.can.add], [60050, 0, 120000, 59950, "yes"], "reported money leaves the remaining balance alone");
    assert.deepEqual(detail.entries[1], { ...detail.entries[1], kind: "payment", amountMinor: 10050, paidOn: TODAY, note: "Ref 123", state: "provisional", enteredBy: "ann", canVerify: false, canReverse: true });
    assert.equal((await add(id, ann, { amount: "599.50", paidOn: TODAY })).status, 200, "exactly the rest");
    detail = await detailOf(id, ann);
    assert.equal(detail.can.add, "covered", "reported payments cover the price: the button is disabled");
    assert.equal((await add(id, ann, { amount: "0.01", paidOn: TODAY })).status, 400);
    // Not for a rejected or replaced registration.
    await database.prepare("UPDATE onboarding_submissions SET status='rejected' WHERE id=?").bind(id).run();
    assert.equal((await add(id, ann, { amount: "1", paidOn: TODAY })).status, 409);
    assert.equal((await detailOf(id, ann)).can.add, "no");
    await check(database);
  });
});

test("only an admin verifies; a closer is refused before anything is looked up; a payment is verified once; verified payments change the figures", async () => {
  await scenario(async ({ DB: database }) => {
    const [ann, admin, admin2] = [await signedIn(database, "ann", "closer"), await signedIn(database, "ada", "admin"), await signedIn(database, "bea", "admin")];
    const id = (await submit(database, ann, "a1")).id, payment = await paymentId(id, ann);
    assert.equal((await verify(id, payment, ann)).status, 403, "a closer cannot verify their own entry");
    assert.equal((await verify(id, "00000000-0000-0000-0000-000000000000", ann)).status, 403, "refused before the entry is looked up");
    assert.equal((await verify("someone-elses", payment, ann)).status, 403);
    assert.equal((await verify(id, payment, "")).status, 401);
    assert.equal((await verify(id, "no-such-entry", admin)).status, 404);
    assert.equal((await verify(id, "bad id!", admin)).status, 404);
    assert.equal((await verify(id, payment, admin)).status, 200);
    assert.equal((await verify(id, payment, admin2)).status, 409, "a second verification, by anyone");
    const detail = await detailOf(id, ann);
    assert.deepEqual([detail.summary.verifiedMinor, detail.summary.provisionalMinor, detail.summary.remainingMinor, detail.status], [50000, 0, 70000, "Partially Paid"], "the figures come from the ledger");
    assert.deepEqual(detail.entries.map(row => [row.kind, row.state, row.enteredBy]), [["payment", "verified", "ann"], ["verification", "verified", "ada"]]);
    assert.equal(detail.entries[0].canReverse, false, "a closer cannot reverse a verified payment");
    assert.equal((await reverse(id, payment, ann)).status, 403);
    assert.equal((await detailOf(id, admin)).entries[0].canReverse, true);

    // Pay the rest, verify it as the admin who entered it (allowed), and the registration is Fully Paid.
    assert.equal((await add(id, admin, { amount: "700", paidOn: TODAY })).status, 200);
    const second = await paymentId(id, admin, 1);
    assert.equal((await verify(id, second, admin)).status, 200);
    const done = await detailOf(id, admin);
    assert.deepEqual([done.status, done.summary.remainingMinor, done.can.add], ["Fully Paid", 0, "no"]);
    await check(database);
  });
});

test("reversals: a closer removes their own unverified payment with a reason; an admin reverses a verified one with its verification; once only", async () => {
  await scenario(async ({ DB: database }) => {
    const [ann, bob, admin] = [await signedIn(database, "ann", "closer"), await signedIn(database, "bob", "closer"), await signedIn(database, "ada", "admin")];
    const id = (await submit(database, ann, "a1")).id, first = await paymentId(id, ann);
    assert.equal((await reverse(id, first, ann, {})).status, 400, "a reason is required");
    assert.equal((await reverse(id, first, ann, { reason: "   " })).status, 400);
    assert.equal((await reverse(id, first, bob)).status, 404, "another closer cannot reach it");
    assert.equal((await reverse(id, first, ann)).status, 200);
    let detail = await detailOf(id, ann);
    assert.deepEqual([detail.summary.provisionalMinor, detail.summary.reportedMinor, detail.can.maxMinor], [0, 0, 120000]);
    assert.deepEqual(detail.entries.map(row => [row.kind, row.state]), [["payment", "reversed"], ["reversal", "reversed"]]);
    assert.equal(detail.entries[1].note, "Entered by mistake");
    assert.equal((await reverse(id, first, ann)).status, 409, "reversed once");
    assert.equal((await reverse(id, first, admin)).status, 409);
    assert.equal((await verify(id, first, admin)).status, 409, "a removed payment cannot be verified");

    assert.equal((await add(id, ann, { amount: "300", paidOn: TODAY })).status, 200);
    const second = await paymentId(id, ann, 1);
    assert.equal((await verify(id, second, admin)).status, 200);
    assert.equal((await reverse(id, second, ann)).status, 403);
    assert.equal((await reverse(id, second, admin, { reason: "Chargeback" })).status, 200);
    detail = await detailOf(id, admin);
    assert.deepEqual([detail.summary.verifiedMinor, detail.summary.provisionalMinor, detail.summary.remainingMinor], [0, 0, 120000], "the verification and the report were reversed together");
    assert.equal((await reverse(id, second, admin)).status, 409);
    assert.equal((await verify(id, second, admin)).status, 409);
    await check(database);
    const lines = await loadLedger(database, id);
    assert.equal(lines.length, 14, "seven entries: price, first payment and its reversal, second payment, its verification and the two reversals");
  });
});

test("a Custom schedule has no effect until an admin approves it; a newer revision waits; the sum cannot exceed the price", async () => {
  await scenario(async ({ DB: database }) => {
    const [ann, bob, admin] = [await signedIn(database, "ann", "closer"), await signedIn(database, "bob", "closer"), await signedIn(database, "ada", "admin")];
    const id = (await submit(database, ann, "c1", { paymentPlan: "custom", amountPaid: "400" })).id, full = (await submit(database, ann, "f1")).id;
    const past = addDays(TODAY, -3), future = addDays(TODAY, 30);
    assert.equal((await propose(full, ann, [{ dueDate: future, amount: "100" }])).status, 409, "only a Custom plan has a hand-made schedule");
    assert.equal((await propose(id, bob, [{ dueDate: future, amount: "100" }])).status, 404);
    assert.equal((await propose(id, ann, [])).status, 400);
    assert.equal((await propose(id, ann, [{ dueDate: future, amount: "1200.01" }])).status, 400, "more than the price");
    assert.equal((await propose(id, ann, [{ dueDate: "2026-02-30", amount: "5" }])).status, 400);

    assert.equal((await propose(id, ann, [{ dueDate: past, amount: "500" }, { dueDate: future, amount: "300" }])).status, 200);
    let detail = await detailOf(id, ann);
    assert.deepEqual([detail.schedule.items.length, detail.schedule.pending?.revision, detail.status, detail.nextDue, detail.can.approve], [0, 1, "Unverified", null, false], "pending: no effect, never overdue");
    assert.equal((await detailOf(id, admin)).can.approve, true);
    assert.equal((await approve(id, ann, 1)).status, 403, "a closer cannot approve");
    assert.equal((await approve(id, admin, 2)).status, 409, "no such revision");
    assert.equal((await approve(id, admin, 1)).status, 200);
    assert.equal((await approve(id, admin, 1)).status, 409, "approved once");
    detail = await detailOf(id, ann);
    assert.deepEqual(detail.schedule.items.map(item => [item.dueDate, item.amountMinor, item.covered, item.overdue]), [[past, 50000, false, true], [future, 30000, false, false]]);
    assert.equal(detail.schedule.upfrontMinor, 40000);
    assert.equal(detail.status, "Overdue"); assert.equal(detail.nextDue?.dueDate, past);

    // A newer proposal does not replace the approved one until it is approved.
    assert.equal((await propose(id, ann, [{ dueDate: future, amount: "800" }])).status, 200);
    detail = await detailOf(id, ann);
    assert.deepEqual([detail.schedule.items.length, detail.schedule.pending?.revision, detail.status], [2, 2, "Overdue"]);
    assert.equal((await approve(id, admin, 1)).status, 409, "an older revision cannot be approved over a newer one");
    assert.equal((await approve(id, admin, 2)).status, 200);
    detail = await detailOf(id, ann);
    assert.deepEqual([detail.schedule.items.length, detail.status, detail.schedule.pending], [1, "Unverified", null], "the approved revision now stands; the 800 due later is not overdue");
    await check(database);
  });
});

test("Split: reversing the first payment before verification moves the second payment to the new first payment", async () => {
  await scenario(async ({ DB: database }) => {
    const ann = await signedIn(database, "ann", "closer"), id = (await submit(database, ann, "s1", { paymentPlan: "split", paymentDate: "2026-10-01" })).id;
    assert.deepEqual((await loadInstallments(database, id)).map(row => [row.revision, row.dueDate, row.amountMinor]), [[1, "2026-10-29", 70000]]);
    assert.equal((await add(id, ann, { amount: "100", paidOn: "2026-10-02" })).status, 200);
    assert.equal((await loadInstallments(database, id)).length, 1, "a later payment leaves the schedule alone");
    assert.equal((await reverse(id, await paymentId(id, ann, 0), ann)).status, 200);
    assert.deepEqual((await loadInstallments(database, id)).filter(row => row.revision === 2).map(row => [row.dueDate, row.amountMinor, row.requiresApproval]), [["2026-10-30", 110000, false]], "recalculated from the new first payment (2026-10-02, 100)");
    const detail = await detailOf(id, ann);
    assert.deepEqual(detail.schedule.items.map(item => [item.dueDate, item.amountMinor]), [["2026-10-30", 110000]]);
    await check(database);
  });
});

test("a correction moves the replaced submission's unverified payments to the new one; with a verified payment it is refused and stores nothing", async () => {
  await scenario(async ({ DB: database }) => {
    const [ann, admin] = [await signedIn(database, "ann", "closer"), await signedIn(database, "ada", "admin")];
    const old = (await submit(database, ann, "c1")).id;
    assert.equal((await add(old, ann, { amount: "100", paidOn: "2026-10-05", note: "second" })).status, 200);
    await database.prepare("UPDATE onboarding_submissions SET status='changes_requested' WHERE id=?").bind(old).run();
    const fixed = await submit(database, ann, "c2", { amountPaid: "450", totalPrice: "1300" }, old);
    assert.equal(fixed.status, 200);
    const next = await detailOf(fixed.id, ann);
    assert.deepEqual([next.summary.priceMinor, next.summary.provisionalMinor, next.summary.verifiedMinor], [130000, 55000, 0], "the form's 450 replaces the old opening payment; the added 100 moved over");
    assert.deepEqual(next.entries.map(row => [row.kind, row.amountMinor, row.state, row.note]).filter(row => row[0] === "payment"), [["payment", 45000, "provisional", ""], ["payment", 10000, "provisional", "second"]]);
    const stale = await loadLedger(database, old);
    assert.deepEqual([...new Set(stale.map(line => line.entryType))].sort(), ["payment_reported", "price", "reversal"]);
    const oldSummary = (await listPayments(new Request(`${ORIGIN}/api/closers/players/${old}/payments`, { headers: { host: "portal.test" } }), { database, session: async () => ({ id: "ada", email: "a", name: "a", role: "admin", status: "active", mustChangePassword: false }) }, old).then(response => response.json())) as PaymentsDetail;
    assert.deepEqual([oldSummary.summary.priceMinor, oldSummary.summary.reportedMinor, oldSummary.can.add], [0, 0, "no"], "the replaced submission nets to zero");
    await check(database);

    // With a verified payment the old submission cannot be corrected here.
    const second = (await submit(database, ann, "d1")).id;
    assert.equal((await verify(second, await paymentId(second, admin), admin)).status, 200);
    await database.prepare("UPDATE onboarding_submissions SET status='changes_requested' WHERE id=?").bind(second).run();
    const before = (await database.prepare("SELECT COUNT(*) n FROM onboarding_submissions").first<{ n: number }>())!.n;
    const refused = await submit(database, ann, "d2", {}, second);
    assert.equal(refused.status, 409); assert.match(refused.body.error ?? "", /verified/);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM onboarding_submissions").first<{ n: number }>())!.n, before, "nothing was stored");
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM payments WHERE entry_type='reversal'").first<{ n: number }>())!.n, 6, "and nothing was reversed (only the first correction's three reversals, two lines each)");

    // Added payments in another currency cannot follow a currency change.
    const third = (await submit(database, ann, "e1")).id;
    await add(third, ann, { amount: "50", paidOn: TODAY });
    await database.prepare("UPDATE onboarding_submissions SET status='changes_requested' WHERE id=?").bind(third).run();
    assert.equal((await submit(database, ann, "e2", { currency: "EUR" }, third)).status, 409);
    assert.equal((await submit(database, ann, "e3", {}, third)).status, 200);
    await check(database);
  });
});

test("the backfill is a dry run unless asked, posts unverified payments once, lists what it skips, and never calls GHL", async () => {
  await scenario(async ({ DB: database }) => {
    const row = async (id: string, patch: Partial<OnboardingAnswers>, at = "2026-10-01T09:00:00.000Z", extra = "") => {
      await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,ghl_contact_id,submitted_by_user_id) VALUES (?,?,?,?,?,?,?,?,?,?)")
        .bind(id, at, at, at, `${id}@example.test`, JSON.stringify(validAnswers({ playerEmail: `${id}@example.test`, ...patch })), "[]", extra || "pending_review", extra === "approved" ? "contact-1" : null, "ann").run();
    };
    await row("paid", { currency: "USD", totalPrice: "1200", amountPaid: "500", paymentDate: "2026-09-30", paymentNotes: "ref" });
    await row("split", { currency: "EUR", totalPrice: "900", amountPaid: "300", paymentPlan: "split", paymentDate: "2026-01-31" });
    await row("unpaid", { currency: "USD", totalPrice: "700" });
    await row("nodate", { currency: "USD", totalPrice: "700", amountPaid: "100" });
    await row("approved", { currency: "USD", totalPrice: "700", amountPaid: "700" }, "2026-10-02T09:00:00.000Z", "approved");
    await row("over", { currency: "USD", totalPrice: "700", amountPaid: "900" });
    await row("nocurrency", { totalPrice: "700", amountPaid: "100" });
    await row("old", { currency: "USD", totalPrice: "700", amountPaid: "100" });
    await row("new", { currency: "USD", totalPrice: "700", amountPaid: "100" });
    await database.prepare("UPDATE onboarding_submissions SET resubmitted_from='old' WHERE id='new'").run();

    const dry = await runBackfill(database, { write: false });
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM payments").first<{ n: number }>())!.n, 0, "a dry run writes nothing");
    assert.deepEqual([dry.total, dry.replaced, dry.posted, dry.skipped.length], [9, 1, 6, 2]);
    assert.deepEqual(dry.skipped.map(item => item.id).sort(), ["nocurrency", "over"]);
    assert.deepEqual(dry.dueDates, [{ id: "split", plan: "split", currency: "EUR", paidOn: "2026-01-31", dueDate: "2026-02-28", amountMinor: 60000 }], "the dry run prints the due date for review");

    const wet = await runBackfill(database, { write: true });
    assert.deepEqual([wet.posted, wet.skipped.length, wet.unbalanced], [6, 2, []]);
    const lines = (await database.prepare("SELECT * FROM payments").all<Record<string, string | number | null>>()).results;
    assert.equal(lines.length, 2 * (6 + 5), "six prices and five reported payments");
    assert.ok(lines.every(line => line.actor_user_id === "system:backfill"), "all backfilled by the script");
    assert.ok(!lines.some(line => line.entry_type === "payment_verified"), "every backfilled payment stays unverified");
    assert.deepEqual(lines.filter(line => line.submission_id === "paid" && line.entry_type === "payment_reported").map(line => [line.paid_on, line.note, line.created_at]), [["2026-09-30", "ref", "2026-10-01T09:00:00.000Z"], ["2026-09-30", "ref", "2026-10-01T09:00:00.000Z"]]);
    assert.equal(lines.find(line => line.submission_id === "nodate" && line.entry_type === "payment_reported")?.paid_on, "2026-10-01", "no payment date: the submission date");
    assert.equal(lines.find(line => line.submission_id === "approved")?.ghl_contact_id, "contact-1");
    assert.deepEqual((await loadInstallments(database, "split")).map(item => [item.dueDate, item.amountMinor, item.requiresApproval]), [["2026-02-28", 60000, false]]);
    assert.equal(lines.some(line => line.submission_id === "old"), false, "the replaced submission is left out");

    const again = await runBackfill(database, { write: true });
    assert.deepEqual([again.posted, again.already, again.skipped.length], [0, 6, 2], "a second run changes nothing");
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM payments").first<{ n: number }>())!.n, 22);
    assert.equal((await loadInstallments(database, "split")).length, 1);
    await check(database);
  });
});

test("inlineSql writes bound values into SQL text and refuses a mismatch; quoted question marks stay", () => {
  assert.equal(inlineSql("SELECT ? , ?, '?' , ?", [1, "it's", null]), "SELECT 1 , 'it''s', '?' , NULL");
  assert.throws(() => inlineSql("SELECT ?", []));
  assert.throws(() => inlineSql("SELECT 1", [1]));
  assert.throws(() => inlineSql("SELECT ?", [{}]));
});

test("source scan: nothing in src/ updates or deletes a payments row, and only the ledger writer inserts into it", async () => {
  const files: string[] = [];
  const walk = async (directory: string) => { for (const entry of await readdir(directory, { withFileTypes: true })) { const path = join(directory, entry.name); if (entry.isDirectory()) await walk(path); else if (/\.(ts|tsx)$/.test(entry.name)) files.push(path); } };
  await walk(resolve("src"));
  assert.ok(files.length > 50);
  for (const file of files) {
    const text = await readFile(file, "utf8");
    assert.doesNotMatch(text, /UPDATE\s+payments\b/i, `${file} updates payments`);
    assert.doesNotMatch(text, /DELETE\s+FROM\s+payments\b/i, `${file} deletes from payments`);
    if (!file.endsWith("payments-ledger.ts")) {
      assert.doesNotMatch(text, /INSERT\s+(OR\s+\w+\s+)?INTO\s+payments\b/i, `${file} inserts into payments`);
      assert.doesNotMatch(text, /UPDATE\s+payment_installments\b/i, `${file} updates installments`);
    }
  }
  const ledger = await readFile(resolve("src/server/payments-ledger.ts"), "utf8");
  assert.equal((ledger.match(/UPDATE\s+payment_installments/gi) ?? []).length, 1, "the one update stamps the approval");
  assert.match(ledger, /UPDATE payment_installments SET approved_at = \?, approved_by_user_id = \?[^`]*approved_at IS NULL/);
});

const errorOf = async (response: Response) => (await response.json() as { error?: string }).error ?? "";
const priceLines = async (database: D1Database, id: string) => (await loadLedger(database, id)).filter(line => ["price", "reversal"].includes(line.entryType)).length;

test("Edit price is admin only: a closer, even on their own player, staff, signed-out and cross-origin callers are refused before anything is looked up or written", async () => {
  await scenario(async ({ DB: database }) => {
    const [ann, bob, admin, staff] = [await signedIn(database, "ann", "closer"), await signedIn(database, "bob", "closer"), await signedIn(database, "ada", "admin"), await signedIn(database, "sam", "staff")];
    const id = (await submit(database, ann, "a1")).id, payload = { amount: "1500", reason: "Upgrade" };
    assert.equal((await editPrice(id, ann, payload)).status, 403, "the registering closer");
    assert.equal((await editPrice(id, bob, payload)).status, 403, "another closer, same answer");
    assert.equal((await editPrice("nope", ann, payload)).status, 403, "refused before the id is looked up");
    assert.equal((await editPrice(id, staff, payload)).status, 403);
    assert.equal((await editPrice(id, "", payload)).status, 401);
    assert.equal((await editPrice(id, admin, payload, { origin: "https://evil.test" })).status, 403, "cross-origin write");
    assert.equal((await editPrice("..%2Fx", admin, payload)).status, 404);
    assert.equal((await editPrice("missing", admin, payload)).status, 404);
    assert.equal(await priceLines(database, id), 2, "nothing was written");
    assert.equal((await detailOf(id, ann)).can.editPrice, false, "a closer is not offered the button");
    assert.equal((await detailOf(id, admin)).can.editPrice, true);
    await database.prepare("UPDATE account SET must_change_password=1 WHERE id='ada'").run();
    assert.equal((await editPrice(id, admin, payload)).status, 403, "an admin on the default password");
    await check(database);
  });
});

test("Edit price checks the amount and the reason (400), the status (409) and the reported payments; every refusal writes nothing", async () => {
  await scenario(async ({ DB: database }) => {
    const [ann, admin] = [await signedIn(database, "ann", "closer"), await signedIn(database, "ada", "admin")];
    const id = (await submit(database, ann, "a1")).id, before = (await loadLedger(database, id)).length;
    const refused = async (payload: unknown, status: number, message?: RegExp) => {
      const response = await editPrice(id, admin, payload);
      assert.equal(response.status, status, JSON.stringify(payload));
      if (message) assert.match(await errorOf(response), message);
    };
    await refused({ amount: "1500" }, 400);
    await refused({ amount: "1500", reason: "   " }, 400, /Give a reason/);
    await refused({ reason: "x" }, 400);
    await refused({ amount: "", reason: "x" }, 400);
    await refused({ amount: "abc", reason: "x" }, 400, /number above zero/);
    await refused({ amount: "0", reason: "x" }, 400);
    await refused({ amount: "-5", reason: "x" }, 400);
    await refused({ amount: "1500.555", reason: "x" }, 400, /two decimals/);
    await refused({ amount: "1500", reason: "x", currency: "EUR" }, 400);
    await refused({ amount: "1200", reason: "same" }, 400, /already USD 1,200/);
    await refused({ amount: "1,200.00", reason: "same, typed differently" }, 400, /already USD 1,200/);
    await refused({ amount: "499.99", reason: "below the USD 500 reported" }, 400, /below the payments already reported \(USD 500\)/);
    await refused({ amount: "1500", reason: "x".repeat(1001) }, 400);
    assert.equal((await loadLedger(database, id)).length, before, "no refusal wrote anything");
    // Verified money counts as reported too, and so does money reported later.
    assert.equal((await verify(id, await paymentId(id, admin), admin)).status, 200);
    assert.equal((await add(id, ann, { amount: "250", paidOn: TODAY })).status, 200);
    await refused({ amount: "749.99", reason: "x" }, 400);
    await refused({ amount: "750", reason: "exactly the reported total" }, 200);
    assert.deepEqual((await detailOf(id, admin)).summary, { ...(await detailOf(id, admin)).summary, priceMinor: 75000, reportedMinor: 75000, verifiedMinor: 50000, provisionalMinor: 25000, remainingMinor: 25000, unreportedMinor: 0, currency: "USD" });

    // Status: only before the decision.
    const states: [string, number][] = [["approved", 409], ["rejected", 409], ["changes_requested", 200], ["pending_review", 200]];
    const other = (await submit(database, ann, "b1")).id;
    for (const [index, [status, expected]] of states.entries()) {
      await database.prepare("UPDATE onboarding_submissions SET status=?, ghl_contact_id=? WHERE id=?").bind(status, status === "approved" ? "contact-1" : null, other).run();
      const response = await editPrice(other, admin, { amount: String(1300 + index), reason: `as ${status}` });
      assert.equal(response.status, expected, status);
      if (expected === 409) assert.match(await errorOf(response), /pending or has changes requested/);
    }
    // A submission replaced by a correction is closed to edits too.
    const old = (await submit(database, ann, "c1")).id;
    await database.prepare("UPDATE onboarding_submissions SET status='changes_requested' WHERE id=?").bind(old).run();
    assert.equal((await submit(database, ann, "c2", {}, old)).status, 200);
    assert.equal((await editPrice(old, admin, { amount: "1700", reason: "x" })).status, 409);
    const none = (await submit(database, ann, "d1", { currency: "", totalPrice: "", amountPaid: "" })).id;
    assert.equal((await editPrice(none, admin, { amount: "1700", reason: "x" })).status, 409, "no price entry to correct");
    await check(database);
  });
});

test("an admin's price edit: reversal + new price in one batch, history says Price corrected with admin and reason, the closer sees both, a second edit reverses the first, currency stays", async () => {
  await scenario(async ({ DB: database }) => {
    const [ann, admin, admin2] = [await signedIn(database, "ann", "closer"), await signedIn(database, "ada", "admin"), await signedIn(database, "bea", "admin")];
    const id = (await submit(database, ann, "a1", { currency: "EUR" })).id;
    const first = await editPrice(id, admin, { amount: " 1,500.50 ", reason: " Upgraded to the full program " });
    assert.equal(first.status, 200);
    const returned = await first.json() as PaymentsDetail;
    assert.deepEqual([returned.summary.priceMinor, returned.currency, returned.can.maxMinor, returned.can.editPrice], [150050, "EUR", 100050, true], "the response is the new payments detail");
    const lines = await loadLedger(database, id);
    assert.deepEqual(lines.filter(line => line.entryKey?.startsWith("price-edit:")).map(line => [line.entryType, line.side, line.account, line.amountMinor, line.currency, line.actorUserId]), [["price", "debit", "receivable", 150050, "EUR", "ada"], ["price", "credit", "sales", 150050, "EUR", "ada"]]);
    const reversal = lines.filter(line => line.entryType === "reversal");
    assert.deepEqual(reversal.map(line => [line.side, line.account, line.amountMinor, line.note, line.actorUserId]), [["debit", "sales", 120000, "Upgraded to the full program", "ada"], ["credit", "receivable", 120000, "Upgraded to the full program", "ada"]]);
    assert.ok(lines.some(line => line.entryKey === `open-price:${id}`), "the opening key stays on the first price entry");
    await check(database);

    for (const cookie of [ann, admin]) {
      const detail = await detailOf(id, cookie);
      const change = detail.entries.find(row => row.kind === "price_change")!;
      assert.deepEqual([change.previousMinor, change.amountMinor, change.note, change.enteredBy, change.canVerify, change.canReverse], [120000, 150050, "Upgraded to the full program", "ada", false, false]);
      assert.equal(detail.summary.priceMinor, 150050);
    }
    assert.equal((await detailOf(id, ann)).can.editPrice, false);

    // A second edit, by another admin, reverses the first edit's price entry (not the opening one again).
    assert.equal((await editPrice(id, admin2, { amount: "900", reason: "Discount agreed" })).status, 200);
    const detail = await detailOf(id, admin);
    assert.deepEqual(detail.entries.filter(row => row.kind === "price_change").map(row => [row.previousMinor, row.amountMinor, row.enteredBy]), [[120000, 150050, "ada"], [150050, 90000, "bea"]]);
    assert.deepEqual([detail.summary.priceMinor, detail.summary.reportedMinor, detail.can.maxMinor, detail.currency], [90000, 50000, 40000, "EUR"]);
    const reversed = (await loadLedger(database, id)).filter(line => line.entryType === "reversal" && line.side === "debit").map(line => line.amountMinor);
    assert.deepEqual(reversed, [120000, 150050]);
    await check(database);

    // Payments follow the new price: the new room is 400, and a payment above it is refused.
    assert.equal((await add(id, ann, { amount: "400.01", paidOn: TODAY })).status, 400);
    assert.equal((await add(id, ann, { amount: "400", paidOn: TODAY })).status, 200);
  });
});

test("a double click on Save price changes the price once: the second request is refused and the ledger holds one edit", async () => {
  await scenario(async ({ DB: database }) => {
    const [ann, admin] = [await signedIn(database, "ann", "closer"), await signedIn(database, "ada", "admin")];
    const id = (await submit(database, ann, "a1")).id, payload = { amount: "1500", reason: "Upgrade" };
    const statuses = (await Promise.all([editPrice(id, admin, payload), editPrice(id, admin, payload)])).map(response => response.status).sort();
    assert.equal(statuses[0], 200); assert.ok([400, 409].includes(statuses[1]), `the second click is refused (${statuses[1]})`);
    assert.equal((await loadLedger(database, id)).filter(line => line.entryType === "reversal").length, 2, "one reversal entry, two lines");
    assert.equal((await detailOf(id, admin)).summary.priceMinor, 150000);
    assert.equal((await editPrice(id, admin, payload)).status, 400, "and a later repeat is the same price");
    await check(database);
  });
});

test("Edit price on a Split plan recalculates the second payment in the same batch; a price at the first payment leaves nothing to schedule and is refused", async () => {
  await scenario(async ({ DB: database }) => {
    const [ann, admin] = [await signedIn(database, "ann", "closer"), await signedIn(database, "ada", "admin")];
    const id = (await submit(database, ann, "s1", { paymentPlan: "split", paymentDate: "2026-10-01" })).id, cut = await submit(database, ann, "s2", { paymentPlan: "split", paymentDate: "2026-10-01", amountPaid: "" });
    assert.deepEqual((await loadInstallments(database, id)).map(row => [row.revision, row.amountMinor]), [[1, 70000]]);
    assert.equal((await editPrice(id, admin, { amount: "1500", reason: "Upgrade" })).status, 200);
    assert.deepEqual((await loadInstallments(database, id)).map(row => [row.revision, row.seq, row.dueDate, row.amountMinor, row.requiresApproval]), [[1, 1, "2026-10-29", 70000, false], [2, 1, "2026-10-29", 100000, false]], "price 1,500 minus the 500 first payment, still 28 days after it");
    const detail = await detailOf(id, ann);
    assert.deepEqual(detail.schedule.items.map(item => [item.dueDate, item.amountMinor]), [["2026-10-29", 100000]]);
    // Down to exactly the first payment: no second payment would remain, and the old installment cannot be cleared.
    const refused = await editPrice(id, admin, { amount: "500", reason: "Paid in full" });
    assert.equal(refused.status, 400); assert.match(await errorOf(refused), /second payment of the Split plan/);
    assert.equal((await editPrice(id, admin, { amount: "500.01", reason: "Nearly" })).status, 200);
    assert.deepEqual((await loadInstallments(database, id)).filter(row => row.revision === 3).map(row => row.amountMinor), [1]);
    // A refused edit leaves the schedule alone, and a Split registration with no payment has none to recalculate.
    assert.equal((await loadInstallments(database, id)).length, 3);
    assert.equal((await loadInstallments(database, cut.id)).length, 0);
    assert.equal((await editPrice(cut.id, admin, { amount: "1000", reason: "x" })).status, 200);
    assert.equal((await loadInstallments(database, cut.id)).length, 0);
    await check(database);
  });
});

test("Edit price on a Custom plan: an approved or proposed schedule larger than the new price is refused until a new schedule is proposed; Full needs none", async () => {
  await scenario(async ({ DB: database }) => {
    const [ann, admin] = [await signedIn(database, "ann", "closer"), await signedIn(database, "ada", "admin")];
    const id = (await submit(database, ann, "c1", { paymentPlan: "custom", amountPaid: "400" })).id, future = addDays(TODAY, 30);
    assert.equal((await propose(id, ann, [{ dueDate: future, amount: "500" }, { dueDate: addDays(future, 30), amount: "300" }])).status, 200);
    assert.equal((await approve(id, admin, 1)).status, 200);
    const refused = await editPrice(id, admin, { amount: "799.99", reason: "Discount" });
    assert.equal(refused.status, 400); assert.match(await errorOf(refused), /installment schedule adds up to more than the new price\. Propose a new schedule first/);
    assert.equal((await detailOf(id, admin)).summary.priceMinor, 120000, "nothing changed");
    assert.equal((await editPrice(id, admin, { amount: "800", reason: "The schedule exactly fits" })).status, 200);
    assert.equal((await editPrice(id, admin, { amount: "1000", reason: "Back up" })).status, 200, "a bigger price always fits");
    // A proposal waiting for approval is checked too, or approving it later would exceed the price.
    assert.equal((await propose(id, ann, [{ dueDate: future, amount: "900" }])).status, 200);
    assert.equal((await editPrice(id, admin, { amount: "850", reason: "x" })).status, 400);
    assert.equal((await propose(id, ann, [{ dueDate: future, amount: "300" }])).status, 200);
    assert.equal((await editPrice(id, admin, { amount: "850", reason: "Now it fits" })).status, 200);
    assert.deepEqual((await loadInstallments(database, id)).map(row => row.revision), [1, 1, 2, 3], "no schedule row was added or changed by an edit");
    const full = (await submit(database, ann, "f1")).id;
    assert.equal((await editPrice(full, admin, { amount: "600", reason: "Smaller program" })).status, 200);
    assert.equal((await loadInstallments(database, full)).length, 0);
    await check(database);
  });
});

test("everything that reads the price follows the ledger: the dashboard list and counts, the player page and the remaining balance; the answers keep what the closer typed", async () => {
  await scenario(async ({ DB: database }) => {
    const [ann, admin] = [await signedIn(database, "ann", "closer"), await signedIn(database, "ada", "admin")];
    const id = (await submit(database, ann, "a1", { totalPrice: "1000", amountPaid: "400" })).id, plain = (await submit(database, ann, "b1", { totalPrice: "1000", amountPaid: "400" })).id;
    const noPrice = (await submit(database, ann, "n1", { currency: "", totalPrice: "", amountPaid: "" })).id;
    const list = async (cookie: string, query = "") => (await (await listPlayers(new Request(`${ORIGIN}/api/closers/players${query}`, { headers: { host: "portal.test", cookie } }))).json()) as CloserListing;
    const rowOf = async (rowId: string, cookie = ann) => (await list(cookie, "?pageSize=100")).rows.find(row => row.id === rowId)!;
    assert.deepEqual([(await rowOf(id)).totalPrice, (await rowOf(id)).remaining], ["1000.00", 600], "the ledger price, formatted as a decimal");
    assert.equal((await rowOf(noPrice)).totalPrice, "", "no ledger price and no answer: blank");
    assert.equal((await editPrice(id, admin, { amount: "1500.50", reason: "Upgrade" })).status, 200);
    const edited = await rowOf(id), untouched = await rowOf(plain);
    assert.deepEqual([edited.currency, edited.totalPrice, edited.amountPaid, edited.remaining], ["USD", "1500.50", "400", 1100.5], "price from the ledger, amount paid as typed");
    assert.deepEqual([untouched.totalPrice, untouched.remaining], ["1000.00", 600]);
    assert.deepEqual([(await rowOf(id, admin)).totalPrice, (await rowOf(id, admin)).remaining], ["1500.50", 1100.5], "an admin sees the same");
    // Outstanding follows the ledger price: approved, 400 paid, price 1,500.50.
    await database.prepare("UPDATE onboarding_submissions SET status='approved', ghl_contact_id='c-1' WHERE id IN (?,?)").bind(id, plain).run();
    assert.equal((await list(ann)).counts.outstanding, 2);
    const player = await (await readPlayer(new Request(`${ORIGIN}/api/closers/players/${id}`, { headers: { host: "portal.test", cookie: ann } }), params(id))).json() as CloserPlayerDetail;
    assert.deepEqual([player.remaining, player.currency], [1100.5, "USD"]);
    const priceRows = player.groups.find(group => group.title === "Payment details")!.rows.filter(row => row.label.startsWith("Total program price"));
    assert.deepEqual(priceRows.map(row => [row.label, row.value]), [["Total program price (as entered)", "USD 1000"], ["Total program price (current)", "USD 1,500.50"]]);
    const untouchedPlayer = await (await readPlayer(new Request(`${ORIGIN}/api/closers/players/${plain}`, { headers: { host: "portal.test", cookie: ann } }), params(plain))).json() as CloserPlayerDetail;
    assert.deepEqual(untouchedPlayer.groups.find(group => group.title === "Payment details")!.rows.filter(row => row.label.startsWith("Total program price")).map(row => row.label), ["Total program price"], "no edit: the sheet is as before");
    assert.equal((await database.prepare("SELECT json_extract(answers_json,'$.totalPrice') t FROM onboarding_submissions WHERE id=?").bind(id).first<{ t: string }>())!.t, "1000", "the closer's answers are not rewritten");
    // Lowering the price below the typed amount paid shows a zero balance, not a negative one (the edit needs the application open again).
    await database.prepare("UPDATE onboarding_submissions SET status='pending_review', ghl_contact_id=NULL WHERE id=?").bind(id).run();
    assert.equal((await editPrice(id, admin, { amount: "400", reason: "Fully paid already" })).status, 200);
    assert.deepEqual([(await rowOf(id)).remaining, (await list(ann)).counts.outstanding], [0, 1]);
    await check(database);
  });
});
