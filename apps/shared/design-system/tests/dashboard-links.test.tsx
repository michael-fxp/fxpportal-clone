// Issue #381: per-figure links, linked bars, a neutral change and the "unavailable" state of the dashboard components. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BarList, Metric, Panel, StatCard, UNAVAILABLE_MESSAGE } from "../src/components/dashboard";

const html = (type: Parameters<typeof createElement>[0], props: Record<string, unknown>, ...children: string[]) => renderToStaticMarkup(createElement(type as never, props as never, ...children));

test("StatCard row links: each linked row is its own link and the card is an article, so links never nest", () => {
  const markup = html(StatCard, { title: "Assets", value: 5, href: "/cv-review", rows: [
    { value: 3, label: "CVs to review", tone: "green", href: "/cv-review" },
    { value: 2, label: "Extra clips to review", tone: "amber" },
  ] });
  assert.match(markup, /^<article class="dash-stat">/);
  assert.equal(markup.match(/<a /g)?.length, 2, "the headline number and the first row only");
  assert.ok(markup.includes('<li><a class="dash-stat__row-link" href="/cv-review"><span class="dash-dot" data-tone="green" aria-hidden="true"></span><b>3</b> CVs to review</a></li>'), "the row text is the link's name: 3 CVs to review");
  assert.ok(markup.includes('<li><span class="dash-dot" data-tone="amber" aria-hidden="true"></span><b>2</b> Extra clips to review</li>'), "a row without href stays text");
  assert.ok(markup.includes('<p class="dash-stat__value"><a class="dash-stat__value-link" href="/cv-review" aria-label="5 Assets">5</a></p>'), "the headline number links to the card's href");
});

test("StatCard row links: linkLabel names the link; valueLabel names the number; without row links the whole card stays one link", () => {
  const markup = html(StatCard, { title: "Messages", value: 4, href: "/messages", valueLabel: "4 messages waiting", rows: [{ value: 4, label: "Unread", href: "/messages", linkLabel: "4 unread threads" }] });
  assert.match(markup, /aria-label="4 unread threads"/);
  assert.match(markup, /aria-label="4 messages waiting"/);
  assert.match(html(StatCard, { title: "Players", value: 2, href: "/players", rows: [{ value: 2, label: "Active" }] }), /^<a class="dash-stat dash-stat--link" href="\/players">/);
  assert.doesNotMatch(html(StatCard, { title: "Assets", value: 1, comingSoon: true, rows: [{ value: 1, label: "CVs", href: "/cv-review" }] }), /<a /, "a coming-soon card links nothing");
});

test("StatCard unavailable: an error line instead of the number and rows, never a 0, and no link", () => {
  const markup = html(StatCard, { title: "Requests", value: 0, href: "/opportunities", unavailable: true, rows: [{ value: 0, label: "New", href: "/opportunities" }] });
  assert.match(markup, /^<article class="dash-stat is-unavailable"><header><h2>Requests<\/h2><\/header><p class="dash-error" role="status"><svg/);
  assert.ok(markup.includes(`<span>${UNAVAILABLE_MESSAGE}</span>`));
  assert.doesNotMatch(markup, /dash-stat__value|<ul>|<a /);
  assert.ok(html(StatCard, { title: "Requests", value: 0, unavailable: "Requests could not be loaded." }).includes("<span>Requests could not be loaded.</span>"), "a custom message");
});

test("Panel unavailable: the error line replaces the children and the action", () => {
  const markup = html(Panel, { title: "Operations Activity", unavailable: true, action: createElement("span", null, "Last 30 days") }, "body");
  assert.match(markup, /^<section class="dash-panel is-unavailable"><header><h2>Operations Activity<\/h2><\/header><p class="dash-error" role="status">/);
  assert.doesNotMatch(markup, /body|Last 30 days/);
  assert.equal(html(Panel, { title: "T" }, "body"), '<section class="dash-panel"><header><h2>T</h2></header>body</section>', "the default panel is unchanged");
});

test("BarList item links: a linked bar is one link named by its count and label; unlinked bars are unchanged", () => {
  const markup = html(BarList, { label: "Players at each stage", items: [{ label: "Signed", value: 4, tone: "gold", href: "/players" }, { label: "Offer stage", value: 2 }] });
  assert.match(markup, /<li><a class="dash-bars__link" href="\/players" aria-label="4 Signed"><span>Signed<\/span><span class="dash-bar" aria-hidden="true">/);
  assert.match(markup, /<li><span>Offer stage<\/span><span class="dash-bar"/);
  assert.match(html(BarList, { label: "x", items: [{ label: "A", value: 1, href: "/a", linkLabel: "1 player in A" }] }), /aria-label="1 player in A"/);
});

test("Metric: a neutral change has no arrow and no increase or decrease word; up and down are unchanged; href links the number", () => {
  const neutral = html(Metric, { value: 3, label: "Opportunities posted", change: { value: "New", direction: "neutral" } });
  assert.match(neutral, /<em data-direction="neutral">New<\/em>/);
  assert.doesNotMatch(neutral, /increase|decrease/);
  assert.match(html(Metric, { value: 3, label: "x", change: { value: "12%", direction: "up" } }), /<em data-direction="up"><span aria-hidden="true">▲<\/span> 12%<span class="sr-only"> increase<\/span><\/em>/);
  assert.match(html(Metric, { value: 3, label: "Player requests", href: "/activity?type=opportunities" }), /<strong><a class="dash-metric__link" href="\/activity\?type=opportunities" aria-label="3 Player requests">3<\/a><\/strong>/);
  assert.match(html(Metric, { value: 3, label: "x" }), /^<div class="dash-metric"><strong>3<\/strong>/, "no link without href");
});

test("CSS: focus rings on the new links; the neutral and error colours are theme tokens, so both themes follow", () => {
  const app = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
  assert.match(app, /:is\(\.dash-stat__value-link,\.dash-metric__link,\.dash-stat__row-link,\.dash-bars__link\):focus-visible\{outline:2px solid var\(--focus\)/);
  assert.match(app, /\.dash-metric em\[data-direction=neutral\]\{color:var\(--muted\)\}/);
  assert.match(app, /\.dash-error\{[^}]*color:var\(--error\)/);
});
