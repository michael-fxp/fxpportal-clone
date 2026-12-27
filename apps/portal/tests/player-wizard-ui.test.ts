import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StepList } from "@fxp/design-system";
import { PlayerWizardView } from "../src/components/player-wizard";
import { sidebarStepTarget, stepsDiffer } from "../src/components/player-sidebar-steps";
import { SHELL_BRAND } from "../src/components/portal-shell";
import { PlayerVideoStepView } from "../src/components/player-video-board";
import { videoProgress } from "../src/lib/video-progress";
import type { PaymentLinkState } from "../src/lib/payment-link";
import type { PlayerDetail } from "../src/lib/player-detail";
import { wizardSteps } from "../src/lib/player-wizard";
import type { WizardInput, WizardStepId } from "../src/lib/player-wizard";

/*
 * Issue #143: the player wizard as markup (no browser here): the frame, the sidebar's step list, each step's content, waiting panels without Continue and the Coming soon steps.
 * `view` gives the wizard's markup followed by the sidebar's step list (PlayerSidebarSteps renders the same StepList; its router hooks need a browser).
 * The sidebar drawer at 390px and the notification bell are checked in the browser (e2e 97-player-wizard).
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
  const shown = selected ?? steps.find(step => step.phase !== "done")!.id;
  return renderToStaticMarkup(createElement(PlayerWizardView, { detail: d, steps, selected: shown, onSelect: () => undefined }))
    + renderToStaticMarkup(createElement(StepList, { variant: "sidebar", numbered: true, label: "Setup steps", steps, selected: shown, onSelect: () => undefined, className: "player-sidebar-steps" }));
};
const stepStates = (html: string) => [...html.matchAll(/ds-step-list__step ds-step-list__step--(\w+)/g)].map(match => match[1]);
const CONTINUE = />Continue<\/button>/;
const css = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the wizard is the player's Home, inside the portal shell: no top bar, logo, X or step list of its own; the steps are at the top of the sidebar", () => {
  const steps = wizardSteps({ onboarding: "approved", cv: null, video: null });
  const wizard = renderToStaticMarkup(createElement(PlayerWizardView, { detail, steps, selected: "cv", onSelect: () => undefined }));
  assert.match(wizard, /<div class="ds-wizard-screen ds-wizard-screen--embedded player-wizard"><div class="ds-wizard"><div class="ds-wizard__body ds-wizard__body--single"><div class="ds-wizard__main"><section class="ds-wizard-panel[ "]/, "content only, and no second main landmark inside the shell");
  assert.doesNotMatch(wizard, /ds-wizard__top|ds-wizard__close|ds-wizard__brand|ds-wizard__side|ds-step-list/, "the shell holds the bell, My profile and the step list");
  const sidebar = view({ onboarding: "approved", cv: null, video: null }).slice(wizard.length);
  assert.match(sidebar, /^<nav class="ds-step-list ds-step-list--sidebar player-sidebar-steps" aria-label="Setup steps"><ol class="ds-step-list__items" role="list">/, "the full list, with no Step N of M dropdown toggle");
  assert.equal(stepStates(sidebar).length, 5);
  assert.equal([...sidebar.matchAll(/data-close-drawer="true"/g)].length, 5, "a press closes the phone drawer");
  assert.match(sidebar, /aria-current="step" data-close-drawer="true"/);
});

test("the sidebar: players see FUTXPERFORM; a step opens Home on that step, or only changes ?step= when Home is on screen", () => {
  assert.equal(SHELL_BRAND, "FUTXPERFORM", "every role sees the wordmark in capitals");
  assert.deepEqual(sidebarStepTarget("/player/profile", "", "video"), { push: "router", url: "/player/home?step=video" });
  assert.deepEqual(sidebarStepTarget("/settings", "?x=1", "cv"), { push: "router", url: "/player/home?step=cv" });
  assert.deepEqual(sidebarStepTarget("/player/home", "?step=cv", "video"), { push: "history", url: "?step=video" });
});

test("Home refreshes the sidebar when the layout's steps are out of date (an approval while the player was on another page)", () => {
  const before = wizardSteps({ onboarding: "pending_review", cv: null, video: null }), after = wizardSteps({ onboarding: "approved", cv: null, video: null });
  assert.equal(stepsDiffer(before, after), true);
  assert.equal(stepsDiffer(after, wizardSteps({ onboarding: "approved", cv: null, video: null })), false);
  assert.equal(stepsDiffer(undefined, after), true, "the layout could not read the steps (no list) and Home could: refresh once to bring the list back");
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
  assert.match(pay("expired"), /Your payment link has expired\. Contact the FUTXPERFORM team for a new one\./);
  assert.doesNotMatch(pay("expired"), />Pay now/);
  const withButton = view({ onboarding: "awaiting_payment", cv: null, video: null }, undefined, { journey: { onboarding: "awaiting_payment", receipt: false, video: null, payNowUrl: "https://pay.example.test/x", linkState: "unsent" } });
  assert.match(withButton, /Pay with the button below\. The team will email you a link to upload your receipt\./, "with Pay now the message does not say a link is still to come");
});

test("onboarding approved: steps 2 and 3 open, 4 and 5 locked; step 1 is done, read only, with Continue", () => {
  const html = view({ onboarding: "approved", cv: null, video: null });
  assert.deepEqual(stepStates(html), ["done", "current", "pending", "locked", "locked"]);
  assert.match(html, /<div class="cv-card--player"><section class="form-card cv-card__main">/, "the CV step: one card");
  assert.doesNotMatch(html, /CV progress|ds-progress-disclosure|progress-steps/, "issue #368: no CV progress in the step; the journey tracker shows it");
  // Screen 05 (proposal screens): the step bar and "Step 2 of 5 · CV upload" from the real steps, the display title and the line, visible; full width.
  assert.match(html, /<section class="ds-wizard-panel ds-wizard-panel--wide" aria-labelledby="ds-wizard-panel-title"><div class="ds-wizard-panel__eyebrow"><span class="ds-step-eyebrow"><div class="ds-step-segments" role="progressbar" aria-label="Your steps" aria-valuemin="1" aria-valuemax="5" aria-valuenow="2" aria-valuetext="Step 2 of 5">[^]*?<span class="ds-step-eyebrow__text">Step 2 of 5 · CV upload<\/span><\/span><\/div><h1 id="ds-wizard-panel-title" class="ds-wizard-panel__title" tabindex="-1">Build your CV<\/h1><p class="ds-wizard-panel__description">/, "the step header; full width");
  assert.doesNotMatch(html, /Your CV<\/h3>/);
  const first = view({ onboarding: "approved", cv: null, video: null }, "onboarding");
  assert.match(first, /<dt>Registration<\/dt><dd>Approved<\/dd>/);
  assert.match(first, /ds-wizard-panel__action"><button[^>]*><svg [^>]*class="ds-icon-motion ds-icon-motion--nudge"[^]*?<\/svg>Continue<\/button>/); // issue #300: the nudge icon
  assert.doesNotMatch(first, /Pay and upload/);
});

test("Video highlights uses the CV Upload layout: the step header, full width, the main card with no video progress (issue #368)", () => {
  const html = view({ onboarding: "approved", cv: null, video: "editing" }, "video");
  // Screen 06: the step header (step bar, "Step 3 of 5 · Video highlights", the display title) is visible; the main card follows.
  assert.match(html, /<section class="ds-wizard-panel ds-wizard-panel--wide" aria-labelledby="ds-wizard-panel-title"><div class="ds-wizard-panel__eyebrow">[^]*?Step 3 of 5 · Video highlights<\/span><\/span><\/div><h1 id="ds-wizard-panel-title" class="ds-wizard-panel__title" tabindex="-1">Your highlights<\/h1>/i);
  assert.match(html, /<div class="video-step"><section class="form-card video-step__main">/);
  assert.doesNotMatch(html, /Video progress|ds-progress-disclosure|progress-steps/);
});

test("videoProgress: footage not sent, team check, files missing as the one error, editing, your review, done", () => {
  assert.deepEqual([null, "admin_review", "files_missing", "revision", "player_review", "done"].map(status => videoProgress(status as never).current), [0, 1, 1, 2, 3, 5]);
  assert.equal(videoProgress("files_missing").error, true);
  assert.equal(videoProgress("revision").steps[2].description, "Making your changes");
  assert.equal(videoProgress(null, true).current, 5, "a GHL video link completes every step");
});

test("the CV waiting for the team check shows a status panel with what happens next, and Continue only while the footage is the player's to send (issue #819)", () => {
  const html = view({ onboarding: "approved", cv: "own_check", video: null }, "cv");
  assert.match(html, /<div role="status" class="player-wizard__status">.*We are doing a quick check of the CV you uploaded/);
  assert.match(html, CONTINUE);
  assert.doesNotMatch(view({ onboarding: "approved", cv: "own_check", video: "admin_review" }, "cv"), CONTINUE);
});

test("a done step opens again in read-only mode: the approved CV has no upload or decision buttons, and Continue", () => {
  const html = view({ onboarding: "approved", cv: "approved", video: null }, "cv");
  assert.match(html, /Done<\/span>/);
  assert.doesNotMatch(html, /Upload my own CV|Approve<\/button>|Ask for a change/);
  assert.match(html, CONTINUE);
});

test("Opportunities, and the Shortlist form while it is off, say Coming soon in a full-width card (owner, 18 Nov), under the step header (screens 05 and 06)", () => {
  for (const id of ["shortlist", "opportunities"] as const) {
    const html = view({ onboarding: "approved", cv: null, video: null }, id);
    assert.match(html, /ds-wizard-panel--wide/, id);
    assert.match(html, /<section class="[^"]*player-wizard__notice[^"]*"><svg[^]*is coming soon\.<\/p><\/section>/, id);
    assert.match(html, /<span class="ds-step-eyebrow__text">Step \d of 5 · /, id);
    assert.doesNotMatch(html, /fxp-empty/, id);
    assert.doesNotMatch(html, CONTINUE, id);
  }
});

test("the video step shows its forms in the content area, not in a modal", () => {
  const form = renderToStaticMarkup(createElement(PlayerVideoStepView, { card: { state: "form", cvUrl: "" }, onChanged: () => undefined }));
  assert.match(form, /Next: Clips<\/button>/);
  assert.doesNotMatch(form, /aria-label="Footage steps"/, "issue #368: no parts stepper");
  assert.doesNotMatch(form, /role="dialog"|ds-kanban/);
  const review = renderToStaticMarkup(createElement(PlayerVideoStepView, { card: { state: "video", cvUrl: "", video: { status: "player_review", onScreenLabel: "", clipNote: "", missingFilesNote: null, revisionsLeft: 3, photos: [], clips: [], finalUrl: "https://example.test/final", revisions: [] } }, onChanged: () => undefined }));
  assert.match(review, /Ready for your review/);
  assert.match(review, /Approve video<\/button>/);
  assert.doesNotMatch(review, /role="dialog"/);
});

test("issue #164 & #182: the CV step opens directly on the FXP portal form, never Upload my own CV or the GHL frame", () => {
  const none = view({ onboarding: "approved", cv: null, video: null }, "cv");
  assert.doesNotMatch(none, /Upload my own CV|aria-label="How to add your CV"/); assert.match(none, /Loading your CV form/);
  const steps = wizardSteps({ onboarding: "approved", cv: "form_sent", video: null });
  const sent = renderToStaticMarkup(createElement(PlayerWizardView, { detail: { ...detail, cv: { status: "form_sent", source: "generated", note: null, hasFile: false } }, steps, selected: "cv", onSelect: () => undefined }));
  assert.doesNotMatch(sent, /<iframe|ds-embedded-frame/);
  assert.match(sent, /Loading your CV form/);
});

test("owner, 18 Nov: the player sidebar's steps are numbered, Continue keeps the button's own width, and the player shell is an inset card", () => {
  const steps = wizardSteps({ onboarding: "approved", cv: null, video: null });
  const wizard = renderToStaticMarkup(createElement(PlayerWizardView, { detail, steps, selected: "onboarding", onSelect: () => undefined }));
  const sidebar = view({ onboarding: "approved", cv: null, video: null }, "onboarding").slice(wizard.length);
  assert.deepEqual([...sidebar.matchAll(/<span class="ds-step-list__number">(\d)(?:<!-- -->)?\. <\/span>([^<]+)/g)].map(match => `${match[1]}. ${match[2]}`),
    ["1. Payment & approval", "2. CV upload", "3. Video highlights", "4. Shortlist form", "5. Opportunities"].map(text => text.replace("&", "&amp;")));
  assert.match(wizard, /ds-wizard-panel__action"><button class="btn btn-primary" type="button"><svg [^>]*class="ds-icon-motion ds-icon-motion--nudge"[^]*?<\/svg>Continue<\/button>/, "a default button, not the large one (issue #300: with the nudge icon)");
  assert.doesNotMatch(css("../../shared/design-system/src/styles/wizard-layout.css"), /\.ds-wizard-panel__action>[^{]*\{width:100%/, "no rule stretches Continue");
  assert.match(css("../src/components/portal-shell.tsx"), /inset=\{user\.key === "player"\}/, "only players get the inset card");
  assert.match(css("../src/components/player-sidebar-steps.tsx"), /<StepList variant="sidebar" numbered /, "the portal's sidebar list is the numbered one rendered above");
});

test("screens 05 and 06 (in place of owner, 18 Nov): every step shows its step bar, eyebrow, display title and line, no Done badge; Payment & approval sits in a card with Continue under it", () => {
  const steps = wizardSteps({ onboarding: "approved", cv: null, video: null });
  for (const selected of ["onboarding", "cv", "video", "shortlist"] as const) {
    const html = renderToStaticMarkup(createElement(PlayerWizardView, { detail, steps, selected, onSelect: () => undefined }));
    assert.match(html, /class="ds-wizard-panel__title" tabindex="-1"/, `${selected}: the visible heading takes focus`);
    assert.match(html, new RegExp(`Step ${steps.findIndex(step => step.id === selected) + 1} of ${steps.length} · `), `${selected}: the eyebrow counts the real steps`);
    assert.match(html, /class="ds-wizard-panel__description"/, `${selected}: the visible line`);
    assert.doesNotMatch(html, /StatusBadge|ds-status-badge|>Done</, `${selected}: no Done badge`);
  }
  const first = renderToStaticMarkup(createElement(PlayerWizardView, { detail, steps, selected: "onboarding", onSelect: () => undefined }));
  assert.match(first, /ds-wizard-panel--wide/);
  assert.match(first, /<section class="[^"]*onboarding-step__main[^"]*"><dl class="player-info">[^]*<\/dl><\/section><\/div><div class="ds-wizard-panel__action"><button[^>]*><svg [^]*?<\/svg>Continue/, "the rows in one card, Continue under it");
  assert.match(css("../src/components/player-wizard.tsx"), /useCrumbTitle\(`\$\{steps\.indexOf\(step\) \+ 1\}\. \$\{step\.title\}`\)/, "the step names the last breadcrumb, numbered as in the sidebar");
});
