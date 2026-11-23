import assert from "node:assert/strict";
import test from "node:test";
import { CV_STEPS, cvProgress } from "../src/lib/cv-progress";
import type { CvActor, CvSource, CvStatus } from "../src/lib/cv";

/* The CV workflow's progress steps (plan 0085): where a CV is, from its status, its source and who reads it. */
const at = (progress: ReturnType<typeof cvProgress>) => [progress.current, progress.error];
const ACTORS: CvActor[] = ["player", "admin"], SOURCES: CvSource[] = ["own", "generated"];
const STATUSES: CvStatus[] = ["not_started", "own_check", "own_failed", "form_sent", "for_review", "ready_for_player", "revision_requested", "approved"];

test("four steps, with player and admin wording", () => {
  assert.deepEqual(CV_STEPS.player.map(step => step.title), ["Complete CV form", "Team check", "Your review", "Approved"]);
  assert.deepEqual(CV_STEPS.admin.map(step => step.title), ["CV submitted", "Accuracy check", "Player review", "Approved"]);
});

test("each status maps to its step; only own_failed is an error", () => {
  const expected: Record<CvStatus, [number, boolean]> = { not_started: [0, false], own_failed: [0, true], form_sent: [0, false], own_check: [1, false], for_review: [1, false], revision_requested: [1, false], ready_for_player: [2, false], approved: [4, false] };
  for (const actor of ACTORS) for (const source of SOURCES) for (const status of STATUSES) {
    const progress = cvProgress(status, source, actor);
    assert.deepEqual(at(progress), expected[status], `${status} ${source} ${actor}`);
    assert.equal(progress.steps.length, 4);
  }
});

test("description overrides", () => {
  assert.equal(cvProgress("own_failed", "own", "player").steps[0].description, "Needs a change: upload again or use the form");
  assert.equal(cvProgress("form_sent", "generated", "player").steps[0].description, "Fill in the CV form");
  assert.equal(cvProgress("form_sent", "generated", "admin").steps[0].description, "Waiting on the form");
  assert.equal(cvProgress("own_check", "own", "player").steps[1].description, "Quick check of your CV");
  assert.equal(cvProgress("revision_requested", "generated", "player").steps[1].description, "Making your changes");
  assert.equal(cvProgress("revision_requested", "generated", "admin").steps[1].description, "Change requested");
  for (const actor of ACTORS) {
    assert.equal(cvProgress("approved", "own", actor).steps[2].description, "Not needed");
    assert.equal(cvProgress("approved", "generated", actor).steps[2].description, CV_STEPS[actor][2].description);
  }
});

test("no step promises a link, a public page or partners", () => {
  for (const actor of ACTORS) for (const source of SOURCES) for (const status of STATUSES)
    for (const step of cvProgress(status, source, actor).steps) assert.doesNotMatch(`${step.title} ${step.description ?? ""}`, /link|public|partner/i);
});
