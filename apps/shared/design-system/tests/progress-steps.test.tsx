// Markup checks for ProgressSteps. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProgressSteps, progressStepStates } from "../src/components/progress-steps";

const steps = [{ title: "Details", description: "Name and email" }, { title: "Payment link" }, { title: "Approval" }];

test("stops before current are complete, current is current, the rest upcoming; past the end all are complete", () => {
  assert.deepEqual(progressStepStates(3, 1), ["complete", "current", "upcoming"]);
  assert.deepEqual(progressStepStates(3, 3), ["complete", "complete", "complete"]);
  assert.deepEqual(progressStepStates(3, 2, true), ["complete", "complete", "error"]);
});

test("renders an ordered list with aria-current on the current stop and the state in text", () => {
  const html = renderToStaticMarkup(createElement(ProgressSteps, { steps, current: 1, label: "Onboarding progress" }));
  assert.match(html, /^<ol class="progress-steps" role="list" aria-label="Onboarding progress">/);
  assert.equal(html.match(/aria-current="step"/g)?.length, 1);
  // The stop after a complete one draws a solid connector.
  assert.match(html, /progress-step--current progress-step--after-complete" aria-current="step"><span class="progress-step__marker" aria-hidden="true">2<\/span>/);
  assert.match(html, /Details<span class="sr-only">, Complete<\/span>/);
  assert.match(html, /Approval<span class="sr-only">, Not started<\/span>/);
  assert.match(html, /<span class="progress-step__description">Name and email<\/span>/);
});

test("an error stop shows a cross, says it needs attention and is still the current step", () => {
  const html = renderToStaticMarkup(createElement(ProgressSteps, { steps, current: 0, error: true }));
  assert.match(html, /progress-step--error" aria-current="step"><span class="progress-step__marker" aria-hidden="true"><svg/);
  assert.match(html, /Details<span class="sr-only">, Needs attention<\/span>/);
});
