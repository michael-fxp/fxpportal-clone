import assert from "node:assert/strict";
import test from "node:test";
import { TARGETS, nextStep } from "../src/lib/approval-review";
import type { ReviewTarget, StepContext } from "../src/lib/approval-review";
import { planReview } from "../src/server/payment-flow";
import type { PlanReview } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

/*
 * Issue #656: the one next action in the summary of /approvals/<id>. `nextStep` is a pure function over the review: funds reviewers get what waits for them first (in the order of the
 * rule table), everyone then gets where the plan stands, and the answer is never empty. Fictional seed data only.
 */
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const NOTHING_WAITS: StepContext = { planChangeWaiting: false };
const CHANGE_WAITS: StepContext = { planChangeWaiting: true };
/** The review's clock is the seed's clock, so "expired" and "open" mean the same on every day the test runs. */
const NOW = "2026-11-24T02:00:00.000Z", CLOCK = { nowMs: Date.parse(NOW), zone: "UTC" };

async function reviews(state: SeedState): Promise<{ staff: PlanReview; viewer: PlanReview }> {
  const opened = await openPortalDb(), { database } = opened;
  try {
    await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
    await run(database, seedPlayerSql(state, { passwordHash: "hash", now: NOW, offerExpiresOn: "2026-11-30" }));
    const staff = (await planReview(database, seedSubmissionId(state), { id: "lore", reviewer: true, approver: false }, CLOCK))!;
    const viewer = (await planReview(database, seedSubmissionId(state), { id: "lore", reviewer: false, approver: false }, CLOCK))!;
    return { staff, viewer };
  } finally { await opened.proxy.dispose(); }
}

type Row = { name: string; state: SeedState; viewer?: "staff" | "viewer"; change?: (review: PlanReview) => PlanReview; context?: StepContext; expected: { tone: "act" | "wait" | "done"; title: string; action?: { label: string; target: ReviewTarget } } };
const checked = (review: PlanReview) => ({ ...review, payments: review.payments.map(payment => ({ ...payment, checkedAt: payment.checkedAt ?? "2026-11-24T03:00:00Z" })) });
const ROWS: readonly Row[] = [
  { name: "awaiting payment, offer open: the player has to pay and there is nothing to press (Change plan is not the default)", state: "awaiting_payment", expected: { tone: "wait", title: "Waiting for the player to pay." } },
  { name: "awaiting payment, offer open, for a viewer who is not a funds reviewer: the same standing", state: "awaiting_payment", viewer: "viewer", expected: { tone: "wait", title: "Waiting for the player to pay." } },
  { name: "expired offer: the player cannot pay, so the team sets a new expiry date", state: "expired", expected: { tone: "act", title: "The offer expired. The player cannot pay.", action: { label: "Set a new expiry date", target: TARGETS.expiry } } },
  { name: "expired offer, the player asked to open it again (a request not yet used)", state: "expired", change: review => ({ ...review, reopenRequestedAt: "2026-11-24T01:00:00Z", reopenedAt: null }),
    expected: { tone: "act", title: "The offer expired and the player asked to open it again.", action: { label: "Set a new expiry date", target: TARGETS.expiry } } },
  { name: "expired offer, the one reopen already used: the plain expired line", state: "expired", change: review => ({ ...review, reopenRequestedAt: "2026-11-20T01:00:00Z", reopenedAt: "2026-11-20T02:00:00Z" }),
    expected: { tone: "act", title: "The offer expired. The player cannot pay.", action: { label: "Set a new expiry date", target: TARGETS.expiry } } },
  { name: "expired offer for a viewer who cannot set a date: told, with no button", state: "expired", viewer: "viewer", change: review => ({ ...review, canSetExpiry: false }), expected: { tone: "act", title: "The offer expired. The player cannot pay." } },
  { name: "a plan change waits, the viewer is the funds approver: the decision is the next action, and it outranks an expired offer", state: "expired", change: review => ({ ...review, approver: true }), context: CHANGE_WAITS,
    expected: { tone: "act", title: "A plan change waits for your decision.", action: { label: "Decide on the plan change", target: TARGETS.planApproval } } },
  { name: "a plan change waits, the viewer is a funds reviewer but not the approver: waits, and can read the request", state: "awaiting_payment", change: review => ({ ...review, approver: false }), context: CHANGE_WAITS,
    expected: { tone: "wait", title: "A plan change waits for the funds approver.", action: { label: "See the request", target: TARGETS.planApproval } } },
  { name: "a plan change waits, the viewer is not a funds reviewer: the same", state: "awaiting_payment", viewer: "viewer", context: CHANGE_WAITS,
    expected: { tone: "wait", title: "A plan change waits for the funds approver.", action: { label: "See the request", target: TARGETS.planApproval } } },
  { name: "a custom split waits and the viewer is not a funds reviewer: no letter has gone, so it is not the player who is waited for", state: "awaiting_payment", viewer: "viewer",
    change: review => ({ ...review, split: { custom: true, approvedAt: null, declinedAt: null } as PlanReview["split"] }),
    expected: { tone: "wait", title: "A split plan waits for a funds reviewer.", action: { label: "See the split", target: TARGETS.split } } },
  { name: "a setup email did not send and the viewer is not a funds reviewer: told who retries it", state: "awaiting_payment", viewer: "viewer", change: review => ({ ...review, activationFailedAt: "2026-11-24T01:00:00Z" }),
    expected: { tone: "wait", title: "A setup email did not send. A funds reviewer retries it." } },
  { name: "the welcome email did not send and the viewer is not a funds reviewer: the same", state: "awaiting_payment", viewer: "viewer", change: review => ({ ...review, welcomeFailedAt: "2026-11-24T01:00:00Z" }),
    expected: { tone: "wait", title: "A setup email did not send. A funds reviewer retries it." } },
  // Issue #690: there is no Proof checked button any more (Funds Received stamps the proof), so a proof that waits is one next action, checked or not.
  { name: "first payment proof waits: Verify proof & confirm deposit, in the Proof & Funds Received card", state: "proof_uploaded", expected: { tone: "act", title: "Verify proof & confirm deposit", action: { label: "Review", target: TARGETS.proofs } } },
  { name: "first payment proof already checked: the same next action", state: "proof_uploaded", change: checked,
    expected: { tone: "act", title: "Verify proof & confirm deposit", action: { label: "Review", target: TARGETS.proofs } } },
  { name: "second payment proof waits: it is recorded in the second payment card, not the first-payment form", state: "second_proof_uploaded", expected: { tone: "act", title: "Verify proof & record the payment", action: { label: "Review", target: TARGETS.second } } },
  { name: "second payment proof already checked: the same next action", state: "second_proof_uploaded", change: checked,
    expected: { tone: "act", title: "Verify proof & record the payment", action: { label: "Review", target: TARGETS.second } } },
];

