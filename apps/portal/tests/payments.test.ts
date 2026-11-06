import assert from "node:assert/strict";
import test from "node:test";
import { addDays, businessToday, formatMinor, linkEntryMinor, payFigures, historyOf, livePriceEntry, minorToDecimal, parseMinor, paymentStatus, paymentsDetail, postingsFor, priceEditKey, scheduleOf, splitInstallment, summarize, validateSchedule } from "../src/lib/payments";
import type { Installment, InstallmentRow, LedgerLine } from "../src/lib/payments";
import { LEDGER_CHECK_SQL, installmentStatements, loadInstallments, loadLedger, postEntries, postEntry } from "../src/server/payments-ledger";
import type { NewEntry } from "../src/server/payments-ledger";
import { openPortalDb } from "./portal-db";

/*
 * Payments ledger (plan 0037): the pure rules, then the ledger against the local D1. No GHL call exists in these paths.
 */
const AT = "2026-10-20T10:00:00.000Z";

test("minor units: parsed from typed amounts, formatted with at most two decimals, never floats", () => {
  assert.equal(parseMinor("1200"), 120000);
  assert.equal(parseMinor("1,200.50"), 120050);
  assert.equal(parseMinor("0.1"), 10);
  assert.equal(parseMinor("0.07"), 7);
  for (const bad of ["0", "-5", "12.345", "600,00", "abc", ""]) assert.equal(parseMinor(bad), undefined, bad);
  assert.equal(formatMinor(120000, "USD"), "USD 1,200");
  assert.equal(formatMinor(120050, "USD"), "USD 1,200.50");
  assert.equal(formatMinor(5, "EUR"), "EUR 0.05");
  assert.equal(minorToDecimal(120050), "1200.50");
  assert.equal(minorToDecimal(50000), "500.00");
});

test("the 28-day rule is calendar-date arithmetic: month boundary, leap year, year end", () => {
  assert.equal(addDays("2026-01-31", 28), "2026-02-28");
  assert.equal(addDays("2028-02-05", 28), "2028-03-04", "2028 is a leap year");
  assert.equal(addDays("2027-02-05", 28), "2027-03-05", "an ordinary year");
  assert.equal(addDays("2026-12-10", 28), "2027-01-07");
  assert.equal(addDays("2026-12-31", 28), "2027-01-28");
  // The Split installment is due 28 days after the first payment.
  const split = splitInstallment(120000, [{ amountMinor: 50000, paidOn: "2026-01-31" }]);
  assert.deepEqual(split?.installment, { seq: 1, dueDate: "2026-02-28", amountMinor: 70000 });
  assert.equal(splitInstallment(120000, [{ amountMinor: 120000, paidOn: "2026-01-31" }]), null, "a payment that covers the price leaves nothing to schedule");
  assert.equal(splitInstallment(120000, []), null);
  assert.equal(splitInstallment(120000, [{ amountMinor: 20000, paidOn: "2026-03-10" }, { amountMinor: 30000, paidOn: "2026-03-01" }])?.installment.dueDate, "2026-03-29", "the earliest payment is the first one");
});

test("today is the date in the business zone: Asia/Manila is a day ahead of UTC from 16:00 UTC", () => {
  assert.equal(businessToday("Asia/Manila", Date.parse("2026-10-27T15:59:59Z")), "2026-10-27");
  assert.equal(businessToday("Asia/Manila", Date.parse("2026-10-27T16:00:00Z")), "2026-10-28");
  assert.equal(businessToday("Asia/Manila", Date.parse("2026-12-31T20:00:00Z")), "2027-01-01", "across the year end");
  assert.equal(businessToday("UTC", Date.parse("2026-10-27T16:00:00Z")), "2026-10-27");
});

test("postings: each entry type debits and credits the plan's accounts, and a reversal swaps them", () => {
  assert.deepEqual(postingsFor("price"), { debit: "receivable", credit: "sales" });
  assert.deepEqual(postingsFor("payment_reported"), { debit: "unverified_receipts", credit: "receivable" });
  assert.deepEqual(postingsFor("payment_verified"), { debit: "bank", credit: "unverified_receipts" });
  assert.deepEqual(postingsFor("reversal", "payment_verified"), { debit: "unverified_receipts", credit: "bank" });
  assert.deepEqual(postingsFor("reversal", "price"), { debit: "sales", credit: "receivable" });
  assert.throws(() => postingsFor("reversal"));
});

