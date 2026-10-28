// Markup checks for the StatCard caption and the four-column StatGrid (plan 0050). Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StatCard, StatGrid } from "../src/components/dashboard";

test("a caption is a small line right under the number", () => {
  const html = renderToStaticMarkup(createElement(StatCard, { title: "Pending Approval", value: 7, caption: "Awaiting admin" }));
  assert.match(html, /<p class="dash-stat__value">7<\/p><p class="dash-stat__caption">Awaiting admin<\/p>/);
});

test("without a caption the card is unchanged", () => {
  const html = renderToStaticMarkup(createElement(StatCard, { title: "Players", value: 3, rows: [{ value: 2, label: "Active" }] }));
  assert.equal(html, '<article class="dash-stat"><header><h2>Players</h2></header><p class="dash-stat__value">3</p><ul><li><span class="dash-dot" data-tone="gray" aria-hidden="true"></span><b>2</b> Active</li></ul></article>');
  assert.doesNotMatch(renderToStaticMarkup(createElement(StatCard, { title: "Players", value: 0, caption: "" })), /dash-stat__caption/);
});

test("the caption sits between the number and the breakdown, and a linked card keeps it", () => {
  const html = renderToStaticMarkup(createElement(StatCard, { title: "Approved", value: 4, caption: "Approved registrations", href: "/closers/players?tab=approved", rows: [{ value: 1, label: "New" }] }));
  assert.match(html, /^<a class="dash-stat dash-stat--link" href="\/closers\/players\?tab=approved">/);
  assert.match(html, /dash-stat__caption">Approved registrations<\/p><ul>/);
});

test("StatGrid has three columns unless it is given four", () => {
  assert.equal(renderToStaticMarkup(createElement(StatGrid, null, "x")), '<div class="dash-stats">x</div>');
  assert.equal(renderToStaticMarkup(createElement(StatGrid, { columns: 4 }, "x")), '<div class="dash-stats dash-stats--4">x</div>');
});
