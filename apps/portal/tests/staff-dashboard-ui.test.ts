import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaffDashboard } from "../src/components/staff-dashboard";
import type { CardData, DashboardSummary } from "../src/server/dashboard";

/* Issue #381: the staff Dashboard markup from a loader summary: live figures with links and accessible names, zero, empty and error states, and no sample data left. */
// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React.
Object.assign(globalThis, { React });
const html = (summary: DashboardSummary) => renderToStaticMarkup(createElement(StaffDashboard, { summary }));
const hidden = { state: "hidden" } as const, unavailable = { state: "unavailable" } as const;
const card = (data: Partial<CardData> & Pick<CardData, "figures">) => ({ state: "data" as const, data: { total: 0, href: null, comingSoon: [], ...data } });

const FULL: DashboardSummary = {
  paymentTasks: { state: "data", data: 2 },
  players: { state: "data", data: { total: 5, active: 2, paused: 1, completed: 0, onboarding: 2 } },
  assets: card({ total: 5, href: "/cv-review", caption: "Waiting for review", figures: [
    { key: "cvs", label: "CVs to review", value: 3, tone: "green", href: "/cv-review", linkLabel: "3 CVs to review" },
    { key: "clips", label: "Extra clips to review", value: 2, tone: "gray", href: null, linkLabel: "2 extra clips to review" },
  ] }),
  requests: card({ total: 0, href: "/opportunities", caption: "Nothing waiting", figures: [{ key: "fresh", label: "New", value: 0, tone: "red", href: "/opportunities", linkLabel: "0 new requests" }] }),
  partners: card({ total: 2, href: "/partners", caption: "Active partners", comingSoon: ["CVs sent to partners", "partner feedback"], figures: [] }),
  messages: card({ total: 1, href: "/messages", caption: "Unread", comingSoon: ["urgent messages"], figures: [{ key: "unread", label: "Unread threads", value: 1, tone: "amber", href: "/messages", linkLabel: "1 unread message thread" }] }),
  opportunities: unavailable,
  pathway: { state: "data", data: { bars: [{ stage: 2, label: "Being presented", value: 2, href: "/players" }, { stage: 5, label: "Signed", value: 1, href: "/players" }], comingSoon: ["Profile live"] } },
  activity: { state: "data", data: { range: "Last 30 days, against the 30 days before", from: "2026-11-01", to: "2026-11-30", metrics: [
    { key: "requests", label: "Player Requests", current: 4, previous: 0, change: { value: "None before", direction: "neutral" }, href: "/activity?type=opportunities&from=2026-11-01&to=2026-11-30" },
  ] } },
  attention: { state: "data", data: { viewAll: "/checkins", failedSources: [], rows: [
    { id: "checkin:a", kind: "checkin", item: "Ada Player", type: "Check-in", status: { label: "Final notice due", tone: "red" }, overdue: true, since: "", href: "/checkins", action: "Open" },
  ] } },
};

test("live cards: each count links to its list with a name that says what it counts; a count with no list is plain text", () => {
  const markup = html(FULL);
  assert.ok(markup.includes('<a class="dash-stat__row-link" href="/cv-review" aria-label="3 CVs to review">'), "CVs to review links to CV Review");
  assert.ok(markup.includes("<b>3</b> CVs to review</a>"));
  assert.ok(markup.includes('<li><span class="dash-dot" data-tone="gray" aria-hidden="true"></span><b>2</b> Extra clips to review</li>'), "extra clips have no list page");
  assert.ok(markup.includes('aria-label="1 unread message thread"'));
  assert.ok(markup.includes('href="/players?tab=active" aria-label="2 active players"'));
  assert.ok(markup.includes('<a class="dash-bars__link" href="/players" aria-label="2 players at Being presented">'));
  assert.ok(markup.includes('<a class="dash-metric__link" href="/activity?type=opportunities&amp;from=2026-11-01&amp;to=2026-11-30" aria-label="4 player requests in the last 30 days">4</a>'));
  assert.ok(markup.includes('<em data-direction="neutral">None before</em>'), "a previous 0 is neutral");
});

test("zero reads Nothing waiting; a failed card shows an error line, not a 0; coming-soon figures are named", () => {
  const markup = html(FULL);
  assert.match(markup, /<h2>Requests<\/h2>.*?<p class="dash-stat__caption">Nothing waiting<\/p>/);
  assert.match(markup, /<article class="dash-stat is-unavailable"><header><h2>Opportunities<\/h2>.*?<p class="dash-error" role="status">/);
  assert.ok(markup.includes("Active partners. Coming soon: CVs sent to partners and partner feedback."));
  assert.ok(markup.includes("Unread. Coming soon: urgent messages."));
  assert.ok(markup.includes("Coming soon: Profile live."));
});

test("Needs Attention: priority, item, type, status and an action link to the row's page; View all opens the top row's queue", () => {
  const markup = html(FULL);
  assert.match(markup, /<a class="[^"]+" href="\/checkins">View all<\/a>/);
  assert.ok(markup.includes('aria-label="High priority"'));
  assert.ok(markup.includes("<td>Ada Player</td><td>Check-in</td>"));
  assert.match(markup, /href="\/checkins">Open<span class="sr-only">: check-in, Ada Player<\/span><\/a>/);
});

test("empty and failed states: an empty list, a failed source line, a failed panel; hidden sections render nothing", () => {
  const empty = html({ ...FULL, attention: { state: "data", data: { rows: [], viewAll: null, failedSources: ["Check-ins"] } }, activity: unavailable, pathway: hidden });
  assert.ok(empty.includes('<div class="fxp-empty">Nothing needs attention right now.</div>'));
  assert.doesNotMatch(empty, />View all</);
  assert.ok(empty.includes("Check-ins could not be loaded. Reload the page to try again."));
  assert.match(empty, /<section class="dash-panel is-unavailable"><header><h2>Operations Activity<\/h2><\/header><p class="dash-error"/);
  assert.doesNotMatch(empty, /Player Pathway Overview|dash-columns/, "one panel left: no columns");
  const none = html({ ...FULL, paymentTasks: hidden, players: hidden, assets: hidden, requests: hidden, partners: hidden, opportunities: hidden, pathway: hidden, activity: hidden, attention: hidden });
  assert.doesNotMatch(none, /Payment tasks|Players|Assets|Requests|Partners|Opportunities|Needs Attention/);
  assert.match(none, /<h2>Messages<\/h2>/);
});

test("the sample data is gone: no module, no footnote, no Coming soon overlay on a live card", () => {
  assert.equal(existsSync("src/lib/dashboard-sample.ts"), false);
  const markup = html(FULL);
  assert.doesNotMatch(markup, /sample data|dash-soon/i);
  assert.doesNotMatch(readFileSync("src/app/(app)/page.tsx", "utf8"), /dashboard-sample|sample data/);
});
