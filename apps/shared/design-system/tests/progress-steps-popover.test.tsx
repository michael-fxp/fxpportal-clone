// ds-allow-hardcode:start. The sizes below are read back from progress-steps.css and detail.css to pin them; they are not styles.
// Issue #413: ProgressStepsPopover, the progress chip and its popover on the admin Player Detail header. Run with `pnpm test` in this package.
// No browser here: the chip's markup, its accessible name, the popover body's markup and the open/close rules (a pure reducer) are checked; the hover, focus,
// click, Escape and outside-click behaviour in a browser is in the PR's QA evidence.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as ds from "../src/components";
import { ProgressStepsPanel, STEPS_POPOVER_STATE_TEXT, progressChipSummary, stepsPopoverReducer } from "../src/components/progress-steps-panel";
import type { StepsPopoverState } from "../src/components/progress-steps-panel";
import { ProgressStepsPopover } from "../src/components/progress-steps-popover";
import type { ProgressStepState } from "../src/components/progress-steps";

const steps = [
  { title: "Onboarding", description: "Registered" }, { title: "Payment", description: "Waiting for receipt" }, { title: "CV Upload", description: "Locked until payment" },
  { title: "Video Highlights", description: "Locked until payment" }, { title: "Shortlist", description: "Coming soon" }, { title: "Opportunities", description: "Coming soon" },
];
const states: ProgressStepState[] = ["complete", "current", "upcoming", "upcoming", "upcoming", "upcoming"];

test("exported from the package index", () => {
  for (const name of ["ProgressStepsPopover", "ProgressStepsPanel", "progressChipSummary", "stepsPopoverReducer"]) assert.ok(name in ds, name);
});

test("the chip: a button named from the data, one segment per stop with its state, the current title and 2/6 as a figure; closed, it says so", () => {
  const html = renderToStaticMarkup(h(ProgressStepsPopover, { steps, current: 1, states }));
  assert.match(html, /^<button type="button" class="ds-steps-chip" aria-label="Payment · 2\/6, onboarding progress step 2 of 6" aria-haspopup="dialog" aria-expanded="false" data-state="closed">/, "Radix adds aria-controls once the popover is mounted");
  assert.match(html, /<span class="ds-steps-chip__bar" aria-hidden="true">(<span class="ds-steps-chip__segment" data-state="(complete|current|upcoming|error)"><\/span>){6}<\/span>/);
  assert.deepEqual([...html.matchAll(/data-state="(\w+)"><\/span>/g)].map(match => match[1]), states);
  assert.match(html, /<span class="ds-steps-chip__title">Payment<\/span><span class="ds-steps-chip__count"><span class="fxp-figure">2\/6<\/span><\/span><\/button>$/);
  assert.doesNotMatch(html, /ds-steps-popover/, "the popover is portalled and only mounted when open");
});

test("the accessible name starts with the visible text (WCAG 2.5.3), then says the step in words: needs attention, all complete, a custom label; the states come from current and error without `states`", () => {
  assert.equal(progressChipSummary(steps, 1, ["complete", "error", "upcoming", "upcoming", "upcoming", "upcoming"]).ariaLabel, "Payment · 2/6, onboarding progress step 2 of 6, needs attention");
  assert.deepEqual(progressChipSummary(steps, 6, steps.map(() => "complete" as const)), { title: "Complete", count: "6/6", ariaLabel: "Complete · 6/6, onboarding progress: all 6 steps complete" });
  assert.equal(progressChipSummary(steps, 0, states, "CV progress").ariaLabel, "Onboarding · 1/6, CV progress step 1 of 6");
  assert.equal(progressChipSummary([], 0, []).count, "0/0");
  const derived = renderToStaticMarkup(h(ProgressStepsPopover, { steps: steps.slice(0, 3), current: 1, error: true }));
  assert.deepEqual([...derived.matchAll(/data-state="(\w+)"><\/span>/g)].map(match => match[1]), ["complete", "error", "upcoming"]);
  assert.match(derived, /aria-label="Payment · 2\/3, onboarding progress step 2 of 3, needs attention"/);
});

