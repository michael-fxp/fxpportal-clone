// Markup checks for ProgressSteps. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

test("a wizard's bar: stops it allows are buttons (never the current one), given states win, compact drops descriptions", () => {
  const html = renderToStaticMarkup(createElement(ProgressSteps, { steps, current: 1, states: ["complete", "current", "error"], onSelect: () => {}, canSelect: (index: number) => index !== 2, size: "compact" }));
  assert.match(html, /^<ol class="progress-steps progress-steps--compact"/);
  assert.equal(html.match(/<button type="button" class="progress-step__button">/g)?.length, 1);
  assert.match(html, /progress-step--complete"><button type="button" class="progress-step__button"><span class="progress-step__marker"/);
  assert.match(html, /progress-step--error"><span class="progress-step__marker" aria-hidden="true"><svg/, "a stop the player may not open yet is plain text");
  assert.doesNotMatch(html, /progress-step__description/);
  assert.equal(html.match(/aria-current="step"/g)?.length, 1);
});

test("per-stop href or onSelect make that stop a link or button (the current one included, which then carries aria-current); locked stops are text; vertical at every width", () => {
  const html = renderToStaticMarkup(createElement(ProgressSteps, { label: "Journey", current: 1, orientation: "vertical", steps: [{ title: "Pay", href: "/pay" }, { title: "CV", onSelect: () => undefined }, { title: "Video", locked: true, onSelect: () => undefined }] }));
  assert.match(html, /^<ol class="progress-steps progress-steps--vertical" role="list" aria-label="Journey">/);
  assert.match(html, /<li class="progress-step progress-step--complete"><a class="progress-step__button" href="\/pay"><span class="progress-step__marker"/);
  assert.match(html, /<li class="progress-step progress-step--current progress-step--after-complete"><button type="button" class="progress-step__button" aria-current="step">/);
  assert.match(html, /<li class="progress-step progress-step--upcoming progress-step--locked"><span class="progress-step__marker" aria-hidden="true">3<\/span>.*?Video<span class="sr-only">, Locked<\/span>/);
  assert.equal(html.match(/progress-step__button/g)?.length, 2);
});

test("orientation horizontal adds the horizontal strip modifier while keeping descriptions and aria-current", () => {
  const html = renderToStaticMarkup(createElement(ProgressSteps, { label: "Player progress", steps, current: 0, orientation: "horizontal" }));
  assert.match(html, /^<ol class="progress-steps progress-steps--horizontal" role="list" aria-label="Player progress">/);
  assert.match(html, /<span class="progress-step__description">Name and email<\/span>/);
  assert.equal(html.match(/aria-current="step"/g)?.length, 1);
});

test("the horizontal strip fits its card at every width: columns shrink (no 112px floor), and at 640px and below the stops wrap 3 to a row (issue #705)", () => {
  const css = readFileSync(new URL("../src/styles/progress-steps.css", import.meta.url), "utf8");
  const horizontal = css.match(/^\.progress-steps--horizontal\{[^}]*\}/m)?.[0] ?? "";
  assert.match(horizontal, /grid-auto-columns:minmax\(0,1fr\)/);
  assert.doesNotMatch(css, /progress-steps--horizontal\{[^}]*minmax\(1\d\dpx/, "no column width floor that makes six stops wider than a phone");
  assert.match(css, /@media\(max-width:640px\)\{\s*\.progress-steps--horizontal\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
});
