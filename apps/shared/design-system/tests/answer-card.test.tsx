// The Shortlist form redesign's pieces: AnswerHeader, AnswerCard, LinkRow, SaveRow, RankedPositions, and the new props of SummaryGrid, Checkbox, ChipToggleGroup, FormSection and
// StatusBadge. No browser: markup and ARIA are checked here; the layout at each width is in the PR's evidence.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup as html } from "react-dom/server";
import { AnswerCard, AnswerHeader, Checkbox, ChipToggleGroup, FormSection, LinkRow, RankedPositions, StatusBadge, SummaryGrid } from "../src/components";
import { linkPreview } from "../src/components/links";

test("linkPreview: the host without www., then the path and query; other text stays as it is", () => {
  assert.equal(linkPreview("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(linkPreview("https://example.com/"), "example.com");
  assert.equal(linkPreview("https://files.example.com:8443/a/b.mp4"), "files.example.com:8443/a/b.mp4");
  assert.equal(linkPreview("not a link"), "not a link");
});

test("LinkRow: the whole row is one link that opens safely in a new tab, with its label and preview", () => {
  const out = html(h(LinkRow, { icon: "film", label: "Full match link", href: "https://www.dropbox.com/s/abc/match.mp4" }));
  assert.match(out, /^<a [^>]*href="https:\/\/www\.dropbox\.com\/s\/abc\/match\.mp4" target="_blank" rel="noopener noreferrer">/);
  assert.equal(out.match(/<a /g)?.length, 1);
  assert.ok(out.includes("Full match link") && out.includes(">dropbox.com/s/abc/match.mp4<") && out.includes("Open"));
});

test("RankedPositions: the first is Primary; positions that share a slot show one number; no positions, no list", () => {
  const out = html(h(RankedPositions, { label: "Positions", codes: ["LW", "RW", "ST"], places: { LW: 1, RW: 1, ST: 2 } }));
  assert.deepEqual([...out.matchAll(/aria-hidden="true">(\d)<\/span>([^<]+)</g)].map(match => [match[1], match[2]]), [["1", "LW · Primary"], ["1", "RW"], ["2", "ST"]]);
  assert.equal(html(h(RankedPositions, { label: "Positions", codes: [] })), "");
});

test("AnswerHeader and AnswerCard: one h1, a region named by its heading, and only the parts that are given", () => {
  const plain = html(h(AnswerHeader, { title: "Shortlist form" }));
  assert.match(plain, /<h1 class="ds-answer-header__title">Shortlist form<\/h1>/);
  assert.ok(!plain.includes("__status") && !plain.includes("__intro") && !plain.includes("__back"));
  const card = html(h(AnswerCard, { title: "Scouting links", badge: "3", children: "body" }));
  assert.equal(/aria-labelledby="([^"]+)"/.exec(card)?.[1], /<h2 id="([^"]+)"/.exec(card)?.[1]);
});

test("StatusBadge: href makes the pill a link in a new tab; without it, plain text", () => {
  assert.match(html(h(StatusBadge, { tone: "success", href: "/cv" }, "CV: Approved")), /^<a class="fxp-status fxp-status--success fxp-status--link" href="\/cv" target="_blank" rel="noopener noreferrer">CV: Approved/);
  assert.equal(html(h(StatusBadge, null, "CV: Not approved yet")), '<span class="fxp-status fxp-status--neutral">CV: Not approved yet</span>');
});

test("the new variants add their class and leave the default markup unchanged", () => {
  const items = [{ key: "a", label: "Email", value: "a@example.test", wide: true }];
  assert.match(html(h(SummaryGrid, { items, variant: "facts" })), /class="ds-summary-grid ds-summary-grid--facts">.*ds-summary-grid__item--wide/);
  assert.match(html(h(SummaryGrid, { items: [{ key: "a", label: "A" }] })), /^<div class="ds-summary-grid"><dl class="ds-summary-grid__list ds-summary-grid__list--3">/);
  assert.match(html(h(Checkbox, { label: "I'm a free agent", tile: true })), /fxp-checkbox--tile/);
  assert.match(html(h(ChipToggleGroup<string>, { label: "Positions", options: [{ value: "GK", label: "GK" }], value: [], onChange: () => undefined, columns: 4 })), /class="ds-chip-toggles ds-chip-toggles--cols-4"/);
  assert.match(html(h(FormSection, { title: "Links", card: true, compact: true, children: null })), /class="form-section form-section--card form-section--compact"/);
});
