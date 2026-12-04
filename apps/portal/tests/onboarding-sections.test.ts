// Issue #371: the Onboard Player form's four numbered sections that open and close, Expand all, errors opening a closed section, and the live Pathway tag.
import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OnboardingForm } from "../src/components/onboarding-form";
import { OnboardingSteps } from "../src/components/onboarding-steps";
import { PathwaySetupSection } from "../src/components/pathway-setup-section";
import { journeyProgress } from "../src/lib/onboarding-progress";
import { DEFAULT_OPEN, SECTION_KEYS, allOpen, openForErrors, pathwayTag, sectionOf, setAll } from "../src/lib/onboarding-sections";
import { emptyAnswers } from "../src/lib/onboarding";
import { emptySetup } from "../src/lib/payment-plan";

Object.assign(globalThis, { React });
const form = (props: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(OnboardingForm, { newFlow: true, businessToday: "2026-12-02", ...props } as never));
/** The toggle of the section with this id: its aria-expanded value and whether its panel is hidden. */
function state(html: string, id: string) {
  const toggle = html.match(new RegExp(`aria-expanded="(true|false)" aria-controls="${id}-panel"`));
  const panel = html.match(new RegExp(`<div class="form-fields" id="${id}-panel"( hidden="")?>`));
  assert.ok(toggle && panel, `section ${id}`);
  return { expanded: toggle[1] === "true", hidden: Boolean(panel[1]) };
}

test("the page header: Onboard Player, the subtitle and Expand all sections, then the journey, then the form", () => {
  const html = form({ journey: createElement("nav", { "aria-label": "Journey" }) });
  const order = ["<h1>Onboard Player</h1>", "Register a new player, configure payment terms, and prepare their acceptance letter.", ">Expand all sections</button>", 'aria-label="Journey"', '<form class="form-sections"'];
  const at = order.map(text => html.indexOf(text));
  assert.ok(at.every((value, index) => value >= 0 && (index === 0 || value > at[index - 1])), JSON.stringify(at));
});

