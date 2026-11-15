// ActivityTable (plan 0089). Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActivityTable } from "../src/components/activity-table";

const rows = [
  { id: "2", time: "10 Nov 2026, 2:30 AM PHT", dateTime: "2026-11-09T18:30:00.000Z", activity: "Grace: Returned to editor", detail: "Trim the intro." },
  { id: "1", time: "9 Nov 2026, 9:05 AM PHT", dateTime: "2026-11-09T01:05:00.000Z", activity: "Grace: Editor assigned" },
];

test("a real table with exactly two column headers, Time and Activity, and a caption for screen readers", () => {
  const html = renderToStaticMarkup(createElement(ActivityTable, { rows, label: "Video activity" }));
  assert.match(html, /^<table class="ds-activity"><caption class="sr-only">Video activity<\/caption>/);
  assert.deepEqual([...html.matchAll(/<th scope="col">([^<]*)<\/th>/g)].map(match => match[1]), ["Time", "Activity"]);
  assert.equal(html.split("<th").length - 1 - 1, 2, "two th cells (the other match is thead)");
});

test("rows keep the order given; the time is a <time> with its moment; a detail is a quote under its own row only", () => {
  const html = renderToStaticMarkup(createElement(ActivityTable, { rows }));
  assert.ok(html.indexOf("Returned to editor") < html.indexOf("Editor assigned"));
  assert.ok(html.includes('<time dateTime="2026-11-09T18:30:00.000Z">10 Nov 2026, 2:30 AM PHT</time>') || html.includes('<time datetime="2026-11-09T18:30:00.000Z">10 Nov 2026, 2:30 AM PHT</time>'));
  assert.match(html, /<p class="ds-activity__text">Grace: Returned to editor<\/p><blockquote class="ds-activity__detail">Trim the intro\.<\/blockquote>/);
  assert.equal(html.split("<blockquote").length - 1, 1);
  assert.equal(html.split("<tr>").length - 1, 3, "the head and two rows");
});

test("no rows: the empty text, and no table", () => {
  const html = renderToStaticMarkup(createElement(ActivityTable, { rows: [], emptyText: "Nothing has happened yet." }));
  assert.equal(html, '<p class="ds-activity-empty">Nothing has happened yet.</p>');
  assert.ok(renderToStaticMarkup(createElement(ActivityTable, { rows: [] })).includes("No activity yet."));
});

test("plan 0098: maxHeight wraps the table in a focusable, named scroll region; without it the markup is unchanged", () => {
  const html = renderToStaticMarkup(createElement(ActivityTable, { rows, label: "Video activity", maxHeight: 320 }));
  assert.match(html, /^<div class="ds-activity-scroll" role="region" aria-label="Video activity" tabindex="0" style="max-height:320px;overflow-y:auto"><table class="ds-activity">/i);
  assert.match(renderToStaticMarkup(createElement(ActivityTable, { rows })), /^<table class="ds-activity">/);
});