const inst = (dueDate: string, amountMinor: number, seq = 1): Installment => ({ seq, dueDate, amountMinor });
test("Payment Status: Fully Paid, Overdue, Partially Paid, Unverified (first match wins); Full is never overdue", () => {
  const today = "2026-11-10", schedule = [inst("2026-11-09", 70000)];
  const status = (verifiedMinor: number, installments: Installment[] = schedule, priceMinor = 120000, day = today) => paymentStatus({ priceMinor, verifiedMinor, installments, today: day });
  assert.equal(status(120000).status, "Fully Paid");
  assert.equal(status(120000, [inst("2020-01-01", 70000)]).status, "Fully Paid", "paid in full beats a past due date");
  assert.equal(status(0).status, "Overdue", "nothing verified and the installment was due yesterday");
  assert.equal(status(50000).status, "Overdue", "the up-front part is verified but the second payment is late");
  assert.equal(status(50000, schedule, 120000, "2026-11-09").status, "Partially Paid", "due today is not overdue until tomorrow");
  assert.equal(status(0, schedule, 120000, "2026-11-09").status, "Unverified");
  assert.equal(status(50000, [inst("2026-12-01", 70000)]).status, "Partially Paid");
  assert.equal(status(0, []).status, "Unverified", "nothing verified, no schedule (Full): never overdue");
  assert.equal(status(50000, []).status, "Partially Paid", "Full with a partial payment is never overdue either");
  assert.equal(status(0, [], 0).status, "Unverified", "no price known");
  const two = [inst("2026-11-01", 40000, 1), inst("2026-12-01", 30000, 2)];
  assert.equal(status(50000, two).status, "Overdue", "up-front 50000 plus the first 40000 needs 90000: the first installment is uncovered and was due 2026-11-01");
  assert.equal(status(90000, two).status, "Partially Paid", "the first is covered and the second is not due until 2026-12-01");
});

test("Payment Status: an installment is covered by verified money in due-date order; next payment due is the earliest uncovered", () => {
  const items = [inst("2026-12-01", 30000, 2), inst("2026-11-01", 40000, 1)];
  const result = paymentStatus({ priceMinor: 120000, verifiedMinor: 90000, installments: items, today: "2026-10-30" });
  assert.equal(result.upfrontMinor, 50000);
  assert.deepEqual(result.items.map(item => [item.dueDate, item.covered]), [["2026-11-01", true], ["2026-12-01", false]]);
  assert.deepEqual(result.nextDue, inst("2026-12-01", 30000, 2));
  assert.equal(result.status, "Partially Paid");
  assert.equal(paymentStatus({ priceMinor: 120000, verifiedMinor: 0, installments: items, today: "2026-10-30" }).nextDue?.dueDate, "2026-11-01");
});

test("a Custom schedule counts only once approved; a newer revision changes nothing until approved", () => {
  const row = (revision: number, seq: number, dueDate: string, amountMinor: number, requiresApproval: boolean, approvedAt: string | null): InstallmentRow => ({ revision, seq, dueDate, amountMinor, requiresApproval, approvedAt });
  const pending = scheduleOf([row(1, 1, "2026-11-01", 70000, true, null)]);
  assert.deepEqual(pending.effective, []);
  assert.equal(pending.pending?.revision, 1);
  assert.equal(paymentStatus({ priceMinor: 120000, verifiedMinor: 0, installments: pending.effective, today: "2027-01-01" }).status, "Unverified", "a pending schedule never makes a row overdue");
  const approved = scheduleOf([row(1, 1, "2026-11-01", 70000, true, "2026-10-21T00:00:00Z")]);
  assert.equal(approved.effective[0].amountMinor, 70000); assert.equal(approved.pending, null);
  const newer = scheduleOf([row(1, 1, "2026-11-01", 70000, true, "2026-10-21T00:00:00Z"), row(2, 1, "2026-12-01", 30000, true, null), row(2, 2, "2026-12-15", 40000, true, null)]);
  assert.equal(newer.effectiveRevision, 1, "the approved revision still stands");
  assert.equal(newer.pending?.revision, 2); assert.equal(newer.pending?.installments.length, 2);
  const auto = scheduleOf([row(1, 1, "2026-11-01", 70000, false, null), row(2, 1, "2026-11-05", 65000, false, null)]);
  assert.equal(auto.effectiveRevision, 2, "Split revisions need no approval");
});

test("validateSchedule: 1 to 12 rows, real dates, amounts above zero, no more than the price, sorted by due date", () => {
  const ok = validateSchedule([{ dueDate: "2026-12-01", amount: "300" }, { dueDate: "2026-11-01", amount: "400.50" }], 120000);
  assert.ok(ok.ok && ok.installments[0].dueDate === "2026-11-01" && ok.installments[0].seq === 1 && ok.installments[0].amountMinor === 40050);
  assert.equal(validateSchedule([], 120000).ok, false);
  assert.equal(validateSchedule(Array.from({ length: 13 }, () => ({ dueDate: "2026-12-01", amount: "1" })), 120000).ok, false);
  assert.equal(validateSchedule(Array.from({ length: 12 }, () => ({ dueDate: "2026-12-01", amount: "1" })), 120000).ok, true);
  assert.equal(validateSchedule([{ dueDate: "2026-02-30", amount: "1" }], 120000).ok, false, "not a real date");
  assert.equal(validateSchedule([{ dueDate: "2026-12-01", amount: "0" }], 120000).ok, false);
  assert.equal(validateSchedule([{ dueDate: "2026-12-01", amount: "12.345" }], 120000).ok, false);
  const over = validateSchedule([{ dueDate: "2026-12-01", amount: "700" }, { dueDate: "2027-01-01", amount: "500.01" }], 120000);
  assert.ok(!over.ok && /more than the price/.test(over.error));
  assert.equal(validateSchedule([{ dueDate: "2026-12-01", amount: "700" }, { dueDate: "2027-01-01", amount: "500" }], 120000).ok, true, "exactly the price is allowed");
});

