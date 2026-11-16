// Markup checks for ButtonGroup (plan 0105). Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ButtonGroup, ButtonGroupItem, ButtonGroupLink, ButtonGroupText, buttonGroupItemClass } from "../src/components/button-group";

test("the group is a labelled horizontal group with size and variant classes", () => {
  const html = renderToStaticMarkup(h(ButtonGroup, { label: "Player actions", size: "sm", variant: "solid" }, h(ButtonGroupItem, null, "Save")));
  assert.match(html, /^<div role="group" aria-label="Player actions" data-orientation="horizontal" class="ds-button-group ds-button-group--sm ds-button-group--solid">/);
});

test("defaults are md and default", () => {
  const html = renderToStaticMarkup(h(ButtonGroup, { label: "A" }, h(ButtonGroupItem, null, "Save")));
  assert.match(html, /class="ds-button-group ds-button-group--md ds-button-group--default"/);
});

test("a segment is a non-submitting button with a decorative icon before its text", () => {
  const html = renderToStaticMarkup(h(ButtonGroupItem, { icon: "share" }, "Share"));
  assert.match(html, /^<button type="button" class="ds-button-group__item"><svg[^>]*aria-hidden="true"/);
  assert.match(html, /Share<\/button>$/);
});

test("an icon-only segment keeps its aria-label and gets it as title", () => {
  const html = renderToStaticMarkup(h(ButtonGroupItem, { icon: "minus", "aria-label": "Zoom out" }));
  assert.match(html, /class="ds-button-group__item ds-button-group__item--icon"/);
  assert.match(html, /title="Zoom out"/);
  assert.match(html, /aria-label="Zoom out"/);
});

test("loading disables the segment and marks it busy", () => {
  const html = renderToStaticMarkup(h(ButtonGroupItem, { loading: true }, "Sync"));
  assert.match(html, /disabled=""/);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, />Loading…</);
});

test("a link segment stays a link and the text segment is not interactive", () => {
  assert.match(renderToStaticMarkup(h(ButtonGroupLink, { href: "/x" }, "View")), /^<a class="ds-button-group__item" href="\/x">View<\/a>$/);
  assert.equal(renderToStaticMarkup(h(ButtonGroupText, null, "100%")), '<span class="ds-button-group__item ds-button-group__text">100%</span>');
  assert.equal(buttonGroupItemClass({ iconOnly: true }), "ds-button-group__item ds-button-group__item--icon");
});

test("menu adds a trailing chevron trigger named More actions; an empty menu adds nothing", () => {
  const html = renderToStaticMarkup(h(ButtonGroup, { label: "A", menu: { items: [{ label: "Delete", tone: "danger", onSelect: () => {} }] } }, h(ButtonGroupItem, null, "Share")));
  assert.match(html, /<button[^>]*class="ds-button-group__item ds-button-group__item--icon ds-button-group__menu"[^>]*aria-label="More actions"/);
  assert.match(html, /aria-haspopup="menu"/);
  const empty = renderToStaticMarkup(h(ButtonGroup, { label: "A", menu: { items: [] } }, h(ButtonGroupItem, null, "Share")));
  assert.doesNotMatch(empty, /More actions/);
});

test("stack adds the phone-stacking modifier (plan 0105 change 1); it is off by default", () => {
  assert.match(renderToStaticMarkup(h(ButtonGroup, { label: "A", stack: true }, h(ButtonGroupItem, null, "Save"))), /class="ds-button-group ds-button-group--md ds-button-group--default ds-button-group--stack"/);
  assert.doesNotMatch(renderToStaticMarkup(h(ButtonGroup, { label: "A" }, h(ButtonGroupItem, null, "Save"))), /--stack/);
});
