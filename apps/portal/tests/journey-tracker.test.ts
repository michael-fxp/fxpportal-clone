// Issue #368 (R2 §8): the one journey tracker. When each step is done, the current step, greyed later steps, and sub-steps only under the current step.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JOURNEY_STEPS, cvSent, footageSent, frameJourney, journeyTracker, withLive } from "../src/lib/journey-tracker";
import type { JourneyInput } from "../src/lib/journey-tracker";
import { CV_REQUIRED_SECTIONS, cvSectionsDone, emptyCvAnswers } from "../src/lib/cv-answers";
import { paymentGateSteps, wizardSteps } from "../src/lib/player-wizard";
import type { WizardInput } from "../src/lib/player-wizard";
import { trackerProps } from "../src/components/player-portal-shell";
import { ReadinessHomeView } from "../src/components/readiness-home";
import { readinessScore } from "../src/lib/readiness";

// Server components without a React import (classic JSX under tsx).
Object.assign(globalThis, { React });
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const states = (input: JourneyInput) => journeyTracker(input).steps.map(step => step.state);
const subs = (input: JourneyInput) => journeyTracker(input).subSteps.map(sub => `${sub.title}: ${sub.detail ?? ""} (${sub.state})`);
const paid: JourneyInput = { payment: "done", welcome: true, details: true, cv: null, video: null, live: false };

test("the six steps, in order (assumed Q1)", () => {
  assert.deepEqual(JOURNEY_STEPS.map(step => step.title), ["Payment", "Welcome", "Your details", "CV and footage", "Highlight video", "Live"]);
});

test("awaiting payment (the gate): Payment is current with the wizard's parts; the page's wizard step moves the current part; the invoice details after the proof", () => {
  const gate = frameJourney("wizard", undefined, false)!;
  assert.deepEqual(states(gate), ["current", "upcoming", "upcoming", "upcoming", "upcoming", "upcoming"]);
  assert.deepEqual(subs(gate), ["Your plan:  (current)", "Pay and upload proof:  (upcoming)", "Review and send:  (upcoming)"]);
  assert.deepEqual(subs(withLive(gate, { paymentAt: 1 })), ["Your plan:  (done)", "Pay and upload proof:  (current)", "Review and send:  (upcoming)"]);
  const invoice = frameJourney("invoice", undefined, false)!;
  assert.deepEqual(subs(invoice), ["Payment sent:  (done)", "Invoice details:  (current)"]);
  assert.deepEqual(subs(withLive(invoice, { paymentAt: 2 })), ["Payment sent:  (done)", "Invoice details:  (current)"], "a wizard step never changes the invoice parts");
  assert.equal(frameJourney(null, undefined, false), null, "no statuses: no tracker");
});

test("proof uploaded (verifying): Payment shows a clock and Verifying, not a tick; Welcome is done; Your details is current; later steps greyed out", () => {
  const own: WizardInput = { onboarding: "proof_uploaded", cv: null, video: null, tasks: { details: null, workOpen: true, fundsReceived: false } };
  const input = frameJourney(null, { input: own, cvSections: null }, false)!;
  const { steps, subSteps } = journeyTracker(input);
  assert.deepEqual(steps.map(step => step.state), ["verifying", "done", "current", "upcoming", "upcoming", "upcoming"]);
  assert.equal(steps[0].note, "Verifying");
  assert.deepEqual(subSteps, [], "Your details has no sub-steps");
  // Details confirmed while still verifying: CV and footage is current, with both sub-steps at once (assumed Q2; #366 opens them at Proof uploaded).
  const work = frameJourney(null, { input: { ...own, tasks: { details: "2026-12-01", workOpen: true, fundsReceived: false } }, cvSections: { done: 3, total: 5 } }, false)!;
  assert.deepEqual(states(work), ["verifying", "done", "done", "current", "upcoming", "upcoming"]);
  assert.deepEqual(subs(work), ["CV: 3 of 5 sections (current)", "Footage: Send your photos and clips (current)"]);
});

