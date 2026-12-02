// Markup checks for the collapsible, numbered FormSection, FormGroup and FormDisclosure (issue #371). Run with `pnpm test` in this package. Opening and closing in a browser is
// the portal's QA run on the Onboard Player form.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FormDisclosure, FormGroup, FormSection } from "../src/components/form-section";

const field = h("input", { name: "first" });
const render = (props: Record<string, unknown>) => renderToStaticMarkup(h(FormSection, { id: "player", title: "Player", description: "Who is joining.", ...props } as never, field));

test("a plain section keeps its markup: a named region, an h2 and no toggle, number or card", () => {
  const html = render({});
  assert.match(html, /^<section class="form-section" id="player" aria-labelledby="player-title"><div class="form-section__heading"><h2 id="player-title">Player<\/h2><p>Who is joining.<\/p><\/div>/);
  assert.ok(!html.includes("<button") && !html.includes("form-section__number") && !html.includes("hidden"));
});

test("card: the section is its own card, still a named region with no toggle", () => {
  const html = render({ card: true });
  assert.match(html, /^<section class="form-section form-section--card" id="player" aria-labelledby="player-title">/);
  assert.ok(!html.includes("<button"));
});

test("collapsible and open by default: the title is a button in the h2 with aria-expanded true, aria-controls the panel and the description; number and tag show", () => {
  const html = render({ collapsible: true, number: 1, tag: h("span", { className: "chip" }, "Required") });
  assert.match(html, /class="form-section form-section--card form-section--collapsible" id="player" aria-labelledby="player-title" data-open="true"/);
  assert.match(html, /<span class="form-section__number" aria-hidden="true">1<\/span>/);
  assert.match(html, /<h2 id="player-title"><button type="button" class="form-section__toggle" aria-expanded="true" aria-controls="player-panel" aria-describedby="player-description">Player<\/button><\/h2>/);
  assert.match(html, /<span class="form-section__tag"><span class="chip">Required<\/span><\/span>/);
  assert.match(html, /<p id="player-description">Who is joining.<\/p>/);
  assert.match(html, /<div class="form-fields" id="player-panel"><input name="first"\/><\/div>/, "the open panel is not hidden");
});

test("defaultOpen false: aria-expanded false, the panel is hidden but its fields stay mounted (answers and effects are kept)", () => {
  const html = render({ collapsible: true, number: 3, defaultOpen: false });
  assert.match(html, /form-section--closed/);
  assert.match(html, /data-open="false"/);
  assert.match(html, /aria-expanded="false" aria-controls="player-panel"/);
  assert.match(html, /<div class="form-fields" id="player-panel" hidden=""><input name="first"\/><\/div>/);
});

test("a controlled open wins over defaultOpen (Expand all)", () => {
  assert.match(render({ collapsible: true, defaultOpen: false, open: true }), /aria-expanded="true"/);
  assert.match(render({ collapsible: true, defaultOpen: true, open: false }), /aria-expanded="false"[^]*hidden=""/);
});

test("a tag without collapsible shows beside a plain h2", () => {
  const html = render({ card: true, tag: "Letter: Full" });
  assert.match(html, /<h2 id="player-title">Player<\/h2><span class="form-section__tag">Letter: Full<\/span>/);
});

test("FormGroup: a group named by its h3, with the aside at the end of the head; without a title it is a plain panel", () => {
  const html = renderToStaticMarkup(h(FormGroup, { title: "Lead lookup", aside: "Optional auto-fill" }, field));
  const id = html.match(/aria-labelledby="([^"]+)"/)?.[1];
  assert.ok(id);
  assert.match(html, new RegExp(`^<div class="form-group" role="group" aria-labelledby="${id}"><div class="form-group__head"><h3 id="${id}">Lead lookup</h3><span class="form-group__aside">Optional auto-fill</span></div><input`));
  const bare = renderToStaticMarkup(h(FormGroup, null, field));
  assert.equal(bare, '<div class="form-group"><input name="first"/></div>');
});

test("FormDisclosure: a closed details panel with its summary and a chevron", () => {
  const html = renderToStaticMarkup(h(FormDisclosure, { summary: "Alternative payment methods" }, h("p", null, "Bank transfer only.")));
  assert.match(html, /^<details class="form-disclosure"><summary class="form-disclosure__summary"><span>Alternative payment methods<\/span><svg[^>]*class="form-disclosure__chevron"/);
  assert.ok(!html.includes(" open"));
  assert.match(html, /<div class="form-disclosure__body"><p>Bank transfer only.<\/p><\/div><\/details>$/);
  assert.match(renderToStaticMarkup(h(FormDisclosure, { summary: "More", defaultOpen: true }, null)), /<details class="form-disclosure" open="">/);
});