async function seedSubmission(database: D1Database, id: string) {
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,submitted_by_user_id) VALUES (?,?,?,?,?,?,?,?,?)")
    .bind(id, AT, AT, AT, `${id}@example.test`, "{}", "[]", "pending_review", "u1").run();
}
const ledgerCheck = async (database: D1Database) => (await database.prepare(LEDGER_CHECK_SQL).all()).results;
const make = (patch: Partial<NewEntry> & Pick<NewEntry, "entryId" | "type">): NewEntry => ({ submissionId: "s1", currency: "USD", amountMinor: 120000, actorUserId: "u1", at: AT, ...patch });
const price = make({ entryId: "price1", type: "price", entryKey: "open-price:s1" });
const report = (entryId: string, amountMinor: number, patch: Partial<NewEntry> = {}) => make({ entryId, type: "payment_reported", amountMinor, paidOn: "2026-10-19", ...patch });
const verify = (entryId: string, of: string, amountMinor: number) => make({ entryId, type: "payment_verified", relatedEntryId: of, amountMinor, paidOn: "2026-10-19" });
const reverse = (entryId: string, of: string, reverses: NewEntry["reverses"], amountMinor: number) => make({ entryId, type: "reversal", relatedEntryId: of, reverses, amountMinor, note: "Entered by mistake" });

test("every entry is two balanced lines, one per side; all four entry types post the right accounts; the check query stays empty", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seedSubmission(database, "s1");
    const results = await postEntries(database, [price, report("r1", 50000), verify("v1", "r1", 50000), reverse("x1", "v1", "payment_verified", 50000)]);
    assert.deepEqual(results, { posted: [true, true, true, true], conflict: false });
    const lines = await loadLedger(database, "s1");
    assert.equal(lines.length, 8);
    for (const id of ["price1", "r1", "v1", "x1"]) {
      const pair = lines.filter(line => line.entryId === id);
      assert.deepEqual(pair.map(line => line.side).sort(), ["credit", "debit"], id);
      assert.equal(pair[0].amountMinor, pair[1].amountMinor, `${id} has equal amounts`);
      for (const field of ["entryType", "relatedEntryId", "paidOn", "note", "actorUserId", "createdAt"] as const) assert.equal(pair[0][field], pair[1][field], `${id}.${field} is the same on both lines`);
    }
    const accounts = (id: string) => Object.fromEntries(lines.filter(line => line.entryId === id).map(line => [line.side, line.account]));
    assert.deepEqual(accounts("price1"), { debit: "receivable", credit: "sales" });
    assert.deepEqual(accounts("r1"), { debit: "unverified_receipts", credit: "receivable" });
    assert.deepEqual(accounts("v1"), { debit: "bank", credit: "unverified_receipts" });
    assert.deepEqual(accounts("x1"), { debit: "unverified_receipts", credit: "bank" }, "the reversal of a verification swaps its sides");
    assert.deepEqual(await ledgerCheck(database), []);
  } finally { await proxy.dispose(); }
});

test("the CHECK constraints refuse an invalid account pair, a bad amount, a verified line on sales, a reversal without a reason", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seedSubmission(database, "s1");
    const insert = (values: Record<string, string | number | null>) => {
      const row = { id: crypto.randomUUID(), entry_id: crypto.randomUUID(), side: "debit", account: "bank", amount_minor: 100, currency: "USD", submission_id: "s1", entry_type: "payment_verified", related_entry_id: "r", actor_user_id: "u1", created_at: AT, note: null, ...values };
      return database.prepare(`INSERT INTO payments(${Object.keys(row).join(",")}) VALUES (${Object.keys(row).map(() => "?").join(",")})`).bind(...Object.values(row)).run();
    };
    await insert({});
    await assert.rejects(insert({ account: "sales", side: "credit" }) , /CHECK/, "a verified line can never post to sales");
    await assert.rejects(insert({ account: "receivable" }), /CHECK/);
    await assert.rejects(insert({ entry_type: "price", related_entry_id: null, account: "bank" }), /CHECK/);
    await assert.rejects(insert({ amount_minor: 0 }), /CHECK/);
    await assert.rejects(insert({ currency: "usd" }), /CHECK/);
    await assert.rejects(insert({ related_entry_id: null }), /CHECK/, "a verification names the entry it confirms");
    await assert.rejects(insert({ entry_type: "reversal", note: null }), /CHECK/, "a reversal needs a reason");
    await assert.rejects(insert({ entry_type: "reversal", note: "   " }), /CHECK/);
    await assert.rejects(insert({ entry_type: "reversal", note: "x", paid_on: "2026-13-45x" }), /CHECK/);
  } finally { await proxy.dispose(); }
});

