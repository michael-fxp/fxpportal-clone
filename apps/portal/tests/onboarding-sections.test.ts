// Issue #371, revised by issue #705: the Onboard Player form's four numbered sections, now always open (no chevrons, no Expand all), the error count in a section header, and the live Pathway tag.
import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LetterSetupSection } from "../src/components/letter-setup-section";
import { OnboardingForm } from "../src/components/onboarding-form";
import { OnboardingSteps } from "../src/components/onboarding-steps";
import { PathwaySetupSection } from "../src/components/pathway-setup-section";
import { journeyProgress } from "../src/lib/onboarding-progress";
import * as sections from "../src/lib/onboarding-sections";
import { SECTION_KEYS, pathwayTag, sectionErrorCount, sectionOf } from "../src/lib/onboarding-sections";
import { FORM_SECTION, PAYMENT_SECTION, emptyAnswers } from "../src/lib/onboarding";
import { emptySetup } from "../src/lib/payment-plan";

Object.assign(globalThis, { React });
const form = (props: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(OnboardingForm, { newFlow: true, businessToday: "2026-12-02", ...props } as never));
const OPEN = (editing: "why" | "letter") => ({ editing, onEdit: () => undefined, onSave: () => undefined, onCancel: () => undefined });

test("the page header: Onboard Player and the subtitle, then the journey, then the form; nothing else in the top bar", () => {
  const html = form({ journey: createElement("nav", { "aria-label": "Journey" }) });
  const order = ["<h1>Onboard Player</h1>", "Register a new player, configure payment terms, and prepare their acceptance letter.", 'aria-label="Journey"', '<form class="form-sections"'];
  const at = order.map(text => html.indexOf(text));
  assert.ok(at.every((value, index) => value >= 0 && (index === 0 || value > at[index - 1])), JSON.stringify(at));
  assert.ok(!/Expand all|Collapse all|Call Cockpit/i.test(html), "no Expand all, no Collapse all, no Call Cockpit chip");
});