test("the next action over every state: the standing, who has to act, and where the button leads", async () => {
  for (const row of ROWS) {
    const { staff, viewer } = await reviews(row.state);
    const base = row.viewer === "viewer" ? viewer : staff;
    assert.deepEqual(nextStep(row.change ? row.change(base) : base, row.context ?? NOTHING_WAITS), row.expected, row.name);
  }
});

test("a viewer without the right gets no expiry button on an open offer, and the expired seed is expired by the review's own flag", async () => {
  const open = await reviews("awaiting_payment"), expired = await reviews("expired");
  assert.deepEqual([open.staff.offerExpired, open.viewer.offerExpired, expired.staff.offerExpired, expired.viewer.offerExpired], [false, false, true, true]);
  assert.equal(nextStep({ ...open.staff, canSetExpiry: true }, NOTHING_WAITS).action, undefined, "canSetExpiry alone is not a next action");
});

test("a proof waits: a funds reviewer is led to the proofs card, anyone else is told who handles it and gets no button", async () => {
  const { staff, viewer } = await reviews("proof_uploaded");
  assert.deepEqual(nextStep(staff, NOTHING_WAITS), { tone: "act", title: "Verify proof & confirm deposit", action: { label: "Review", target: TARGETS.proofs } });
  assert.deepEqual(nextStep(viewer, NOTHING_WAITS), { tone: "wait", title: "A funds reviewer handles the payment." });
});

