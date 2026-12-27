import assert from "node:assert/strict";
import test from "node:test";
import { journeyProgress } from "../src/lib/onboarding-progress";
import type { JourneyInput } from "../src/lib/onboarding-progress";
import { CV_STORED_STATUSES } from "../src/lib/cv";
import { VIDEO_STATUSES, VIDEO_STATUS_LABEL } from "../src/lib/video";

/* The player journey stepper: five stops from the registration, its payment link, the CV and the video. */
const base: JourneyInput = { status: "draft", link: null, cv: null, video: null };
const progress = (input: Partial<JourneyInput>) => journeyProgress({ ...base, ...input });
const payment = (input: Partial<JourneyInput>) => { const result = progress(input); return [result.steps[1].description, result.states[1]]; };
const LOCKED = { description: "Locked until payment", state: "upcoming" };
const stop = (result: ReturnType<typeof journeyProgress>, index: number) => ({ description: result.steps[index].description, state: result.states[index] });

test("six stops with their titles, Onboarding first", () => {
  assert.deepEqual(progress({}).steps.map(step => step.title), ["Onboarding", "Payment", "CV Upload", "Video Highlights", "Shortlist", "Opportunities"]);
});

test("the blank form and a correction", () => {
  const draft = progress({});
  assert.deepEqual(stop(draft, 0), { description: "Details being entered", state: "current" });
  assert.deepEqual(payment({}), ["After registration", "upcoming"]);
  assert.equal(draft.current, 0);
  assert.deepEqual(stop(progress({ status: "changes_requested" }), 0), { description: "Changes requested", state: "error" });
  assert.deepEqual(payment({ status: "changes_requested" }), ["After the correction", "upcoming"]);
  assert.equal(progress({ status: "changes_requested" }).current, 0);
  assert.deepEqual(stop(progress({ status: "awaiting_payment" }), 0), { description: "Registered", state: "complete" });
});

test("every registration status and link state gives the Payment description and state", () => {
  const cases: [Partial<JourneyInput>, string, string][] = [
    [{ status: "awaiting_payment" }, "Send the payment link", "current"],
    [{ status: "awaiting_payment", link: "revoked" }, "Send the payment link", "current"],
    [{ status: "awaiting_payment", link: "sent" }, "Waiting for receipt", "current"],
    [{ status: "awaiting_payment", link: "unsent" }, "Waiting for receipt", "current"],
    [{ status: "awaiting_payment", link: "used" }, "Waiting for receipt", "current"],
    [{ status: "awaiting_payment", link: "send_failed" }, "Email failed: resend", "error"],
    [{ status: "awaiting_payment", link: "expired" }, "Link expired: resend", "error"],
    [{ status: "pending_review", link: "used" }, "Receipt in review", "current"],
    [{ status: "rejected" }, "On hold", "error"],
    [{ status: "approved" }, "Approved", "complete"],
    [{ status: "card_requested" }, "Card requested", "current"],
    [{ status: "card_link_sent" }, "Card link sent", "current"],
    [{ status: "proof_uploaded" }, "Proof in check", "complete"],
    [{ status: "funds_received" }, "Funds received", "complete"],
  ];
  for (const [input, description, state] of cases) assert.deepEqual(payment(input), [description, state], JSON.stringify(input));
});

test("CV and Video stay locked until Payment is done", () => {
  for (const status of ["draft", "changes_requested", "awaiting_payment", "pending_review", "rejected", "card_requested", "card_link_sent"] as const) {
    const result = progress({ status, cv: "approved", video: "done", ghlVideo: true });
    assert.deepEqual([stop(result, 2), stop(result, 3)], [LOCKED, LOCKED], status);
    assert.equal(result.current, status === "draft" || status === "changes_requested" ? 0 : 1);
  }
});

test("Payment done opens CV and Video (old flow at approved, new flow at proof_uploaded)", () => {
  for (const status of ["approved", "proof_uploaded", "funds_received"] as const) {
    const result = progress({ status });
    assert.deepEqual(stop(result, 2), { description: "Not started", state: "upcoming" }, status);
    assert.deepEqual(stop(result, 3), { description: "Not started", state: "upcoming" }, status);
    assert.equal(result.current, 2);
  }
});

test("each CV status once opened", () => {
  for (const cv of CV_STORED_STATUSES) {
    const result = stop(progress({ status: "approved", cv }), 2);
    assert.equal(result.state, cv === "approved" ? "complete" : "current", cv);
  }
  assert.equal(stop(progress({ status: "approved", cv: "for_review" }), 2).description, "For Review, with the team");
  // Issue #654: a change the player asked for is the team's work; one the team asked for waits on the player, so it is not "with the team".
  assert.equal(stop(progress({ status: "approved", cv: "revision_requested", cvRevisionBy: "player" }), 2).description, "For Revision, with the team");
  assert.equal(stop(progress({ status: "approved", cv: "revision_requested" }), 2).description, "For Revision, with the team", "no answer: as before");
  assert.deepEqual(stop(progress({ status: "approved", cv: "revision_requested", cvRevisionBy: "admin" }), 2), { description: "For Revision", state: "current" }, "the admin asked: the player's turn");
  assert.equal(stop(progress({ status: "approved", cv: "form_sent" }), 2).description, "Form sent");
  assert.equal(stop(progress({ status: "approved", cv: "approved" }), 2).description, "Approved");
});

test("each Video status once opened; files missing is an error; a GHL video is complete", () => {
  for (const video of VIDEO_STATUSES) {
    const result = stop(progress({ status: "approved", video }), 3);
    assert.deepEqual(result, { description: VIDEO_STATUS_LABEL[video], state: video === "done" ? "complete" : video === "files_missing" ? "error" : "current" }, video);
  }
  assert.deepEqual(stop(progress({ status: "approved", ghlVideo: true }), 3), { description: "Done", state: "complete" });
});

test("issue #824: the Shortlist stop names the form, never Coming soon and never a status; Opportunities is coming soon", () => {
  for (const input of [{}, { status: "proof_uploaded", video: "admin_review" }, { status: "approved", cv: "approved", video: "done" }] as const) {
    assert.deepEqual([stop(progress(input), 4), stop(progress(input), 5)], [{ description: "The player fills in a form", state: "upcoming" }, { description: "Coming soon", state: "upcoming" }]);
  }
});

test("several stops current at once; current is the first not complete", () => {
  const result = progress({ status: "funds_received", cv: "for_review", video: "editing" });
  assert.deepEqual(result.states, ["complete", "complete", "current", "current", "upcoming", "upcoming"]);
  assert.equal(result.current, 2);
  assert.equal(progress({ status: "approved", cv: "approved", video: "editing" }).current, 3);
});

test("all complete up to the coming-soon stops", () => {
  const result = progress({ status: "approved", cv: "approved", video: "done" });
  assert.deepEqual(result.states, ["complete", "complete", "complete", "complete", "upcoming", "upcoming"]);
  assert.equal(result.current, 4);
  assert.deepEqual(stop(progress({ status: null }), 0), { description: "Onboarded before the portal", state: "complete" });
  assert.deepEqual(payment({ status: null }), ["Before the portal", "complete"]);
});