test("every section is always open: plain headings, no chevron toggles, no collapsed panels, no section numbers; tags and Consent intact", () => {
  const html = form();
  assert.doesNotMatch(html, /form-section__toggle|aria-expanded="(true|false)" aria-controls="[a-z]+-panel"|form-section__number| hidden=""><div class="form-group/);
  for (const id of ["contact", "setup", "pathway", "letter"]) assert.match(html, new RegExp(`<section class="form-section form-section--card" id="${id}" aria-labelledby="${id}-title">`), id);
  for (const title of ["Player", "Payment setup", "Pathway", "Acceptance Letter"] as const) assert.match(html, new RegExp(`<h2 id="[a-z]+-title">${title}</h2>`), title);
  assert.equal(html.match(/<span class="ds-tone-chip ds-tone-chip--warning">Required<\/span>/g)?.length, 2);
  assert.match(html, /ds-tone-chip--gold">Letter: Full<\/span>/);
  assert.match(html, /ds-tone-chip--neutral">Call notes &amp; route<\/span>/);
  assert.match(html, /<section class="form-section form-section--card" id="payment" aria-labelledby="payment-title"><div class="form-section__heading"><div class="form-section__titles"><div class="form-section__title-row"><h2 id="payment-title">Consent<\/h2>/, "Consent is a card");
  assert.ok(html.includes('name="routeConfirmed"'), "the route confirmation is on the page");
  // The open-state code is gone from the library.
  for (const name of ["DEFAULT_OPEN", "allOpen", "setAll", "openForErrors"]) assert.ok(!(name in sections), name);
});

test("the correction form (a ?from= link) is the old form: two cards, no Edit buttons, no modals, no numbered sections", () => {
  const old = form({ newFlow: false, replaces: "sub-1", initial: emptyAnswers() });
  assert.ok(!old.includes("Expand all") && !old.includes("form-section__toggle") && !old.includes("Edit player details") && !old.includes("ds-summary-grid"));
  assert.match(old, /<h2>Correct Player Onboarding<\/h2>/);
  assert.match(old, /name="whatsapp"/); assert.match(old, /name="respondentRole"/); assert.match(old, /name="program"/);
  assert.match(old, new RegExp(`<h2 id="contact-title">${FORM_SECTION.title}</h2>`)); assert.match(old, new RegExp(`<h2 id="payment-title">${PAYMENT_SECTION.title}</h2>`));
  assert.equal(old.match(/<section class="form-section/g)?.length, 2, "two cards");
});

test("an error counts in its section header, and only there: a section with no error shows no count", () => {
  assert.equal(sectionErrorCount({ firstName: "Enter the first name.", country: "Choose a country." }, "player"), 2);
  assert.equal(sectionErrorCount({ firstName: "x", window2Level: "y", routeConfirmed: "z" }, "pathway"), 1);
  assert.equal(sectionErrorCount({ "instalments.1.amount": "x", "instalments.2.date": "y" }, "payment"), 2, "an instalment key counts once for each field");
  assert.equal(sectionErrorCount({ consent: "Tick to agree." }, "letter"), 0, "consent belongs to no section");
  assert.equal(sectionErrorCount({ firstName: "" }, "player"), 0, "an empty message is no error");
  const html = renderToStaticMarkup(createElement(LetterSetupSection, { setup: emptySetup(), errors: { routeConfirmed: "Confirm.", pathway: "Write it." }, onChange: () => undefined, today: "2026-12-02" }));
  assert.match(html, /form-section__errors[^]*?2 errors/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(LetterSetupSection, { setup: emptySetup(), errors: {}, onChange: () => undefined, today: "2026-12-02" })), /form-section__errors/);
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

test("window 1 offers four labelled windows with the dates line under them (#788)", () => {
  const html = renderToStaticMarkup(createElement(PathwaySetupSection, { setup: emptySetup(), errors: {}, onChange: () => undefined, today: "2026-12-26" }));
  const field = html.slice(html.indexOf("Window 1 (required)"), html.indexOf("Window 1 level"));
  assert.deepEqual([...field.matchAll(/(?:Early|Mid) \d{4} \([^)]+\)/g)].map(match => match[0]), ["Early 2027 (Jan to Mar)", "Mid 2027 (Jun to Sep)", "Early 2028 (Jan to Mar)", "Mid 2028 (Jun to Sep)"]);
  assert.match(field, /class="field-help">Exact dates depend on the country\.<\/p>/);
});

test("layout: segmented trays fill the row, tiles and checkbox tiles, label-row counters in the letter modal, horizontal stepper and split Consent footer", () => {
  const html = form();
  // Segmented pill trays that fill the row: Payment option, Onboard by, EU home, Verbal commitment, Window 1, Window 1 level, Window 2 timing, Window 2 level (Program joins when the account has a price list).
  assert.equal(html.match(/class="choice-field choice-field--segmented choice-field--fill"/g)?.length, 8);
  // Current level and The move are tiles; What it's for, Target regions and Struggles are checkbox tiles (1, 2 and 2 columns).
  assert.match(html, /class="choice-field choice-field--tiles"[^]*?Current level/);
  assert.match(html, /class="choice-field choice-field--list"[^]*?The move/);
  assert.match(html, /fxp-checkbox-group--cols-1 fxp-checkbox-group--tiles[^]*?What it&#x27;s for/);
  assert.match(html, /fxp-checkbox-group--cols-2 fxp-checkbox-group--tiles[^]*?Target regions/);
  assert.match(html, /fxp-checkbox-group--cols-2 fxp-checkbox-group--tiles[^]*?Struggles/);
  // Right-aligned label counters for Letter opening (0/1200) and Why this pathway (0/400), in the letter modal.
  const letter = renderToStaticMarkup(createElement(LetterSetupSection, { setup: emptySetup(), errors: {}, onChange: () => undefined, today: "2026-12-02", modal: OPEN("letter") }));
  assert.match(letter, /<div class="wizard-field__head"><label[^>]*>Letter opening \*<\/label><span class="wizard-field__aside">0\/1200<\/span><\/div>/);
  assert.match(letter, /<div class="wizard-field__head"><label[^>]*>Why this pathway \*<\/label><span class="wizard-field__aside">0\/400<\/span><\/div>/);
  // Wide controls: Find the lead on the page; Case study, Letter opening, Why this pathway (letter modal); Why window 1 and 2 stack in the staircase modal.
  assert.match(html, /<div class="wizard-field wide"><div class="wizard-field__head"><label[^>]*>Find the lead<\/label>/);
  const why = renderToStaticMarkup(createElement(PathwaySetupSection, { setup: emptySetup(), errors: {}, onChange: () => undefined, today: "2026-12-02", modal: OPEN("why") }));
  for (const label of ["Why window 1 \\*", "Why window 2 \\*"]) assert.match(why, new RegExp(`<form class="fxp-stack edit-modal"[^]*?<label[^>]*>${label}</label>`), `expected ${label} in the staircase modal`);
  for (const label of ["Case study \\*", "Letter opening \\*", "Why this pathway \\*"]) assert.match(letter, new RegExp(`<div class="wizard-field wide">(?:<div class="wizard-field__head">)?<label[^>]*>${label}</label>`), `expected wide on ${label}`);
  // Positions are order chips on the page.
  assert.match(html, /class="ds-chip-toggles ds-chip-toggles--ordered"/);
  // Section 5 footer: divided split FormActions with Save registration left, DraftStatus + Clear form right.
  assert.match(html, /class="form-actions form-actions--start form-actions--divided form-actions--split"/);
  assert.match(html, /class="form-actions__primary"[^]*?>Save registration<\/button>/);
  assert.match(html, /class="form-actions__aside"[^]*?class="draft-status"[^]*?>Clear form<\/button>/);
  // Horizontal 6-step OnboardingSteps card.
  const stepsHtml = renderToStaticMarkup(createElement(OnboardingSteps, { horizontal: true, progress: journeyProgress({ status: "draft", link: null, cv: null, video: null }) }));
  assert.match(stepsHtml, /class="form-card onboarding-steps"/);
  assert.match(stepsHtml, /class="progress-steps progress-steps--horizontal"/);
});
