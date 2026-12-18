// Markup checks for ActionSteps (portal issue #653). Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActionSteps } from "../src/components/action-steps";

const steps = [
  { id: "open", title: "Open CV Generator", description: "Download the PDF there.", children: h("button", { type: "button" }, "Open") },
  { id: "upload", title: "Upload the generated PDF", children: h("button", { type: "button" }, "Upload PDF") },
];

test("the steps are one labelled ordered list, numbered in order, each with its title and controls", () => {
  const html = renderToStaticMarkup(h(ActionSteps, { steps, label: "CV Generator steps" }));
  assert.match(html, /^<ol class="ds-action-steps" aria-label="CV Generator steps">/);
  assert.equal(html.match(/<li class="ds-action-steps__step">/g)?.length, 2);
  assert.ok(html.indexOf(">1</span>") < html.indexOf("Open CV Generator") && html.indexOf("Open CV Generator") < html.indexOf(">2</span>") && html.indexOf(">2</span>") < html.indexOf("Upload the generated PDF"));
  assert.ok(html.indexOf(">Open</button>") < html.indexOf(">2</span>"), "a step's controls stay inside that step");
  assert.match(html, /<span class="ds-action-steps__marker" aria-hidden="true">1<\/span>/);
});

test("the description is optional and a class name is added to the list", () => {
  const html = renderToStaticMarkup(h(ActionSteps, { steps, label: "Steps", className: "cv-steps" }));
  assert.match(html, /class="ds-action-steps cv-steps"/);
  assert.equal(html.match(/ds-action-steps__description/g)?.length, 1, "only the first step has a line under its title");
});
