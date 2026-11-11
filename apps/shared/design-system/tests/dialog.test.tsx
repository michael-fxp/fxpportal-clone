// Server render of the shadcn Dialog behind Modal. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Modal, ModalSection } from "../src/components/modal";

test("an open Modal renders in place on the server (it portals only once a client opens it); a closed one renders nothing", () => {
  const open = renderToStaticMarkup(createElement(Modal, { open: true, title: "Archive player", onClose: () => undefined }));
  assert.match(open, /role="dialog"[^>]*class="modal modal--md"/);
  assert.match(open, /<h2[^>]*class="modal__title"[^>]*>Archive player<\/h2>/);
  assert.equal(renderToStaticMarkup(createElement(Modal, { open: false, title: "Archive player", onClose: () => undefined })), "");
});

test("a Modal with an aside is two panes: the children in the main pane, the aside after it, the eyebrow above the title (plan 0089)", () => {
  const html = renderToStaticMarkup(createElement(Modal, { open: true, size: "2xl", title: "Ada Lovelace", eyebrow: "Final Check", asideLabel: "History", onClose: () => undefined,
    aside: createElement(ModalSection, { icon: "clock", title: "Activity" }, "Log") }, createElement(ModalSection, { icon: "requests", title: "Details" }, "Facts")));
  assert.match(html, /role="dialog"[^>]*class="modal modal--2xl modal--split"/);
  assert.match(html, /<div class="modal__eyebrow">Final Check<\/div><h2[^>]*class="modal__title"[^>]*>Ada Lovelace<\/h2>/);
  assert.match(html, /<div class="modal__panes"><div class="modal__main"><section class="modal-section">.*Facts.*<\/div><aside class="modal__aside" aria-label="History"><section class="modal-section">.*Log/);
  assert.match(html, /<h3 class="modal-section__title">Activity<\/h3>/);
  assert.ok(html.indexOf("Facts") < html.indexOf("Log"), "main first, so it is first when the panes stack");
  assert.match(html, /<button type="button" class="modal__close" aria-label="Close">/);
});

test("a Modal without an aside is the one-column modal it was: no panes, no split class", () => {
  const html = renderToStaticMarkup(createElement(Modal, { open: true, title: "Archive player", onClose: () => undefined }, "Body"));
  assert.ok(!html.includes("modal--split") && !html.includes("modal__panes") && !html.includes("modal__eyebrow"));
  assert.match(html, /<div class="modal__body">Body<\/div>/);
});

test("the two-pane styles stack under 760px, scroll each pane on desktop and use only tokens", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../src/styles/modal.css", import.meta.url), "utf8"), split = css.slice(css.indexOf("/* Two-pane modal"));
  assert.match(split, /\.modal__panes\{display:grid;grid-template-columns:minmax\(0,1\.15fr\) minmax\(0,1fr\)/);
  assert.match(split, /\.modal__main,\.modal__aside\{[^}]*overflow:auto/);
  assert.match(split, /@media\(max-width:759px\)\{[^@]*\.modal__panes\{display:block\}/);
  assert.match(split, /\.modal__aside\{background:var\(--surface-subtle\)/, "the tinted pane follows the theme, so it is not white in dark mode");
  assert.doesNotMatch(split, /#[0-9a-f]{3,8}\b/i, "no colour outside the tokens");
});
