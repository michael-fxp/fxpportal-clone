import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CvCard } from "../src/components/cv-card";
import { RECENT_ACTIVITY } from "../src/components/player-detail";
import { ACTIVITY_PAGE, ActivityLog } from "../src/components/player-activity-log";
import { EagerPlayerDetailView as PlayerDetailView } from "./player-detail-eager-parts";
import { publicCvPage } from "../src/lib/cv";
import type { DetailTab, PlayerDetail } from "../src/lib/player-detail";
import { toPlayerView } from "../src/lib/player-detail";

/*
 * Plan 0068: the Player Detail page as markup (no browser here): header, tabs, the Overview sections, the other tabs, and the "Not recorded" rule.
 * Tab switching in the URL, the tooltip and the layouts at 1440px and 390px are checked in the browser (e2e 80-players and the verify report).
 */
// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

const NOW = Date.parse("2026-09-14T12:00:00.000Z");
const full: PlayerDetail = {
  player: {
    id: "c1", name: "James T.", window: "Single", passportRegion: "Non-EU", passportCountry: ["United States"], positions: ["ST"], partners: ["Club A", "Club B"],
    cvUrl: "https://example.test/cv", videoUrl: "", tmUrl: "", age: 24, preferredCountries: ["Australia", "Thailand", "Poland"], club: "", paymentPlan: "",
    dateOfBirth: "2002-02-14", email: "james@example.test", phone: "", programStatus: "", list: "active",
  },
  submission: { id: "s1", status: "approved", submittedAt: "2026-09-05T10:00:00.000Z" },
  closer: { name: "Jaden L." },
  payment: { label: "Deposit paid", priceMinor: 120000, verifiedMinor: 40000, remainingMinor: 80000, currency: "USD" },
  pause: null, guardian: null, cv: null,
  activity: Array.from({ length: 7 }, (_, index) => ({ id: `e${index}`, at: new Date(NOW - (index + 1) * 2 * 3_600_000 * 24).toISOString(), title: `Event ${index + 1}`, tone: "success" as const })),
  nextAction: { kind: "payment", title: "Balance outstanding", description: "Verified payments do not cover the program price yet.", action: { label: "View payments", tab: "payments" } },
};
const prePortal: PlayerDetail = {
  ...full,
  player: { ...full.player, dateOfBirth: null, age: null, positions: [], passportRegion: "", passportCountry: [], preferredCountries: [], partners: [], cvUrl: "", list: null },
  submission: null, closer: null, payment: null, activity: [],
  nextAction: { kind: "none", title: "No pending action", description: "Nothing needs your attention for this player." },
};
// Every section card open (`closedAtStart: []`), so the bodies are in the markup; the default (only Profile & Status open on the Overview) has its own test.
const html = (detail: PlayerDetail, tab: DetailTab = "overview", audience: "admin" | "player" = "admin") => renderToStaticMarkup(createElement(PlayerDetailView, { detail, now: NOW, tab, onTabChange: () => undefined, audience, closedAtStart: [] }));
const row = (markup: string, label: string) => markup.match(new RegExp(`<dt>${label}</dt><dd>(.*?)</dd>`))?.[1] ?? "";
/** Issue #394: the section cards' titles, in order. */
const titles = (markup: string) => [...markup.matchAll(/<span class="ds-section-card__title">([^<]+)<\/span>/g)].map(match => match[1].replace(/&amp;/g, "&"));