test("a reversal swaps one entry, cannot be applied twice, and removes the amount from the derived totals", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seedSubmission(database, "s1");
    await postEntries(database, [price, report("r1", 50000)]);
    assert.equal(summarize(await loadLedger(database, "s1")).provisionalMinor, 50000);
    assert.deepEqual(await postEntry(database, reverse("x1", "r1", "payment_reported", 50000)), { posted: true, conflict: false });
    const after = summarize(await loadLedger(database, "s1"));
    assert.equal(after.provisionalMinor, 0); assert.equal(after.reportedMinor, 0); assert.equal(after.unreportedMinor, 120000, "the room for new payments is back");
    assert.equal(historyOf(await loadLedger(database, "s1")).find(row => row.entryId === "r1")?.state, "reversed");
    const again = await postEntry(database, reverse("x2", "r1", "payment_reported", 50000));
    assert.equal(again.conflict, true, "the unique index refuses a second reversal");
    assert.equal((await loadLedger(database, "s1")).length, 6, "and the whole batch is rolled back");
    assert.equal((await postEntry(database, reverse("x3", "r1", "payment_reported", 40000))).posted, false, "a reversal must carry the stored amount");
    assert.equal((await postEntry(database, reverse("x4", "nope", "payment_reported", 50000))).posted, false, "and name an entry that exists");
    assert.deepEqual(await ledgerCheck(database), []);
  } finally { await proxy.dispose(); }
});

test("Remaining Balance counts verified payments only; overpayment and a wrong currency are refused; a payment is verified once", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seedSubmission(database, "s1");
    await postEntries(database, [price, report("r1", 50000)]);
    let figures = summarize(await loadLedger(database, "s1"));
    assert.deepEqual([figures.priceMinor, figures.verifiedMinor, figures.provisionalMinor, figures.remainingMinor], [120000, 0, 50000, 120000], "reported money does not reduce the remaining balance");
    assert.equal((await postEntry(database, verify("v1", "r1", 50000))).posted, true);
    figures = summarize(await loadLedger(database, "s1"));
    assert.deepEqual([figures.verifiedMinor, figures.provisionalMinor, figures.remainingMinor], [50000, 0, 70000]);
    assert.equal((await postEntry(database, verify("v2", "r1", 50000))).conflict, true, "a second verification is refused by the unique index");
    assert.equal((await postEntry(database, report("r2", 70001))).posted, false, "one minor unit over the price");
    assert.equal((await postEntry(database, report("r3", 70000, { currency: "EUR" }))).posted, false, "a currency other than the price's");
    assert.equal((await postEntry(database, report("r4", 70000))).posted, true, "exactly the rest is fine");
    assert.equal((await postEntry(database, report("r5", 1))).posted, false, "the price is now covered by reports");
    figures = summarize(await loadLedger(database, "s1"));
    assert.deepEqual([figures.reportedMinor, figures.remainingMinor, figures.unreportedMinor], [120000, 70000, 0]);
    // A reversed (removed) payment cannot be verified; a payment with a live verification cannot be reversed alone.
    assert.equal((await postEntry(database, reverse("x1", "r4", "payment_reported", 70000))).posted, true);
    assert.equal((await postEntry(database, verify("v3", "r4", 70000))).posted, false, "a removed payment cannot be verified");
    assert.equal((await postEntry(database, reverse("x2", "r1", "payment_reported", 50000))).posted, false, "the verification has to be reversed first");
    assert.deepEqual(await postEntries(database, [reverse("x3", "v1", "payment_verified", 50000), reverse("x4", "r1", "payment_reported", 50000)]), { posted: [true, true], conflict: false });
    assert.deepEqual(summarize(await loadLedger(database, "s1")).verifiedMinor, 0);
    assert.equal((await postEntry(database, verify("v4", "r1", 50000))).posted, false, "a reversed payment is not verified again; post a new one");
    assert.deepEqual(await ledgerCheck(database), []);
  } finally { await proxy.dispose(); }
});

test("a repeated entry key posts nothing the second time (idempotent opening entries), and the price must exist for a payment", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seedSubmission(database, "s1");
    assert.equal((await postEntry(database, report("early", 100))).posted, false, "no price yet");
    assert.equal((await postEntry(database, price)).posted, true);
    assert.equal((await postEntry(database, { ...price, entryId: "price2" })).posted, false, "the key open-price:s1 is taken");
    assert.equal((await loadLedger(database, "s1")).length, 2);
    assert.deepEqual(await ledgerCheck(database), []);
  } finally { await proxy.dispose(); }
});

test("the ledger check query reports an entry that is missing a line", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seedSubmission(database, "s1");
    await database.prepare("INSERT INTO payments(id,entry_id,side,account,amount_minor,currency,submission_id,entry_type,actor_user_id,created_at) VALUES ('l1','lonely','debit','receivable',100,'USD','s1','price','u1',?)").bind(AT).run();
    assert.deepEqual(await ledgerCheck(database), [{ entry_id: "lonely" }]);
  } finally { await proxy.dispose(); }
});

