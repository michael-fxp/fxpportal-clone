import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaffDashboard } from "../src/components/staff-dashboard";
import type { CardData, DashboardSummary } from "../src/server/dashboard";

/*
 * Issue #381: the staff Dashboard markup from a loader summary: live figures with links and accessible names, zero, empty and error states, and no sample data left.
 * Issue #390: the Stitch layout (header, four-card stat row, breakdown cards, Player Pathway, Activity, Needs Attention with a count) and the locked Payment tasks card.
 */
// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React.
Object.assign(globalThis, { React });
const html = (summary: DashboardSummary, onboard = true) => renderToStaticMarkup(createElement(StaffDashboard, { summary, onboard }));
/** The markup without icons (their path data is digits and letters), for order and text checks. */
const plain = (markup: string) => markup.replace(/<svg[\s\S]*?<\/svg>/g, "");
const titles = (markup: string) => [...markup.matchAll(/<h2>([^<]+)/g)].map(match => match[1].trim());
const hidden = { state: "hidden" } as const, unavailable = { state: "unavailable" } as const;
const card = (data: Partial<CardData> & Pick<CardData, "figures">) => ({ state: "data" as const, data: { total: 0, href: null, comingSoon: [], ...data } });

const FULL: DashboardSummary = {
  paymentTasks: { state: "data", data: 2 },
  players: { state: "data", data: { total: 5, active: 2, paused: 1, completed: 0, onboarding: 2 } },
  assets: card({ total: 5, href: "/cv-review", caption: "For review", figures: [
    { key: "cvs", label: "CVs", value: 3, tone: "green", href: "/cv-review", linkLabel: "3 CVs to review" },
    { key: "clips", label: "Extra clips", value: 2, tone: "gray", href: null, linkLabel: "2 extra clips to review" },
  ] }),
  requests: card({ total: 0, href: "/opportunities", caption: "None waiting", figures: [{ key: "fresh", label: "New", value: 0, tone: "red", href: "/opportunities", linkLabel: "0 new requests" }] }),
  partners: card({ total: 2, href: "/partners", caption: "3 assigned · 1 to decide", comingSoon: ["CVs sent to partners", "partner feedback"], figures: [] }),
  messages: card({ total: 1, href: "/messages", caption: "1 unread", comingSoon: ["urgent messages"], figures: [{ key: "unread", label: "Unread threads", value: 1, tone: "amber", href: "/messages", linkLabel: "1 unread message thread" }] }),
  opportunities: unavailable,
  pathway: { state: "data", data: { bars: [{ stage: 2, label: "Presented", value: 2, href: "/players" }, { stage: 5, label: "Signed", value: 1, href: "/players" }], comingSoon: ["Profile live"] } },
  activity: { state: "data", data: { range: "Last 30 days", from: "2026-11-01", to: "2026-11-30", metrics: [
    { key: "requests", label: "Requests", noun: "player requests", current: 4, previous: 0, change: { value: "None before", direction: "neutral" }, href: "/activity?type=opportunities&from=2026-11-01&to=2026-11-30" },
  ] } },
  attention: { state: "data", data: { viewAll: "/checkins", failedSources: [], rows: [
    { id: "checkin:a", kind: "checkin", item: "Ada Player", type: "Check-in", status: { label: "Final notice due", tone: "red" }, overdue: true, since: "", href: "/checkins", action: "Open" },
  ] } },
};

test("live cards: each count links to its list with a name that says what it counts; a count with no list is plain text", () => {
  const markup = html(FULL);
  assert.ok(markup.includes('<a class="dash-breakdown__row" href="/cv-review" aria-label="3 CVs to review">'), "CVs links to CV Review");
  assert.ok(markup.includes('<span class="dash-breakdown__name">CVs</span><b>3</b></a>'));
  assert.ok(markup.includes('<li><span class="dash-dot" data-tone="gray" aria-hidden="true"></span><span class="dash-breakdown__name">Extra clips</span><b>2</b></li>'), "extra clips have no list page");
  assert.ok(markup.includes('<a class="dash-stat__value-link" href="/cv-review" aria-label="5 assets for review">5</a>'), "the breakdown total links to the first list");
  assert.match(plain(markup), /<a class="dash-stat dash-stat--link" href="\/messages"><header><h2>Messages<\/h2>.*?<p class="dash-stat__value">1<span class="sr-only">\. Open messages<\/span><\/p><p class="dash-stat__caption">1 unread<\/p>/, "a stat-row card is one link to its list");
  assert.ok(markup.includes('href="/players?tab=active" aria-label="2 active players"'));
  assert.ok(markup.includes('<a class="dash-pathway__link" href="/players" aria-label="2 players at Presented">'));
  assert.ok(markup.includes('<a class="dash-metric__link" href="/activity?type=opportunities&amp;from=2026-11-01&amp;to=2026-11-30" aria-label="4 player requests in the last 30 days">4</a>'));
  assert.ok(markup.includes('<em data-direction="neutral">None before</em>'), "a previous 0 is neutral");
});

