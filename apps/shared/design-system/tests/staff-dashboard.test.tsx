// Issue #390: the staff Dashboard pieces of the Stitch layout and the variants added to shared components (whose defaults stay as they were). Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AttentionTable, BreakdownCard, DashboardHeader, Metric, MetricGroup, Panel, PathwayStrip, StatCard } from "../src/components/dashboard";

const html = (type: Parameters<typeof createElement>[0], props: Record<string, unknown>, ...children: unknown[]) => renderToStaticMarkup(createElement(type as never, props as never, ...(children as never[])));
const noIcons = (markup: string) => markup.replace(/<svg[\s\S]*?<\/svg>/g, "<svg/>");
const css = readFileSync(new URL("../src/styles/staff-dashboard.css", import.meta.url), "utf8");

test("StatCard locked: the title and icon under a lock with the text, named '<title>, <text>'; no number, caption, rows or link even when given; nothing to focus", () => {
  const markup = noIcons(html(StatCard, { title: "Payment tasks", icon: "hand-coins", value: 9, caption: "Waiting", href: "/payment-tasks", rows: [{ value: 9, label: "Open", href: "/x" }], locked: "For funds reviewers only" }));
  assert.equal(markup, '<article class="dash-stat is-locked" aria-label="Payment tasks, for funds reviewers only"><div class="dash-stat__locked"><header><h2>Payment tasks</h2><span class="dash-stat__icon"><svg/></span></header>'
    + '<span class="dash-stat__placeholder" aria-hidden="true"></span></div><p class="dash-lock"><svg/><span>For funds reviewers only</span></p></article>');
  assert.doesNotMatch(markup, /9|href|tabindex/);
  assert.match(css, /\.dash-stat__locked\{filter:blur\(3px\)[^}]*pointer-events:none;user-select:none\}/, "blurred and not selectable");
  assert.match(css, /\.dash-lock\{[^}]*background:var\(--surface\);color:var\(--text-secondary\)/, "the lock text on theme tokens (both themes)");
});

test("StatCard defaults are unchanged (the closers' dashboard), and note adds a quieter line under the caption", () => {
  assert.equal(html(StatCard, { title: "Registrations", value: 24, caption: "Submitted players", href: "/closers/players?tab=all" }),
    '<a class="dash-stat dash-stat--link" href="/closers/players?tab=all"><header><h2>Registrations</h2></header><p class="dash-stat__value">24<span class="sr-only">. Open registrations</span></p><p class="dash-stat__caption">Submitted players</p></a>');
  assert.ok(html(StatCard, { title: "Messages", value: 2, caption: "2 unread", note: "Coming soon: urgent messages." }).includes('<p class="dash-stat__caption">2 unread</p><p class="dash-stat__note">Coming soon: urgent messages.</p>'));
});

test("BreakdownCard: the total with its label, then each part with a dot, its label and its count on the right; links where given; unavailable shows the error, never a 0", () => {
  const markup = noIcons(html(BreakdownCard, { title: "Players", icon: "players", total: 5, totalLabel: "Total", href: "/players", totalLinkLabel: "5 players", rows: [
    { value: 2, label: "Active", tone: "green", href: "/players?tab=active", linkLabel: "2 active players" }, { value: 1, label: "Paused", tone: "amber" },
  ] }));
  assert.equal(markup, '<article class="dash-stat dash-breakdown"><header><h2>Players</h2><span class="dash-stat__icon"><svg/></span></header>'
    + '<p class="dash-breakdown__total"><span class="dash-stat__value"><a class="dash-stat__value-link" href="/players" aria-label="5 players">5</a></span><span class="dash-breakdown__label">Total</span></p>'
    + '<ul class="dash-breakdown__rows"><li><a class="dash-breakdown__row" href="/players?tab=active" aria-label="2 active players"><span class="dash-dot" data-tone="green" aria-hidden="true"></span><span class="dash-breakdown__name">Active</span><b>2</b></a></li>'
    + '<li><span class="dash-dot" data-tone="amber" aria-hidden="true"></span><span class="dash-breakdown__name">Paused</span><b>1</b></li></ul></article>');
  const failed = html(BreakdownCard, { title: "Assets", total: 0, totalLabel: "For review", unavailable: true, rows: [{ value: 0, label: "CVs" }] });
  assert.match(failed, /^<article class="dash-stat dash-breakdown is-unavailable"><header><h2>Assets<\/h2><\/header><p class="dash-error" role="status">/);
  assert.doesNotMatch(failed, /dash-breakdown__total|<ul/);
});

