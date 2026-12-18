import assert from "node:assert/strict";
import test from "node:test";
import { TARGETS, nextStep } from "../src/lib/approval-review";
import type { StepContext } from "../src/lib/approval-review";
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
const NO_CHANGE: StepContext = { changePlan: false };

async function reviews(state: SeedState): Promise<{ staff: PlanReview; viewer: PlanReview }> {
  const opened = await openPortalDb(), { database } = opened;
  try {
    await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
    await run(database, seedPlayerSql(state, { passwordHash: "hash", now: "2026-11-24T02:00:00.000Z", offerExpiresOn: "2026-11-30" }));
    const staff = (await planReview(database, seedSubmissionId(state), { id: "lore", reviewer: true }))!;
    const viewer = (await planReview(database, seedSubmissionId(state), { id: "lore", reviewer: false }))!;
    return { staff, viewer };
  } finally { await opened.proxy.dispose(); }
}

test("awaiting payment: the player has to pay; a closer who may change the plan gets Change plan, anyone else with the right gets a new expiry date", async () => {
  const { staff, viewer } = await reviews("awaiting_payment");
  const step = nextStep(staff, NO_CHANGE);
  assert.deepEqual([step.tone, step.title], ["wait", "Waiting for the player to pay."]);
  assert.deepEqual(step.action, { label: "Set a new expiry date", target: TARGETS.expiry });
  assert.deepEqual(nextStep(staff, { changePlan: true }).action, { label: "Change plan", target: TARGETS.planChange });
  assert.deepEqual(nextStep(viewer, NO_CHANGE).title, "Waiting for the player to pay.", "a viewer who is not a funds reviewer reads the same standing");
  assert.deepEqual(nextStep({ ...staff, canSetExpiry: false }, NO_CHANGE).action, undefined, "no button where there is nothing to press");
});

test("a proof waits: a funds reviewer is led to the proofs card, anyone else is told who handles it and gets no button", async () => {
  const { staff, viewer } = await reviews("proof_uploaded");
  assert.deepEqual(nextStep(staff, NO_CHANGE), { tone: "act", title: "A proof of payment waits to be checked.", action: { label: "Check the proof", target: TARGETS.proofs } });
  assert.deepEqual(nextStep(viewer, NO_CHANGE), { tone: "wait", title: "A funds reviewer handles the payment." });
});

test("a checked proof asks for the amount; a recorded payment asks for Funds received, or Accept as paid in full inside the tolerance", async () => {
  const { staff } = await reviews("proof_uploaded");
  const checked = { ...staff, payments: staff.payments.map(payment => ({ ...payment, checkedAt: payment.checkedAt ?? "2026-11-24T03:00:00Z" })) };
  assert.deepEqual(nextStep(checked, NO_CHANGE).action, { label: "Record the payment", target: TARGETS.proofs });
  const recorded = { ...staff, payments: staff.payments.map(payment => ({ ...payment, recordedAt: "2026-11-24T03:00:00Z" })), canFundsReceived: true };
  assert.deepEqual(nextStep(recorded, NO_CHANGE).action, { label: "Tick Funds received", target: TARGETS.funds });
  assert.deepEqual(nextStep({ ...recorded, acceptAsPaid: true }, NO_CHANGE), { tone: "act", title: "The payment is within the tolerance.", action: { label: "Accept as paid in full", target: TARGETS.funds } });
});

test("a card request is answered in the card card; once the link is sent the player has to pay it", async () => {
  const { staff } = await reviews("card_requested");
  assert.deepEqual(nextStep(staff, NO_CHANGE).action, { label: "Answer the card request", target: TARGETS.card });
  const sent = await reviews("card_link_sent");
  assert.deepEqual(nextStep(sent.staff, NO_CHANGE), { tone: "wait", title: "Waiting for the player to pay by card." });
});

test("funds received: nothing left to do, or the second payment while it is not recorded", async () => {
  const done = await reviews("funds_received");
  assert.deepEqual(nextStep(done.staff, NO_CHANGE), { tone: "done", title: "Funds received. Nothing left to do here." });
  assert.equal(nextStep({ ...done.staff, clubOutreachStartedAt: "2026-11-25T00:00:00Z" }, NO_CHANGE).title, "Paid in full. Nothing left to do here.");
  const split = await reviews("funds_received_split");
  assert.deepEqual(nextStep(split.staff, NO_CHANGE).action, { label: "Record the second payment", target: TARGETS.second });
  assert.deepEqual(nextStep(split.viewer, NO_CHANGE), { tone: "wait", title: "Waiting for the second payment." });
});

test("the rule order: a failed email, a failed GHL update and a split decision outrank a proof; the first rule that holds wins", async () => {
  const { staff } = await reviews("proof_uploaded");
  const emailFailed = { ...staff, welcomeFailedAt: "2026-11-24T03:00:00Z" };
  const both = { ...emailFailed, ghlFailed: [{} as PlanReview["ghlFailed"][number]] };
  assert.deepEqual(nextStep(emailFailed, NO_CHANGE).action, { label: "Retry the email", target: TARGETS.needsAction });
  assert.deepEqual(nextStep({ ...staff, ghlFailed: both.ghlFailed }, NO_CHANGE).action, { label: "Fix the GHL update", target: TARGETS.ghl });
  assert.equal(nextStep(both, NO_CHANGE).action?.label, "Retry the email", "the email rule is earlier in the table than the GHL rule");
  const splitWaiting = { ...both, split: { custom: true, approvedAt: null, declinedAt: null } as PlanReview["split"] };
  assert.equal(nextStep(splitWaiting, NO_CHANGE).action?.label, "Decide on the split");
});

test("never empty: a status no rule names says so in words, with no button, for staff and viewer alike", async () => {
  const { staff, viewer } = await reviews("awaiting_payment");
  for (const review of [staff, viewer]) {
    const step = nextStep({ ...review, status: "terms", statusLabel: "Terms", canSetExpiry: false } as PlanReview, NO_CHANGE);
    assert.deepEqual(step, { tone: "wait", title: "Terms. Nothing to do yet." });
  }
});

test("every target names an anchor the page renders: the table is the one place an id is written", () => {
  for (const [name, target] of Object.entries(TARGETS)) assert.match(target.anchor, /^review-[a-z-]+$/, name);
  for (const target of [TARGETS.planChange, TARGETS.expiry, TARGETS.adjustDue]) assert.equal(target.anchor, "review-adjust", "the three rarely used forms sit under one heading");
});
