// Markup checks for ProgressStepsDisclosure (issue #171). Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProgressStepsDisclosure, activeProgressStep } from "../src/components/progress-disclosure";

const steps = [{ title: "Add your CV" }, { title: "Team check" }, { title: "Approved" }];

test("the active stop follows progress and is the last stop once all are complete", () => {
  assert.equal(activeProgressStep(3, 0), 0);
  assert.equal(activeProgressStep(3, 1), 1);
  assert.equal(activeProgressStep(3, 3), 2);
});

test("the row is a disclosure button previewing the active stop and its count; the steps follow in the controlled panel", () => {
  const html = renderToStaticMarkup(createElement(ProgressStepsDisclosure, { steps, current: 1, label: "CV progress" }));
  assert.match(html, /^<section class="ds-progress-disclosure" data-state="auto" aria-label="CV progress"><button type="button" class="ds-progress-disclosure__toggle" aria-expanded="true" aria-controls="([^"]+)">/);
  const id = html.match(/aria-controls="([^"]+)"/)![1];
  assert.match(html, new RegExp(`<div id="${id}" class="ds-progress-disclosure__panel"><ol class="progress-steps"`));
  assert.ok(!/ds-progress-disclosure__marker/.test(html), "no marker or number prefix in the row");
  assert.match(html, /aria-controls="[^"]+"><span class="ds-progress-disclosure__label">CV progress<\/span><span class="ds-progress-disclosure__summary"><span class="ds-progress-disclosure__title" data-state="current">Team check<\/span><span class="ds-progress-disclosure__count"><span aria-hidden="true"> · <\/span>2 of 3<span class="sr-only">, Current step<\/span>/);
  assert.match(html, /role="status"/);
});

test("closed by choice hides the panel; all done previews the last stop as complete", () => {
  const html = renderToStaticMarkup(createElement(ProgressStepsDisclosure, { steps, current: 3, defaultOpen: false }));
  assert.match(html, /data-state="closed"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /class="ds-progress-disclosure__panel" hidden=""/);
  assert.match(html, /class="ds-progress-disclosure__title" data-state="complete">Approved/);
  assert.match(html, /, Complete<\/span>|, Done<\/span>|sr-only">, [^<]+<\/span>/);
  assert.match(html, /Approved<\/span>[^]*3 of 3/);
});

test("interactive mode: children replace the read-only steps in the panel; flush drops the card edge", () => {
  let api: { close: () => void } | undefined;
  const html = renderToStaticMarkup(createElement(ProgressStepsDisclosure, { steps, current: 0, flush: true, label: "Your journey", defaultOpen: true }, (given: { close: () => void }) => { api = given; return createElement("ol", { className: "custom" }); }));
  assert.match(html, /^<section class="ds-progress-disclosure ds-progress-disclosure--flush" data-state="open"/);
  assert.match(html, /class="ds-progress-disclosure__panel"><ol class="custom"><\/ol><\/div>/);
  assert.ok(!/class="progress-steps"/.test(html));
  assert.equal(typeof api?.close, "function");
});

test("flush head: the row at the top of a card, split from the card's content by the inner divider", () => {
  const html = renderToStaticMarkup(createElement(ProgressStepsDisclosure, { steps, current: 0, flush: "head", label: "CV progress" }));
  assert.match(html, /^<section class="ds-progress-disclosure ds-progress-disclosure--flush ds-progress-disclosure--head" data-state="auto" aria-label="CV progress">/);
  assert.match(html, /class="ds-progress-disclosure__panel"><ol class="progress-steps"/);
  const vertical = renderToStaticMarkup(createElement(ProgressStepsDisclosure, { steps, current: 0, flush: "head", orientation: "vertical", label: "CV progress" }));
  assert.match(vertical, /class="ds-progress-disclosure__panel"><ol class="progress-steps progress-steps--vertical"/, "vertical at every width");
});

test("flush head with per-step navigation (the payment wizard): a done step is a button, later steps are locked, the current one is plain", () => {
  const html = renderToStaticMarkup(createElement(ProgressStepsDisclosure, { flush: "head", orientation: "vertical", label: "Payment steps", current: 1,
    steps: [{ title: "Your plan", onSelect: () => undefined }, { title: "Pay and upload proof" }, { title: "Review and send", locked: true }] }));
  assert.match(html, /ds-progress-disclosure__title" data-state="current">Pay and upload proof<\/span>/);
  assert.equal((html.match(/class="progress-step__button"/g) ?? []).length, 1, "only the done step is a button");
  assert.match(html, /<button type="button" class="progress-step__button"[^>]*>[\s\S]*?Your plan/);
  assert.match(html, /progress-step--locked/);
  assert.match(html, /progress-steps--vertical/);
});
