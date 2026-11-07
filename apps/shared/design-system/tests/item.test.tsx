// Markup checks for Item and the ConfirmModal children slot (plan 0036). Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "../src/components/item";
import { ConfirmModal } from "../src/components/modal";
import { Icon } from "../src/components/icons";
import { ActionGroup, JoinedButtonGroup } from "../src/components/action-group";

test("the short form renders the icon, title and description in the item parts", () => {
  const html = renderToStaticMarkup(createElement(Item, { icon: "check-circle", title: "Updates GHL", description: "The contact is updated." }));
  assert.match(html, /^<div class="fxp-item fxp-item--default fxp-item--neutral">/);
  assert.match(html, /<span class="fxp-item__media"><svg[^>]*aria-hidden="true"/);
  assert.match(html, /<p class="fxp-item__title">Updates GHL<\/p>/);
  assert.match(html, /<p class="fxp-item__description">The contact is updated\.<\/p>/);
});

test("the compound form gives the same markup as the short form", () => {
  const short = renderToStaticMarkup(createElement(Item, { icon: "tag", title: "Tagged", description: "pro_pathway", actions: "Edit" }));
  const compound = renderToStaticMarkup(createElement(Item, null,
    createElement(ItemMedia, null, createElement(Icon, { name: "tag", size: 20 })),
    createElement(ItemContent, null, createElement(ItemTitle, null, "Tagged"), createElement(ItemDescription, null, "pro_pathway")),
    createElement(ItemActions, null, "Edit")));
  assert.equal(compound, short);
});

test("variant, size and tone are classes, and an item without text or icon renders only its children", () => {
  const html = renderToStaticMarkup(createElement(Item, { variant: "outline", size: "sm", tone: "warning", title: "Check" }));
  assert.match(html, /class="fxp-item fxp-item--outline fxp-item--warning fxp-item--sm"/);
  assert.equal(renderToStaticMarkup(createElement(Item, null, "free content")), '<div class="fxp-item fxp-item--default fxp-item--neutral">free content</div>');
});

test("ItemGroup is a list with one list item per Item and no empty row for a skipped child", () => {
  const html = renderToStaticMarkup(createElement(ItemGroup, { "aria-label": "What approval does" },
    createElement(Item, { title: "One" }), false, null, createElement(Item, { title: "Two" })));
  assert.match(html, /^<ul role="list" class="fxp-item-group" aria-label="What approval does">/);
  assert.equal(html.split("<li>").length - 1, 2);
  assert.ok(html.indexOf("One") < html.indexOf("Two"));
});

test("ConfirmModal shows children between the description and the error", () => {
  const html = renderToStaticMarkup(createElement(ConfirmModal, { open: false, title: "Approve player", description: "Approve Ada?", confirmLabel: "Approve", error: "Could not save.", onConfirm: () => {}, onClose: () => {} },
    createElement(ItemGroup, null, createElement(Item, { title: "Updates GHL" }))));
  const at = (text: string) => html.indexOf(text);
  assert.ok(at("Approve Ada?") > -1 && at("Approve Ada?") < at("Updates GHL") && at("Updates GHL") < at("Could not save."), "description, then the items, then the error");
  assert.match(html, /role="alert"/);
});

test("ConfirmModal without children still shows the error as before", () => {
  const html = renderToStaticMarkup(createElement(ConfirmModal, { open: false, title: "Pause", confirmLabel: "Pause", error: "Failed.", onConfirm: () => {}, onClose: () => {} }));
  assert.ok(html.includes("Failed."));
  assert.ok(!html.includes("fxp-stack"));
});

test("ConfirmModal keeps the confirm button off while confirmDisabled is set, and Cancel stays available", () => {
  const button = (html: string, label: string) => html.match(new RegExp(`<button[^>]*>${label}</button>`))?.[0] ?? "";
  const off = renderToStaticMarkup(createElement(ConfirmModal, { open: false, title: "Approve player", confirmLabel: "Approve", confirmDisabled: true, onConfirm: () => {}, onClose: () => {} }));
  assert.match(button(off, "Approve"), /disabled=""/, "the confirm button is disabled");
  assert.doesNotMatch(button(off, "Cancel"), /disabled/, "Cancel still works");
  const on = renderToStaticMarkup(createElement(ConfirmModal, { open: false, title: "Approve player", confirmLabel: "Approve", onConfirm: () => {}, onClose: () => {} }));
  assert.doesNotMatch(button(on, "Approve"), /disabled/, "enabled by default");
});

test("ItemGroup is one column by default; columns={2} adds the two-column class, and ConfirmModal takes a size", () => {
  assert.doesNotMatch(renderToStaticMarkup(createElement(ItemGroup, null, createElement(Item, { title: "A" }))), /fxp-item-group--2/);
  assert.match(renderToStaticMarkup(createElement(ItemGroup, { columns: 2 }, createElement(Item, { title: "A" }))), /class="fxp-item-group fxp-item-group--2"/);
  assert.match(renderToStaticMarkup(createElement(ConfirmModal, { open: true, size: "2xl", title: "T", confirmLabel: "Ok", onConfirm: () => {}, onClose: () => {} })), /modal--2xl/);
});

test("ActionGroup is a labelled group of buttons with the shared class", () => {
  const html = renderToStaticMarkup(createElement(ActionGroup, { label: "Actions" }, createElement("button", null, "A"), createElement("button", null, "B")));
  assert.equal(html, '<div role="group" aria-label="Actions" class="fxp-action-group"><button>A</button><button>B</button></div>');
});

test("JoinedButtonGroup is a labelled group whose items are non-submitting buttons, and repeated labels are allowed", () => {
  const html = renderToStaticMarkup(createElement(JoinedButtonGroup, { label: "Export", items: [{ label: "Text" }, { label: "Text", disabled: true }] }));
  assert.equal(html, '<div role="group" aria-label="Export" class="fxp-joined-group"><button type="button">Text</button><button type="button" disabled="">Text</button></div>');
});

test("JoinedButtonGroup draws decorative icons on the chosen side of the text only", () => {
  const button = (item: { iconBefore?: "copy"; iconAfter?: "download" }) => renderToStaticMarkup(createElement(JoinedButtonGroup, { label: "Export", items: [{ label: "Text", ...item }] }));
  const svgs = (html: string) => html.match(/<svg[^>]*aria-hidden="true"/g)?.length ?? 0;
  const both = button({ iconBefore: "copy", iconAfter: "download" });
  assert.equal(svgs(both), 2);
  assert.match(both, /<\/svg>Text<svg/);
  assert.match(button({ iconBefore: "copy" }), /<\/svg>Text<\/button>/);
  assert.match(button({ iconAfter: "download" }), /<button type="button">Text<svg/);
  assert.equal(svgs(button({})), 0);
});