test("header (plan 0088; issues #394 and #414): no back link, initials, the name as the only h1, one meta line (pathway, where the record comes from, a warning dot before Not in GHL, Player ID), the list chip, icon-only Message and Edit, and Sync with GHL", () => {
  const markup = html(full);
  // The header card comes first; the breadcrumb is the way back. Then the folder tabs. Issue #413: no stepper row at the card's foot; the progress chip sits beside the name.
  assert.match(markup, /^<div class="player-detail"><header class="ds-detail-header ds-detail-header--card ds-detail-header--actions-end".*?<\/header><section class="ds-next-action ds-next-action--banner player-next" aria-label="Next Action">.*?<\/section><div class="player-detail__body player-detail__body--sections"><div class="tabs tabs--folder"/, "the staff page shows the header card, the Next Action banner (issue #414), then the tabs");
  assert.doesNotMatch(markup, /ds-detail-header__footer|progress-steps|aria-label="Player progress"/, "issue #413: the old stepper row is gone");
  assert.doesNotMatch(markup, /player-detail__source|Refresh from GHL/);
  assert.doesNotMatch(markup, /Back to Players|back-link|page-title|ds-detail-header__back|<h1 class="sr-only"/);
  assert.equal(markup.match(/<h1/g)?.length, 1);
  assert.match(markup, /aria-label="James T\.">JT<\/span>/);
  assert.match(markup, /<h1 [^>]*class="ds-detail-header__title">James T\.<\/h1>/);
  // Issue #394: one meta line under the name, as in the Stitch reference, then the list chip (the existing programBadge chip). Position, age and passport are in Player Information.
  // Stitch mockup: the list chip sits beside the name.
  const identity = markup.match(/<div class="ds-detail-header__identity">.*?<\/p><\/div>/)?.[0] ?? "";
  assert.match(identity, /<div class="ds-detail-header__title-row"><h1 [^>]*>James T\.<\/h1><div class="ds-detail-header__aside"><button type="button" class="ds-steps-chip" [^>]*>.*?<\/button><\/div><div class="ds-detail-header__badges"><span class="fxp-status fxp-status--success">Active<\/span><\/div><\/div><p class="ds-detail-header__meta"><span class="ds-detail-header__part">1-Window Pathway · GHL contact<\/span><\/p>/);
  assert.equal(identity.match(/class="ds-detail-header__meta"/g)?.length, 1, "one meta line");
  assert.match(html({ ...full, player: { ...full.player, window: "Double" } }), />2-Window Pathway · GHL contact</);
  const portal = html({ ...full, portalOnly: true });
  // Issue #414 (the mockup): a small warning-tone dot before "Not in GHL"; the words carry the meaning, the dot is hidden from screen readers.
  assert.match(portal, /<span class="ds-detail-header__part"><span class="ds-detail-header__value">1-Window Pathway · Portal registration · <span class="ds-detail-header__dot ds-detail-header__dot--warning" aria-hidden="true"><\/span>Not in GHL<\/span><\/span>/);
  assert.match(renderToStaticMarkup(createElement(PlayerDetailView, { detail: { ...full, portalOnly: true }, now: NOW, tab: "overview", onTabChange: () => undefined, playerId: "00350" })), /<\/span>Not in GHL · Player ID 00350<\/span>/, "the Player ID after Not in GHL");
  assert.doesNotMatch(markup, /ds-detail-header__dot/, "no dot for a player in GHL");
  assert.doesNotMatch(portal, /ds-detail-header__note|Read live from GHL|Copied from GHL/, "a portal-only player has no GHL copy line: the meta line says it");
  const withId = (playerId: string | null) => renderToStaticMarkup(createElement(PlayerDetailView, { detail: full, now: NOW, tab: "overview", onTabChange: () => undefined, playerId }));
  assert.match(withId("00350"), />1-Window Pathway · GHL contact · Player ID 00350</);
  assert.match(withId(null), />1-Window Pathway · GHL contact · Player ID pending</, "a pending Player ID still shows on the line");
  assert.match(html(prePortal), /fxp-status--neutral">Not in a list</, "the chip shows for a player in no list");
  // Right edge of the card (issue #414, the mockup): one labelled group with icon-only Message (coming soon: no portal account) and Edit, each named by aria-label and wrapped
  // in a tooltip, then Sync with GHL still outlined with its words; the copy line under them.
  const side = markup.match(/<div class="ds-detail-header__side">.*?<\/p><\/div>/)?.[0] ?? "";
  assert.match(side, /^<div class="ds-detail-header__side"><div class="ds-detail-header__actions"><div role="group" aria-label="Player actions" class="player-detail__actions"><span class="ds-tooltip-wrap"><button class="btn btn-clear btn-sm ds-detail-header__icon-action" disabled="" type="button" aria-label="Message"><svg[^>]*>.*?<\/svg><\/button><\/span><span class="ds-tooltip-wrap"><button class="btn btn-clear btn-sm ds-detail-header__icon-action" disabled="" type="button" aria-label="Edit"><svg[^>]*>.*?<\/svg><\/button><\/span><button class="btn btn-secondary btn-sm" type="button"><svg[^>]*>.*?<\/svg>Sync with GHL<\/button><\/div><\/div><p class="ds-detail-header__note">Read live from GHL<\/p><\/div>$/);
  assert.doesNotMatch(side, />(Message|Edit)<\/button>/, "Message and Edit show no words, only the icon");
  // With a copy, the time; with an edit form, the pencil is enabled.
  const copied = html({ ...full, copiedAt: "2026-09-13T02:30:00.000Z", edit: { fields: [] } });
  assert.match(copied, /<p class="ds-detail-header__note">Copied from GHL <time dateTime="2026-09-13T02:30:00.000Z">[^<]+<\/time><\/p>/);
  assert.match(copied, /<button class="btn btn-clear btn-sm ds-detail-header__icon-action" type="button" aria-label="Edit"><svg[^>]*>.*?<\/svg><\/button>/);
  // Issue #266: with a portal account Message is enabled (it opens the player's thread); a portal-only player's Sync with GHL is off.
  const withThread = renderToStaticMarkup(createElement(PlayerDetailView, { detail: full, now: NOW, tab: "overview", onTabChange: () => undefined, messagesHref: "/messages?thread=t1" }));
  assert.match(withThread, /<button class="btn btn-clear btn-sm ds-detail-header__icon-action" type="button" aria-label="Message"><svg/);
  assert.match(portal, /<button class="btn btn-secondary btn-sm" disabled="" type="button"><svg[^>]*>.*?<\/svg>Sync with GHL<\/button>/);
  // A player's own Home has none of it.
  assert.doesNotMatch(html(full, "overview", "player"), /ds-detail-header__side|Sync with GHL|Edit player|Copied from GHL|GHL contact/);
});

test("issue #413: the journey chip beside the name, fed by journeyProgress (segments, current title, N/6, named in words); the player's own view has none", () => {
  const chip = (detail: PlayerDetail) => html(detail).match(/<div class="ds-detail-header__aside">(.*?)<\/div><div class="ds-detail-header__badges">/)?.[1] ?? "";
  // No registration (onboarded before the portal): Onboarding and Payment done, CV Upload next.
  const before = chip(full);
  assert.match(before, /^<button type="button" class="ds-steps-chip" aria-label="CV Upload · 3\/6, onboarding progress step 3 of 6" aria-haspopup="dialog" aria-expanded="false" data-state="closed">/);
  assert.deepEqual([...before.matchAll(/class="ds-steps-chip__segment" data-state="(\w+)"/g)].map(match => match[1]), ["complete", "complete", "upcoming", "upcoming", "upcoming", "upcoming"]);
  assert.match(before, /<span class="ds-steps-chip__title">CV Upload<\/span><span class="ds-steps-chip__count"><span class="fxp-figure">3\/6<\/span><\/span><\/button>$/);
  // A registration waiting for its payment link: Payment is the current step; an expired link needs attention.
  const waiting = chip({ ...full, registration: { status: "awaiting_payment", linkState: "sent" } } as PlayerDetail);
  assert.match(waiting, /aria-label="Payment · 2\/6, onboarding progress step 2 of 6"/);
  assert.match(waiting, /<span class="fxp-figure">2\/6<\/span>/);
  assert.match(chip({ ...full, registration: { status: "awaiting_payment", linkState: "expired" } } as PlayerDetail), /aria-label="Payment · 2\/6, onboarding progress step 2 of 6, needs attention"/);
  assert.doesNotMatch(html(full, "overview", "player"), /ds-steps-chip/, "the player's own view keeps its own steps");
});

test("seven tabs in order (GHL Details after Overview: plan 0086's Intake, renamed by issue #394), folder style (Stitch mockup), Overview selected and the panel labelled by it", () => {
  const markup = html(full);
  const tabs = [...markup.matchAll(/role="tab"[^>]*>([^<]+)<\/button>/g)].map(match => match[1]);
  assert.deepEqual(tabs, ["Overview", "GHL Details", "Assets", "Opportunities", "Activity", "Social Media", "Payments"]);
  assert.match(markup, /id="player-tabs-tab-ghl" role="tab"/);
  assert.match(html(full, "intake" as DetailTab), /id="player-panel" role="tabpanel" aria-labelledby="player-tabs-tab-ghl"/, "issue #394: an old ?tab=intake opens GHL Details");
  assert.match(markup, /class="tabs tabs--folder" role="tablist" aria-label="Player sections"/);
  assert.match(markup, /id="player-tabs-tab-overview" role="tab" tabindex="0" aria-selected="true"/);
  assert.match(markup, /id="player-panel" role="tabpanel" aria-labelledby="player-tabs-tab-overview"/);
});

test("Overview > Player Information: the rows with real values; Current Location is always Not recorded; the Guardian row is read only (plan 0073)", () => {
  const markup = html(full);
  const labels = [...markup.matchAll(/<dt>([^<]+)<\/dt>/g)].map(match => match[1]);
  assert.deepEqual(labels, ["Date of Birth", "Position", "Level", "Passport", "Current Location", "Pathway", "Payment Status", "Assigned Staff", "Target Markets", "Guardian"]);
  assert.match(row(markup, "Guardian"), /Not recorded/);
  // Issue #501: only a migrated player carries a GHL balance (a new-flow player's detail has none: no rows). Empty fields read "Balance unknown".
  const unknown = html({ ...full, player: { ...full.player, balance: { totalMinor: null, paidMinor: null, dueOn: null } } });
  assert.match(row(unknown, "Balance"), /Balance unknown/);
  assert.match(row(unknown, "Next due date"), /Not recorded/);
  const owing = html({ ...full, player: { ...full.player, balance: { totalMinor: 200000, paidMinor: 100000, dueOn: "2026-12-31" } } });
  assert.match(row(owing, "Balance"), /€1,000 owing \(€1,000 of €2,000 paid\)/);
  assert.equal(row(owing, "Next due date"), "31 Dec 2026");
  assert.equal(row(html({ ...full, guardian: { name: "Gina G.", relationship: "Parent", email: "gina@example.test", phone: "+639171234567" } }), "Guardian"), "Gina G. (Parent), gina@example.test, +639171234567");
  assert.equal(row(markup, "Date of Birth"), "Feb 14, 2002 (24)");
  assert.equal(row(markup, "Position"), "Striker (ST)");
  assert.equal(row(markup, "Passport"), "Non-EU");
  assert.match(row(markup, "Current Location"), /Not recorded/);
  assert.equal(row(markup, "Pathway"), "1-Window");
  assert.equal(row(markup, "Payment Status"), "Deposit paid");
  assert.match(row(markup, "Assigned Staff"), /aria-label="Jaden L\.">JL<\/span>Jaden L\./);
  assert.equal(row(markup, "Target Markets"), "Australia, Thailand, Poland");
});

test("Overview > Next Action has its title and a button; Recent Activity shows the latest few with dates and relative times", () => {
  const markup = html(full);
  // Issue #414 (the mockup): the Next Action is the full-width banner right under the header, before the tabs.
  assert.match(markup, /<\/header><section class="ds-next-action ds-next-action--banner player-next" aria-label="Next Action"><h2 class="ds-next-action__heading">Next Action<\/h2>.*Balance outstanding.*<div class="ds-next-action__action"><button class="btn btn-primary player-next__button" type="button">View payments/);
  assert.match(html({ ...full, nextAction: { kind: "approval", title: "Registration awaiting approval", description: "Review the registration and the payment receipt.", action: { label: "Review in Approvals", href: "/approvals/s1" } } }), /<a class="btn btn-primary player-next__button" href="\/approvals\/s1">Review in Approvals/, "a link action");
  assert.equal(markup.split("ds-timeline__item ").length - 1, RECENT_ACTIVITY);
  assert.match(markup, /<time class="ds-timeline__date" dateTime="2026-09-12T12:00:00.000Z">Sep 12, 2026<\/time><span class="ds-timeline__title">Event 1<\/span><span class="ds-timeline__time">2 days ago<\/span>/);
  assert.match(markup, /<div class="player-recent__bar"><span class="player-recent__label">Latest events<\/span><button [^>]*>View all <svg/, "Latest events, with a way to the Activity tab (Stitch container card)");
  assert.equal(html(full, "activity").split("ds-timeline__item ").length - 1, 7, "the Activity tab shows all");
});

test("a pre-portal player: every missing value says Not recorded (never blank or undefined), no payment record, no activity, no pending action", () => {
  const markup = html(prePortal);
  for (const label of ["Date of Birth", "Position", "Passport", "Current Location", "Assigned Staff", "Target Markets"]) assert.match(row(markup, label), /class="player-info__empty">Not recorded</, label);
  assert.match(row(markup, "Payment Status"), /No payment record/);
  assert.match(markup, /No recent activity\./);
  assert.match(markup, /No pending action/);
  assert.match(markup, />1-Window Pathway · GHL contact</); assert.match(markup, />Not in a list</);
  assert.doesNotMatch(markup, /undefined|null|NaN/);
  assert.doesNotMatch(markup, /player-next__button|ds-next-action__locked/, "nothing to do, no button and no locked note");
  assert.match(markup, /class="ds-next-action ds-next-action--banner is-done player-next"/, "the grey done banner");
});

test("the other tabs: Assets links or Not recorded, Opportunities partners, Social Media coming soon, Documents gone, Payments read only or no record", () => {
  const assets = html(full, "assets");
  assert.match(row(assets, "CV"), /<a class="ds-link-text__link" href="https:\/\/example\.test\/cv" target="_blank" rel="noopener noreferrer" title="https:\/\/example\.test\/cv">/, "issue #542: the GHL link through LinkText");
  assert.match(row(assets, "Highlight video"), /Not recorded/); assert.match(row(assets, "Transfermarkt"), /Not recorded/);
  assert.match(html(full, "opportunities"), /<li class="ds-hub-chip">Club A<\/li><li class="ds-hub-chip">Club B<\/li>/);
  assert.match(html(prePortal, "opportunities"), /No partners recorded for this player\./);
  assert.match(html(full, "documents" as DetailTab), /id="player-tabs-tab-overview" role="tab" tabindex="0" aria-selected="true"/, "the old ?tab=documents falls through to Overview");
  assert.match(html(full, "social"), /<strong>Social Media<\/strong> is coming soon\./);
  assert.match(html(full, "payments"), /Loading payments…/, "the Payments card loads the submission's ledger");
  assert.doesNotMatch(html(full, "payments"), /Add payment|Edit price|Propose schedule/);
  assert.match(html(prePortal, "payments"), /No payment record in the portal\./);
});

test("the Highlight video row: GHL's link wins, else a finished portal video's link, else Not recorded (plan 0076); the player's is on the Overview (plan 0091)", () => {
  const withDone: PlayerDetail = { ...full, doneVideoUrl: "https://example.test/final" };
  for (const [audience, tab] of [["admin", "assets"], ["player", "overview"]] as const) {
    assert.match(row(html(withDone, tab, audience), "Highlight video"), /href="https:\/\/example\.test\/final"[^>]*>Open video/, audience);
    assert.doesNotMatch(row(html(withDone, tab, audience), "Highlight video"), /Not recorded/, audience);
    assert.match(row(html({ ...withDone, player: { ...full.player, videoUrl: "https://example.test/ghl" } }, tab, audience), "Highlight video"), /href="https:\/\/example\.test\/ghl"/, audience);
    assert.match(row(html({ ...full, doneVideoUrl: "" }, tab, audience), "Highlight video"), /Not recorded/, audience);
  }
});

test("plan 0091: the player's Overview ends Player Information with Highlight video and Transfermarkt; the admin's Overview does not have them", () => {
  const view: PlayerDetail = { ...full, player: { ...full.player, tmUrl: "https://example.test/tm" } };
  const labels = (markup: string) => [...(markup.match(/<dl class="player-info">(.*?)<\/dl>/)?.[1] ?? "").matchAll(/<dt>([^<]+)<\/dt>/g)].map(match => match[1]);
  const mine = labels(html(view, "overview", "player"));
  assert.deepEqual(mine.slice(-2), ["Highlight video", "Transfermarkt"]);
  assert.ok(!mine.includes("CV"), "the CV is on CV Upload");
  assert.match(row(html(view, "overview", "player"), "Transfermarkt"), /class="ds-link-text__link" href="https:\/\/example\.test\/tm"/);
  assert.match(row(html(full, "overview", "player"), "Transfermarkt"), /Not recorded/);
  const admin = labels(html(view));
  assert.ok(!admin.includes("Highlight video") && !admin.includes("Transfermarkt"), "admin Overview unchanged");
  const noVideo = html({ ...view, nextAction: { kind: "assets", title: "Highlight video missing", description: "Send your footage in the Video highlights step.", action: { label: "Open Video highlights", href: "/player/home?step=video" } } }, "overview", "player");
  assert.doesNotMatch(noVideo, /Next Action|player-next/, "owner, 18 Nov: no Next Action on a player's My profile; the wizard on Home says what is next");
  assert.match(noVideo, /class="player-overview player-overview--single"/, "Player Information takes the full width");
});

test("issue #143: CV Upload and Video Highlights are wizard steps, not My profile tabs; an admin keeps Assets", () => {
  const view: PlayerDetail = { ...full, submission: null, cv: null, player: { ...full.player, cvUrl: "" } };
  for (const tab of ["cv", "video", "assets"] as const) {
    const markup = html(view, tab, "player");
    assert.match(markup, /id="player-tabs-tab-overview" role="tab" tabindex="0" aria-selected="true"/, tab);
    assert.doesNotMatch(markup, /Upload my own CV|Loading videos/, tab);
  }
  assert.match(html(full, "cv"), /id="player-tabs-tab-overview" role="tab" tabindex="0" aria-selected="true"/, "an admin's ?tab=cv opens Overview");
  assert.match(html(full, "assets"), /<span class="ds-section-card__title">Assets<\/span>/);
});

test("the player's My profile (issue #143; plans 0073 and 0088): no back link, the same header with no buttons, the player's tabs, no hidden tab's content, no staff links", () => {
  const view: PlayerDetail = { ...full, submission: null, nextAction: { kind: "payment", title: "Payment outstanding", description: "Contact the FUTXPERFORM team if you have questions." } };
  const markup = html(view, "overview", "player");
  assert.doesNotMatch(markup, /Back to Players|back-link|Send Message|Edit|href="\/players|\/approvals/);
  // Issue #384 (was #171's shield): when Me's club card could not be built, the card's face (name as the h1, the position tag, the age and first passport country on the meta
  // line, the silhouette), with no tiles, highlight or actions, then the facts block below it.
  assert.match(markup, /^<div class="player-detail ds-glass-backdrop"><header class="player-detail__identity"><section class="ds-club-card ds-club-card--trading ds-club-card--face player-detail__card" aria-label="How clubs see you"><p class="ds-club-card__eyebrow">How clubs see you<\/p><div class="ds-trading-card">.*?<\/div><\/section><p class="player-detail__facts">.*?<\/header><section class="[^"]*player-detail__body/);
  assert.match(markup, /<h1 class="ds-trading-card__name ds-display">James T\.<\/h1><dl class="ds-trading-card__meta"><div><dt class="sr-only">Age<\/dt><dd>24<\/dd><\/div><div><dt class="sr-only">Nationality<\/dt><dd>United States<\/dd><\/div><\/dl>/);
  assert.match(markup, /<span class="ds-trading-card__position" role="img" aria-label="Position: Striker" title="Striker">ST<\/span>/); assert.match(markup, /<p class="player-detail__facts">Age 24 · 1-Window Pathway</);
  assert.match(markup, /<span class="ds-trading-card__art" aria-hidden="true"><svg/, "the gold silhouette");
  // Issue #906: this face is what clubs see, so the profile photo never replaces the silhouette there; the staff header shows it, else the initials.
  const withPhoto = (audience: "player" | "admin") => renderToStaticMarkup(createElement(PlayerDetailView, { detail: view, now: NOW, tab: "overview", onTabChange: () => undefined, audience, photo: "/api/player-photos/a/b.jpg" }));
  assert.match(withPhoto("player"), /<span class="ds-trading-card__art" aria-hidden="true"><svg/);
  assert.match(withPhoto("admin"), /ds-detail-header__avatar"[^>]*><span>JT<\/span></, "a photo that loads in the browser, over the initials");
  assert.match(html(full, "overview"), /ds-detail-header__avatar"[^>]*>JT</, "no photo: the initials");
  assert.doesNotMatch(markup, /ds-club-card__tiles|ds-club-tile|ds-club-highlight|ds-club-card__actions|shield/, "the face only: no tiles, highlight or actions; no shield");
  assert.doesNotMatch(markup, /ds-detail-header__actions|ds-tooltip-wrap/, "no Send Message or Edit for the player");
  assert.equal(markup.match(/<h1/g)?.length, 1);
  assert.deepEqual([...markup.matchAll(/role="tab"[^>]*>([^<]+)<\/button>/g)].map(match => match[1]), ["Overview", "Activity"], "owner, 18 Nov: no Intake tab");
  assert.doesNotMatch(markup, /Next Action|player-next|Payment outstanding/, "owner, 18 Nov: no Next Action");
  const labels = [...markup.matchAll(/<dt>([^<]+)<\/dt>/g)].map(match => match[1]);
  assert.ok(labels.includes("Assigned Staff") && labels.includes("Payment Status") && !labels.includes("Guardian"), "Guardian is managed in Settings");
  for (const hidden of ["payments", "opportunities", "documents", "social"] as const) {
    const shown = html(view, hidden, "player");
    assert.match(shown, /id="player-tabs-tab-overview" role="tab" tabindex="0" aria-selected="true"/, `${hidden} shows Overview`);
    assert.doesNotMatch(shown, /Loading payments|Partner access|coming soon/, hidden);
  }
  assert.match(html(view, "activity", "player"), /aria-label="All activity"/);
});

test("the player's badge shows only for a Players list: never the raw Program Status or Not in a list", () => {
  assert.match(html({ ...full, player: { ...full.player, list: "paused" } }, "overview", "player"), /fxp-status--warning">Paused</);
  const markup = html({ ...full, player: { ...full.player, list: null, programStatus: "Onboarding Call" } }, "overview", "player");
  assert.doesNotMatch(markup, /player-detail__badge|Not in a list|Onboarding Call/);
  assert.match(html({ ...full, player: { ...full.player, list: null, programStatus: "" } }), />Not in a list</, "the admin page keeps it");
});

test("the player's CV card (plan 0075, the wizard's CV step since issue #143): the choice, the old link with Replace my CV, the portal form, Approved with Open CV; no staff link", () => {
  // Issue #143: the card is the wizard's CV step now; it is rendered as that step renders it.
  const view = (cv: PlayerDetail["cv"], cvUrl = "") => ({ cv, cvUrl });
  const html = (state: { cv: PlayerDetail["cv"]; cvUrl: string }) => renderToStaticMarkup(createElement(CvCard, { cv: state.cv, oldLink: state.cvUrl, publicLink: state.cv?.status === "approved" ? publicCvPage(1, "c1") : "" }));
  const base = { source: "own", note: null, hasFile: true } as const;
  const none = html(view(null));
  assert.doesNotMatch(none, /Upload my own CV/); assert.match(none, /Loading your CV form/); assert.doesNotMatch(none, /Replace my CV/);
  const old = html(view(null, "https://example.test/old.pdf"));
  assert.match(old, /href="https:\/\/example\.test\/old\.pdf"/); assert.match(old, /Replace my CV/); assert.doesNotMatch(old, /Upload my own CV/);
  const during = html(view({ ...base, status: "own_check" }, "https://example.test/old.pdf"));
  assert.match(during, /quick check of the CV you uploaded/); assert.doesNotMatch(during, /Own CV check/); assert.match(during, /href="https:\/\/example\.test\/old\.pdf"/, "the old link stays during a replacement");
  // Issue #164 & #182: the portal form replaces the GHL frame and Upload my own CV (no iframe, no new-tab link, no mode switch).
  const frame = html(view({ ...base, status: "form_sent", source: "generated", hasFile: false }));
  assert.doesNotMatch(frame, /<iframe|Open the form in a new tab|Save and upload|Upload my own CV/);
  assert.match(frame, /Loading your CV form/); assert.match(frame, /<div class="cv-card--player"><section class="form-card cv-card__main">/, "one card, then the work (issue #171)"); assert.doesNotMatch(frame, /CV progress|ds-progress-disclosure/, "issue #368: the journey tracker shows the CV's progress"); assert.doesNotMatch(frame, /cv-card-title/);
  const failed = html(view({ ...base, status: "own_failed", note: "Add your position." }));
  assert.match(failed, /Add your position\./); assert.doesNotMatch(failed, /Upload your CV again/); assert.match(failed, /Loading your CV form/);
  const ready = html(view({ ...base, status: "ready_for_player" }));
  assert.match(ready, /Your CV is ready/); assert.match(ready, /Approve/); assert.match(ready, /Ask for a change/);
  const approved = html(view({ ...base, status: "approved" }, "https://example.test/old.pdf"));
  assert.doesNotMatch(approved, /CV progress/, "issue #368: the journey tracker says where the CV is"); assert.match(approved, /href="\/api\/player\/cv\/file"[^>]*aria-haspopup="dialog">.*?<\/svg> Open CV<\/a>/, "Open CV opens the PDF modal (plan 0104)"); assert.doesNotMatch(approved, /old\.pdf/, "the D1 CV wins once approved");
  assert.match(approved, /Clubs can open this link after the FUTXPERFORM team checks your CV\./, "plan 0113: the hint line under Open CV");
  for (const markup of [none, old, during, frame, failed, ready, approved]) assert.doesNotMatch(markup, /cv-review|CV workflow/, "no staff link");
  assert.doesNotMatch(none, /Highlight video/, "the link rows moved to the Overview (plan 0091)");
});

test("the admin's Assets tab (plan 0075): the GHL link until approved, then the PDF route; status and a link to CV Review; no player actions and no frame", () => {
  const cv = { status: "own_check", source: "own", note: null, hasFile: true, contactId: "c1", reviewUrl: null } as const;
  const waiting = html({ ...full, cv }, "assets");
  assert.match(row(waiting, "CV"), /href="https:\/\/example\.test\/cv"/);
  assert.match(waiting, /Own CV check/); assert.match(waiting, /Check the player&#x27;s PDF/); assert.doesNotMatch(waiting, /Quick check of your CV/); assert.match(waiting, /href="\/cv-review\/c1"/);
  assert.doesNotMatch(waiting, /Upload my own CV|<iframe/);
  assert.match(row(html({ ...full, cv: { ...cv, status: "approved" } }, "assets"), "CV"), /href="\/api\/cv-review\/c1\/file"/, "plan 0113: the Assets row opens the original");
  assert.match(html(full, "assets"), /The player has not chosen how to add a CV\./);
});

test("issue #727: an anonymised player's CV reads as removed on the admin's Assets tab, with no CV link, whatever its status was; other approved CVs keep Approved and Open CV", () => {
  const cv = { source: "own", note: null, hasFile: false, contactId: "c1", reviewUrl: null } as const;
  for (const status of ["approved", "for_review", "own_check", "form_sent", null] as const) {
    const removed = html({ ...full, cv: status && { ...cv, status }, cvRemoved: true }, "assets"), named = status ?? "no CV record";
    assert.equal(row(removed, "CV"), '<span class="player-info__empty">CV removed</span>', named);
    assert.match(removed, /<h3 id="cv-admin-title">CV workflow<\/h3><span[^>]*>(?:<[^>]*>)*Removed</, named);
    assert.match(removed, /The CV was removed when this player was anonymised\./, named);
    assert.doesNotMatch(removed, /Open CV|Open in CV Review|Attach approved CV|cv-review|CV progress|>Approved</, named);
  }
  const live = html({ ...full, cv: { ...cv, status: "approved" } }, "assets");
  assert.match(row(live, "CV"), /Open CV/); assert.match(live, />Approved</); assert.match(live, /Open in CV Review/); assert.doesNotMatch(live, /CV removed|>Removed</);
});

test("Payments (issue #394): the Payments section card with the read-only Payments card, then Player Information in its own section card; with no registration, the no-record line", () => {
  const markup = html(full, "payments");
  assert.deepEqual(titles(markup), ["Payments", "Player Information"]);
  assert.match(markup, /<span class="ds-section-card__summary">Deposit paid<\/span>/);
  assert.match(markup, /Loading payments…[\s\S]*<dt>Assigned Staff<\/dt><dd>[\s\S]*Jaden L\./);
  assert.match(html(prePortal, "payments"), /No payment record in the portal\./);
  assert.doesNotMatch(html(full), /detail-columns/, "no second column beside the sections: Next Action has the right");
});

test("staff Activity tab (issue #275): time as DD/MM/YYYY HH:mm in the business zone, who did it, a link to the related page, a type filter and paging", () => {
  const events = Array.from({ length: ACTIVITY_PAGE + 5 }, (_, index) => ({ id: `e${index}`, at: new Date(Date.parse("2026-11-18T12:00:00.000Z") - index * 60_000).toISOString(), title: `Event ${index}`, tone: "info" as const, type: "payment" as const }));
  events[0] = { ...events[0], title: "CV moved to Approved", type: "cv" as never, actor: "Kim Admin", href: "/cv-review/c1" } as never;
  events[1] = { ...events[1], title: "Stage set: Signed", type: "status" as never, actor: "Kim Admin", href: "/players/c1" } as never;
  const markup = renderToStaticMarkup(createElement(ActivityLog, { events, now: NOW, zone: "Asia/Manila", contactId: "c1" }));
  assert.match(markup, /<time class="ds-timeline__date" dateTime="2026-11-18T12:00:00.000Z">18\/11\/2026 20:00<\/time><span class="ds-timeline__title"><a href="\/cv-review\/c1">CV moved to Approved<\/a><span class="ds-timeline__actor">Kim Admin<\/span>/);
  assert.match(markup, /<span class="ds-timeline__title">Stage set: Signed<span class="ds-timeline__actor">Kim Admin<\/span><\/span>/, "no link back to this same player page");
  assert.equal(markup.split("ds-timeline__item ").length - 1, ACTIVITY_PAGE, "one page at a time");
  assert.match(markup, /Page 1 of 2/);
  assert.match(markup, />Type</, "the type filter");
  const few = renderToStaticMarkup(createElement(ActivityLog, { events: events.slice(0, 3), now: NOW, contactId: "c1" }));
  assert.ok(!few.includes("Pagination"), "no paging for one page");
  assert.match(html(full, "activity"), /player-activity__head/, "admins get the filtered log");
  assert.ok(!html(full, "activity", "player").includes("player-activity__head"), "a player's own Activity tab keeps the plain timeline");
});

test("issue #394: the Overview's section cards in the Stitch order, each with its summary and description; the admin cards in their sections; Profile & Status holds Player Information full width (issue #414: the Next Action is the banner above)", () => {
  const slot = (name: string) => createElement("p", { className: `slot-${name}` }, name);
  const slots = { stage: slot("stage"), market: slot("market"), requests: slot("requests"), shortlist: slot("shortlist"), windows: slot("windows"), checkins: slot("checkins"), manager: slot("manager"), holds: slot("holds") };
  const summaries = { stage: "Stage 1 of 5: Profile not live", requests: "Requests open", holds: "No holds" };
  const markup = renderToStaticMarkup(createElement(PlayerDetailView, { detail: full, now: NOW, tab: "overview", onTabChange: () => undefined, slots, summaries, closedAtStart: [] }));
  assert.deepEqual(titles(markup), ["Profile & Status", "Market & Opportunities", "Management & Operations", "Recent Activity"]);
  const summary = (title: string) => markup.match(new RegExp(`${title.replace("&", "&amp;")}</span><span class="ds-section-card__summary">([^<]+)<`))?.[1];
  assert.equal(summary("Profile & Status"), "Stage 1 of 5: Profile not live");
  assert.equal(summary("Market & Opportunities"), "Requests open");
  assert.equal(summary("Management & Operations"), "No holds");
  assert.equal(summary("Recent Activity"), "7 entries");
  assert.match(markup, /Check-ins, profile holds, and assigned player manager\./); assert.match(markup, /Latest portal, WhatsApp, and onboarding events\./);
  // Each slot sits in its own section, in the reference's order.
  const section = (title: string) => markup.split(`<span class="ds-section-card__title">${title.replace("&", "&amp;")}</span>`)[1]?.split('class="ds-section-card"')[0] ?? "";
  assert.match(section("Profile & Status"), /<div class="player-profile"><section class="player-profile__info" aria-labelledby="player-info-title"><h3 id="player-info-title" class="player-profile__title">Player Information<\/h3><dl class="player-info player-info--grid">.*?<\/dl><\/section><\/div><div class="player-section__card"><p class="slot-stage">/);
  assert.doesNotMatch(section("Profile & Status"), /ds-next-action|player-profile__next/, "issue #414: no Next Action inside Profile & Status");
  // Issue #414: every row stays in the grid, Payment Status and the full Guardian line included.
  const grid = section("Profile & Status").match(/<dl class="player-info player-info--grid">(.*?)<\/dl>/)?.[1] ?? "";
  assert.deepEqual([...grid.matchAll(/<dt>([^<]+)<\/dt>/g)].map(match => match[1]), ["Date of Birth", "Position", "Level", "Passport", "Current Location", "Pathway", "Payment Status", "Assigned Staff", "Target Markets", "Guardian"]);
  assert.equal(markup.match(/class="ds-next-action[ "]/g)?.length, 1, "the Next Action shows once");
  assert.match(section("Market & Opportunities"), /slot-market.*slot-requests.*slot-shortlist.*slot-windows/);
  // Stitch container card: Check-ins and Manager side by side, Holds under them.
  assert.match(section("Management & Operations"), /<div class="player-ops"><div class="player-section__card"><p class="slot-checkins">.*slot-manager.*<\/div><\/div><div class="player-section__card"><p class="slot-holds">/);
  assert.match(markup, /class="ds-section-cards ds-section-cards--joined"/, "the sections are rows of one card");
  assert.doesNotMatch(markup, /player-layout__aside/, "no Next Action column beside the Overview's sections");
  assert.equal(markup.match(/aria-expanded="true"/g)?.length, 4, "every section card open when asked");
  // The default (Stitch container card): only Profile & Status starts open on the Overview; the closed cards keep their header and description.
  const start = renderToStaticMarkup(createElement(PlayerDetailView, { detail: full, now: NOW, tab: "overview", onTabChange: () => undefined, slots, summaries }));
  // After the header, whose progress chip (issue #413) has an aria-expanded of its own.
  assert.deepEqual([...start.slice(start.indexOf("</header>")).matchAll(/aria-expanded="(true|false)"/g)].map(match => match[1]), ["true", "false", "false", "false"]);
  assert.doesNotMatch(start, /slot-market|slot-checkins|ds-timeline__item/, "a closed card renders no body");
  assert.match(start, /Latest portal, WhatsApp, and onboarding events\./);
  // No slots (no portal account, or a card the user may not see): the sections say so instead of standing empty.
  const bare = html(prePortal);
  assert.match(bare, /This player has no portal account yet, so there is no stage\./);
  assert.equal(bare.match(/Nothing here yet: the player has no portal account\./g)?.length, 2);
  assert.match(bare, /Recent Activity<\/span><span class="ds-section-card__summary">0 entries</);
});

test("issue #394: every other tab is section cards under the same Next Action banner (issue #414), with the same data as before", () => {
  const sections = (tab: DetailTab, detail = full) => titles(html(detail, tab));
  assert.deepEqual(sections("ghl"), ["GHL fields"]);
  assert.deepEqual(sections("assets"), ["Assets"]);
  assert.deepEqual(sections("assets", { ...full, video: { status: "editing", finalUrl: "" } as PlayerDetail["video"] }), ["Assets", "Video workflow"]);
  assert.deepEqual(sections("opportunities"), ["Partner access"]);
  assert.match(html(full, "opportunities"), /Partner access<\/span><span class="ds-section-card__summary">2 partners</);
  assert.deepEqual(sections("activity"), ["Activity"]);
  assert.match(html(full, "activity"), /player-activity__head--filter/, "the type filter, with the section card as the title");
  assert.deepEqual(sections("social"), ["Social Media"]);
  assert.deepEqual(sections("payments"), ["Payments", "Player Information"]);
  for (const tab of ["ghl", "assets", "opportunities", "activity", "social", "payments"] as const) {
    const markup = html(full, tab);
    assert.equal(markup.match(/class="ds-next-action[ "]/g)?.length, 1, `${tab}: the Next Action shows once`);
    // Issue #414: the banner under the header, then the tabs; the panel holds the section cards alone (no Next Action column).
    assert.match(markup, /<\/header><section class="ds-next-action ds-next-action--banner player-next" aria-label="Next Action">.*?<\/section><div class="player-detail__body player-detail__body--sections"><div class="tabs tabs--folder"/, tab);
    assert.match(markup, /<div id="player-panel" role="tabpanel" aria-labelledby="player-tabs-tab-[a-z]+" class="player-detail__panel"><div class="ds-section-cards ds-section-cards--joined"/, tab);
    assert.doesNotMatch(markup, /player-layout/, tab);
  }
});

test("issue #394: the Next Action's locked note shows only when asked (held, or the registration not approved yet)", () => {
  const withLock = (locked: boolean) => renderToStaticMarkup(createElement(PlayerDetailView, { detail: full, now: NOW, tab: "assets", onTabChange: () => undefined, locked }));
  assert.match(withLock(true), /<p class="ds-next-action__locked"><svg[^>]*>.*?<\/svg>Locked until payment &amp; onboarding complete\.<\/p>/);
  assert.doesNotMatch(withLock(false), /ds-next-action__locked|Locked until/);
});

test("issue #394: the word Intake is gone from every tab of the staff page (GHL Details), in the visible text and the screen-reader labels", () => {
  const intake: PlayerDetail["intake"] = [{ key: "application", title: "Application form", subtitle: "2 fields · qualification", sections: [{ title: "Contact", rows: [{ label: "Height (cm)", value: { text: "180" } }, { label: "Club", value: null }] }] },
    { key: "shortlist", title: "Shortlist", subtitle: "1 field · shortlist", sections: [{ title: "Shortlist", rows: [{ label: "Preferred league", value: null }] }] }] as never;
  for (const tab of ["overview", "ghl", "assets", "opportunities", "activity", "social", "payments"] as const) {
    const markup = html({ ...full, intake, edit: { fields: [] } }, tab);
    const text = markup.replace(/<[^>]+>/g, " "), labels = [...markup.matchAll(/aria-label="([^"]+)"/g)].map(match => match[1]).join(" ");
    assert.doesNotMatch(`${text} ${labels}`, /\bIntake\b/, tab);
  }
  const ghl = html({ ...full, intake }, "ghl");
  assert.match(ghl, /<h3 id="player-intake-title" class="sr-only">GHL Details<\/h3>/);
  assert.match(ghl, /aria-label="GHL Details collections"/);
  assert.match(ghl, /GHL fields<\/span><span class="ds-section-card__summary">1 of 3 recorded</);
});

test("issue #228: the Assets tab names when the player watched the filming guide, that they did not, or that the gate is off; the player's own view never carries it", () => {
  const assets = (filmingGuide?: PlayerDetail["filmingGuide"]) => html({ ...full, ...(filmingGuide ? { filmingGuide } : {}) }, "assets");
  assert.equal(row(assets({ state: "watched", at: "2026-12-05T06:30:00.000Z" }), "Filming guide"), "Watched on 05/12/2026 14:30");
  assert.equal(row(assets({ state: "not_watched" }), "Filming guide"), "Not watched");
  assert.equal(row(assets({ state: "off" }), "Filming guide"), "Gate off (no guide video set)");
  assert.ok(!assets().includes("Filming guide"), "no line without the server's answer");
  const own = toPlayerView({ detail: { ...full, filmingGuide: { state: "watched", at: "2026-12-05T06:30:00.000Z" } }, activityInput: { submissions: [], decisions: [], links: [], payments: [], pauses: [] }, staffName: null });
  assert.equal("filmingGuide" in own, false);
});

test("issue #542: Assets rows and the player's own profile show the fields as typed, each link in place through LinkText", () => {
  const typed = "Half 1 youtu.be/a and half 2 https://youtu.be/b";
  const view: PlayerDetail = { ...full, doneVideoUrl: "https://example.test/final", player: { ...full.player, cvUrl: "", videoUrl: "", tmUrl: "", assetText: { cv: "sent by email", video: typed, tm: "www.transfermarkt.com/p, see notes" } } };
  for (const [audience, tab] of [["admin", "assets"], ["player", "overview"]] as const) {
    const video = row(html(view, tab, audience), "Highlight video");
    assert.match(video, /<span class="ds-link-text">Half 1 <a class="ds-link-text__link" href="https:\/\/youtu\.be\/a" target="_blank" rel="noopener noreferrer" title="https:\/\/youtu\.be\/a">/, audience);
    assert.match(video, /<\/a> and half 2 <a class="ds-link-text__link" href="https:\/\/youtu\.be\/b"/, audience);
    assert.equal(video.match(/ds-link-text__label">YouTube</g)?.length, 2, audience);
    assert.doesNotMatch(video, /example\.test\/final/, "the GHL value with a link wins over the portal video");
    const tm = row(html(view, tab, audience), "Transfermarkt");
    assert.match(tm, /href="https:\/\/www\.transfermarkt\.com\/p"[^>]*>.*?Transfermarkt<\/span>.*?<\/a>, see notes/, audience);
  }
  assert.match(row(html(view, "assets"), "CV"), /^sent by email$/, "a value with no link is its text");
  const noLink: PlayerDetail = { ...view, player: { ...view.player, assetText: { cv: "", video: "sent by email", tm: "" } } };
  assert.match(row(html(noLink, "assets"), "Highlight video"), /href="https:\/\/example\.test\/final"[^>]*>Open video/, "without a GHL link the finished portal video's link shows");

  // The GHL fields tab (the field sheet): a text value with links shows them in place; a file still opens by its name.
  const intake: PlayerDetail["intake"] = [{ key: "application", title: "Application form", subtitle: "3 fields · links", sections: [{ title: "Links", rows: [
    { label: "Full Match Link", value: { text: "drive.google.com/file/d/1 and vimeo.com/9" } }, { label: "Notes", value: { text: "v1.2 file.mp4 javascript:alert(1)" } }, { label: "Upload", value: { text: "cv.pdf", href: "https://example.test/cv.pdf" } }] }] }];
  const ghl = html({ ...full, intake }, "ghl");
  assert.match(ghl, /<span class="ds-link-text"><a class="ds-link-text__link" href="https:\/\/drive\.google\.com\/file\/d\/1"[^>]*>.*?Google Drive<\/span>.*?<\/a> and <a class="ds-link-text__link" href="https:\/\/vimeo\.com\/9"[^>]*>.*?vimeo\.com<\/span>/);
  assert.match(ghl, />v1\.2 file\.mp4 javascript:alert\(1\)</, "nothing unsafe or odd becomes a link");
  assert.match(ghl, /<a class="player-link" href="https:\/\/example\.test\/cv\.pdf"[^>]*>cv\.pdf/);
});
