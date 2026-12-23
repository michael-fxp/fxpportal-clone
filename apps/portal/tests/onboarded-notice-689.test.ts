import assert from "node:assert/strict";
import test from "node:test";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor, OnboardingDeps } from "../src/server/onboarding";
import { listNotifications } from "../src/server/notifications";
import { ONBOARDED_KIND, onboardedNotice, onboardedPayment } from "../src/server/onboarded-notice";
import type { OnboardingAnswers } from "../src/lib/onboarding";
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, TEST_PRICE_ROW, seedTestPriceList, validAnswers } from "./onboarding-fixtures";

/*
 * Issue #689: a new onboarding submission (a closer's or an admin's) writes one bell notice for every active admin except the submitter, with the title, body and link the issue names.
 * A correction writes none, and a failure to write the notice never fails the submission. Real handler, local D1, no network.
 */
const ORIGIN = "https://portal.test";
const CLOSER: OnboardingActor = { id: "closer-1", email: "closer@example.test", name: "Cara Closer", role: "closer", status: "active", mustChangePassword: false };
const ADMIN_ONE: OnboardingActor = { id: "a1", email: "a1@example.test", name: "Ada Admin", role: "admin", status: "active", mustChangePassword: false };
const DEPOSIT = { currency: "EUR", totalPrice: "2000", amountPaid: "500", paymentPlan: "split" };
const PAID_IN_FULL = { currency: "EUR", totalPrice: "2000", amountPaid: "2000", paymentPlan: "full" };

let sequence = 0;
const newId = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
async function request(parts: { answers: unknown; from?: string; setup?: unknown }) {
  const form = new FormData();
  form.set("answers", JSON.stringify(parts.answers));
  if (parts.from !== undefined) form.set("from", parts.from);
  if (parts.setup !== undefined) form.set("setup", JSON.stringify(parts.setup));
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
}
const submit = async (database: D1Database, actor: OnboardingActor, email: string, patch: Partial<OnboardingAnswers>, extra: Partial<OnboardingDeps> & { from?: string } = {}) => {
  const { from, ...deps } = extra, response = await handleOnboarding(await request({ answers: validAnswers({ playerEmail: email, ...patch }), from }), { database, session: async () => actor, newId, ...deps });
  return { status: response.status, id: ((await response.clone().json()) as { id?: string }).id ?? "" };
};
const account = (database: D1Database, id: string, role: string, status = "active") => database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,must_change_password,password_reset_required) VALUES (?,?,?,?,?,1,0,0)")
  .bind(id, `Name ${id}`, `${id}@example.test`, role, status).run();
const notices = async (database: D1Database, accountId: string) => (await database.prepare("SELECT kind, title, body, href, read_at FROM notifications WHERE account_id = ? ORDER BY created_at, rowid").bind(accountId).all()).results;
const quiet = async <T>(run: () => Promise<T>) => { const logs: string[] = [], original = console.error; console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); }; try { return { result: await run(), logs }; } finally { console.error = original; } };

async function run(body: (database: D1Database) => Promise<void>) {
  const { proxy, database } = await openPortalDb();
  try {
    for (const [id, role, status] of [["a1", "admin"], ["a2", "admin"], ["a3", "admin", "disabled"], ["a4", "admin", "invited"], ["closer-1", "closer"], ["closer-2", "closer"], ["pl", "player"]] as const) await account(database, id, role, status);
    await body(database);
  } finally { await proxy.dispose(); }
}

test("a closer onboards a player: each active admin has one unread notice with the title, body and link; nobody else has one", () => run(async database => {
  const work: Promise<unknown>[] = [];
  const saved = await submit(database, CLOSER, "Pia.Player@Example.test", { ...DEPOSIT, firstName: "Pia", lastName: "Player" }, { defer: item => { work.push(item); } });
  assert.equal(saved.status, 200);
  await Promise.all(work);
  const expected = { kind: ONBOARDED_KIND, title: "Pia Player onboarded by Cara Closer", body: "Deposit €500 · awaiting payment", href: `/approvals/${saved.id}`, read_at: null };
  assert.deepEqual(await notices(database, "a1"), [expected]);
  assert.deepEqual(await notices(database, "a2"), [expected]);
  for (const nobody of ["a3", "a4", "closer-1", "closer-2", "pl"]) assert.deepEqual(await notices(database, nobody), [], `${nobody} hears nothing`);
  const bell = await listNotifications(database, "a1");
  assert.equal(bell.unread, 1);
  assert.deepEqual(bell.items.map(item => [item.title, item.body, item.href]), [[expected.title, expected.body, expected.href]], "the bell lists it with the review link");
}));

