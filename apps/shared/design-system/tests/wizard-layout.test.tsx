// Markup checks for WizardLayout, WizardPanel and StepList (issue #143). Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StepList, focusStaysInside, stepListShouldClose } from "../src/components/step-list";
import { WizardLayout, WizardPanel } from "../src/components/wizard-layout";

const steps = [
  { id: "pay", title: "Payment & approval", state: "done" as const },
  { id: "cv", title: "CV upload", state: "current" as const },
  { id: "video", title: "Video highlights", state: "pending" as const },
  { id: "list", title: "Shortlist", state: "locked" as const },
];

test("StepList: a labelled nav with a mobile toggle and one button per step; the selected step has aria-current", () => {
  const html = renderToStaticMarkup(h(StepList, { steps, selected: "cv", onSelect: () => undefined, label: "Your steps" }));
  assert.match(html, /^<nav class="ds-step-list" aria-label="Your steps"><button type="button" class="ds-step-list__toggle" aria-expanded="false" aria-controls="([^"]+)"><span class="ds-step-list__count">Step 2 of 4<\/span><span class="ds-step-list__toggle-title">CV upload<\/span>/);
  const controls = html.match(/aria-controls="([^"]+)"/)?.[1];
  assert.ok(controls && html.includes(`<ol id="${controls}" class="ds-step-list__items" role="list">`), "the toggle controls the list");
  assert.equal(html.match(/aria-current="step"/g)?.length, 1);
  assert.match(html, /class="ds-step-list__step ds-step-list__step--current is-selected" aria-current="step"><span class="ds-step-list__marker ds-step-list__marker--current" aria-hidden="true">2<\/span><span class="ds-step-list__title">CV upload<span class="sr-only">, Next step<\/span>/);
});