test("the popover body: Pathway and the count, then each stop's marker (check, number, dot, cross), title, state in words and description; the current stop is marked", () => {
  const html = renderToStaticMarkup(h(ProgressStepsPanel, { steps: steps.slice(0, 4), current: 1, states: ["complete", "current", "upcoming", "error"], headingId: "h1" }));
  assert.match(html, /^<div class="ds-steps-popover__head"><span id="h1" class="ds-steps-popover__heading">Pathway<\/span><span class="ds-steps-popover__count"><span class="fxp-figure">2\/4<\/span><\/span><\/div><ol class="ds-steps-popover__list" role="list">/);
  const items = [...html.matchAll(/<li class="ds-steps-popover__step ds-steps-popover__step--(\w+)"( aria-current="step")?><span class="ds-steps-popover__marker" aria-hidden="true">(.*?)<\/span><span class="ds-steps-popover__text"><span class="ds-steps-popover__row"><span class="ds-steps-popover__title">([^<]+)<\/span><span class="ds-steps-popover__state">([^<]+)<\/span><\/span><span class="ds-steps-popover__description">([^<]+)<\/span><\/span><\/li>/g)];
  assert.equal(items.length, 4);
  assert.deepEqual(items.map(item => [item[1], !!item[2], item[4], item[5], item[6]]), [
    ["complete", false, "Onboarding", "Done", "Registered"], ["current", true, "Payment", "Active", "Waiting for receipt"],
    ["upcoming", false, "CV Upload", "Next", "Locked until payment"], ["error", false, "Video Highlights", "Needs attention", "Locked until payment"],
  ]);
  assert.match(items[0][3], /^<svg/, "done: the check icon");
  assert.equal(items[1][3], '<span class="fxp-figure">2</span>', "active: its number");
  assert.equal(items[2][3], '<span class="ds-steps-popover__dot"></span>', "next: a dot");
  assert.match(items[3][3], /^<svg/, "needs attention: the cross icon");
  assert.deepEqual(STEPS_POPOVER_STATE_TEXT, { complete: "Done", current: "Active", upcoming: "Next", error: "Needs attention" });
  assert.match(renderToStaticMarkup(h(ProgressStepsPanel, { steps: [{ title: "A" }], current: 0, states: ["current"], heading: "Journey" })), /Journey<\/span>.*<span class="ds-steps-popover__title">A<\/span><span class="ds-steps-popover__state">Active<\/span><\/span><\/span><\/li>/, "no description, no line for it");
});

test("open and close rules: hover and focus open it unpinned, a click pins it (a hover-open then a click stays open), a second click closes it, leave and blur close only unpinned, dismiss always closes", () => {
  const closed: StepsPopoverState = { open: false, pinned: false };
  const run = (...events: Parameters<typeof stepsPopoverReducer>[1][]) => events.reduce(stepsPopoverReducer, closed);
  assert.deepEqual(run("enter"), { open: true, pinned: false });
  assert.deepEqual(run("focus"), { open: true, pinned: false });
  assert.deepEqual(run("enter", "leave"), closed, "pointer leaves chip and popover");
  assert.deepEqual(run("focus", "blur"), closed, "Tab away from the chip");
  assert.deepEqual(run("enter", "click"), { open: true, pinned: true }, "hover-open then click does not toggle it shut");
  assert.deepEqual(run("enter", "click", "leave"), { open: true, pinned: true }, "pinned: leaving keeps it open");
  assert.deepEqual(run("focus", "click", "blur"), { open: true, pinned: true }, "pinned: focus moving into the popover keeps it open");
  assert.deepEqual(run("click"), { open: true, pinned: true }, "a click on a closed chip opens it");
  assert.deepEqual(run("enter", "click", "click"), closed, "a second click closes it");
  assert.deepEqual(run("enter", "click", "dismiss"), closed, "Escape or an outside click");
  assert.deepEqual(run("enter", "enter", "focus"), { open: true, pinned: false }, "opening again changes nothing");
  const open = run("enter");
  assert.equal(stepsPopoverReducer(open, "focus"), open, "same state object, so React skips the render");
});

test("styles: the popover is portalled and about 288px wide; tokens only; the old inline stepper row is gone", () => {
  const css = readFileSync(new URL("../src/styles/progress-steps.css", import.meta.url), "utf8");
  assert.match(css, /\.ds-steps-popover\{[^}]*width:min\(288px,calc\(100vw - 24px\)\)[^}]*background:var\(--surface\)/);
  assert.match(css, /\.ds-steps-chip:focus-visible\{outline:2px solid var\(--focus\)/);
  assert.match(css, /\.ds-steps-chip__segment\[data-state=complete\]\{background:var\(--success\)\}/);
  assert.match(css, /\.ds-steps-chip__segment\[data-state=current\]\{background:var\(--accent\)\}/);
  assert.match(css, /\.ds-steps-chip__segment\[data-state=error\]\{background:var\(--error\)\}/);
  const rules = css.slice(css.indexOf(".ds-steps-chip{"));
  assert.doesNotMatch(rules, /#[0-9a-f]{3,8}\b/i, "no raw hex colours");
  assert.doesNotMatch(css, /progress-steps--inline/);
  const source = readFileSync(new URL("../src/components/progress-steps-popover.tsx", import.meta.url), "utf8");
  assert.match(source, /from "\.\/ui\/popover"/, "built on the Radix popover, which portals and applies the portal theme");
  assert.match(source, /align="start"/);
});
