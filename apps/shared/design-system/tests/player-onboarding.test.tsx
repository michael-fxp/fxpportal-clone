// ds-allow-hardcode: a test file; the sizes here are assertions about the stylesheet, not styles.
// Screens 01 to 06 (FXP Portal proposal screens): the lean onboarding frame and its pieces. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BackHeader, BankAccountTabs, CountdownStrip, DeadlineRow, FeatureVideo, FlipTime, GuideVideoGate, LockedGrid, LockedGridTile, PlayerShell, PrimaryAction, ReadinessPanel, ReleasedLead, StepEyebrow, StepSegments, TermsPanel, copyAllText } from "../src/components";

const theme = readFileSync(new URL("../src/styles/player-theme.css", import.meta.url), "utf8");
const onboarding = readFileSync(new URL("../src/styles/player-onboarding.css", import.meta.url), "utf8");

test("01 to 06, the lean frame: no top bar, journey tracker or hero; the contacts card at the end of the page; no live recipes", () => {
  const html = renderToStaticMarkup(h(PlayerShell, { name: "Jordan Hale", lean: true, actions: h("button", null, "Bell"), tracker: h("div", { className: "tracker" }), contacts: h("div", { className: "contacts" }) }, h("p", null, "Page")));
  assert.match(html, /class="ds-player-shell ds-player-shell--contacts ds-player-shell--lean"/);
  assert.ok(!html.includes("ds-player-shell--live"), "the live recipes stay on the live screens");
  for (const chrome of ["ds-player-shell__top", "tracker", "ds-player-shell__hero", "Bell"]) assert.ok(!html.includes(chrome), `no ${chrome}`);
  assert.match(html, /<main id="main" class="ds-player-shell__main" tabindex="-1"><p>Page<\/p><div class="ds-player-shell__contacts ds-player-shell__contacts--end"><div class="contacts"><\/div><\/div><\/main>/);
  // The lean frame's column never grows past the screen (a long contacts line once pushed the page wide).
  assert.match(readFileSync(new URL("../src/styles/player-shell.css", import.meta.url), "utf8"), /\.ds-player-shell--lean \.ds-player-shell__main\{grid-template-columns:minmax\(0,1fr\);/);
});

test("01 Accepted, live countdown: the strip shows the line with a red dot and red inline flip tiles; the countdown's label is for assistive technology", () => {
  const now = Date.UTC(2026, 11, 8, 12), html = renderToStaticMarkup(h(CountdownStrip, { line: "Spot held until Fri 27 Nov", deadlineMs: now + (3 * 3600 + 14 * 60 + 22) * 1000, initialNowMs: now, label: "Spot held for" }));
  assert.match(html, /^<div class="ds-countdown-strip" role="group" aria-label="Spot held for"><span class="ds-countdown-strip__line"><span class="ds-status-dot ds-status-dot--urgent" aria-hidden="true"><\/span>Spot held until Fri 27 Nov<\/span>/);
  assert.match(html, /ds-deadline-countdown--flip ds-deadline-countdown--inline ds-deadline-countdown--urgent/);
  assert.deepEqual([...html.matchAll(/class="ds-flip__digit">(\d)</g)].map(match => match[1]).join(""), "031422", "HH:MM:SS under a day");
  assert.match(html, /<span class="sr-only" aria-live="polite">0 days, 3 hours and 14 minutes<\/span>/);
  assert.match(onboarding, /\.ds-countdown-strip__clock \.ds-deadline-countdown-label\{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect\(0 0 0 0\)/);
  // Ended: the expired label, no tiles.
  const ended = renderToStaticMarkup(h(CountdownStrip, { line: "Spot held", deadlineMs: now - 1000, initialNowMs: now, expiredLabel: "Offer ended" }));
  assert.ok(ended.includes("Offer ended") && !ended.includes("ds-flip__tile"));
});

test("03 Released, fixed time: 24:00:00 as red flip tiles with one spoken label and no clock", () => {
  const html = renderToStaticMarkup(h(FlipTime, { value: "24:00:00", label: "24 hours" }));
  assert.match(html, /role="img" aria-label="24 hours"/);
  assert.match(html, /ds-deadline-countdown--urgent/);
  assert.equal([...html.matchAll(/class="ds-flip__digit">(\d)</g)].map(match => match[1]).join(""), "240000");
  assert.equal((html.match(/ds-flip__colon/g) ?? []).length, 2);
  assert.ok(!html.includes("aria-live"), "nothing counts down");
  const lead = renderToStaticMarkup(h(ReleasedLead, { eyebrow: "Your spot has been released", title: "Your onboarding date passed" }, h("p", null, "Body")));
  assert.match(lead, /<span class="ds-released__lock" aria-hidden="true"><svg[\s\S]*?<\/svg><\/span><p class="ds-released__eyebrow"><span class="ds-status-dot ds-status-dot--urgent" aria-hidden="true"><\/span>Your spot has been released<\/p><h1 class="ds-released__title ds-display">Your onboarding date passed<\/h1><div class="ds-released__body"><p>Body<\/p><\/div>/);
  const panel = renderToStaticMarkup(h(TermsPanel, { label: "If reopened", value: "Same price, 24 hours", aside: h(FlipTime, { value: "24:00:00", label: "24 hours" }), note: "Note" }));
  assert.match(panel, /<span class="ds-terms-panel__label">If reopened<\/span><strong class="ds-terms-panel__value">Same price, 24 hours<\/strong><\/p><span class="ds-deadline-countdown/);
});

test("05 and 06: the step bar fills the steps before the current one and half fills it; the eyebrow names the real step", () => {
  const html = renderToStaticMarkup(h(StepSegments, { total: 4, current: 3, label: "Your steps" }));
  assert.deepEqual([...html.matchAll(/data-state="(\w+)"/g)].map(match => match[1]), ["done", "done", "current", "upcoming"]);
  assert.match(html, /role="progressbar" aria-label="Your steps" aria-valuemin="1" aria-valuemax="4" aria-valuenow="3" aria-valuetext="Step 3 of 4"/);
  assert.match(renderToStaticMarkup(h(StepEyebrow, { current: 5, total: 5, step: "Footage" })), /<span class="ds-step-eyebrow__text">Step 5 of 5 · Footage<\/span>/);
  assert.match(theme, /\.ds-player-shell\.ds-player-shell--lean\[data-theme\] \.ds-step-segments__segment\[data-state=current\]\{background:linear-gradient\(90deg,var\(--accent\) 50%,var\(--ink-3\) 50%\)\}/);
});

test("01 Accepted: locked tiles 2 by 2 under their eyebrow, a lock on a locked tile and the feature icon on an open one; the video card and the pinned action's caption", () => {
  const html = renderToStaticMarkup(h(LockedGrid, { label: "Waiting for you inside" }, [
    h(LockedGridTile, { key: "a", title: "CV", line: "Locked line", onOpen: () => undefined }), false, h(LockedGridTile, { key: "b", title: "Pathway", line: "Two windows", locked: false, icon: "calendar" })]));
  assert.match(html, /<h2 class="ds-lock-grid__title">Waiting for you inside<\/h2><ul class="ds-lock-grid__tiles" role="list"><li><button type="button" class="ds-lock-tile" aria-label="CV, locked. Locked line">/);
  assert.equal((html.match(/<li>/g) ?? []).length, 2, "an empty slot is left out");
  assert.match(html, /<li><div class="ds-lock-tile">/, "a tile without onOpen is not a button");
  assert.match(onboarding, /\.ds-lock-grid__tiles\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(renderToStaticMarkup(h(FeatureVideo, { title: "A message from Jay" })), /<figcaption class="ds-feature-video__caption"><span>A message from Jay<\/span><\/figcaption>/);
  assert.equal(renderToStaticMarkup(h(PrimaryAction, { note: "January window opens in 39 days" }, h("a", null, "Secure my spot"))),
    '<div class="ds-primary-action ds-primary-action--note"><a>Secure my spot</a><p class="ds-primary-action__note">January window opens in 39 days</p></div>');
});

test("04 Readiness: the logo with the red deadline pill; a 220px ring; the rows with points, the next one current", () => {
  assert.match(renderToStaticMarkup(h(DeadlineRow, { deadline: "Onboard by Fri 27 Nov" })), /<span class="ds-deadline-pill ds-deadline-pill--urgent"><svg[\s\S]*?<\/svg>Onboard by Fri 27 Nov<\/span>/);
  const html = renderToStaticMarkup(h(ReadinessPanel, { score: 60, caption: "Window ready", ringSize: 220, items: [{ key: "cv", label: "Your CV", points: 20, state: "current" }] }));
  assert.match(html, /class="ds-readiness ds-readiness--score"/);
  assert.match(html, /width="220" height="220"|--ring-size:220px/);
  assert.match(html, /data-state="current"[\s\S]*Your CV[\s\S]*\+20/);
});

test("02 Payment: the bank card has the reference as its last row and Copy all details; a back button for the wizard's step before", () => {
  const account = { currency: "EUR", primary: true, amounts: ["€1,600.00"], rows: [{ label: "Account name", value: "FUTXPERFORM LTD" }, { label: "IBAN", value: "DE00 1234" }, { label: "BIC", value: "FXPBIC00" }] };
  const html = renderToStaticMarkup(h(BankAccountTabs, { accounts: [account], active: "EUR", reference: "FXP0427", card: true }));
  assert.match(html, /class="ds-bank ds-bank--card"/);
  assert.match(html, /<div class="ds-bank__row ds-bank__row--reference"><span class="ds-bank__reference-label">Payment reference<\/span>[\s\S]*FXP0427[\s\S]*<\/section><button type="button" class="ds-copy-all">[\s\S]*Copy all details<\/button>/);
  for (const name of ["Copy amount", "Copy Account name", "Copy IBAN", "Copy BIC", "Copy Payment reference"]) assert.ok(html.includes(`aria-label="${name}"`), name);
  assert.equal(copyAllText([{ label: "Amount", value: "€1,600.00" }, { label: "IBAN", value: "DE00" }, { label: "Empty", value: "" }]), "Amount: €1,600.00\nIBAN: DE00");
  const routed = renderToStaticMarkup(h(BankAccountTabs, { accounts: [{ ...account, routes: [{ value: "sepa", label: "SEPA", rows: account.rows }, { value: "swift", label: "SWIFT", rows: account.rows }], route: "sepa" }], reference: "FXP0427", card: true }));
  assert.ok(!routed.includes("ds-copy-all"), "two routes keep their own rows and copy buttons, without Copy all");
  assert.match(renderToStaticMarkup(h(BackHeader, { onBack: () => undefined, eyebrow: "Secure your spot" })), /<button type="button" class="ds-back-header__back" aria-label="Back">/);
});

test("06 Highlights: the guide's numbered rules, the watch bar, and the tick locked until the video ends or open once stored", () => {
  const props = { title: "How clubs watch your video", src: "/guide.mp4", caption: "Watch to the end to unlock upload", tickLabel: "I've watched this", lockedNote: "Unlocks after the guide", unlockedNote: "Clips unlocked",
    rules: [{ id: "a", icon: "star" as const, text: "Best clips first" }, { id: "b", icon: "t-shirt" as const, text: "Label every clip" }, { id: "c", icon: "youtube-logo" as const, text: "YouTube link" }], numbered: true, onConfirm: () => undefined };
  const locked = renderToStaticMarkup(h(GuideVideoGate, { ...props, done: false }));
  assert.match(locked, /<ol class="ds-guide__rules ds-guide__rules--numbered"><li class="ds-guide__rule"><span class="ds-guide__num" aria-hidden="true">1<\/span><span>Best clips first<\/span><\/li>/);
  assert.match(locked, /<span class="ds-guide__progress" aria-hidden="true"><span class="ds-guide__progress-bar" style="width:0%"><\/span><\/span>/);
  assert.match(locked, /data-state="locked"/); assert.match(locked, /disabled=""/); assert.match(locked, /Unlocks after the guide/);
  const open = renderToStaticMarkup(h(GuideVideoGate, { ...props, done: true }));
  assert.match(open, /data-state="done"/); assert.match(open, /style="width:100%"/); assert.match(open, /Clips unlocked/);
  assert.match(onboarding, /\.ds-guide \.ds-guide__media\{display:block;height:180px;/);
});