test("installments: unique per revision and seq, checked amounts and dates, an approval is a pair, and rows tied to an entry only go in with it", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seedSubmission(database, "s1");
    const at = AT, base = { submissionId: "s1", actorUserId: "u1", at, requiresApproval: true };
    await database.batch(installmentStatements(database, { ...base, revision: 1, installments: [inst("2026-12-01", 70000)] }));
    await assert.rejects(database.batch(installmentStatements(database, { ...base, revision: 1, installments: [inst("2026-12-02", 1)] })), /UNIQUE/);
    await assert.rejects(database.batch(installmentStatements(database, { ...base, revision: 2, installments: [inst("2026-12-01", 0)] })), /CHECK/);
    await assert.rejects(database.batch(installmentStatements(database, { ...base, revision: 2, installments: [inst("2026/12/01", 5)] })), /CHECK/);
    const rows = await loadInstallments(database, "s1");
    assert.deepEqual(rows, [{ revision: 1, seq: 1, dueDate: "2026-12-01", amountMinor: 70000, requiresApproval: true, approvedAt: null }]);
    // An installment attached to an entry goes in only when that entry did.
    await database.batch(installmentStatements(database, { ...base, revision: 2, installments: [inst("2026-12-09", 5)], guardEntryId: "ghost" }));
    assert.equal((await loadInstallments(database, "s1")).length, 1);
    // The approval fields come as a pair.
    await assert.rejects(database.prepare("UPDATE payment_installments SET approved_at = ? WHERE revision = 1").bind(AT).run(), /CHECK/);
  } finally { await proxy.dispose(); }
});

test("detail for a viewer: Add payment is offered, disabled or hidden by what is verified and reported; verify and reverse follow the role", () => {
  const line = (entryId: string, side: LedgerLine["side"], account: LedgerLine["account"], entryType: LedgerLine["entryType"], amountMinor: number, extra: Partial<LedgerLine> = {}): LedgerLine => ({
    entryId, side, account, amountMinor, currency: "USD", entryType, relatedEntryId: null, paidOn: "2026-10-19", note: null, actorUserId: "u1", createdAt: AT, entryKey: null, ...extra,
  });
  const pair = (entryId: string, entryType: LedgerLine["entryType"], debit: LedgerLine["account"], credit: LedgerLine["account"], amount: number, extra: Partial<LedgerLine> = {}) => [line(entryId, "debit", debit, entryType, amount, extra), line(entryId, "credit", credit, entryType, amount, extra)];
  const lines = [...pair("p", "price", "receivable", "sales", 120000), ...pair("r1", "payment_reported", "unverified_receipts", "receivable", 50000)];
  const view = (over: Partial<Parameters<typeof paymentsDetail>[0]> = {}) => paymentsDetail({ lines, installments: [], plan: "full", submissionStatus: "pending_review", replaced: false, own: true, admin: false, today: "2026-10-27", names: { u1: "Ann" }, ...over });
  const closer = view();
  assert.equal(closer.can.add, "yes"); assert.equal(closer.can.maxMinor, 70000);
  assert.deepEqual(closer.entries.map(row => [row.kind, row.state, row.enteredBy, row.canVerify, row.canReverse]), [["payment", "provisional", "Ann", false, true]]);
  assert.equal(view({ admin: true }).entries[0].canVerify, true);
  assert.equal(view({ submissionStatus: "rejected" }).can.add, "no"); assert.equal(view({ submissionStatus: "changes_requested" }).can.add, "no");
  assert.equal(view({ replaced: true }).can.add, "no"); assert.equal(view({ own: false }).can.add, "no");
  const covered = view({ lines: [...lines, ...pair("r2", "payment_reported", "unverified_receipts", "receivable", 70000)] });
  assert.equal(covered.can.add, "covered", "reported payments cover the price and wait for verification");
  const verified = view({ lines: [...lines, ...pair("r2", "payment_reported", "unverified_receipts", "receivable", 70000), ...pair("v1", "payment_verified", "bank", "unverified_receipts", 50000, { relatedEntryId: "r1" }), ...pair("v2", "payment_verified", "bank", "unverified_receipts", 70000, { relatedEntryId: "r2" })] });
  assert.equal(verified.can.add, "no"); assert.equal(verified.status, "Fully Paid");
  const verifiedRow = verified.entries.find(row => row.entryId === "r1");
  assert.equal(verifiedRow?.state, "verified"); assert.equal(verifiedRow?.canReverse, false, "a closer cannot reverse a verified payment");
  assert.equal(paymentsDetail({ lines: verified.entries.length ? [...lines, ...pair("v1", "payment_verified", "bank", "unverified_receipts", 50000, { relatedEntryId: "r1" })] : [], installments: [], plan: "full", submissionStatus: "approved", replaced: false, own: true, admin: true, today: "2026-10-27", names: {} }).entries[0].canReverse, true, "an admin can");
  assert.equal(view({ plan: "custom" }).can.propose, true); assert.equal(view().can.propose, false);
  assert.equal(view({ lines: [] }).can.add, "no", "no price, nothing to pay");
});

