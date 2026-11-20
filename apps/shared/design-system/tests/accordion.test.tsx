// Markup checks for the Accordion (issue #138). Run with `pnpm test` in this package. Opening and closing in a browser is the portal's Playwright test.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../src/components/accordion";

const render = (props: { defaultValue?: string[] } = {}) => renderToStaticMarkup(h(Accordion, { type: "multiple", ...props },
  h(AccordionItem, { value: "a" }, h(AccordionTrigger, { meta: "November 17, 2026" }, "Revision 1 of 3"), h(AccordionContent, null, "First note")),
  h(AccordionItem, { value: "b" }, h(AccordionTrigger, null, "Revision 2 of 3"), h(AccordionContent, null, "Second note"))));

test("closed items: a button per header with aria-expanded false, no chevron, and a hidden, empty panel (Radix adds aria-controls once mounted; the browser test checks it)", () => {
  const html = render();
  assert.match(html, /^<div[^>]*class="ds-accordion"/);
  assert.equal(html.match(/<button[^>]*aria-expanded="false"/g)?.length, 2);
  assert.equal(html.match(/<div data-state="closed" id="[^"]+" hidden="" role="region"[^>]*><\/div>/g)?.length, 2, "closed panels are hidden and empty");
  assert.ok(!html.includes("ds-accordion__caret") && !html.includes("<svg"), "no chevron in the header");
  assert.ok(html.includes('class="ds-accordion__meta">November 17, 2026'));
  assert.ok(!html.includes("First note") && !html.includes("Second note"), "a closed panel renders nothing that can take focus");
});

test("an open item: aria-expanded true, the panel is a region labelled by its trigger and controlled by it; the other stays closed", () => {
  const html = render({ defaultValue: ["a"] });
  const trigger = html.match(/<button[^>]*aria-controls="([^"]+)" aria-expanded="true"[^>]*id="([^"]+)"/);
  assert.ok(trigger, html);
  const [, panelId, triggerId] = trigger;
  assert.match(html, new RegExp(`role="region"[^>]*aria-labelledby="${triggerId}"|aria-labelledby="${triggerId}"[^>]*role="region"`));
  assert.ok(html.includes(`id="${panelId}"`));
  assert.ok(html.includes("First note") && !html.includes("Second note"));
  assert.equal(html.match(/aria-expanded="false"/g)?.length, 1);
});

test("the styles use the shared rule, the focus token and the design-system spacing", () => {
  const css = readFileSync(new URL("../src/styles/accordion.css", import.meta.url), "utf8");
  assert.match(css, /\.ds-accordion__item\+\.ds-accordion__item\{border-top:var\(--ds-rule\)\}/);
  assert.match(css, /\.ds-accordion__trigger:focus-visible\{outline:2px solid var\(--focus\)/);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/accordion\.css";/);
});

test("an open panel wraps its content in ShowMore (4 lines by default, or `lines`)", () => {
  const html = renderToStaticMarkup(h(Accordion, { type: "multiple", defaultValue: ["a"] }, h(AccordionItem, { value: "a" }, h(AccordionTrigger, null, "R"), h(AccordionContent, { lines: 6 }, "Note"))));
  assert.match(html, /class="ds-show-more ds-accordion__more"/);
  assert.ok(html.includes("--ds-show-more-lines:6"));
});
