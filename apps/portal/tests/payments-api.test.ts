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
import { POST as proposeRoute } from "../src/app/api/closers/players/[id]/schedule/route";
import { POST as approveRoute } from "../src/app/api/closers/players/[id]/schedule/approve/route";
import { POST as submitOnboarding } from "../src/app/api/onboarding/route";
import { addDays, businessToday } from "../src/lib/payments";
import type { PaymentsDetail } from "../src/lib/payments";
import type { OnboardingAnswers } from "../src/lib/onboarding";
import { LEDGER_CHECK_SQL, loadInstallments, loadLedger } from "../src/server/payments-ledger";
import { inlineSql, runBackfill } from "../src/server/payments-backfill";
import { openPortalDb } from "./portal-db";
import { receiptFile, validAnswers } from "./onboarding-fixtures";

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
const propose = (id: string, cookie: string, installments: { dueDate: string; amount: string }[]) => proposeRoute(postJson(`/api/closers/players/${id}/schedule`, cookie, { installments }), params(id));
const approve = (id: string, cookie: string, revision: number) => approveRoute(postJson(`/api/closers/players/${id}/schedule/approve`, cookie, { revision }), params(id));

/** Sends a registration through the real onboarding route. Returns the response status and the stored submission id. */
async function submit(database: D1Database, cookie: string, tag: string, patch: Partial<OnboardingAnswers> = {}, from?: string) {
  const form = new FormData();
  form.set("answers", JSON.stringify(validAnswers({ playerEmail: `${tag}@example.test`, currency: "USD", totalPrice: "1200", amountPaid: "500", paymentPlan: "full", paymentChannel: "wise", ...patch })));
  form.set("receipt", receiptFile(), "receipt.png");
  if (from !== undefined) form.set("from", from);
  const probe = new Request(`${ORIGIN}/x`, { method: "POST", body: form }), bytes = new Uint8Array(await probe.arrayBuffer());
  const response = await submitOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, cookie, "content-type": probe.headers.get("content-type")!, "content-length": String(bytes.length) }, body: bytes }));
  const row = await database.prepare("SELECT id FROM onboarding_submissions WHERE player_email = ?").bind(`${tag}@example.test`).first<{ id: string }>();
  return { status: response.status, id: row?.id ?? "", body: await response.clone().json() as { error?: string } };
}
const check = async (database: D1Database) => assert.deepEqual((await database.prepare(LEDGER_CHECK_SQL).all()).results, [], "the ledger check query returns no rows");
const paymentId = async (id: string, cookie: string, index = 0) => (await detailOf(id, cookie)).entries.filter(row => row.kind === "payment")[index].entryId;

test("a new submission posts its price and a provisional reported payment in the same batch; Split also gets its second payment 28 days later", async () => {
  await scenario(async ({ DB: database }) => {
    const ann = await signedIn(database, "ann", "closer");
    const full = await submit(database, ann, "full", { paymentDate: "2026-10-01" });
    assert.equal(full.status, 200);
    const lines = await loadLedger(database, full.id);
    assert.deepEqual(lines.map(line => [line.entryType, line.side, line.account, line.amountMinor]), [
      ["price", "debit", "receivable", 120000], ["price", "credit", "sales", 120000], ["payment_reported", "debit", "unverified_receipts", 50000], ["payment_reported", "credit", "receivable", 50000],
    ]);
    assert.deepEqual(lines.filter(line => line.entryType === "payment_reported").map(line => [line.paidOn, line.method, line.actorUserId]), [["2026-10-01", "wise", "ann"], ["2026-10-01", "wise", "ann"]]);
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
    assert.equal((await add(id, ann, { amount: "100", paidOn: TODAY, method: "cash" })).status, 400);
    assert.equal((await add(id, ann, { amount: "100", paidOn: TODAY, extra: "x" })).status, 400, "unknown fields are refused");
    assert.equal((await loadLedger(database, id)).length, 4, "every refusal wrote nothing");

    const ok = await add(id, ann, { amount: "100.50", paidOn: TODAY, method: "revolut", note: "Ref 123", currency: "USD" });
    assert.equal(ok.status, 200);
    let detail = await detailOf(id, ann);
    assert.deepEqual([detail.summary.provisionalMinor, detail.summary.verifiedMinor, detail.summary.remainingMinor, detail.can.maxMinor, detail.can.add], [60050, 0, 120000, 59950, "yes"], "reported money leaves the remaining balance alone");
    assert.deepEqual(detail.entries[1], { ...detail.entries[1], kind: "payment", amountMinor: 10050, paidOn: TODAY, method: "revolut", note: "Ref 123", state: "provisional", enteredBy: "ann", canVerify: false, canReverse: true });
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
    assert.equal((await add(old, ann, { amount: "100", paidOn: "2026-10-05", method: "wise", note: "second" })).status, 200);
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
    await row("paid", { currency: "USD", totalPrice: "1200", amountPaid: "500", paymentDate: "2026-09-30", paymentChannel: "wise", paymentNotes: "ref" });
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
    assert.deepEqual(lines.filter(line => line.submission_id === "paid" && line.entry_type === "payment_reported").map(line => [line.paid_on, line.method, line.note, line.created_at]), [["2026-09-30", "wise", "ref", "2026-10-01T09:00:00.000Z"], ["2026-09-30", "wise", "ref", "2026-10-01T09:00:00.000Z"]]);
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