/** A price edit as the service posts it: the reversal of the price entry `of`, then the new price entry that goes in only after it. */
test("a reversal says what it reverses, an upload lists only its time, and uploads change no figure (plan 0079)", () => {
  const line = (entryId: string, side: LedgerLine["side"], account: LedgerLine["account"], entryType: LedgerLine["entryType"], amountMinor: number, extra: Partial<LedgerLine> = {}): LedgerLine => ({
    entryId, side, account, amountMinor, currency: "USD", entryType, relatedEntryId: null, paidOn: null, note: null, actorUserId: "u1", createdAt: AT, entryKey: null, ...extra,
  });
  const pair = (entryId: string, entryType: LedgerLine["entryType"], debit: LedgerLine["account"], credit: LedgerLine["account"], amount: number, extra: Partial<LedgerLine> = {}) => [line(entryId, "debit", debit, entryType, amount, extra), line(entryId, "credit", credit, entryType, amount, extra)];
  const lines = [
    ...pair("p", "price", "receivable", "sales", 120000), ...pair("r1", "payment_reported", "unverified_receipts", "receivable", 50000), ...pair("v1", "payment_verified", "bank", "unverified_receipts", 50000, { relatedEntryId: "r1" }),
    ...pair("x1", "reversal", "unverified_receipts", "bank", 50000, { relatedEntryId: "v1", note: "n" }), ...pair("x2", "reversal", "receivable", "unverified_receipts", 50000, { relatedEntryId: "r1", note: "n" }),
    ...pair("x3", "reversal", "sales", "receivable", 120000, { relatedEntryId: "p", note: "n" }),
  ];
  const view = (over: Partial<Parameters<typeof paymentsDetail>[0]> = {}) => paymentsDetail({ lines, installments: [], plan: "full", submissionStatus: "pending_review", replaced: false, own: false, admin: true, today: "2026-10-27", names: {}, ...over });
  const of = (id: string, detail = view()) => detail.entries.find(row => row.entryId === id);
  assert.deepEqual(["x1", "x2", "x3"].map(id => of(id)?.reverses), ["verification", "payment", "price"]);
  assert.equal(of("r1")?.reverses, undefined, "only a reversal says so");
  const edited = view({ lines: [...lines.slice(0, 4), ...pair("x4", "reversal", "sales", "receivable", 120000, { relatedEntryId: "p", note: "n" }), ...pair("p2", "price", "receivable", "sales", 150000, { entryKey: priceEditKey("x4") })] });
  assert.equal(of("x4", edited)?.kind, "price_change"); assert.equal(of("x4", edited)?.reverses, undefined, "a price edit is its own kind");
  assert.deepEqual(view().uploads, [], "no uploads by default");
  const uploaded = view({ uploads: [{ at: AT }, { at: "2026-10-22T10:00:00.000Z" }] });
  assert.deepEqual(uploaded.uploads, [{ at: AT }, { at: "2026-10-22T10:00:00.000Z" }]);
  assert.deepEqual(uploaded.summary, view().summary, "an upload moves no money"); assert.deepEqual(uploaded.entries, view().entries);
});

const edit = (n: number, of: string, oldMinor: number, newMinor: number, patch: Partial<NewEntry> = {}): NewEntry[] => [
  make({ entryId: `edit${n}`, type: "reversal", reverses: "price", relatedEntryId: of, amountMinor: oldMinor, note: "Typo in the price", priceEdit: { newPriceMinor: newMinor }, ...patch }),
  make({ entryId: `price${n + 1}`, type: "price", amountMinor: newMinor, entryKey: priceEditKey(`edit${n}`), after: `edit${n}`, currency: patch.currency ?? "USD" }),
];
const figures = async (database: D1Database) => { const sum = summarize(await loadLedger(database, "s1")); return [sum.priceMinor, sum.reportedMinor, sum.unreportedMinor, sum.remainingMinor]; };

test("a price edit reverses the live price and posts the new one in one balanced batch, even with payments reported; the old rule still blocks a plain price reversal", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seedSubmission(database, "s1");
    await postEntries(database, [price, report("r1", 50000), verify("v1", "r1", 50000)]);
    assert.equal((await postEntry(database, reverse("plain", "price1", "price", 120000))).posted, false, "without the price edit flag a live payment still blocks reversing the price");
    assert.deepEqual(await postEntries(database, edit(1, "price1", 120000, 150000)), { posted: [true, true], conflict: false });
    assert.deepEqual(await figures(database), [150000, 50000, 100000, 100000], "price 1,500, reported 500 (verified), room 1,000, remaining = price - verified");
    const lines = await loadLedger(database, "s1");
    assert.deepEqual(lines.filter(line => line.entryId === "edit1").map(line => [line.side, line.account, line.amountMinor, line.note, line.actorUserId]), [["debit", "sales", 120000, "Typo in the price", "u1"], ["credit", "receivable", 120000, "Typo in the price", "u1"]]);
    assert.deepEqual(lines.filter(line => line.entryId === "price2").map(line => [line.side, line.account, line.amountMinor, line.entryKey]), [["debit", "receivable", 150000, "price-edit:edit1"], ["credit", "sales", 150000, "price-edit:edit1"]]);
    assert.equal(livePriceEntry(lines)?.entryId, "price2"); assert.equal(livePriceEntry(lines)?.amountMinor, 150000);
    assert.equal(lines.find(line => line.entryKey === "open-price:s1")?.entryId, "price1", "the opening key is untouched");
    assert.deepEqual(await ledgerCheck(database), [], "debits equal credits for every entry");
    // A payment up to the new price goes in; the old room was only 700.
    assert.equal((await postEntry(database, report("r2", 100000))).posted, true);
    assert.equal((await postEntry(database, report("r3", 1))).posted, false);
  } finally { await proxy.dispose(); }
});