test("zero reads None waiting; a failed card shows an error line, not a 0; coming-soon figures are named", () => {
  const markup = plain(html(FULL));
  assert.match(markup, /<h2>Requests<\/h2>.*?<span class="dash-breakdown__label">None waiting<\/span>/);
  assert.match(plain(html({ ...FULL, paymentTasks: { state: "data", data: 0 } })), /<h2>Payment tasks<\/h2>.*?<p class="dash-stat__caption">None waiting<\/p>/);
  assert.match(markup, /<article class="dash-stat is-unavailable"><header><h2>Opportunities<\/h2>.*?<p class="dash-error" role="status">/);
  assert.ok(markup.includes('<p class="dash-stat__caption">3 assigned · 1 to decide</p><p class="dash-stat__note">Coming soon: CVs sent to partners and partner feedback.</p>'));
  assert.ok(markup.includes('<p class="dash-stat__caption">1 unread</p><p class="dash-stat__note">Coming soon: urgent messages.</p>'));
  assert.ok(markup.includes('<li class="dash-pathway__stage is-soon-stage"><span class="dash-pathway__label">Profile live</span><span class="dash-pathway__soon">Soon</span>'), "Profile live keeps its place, marked Soon, with no number");
  assert.match(plain(html({ ...FULL, players: unavailable, assets: unavailable })), /<article class="dash-stat dash-breakdown is-unavailable"><header><h2>Players<\/h2>.*?<p class="dash-error" role="status">/, "a failed breakdown card");
});

test("Needs Attention: priority, item, type, status and an action link to the row's page; View all opens the top row's queue; a count badge in the title", () => {
  const markup = html(FULL);
  assert.match(markup, /<a class="[^"]+" href="\/checkins">View all<\/a>/);
  assert.ok(markup.includes('aria-label="High priority"'));
  assert.ok(markup.includes("<td>Ada Player</td><td>Check-in</td>"));
  assert.match(markup, /href="\/checkins">Open<span class="sr-only">: check-in, Ada Player<\/span><\/a>/);
  assert.ok(markup.includes('<h2>Needs Attention <span class="dash-count">1<span class="sr-only"> item</span></span></h2>'), "the heading reads Needs Attention 1 item");
  const three = html({ ...FULL, attention: { state: "data", data: { viewAll: "/checkins", failedSources: [], rows: ["a", "b", "c"].map(id => ({ ...(FULL.attention as { data: { rows: [object] } }).data.rows[0], id })) as never } } });
  assert.ok(three.includes('<span class="dash-count">3<span class="sr-only"> items</span></span>'));
});

