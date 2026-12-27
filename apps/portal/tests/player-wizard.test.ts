// The player wizard's step states (issue #143), pure: from the D1 statuses of the registration, the CV and the video.
import assert from "node:assert/strict";
import { test } from "node:test";
import { homeRedirect, nextOpenStep, openingStep, stepFromQuery, stepSearch, wizardSteps } from "../src/lib/player-wizard";

const states = (input: Parameters<typeof wizardSteps>[0]) => wizardSteps(input).map(step => step.state);
const phases = (input: Parameters<typeof wizardSteps>[0]) => wizardSteps(input).map(step => step.phase);

test("five steps in order with their titles", () => {
  assert.deepEqual(wizardSteps({ onboarding: "approved", cv: null, video: null }).map(step => step.title), ["Payment & approval", "CV upload", "Video highlights", "Shortlist form", "Opportunities"]);
});

test("onboarding not approved: step 1 is current and steps 2 to 5 are locked", () => {
  for (const onboarding of ["awaiting_payment", "pending_review", "changes_requested", "rejected"] as const) {
    assert.deepEqual(states({ onboarding, cv: null, video: null }), ["current", "locked", "locked", "locked", "locked"], onboarding);
  }
  assert.equal(phases({ onboarding: "awaiting_payment", cv: null, video: null })[0], "action", "no receipt yet: the player pays");
  assert.equal(phases({ onboarding: "pending_review", cv: null, video: null })[0], "waiting", "the team checks the receipt");
});

test("onboarding approved (or no registration, before the portal): steps 2 and 3 both open, 4 and 5 locked as Coming soon", () => {
  for (const onboarding of ["approved", null] as const) {
    assert.deepEqual(states({ onboarding, cv: null, video: null }), ["done", "current", "pending", "locked", "locked"], String(onboarding));
    assert.deepEqual(phases({ onboarding, cv: null, video: null }), ["done", "action", "action", "soon", "soon"]);
  }
  assert.deepEqual(states({ onboarding: "approved", cv: "approved", video: null }), ["done", "done", "current", "locked", "locked"], "the CV done: the video is current");
});

test("CV and video phases: team work is waiting, player work is action, approved and done are done", () => {
  const cv = (status: Parameters<typeof wizardSteps>[0]["cv"]) => wizardSteps({ onboarding: "approved", cv: status, video: null })[1].phase;
  assert.deepEqual([null, "own_failed", "form_sent", "ready_for_player"].map(status => cv(status as never)), ["action", "action", "action", "action"]);
  assert.deepEqual(["own_check", "for_review", "revision_requested"].map(status => cv(status as never)), ["waiting", "waiting", "waiting"]);
  assert.equal(cv("approved"), "done");
  // Issue #654: For Revision is the team's work when the player asked for the change, and the player's (reply in Messages) when the team asked.
  const revision = (cvRevisionBy?: "player" | "admin") => wizardSteps({ onboarding: "approved", cv: "revision_requested", ...(cvRevisionBy ? { cvRevisionBy } : {}), video: null })[1];
  assert.deepEqual([revision("player").phase, revision().phase, revision("admin").phase], ["waiting", "waiting", "action"]);
  assert.equal(revision("admin").state, "current", "and it is the step the wizard opens on");
  assert.equal(wizardSteps({ onboarding: "approved", cv: "for_review", cvRevisionBy: "admin", video: null })[1].phase, "waiting", "the author counts only in For Revision");
  const video = (status: Parameters<typeof wizardSteps>[0]["video"], ghlVideo = false) => wizardSteps({ onboarding: "approved", cv: null, video: status, ghlVideo })[2].phase;
  assert.deepEqual([null, "files_missing", "player_review"].map(status => video(status as never)), ["action", "action", "action"]);
  assert.deepEqual(["uploaded", "admin_review", "ready_for_editing", "editing", "final_review", "revision"].map(status => video(status as never)), Array(6).fill("waiting"));
  assert.equal(video("done"), "done");
  assert.equal(video(null, true), "done", "a GHL video link from before the portal is complete, as the board shows it");
});

test("the wizard opens on the first step that is not done; ?step= and the old ?tab= choose another", () => {
  const steps = wizardSteps({ onboarding: "approved", cv: "approved", video: "editing" });
  assert.equal(openingStep(steps), "video");
  assert.equal(openingStep(wizardSteps({ onboarding: "approved", cv: "approved", video: "done" })), "shortlist", "all done: the first Coming soon step");
  assert.equal(stepFromQuery({ step: "cv" }, steps), "cv", "a done step opens again");
  assert.equal(stepFromQuery({ tab: "video" }, steps), "video", "the video notifications' /player?tab=video");
  assert.equal(stepFromQuery({ tab: "assets" }, steps), "cv", "old CV emails' ?tab=assets");
  assert.equal(stepFromQuery({ step: "nope" }, steps), "video");
});

test("Continue goes to the next step the player can open", () => {
  const steps = wizardSteps({ onboarding: "approved", cv: "approved", video: null });
  assert.equal(nextOpenStep(steps, "onboarding"), "cv");
  assert.equal(nextOpenStep(steps, "cv"), "video");
  assert.equal(nextOpenStep(steps, "video"), undefined, "the step to do now has its own button");
  assert.equal(nextOpenStep(wizardSteps({ onboarding: "approved", cv: "approved", video: "done" }), "video"), undefined, "Shortlist and Opportunities are not built");
});

test("stepSearch writes the step, drops the old tab and keeps other params", () => {
  assert.equal(stepSearch("", "cv"), "?step=cv");
  assert.equal(stepSearch("?tab=assets&x=1", "video"), "?x=1&step=video");
  assert.equal(stepSearch("?step=cv", "onboarding"), "?step=onboarding");
});

test("homeRedirect: an old profile tab goes to My profile only without a valid step", () => {
  assert.equal(homeRedirect({ step: "video", tab: "overview" }), null, "a valid step wins");
  assert.equal(homeRedirect({ tab: "overview" }), "/player/profile?tab=overview");
  assert.equal(homeRedirect({ step: "bogus", tab: "activity" }), "/player/profile?tab=activity", "an unknown step is no step");
  assert.equal(homeRedirect({ tab: "cv" }), null, "a wizard tab stays on Home");
  assert.equal(homeRedirect({}), null);
});
