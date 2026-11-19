import assert from "node:assert/strict";
import test from "node:test";
import { paymentsDetail } from "../src/lib/payments";
import type { LedgerLine, PaymentsDetail } from "../src/lib/payments";
import { approvalActivity, isFigureLine } from "../src/lib/player-approvals";
import type { ApprovalDecisionRecord } from "../src/lib/player-approvals";

/* Plan 0079: the Activity history of an approval page, from decisions, ledger entries and uploads. */
const line = (entryId: string, side: LedgerLine["side"], account: LedgerLine["account"], entryType: LedgerLine["entryType"], amountMinor: number, extra: Partial<LedgerLine>): LedgerLine => ({
  entryId, side, account, amountMinor, currency: "USD", entryType, relatedEntryId: null, paidOn: null, note: null, actorUserId: "u1", createdAt: "2026-10-20T10:00:00.000Z", entryKey: null, ...extra,
});
const pair = (entryId: string, entryType: LedgerLine["entryType"], debit: LedgerLine["account"], credit: LedgerLine["account"], amount: number, extra: Partial<LedgerLine> = {}) => [line(entryId, "debit", debit, entryType, amount, extra), line(entryId, "credit", credit, entryType, amount, extra)];
const price = pair("p", "price", "receivable", "sales", 120000, { createdAt: "2026-10-19T09:00:00.000Z" });
const reported = pair("r1", "payment_reported", "unverified_receipts", "receivable", 50000, { paidOn: "2026-11-06", note: "Bank transfer", createdAt: "2026-10-19T09:00:00.000Z" });
const verified = pair("v1", "payment_verified", "bank", "unverified_receipts", 50000, { relatedEntryId: "r1", paidOn: "2026-11-06", createdAt: "2026-10-21T09:00:00.000Z" });
const reversed = [...pair("x1", "reversal", "unverified_receipts", "bank", 50000, { relatedEntryId: "v1", note: "Bank returned it", actorUserId: "u2", createdAt: "2026-10-22T09:00:00.000Z" }), ...pair("x2", "reversal", "receivable", "unverified_receipts", 50000, { relatedEntryId: "r1", note: "Bank returned it", actorUserId: "u2", createdAt: "2026-10-22T09:00:00.000Z" })];
const edited = [...pair("x3", "reversal", "sales", "receivable", 120000, { relatedEntryId: "p", note: "The program was upgraded", createdAt: "2026-10-23T09:00:00.000Z" }), ...pair("p2", "price", "receivable", "sales", 150000, { entryKey: "price-edit:x3", createdAt: "2026-10-23T09:00:00.000Z" })];
const detail = (lines: LedgerLine[], uploads: { at: string }[] = []): PaymentsDetail => paymentsDetail({ lines, installments: [], plan: "full", submissionStatus: "pending_review", replaced: false, own: false, admin: true, today: "2026-11-06", names: { u1: "Cara Closer", u2: "Ada Admin" }, uploads });
const decision = (over: Partial<ApprovalDecisionRecord> = {}): ApprovalDecisionRecord => ({ id: "d1", decision: "approved", fromStatus: "pending_review", reason: null, actorName: "Ada Admin", decidedAt: "2026-10-24T09:00:00.000Z", paymentCheck: true, ...over });
const activity = (payments: PaymentsDetail | null, decisions: ApprovalDecisionRecord[] = [], readOnly = false) => approvalActivity({ decisions, payments, readOnly });
const titles = (items: ReturnType<typeof activity>) => items.map(item => item.title);

test("each event names its figures, as they appear in its text; an actor's digits are not among them", () => {
  const names = { actorName: "Agent 500" };
  for (const item of activity(detail([...price, ...reported, ...verified, ...edited], [{ at: "2026-10-20T09:00:00.000Z" }]), [decision(names)])) {
    assert.ok(item.figures?.length, item.title);
    for (const part of item.figures!) assert.doesNotMatch(part, /Agent/);
    assert.ok(item.figures!.some(part => item.meta.includes(part)), "the date and time in the meta line");
  }
  const reportedEvent = activity(detail([...price, ...reported])).find(item => item.title === "Payment of $500.00 reported")!;
  assert.ok(reportedEvent.figures!.includes("$500.00"));
  assert.ok(reportedEvent.figures!.some(part => reportedEvent.meta.endsWith(`Paid ${part}`)), "the date paid");
  const price2 = activity(detail([...price, ...edited])).find(item => item.title.startsWith("Price changed"))!;
  assert.ok(price2.figures!.includes("$1,200.00") && price2.figures!.includes("$1,500.00"));
});

test("in the Application details only phone numbers, amounts and dates are figures", () => {
  for (const label of ["WhatsApp", "Total program price", "Total program price (as entered)", "Total program price (current)", "Amount paid", "Payment date"]) assert.equal(isFigureLine(label), true, label);
  for (const label of ["First name", "Last name", "Player email", "Parent email", "Parent name", "Program", "Payment plan", "Currency", "Additional notes", "Form completed by"]) assert.equal(isFigureLine(label), false, label);
});

test("everything is merged newest first, with its title", () => {
  const items = activity(detail([...price, ...reported, ...verified, ...reversed, ...edited], [{ at: "2026-10-20T09:00:00.000Z" }]), [decision()]);
  assert.deepEqual(titles(items), ["Approved", "Price changed from $1,200.00 to $1,500.00", "Payment of $500.00 reversed", "Payment of $500.00 verified", "Player uploaded a payment receipt", "Payment of $500.00 reported"]);
});