test("paid in full saves as Pending Approval and the body says so; a Full plan with nothing paid and a form with no amount read as they are", () => run(async database => {
  const paid = await submit(database, CLOSER, "full@example.test", PAID_IN_FULL);
  const unpaid = await submit(database, CLOSER, "unpaid@example.test", { ...PAID_IN_FULL, amountPaid: "" });
  const none = await submit(database, CLOSER, "none@example.test", { currency: "", totalPrice: "", amountPaid: "", paymentPlan: "" });
  assert.deepEqual([paid.status, unpaid.status, none.status], [200, 200, 200]);
  assert.deepEqual((await notices(database, "a1")).map(row => [row.href, row.body]), [
    [`/approvals/${paid.id}`, "Paid in full €2,000 · pending approval"],
    [`/approvals/${unpaid.id}`, "Full payment €2,000 · awaiting payment"],
    [`/approvals/${none.id}`, "Awaiting payment"],
  ]);
}));

test("an admin onboards a player: every other active admin is told, the submitting admin is not", () => run(async database => {
  const saved = await submit(database, ADMIN_ONE, "by.admin@example.test", { ...DEPOSIT, firstName: "Ann", lastName: "Other" });
  assert.equal(saved.status, 200);
  const expected = { kind: ONBOARDED_KIND, title: "Ann Other onboarded by Ada Admin", body: "Deposit €500 · awaiting payment", href: `/approvals/${saved.id}`, read_at: null };
  assert.deepEqual(await notices(database, "a2"), [expected]);
  assert.deepEqual(await notices(database, "a1"), [], "the submitter gets no notice");
  assert.deepEqual(await notices(database, "a3"), []);
}));

test("a submitter without a name is named by their email", () => run(async database => {
  await submit(database, { ...CLOSER, name: "  " }, "noname@example.test", DEPOSIT);
  assert.match(String((await notices(database, "a1"))[0].title), / onboarded by closer@example\.test$/);
}));

test("a correction writes no notice (the first registration did)", () => run(async database => {
  const first = await submit(database, CLOSER, "fix@example.test", DEPOSIT);
  assert.equal((await notices(database, "a1")).length, 1);
  await database.prepare("UPDATE onboarding_submissions SET status = 'changes_requested' WHERE id = ?").bind(first.id).run();
  const corrected = await submit(database, CLOSER, "fix@example.test", { ...DEPOSIT, amountPaid: "600" }, { from: first.id });
  assert.equal(corrected.status, 200);
  assert.equal((await notices(database, "a1")).length, 1, "the re-sent registration sends no notice");
  assert.equal((await notices(database, "a2")).length, 1);
}));

test("a refused submission (duplicate player) writes no notice", () => run(async database => {
  assert.equal((await submit(database, CLOSER, "dup@example.test", DEPOSIT)).status, 200);
  const { result } = await quiet(() => submit(database, CLOSER, "dup@example.test", DEPOSIT));
  assert.equal(result.status, 409);
  assert.equal((await notices(database, "a1")).length, 1);
}));

test("a failure to write the notice is logged by event name only and never fails the submission", () => run(async database => {
  const broken = new Proxy(database, { get(target, property) {
    if (property === "prepare") return (sql: string) => { if (sql.includes("INSERT INTO notifications")) throw new Error("notifications down for Pia"); return target.prepare(sql); };
    const value = Reflect.get(target, property, target);
    return typeof value === "function" ? value.bind(target) : value;
  } });
  const { result, logs } = await quiet(() => submit(broken, CLOSER, "pia@example.test", { ...DEPOSIT, firstName: "Pia" }));
  assert.equal(result.status, 200, "the submission is saved");
  assert.equal((await database.prepare("SELECT COUNT(*) n FROM onboarding_submissions WHERE id = ?").bind(result.id).first<{ n: number }>())?.n, 1);
  assert.deepEqual(logs, [JSON.stringify({ event: "onboarded_notification_failed" })], "the event name only: no name, email or error text");
  assert.deepEqual(await notices(database, "a1"), []);
}));