test("funds received: Payment ticks; CV and footage runs both sub-steps; the footage form's part and running total, the CV form's sections; files missing is the player's", () => {
  assert.deepEqual(states(paid), ["done", "done", "done", "current", "upcoming", "upcoming"]);
  assert.deepEqual(subs(paid), ["CV: Fill in your CV (current)", "Footage: Send your photos and clips (current)"]);
  assert.deepEqual(subs(withLive(paid, { cvSections: { done: 4, total: 5 }, footage: { part: "Clips", seconds: 84 } })), ["CV: 4 of 5 sections (current)", "Footage: Clips · 1:24 of 2:00 (current)"]);
  assert.deepEqual(subs({ ...paid, cv: "for_review", video: "files_missing" }), ["CV: Sent (done)", "Footage: Some files are missing (error)"]);
  assert.deepEqual(subs({ ...paid, cv: "revision_requested" }), ["CV: Sent (done)", "Footage: Send your photos and clips (current)"], "issue #654: a change request is a note; the team makes the change, the player has nothing to send");
  assert.equal(subs(withLive(paid, { footage: { part: "Clips", seconds: 90, estimated: true } }))[1], "Footage: Clips · about 1:30 of 2:00 (current)", "issue #823: a total with single-clip links is an estimate");
  assert.deepEqual(subs({ ...paid, cv: "revision_requested", video: "uploaded" }), subs({ ...paid, cv: "for_review", video: "uploaded" }), "and with the footage in, the CV is with the team like any other CV the team holds");
  // Issue #654: a change the team asked for is the player's to answer in Messages: still Sent, and the CV review sub-step says so.
  assert.deepEqual(subs({ ...paid, cv: "revision_requested", cvRevisionBy: "admin" }), subs({ ...paid, cv: "revision_requested" }), "while the footage is still to send, nothing changes");
  assert.deepEqual(subs({ ...paid, cv: "revision_requested", cvRevisionBy: "admin", video: "uploaded" }).filter(line => line.startsWith("CV")), ["CV: Reply to the team (current)"]);
  assert.deepEqual(subs({ ...paid, cv: "revision_requested", cvRevisionBy: "player", video: "uploaded" }).filter(line => line.startsWith("CV")), ["CV: Team check (team)"]);
  assert.deepEqual(subs({ ...paid, cv: "for_review", cvRevisionBy: "admin", video: "uploaded" }).filter(line => line.startsWith("CV")), ["CV: Team check (team)"], "the author counts only in For Revision");
  assert.deepEqual(subs({ ...paid, cv: "own_failed" }).slice(0, 1), ["CV: Needs a change (error)"]);
});

test("highlight video: CV and footage ticks once both are sent; the video's stage and the CV until approved are its sub-steps", () => {
  const sent: JourneyInput = { ...paid, cv: "for_review", video: "uploaded" };
  assert.deepEqual(states(sent), ["done", "done", "done", "done", "current", "upcoming"]);
  assert.deepEqual(subs(sent), ["Video: Team check (team)", "CV: Team check (team)"]);
  assert.deepEqual(subs({ ...sent, video: "editing", cv: "ready_for_player" }), ["Video: Editing (team)", "CV: Your review (current)"]);
  assert.deepEqual(subs({ ...sent, video: "player_review", cv: "approved" }), ["Video: Your review (current)"]);
  assert.deepEqual(subs({ ...sent, video: "revision", cv: "approved" }), ["Video: Making your changes (team)"]);
});

test("live: Highlight video ticks at done; Live is current until profile_live_at, then every step ticks and no step is current", () => {
  const approved: JourneyInput = { ...paid, cv: "approved", video: "done" };
  assert.deepEqual(states(approved), ["done", "done", "done", "done", "done", "current"]);
  assert.deepEqual(subs(approved), []);
  assert.deepEqual(subs({ ...approved, cv: "for_review" }), ["CV: Team check (team)"], "Live waits on the CV's approval");
  assert.deepEqual(states({ ...approved, live: true }), ["done", "done", "done", "done", "done", "done"]);
  assert.deepEqual(journeyTracker({ ...approved, live: true }).subSteps, []);
  // In the frame: at a score of 100 Live is done, as Home sets profile_live_at on the same load (its layout is drawn first).
  const own: WizardInput = { onboarding: "funds_received", cv: "approved", video: "done", tasks: { details: "2026-12-01", workOpen: true, fundsReceived: true } };
  assert.equal(frameJourney(null, { input: own, cvSections: null }, false)!.live, true);
  assert.equal(frameJourney(null, { input: { ...own, cv: "for_review" }, cvSections: null }, false)!.live, false);
});

test("one current step at every stage; a step after it is greyed out even when its data is done", () => {
  const ahead: JourneyInput = { ...paid, details: false, cv: "approved", video: "done" };
  assert.deepEqual(states(ahead), ["done", "done", "current", "upcoming", "upcoming", "upcoming"]);
  for (const input of [frameJourney("wizard", undefined, false)!, paid, ahead, { ...paid, cv: "approved" as const, video: "done" as const }]) {
    assert.equal(states(input).filter(state => state === "current").length, 1);
  }
});

test("old flow (no Welcome or Your details step, nothing opens before approval): both tick with the approved registration; until then Payment is current", () => {
  const old = (onboarding: WizardInput["onboarding"]) => frameJourney(null, { input: { onboarding, cv: null, video: null }, cvSections: null }, false)!;
  assert.deepEqual(states(old("approved")), ["done", "done", "done", "current", "upcoming", "upcoming"]);
  assert.deepEqual(states(old("awaiting_payment")), ["current", "upcoming", "upcoming", "upcoming", "upcoming", "upcoming"]);
  assert.deepEqual(states(old("pending_review")), ["current", "upcoming", "upcoming", "upcoming", "upcoming", "upcoming"]);
  assert.deepEqual(states(old(null)), ["done", "done", "done", "current", "upcoming", "upcoming"], "onboarded before the portal");
});