test("a refused price edit writes nothing: below the reported payments (verified or not), the same price, zero, a decided or replaced submission, another currency", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seedSubmission(database, "s1");
    await postEntries(database, [price, report("r1", 50000), report("r2", 30000), verify("v1", "r1", 50000)]);
    const before = (await loadLedger(database, "s1")).length;
    const refuse = async (label: string, entries: NewEntry[]) => {
      assert.deepEqual(await postEntries(database, entries), { posted: [false, false], conflict: false }, label);
      assert.equal((await loadLedger(database, "s1")).length, before, `${label}: the reversal was not left behind without its price`);
    };
    await refuse("one unit below the reported total (500 verified + 300 unverified)", edit(1, "price1", 120000, 79999));
    await refuse("same price", edit(2, "price1", 120000, 120000));
    await refuse("zero", edit(3, "price1", 120000, 0));
    await refuse("another currency than the price entry", edit(4, "price1", 120000, 150000, { currency: "EUR" }));
    await refuse("a wrong stored amount", edit(5, "price1", 110000, 150000));
    await database.prepare("UPDATE onboarding_submissions SET status='approved', ghl_contact_id='contact-1' WHERE id='s1'").run();
    await refuse("approved", edit(6, "price1", 120000, 150000));
    await database.prepare("UPDATE onboarding_submissions SET status='rejected' WHERE id='s1'").run();
    await refuse("rejected", edit(7, "price1", 120000, 150000));
    await database.prepare("UPDATE onboarding_submissions SET status='changes_requested' WHERE id='s1'").run();
    await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,submitted_by_user_id,resubmitted_from) VALUES ('s2',?,?,?,'s2@example.test','{}','[]','pending_review','u1','s1')").bind(AT, AT, AT).run();
    await refuse("replaced by a correction", edit(8, "price1", 120000, 150000));
    await database.prepare("DELETE FROM onboarding_submissions WHERE id='s2'").run();
    assert.deepEqual(await postEntries(database, edit(9, "price1", 120000, 80000)), { posted: [true, true], conflict: false }, "exactly the reported total is allowed, and changes requested is editable");
    assert.deepEqual(await figures(database), [80000, 80000, 0, 30000]);
    assert.deepEqual(await ledgerCheck(database), []);
  } finally { await proxy.dispose(); }
});

test("a second price edit reverses the first edit's price; a stale edit of the already reversed price and a double click are refused whole", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seedSubmission(database, "s1");
    await postEntries(database, [price, report("r1", 50000)]);
    assert.equal((await postEntries(database, edit(1, "price1", 120000, 150000))).posted.every(Boolean), true);
    assert.equal((await postEntries(database, edit(2, "price2", 150000, 90000))).posted.every(Boolean), true);
    const lines = await loadLedger(database, "s1"), live = livePriceEntry(lines);
    assert.deepEqual([live?.entryId, live?.amountMinor], ["price3", 90000]);
    assert.deepEqual(historyOf(lines).filter(row => row.kind === "reversal").map(row => [row.entryId, row.relatedEntryId, row.amountMinor]), [["edit1", "price1", 120000], ["edit2", "price2", 150000]]);
    assert.deepEqual(await figures(database), [90000, 50000, 40000, 90000]);
    const before = lines.length;
    // Someone else still holds the first price: it is reversed already, so the edit is refused whole (the guard, then the unique index).
    assert.deepEqual(await postEntries(database, edit(3, "price1", 120000, 100000)), { posted: [false, false], conflict: false });
    assert.deepEqual(await postEntries(database, edit(4, "price1", 120000, 100000, { priceEdit: undefined })), { posted: [false, false], conflict: false });
    // A reversal id that exists already hits the unique index: the whole batch rolls back, the reversal included.
    const clash = await postEntries(database, [make({ entryId: "edit2", type: "reversal", reverses: "price", relatedEntryId: "price3", amountMinor: 90000, note: "again", priceEdit: { newPriceMinor: 95000 } }), make({ entryId: "price9", type: "price", amountMinor: 95000, entryKey: priceEditKey("edit9"), after: "edit2" })]);
    assert.equal(clash.conflict, true);
    assert.equal((await loadLedger(database, "s1")).length, before, "nothing was written");
    assert.deepEqual(await ledgerCheck(database), []);
  } finally { await proxy.dispose(); }
});

