import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlayerWizardView } from "../src/components/player-wizard";
import { PlayerVideoStepView } from "../src/components/player-video-board";
import type { PaymentLinkState } from "../src/lib/payment-link";
import type { PlayerDetail } from "../src/lib/player-detail";
import { wizardSteps } from "../src/lib/player-wizard";
import type { WizardInput, WizardStepId } from "../src/lib/player-wizard";

/*
 * Issue #143: the player wizard as markup (no browser here): the frame, the step list, each step's content, waiting panels without Continue and the Coming soon steps.
 * The 390px "Step N of 5" bar and the notification bell are checked in the browser (e2e 97-player-wizard).
 */
Object.assign(globalThis, { React });

const detail: PlayerDetail = {
  player: {
    id: "c1", name: "James T.", window: "Single", passportRegion: "Non-EU", passportCountry: ["United States"], positions: ["ST"], partners: [],
    cvUrl: "", videoUrl: "", tmUrl: "", age: 24, preferredCountries: [], club: "", paymentPlan: "", dateOfBirth: "2002-02-14", email: "james@example.test", phone: "", programStatus: "", list: "active",
  },
  submission: null, closer: null, payment: { label: "Paid in full", priceMinor: 120000, verifiedMinor: 120000, remainingMinor: 0, currency: "USD" },
  pause: null, guardian: null, cv: null, activity: [],
  nextAction: { kind: "none", title: "No pending action", description: "Nothing is needed from you right now." },
  journey: { onboarding: "approved", receipt: true, video: null, payNowUrl: null, linkState: null },
};
const view = (input: WizardInput, selected?: WizardStepId, extra: Partial<PlayerDetail> = {}) => {
  const steps = wizardSteps(input), d = { ...detail, ...extra, cv: input.cv ? { status: input.cv, source: "own" as const, note: null, hasFile: true } : null, journey: { ...detail.journey!, ...extra.journey, onboarding: input.onboarding, video: input.video } };
  return renderToStaticMarkup(createElement(PlayerWizardView, { detail: d, steps, selected: selected ?? steps.find(step => step.phase !== "done")!.id, onSelect: () => undefined }));
};
const stepStates = (html: string) => [...html.matchAll(/ds-step-list__step ds-step-list__step--(\w+)/g)].map(match => match[1]);
const CONTINUE = />Continue<\/button>/;

test("the wizard is the player's Home, inside the portal shell: no top bar, logo or X of its own; the step list with 5 steps and the content area", () => {
  const html = view({ onboarding: "approved", cv: null, video: null });
  assert.match(html, /<div class="ds-wizard-screen ds-wizard-screen--embedded player-wizard">/);
  assert.doesNotMatch(html, /ds-wizard__top|ds-wizard__close|ds-wizard__brand/, "the shell holds the bell and My profile");
  assert.match(html, /<nav class="ds-step-list" aria-label="Setup steps">/);
  assert.equal(stepStates(html).length, 5);
  assert.match(html, /<div class="ds-wizard__main"><section class="ds-wizard-panel"/, "no second main landmark inside the shell");
});

test("onboarding not approved: step 1 current, 2 to 5 locked; without a receipt the player is told how to pay, with Pay now when the sender gave one", () => {
  const html = view({ onboarding: "awaiting_payment", cv: null, video: null }, undefined, { journey: { onboarding: "awaiting_payment", receipt: false, video: null, payNowUrl: "https://pay.example.test/x", linkState: "sent" } });
  assert.deepEqual(stepStates(html), ["current", "locked", "locked", "locked", "locked"]);
  assert.match(html, /<dt>Receipt<\/dt><dd>Not uploaded<\/dd>/);
  assert.match(html, /Pay and upload your receipt/);
  assert.match(html, /href="https:\/\/pay\.example\.test\/x" target="_blank" rel="noopener noreferrer">Pay now/);
  assert.doesNotMatch(html, CONTINUE);
  const locked = view({ onboarding: "awaiting_payment", cv: null, video: null }, "cv");
  assert.match(locked, /This step opens when <strong>Payment &amp; approval<\/strong> is done/);
  const waiting = view({ onboarding: "pending_review", cv: null, video: null });
  assert.match(waiting, /role="status".*The team is checking your receipt/);
  assert.doesNotMatch(waiting, CONTINUE);
});

test("no receipt in D1 (a fully paid registration): the Receipt row says None on file and pending review says the team is checking the registration", () => {
  const noReceipt = { journey: { onboarding: "pending_review" as const, receipt: false, video: null, payNowUrl: null, linkState: null } };
  const waiting = view({ onboarding: "pending_review", cv: null, video: null }, undefined, noReceipt);
  assert.match(waiting, /<dt>Receipt<\/dt><dd>None on file<\/dd>/);
  assert.match(waiting, /role="status".*The team is checking your registration/);
  assert.doesNotMatch(waiting, /checking your receipt|>Uploaded</);
  const approved = view({ onboarding: "approved", cv: null, video: null }, "onboarding", { journey: { ...noReceipt.journey, onboarding: "approved" } });
  assert.match(approved, /<dt>Receipt<\/dt><dd>None on file<\/dd>/);
  const withReceipt = view({ onboarding: "approved", cv: null, video: null }, "onboarding");
  assert.match(withReceipt, /<dt>Receipt<\/dt><dd>Uploaded<\/dd>/);
});