test("sent: the CV once with the team (a CV sent back for a change is the team's to update, issue #654); the footage once nothing is missing", () => {
  assert.deepEqual(["form_sent", "own_failed", "own_check", "for_review", "ready_for_player", "revision_requested", "approved"].map(status => cvSent(status as never)), [false, false, true, true, true, true, true]);
  assert.equal(cvSent(null), false);
  assert.deepEqual([null, "uploaded", "files_missing", "editing", "done"].map(status => footageSent(status as never)), [false, true, false, true, true]);
  assert.equal(footageSent(null, true), true, "a GHL highlight video");
});

test("the CV sub-step's sections: the five sections Send to team needs, counted when nothing is left to fix", () => {
  assert.deepEqual([...CV_REQUIRED_SECTIONS], ["Player identity", "Personal details", "Club history", "Languages", "About me"]);
  assert.deepEqual(cvSectionsDone(emptyCvAnswers()), { done: 0, total: 5 });
  const answers = { ...emptyCvAnswers(), languages: [{ name: "English", level: "Native" as const }], clubs: [{ name: "FC Test", country: "England", years: "2022 to 2024" }] };
  assert.deepEqual(cvSectionsDone(answers), { done: 2, total: 5 });
});

test("the shell's tracker: done, current and verifying steps open their wizard step; old-flow Welcome and locked steps do not; the payment's parts and Live are never buttons", () => {
  const opened: string[] = [];
  const own: WizardInput = { onboarding: "funds_received", cv: null, video: null, tasks: { details: "2026-12-01", workOpen: true, fundsReceived: true } };
  const view = trackerProps(frameJourney(null, { input: own, cvSections: null }, false)!, {}, wizardSteps(own), id => opened.push(id));
  view.steps.forEach(step => step.onSelect?.());
  view.subSteps.forEach(sub => sub.onSelect?.());
  assert.deepEqual(opened, ["onboarding", "welcome", "details", "cv", "video", "cv", "video"], "Highlight video's wizard step is open (Footage), so it carries the target; the DS shows it as text while greyed out");
  assert.equal(view.steps[5].onSelect, undefined, "Live has no wizard step");
  const gate = trackerProps(frameJourney("wizard", undefined, false)!, {}, paymentGateSteps(), () => undefined);
  assert.ok(gate.steps[0].onSelect, "Payment opens the payment step");
  assert.ok(gate.steps.slice(1).every(step => !step.onSelect), "locked steps never open");
  assert.ok(gate.subSteps.every(sub => !sub.onSelect));
  const old = trackerProps(frameJourney(null, { input: { onboarding: "approved", cv: null, video: null }, cvSections: null }, false)!, {}, wizardSteps({ onboarding: "approved", cv: null, video: null }), () => undefined);
  assert.equal(old.steps[1].onSelect, undefined, "an old-flow player has no Welcome step");
});

test("the frame: one tracker in the player shell, fed from the layout; the old counters are gone from player pages", () => {
  const layout = source("../src/app/(app)/layout.tsx"), shell = source("../src/components/player-portal-shell.tsx");
  // Issue #537: the gate's own tracker at once; the player's statuses stream (journeySection: frameJourney(null, journey, live)).
  assert.match(layout, /const journey = locked \? \{ steps: paymentGateSteps\(\), tracker: frameJourney\(screen \? "wizard" : "invoice", undefined, false\) \} : journeySection\(live\);/);
  assert.match(source("../src/server/shell-sections.ts"), /tracker: frameJourney\(null, journey, live\)/);
  assert.match(layout, /<PlayerPortalShell journey=\{journey\}/);
  assert.equal(shell.match(/<JourneyTracker /g)?.length, 1);
  for (const file of ["payment-wizard", "cv-card", "player-wizard", "player-video-board", "player-portal-shell", "readiness-home"]) {
    const code = source(`../src/components/${file}.tsx`).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.ok(!/PlayerStepStrip|ProgressStepsDisclosure|<ProgressSteps |cvProgress\(status|videoProgress\(/.test(code.replace(/export function CvAdminSummary[\s\S]*$/, "")), file);
  }
});

test("Home's readiness screen (screen 04) keeps the score, the line and Continue, with its rows as the one step list: the lean frame has no tracker (#227)", () => {
  const readiness = readinessScore({ onboarding: "funds_received", cv: null, video: null, tasks: { details: "2026-12-01", workOpen: true, fundsReceived: true } })!;
  const html = renderToStaticMarkup(createElement(ReadinessHomeView, { readiness, plan: null }));
  assert.match(html, /Window ready, 60 of 100/);
  assert.match(html, /Continue: Your CV/);
  assert.equal(html.match(/<ul class="ds-readiness__rows">/g)?.length, 1, "one step list");
  assert.equal(html.match(/data-state="current"/g)?.length, 1, "the next row, and only it, is current");
  assert.match(html, /data-state="current"><span class="ds-readiness__mark" aria-hidden="true"><\/span><span class="ds-readiness__label">Your CV/);
  assert.doesNotMatch(html, /ds-journey/, "no journey tracker markup in the screen");
});
