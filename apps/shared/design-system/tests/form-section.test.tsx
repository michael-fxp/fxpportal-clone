// Markup checks for the collapsible, numbered FormSection, FormGroup and FormDisclosure (issue #371). Run with `pnpm test` in this package. Opening and closing in a browser is
// the portal's QA run on the Onboard Player form.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CheckboxGroup } from "../src/components/checkbox";
import { ChoiceGroup } from "../src/components/choice-group";
import { FormActions, FormDisclosure, FormGroup, FormSection } from "../src/components/form-section";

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

test("collapsible without number omits form-section__number while keeping heading, toggle, tag and description", () => {
  const html = render({ collapsible: true, tag: h("span", { className: "chip" }, "Required") });
  assert.doesNotMatch(html, /form-section__number/);
  assert.match(html, /<h2 id="player-title"><button type="button" class="form-section__toggle" aria-expanded="true" aria-controls="player-panel" aria-describedby="player-description">Player<\/button><\/h2><span class="form-section__tag"><span class="chip">Required<\/span><\/span>/);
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

test("ChoiceGroup variant=segmented adds the compact segmented pill tray class", () => {
  const segmented = renderToStaticMarkup(h(ChoiceGroup, {
    label: "Onboard by", name: "expiryPreset", required: true, variant: "segmented", value: "48h",
    options: [{ value: "48h", label: "48 hours" }, { value: "72h", label: "72 hours" }],
  }));
  assert.match(segmented, /class="choice-field choice-field--segmented"/);
  const plain = renderToStaticMarkup(h(ChoiceGroup, {
    label: "Onboard by", name: "expiryPreset", options: [{ value: "48h", label: "48 hours" }],
  }));
  assert.doesNotMatch(plain, /choice-field--segmented/);
});

test("ChoiceGroup variant=chips (issue #576): every option is its own chip in a grid that wraps, each at least 44px tall", () => {
  const codes = ["EUR", "USD", "GBP", "AUD", "CAD", "CHF", "SEK", "NOK", "DKK", "PLN"];
  const html = renderToStaticMarkup(h(ChoiceGroup, { label: "Pay in another currency", name: "payCurrency", variant: "chips", value: "PLN", options: codes.map(code => ({ value: code, label: code })) }));
  assert.match(html, /class="choice-field choice-field--chips"/);
  assert.deepEqual([...html.matchAll(/<span class="choice-content">([A-Z]{3})<\/span>/g)].map(match => match[1]), codes, "all 10, in order");
  assert.match(html, /<button[^>]*aria-checked="true"[^>]*value="PLN"|<button[^>]*value="PLN"[^>]*aria-checked="true"/, "the last one can be the chosen one");
  const css = readFileSync(new URL("../src/styles/form-section.css", import.meta.url), "utf8");
  const rule = (selector: string) => css.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\{([^}]*)\\}"))?.[1] ?? "";
  assert.match(rule(".choice-field--chips .choice-options"), /display:grid;grid-template-columns:repeat\(auto-fit,minmax\(min\(4rem,100%\),1fr\)\)/, "as many per row as fit, never wider than the card");
  assert.match(rule(".choice-field--chips .choice-item .choice-option"), /min-height:44px/, "44px tap target");
  assert.match(rule(".choice-field--chips .choice-item"), /min-width:0/, "a chip can shrink with its cell");
});

test("CheckboxGroup columns adds fixed multi-column classes (2, 3, 4) and omits them by default", () => {
  const four = renderToStaticMarkup(h(CheckboxGroup, { label: "Target regions", columns: 4, value: [], onChange: () => undefined, options: [{ value: "eu", label: "Europe" }] }));
  assert.match(four, /fxp-checkbox-group fxp-checkbox-group--cols-4/);
  const three = renderToStaticMarkup(h(CheckboxGroup, { label: "Struggles", columns: 3, value: [], onChange: () => undefined, options: [{ value: "a", label: "No video" }] }));
  assert.match(three, /fxp-checkbox-group fxp-checkbox-group--cols-3/);
  const auto = renderToStaticMarkup(h(CheckboxGroup, { label: "Regions", value: [], onChange: () => undefined, options: [{ value: "eu", label: "Europe" }] }));
  assert.doesNotMatch(auto, /fxp-checkbox-group--cols-/);
});

test("FormActions divided and aside render a top-bordered split footer row", () => {
  const html = renderToStaticMarkup(h(FormActions, { align: "start", divided: true, submitLabel: "Save registration", aside: h("span", null, "Clear form") }));
  assert.match(html, /^<div class="form-actions form-actions--start form-actions--divided form-actions--split"><div class="form-actions__primary"><button[^>]*type="submit"[^>]*>Save registration<\/button><\/div><div class="form-actions__aside"><span>Clear form<\/span><\/div><\/div>$/);
});

test("CheckboxGroup cards variant renders bordered tiles, legend aside and per-option descriptions", () => {
  const html = renderToStaticMarkup(h(CheckboxGroup, {
    label: "Assigned closers", aside: "One list per closer", variant: "cards", columns: 3, value: ["c1"], onChange: () => undefined,
    options: [
      { value: "c1", label: "Declan", description: "On this list" },
      { value: "c2", label: "Kaz", description: "Moves from Kaz" },
    ],
  }));
  assert.match(html, /fxp-checkbox-group fxp-checkbox-group--cols-3 fxp-checkbox-group--cards/);
  assert.match(html, /<span class="fxp-checkbox-group__legend-row"><span>Assigned closers<\/span><span class="fxp-checkbox-group__aside">One list per closer<\/span><\/span>/);
  assert.match(html, /fxp-checkbox__description">On this list<\/span>/);
  assert.match(html, /fxp-checkbox__description">Moves from Kaz<\/span>/);
  assert.doesNotMatch(html, /fxp-checkbox--compact/, "cards variant uses tile spacing rather than compact inline padding");
});