test("the payment message says one thing per link state: none yet, open, or no longer usable", () => {
  const pay = (linkState: PaymentLinkState | null) => view({ onboarding: "awaiting_payment", cv: null, video: null }, undefined, { journey: { onboarding: "awaiting_payment", receipt: false, video: null, payNowUrl: null, linkState } });
  assert.match(pay(null), /The team will email you a payment link\./);
  assert.match(pay("sent"), /Open the payment link in the email we sent you to upload your receipt\./);
  for (const state of ["unsent", "send_failed"] as const) assert.match(pay(state), /The team will email you a payment link\./, state);
  for (const state of ["revoked", "used"] as const) assert.match(pay(state), /Your payment link is no longer valid\. The team will send you a new one\./, state);
  assert.match(pay("expired"), /Your payment link has expired\. Contact the FutXPerform team for a new one\./);
  assert.doesNotMatch(pay("expired"), />Pay now/);
  const withButton = view({ onboarding: "awaiting_payment", cv: null, video: null }, undefined, { journey: { onboarding: "awaiting_payment", receipt: false, video: null, payNowUrl: "https://pay.example.test/x", linkState: "unsent" } });
  assert.match(withButton, /Pay with the button below\. The team will email you a link to upload your receipt\./, "with Pay now the message does not say a link is still to come");
});

test("onboarding approved: steps 2 and 3 open, 4 and 5 locked; step 1 is done, read only, with Continue", () => {
  const html = view({ onboarding: "approved", cv: null, video: null });
  assert.deepEqual(stepStates(html), ["done", "current", "pending", "locked", "locked"]);
  assert.match(html, /<h3 id="cv-card-title">Your CV<\/h3>/, "the CV step holds the CV card");
  const first = view({ onboarding: "approved", cv: null, video: null }, "onboarding");
  assert.match(first, /<dt>Registration<\/dt><dd>Approved<\/dd>/);
  assert.match(first, /ds-wizard-panel__action"><button[^>]*>Continue<\/button>/);
  assert.doesNotMatch(first, /Pay and upload/);
});

test("the CV waiting for the team check shows a status panel with what happens next and no Continue", () => {
  const html = view({ onboarding: "approved", cv: "own_check", video: null }, "cv");
  assert.match(html, /<div role="status" class="player-wizard__status">.*We are doing a quick check of the CV you uploaded/);
  assert.doesNotMatch(html, CONTINUE);
});

test("a done step opens again in read-only mode: the approved CV has no upload or decision buttons, and Continue", () => {
  const html = view({ onboarding: "approved", cv: "approved", video: null }, "cv");
  assert.match(html, /Done<\/span>/);
  assert.doesNotMatch(html, /Upload my own CV|Approve<\/button>|Ask for a change/);
  assert.match(html, CONTINUE);
});

test("Shortlist and Opportunities show a Coming soon empty state", () => {
  for (const id of ["shortlist", "opportunities"] as const) {
    const html = view({ onboarding: "approved", cv: null, video: null }, id);
    assert.match(html, /<div class="fxp-empty">.*is coming soon\.<\/p><\/div>/, id);
    assert.doesNotMatch(html, CONTINUE, id);
  }
});

test("the video step shows its forms in the content area, not in a modal", () => {
  const form = renderToStaticMarkup(createElement(PlayerVideoStepView, { card: { state: "form", cvUrl: "" }, onChanged: () => undefined }));
  assert.match(form, /Send for review<\/button>/);
  assert.doesNotMatch(form, /role="dialog"|ds-kanban/);
  const review = renderToStaticMarkup(createElement(PlayerVideoStepView, { card: { state: "video", cvUrl: "", video: { status: "player_review", onScreenLabel: "", clipNote: "", missingFilesNote: null, revisionsLeft: 3, photos: [], clips: [], finalUrl: "https://example.test/final" } }, onChanged: () => undefined }));
  assert.match(review, /Ready for your review/);
  assert.match(review, /Approve video<\/button>/);
  assert.doesNotMatch(review, /role="dialog"/);
});

test("the CV step uses the player's CV form address (cvForm) when there is no CV row yet", () => {
  const url = "https://forms.example.test/cv?first=James";
  const none = view({ onboarding: "approved", cv: null, video: null }, "cv", { cvForm: url });
  assert.match(none, /aria-label="How to add your CV"/); assert.match(none, /Create one with us/);
  const steps = wizardSteps({ onboarding: "approved", cv: "form_sent", video: null });
  const sent = renderToStaticMarkup(createElement(PlayerWizardView, { detail: { ...detail, cvForm: url, cv: { status: "form_sent", source: "generated", note: null, hasFile: false } }, steps, selected: "cv", onSelect: () => undefined }));
  assert.match(sent, /<iframe class="ds-embedded-frame" src="https:\/\/forms\.example\.test\/cv\?first=James" title="CV form"/);
});
