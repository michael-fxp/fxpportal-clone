import assert from "node:assert/strict";
import test from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { paymentScreen, planAction, settingStatement, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { bookFor, priceBookRoute } from "../src/server/price-book";
import { TERMS_VERSION, amountDueMinor, emptySetup, fullPriceMinor, validateSetup } from "../src/lib/payment-plan";
import { letterPlan } from "../src/lib/letter-fields";
import { playerLetterSubject } from "../src/lib/payment-flow-mail";
import { rowPriceLabel } from "../src/lib/price-book";
import type { PriceRow } from "../src/lib/price-book";
import { PaymentSetupSection } from "../src/components/payment-setup-section";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, receiptFile, validAnswers } from "./onboarding-fixtures";

Object.assign(globalThis, { React });

/*
 * Issue #174, the Price Book: the seeded lists, the closer form's dropdowns, the server resolving the row against the signed-in closer's own list (a row of another list is
 * refused, a browser price is never read), the price snapshot on the offer, custom amounts and Custom plans held for approval, and a 3-instalment Custom plan paid end to end.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const TODAY = "2026-11-18";
const KAZ: OnboardingActor = { id: "closer-kaz", email: "kaz@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Kaz Closer" };
const NOBODY: OnboardingActor = { id: "closer-none", email: "none@example.test", role: "closer", status: "active", mustChangePassword: false, name: "No List" };
const REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const PLAYER = { firstName: "Paul", lastName: "Player", email: "paul@example.test", phoneCountry: "us", whatsappNational: "202 555 0147" };

const book: PriceRow[] = [
  { id: "pr-kaz-one", listId: "pl-kaz", listName: "Kaz", program: "one_window", fullMinor: 139900, firstMinor: 69900, secondMinor: 80000, archived: false },
  { id: "pr-kaz-two", listId: "pl-kaz", listName: "Kaz", program: "two_window", fullMinor: 219900, firstMinor: 139900, secondMinor: 90000, archived: false },
  { id: "pr-kaz-old", listId: "pl-kaz", listName: "Kaz", program: "one_window", fullMinor: 100000, firstMinor: 50000, secondMinor: 50000, archived: true },
];
const fields = (patch: Record<string, string> = {}) => ({
  ...emptySetup(), package: "", windows: "Winter 2027", paymentOption: "full", priceRowId: "pr-kaz-one", offerExpiresOn: "2026-11-30", country: "US", payerIsPlayer: "yes", euHome: "no", ...LETTER_SETUP, ...patch,
});
const instalments = (items: [string, string][]) => JSON.stringify(items.map(([amount, dueOn]) => ({ amount, dueOn })));

test("the setup takes the price from the chosen row only: the package follows its program, a typed price is ignored, the split total may be higher than the full price", () => {
  const full = validateSetup({ ...fields(), btPrice: "1", standardPrice: "1" }, TODAY, NOW, PLAYER, book);
  assert.ok(full.ok, JSON.stringify(!full.ok && full.errors));
  assert.equal(full.setup.package, "one_window"); assert.deepEqual(full.setup.price, { btMinor: 139900, standardMinor: 139900, savingMinor: 0 });
  assert.deepEqual(full.setup.priceRow, { id: "pr-kaz-one", listName: "Kaz" }); assert.equal(full.setup.custom, false);
  // Split: the row's two payments (€699 + €800 = €1,499 > €1,399), and amounts sent by the browser without a custom amount are ignored.
  const split = validateSetup(fields({ paymentOption: "split", splitFirst: "1", splitSecond: "1" }), TODAY, NOW, PLAYER, book);
  assert.ok(split.ok); assert.deepEqual(split.setup.split, { firstMinor: 69900, secondMinor: 80000, dueDate: null });
  assert.equal(split.setup.price.btMinor, 149900); assert.equal(split.setup.price.standardMinor, 139900); assert.equal(split.setup.custom, false, "the Price Book split needs no approval");
  const two = validateSetup(fields({ package: "one_window", priceRowId: "pr-kaz-two" }), TODAY, NOW, PLAYER, book);
  assert.ok(two.ok); assert.equal(two.setup.package, "two_window", "the row's program wins over the sent package");
  assert.match(rowPriceLabel(book[0]), /^€1,399 in full, or €699 \+ €800$/);
});

test("the letter plan (issue #178): a Price Book split's pay-in-full line is the full price, a Custom schedule is the custom kind with DD/MM/YYYY dates; I paid in full is due at the full price", () => {
  // Kaz one window: €699 + €800 (total €1,499) against €1,399 in full, stored as bt = the split total, standard = the full price, no saving.
  const split = { second_due_rule: "six_weeks" as const, payment_option: "split", bt_price_minor: 149900, standard_price_minor: 139900, saving_minor: 0, split_first_minor: 69900, split_second_minor: 80000, split_due_date: null, first_funds_on: null, schedule_json: null };
  assert.deepEqual(letterPlan(split), { kind: "split", lines: [{ amount: "€699.00", when: "now" }, { amount: "€800.00", when: "due within 6 weeks of your first payment" }], payInFull: { amount: "€1,399.00", save: "€100.00" } });
  // A plan saved before the Price Book (standard price worked out, a saving): the full price is the bank transfer price.
  assert.equal(fullPriceMinor({ bt_price_minor: 250000, standard_price_minor: 263000, saving_minor: 13000 }), 250000);
  const custom = letterPlan({ ...split, bt_price_minor: 250000, standard_price_minor: 219900, split_first_minor: 80000, split_second_minor: 170000,
    schedule_json: JSON.stringify([{ amountMinor: 80000, dueOn: "2026-11-25" }, { amountMinor: 80000, dueOn: "2026-12-20" }, { amountMinor: 90000, dueOn: "2027-01-20" }]) });
  assert.deepEqual(custom, { kind: "custom", lines: [{ amount: "€800.00", when: "by 25/11/2026" }, { amount: "€800.00", when: "by 20/12/2026" }, { amount: "€900.00", when: "by 20/01/2027" }] });
  const due = { paymentOption: "split", btPriceMinor: 149900, standardPriceMinor: 139900, savingMinor: 0, splitFirstMinor: 69900, splitSecondMinor: 80000, paidInFullCard: false };
  assert.equal(amountDueMinor({ ...due, paidInFull: true }, 1), 139900); assert.equal(amountDueMinor({ ...due, paidInFull: true }, 2), 0);
});

test("a row outside the closer's list, an archived row or no list at all is refused", () => {
  const other = validateSetup(fields({ priceRowId: "pr-main-one" }), TODAY, NOW, PLAYER, book);
  assert.ok(!other.ok && /your price list/.test(other.errors.priceRowId));
  const archived = validateSetup(fields({ priceRowId: "pr-kaz-old" }), TODAY, NOW, PLAYER, book);
  assert.ok(!archived.ok && archived.errors.priceRowId);
  const none = validateSetup(fields(), TODAY, NOW, PLAYER, []);
  assert.ok(!none.ok && /No price list is assigned/.test(none.errors.priceRowId));
});

test("a custom amount overrides the full price and flags the offer; with Split the closer enters both instalments; Custom takes every amount and date and is always flagged", () => {
  const custom = validateSetup(fields({ customAmount: "1200" }), TODAY, NOW, PLAYER, book);
  assert.ok(custom.ok); assert.equal(custom.setup.price.btMinor, 120000); assert.equal(custom.setup.custom, true); assert.equal(custom.setup.override, true);
  const same = validateSetup(fields({ customAmount: "1399" }), TODAY, NOW, PLAYER, book);
  assert.ok(same.ok); assert.equal(same.setup.custom, false, "the row's own full price is no override");
  const missing = validateSetup(fields({ paymentOption: "split", customAmount: "1300" }), TODAY, NOW, PLAYER, book);
  assert.ok(!missing.ok && missing.errors.splitFirst && missing.errors.splitSecond, "with a custom amount both instalments are entered");
  const edited = validateSetup(fields({ paymentOption: "split", customAmount: "1300", splitFirst: "700", splitSecond: "700" }), TODAY, NOW, PLAYER, book);
  assert.ok(edited.ok); assert.deepEqual(edited.setup.split, { firstMinor: 70000, secondMinor: 70000, dueDate: null }); assert.equal(edited.setup.custom, true);
  assert.equal(edited.setup.price.standardMinor, 130000, "full price and split total are separate amounts");
  const plan = validateSetup(fields({ paymentOption: "custom", instalments: instalments([["500", "2026-11-25"], ["500", "2026-12-20"], ["600", "2027-01-20"]]) }), TODAY, NOW, PLAYER, book);
  assert.ok(plan.ok, JSON.stringify(!plan.ok && plan.errors)); assert.equal(plan.setup.custom, true); assert.equal(plan.setup.price.btMinor, 160000);
  assert.deepEqual(plan.setup.split, { firstMinor: 50000, secondMinor: 110000, dueDate: "2026-12-20" }, "the first instalment and the rest, so the stored split adds up");
  assert.equal(plan.setup.schedule?.length, 3);
  for (const bad of [[["500", "2026-11-25"]], [["500", "2026-12-20"], ["500", "2026-12-01"]], [["0", "2026-11-25"], ["500", "2026-12-01"]], [["500", "2026-11-01"], ["500", "2026-12-01"]]] as [string, string][][]) {
    const refused = validateSetup(fields({ paymentOption: "custom", instalments: instalments(bad) }), TODAY, NOW, PLAYER, book);
    assert.ok(!refused.ok && refused.errors.instalments, JSON.stringify(bad));
  }
});

test("the closer form: program and price dropdowns from the list, no standard price or saving line, a Custom amount field and the instalments for Custom", () => {
  const html = (patch: Record<string, string>, editing: "custom" | null = null) => renderToStaticMarkup(createElement(PaymentSetupSection, { setup: fields(patch), errors: {}, onChange: () => undefined, book,
    modal: { editing, onEdit: () => undefined, onSave: () => undefined, onCancel: () => undefined } }));
  const full = html({ package: "one_window" });
  for (const part of ["Program", "Price", "Edit custom amount", "€1,399 in full, or €699 + €800", "Price list: Kaz"]) assert.ok(full.includes(part), part);
  // Issue #705: the Custom amount field is in the Custom amount & deadline modal.
  assert.ok(html({ package: "one_window" }, "custom").includes('name="customAmount"'), "Custom amount");
  assert.ok(!/standard price|saving/i.test(full), "no standard price or saving line");
  assert.ok(!full.includes("€1,000 in full"), "an archived row is not offered");
  const custom = html({ package: "one_window", paymentOption: "custom", instalments: instalments([["500", "2026-11-25"], ["500", "2026-12-20"]]) });
  assert.ok(custom.includes("Instalment 2") && custom.includes("Add instalment"));
  const empty = renderToStaticMarkup(createElement(PaymentSetupSection, { setup: fields(), errors: {}, onChange: () => undefined, book: [] }));
  assert.ok(empty.includes("No price list is assigned to you"));
});

async function world() {
  const { proxy, database, files } = await openPortalDb(), sent: Mail[] = [];
  let clock = NOW, actor: OnboardingActor = KAZ;
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-kaz','Kaz Closer','kaz@example.test','closer','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-none','No List','none@example.test','closer','active',1)"),
    settingStatement(database, "bank:EUR", JSON.stringify({ accountName: "FXP Ltd", bankName: "EU Bank", accountNumber: "DE00", routing: "X", address: "" }), "2026-11-01", "lore"),
  ]);
  const flow: FlowDeps = { database, files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const deps = { database, session: async () => actor, newFlow: true, flowDeps: async () => flow, zone: "UTC", now: () => clock };
  const onboard = async (email: string, patch: Record<string, string> = {}) => {
    const form = new FormData();
    form.set("answers", JSON.stringify(validAnswers({ playerEmail: email, program: "" })));
    form.set("setup", JSON.stringify({ package: "one_window", windows: "Winter 2027", paymentOption: "full", offerExpiresOn: "2026-11-30", country: "DE",
      payerName: "Pat Parent", payerEmail: "parent@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148", ...LETTER_SETUP, ...patch }));
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    return handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), deps);
  };
  const json = (path: string, body: unknown, method = "POST") => new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: method === "GET" ? undefined : JSON.stringify(body) });
  const book = (body: unknown, user: { id: string; role: string; status?: string } = REVIEWER) => priceBookRoute(json("/api/price-book", body), { database, now: () => clock }, user);
  const act = (id: string, body: unknown) => planAction(json(`/api/approvals/${id}/plan`, body), flow, REVIEWER, id);
  const plan = (id: string) => database.prepare("SELECT * FROM payment_plans WHERE submission_id = ?").bind(id).first<Record<string, number | string | null>>();
  const quiet = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
  return { proxy, database, sent, onboard, book, act, plan, flow, quiet, setActor: (next: OnboardingActor) => { actor = next; }, setClock: (ms: number) => { clock = ms; } };
}

test("the seeded Price Book, admin-only edits and assignments, and server-side scoping: a direct submission with another closer's row is rejected", async () => {
  const w = await world();
  try {
    const read = await priceBookRoute(new Request(`${ORIGIN}/api/price-book`, { headers: { host: "portal.test" } }), { database: w.database }, REVIEWER);
    const seeded = (await read.json() as { book: { lists: { name: string }[]; rows: PriceRow[] } }).book;
    assert.deepEqual(seeded.lists.map(list => list.name), ["Declan", "Kaz", "Main"]);
    const prices = (name: string) => seeded.rows.filter(row => row.listName === name).map(row => [row.program, row.fullMinor, row.firstMinor, row.secondMinor]);
    assert.deepEqual(prices("Main"), [["one_window", 160000, 100000, 70000], ["two_window", 250000, 160000, 100000]]);
    assert.deepEqual(prices("Declan"), prices("Main"));
    assert.deepEqual(prices("Kaz"), [["one_window", 139900, 69900, 80000], ["two_window", 219900, 139900, 90000]]);

    assert.equal((await w.book({ action: "assign", accountId: "closer-kaz", listId: "pl-kaz" }, { id: "closer-kaz", role: "closer", status: "active" })).status, 403, "only admins");
    assert.equal((await w.book({ action: "assign", accountId: "closer-kaz", listId: "pl-kaz" })).status, 200);
    assert.deepEqual((await bookFor(w.database, KAZ)).map(row => row.id), ["pr-kaz-one", "pr-kaz-two"], "a closer sees only the assigned list");
    assert.deepEqual(await bookFor(w.database, NOBODY), [], "a closer with no list gets none");

    // Kaz posts a Main row directly: refused, nothing saved.
    const stolen = await w.onboard("steal@example.test", { priceRowId: "pr-main-two", btPrice: "100" });
    assert.equal(stolen.status, 400); assert.ok((await stolen.json() as { fields: Record<string, string> }).fields.priceRowId);
    assert.equal(await w.database.prepare("SELECT 1 FROM onboarding_submissions WHERE player_email = 'steal@example.test'").first(), null);
    w.setActor(NOBODY);
    assert.equal((await w.onboard("none@example.test", { priceRowId: "pr-kaz-one" })).status, 400, "no list: no offer");
    w.setActor(KAZ);
    // Kaz's own row: the server's price is the row's, whatever the browser sent.
    const own = await w.onboard("own@example.test", { priceRowId: "pr-kaz-one", btPrice: "1", standardPrice: "1" });
    assert.equal(own.status, 200, await own.clone().text());
    const { id } = await own.json() as { id: string };
    const row = await w.plan(id);
    assert.equal(row?.bt_price_minor, 139900); assert.equal(row?.standard_price_minor, 139900); assert.equal(row?.saving_minor, 0);
    assert.equal(row?.price_row_id, "pr-kaz-one"); assert.equal(row?.price_list_name, "Kaz"); assert.equal(row?.price_override, 0);

    // The snapshot: editing (and archiving) the row never changes the live offer.
    const edit = await w.book({ action: "save_row", row: { id: "pr-kaz-one", listName: "Kaz", program: "one_window", full: "1999", first: "999", second: "1100", archived: true } });
    assert.equal(edit.status, 200);
    const after = await w.plan(id);
    assert.equal(after?.bt_price_minor, 139900); assert.equal(after?.standard_price_minor, 139900);
    assert.deepEqual((await bookFor(w.database, KAZ)).map(row => row.id), ["pr-kaz-two"], "an archived row leaves the closer form");
    // A new list by name, and a bad row is refused with the field.
    assert.equal((await w.book({ action: "save_row", row: { listName: "Summer promo", program: "two_window", full: "2000", first: "1500", second: "800", archived: false } })).status, 200);
    const bad = await w.book({ action: "save_row", row: { listName: "", program: "three", full: "x", first: "1", second: "1", archived: false } });
    assert.equal(bad.status, 400);
  } finally { await w.proxy.dispose(); }
});

test("a custom amount is held for approval: no letter until Jaden approves", async () => {
  const w = await world();
  try {
    await w.book({ action: "assign", accountId: "closer-kaz", listId: "pl-kaz" });
    w.sent.length = 0;
    const saved = await w.quiet(() => w.onboard("custom@example.test", { priceRowId: "pr-kaz-one", customAmount: "1200" }));
    assert.equal(saved.status, 200, await saved.clone().text());
    const { id } = await saved.json() as { id: string };
    const row = await w.plan(id);
    assert.equal(row?.bt_price_minor, 120000); assert.equal(row?.split_custom, 1); assert.equal(row?.price_override, 1); assert.equal(row?.activated_at, null);
    assert.deepEqual(w.sent.map(mail => mail.to), ["lore@example.test"], "only the reviewer alert, no letter");
    assert.match(w.sent[0].text, /custom price/);
    assert.equal((await w.act(id, { action: "approve_split" })).status, 200);
    assert.ok(w.sent.some(mail => mail.subject === playerLetterSubject("Test")), "the letter goes after approval");
  } finally { await w.proxy.dispose(); }
});

test("a 3-instalment Custom plan, approved, paid end to end: each instalment has its own proof, record and reminders, in order", async () => {
  const w = await world();
  try {
    await w.book({ action: "assign", accountId: "closer-kaz", listId: "pl-kaz" });
    const saved = await (async <T>(f: () => Promise<T>) => f())(() => w.onboard("three@example.test", { priceRowId: "pr-kaz-two", paymentOption: "custom", instalments: instalments([["800", "2026-11-25"], ["800", "2026-12-20"], ["900", "2027-01-20"]]) }));
    assert.equal(saved.status, 200, await saved.clone().text());
    const { id } = await saved.json() as { id: string };
    let row = await w.plan(id);
    assert.equal(row?.activated_at, null, "blocked until approved"); assert.equal(row?.bt_price_minor, 250000); assert.equal(row?.standard_price_minor, 219900);
    assert.equal(row?.next_seq, 2); assert.equal(row?.next_due_minor, 80000); assert.equal(row?.split_due_date, "2026-12-20");
    // Issue #506: a Custom plan is approved by the funds approver only; Lore (a funds reviewer) is refused until she has the approver flag.
    assert.equal((await w.act(id, { action: "approve_split" })).status, 403);
    await w.database.prepare("UPDATE account SET is_funds_approver = 1 WHERE id = 'lore'").run();
    assert.equal((await w.act(id, { action: "approve_split" })).status, 200);
    assert.match(w.sent.find(mail => mail.subject === playerLetterSubject("Test"))!.text, /Payment plan: €800.00 by 25\/11\/2026, €800.00 by 20\/12\/2026 and €900.00 by 20\/01\/2027/);

    const account = (await w.database.prepare("SELECT id FROM account WHERE email = 'three@example.test'").first<{ id: string }>())!;
    await w.database.prepare("UPDATE account SET status = 'active' WHERE id = ?").bind(account.id).run();
    const player = { id: account.id, role: "player", status: "active" };
    // Issue #180: the Terms of Service are accepted in the "I sent it" tick of each proof upload.
    const proof = async () => {
      const file = receiptFile(), form = new FormData(); form.set("proof", file, file.name); form.set("terms", TERMS_VERSION);
      const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
      return w.quiet(() => uploadProof(new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), w.flow, player));
    };
    const screen = await paymentScreen(w.flow, player);
    assert.equal(screen?.split?.first, "€800.00"); assert.equal(screen?.split?.secondText, "€800.00 by 20/12/2026 and €900.00 by 20/01/2027", "player dates, as the 2-payment split (#191)");

    // Instalment 1: proof, record, Funds received.
    assert.equal((await proof()).status, 200);
    assert.equal((await w.act(id, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "800", receivedOn: "2026-11-20" })).status, 200);
    assert.equal((await w.quiet(() => w.act(id, { action: "funds_received" }))).status, 200);

    // Instalment 2: its reminder 7 days before its date, its own proof (which stops its reminders), its record; then instalment 3 opens.
    w.setClock(Date.parse("2026-12-14T09:00:00Z")); w.sent.length = 0;
    await w.quiet(() => runPaymentJobs(w.flow));
    assert.ok(w.sent.some(mail => mail.to === "parent@example.test" && mail.text.includes("€800.00")), "instalment 2 reminder with its amount");
    let second = (await paymentScreen(w.flow, player))?.second;
    assert.equal(second?.title, "Instalment 2 of 3"); assert.equal(second?.canUpload, true);
    assert.equal((await w.act(id, { action: "record_payment", seq: 3, method: "bank_transfer", amount: "900", receivedOn: "2026-12-14" })).status, 409, "only the instalment now payable");
    const two = await proof();
    assert.equal(two.status, 200); assert.equal((await two.json() as { seq: number }).seq, 2);
    w.setClock(Date.parse("2026-12-18T09:00:00Z")); w.sent.length = 0;
    await w.quiet(() => runPaymentJobs(w.flow));
    assert.ok(!w.sent.some(mail => mail.to === "parent@example.test" && mail.text.includes("€800.00")), "a proof stops that instalment's reminders");
    assert.equal((await w.act(id, { action: "record_payment", seq: 2, method: "bank_transfer", amount: "800", receivedOn: "2026-12-18" })).status, 200);
    row = await w.plan(id);
    assert.equal(row?.next_seq, 3); assert.equal(row?.next_due_minor, 90000); assert.equal(row?.split_due_date, "2027-01-20");
    assert.ok(await w.database.prepare("SELECT 1 FROM plan_events WHERE submission_id = ? AND kind = 'instalment_due_set' AND json_extract(detail_json, '$.seq') = 3").bind(id).first(), "the instalment due date event (GHL seam)");

    // Instalment 3: reminder, proof, record; then the plan is paid.
    w.setClock(Date.parse("2027-01-14T09:00:00Z")); w.sent.length = 0;
    await w.quiet(() => runPaymentJobs(w.flow));
    assert.ok(w.sent.some(mail => mail.to === "parent@example.test" && mail.text.includes("€900.00")), "instalment 3 reminder with its amount");
    second = (await paymentScreen(w.flow, player))?.second;
    assert.equal(second?.title, "Instalment 3 of 3");
    assert.equal((await proof()).status, 200);
    assert.equal((await w.act(id, { action: "record_payment", seq: 3, method: "bank_transfer", amount: "900", receivedOn: "2027-01-15" })).status, 200);
    second = (await paymentScreen(w.flow, player))?.second;
    assert.equal(second?.recorded, true); assert.equal(second?.canUpload, false);
    const { results } = await w.database.prepare("SELECT seq, amount_minor FROM plan_payments WHERE submission_id = ? AND recorded_at IS NOT NULL ORDER BY seq").bind(id).all<{ seq: number; amount_minor: number }>();
    assert.deepEqual(results.map(item => [item.seq, item.amount_minor]), [[1, 80000], [2, 80000], [3, 90000]]);
    assert.equal((await proof()).status, 409, "nothing left to pay");
  } finally { await w.proxy.dispose(); }
});