test("new flow: a Full offer is the whole price, a Split or Custom offer starts with its first instalment as a deposit", () => run(async database => {
  await seedTestPriceList(database);
  const setup = (patch: Record<string, string> = {}) => ({
    package: "one_window", windows: "Winter 2027", paymentOption: "full", priceRowId: TEST_PRICE_ROW, splitFirst: "", splitSecond: "", splitDueDate: "", offerExpiresOn: "2026-11-30", country: "US",
    payerName: "Pat Parent", payerEmail: "parent@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148", ...LETTER_SETUP, ...patch,
  });
  const now = Date.parse("2026-11-18T02:00:00Z"), onboard = async (email: string, patch?: Record<string, string>) => {
    const response = await handleOnboarding(await request({ answers: validAnswers({ playerEmail: email, program: "" }), setup: setup(patch) }), { database, session: async () => CLOSER, newId, newFlow: true, zone: "Asia/Manila", now: () => now });
    assert.equal(response.status, 200, await response.clone().text());
    return ((await response.json()) as { id: string }).id;
  };
  const full = await onboard("v2.full@example.test"), split = await onboard("v2.split@example.test", { paymentOption: "split", customAmount: "2500", splitFirst: "1600", splitSecond: "900" });
  assert.deepEqual((await notices(database, "a1")).map(row => [row.title, row.body, row.href]), [
    ["Test Player onboarded by Cara Closer", "Full payment €2,500 · awaiting payment", `/approvals/${full}`],
    ["Test Player onboarded by Cara Closer", "Deposit €1,600 · awaiting payment", `/approvals/${split}`],
  ]);
}));

test("the notice's words: payment type, amount in its currency and the state; the state alone without an amount", () => {
  const link = { submissionId: "s1", playerName: "Pia Player", submitter: { id: "c", name: "Cara" } };
  assert.deepEqual(onboardedNotice({ ...link, status: "awaiting_payment", payment: { type: "deposit", minor: 50000, currency: "EUR" } }),
    { kind: "player_onboarded", title: "Pia Player onboarded by Cara", body: "Deposit €500 · awaiting payment", href: "/approvals/s1" });
  assert.equal(onboardedNotice({ ...link, status: "pending_review", payment: { type: "paid_in_full", minor: 120050, currency: "USD" } }).body, "Paid in full $1,200.50 · pending approval");
  assert.equal(onboardedNotice({ ...link, status: "awaiting_payment", payment: null }).body, "Awaiting payment");
});

test("the payment a registration starts with, from the form's answers (old flow) and the setup (new flow)", () => {
  const answers = (patch: Partial<OnboardingAnswers>) => validAnswers(patch);
  const price = { btMinor: 250000, standardMinor: 250000, savingMinor: 0 };
  assert.deepEqual(onboardedPayment(answers(PAID_IN_FULL), "pending_review"), { type: "paid_in_full", minor: 200000, currency: "EUR" }, "the price, not what was typed above it");
  assert.deepEqual(onboardedPayment(answers({ ...PAID_IN_FULL, amountPaid: "2500" }), "pending_review"), { type: "paid_in_full", minor: 200000, currency: "EUR" });
  assert.deepEqual(onboardedPayment(answers({ ...PAID_IN_FULL, amountPaid: "500" }), "awaiting_payment"), { type: "deposit", minor: 50000, currency: "EUR" }, "a part payment is a deposit, even on a Full plan");
  assert.deepEqual(onboardedPayment(answers({ ...PAID_IN_FULL, amountPaid: "" }), "awaiting_payment"), { type: "full", minor: 200000, currency: "EUR" });
  assert.equal(onboardedPayment(answers({ ...DEPOSIT, amountPaid: "", paymentPlan: "split" }), "awaiting_payment"), null, "a Split plan with nothing paid has no amount to name");
  assert.deepEqual(onboardedPayment(answers({}), "awaiting_payment", { paymentOption: "full", price, split: null }), { type: "full", minor: 250000, currency: "EUR" });
  assert.deepEqual(onboardedPayment(answers({}), "awaiting_payment", { paymentOption: "custom", price, split: { firstMinor: 100000, secondMinor: 150000, dueDate: null } }), { type: "deposit", minor: 100000, currency: "EUR" });
  assert.equal(onboardedPayment(answers({}), "awaiting_payment", { paymentOption: "split", price, split: null }), null);
});
