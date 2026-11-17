// Plan 0106: the issue-panel pieces. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActivityFeed } from "../src/components/activity-feed";
import { Dropdown } from "../src/components/dropdown";
import { ModalSection } from "../src/components/modal";
import { PropertyList, PropertyRow } from "../src/components/property-list";

const options = [{ value: "a", label: "Carla" }, { value: "b", label: "Dan" }];

test("ghost Dropdown: the same Radix combobox trigger with its chevron, under a ghost class; the default stays unchanged", () => {
  const ghost = renderToStaticMarkup(createElement(Dropdown, { options, id: "d", variant: "ghost", size: "sm", placeholder: "Unassigned", "aria-label": "Editor" }));
  assert.match(ghost, /^<div class="fxp-dropdown fxp-dropdown--ghost fxp-dropdown--sm">/);
  assert.match(ghost, /<button type="button" role="combobox"[^>]*aria-expanded="false"[^>]*aria-label="Editor"/);
  assert.ok(ghost.includes("fxp-dropdown__arrow") && ghost.includes(">Unassigned</span>"), "chevron and placeholder");
  assert.ok(ghost.includes('<select class="fxp-dropdown__native"'), "native select still carries the value");
  assert.match(renderToStaticMarkup(createElement(Dropdown, { options, id: "d" })), /^<div class="fxp-dropdown">/, "default class list unchanged");
});

test("ghost Dropdown CSS: no border or fill, a hover fill, a focus ring, a visible chevron; scoped to the ghost class", () => {
  const css = readFileSync(new URL("../src/styles/panel.css", import.meta.url), "utf8");
  assert.match(css, /\.fxp-dropdown\.fxp-dropdown--ghost>\.fxp-dropdown__trigger\{[^}]*border:0;[^}]*background:transparent/);
  assert.match(css, /\.fxp-dropdown--ghost>\.fxp-dropdown__trigger:hover:not\(:disabled\)[^{]*\{background:var\(--surface-subtle\)/);
  assert.match(css, /\.fxp-dropdown--ghost>\.fxp-dropdown__trigger:focus-visible\{outline:2px solid/);
  assert.match(css, /\.fxp-dropdown--ghost \.fxp-dropdown__arrow\{/);
  for (const line of css.split("\n").filter(line => line.includes("fxp-dropdown"))) assert.match(line, /--ghost|--sm/, `scoped: ${line.slice(0, 60)}`);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/panel\.css";/);
});

test("PropertyList: a <dl> of rows, each a div with a dt label and a dd value; labelWidth sets the column; a note row is tinted", () => {
  const html = renderToStaticMarkup(createElement(PropertyList, { labelWidth: 120, "aria-label": "Details" },
    createElement(PropertyRow, { label: "Editor" }, "Carla"),
    createElement(PropertyRow, { label: "Note", tone: "note" }, "Trim the intro")));
  assert.equal(html, '<dl class="ds-properties" style="--property-label-width:120px" aria-label="Details"><div class="ds-property"><dt>Editor</dt><dd>Carla</dd></div><div class="ds-property ds-property--note"><dt>Note</dt><dd>Trim the intro</dd></div></dl>');
  assert.ok(renderToStaticMarkup(createElement(PropertyList, null, createElement(PropertyRow, { label: "Due", icon: "clock" }, "Nov 14"))).includes('<dt><svg'), "an optional icon before the label");
});

test("ActivityFeed: an ordered list in the given order, actor then text then a muted <time>, the detail as a quote; empty text; maxHeight scroll region", () => {
  const rows = [
    { id: "2", time: "10 Nov", dateTime: "2026-11-09T18:30:00.000Z", actor: "Grace", activity: "Returned to editor", detail: "Trim the intro" },
    { id: "1", time: "9 Nov", activity: "Editor assigned" },
  ];
  const html = renderToStaticMarkup(createElement(ActivityFeed, { rows, label: "Video activity" }));
  assert.match(html, /^<ol class="ds-feed" aria-label="Video activity"><li class="ds-feed__item"><span class="ds-feed__dot" aria-hidden="true"><\/span>/);
  assert.ok(html.includes('<span class="ds-feed__actor">Grace</span> Returned to editor'));
  assert.match(html, /<time class="ds-feed__time" dateTime="2026-11-09T18:30:00.000Z">10 Nov<\/time>/i);
  assert.ok(html.indexOf("Returned") < html.indexOf("Editor assigned") && html.split("<blockquote").length === 2);
  assert.equal(renderToStaticMarkup(createElement(ActivityFeed, { rows: [] })), '<p class="ds-feed-empty">No activity yet.</p>');
  assert.match(renderToStaticMarkup(createElement(ActivityFeed, { rows, label: "Log", maxHeight: 320 })), /^<div class="ds-feed-scroll" role="region" aria-label="Log" tabindex="0" style="max-height:320px;overflow-y:auto"><ol class="ds-feed">/i);
});

test("ModalSection plain: a decorative hairline, a small heading and the body, no icon tile; the default keeps its icon", () => {
  const plain = renderToStaticMarkup(createElement(ModalSection, { variant: "plain", title: "Media" }, "x"));
  assert.match(plain, /^<section class="modal-section modal-section--plain"><div[^>]*role="none"[^>]*class="modal-section__rule"[^>]*><\/div><h3 class="modal-section__title">Media<\/h3><div class="modal-section__body">x<\/div><\/section>$/);
  const plainDefault = renderToStaticMarkup(createElement(ModalSection, { icon: "film", title: "Media" }, "x"));
  assert.ok(plainDefault.startsWith('<section class="modal-section"><span class="modal-section__icon"'));
});

test("retro 0106 round 1: a chosen ghost value is ink (no is-placeholder); rows align labels to the value's first line; under 560px the ghost offset and padding reset together", () => {
  const chosen = renderToStaticMarkup(createElement(Dropdown, { options, id: "d", variant: "ghost", value: "a", "aria-label": "Editor" }));
  assert.ok(!chosen.includes("is-placeholder") && chosen.includes(">Carla</span>"), "selected value, not placeholder");
  const css = readFileSync(new URL("../src/styles/panel.css", import.meta.url), "utf8");
  assert.match(css, /\.ds-property\{[^}]*align-items:start/);
  assert.match(css, /\.ds-property>dt\{[^}]*padding:6px 0/);
  assert.match(css, /\.ds-property>dd\{[^}]*padding:6px 0/);
  const narrow = css.slice(css.indexOf("@media(max-width:560px){.ds-property"));
  const rules = narrow.slice(0, narrow.indexOf("\n"));
  assert.match(rules, /\.ds-property \.fxp-dropdown\.fxp-dropdown--ghost\{margin:0\}/);
  assert.match(rules, /\.ds-property \.fxp-dropdown\.fxp-dropdown--ghost>\.fxp-dropdown__trigger\{padding-left:0\}/);
});