test("empty and failed states: an empty list, a failed source line, a failed panel; hidden sections render nothing", () => {
  const empty = html({ ...FULL, attention: { state: "data", data: { rows: [], viewAll: null, failedSources: ["Check-ins"] } }, activity: unavailable, pathway: hidden });
  assert.ok(empty.includes('<div class="fxp-empty">Nothing needs attention right now.</div>'));
  assert.doesNotMatch(empty, />View all</);
  assert.ok(empty.includes("Check-ins could not be loaded. Reload the page to try again."));
  assert.match(empty, /<section class="dash-panel is-unavailable"><header><h2>Activity<\/h2><\/header><p class="dash-error"/);
  assert.doesNotMatch(empty, /Player Pathway|dash-columns/, "one panel left: no columns");
  const none = html({ ...FULL, paymentTasks: hidden, players: hidden, assets: hidden, requests: hidden, partners: hidden, opportunities: hidden, pathway: hidden, activity: hidden, attention: hidden });
  assert.deepEqual(titles(none), ["Messages"], "only the Messages card is left");
  assert.equal(none.match(/class="dash-stats/g)?.length, 1, "an empty row renders no grid");
});

test("the sample data is gone: no module, no footnote, no Coming soon overlay on a live card", () => {
  assert.equal(existsSync("src/lib/dashboard-sample.ts"), false);
  const markup = html(FULL);
  assert.doesNotMatch(markup, /sample data|dash-soon/i);
  assert.doesNotMatch(readFileSync("src/app/(app)/page.tsx", "utf8"), /dashboard-sample|sample data/);
});

test("issue #390 header: a visible Dashboard h1, the subtitle and Onboard player for whoever may open Players", () => {
  const markup = html(FULL);
  assert.match(markup, /^<header class="dash-header"><div><h1>Dashboard<\/h1><p class="dash-subtitle">Players, assets, and approvals\.<\/p><\/div><div class="dash-aside"><a class="[^"]*btn-primary[^"]*" href="\/onboarding"><svg[^>]*aria-hidden="true"/);
  assert.ok(markup.includes("</svg>Onboard player</a>"));
  assert.doesNotMatch(markup, /sr-only">Dashboard/, "the heading is no longer hidden");
  const without = html(FULL, false);
  assert.doesNotMatch(without, /Onboard player|href="\/onboarding"|dash-aside/, "no button without players.list");
  assert.match(readFileSync("src/app/(app)/page.tsx", "utf8"), /onboard=\{can\(user, "players\.list"\)\}/, "the page decides it with can() on the server");
});

test("issue #390 layout: four stat cards in one four-column row, then three breakdown cards, then Pathway beside Activity, then Needs Attention", () => {
  const markup = plain(html(FULL));
  assert.deepEqual(titles(markup), ["Payment tasks", "Messages", "Opportunities", "Partners", "Players", "Assets", "Requests", "Player Pathway", "Activity", "Needs Attention"]);
  const [stats, breakdown] = markup.split('<div class="dash-stats">');
  assert.match(stats, /<div class="dash-stats dash-stats--4">/, "the stat row has four columns (two on tablets, one on phones, from the DS grid)");
  assert.equal(stats.match(/<h2>/g)?.length, 4);
  assert.equal(breakdown.split('<div class="dash-columns">')[0].match(/class="dash-stat dash-breakdown"/g)?.length, 3, "three breakdown cards");
  assert.deepEqual([...markup.matchAll(/dash-breakdown__name">([^<]+)/g)].map(match => match[1]).slice(0, 4), ["Active", "Paused", "Completed", "Onboarding"]);
  assert.match(markup, /<span class="dash-stat__value"><a class="dash-stat__value-link" href="\/players" aria-label="5 players">5<\/a><\/span><span class="dash-breakdown__label">Total<\/span>/);
  assert.match(markup, /<h2>Activity<\/h2><div><span class="muted">Last 30 days<\/span><\/div>/);
  assert.match(markup, /<div class="dash-metrics dash-metrics--rows">/);
  assert.doesNotMatch(markup, /Player Pathway Overview|Operations Activity/, "the old titles are gone");
});

test("issue #390 locked Payment tasks: title and icon only, no number, caption or link, nothing to focus, named for screen readers", () => {
  const markup = html({ ...FULL, paymentTasks: { state: "locked" } });
  const locked = markup.slice(markup.indexOf('<article class="dash-stat is-locked"'), markup.indexOf("</article>", markup.indexOf("is-locked")) + 10);
  assert.match(locked, /^<article class="dash-stat is-locked" aria-label="Payment tasks, for funds reviewers only"><div class="dash-stat__locked"><header><h2>Payment tasks<\/h2><span class="dash-stat__icon"><svg/);
  assert.ok(locked.includes('<span class="dash-stat__placeholder" aria-hidden="true"></span>'), "a blank bar where the number would be");
  assert.ok(locked.includes("<span>For funds reviewers only</span></p></article>"));
  assert.doesNotMatch(plain(locked), /dash-stat__value|dash-stat__caption|<a |href=|tabindex|>[^<]*\d/, "no number, caption, link or focus stop (and no digit in any text)");
  assert.equal(plain(markup).indexOf("is-locked") < plain(markup).indexOf("<h2>Messages"), true, "first in the stat row, as for a reviewer");
  assert.equal(html({ ...FULL, paymentTasks: hidden }).includes("Payment tasks"), false, "hidden still renders nothing");
});