test("the detail shows a price edit as one Price corrected row; a plain price reversal stays a reversal; Edit price follows role, status and price", () => {
  const line = (entryId: string, side: LedgerLine["side"], account: LedgerLine["account"], entryType: LedgerLine["entryType"], amountMinor: number, extra: Partial<LedgerLine> = {}): LedgerLine => ({
    entryId, side, account, amountMinor, currency: "USD", entryType, relatedEntryId: null, paidOn: null, note: null, actorUserId: "u1", createdAt: AT, entryKey: null, ...extra,
  });
  const pair = (entryId: string, entryType: LedgerLine["entryType"], debit: LedgerLine["account"], credit: LedgerLine["account"], amount: number, extra: Partial<LedgerLine> = {}) => [line(entryId, "debit", debit, entryType, amount, extra), line(entryId, "credit", credit, entryType, amount, extra)];
  const base = pair("p1", "price", "receivable", "sales", 120000);
  const edited = [...base, ...pair("x1", "reversal", "sales", "receivable", 120000, { relatedEntryId: "p1", note: "Typo" }), ...pair("p2", "price", "receivable", "sales", 150000, { entryKey: "price-edit:x1" })];
  const view = (lines: LedgerLine[], over: Partial<Parameters<typeof paymentsDetail>[0]> = {}) => paymentsDetail({ lines, installments: [], plan: "full", submissionStatus: "pending_review", replaced: false, own: false, admin: true, today: "2026-10-27", names: { u1: "Ada" }, ...over });
  const detail = view(edited);
  assert.deepEqual(detail.entries.map(row => [row.kind, row.previousMinor, row.amountMinor, row.note, row.enteredBy, row.canVerify, row.canReverse]), [["price_change", 120000, 150000, "Typo", "Ada", false, false]]);
  assert.equal(detail.summary.priceMinor, 150000);
  assert.deepEqual(view([...base, ...pair("x1", "reversal", "sales", "receivable", 120000, { relatedEntryId: "p1", note: "Corrected" })]).entries.map(row => row.kind), ["reversal"], "a correction's reversal has no new price after it");
  const can = (over: Partial<Parameters<typeof paymentsDetail>[0]>) => view(base, over).can.editPrice;
  assert.deepEqual([can({}), can({ submissionStatus: "changes_requested" }), can({ submissionStatus: "approved" }), can({ submissionStatus: "rejected" }), can({ replaced: true }), can({ admin: false, own: true })], [true, true, false, false, false, false]);
  assert.equal(view([]).can.editPrice, false, "no price, nothing to edit");
});

test("plan 0079: what an upload posts and what the pay page shows agree, and nothing counts twice", () => {
  const entry = (entryId: string, entryType: LedgerLine["entryType"], debit: LedgerLine["account"], credit: LedgerLine["account"], amountMinor: number, extra: Partial<LedgerLine> = {}): LedgerLine[] => (["debit", "credit"] as const).map(side => ({
    entryId, side, account: side === "debit" ? debit : credit, amountMinor, currency: "USD", entryType, relatedEntryId: null, paidOn: null, note: null, actorUserId: "u1", createdAt: AT, entryKey: null, ...extra,
  }));
  const price = entry("p", "price", "receivable", "sales", 120000), paid = entry("r1", "payment_reported", "unverified_receipts", "receivable", 50000);
  const link = entry("l1", "payment_reported", "unverified_receipts", "receivable", 70000, { entryKey: "link-paid:k" });
  const figures = (lines: LedgerLine[]) => { const page = payFigures(lines); return [linkEntryMinor(lines), page?.paidMinor, page?.remainingMinor]; };
  assert.deepEqual(figures([]), [0, undefined, undefined], "no price: nothing to post and no figures");
  assert.deepEqual(figures(price), [120000, 0, 120000], "nothing paid");
  assert.deepEqual(figures([...price, ...paid]), [70000, 50000, 70000], "an old provisional amount counts as reported, so the balance excludes it");
  assert.deepEqual(figures([...price, ...entry("r2", "payment_reported", "unverified_receipts", "receivable", 120000)]), [0, 120000, 0], "zero balance");
  assert.deepEqual(figures([...price, ...paid, ...link]), [0, 50000, 70000], "a link entry waiting for an admin: no second entry, and the balance has not fallen");
  const verified = [...price, ...paid, ...link, ...entry("v1", "payment_verified", "bank", "unverified_receipts", 70000, { relatedEntryId: "l1" })];
  assert.deepEqual(figures(verified), [0, 120000, 0], "verified: it falls");
  const reversed = [...price, ...paid, ...link, ...entry("x1", "reversal", "receivable", "unverified_receipts", 70000, { relatedEntryId: "l1", note: "Wrong amount" })];
  assert.deepEqual(figures(reversed), [70000, 50000, 70000], "reversed: the next upload posts again");
});