test("a reversed verified payment is one event, with the reason; a correction's price reversal is no event", () => {
  const items = activity(detail([...price, ...reported, ...verified, ...reversed]));
  assert.equal(titles(items).filter(title => title.endsWith("reversed")).length, 1);
  assert.equal(items[0].reason, "Bank returned it"); assert.equal(items[0].tone, "danger");
  assert.deepEqual(titles(activity(detail([...price, ...pair("x9", "reversal", "sales", "receivable", 120000, { relatedEntryId: "p", note: "Application corrected and resubmitted." })]))), []);
});

test("the meta line has the actor and the date and time; a reported payment adds its paid date; the reason box has the note and the price reason", () => {
  const items = activity(detail([...price, ...reported, ...verified, ...edited], [{ at: "2026-10-20T09:00:00.000Z" }]));
  const by = (start: string) => items.find(item => item.title.startsWith(start))!;
  assert.match(by("Payment of $500.00 reported").meta, /^Cara Closer · October (18|19|20), 2026.* · Paid November 6, 2026$/);
  assert.equal(by("Payment of $500.00 reported").reason, "Bank transfer");
  assert.match(by("Payment of $500.00 verified").meta, /^Cara Closer · October \d+, 2026[^·]*$/, "a verification has no paid date");
  assert.equal(by("Payment of $500.00 verified").reason, undefined);
  assert.equal(by("Price changed").reason, "The program was upgraded");
  assert.match(by("Player uploaded").meta, /^Player · October \d+, 2026/);
});

test("decisions keep their titles, tones, reasons and the payment tick", () => {
  const [approved] = activity(null, [decision()]);
  assert.equal(approved.title, "Approved"); assert.equal(approved.tone, "success");
  assert.match(approved.meta, /^Ada Admin · .* · Payment verified by approver$/);
  const [sentBack] = activity(null, [decision({ decision: "changes_requested", reason: "Clearer photo", paymentCheck: null })]);
  assert.equal(sentBack.title, "Changes requested"); assert.equal(sentBack.reason, "Clearer photo"); assert.doesNotMatch(sentBack.meta, /Payment verified/);
});

test("a closer's view shows the decision actor as the API sends it and no actor on payment events; the upload is still by the Player", () => {
  const items = activity(detail([...price, ...reported, ...verified, ...reversed, ...edited], [{ at: "2026-10-20T09:00:00.000Z" }]), [decision({ actorName: "Approver" })], true);
  const text = JSON.stringify(items);
  assert.doesNotMatch(text, /Ada Admin|Cara Closer/, "no name from a payment entry");
  assert.match(items.find(item => item.title === "Approved")!.meta, /^Approver · /);
  assert.match(items.find(item => item.title.endsWith("reversed"))!.meta, /^October \d+, 2026/);
  assert.match(items.find(item => item.title.endsWith("reported"))!.meta, /^October \d+, 2026.* · Paid November 6, 2026$/);
  assert.match(items.find(item => item.title.startsWith("Player uploaded"))!.meta, /^Player · /);
});

test("before the payments load, or when they fail, the decisions still show; after a Verify the new detail adds the event", () => {
  assert.deepEqual(titles(activity(null, [decision()])), ["Approved"]);
  assert.deepEqual(activity(null), []);
  assert.equal(activity(detail([...price, ...reported])).length, 1);
  assert.equal(activity(detail([...price, ...reported, ...verified]))[0].title, "Payment of $500.00 verified");
});

test("every event has a distinct id, also with two uploads", () => {
  const ids = activity(detail([...price, ...reported, ...verified], [{ at: "2026-10-20T09:00:00.000Z" }, { at: "2026-10-20T09:00:00.000Z" }]), [decision()]).map(item => item.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("plan 0079: a form amount is one event with no Verify in sight; a link entry says Player, also to a closer, and the upload stays an event", () => {
  const form = [...price, ...pair("r1", "payment_reported", "unverified_receipts", "receivable", 50000, { paidOn: "2026-11-06", entryKey: "open-paid:s", createdAt: "2026-10-19T09:00:00.000Z" }),
    ...pair("v1", "payment_verified", "bank", "unverified_receipts", 50000, { relatedEntryId: "r1", entryKey: "open-verified:s", actorUserId: "system:onboarding-form", note: "The amount paid on the form counts as verified.", createdAt: "2026-10-19T09:00:00.000Z" })];
  const link = pair("l1", "payment_reported", "unverified_receipts", "receivable", 70000, { paidOn: "2026-11-06", entryKey: "link-paid:k", actorUserId: "system:payment-link", createdAt: "2026-10-20T09:00:00.000Z" });
  const at = "2026-10-20T09:00:00.000Z", admin = activity(detail([...form, ...link], [{ at }]));
  assert.deepEqual(new Set(titles(admin)), new Set(["Payment of $500.00 entered on the form, counted as verified", "Payment of $700.00 reported by payment link", "Player uploaded a payment receipt"]));
  assert.equal(admin.length, 3, "no separate verification event");
  assert.match(admin.find(item => item.title.includes("on the form"))!.meta ?? "", /Carla|Paid/);
  const closer = activity(detail([...form, ...link], [{ at }]), [], true);
  assert.match(closer.find(item => item.title.includes("payment link"))!.meta ?? "", /^Player · /);
  assert.doesNotMatch(closer.find(item => item.title.includes("on the form"))!.meta ?? "", /System/);
  const oldVerify = activity(detail([...price, ...reported, ...verified]));
  assert.ok(titles(oldVerify).includes("Payment of $500.00 verified"), "an admin's verification stays an event");
});
