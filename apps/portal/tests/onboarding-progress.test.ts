import assert from "node:assert/strict";
import test from "node:test";
import { FORM_PROGRESS, ONBOARDING_STEPS, onboardingProgress } from "../src/lib/onboarding-progress";

/* The onboarding flow's progress steps: where a registration is, from its status and its latest payment link. */
const at = (progress: ReturnType<typeof onboardingProgress>) => [progress.current, progress.error];

test("the flow has four steps and the blank form is on the first", () => {
  assert.deepEqual(ONBOARDING_STEPS.map(step => step.title), ["Player details", "Payment link", "Receipt", "Approval"]);
  assert.deepEqual(at(FORM_PROGRESS), [0, false]);
});

test("awaiting payment: the link step until a live link is out, then the receipt step; a failed or expired link needs attention", () => {
  assert.deepEqual(at(onboardingProgress("awaiting_payment", null)), [1, false]);
  assert.deepEqual(at(onboardingProgress("awaiting_payment", "revoked")), [1, false]);
  for (const state of ["sent", "unsent", "used"] as const) assert.deepEqual(at(onboardingProgress("awaiting_payment", state)), [2, false], state);
  const failed = onboardingProgress("awaiting_payment", "send_failed"), expired = onboardingProgress("awaiting_payment", "expired");
  assert.deepEqual(at(failed), [1, true]); assert.equal(failed.steps[1].description, "Email failed: resend");
  assert.deepEqual(at(expired), [1, true]); assert.equal(expired.steps[1].description, "Link expired: resend");
});

test("pending review is the approval step, approved completes every step; changes requested and rejected need attention", () => {
  assert.deepEqual(at(onboardingProgress("pending_review", "used")), [3, false]);
  assert.deepEqual(at(onboardingProgress("approved", "used")), [4, false]);
  const changes = onboardingProgress("changes_requested", "used"), rejected = onboardingProgress("rejected", "used");
  assert.deepEqual(at(changes), [0, true]); assert.equal(changes.steps[0].description, "Changes requested");
  assert.deepEqual(at(rejected), [3, true]); assert.equal(rejected.steps[3].description, "Rejected");
  assert.equal(ONBOARDING_STEPS[0].description, "Contact and payment", "the shared steps are not changed");
});
