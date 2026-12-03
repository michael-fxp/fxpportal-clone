// Issue #368: the one journey tracker. Markup and CSS checks; the 375px fit is checked in the browser (portal QA). // ds-allow-hardcode: the test asserts these CSS values
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JourneyTracker } from "../src/components";
import type { JourneyStep, JourneySubStep } from "../src/components";

const css = readFileSync(new URL("../src/styles/player-shell.css", import.meta.url), "utf8");
const go = () => undefined;
const STEPS: JourneyStep[] = [
  { id: "payment", title: "Payment", state: "verifying", note: "Verifying", onSelect: go },
  { id: "welcome", title: "Welcome", state: "done", onSelect: go },
  { id: "details", title: "Your details", state: "done" },
  { id: "work", title: "CV and footage", state: "current", onSelect: go },
  { id: "video", title: "Highlight video", state: "upcoming", onSelect: go },
  { id: "live", title: "Live", state: "upcoming" },
];
const SUBS: JourneySubStep[] = [
  { key: "cv", title: "CV", detail: "3 of 5 sections", state: "current", onSelect: go },
  { key: "footage", title: "Footage", detail: "Sent", state: "done" },
];

test("one row of stops: ticks for done steps, the current one highlighted with aria-current, verifying with a clock and its note, later steps greyed out and never buttons", () => {
  const html = renderToStaticMarkup(h(JourneyTracker, { steps: STEPS, subSteps: SUBS }));
  assert.match(html, /^<nav class="ds-journey" aria-label="Your journey"><ol class="ds-journey__steps" role="list" style="--journey-count:6">/); // ds-allow-hardcode: the test asserts these CSS values
  assert.equal([...html.matchAll(/<li class="ds-journey__step[^"]*" data-state="/g)].length, 6);
  assert.match(html, /<li class="ds-journey__step" data-state="verifying"><button type="button" class="ds-journey__stop"><span class="ds-journey__marker" aria-hidden="true"><svg[^]*?<\/span><span class="ds-journey__title">Payment<span class="sr-only">, Verifying<\/span><\/span><span class="ds-journey__note" aria-hidden="true">Verifying<\/span><\/button>/);
  assert.match(html, /data-state="done"><button type="button" class="ds-journey__stop"><span class="ds-journey__marker" aria-hidden="true"><svg[^]*?Welcome<span class="sr-only">, Done/);
  // A done step without a target is plain text.
  assert.match(html, /data-state="done"><span class="ds-journey__stop"><span class="ds-journey__marker" aria-hidden="true"><svg[^]*?Your details<span class="sr-only">, Done/);
  assert.match(html, /<li class="ds-journey__step ds-journey__step--after-done" data-state="current"><button type="button" class="ds-journey__stop" aria-current="step"><span class="ds-journey__marker" aria-hidden="true">4<\/span><span class="ds-journey__title">CV and footage<span class="sr-only">, Current step/);
  // An upcoming step is greyed out and never a button, even with onSelect.
  assert.match(html, /data-state="upcoming"><span class="ds-journey__stop"><span class="ds-journey__marker" aria-hidden="true">5<\/span><span class="ds-journey__title">Highlight video<span class="sr-only">, Not started/);
  assert.equal([...html.matchAll(/aria-current="step"/g)].length, 1);
});

test("only the current step's block: its count and title, then its sub-steps (two at once for CV and footage), each stating its state", () => {
  const html = renderToStaticMarkup(h(JourneyTracker, { steps: STEPS, subSteps: SUBS }));
  assert.match(html, /<div class="ds-journey__now"><p class="ds-journey__heading"><span class="ds-journey__count">Step 4 of 6<\/span><span aria-hidden="true"> · <\/span><strong>CV and footage<\/strong><\/p><ul class="ds-journey__subs" role="list" aria-label="CV and footage, its parts">/);
  assert.match(html, /<li class="ds-journey__sub" data-state="current"><button type="button" class="ds-journey__sub-row"><span class="ds-journey__sub-marker" aria-hidden="true"><span class="ds-journey__dot"><\/span><\/span><span class="ds-journey__sub-text"><span class="ds-journey__sub-title">CV<\/span><span class="ds-journey__sub-detail">3 of 5 sections<\/span><span class="sr-only">, Your turn<\/span><\/span><svg/);
  assert.match(html, /<li class="ds-journey__sub" data-state="done"><span class="ds-journey__sub-row">.*?Footage.*?Sent.*?, Done/);
  // Every step done: no current block.
  const all = renderToStaticMarkup(h(JourneyTracker, { steps: STEPS.map(step => ({ ...step, state: "done" as const })) }));
  assert.ok(!/ds-journey__now|aria-current/.test(all));
  // No sub-steps: the heading only.
  assert.ok(!/ds-journey__subs/.test(renderToStaticMarkup(h(JourneyTracker, { steps: STEPS }))));
});

test("the tracker CSS: equal columns from the step count, no sideways scroll, 44px targets, the line solid gold after a done stop, greyed upcoming steps", () => { // ds-allow-hardcode: the test asserts these CSS values
  assert.match(css, /\.ds-journey__steps\{display:grid;grid-template-columns:repeat\(var\(--journey-count,6\),minmax\(0,1fr\)\)/);
  assert.match(css, /\.ds-journey__stop\{[^}]*min-width:0;min-height:44px/); // ds-allow-hardcode: the test asserts these CSS values
  assert.match(css, /\.ds-journey__title\{[^}]*overflow-wrap:break-word/);
  assert.match(css, /\.ds-journey__sub-row\{[^}]*min-height:44px/); // ds-allow-hardcode: the test asserts these CSS values
  assert.match(css, /\.ds-journey__step--after-done::before\{border-top-style:solid!important;border-top-color:var\(--accent\)!important\}/);
  assert.match(css, /\.ds-journey__step\[data-state=upcoming\] \.ds-journey__stop\{color:var\(--dim\)\}/);
  assert.ok(!/\.ds-journey[^{]*\{[^}]*(overflow-x:(auto|scroll)|white-space:nowrap)/.test(css), "nothing scrolls sideways");
});