test("a checked proof is still a proof that waits; a recorded payment asks for Funds Received, or Accept as paid in full inside the tolerance", async () => {
  const { staff } = await reviews("proof_uploaded");
  const checked = { ...staff, payments: staff.payments.map(payment => ({ ...payment, checkedAt: payment.checkedAt ?? "2026-11-24T03:00:00Z" })) };
  assert.deepEqual(nextStep(checked, NOTHING_WAITS).action, { label: "Review", target: TARGETS.proofs });
  const recorded = { ...staff, payments: staff.payments.map(payment => ({ ...payment, recordedAt: "2026-11-24T03:00:00Z" })), canFundsReceived: true };
  assert.deepEqual(nextStep(recorded, NOTHING_WAITS).action, { label: "Funds Received", target: TARGETS.funds });
  assert.deepEqual(nextStep({ ...recorded, acceptAsPaid: true }, NOTHING_WAITS), { tone: "act", title: "The payment is within the tolerance.", action: { label: "Accept as paid in full", target: TARGETS.funds } });
});

test("a card request is answered in the card card; once the link is sent the player has to pay it", async () => {
  const { staff } = await reviews("card_requested");
  assert.deepEqual(nextStep(staff, NOTHING_WAITS).action, { label: "Answer the card request", target: TARGETS.card });
  const sent = await reviews("card_link_sent");
  assert.deepEqual(nextStep(sent.staff, NOTHING_WAITS), { tone: "wait", title: "Waiting for the player to pay by card." });
});

test("funds received: nothing left to do, or the second payment while it is not recorded", async () => {
  const done = await reviews("funds_received");
  assert.deepEqual(nextStep(done.staff, NOTHING_WAITS), { tone: "done", title: "Funds received. Nothing left to do here." });
  assert.equal(nextStep({ ...done.staff, clubOutreachStartedAt: "2026-11-25T00:00:00Z" }, NOTHING_WAITS).title, "Paid in full. Nothing left to do here.");
  const split = await reviews("funds_received_split");
  assert.deepEqual(nextStep(split.staff, NOTHING_WAITS).action, { label: "Record the second payment", target: TARGETS.second });
  assert.deepEqual(nextStep(split.viewer, NOTHING_WAITS), { tone: "wait", title: "Waiting for the second payment." });
});

test("the rule order: a failed email, a failed GHL update and a split decision outrank a proof; the first rule that holds wins", async () => {
  const { staff } = await reviews("proof_uploaded");
  const emailFailed = { ...staff, welcomeFailedAt: "2026-11-24T03:00:00Z" };
  const both = { ...emailFailed, ghlFailed: [{} as PlanReview["ghlFailed"][number]] };
  assert.deepEqual(nextStep(emailFailed, NOTHING_WAITS).action, { label: "Retry the email", target: TARGETS.needsAction });
  assert.deepEqual(nextStep({ ...staff, ghlFailed: both.ghlFailed }, NOTHING_WAITS).action, { label: "Fix the GHL update", target: TARGETS.ghl });
  assert.equal(nextStep(both, NOTHING_WAITS).action?.label, "Retry the email", "the email rule is earlier in the table than the GHL rule");
  const splitWaiting = { ...both, split: { custom: true, approvedAt: null, declinedAt: null, schedule: [] } as unknown as PlanReview["split"] };
  assert.deepEqual(nextStep(splitWaiting, NOTHING_WAITS), { tone: "act", title: "Approve split", action: { label: "Review", target: TARGETS.split } });
  // A Custom plan (a dated schedule) is approved by the funds approver only: a funds reviewer is told so, and can still open the card to read it and decline it.
  const custom = { ...splitWaiting, split: { ...splitWaiting.split!, schedule: [{ seq: 1, amount: "€900.00", dueOn: "2026-12-01" }] } };
  assert.equal(nextStep(custom, NOTHING_WAITS).title, "A split plan waits for the funds approver.");
  assert.equal(nextStep({ ...custom, approver: true }, NOTHING_WAITS).title, "Approve split");
});

test("never empty: a status no rule names says so in words, with no button, for staff and viewer alike", async () => {
  const { staff, viewer } = await reviews("awaiting_payment");
  for (const review of [staff, viewer]) {
    const step = nextStep({ ...review, status: "terms", statusLabel: "Terms", canSetExpiry: false } as PlanReview, NOTHING_WAITS);
    assert.deepEqual(step, { tone: "wait", title: "Terms. Nothing to do yet." });
  }
});

test("every target names an anchor the page renders: the table is the one place an id is written", () => {
  for (const [name, target] of Object.entries(TARGETS)) assert.match(target.anchor, /^review-[a-z-]+$/, name);
  for (const target of [TARGETS.planChange, TARGETS.expiry, TARGETS.adjustDue]) assert.equal(target.anchor, "review-adjust", "the three rarely used forms sit under one heading");
});