test("PathwayStrip: an ordered list of stages, a Soon stage without a number, linked stages named by linkLabel, bars relative to the largest", () => {
  const markup = html(PathwayStrip, { label: "Players at each stage", stages: [
    { label: "Profile live", soon: true }, { label: "Presented", value: 4, href: "/players", linkLabel: "4 players at Presented" }, { label: "Signed", value: 1, tone: "gold" },
  ] });
  assert.match(markup, /^<ol class="dash-pathway" aria-label="Players at each stage">/);
  assert.ok(markup.includes('<li class="dash-pathway__stage is-soon-stage"><span class="dash-pathway__label">Profile live</span><span class="dash-pathway__soon">Soon</span><span class="dash-bar" aria-hidden="true"><span data-tone="dark" style="width:0%"></span></span></li>'));
  assert.ok(markup.includes('<a class="dash-pathway__link" href="/players" aria-label="4 players at Presented"><span class="dash-pathway__label">Presented</span><b class="dash-pathway__value">4</b>'));
  assert.ok(markup.includes('<span data-tone="gold" style="width:25%"></span>'), "1 of the largest 4");
  assert.match(css, /@media\(max-width:560px\)\{\.dash-pathway\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\}/, "two across on phones");
});

test("AttentionTable: the five columns, a priority dot, a tone chip and a small action link with screen-reader detail; an empty list shows the empty text", () => {
  const markup = noIcons(html(AttentionTable, { rows: [{ id: "a", priority: { tone: "red", label: "High" }, item: "Ada", type: "Check-in", status: { label: "Flagged", tone: "amber" }, action: { label: "Open", href: "/checkins", detail: "check-in, Ada" } }] }));
  assert.ok(markup.includes("<th scope=\"col\">Priority</th><th scope=\"col\">Item</th><th scope=\"col\">Type</th><th scope=\"col\">Status</th><th scope=\"col\">Action</th>"));
  assert.ok(markup.includes('<td><span class="dash-dot dash-dot--lg" data-tone="red" role="img" aria-label="High priority"></span></td><td>Ada</td><td>Check-in</td><td><span class="dash-chip" data-tone="amber">Flagged</span></td>'));
  assert.match(markup, /<a class="[^"]*btn-secondary[^"]*" href="\/checkins">Open<span class="sr-only">: check-in, Ada<\/span><\/a>/);
  assert.equal(html(AttentionTable, { rows: [] }), '<div class="fxp-empty">Nothing needs attention right now.</div>');
});

test("Panel count: a badge inside the heading with the noun for screen readers; no count keeps the panel as before; a failed panel shows no badge", () => {
  assert.equal(html(Panel, { title: "Needs Attention", count: 3 }, "x"), '<section class="dash-panel"><header><h2>Needs Attention <span class="dash-count">3<span class="sr-only"> items</span></span></h2></header>x</section>');
  assert.ok(html(Panel, { title: "Queue", count: 1, countNoun: ["task", "tasks"] }).includes('<span class="dash-count">1<span class="sr-only"> task</span></span>'));
  assert.equal(html(Panel, { title: "Recent Registrations" }, "x"), '<section class="dash-panel"><header><h2>Recent Registrations</h2></header>x</section>', "the default is unchanged");
  assert.doesNotMatch(html(Panel, { title: "Needs Attention", count: 3, unavailable: true }), /dash-count/);
  assert.match(css, /\.dash-count\{[^}]*background:var\(--gold-surface\);color:var\(--gold-text\)/);
});

test("MetricGroup rows: the label and change on the left, the number on the right; the default stays two columns", () => {
  const rows = html(MetricGroup, { layout: "rows" }, createElement(Metric, { key: "a", value: 4, label: "Requests", change: { value: "No change", direction: "neutral" } }));
  assert.match(rows, /^<div class="dash-metrics dash-metrics--rows"><div class="dash-metric"><strong>4<\/strong><span>Requests<\/span><em data-direction="neutral">No change<\/em><\/div><\/div>$/);
  assert.equal(html(MetricGroup, {}, "x"), '<div class="dash-metrics">x</div>');
  assert.match(css, /\.dash-metrics--rows \.dash-metric\{grid-template-columns:minmax\(0,1fr\) auto;grid-template-areas:"label value" "change value"/);
});

test("DashboardHeader with a button as its aside: the closers' header is unchanged", () => {
  assert.equal(html(DashboardHeader, { title: "Closer Dashboard", subtitle: "Player registrations, approvals and payment tracking." }),
    '<header class="dash-header"><div><h1>Closer Dashboard</h1><p class="dash-subtitle">Player registrations, approvals and payment tracking.</p></div></header>');
  assert.match(html(DashboardHeader, { title: "Dashboard", aside: createElement("a", { href: "/onboarding" }, "Onboard player") }), /<div class="dash-aside"><a href="\/onboarding">Onboard player<\/a><\/div><\/header>$/);
});

test("the styles load after the shared theme (so they win over the older dashboard rules) and before the player theme, which stays last", () => {
  const index = readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8");
  assert.match(index, /@import "\.\/theme\.css";\s*@import "\.\/staff-dashboard\.css";/);
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ""), /#[0-9a-fA-F]{3,8}\b/, "colours come from the theme tokens only");
});
