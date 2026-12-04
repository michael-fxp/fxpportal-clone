// The modal scrim: one darken-only `--modal-backdrop` behind every modal, with no backdrop blur, and modal panels with a 1px border and no drop shadow. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfirmModal, Modal } from "../src/components/modal";
import { PortalThemeProvider } from "../src/components/ui/portal-theme";

const styles = new URL("../src/styles/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, styles), "utf8");
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Every innermost rule in every DS stylesheet, as [file, selector, declarations]. */
const rules = readdirSync(styles).filter(name => name.endsWith(".css")).flatMap(file =>
  [...strip(read(file)).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [file, selector.trim(), body] as const));

/** A modal, dialog or drawer scrim: the backdrop classes, the native `::backdrop` and the mobile nav drawer's scrim. The glass ambient glow (`.ds-glass-backdrop`) is not a scrim. */
const scrim = /(?:__backdrop\b|::backdrop|\.app-backdrop\b)/;
const scrimRules = rules.filter(([, selector]) => scrim.test(selector.replace(/\.ds-glass-backdrop/g, "")));

test("--modal-backdrop is defined for the light and the dark theme, darker in dark", () => {
  const theme = strip(read("theme.css"));
  const light = theme.match(/:root\{--modal-backdrop:rgb\(0 0 0 \/ (\.\d+)\)\}/), dark = theme.match(/:root\[data-theme=dark\],\[data-theme=dark\]\{--modal-backdrop:rgb\(0 0 0 \/ (\.\d+)\)\}/);
  assert.ok(light, "light (and the default) on :root");
  assert.ok(dark, "dark on the dark root and on a portaled layer that carries data-theme=dark");
  assert.ok(Number(light[1]) >= .45 && Number(light[1]) <= .5, "light dims the page clearly without hiding it");
  assert.ok(Number(dark[1]) >= .65 && Number(dark[1]) <= .7, "dark dims more, so the modal stands apart from a dark page");
});

test("every modal backdrop rule uses var(--modal-backdrop) and none blurs the page behind it", () => {
  const backgrounds = scrimRules.filter(([, , body]) => /background(?:-color)?:/.test(body));
  for (const selector of [".modal__backdrop", ".fxp-dialog__backdrop", ".welcome-dialog__backdrop", ".app-backdrop"])
    assert.ok(backgrounds.some(([, rule]) => rule.split(",").some(part => part.trim().endsWith(selector))), `${selector} has a background rule`);
  for (const [file, selector, body] of backgrounds) assert.match(body, /background:var\(--modal-backdrop\)/, `${file} ${selector}: the shared scrim`);
  for (const [file, selector, body] of scrimRules) {
    assert.doesNotMatch(body, /backdrop-filter/, `${file} ${selector}: no backdrop-filter`);
    assert.doesNotMatch(body, /blur\(/, `${file} ${selector}: no blur`);
    assert.doesNotMatch(body, /rgba?\(0,? 0,? 0 ?[/,] ?0?\.1\)/, `${file} ${selector}: not the old 10% fill`);
  }
});

test("the dialog overlay draws no blur and no fill of its own, so the backdrop class decides the scrim", () => {
  const dialog = readFileSync(new URL("../src/components/ui/dialog.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(dialog, /blur\(|backdrop-filter|backdropFilter|bg-black/);
  assert.match(dialog, /<DialogOverlay data-theme=\{portal\["data-theme"\]\} className=\{overlayClassName\} \/>/);
});

test("an open Modal renders the scrim element; inside a dark frame (the player shell) the scrim carries data-theme=dark", () => {
  const plain = renderToStaticMarkup(createElement(Modal, { open: true, title: "Archive player", onClose: () => undefined }));
  assert.match(plain, /<div[^>]*class="modal__backdrop"[^>]*>/);
  assert.doesNotMatch(plain.match(/<div[^>]*class="modal__backdrop"[^>]*>/)![0], /data-theme/, "outside a themed frame it follows the root theme");
  const framed = renderToStaticMarkup(createElement(PortalThemeProvider, { value: { className: "ds-player-menu", theme: "dark" } },
    createElement(ConfirmModal, { open: true, title: "Withdraw?", confirmLabel: "Withdraw", onConfirm: () => undefined, onClose: () => undefined })));
  assert.match(framed, /<div[^>]*data-theme="dark"[^>]*class="modal__backdrop"[^>]*>|<div[^>]*class="modal__backdrop"[^>]*data-theme="dark"[^>]*>/);
});

/** The element a selector styles: its last compound selector, split at top-level combinators only (a comma or space inside `:is()` stays put). */
function subjects(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0, current = "";
  for (const char of selector) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (depth === 0 && char === ",") { parts.push(current); current = ""; } else current += char;
  }
  parts.push(current);
  return parts.map(part => {
    let level = 0, last = "";
    for (const char of part.trim()) {
      if (char === "(") level++;
      if (char === ")") level--;
      last = level === 0 && /[\s>+~]/.test(char) ? "" : last + char;
    }
    return last;
  });
}
/** A modal or dialog panel: `.modal` (Modal and every modal built on it), `.fxp-dialog` (AdminDialog) and `.welcome-dialog` (GuideDialog); not their parts (`__x`, `--x` modifiers are panels too). */
const panel = /\.(?:modal|fxp-dialog|welcome-dialog)(?:--[\w-]+)?(?![\w-])/;
const portalCss = readFileSync(new URL("../../../portal/src/app/globals.css", import.meta.url), "utf8");
const panelRules = [...rules, ...[...strip(portalCss).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ["portal globals.css", selector.trim(), body] as const)]
  .filter(([, selector]) => subjects(selector).some(subject => panel.test(subject)));

test("no modal or dialog panel has a box shadow, in the design system or the portal; the scrim and the border separate it", () => {
  assert.ok(panelRules.length > 10, "the panel rules are found");
  for (const [file, selector, body] of panelRules) assert.doesNotMatch(body, /box-shadow/, `${file} ${selector}: no panel shadow`);
  assert.deepEqual(subjects(".modal :is(.wizard-field input,.btn-secondary)"), [":is(.wizard-field input,.btn-secondary)"], "a part inside a modal is not the panel");
  assert.ok(subjects(".modal.ds-player-menu[data-theme]").some(subject => panel.test(subject)), "the player dialog is a panel");
});

test("each modal panel draws a 1px var(--line) border so it reads against the scrim in both themes", () => {
  const rule = (file: string, selector: string) => rules.filter(([name, rule]) => name === file && rule === selector).map(([, , body]) => body).join(";");
  for (const [file, selector] of [["modal.css", ".modal"], ["admin.css", ".fxp-dialog"], ["onboarding.css", ".welcome-dialog"], ["player-shell.css", ".modal.ds-player-menu[data-theme]"]])
    assert.match(rule(file, selector), /border:1px solid var\(--line\)/, `${file} ${selector}`);
  assert.match(strip(read("theme.css")), /\[data-theme=dark\] :is\([^)]*\.modal,\.fxp-dialog,[^)]*\)\{[^}]*border-color:var\(--line\)/, "dark theme keeps the panel edge on the dark line token");
});