test("StepList: done shows a check, pending a dotted circle, locked a lock; each says its state in text", () => {
  const html = renderToStaticMarkup(h(StepList, { steps, selected: "pay", onSelect: () => undefined }));
  assert.match(html, /ds-step-list__marker--done" aria-hidden="true"><svg/);
  assert.match(html, /ds-step-list__marker--pending" aria-hidden="true"><svg/);
  assert.match(html, /ds-step-list__marker--locked" aria-hidden="true"><svg/);
  assert.match(html, /Payment &amp; approval<span class="sr-only">, Done<\/span>/);
  assert.match(html, /Video highlights<span class="sr-only">, Open<\/span>/);
  assert.match(html, /Shortlist<span class="sr-only">, Locked<\/span>/);
  assert.match(html, /Step 1 of 4/);
  assert.doesNotMatch(html, /disabled/, "every step can be pressed; the app decides what a locked step shows");
});

test("StepList: the open dropdown closes on Escape or a press outside, not on other keys or a press inside", () => {
  assert.equal(stepListShouldClose(true, { type: "keydown", key: "Escape" }), true);
  assert.equal(stepListShouldClose(true, { type: "keydown", key: "Enter" }), false);
  assert.equal(stepListShouldClose(true, { type: "focusout", inside: false }), true, "focus left the list");
  assert.equal(stepListShouldClose(true, { type: "focusout", inside: true }), false, "focus moved within the list");
  assert.equal(stepListShouldClose(true, { type: "pointerdown", inside: false }), true);
  assert.equal(stepListShouldClose(true, { type: "pointerdown", inside: true }), false);
  assert.equal(stepListShouldClose(false, { type: "keydown", key: "Escape" }), false, "a closed list stays closed");
  assert.equal(focusStaysInside(null, () => false), true, "no new target (Safari or Firefox on macOS click): the list stays open so the tap lands");
  assert.equal(focusStaysInside("outside", () => false), false, "focus moved to an element outside the list");
  assert.equal(focusStaysInside("inside", () => true), true);
});

test("WizardLayout: top bar with logo, actions left of the X link, step column with the illustration, and the content area", () => {
  const html = renderToStaticMarkup(h(WizardLayout, { steps: h("p", null, "STEPS"), closeHref: "/home", actions: h("span", null, "BELL") }, h("p", null, "BODY")));
  assert.match(html, /<div class="ds-wizard-screen"><div class="ds-wizard"><header class="ds-wizard__top"><a class="ds-wizard__brand" href="\/home"><img src="[^"]*futxperform-logo\.webp"/);
  assert.match(html, /<div class="ds-wizard__actions"><span>BELL<\/span><a class="ds-wizard__close" href="\/home" aria-label="Close" title="Close"><svg/);
  assert.match(html, /<aside class="ds-wizard__side"><p>STEPS<\/p><img class="ds-wizard__art" src="[^"]*wizard-illustration\.svg" alt="" width="240" height="200"\/><\/aside><main class="ds-wizard__main" id="main"><p>BODY<\/p><\/main>/);
});

test("WizardPanel: heading, description, body and the wide action; no action, no action row", () => {
  const html = renderToStaticMarkup(h(WizardPanel, { title: "CV upload", description: "Add your CV.", action: h("button", null, "Continue") }, h("p", null, "BODY")));
  assert.match(html, /^<section class="ds-wizard-panel" aria-labelledby="ds-wizard-panel-title"><h1 id="ds-wizard-panel-title" class="ds-wizard-panel__title" tabindex="-1">CV upload<\/h1><p class="ds-wizard-panel__description">Add your CV\.<\/p><div class="ds-wizard-panel__body"><p>BODY<\/p><\/div><div class="ds-wizard-panel__action"><button>Continue<\/button><\/div><\/section>$/);
  assert.doesNotMatch(renderToStaticMarkup(h(WizardPanel, { title: "Waiting" })), /ds-wizard-panel__action/);
  assert.match(html, /<h1 [^>]*tabindex="-1"/, "the heading takes focus from script after a step change, not from Tab");
});

test("WizardLayout embedded (the player's Home inside the app shell): no top bar, logo or X, and no second main landmark", () => {
  const html = renderToStaticMarkup(h(WizardLayout, { steps: h("p", null, "STEPS"), embedded: true }, h("p", null, "BODY")));
  assert.match(html, /<div class="ds-wizard-screen ds-wizard-screen--embedded"><div class="ds-wizard"><div class="ds-wizard__body">/);
  assert.doesNotMatch(html, /ds-wizard__top|ds-wizard__close|<main/);
  assert.match(html, /<div class="ds-wizard__main"><p>BODY<\/p><\/div>/);
});

test("StepList sidebar variant: the full list with no dropdown toggle; each step closes the phone drawer; a tooltip only while the sidebar is collapsed", () => {
  const html = renderToStaticMarkup(h(StepList, { steps, selected: "cv", onSelect: () => undefined, label: "Setup steps", variant: "sidebar" }));
  assert.match(html, /^<nav class="ds-step-list ds-step-list--sidebar" aria-label="Setup steps"><ol class="ds-step-list__items" role="list">/);
  assert.doesNotMatch(html, /ds-step-list__toggle|aria-controls/);
  assert.equal((html.match(/data-close-drawer="true"/g) ?? []).length, 4);
  assert.match(html, /aria-current="step" data-close-drawer="true"/);
  assert.doesNotMatch(html, /title="/, "expanded: the title is on screen, no tooltip");
  const plain = renderToStaticMarkup(h(StepList, { steps, selected: "cv", onSelect: () => undefined }));
  assert.doesNotMatch(plain, /data-close-drawer|title="/, "the default list is unchanged");
});

test("WizardLayout without steps: no step column or illustration; the content takes the card", () => {
  const html = renderToStaticMarkup(h(WizardLayout, { embedded: true }, h("p", null, "Body")));
  assert.equal(html, '<div class="ds-wizard-screen ds-wizard-screen--embedded"><div class="ds-wizard"><div class="ds-wizard__body ds-wizard__body--single"><div class="ds-wizard__main"><p>Body</p></div></div></div></div>');
});

test("WizardPanel headerHidden and wide: the heading and description only for assistive technology (the heading keeps focus), the full width, no eyebrow", () => {
  const html = renderToStaticMarkup(h(WizardPanel, { title: "CV upload", description: "Upload your CV.", eyebrow: h("span", null, "Badge"), headerHidden: true, wide: true }, h("p", null, "Body")));
  assert.equal(html, '<section class="ds-wizard-panel ds-wizard-panel--wide ds-wizard-panel--header-hidden" aria-labelledby="ds-wizard-panel-title"><h1 id="ds-wizard-panel-title" class="ds-wizard-panel__title sr-only" tabindex="-1">CV upload</h1><p class="ds-wizard-panel__description sr-only">Upload your CV.</p><div class="ds-wizard-panel__body"><p>Body</p></div></section>');
});