test("default open states: Player and Payment setup open, Pathway and Acceptance Letter closed; no section numbers shown; tags and Consent intact", () => {
  const html = form();
  assert.deepEqual(["contact", "setup", "pathway", "letter"].map(id => state(html, id)), [
    { expanded: true, hidden: false }, { expanded: true, hidden: false }, { expanded: false, hidden: true }, { expanded: false, hidden: true },
  ]);
  assert.doesNotMatch(html, /form-section__number/);
  for (const title of ["Player", "Payment setup", "Pathway", "Acceptance Letter"] as const)
    assert.match(html, new RegExp(`class="form-section__toggle"[^>]*>${title}</button>`));
  assert.equal(html.match(/<span class="ds-tone-chip ds-tone-chip--warning">Required<\/span>/g)?.length, 2);
  assert.match(html, /ds-tone-chip--gold">Letter: Full<\/span>/);
  assert.match(html, /ds-tone-chip--neutral">Call notes &amp; route<\/span>/);
  assert.match(html, /<section class="form-section form-section--card" id="payment" aria-labelledby="payment-title"><div class="form-section__heading"><div class="form-section__titles"><div class="form-section__title-row"><h2 id="payment-title">Consent<\/h2>/, "Consent is a card, not collapsible");
  assert.ok(html.includes('name="routeConfirmed"'), "a closed section keeps its fields mounted");
});

test("the sub-groups follow the mockup", () => {
  const html = form();
  const groups = [...html.matchAll(/<div class="form-group"[^>]*>(?:<div class="form-group__head"><h3[^>]*>([^<]+)<\/h3>(?:<span class="form-group__aside">([^<]+)<\/span>)?)?/g)].map(match => match[1] ?? "(untitled)");
  assert.deepEqual(groups, ["Lead lookup", "Identity &amp; contact", "Eligibility &amp; positions", "Program &amp; pricing", "Deadline &amp; billing", "Commitment", "Window staircase",
    "Strategy call &amp; goals", "(untitled)", "Route &amp; letter copy"]);
  assert.match(html, /<h3[^>]*>Lead lookup<\/h3><span class="form-group__aside">Optional auto-fill<\/span>/);
  assert.match(html, /<details class="form-disclosure"><summary class="form-disclosure__summary"><span>Alternative payment methods \(if the player asks for another way to pay\)<\/span>/);
});

test("Expand all opens every section and then reads Collapse all; the old form (a correction) has no Expand all and no numbered sections", () => {
  assert.equal(allOpen(DEFAULT_OPEN), false);
  assert.deepEqual(setAll(true), { player: true, payment: true, pathway: true, letter: true });
  assert.equal(allOpen(setAll(true)), true);
  assert.equal(allOpen(setAll(false)), false);
  const old = form({ newFlow: false, replaces: "sub-1", initial: emptyAnswers() });
  assert.ok(!old.includes("Expand all sections") && !old.includes("form-section__toggle"));
  assert.match(old, /<h2>Correct Player Onboarding<\/h2>/);
});

test("an error in a closed section opens it on save; consent opens none; the others keep their state", () => {
  assert.deepEqual(openForErrors(DEFAULT_OPEN, ["routeConfirmed"]), { ...DEFAULT_OPEN, letter: true });
  assert.deepEqual(openForErrors(DEFAULT_OPEN, ["window2Level", "firstName"]), { ...DEFAULT_OPEN, pathway: true });
  assert.deepEqual(openForErrors({ ...DEFAULT_OPEN, payment: false }, ["instalments.1.amount"]), DEFAULT_OPEN);
  assert.deepEqual(openForErrors(setAll(false), ["consent"]), setAll(false));
});

test("every answer and setup field belongs to one section, except the consent tick", () => {
  const keys = [...Object.keys(emptyAnswers()), ...Object.keys(emptySetup())];
  assert.deepEqual(keys.filter(key => !sectionOf(key)), ["consent"]);
  assert.ok(SECTION_KEYS.every(section => keys.some(key => sectionOf(key) === section)));
});

test("the Pathway tag follows the letter version live: Committed Two Window or a proven spender gives Two Window only", () => {
  const tag = (patch: Record<string, string>) => renderToStaticMarkup(createElement(PathwaySetupSection, { setup: { ...emptySetup(), ...patch }, errors: {}, onChange: () => undefined, today: "2026-12-02" }))
    .match(/ds-tone-chip--gold">([^<]+)</)?.[1];
  assert.equal(tag({}), "Letter: Full");
  assert.equal(tag({ commitment: "committed_two" }), "Letter: Two Window only");
  assert.equal(tag({ commitment: "undecided", provenSpender: "yes" }), "Letter: Two Window only");
  assert.equal(pathwayTag("full"), "Letter: Full");
});

test("restyle layout: full-width wide controls, segmented pill trays, multi-column checkbox grids, label-row counters, horizontal stepper and split Consent footer", () => {
  const html = form();
  // Segmented pill trays on Onboard by, EU home VAT question and Verbal commitment.
  assert.equal(html.match(/class="choice-field choice-field--segmented"/g)?.length, 3);
  // Multi-column CheckboxGroups: Target regions (4 cols) and Struggles (3 cols).
  assert.match(html, /fxp-checkbox-group fxp-checkbox-group--cols-4[^]*?Target regions/);
  assert.match(html, /fxp-checkbox-group fxp-checkbox-group--cols-3[^]*?Struggles/);
  // Right-aligned label counters for Letter opening (0/1200) and Why this pathway (0/400).
  assert.match(html, /<div class="wizard-field__head"><label[^>]*>Letter opening \*<\/label><span class="wizard-field__aside">0\/1200<\/span><\/div>/);
  assert.match(html, /<div class="wizard-field__head"><label[^>]*>Why this pathway \*<\/label><span class="wizard-field__aside">0\/400<\/span><\/div>/);
  // Wide controls: Find the lead, Positions, Currency, Why window 1, Why window 2, Level detail, Case study, Letter opening, Why this pathway.
  for (const label of ["Find the lead", "Currency \\*", "Why window 1 \\*", "Why window 2 \\*", "Level detail", "Case study \\*", "Letter opening \\*", "Why this pathway \\*"]) {
    assert.match(html, new RegExp(`<div class="wizard-field wide">(?:<div class="wizard-field__head">)?<label[^>]*>${label}</label>`), `expected wide on ${label}`);
  }
  assert.match(html, /class="ds-list-picker wide"[^]*?Positions/);
  // Section 5 footer: divided split FormActions with Save registration left, DraftStatus + Clear form right.
  assert.match(html, /class="form-actions form-actions--start form-actions--divided form-actions--split"/);
  assert.match(html, /class="form-actions__primary"[^]*?>Save registration<\/button>/);
  assert.match(html, /class="form-actions__aside"[^]*?class="draft-status"[^]*?>Clear form<\/button>/);
  // Horizontal 6-step OnboardingSteps card.
  const stepsHtml = renderToStaticMarkup(createElement(OnboardingSteps, { horizontal: true, progress: journeyProgress({ status: "draft", link: null, cv: null, video: null }) }));
  assert.match(stepsHtml, /class="form-card onboarding-steps"/);
  assert.match(stepsHtml, /class="progress-steps progress-steps--horizontal"/);
});
