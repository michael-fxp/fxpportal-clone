import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { CloserDashboardHeader, RecentRegistrations, RegistrationStats } from "../src/components/closer-dashboard";
import { CLOSER_PAGES, CloserTabs } from "../src/components/closer-tabs";
import { RECENT_REGISTRATIONS, dashboardCards } from "../src/lib/closers";
import type { CloserListing, CloserPlayerRow } from "../src/lib/closers";

/*
 * Plan 0050, the Closer Dashboard and its tab strip as markup (no browser here): the header, the four cards with their captions and links, Recent Registrations
 * in its four states, and the two tabs. The page behind them is covered by the listing tests in closers.test.ts and by the Playwright specs (read only).
 */
// tsx applies the portal's tsconfig (automatic JSX) only to files it includes, so the design-system sources it compiles from the workspace use the classic runtime and look up a global React.
Object.assign(globalThis, { React });
const html = (node: ReactNode) => renderToStaticMarkup(node as never);
const counts: CloserListing["counts"] = { all: 24, pending: 5, approved: 17, outstanding: 3, changesRequested: 2 };
const row = (over: Partial<CloserPlayerRow> = {}): CloserPlayerRow => ({
  id: "s1", playerName: "Ada Lovelace", playerEmail: "ada@example.test", program: "Elite Pathway", status: "pending_review", submittedAt: "2026-10-26T10:00:00.000Z",
  currency: "USD", totalPrice: "1200", amountPaid: "400", remaining: 800, closerName: "Ann", ...over,
});
const recent = (props: Partial<Parameters<typeof RecentRegistrations>[0]> = {}) => html(createElement(RecentRegistrations, { rows: [row()], loading: false, error: "", onRetry: () => undefined, ...props }));

test("the header has the title, the subtitle and an Onboard player link to the form", () => {
  const markup = html(createElement(CloserDashboardHeader));
  assert.match(markup, /<h1>Closer Dashboard<\/h1>/);
  assert.match(markup, /Player registrations, approvals and payment tracking\./);
  assert.match(markup, /<a class="btn" href="\/closers\/onboarding">[\s\S]*?Onboard player<\/a>/);
  assert.doesNotMatch(markup, /Add New Player/);
});

test("four cards with their captions and counts; the first three link to the matching My Players tab, Needs Changes does not", () => {
  const markup = html(createElement(RegistrationStats, { counts }));
  assert.match(markup, /^<div class="dash-stats dash-stats--4">/);
  const cards = markup.split(/(?=<(?:a|article) class="dash-stat)/).filter(card => card.startsWith("<a") || card.startsWith("<article"));
  assert.equal(cards.length, 4);
  const expected = [["Registrations", 24, "Submitted players", "/closers/players?tab=all"], ["Pending Approval", 5, "Awaiting admin", "/closers/players?tab=pending"],
    ["Approved", 17, "Approved registrations", "/closers/players?tab=approved"], ["Needs Changes", 2, "Require corrections", undefined]] as const;
  expected.forEach(([title, value, caption, href], index) => {
    assert.match(cards[index], new RegExp(`<h2>${title}</h2>`));
    assert.match(cards[index], new RegExp(`<p class="dash-stat__value">${value}(?:<span class="sr-only">[^<]*</span>)?</p><p class="dash-stat__caption">${caption}</p>`));
    if (href) assert.match(cards[index], new RegExp(`^<a class="dash-stat dash-stat--link" href="${href.replace(/[?]/g, "\\?")}"`));
    else assert.match(cards[index], /^<article class="dash-stat">/);
  });
});

test("the cards show a dash until the counts have loaded, and zero is a count", () => {
  assert.deepEqual(dashboardCards(undefined).map(card => card.value), ["—", "—", "—", "—"]);
  assert.deepEqual(dashboardCards({ all: 0, pending: 0, approved: 0, outstanding: 0, changesRequested: 0 }).map(card => card.value), [0, 0, 0, 0]);
  assert.match(html(createElement(RegistrationStats, {})), /dash-stat__value">—<span class="sr-only">/);
});

test("Recent Registrations lists name (a link to the player), program, price, status and date, with View all", () => {
  const markup = recent({ rows: [row(), row({ id: "s2", playerName: "", playerEmail: "bo@example.test", program: "", totalPrice: "", status: "changes_requested" })] });
  assert.match(markup, /<h2>Recent Registrations<\/h2>/);
  assert.match(markup, /<a class="btn btn-text btn-sm" href="\/closers\/players">View all<\/a>/);
  for (const header of ["Player name", "Program", "Total price", "Registration", "Submitted"]) assert.match(markup, new RegExp(`<th scope="col">${header}</th>`));
  assert.match(markup, /<a class="link" href="\/closers\/s1"><strong>Ada Lovelace<\/strong><\/a>/);
  assert.match(markup, /Elite Pathway/); assert.match(markup, /USD 1,200/); assert.match(markup, /Pending Approval/);
  assert.match(markup, /<a class="link" href="\/closers\/s2"><strong>bo@example\.test<\/strong><\/a>/, "a player without a name shows the email");
  assert.match(markup, /Changes requested/);
  assert.equal(markup.match(/<tr>/g)?.length, 3, "the header row and two player rows");
  assert.doesNotMatch(markup, /Closer<|Amount paid|Invoice/, "compact: no closer, payment or invoice columns");
});

test("Recent Registrations has an empty state, a loading state and an error with Try again", () => {
  assert.match(recent({ rows: [] }), /<div class="fxp-empty">No registrations yet\.<\/div>/);
  assert.doesNotMatch(recent({ rows: [] }), /<table/);
  assert.match(recent({ rows: undefined, loading: true }), /<p class="muted" role="status">Loading registrations…<\/p>/);
  const failed = recent({ rows: undefined, error: "Players could not be loaded." });
  assert.match(failed, /role="alert">Players could not be loaded\. <button[^>]*>Try again<\/button>/);
  assert.doesNotMatch(failed, /No registrations yet/, "an error is not an empty list");
});

test("the dashboard asks for the latest five registrations", () => assert.equal(RECENT_REGISTRATIONS, 5));

const tabs = (active: "dashboard" | "players") => html(createElement(AppRouterContext.Provider, { value: { push: () => undefined } as never }, createElement(CloserTabs, { active })));

test("the tab strip is Dashboard and My Players, with no Onboarding tab, and marks the current page", () => {
  assert.deepEqual(CLOSER_PAGES.map(page => [page.label, page.href]), [["Dashboard", "/closers"], ["My Players", "/closers/players"]]);
  for (const active of ["dashboard", "players"] as const) {
    const markup = tabs(active);
    assert.equal(markup.match(/role="tab"/g)?.length, 2);
    assert.doesNotMatch(markup, /Onboarding/);
    const selected = [...markup.matchAll(/<button[^>]*aria-selected="true"[^>]*>([^<]*)<\/button>/g)].map(match => match[1]);
    assert.deepEqual(selected, [active === "dashboard" ? "Dashboard" : "My Players"]);
  }
});

// Every tab of the strip is a route: the dashboard, My Players and the onboarding form each need their own page, or the address falls through to /closers/[id] ("Player not found").
test("each page of the Closers area has its own route file", () => {
  for (const route of ["closers/page.tsx", "closers/players/page.tsx", "closers/onboarding/page.tsx"]) assert.ok(existsSync(new URL(`../src/app/(app)/${route}`, import.meta.url)), route);
});
