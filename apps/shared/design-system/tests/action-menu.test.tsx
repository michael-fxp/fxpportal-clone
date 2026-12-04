// Markup checks for the ActionMenu card. The menu renders only while open, so the card's contents (`ActionMenuList`) are tested on their own. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActionMenu, ActionMenuList } from "../src/components/action-menu";
import type { ActionMenuEntry } from "../src/components/action-menu";

const noop = () => undefined;
const list = (items: readonly ActionMenuEntry[]) => renderToStaticMarkup(createElement(ActionMenuList, { items, onSelect: noop }));

test("a divider entry is a separator between the buttons, not a button", () => {
  const html = list([{ label: "Open", onSelect: noop }, { divider: true }, { label: "Pause", onSelect: noop }]);
  assert.equal(html, '<button type="button" role="menuitem">Open</button><div class="ds-action-menu__divider" role="separator"></div><button type="button" role="menuitem">Pause</button>');
  assert.equal(html.match(/<button/g)?.length, 2, "the arrow keys query buttons, so the separator is skipped");
});

test("a list without a divider has none, and two dividers keep their own keys", () => {
  assert.doesNotMatch(list([{ label: "Open", onSelect: noop }]), /separator/);
  assert.equal(list([{ divider: true }, { label: "A", onSelect: noop }, { divider: true }]).match(/role="separator"/g)?.length, 2);
});

test("disabled and danger items keep their markup", () => {
  const html = list([{ label: "Off", onSelect: noop, disabled: true }, { label: "Remove", onSelect: noop, tone: "danger" }]);
  assert.match(html, /<button type="button" role="menuitem" disabled="">Off<\/button>/);
  assert.match(html, /class="is-danger"[^>]*>Remove/);
});

test("the closed menu shows only its trigger", () => {
  const html = renderToStaticMarkup(createElement(ActionMenu, { label: "Actions for Ada", items: [{ label: "Open", onSelect: noop }, { divider: true }] }));
  assert.match(html, /aria-label="Actions for Ada"[^>]*aria-expanded="false"/);
  assert.doesNotMatch(html, /role="menu"|separator/);
});

test("issue #420: an item with an icon shows the Phosphor icon before its label; one without keeps the plain label", () => {
  const html = list([{ label: "View profile", onSelect: noop, icon: "user" }, { label: "Plain", onSelect: noop }]);
  assert.match(html, /^<button type="button" role="menuitem"><svg[^>]*class="ds-action-menu__icon"[^>]*aria-hidden="true"[\s\S]*?<\/svg>View profile<\/button>/);
  assert.match(html, /<button type="button" role="menuitem">Plain<\/button>$/);
});
