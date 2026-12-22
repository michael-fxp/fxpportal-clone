// Issue #705: the pieces of the Onboard Player redesign (SummaryGrid, TextPreview, ActionRow, CardNote, PriceStrip, ordered ChipToggleGroup, and the new props of FormSection, FormGroup,
// ChoiceGroup, CheckboxGroup, SelectionDropdown and Modal). Run with `pnpm test` in this package. No browser: markup, ARIA, handlers and the CSS rules are checked; the layout at each
// width is in the PR's evidence.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as ds from "../src/components";
import * as toneChipBase from "../src/components/tone-chip-base";
import * as toneChip from "../src/components/tone-chip";
import { CheckboxGroup } from "../src/components/checkbox";
import { ChipToggleGroup } from "../src/components/chip-toggle-group";
import { ChoiceGroup } from "../src/components/choice-group";
import { FormGroup, FormSection } from "../src/components/form-section";
import { Modal } from "../src/components/modal";
import { PriceStrip } from "../src/components/price-strip";
import { SelectionDropdown } from "../src/components/selection-dropdown";
import { ActionRow, CardNote, SummaryGrid, TextPreview } from "../src/components/summary-grid";

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const css = read("styles/form-cockpit.css");

test("exported from the package index; the stylesheet is imported once, after the form section styles", () => {
  for (const name of ["SummaryGrid", "TextPreview", "ActionRow", "CardNote", "PriceStrip"]) assert.ok(name in ds, name);
  const index = read("styles/index.css");
  assert.equal(index.match(/@import "\.\/form-cockpit\.css";/g)?.length, 1);
  assert.ok(index.indexOf("form-cockpit.css") > index.indexOf("form-section.css"), "after the form section styles it builds on");
});

test("SummaryGrid: labels over values in a named list; an empty value is a dash; a figure is monospace", () => {
  const html = renderToStaticMarkup(h(SummaryGrid, { "aria-label": "Player details", columns: 3, items: [
    { key: "a", label: "First name", value: "Ana" }, { key: "b", label: "Last name", value: "" }, { key: "c", label: "Date of birth", value: "14 Mar 2007", figure: true },
  ] }));
  assert.match(html, /<dl class="ds-summary-grid__list ds-summary-grid__list--3" aria-label="Player details">/);
  assert.match(html, /<dt>First name<\/dt><dd class="">Ana<\/dd>/);
  assert.match(html, /<dt>Last name<\/dt><dd class=""><span class="ds-summary-grid__empty">\u2014<\/span><\/dd>/);
  assert.match(html, /<dd class="fxp-figure">14 Mar 2007<\/dd>/);
  assert.ok(!html.includes("ds-summary-grid__footer") && !html.includes('role="alert"'));
});

test("SummaryGrid: an error turns the value red and announces its message; the footer sits in the same panel", () => {
  const html = renderToStaticMarkup(h(SummaryGrid, { items: [{ key: "a", label: "Country", value: "", error: "Choose a country." }], footer: h("button", { type: "button" }, "Add player details") }));
  assert.match(html, /<div class="ds-summary-grid__item is-error"><dt>Country<\/dt><dd class="ds-summary-grid__value--error">/);
  assert.match(html, /<p class="ds-summary-grid__error" role="alert">Choose a country\.<\/p>/);
  assert.match(html, /<div class="ds-summary-grid__footer"><button type="button">Add player details<\/button><\/div><\/div>$/);
});

test("TextPreview: a small label over text cut to 2 lines by default, the whole text in the markup and the title; no text shows the placeholder", () => {
  const long = "Written from the goal. ".repeat(30).trim();
  const html = renderToStaticMarkup(h(TextPreview, { label: "Letter opening", text: long }));
  assert.match(html, /<span class="ds-text-preview__label">Letter opening<\/span>/);
  assert.match(html, /style="--preview-lines:2"/);
  assert.ok(html.includes(`title="${long}"`) && html.includes(`>${long}</p>`), "the whole text stays for screen readers and a hover");
  assert.match(renderToStaticMarkup(h(TextPreview, { label: "x", text: "", placeholder: "Choose the move first" })), /Choose the move first/);
  assert.match(renderToStaticMarkup(h(TextPreview, { label: "x", text: "", error: "Write it." })), /ds-text-preview is-error[^]*role="alert">Write it\./);
  assert.match(renderToStaticMarkup(h(TextPreview, { label: "x", text: "y", lines: 3 })), /--preview-lines:3/);
});

test("ActionRow and CardNote", () => {
  assert.equal(renderToStaticMarkup(h(ActionRow, { action: h("button", { type: "button" }, "Edit payer") }, h("span", null, "Player is paying"))),
    '<div class="ds-action-row"><div class="ds-action-row__main"><span>Player is paying</span></div><div class="ds-action-row__action"><button type="button">Edit payer</button></div></div>');
  assert.equal(renderToStaticMarkup(h(CardNote, { label: "Why window 1" }, "Regular games.")), '<div class="ds-card-note"><p class="ds-card-note__text"><strong>Why window 1:</strong> Regular games.</p></div>');
  assert.match(renderToStaticMarkup(h(CardNote, { label: "Why window 2", error: "Choose one." }, "-")), /ds-card-note is-error[^]*role="alert">Choose one\./);
});

test("PriceStrip: the chosen program's price is gold and marked for assistive technology; the extra and the note follow", () => {
  const html = renderToStaticMarkup(h(PriceStrip, { items: [{ key: "one", label: "One Window", price: "€1,600" }, { key: "two", label: "Two Window", price: "€2,500", note: "€1,250/window", chosen: true }],
    extra: "Only €900 more", note: "Based on the Price List by FUTXPERFORM. You cannot edit these prices." }));
  assert.match(html, /role="group" aria-label="Prices"/);
  assert.match(html, /<span class="ds-price-strip__price">€1,600<\/span>/);
  assert.match(html, /<span class="ds-price-strip__price is-chosen" data-chosen="true">€2,500<span class="sr-only"> \(chosen\)<\/span><\/span><span class="ds-price-strip__note-inline"> \(€1,250\/window\)<\/span>/);
  assert.equal(html.match(/is-chosen/g)?.length, 1, "one chosen price");
  assert.match(html, /<span class="ds-price-strip__extra">Only €900 more<\/span>/);
  assert.match(html, /<p class="ds-price-strip__note">Based on the Price List by FUTXPERFORM\. You cannot edit these prices\.<\/p>/);
  const bare = renderToStaticMarkup(h(PriceStrip, { items: [{ key: "one", label: "One Window", price: "€1,600" }] }));
  assert.ok(!bare.includes("ds-price-strip__extra") && !bare.includes("ds-price-strip__note\"") && !bare.includes("is-chosen"));
});

const positions = [{ value: "GK", label: "GK", title: "Goalkeeper" }, { value: "CM", label: "CM", title: "Central Midfielder" }, { value: "LW", label: "LW" }, { value: "RW", label: "RW" }, { value: "ST", label: "ST" }] as const;
type Code = typeof positions[number]["value"];
const chips = (value: Code[], extra: Record<string, unknown> = {}, onChange: (value: Code[]) => void = () => undefined) => h(ChipToggleGroup<Code>, { label: "Positions", options: positions, value, onChange, ordered: true, ...extra });
const pressers = (element: ReturnType<typeof chips>) => (ChipToggleGroup as (props: unknown) => { props: { children: { props: { onClick?: () => void; children?: unknown } }[] } })(element.props).props.children;

test("ChipToggleGroup ordered: each chosen chip carries its place in the order picked, not the options' order", () => {
  const html = renderToStaticMarkup(chips(["ST", "GK"]));
  assert.match(html, /ds-chip-toggles ds-chip-toggles--ordered/);
  assert.match(html, /aria-label="GK \(Goalkeeper\), position 2"[^>]*>GK<span class="ds-chip-toggle__order" aria-hidden="true">2<\/span><span class="sr-only">, position 2<\/span>/);
  assert.match(html, /aria-pressed="true"[^>]*>ST<span class="ds-chip-toggle__order" aria-hidden="true">1<\/span>/);
  assert.equal(html.match(/ds-chip-toggle__order/g)?.length, 2, "a chip that is off has no badge");
});

test("ChipToggleGroup ordered: places gives the number a chip shows, so chips that share a slot show one number; a chip with no entry keeps its index", () => {
  const html = renderToStaticMarkup(chips(["ST", "GK", "CM"], { places: { ST: 1, GK: 2, CM: 2 } }));
  assert.match(html, /aria-pressed="true"[^>]*>ST<span class="ds-chip-toggle__order" aria-hidden="true">1<\/span>/);
  assert.match(html, /aria-label="GK \(Goalkeeper\), position 2"[^>]*>GK<span class="ds-chip-toggle__order" aria-hidden="true">2<\/span>/);
  assert.match(html, />CM<span class="ds-chip-toggle__order" aria-hidden="true">2<\/span><span class="sr-only">, position 2<\/span>/, "CM shares GK's number");
  const partial = renderToStaticMarkup(chips(["ST", "GK", "CM"], { places: { GK: 7 } }));
  assert.match(partial, />ST<span class="ds-chip-toggle__order" aria-hidden="true">1<\/span>/, "no entry: its place in the order picked");
  assert.match(partial, />GK<span class="ds-chip-toggle__order" aria-hidden="true">7<\/span>/);
  assert.match(partial, />CM<span class="ds-chip-toggle__order" aria-hidden="true">3<\/span>/);
  assert.ok(!renderToStaticMarkup(chips(["ST"], { ordered: false, places: { ST: 5 } })).includes("ds-chip-toggle__order"), "places only counts in an ordered group");
});

test("ChipToggleGroup ordered: pressing adds at the end; pressing a chosen chip removes it and the rest renumber; the plain group is unchanged", () => {
  const calls: Code[][] = [];
  const buttons = pressers(chips(["ST", "CM"], {}, value => calls.push(value)));
  buttons[0].props.onClick?.(); // GK on: after the others, in pick order
  buttons[4].props.onClick?.(); // ST off: CM becomes 1
  assert.deepEqual(calls, [["ST", "CM", "GK"], ["CM"]]);
  assert.match(renderToStaticMarkup(chips(["CM"])), />CM<span class="ds-chip-toggle__order" aria-hidden="true">1</, "renumbered");
  const plain = renderToStaticMarkup(h(ChipToggleGroup<Code>, { label: "Positions", options: positions, value: ["ST", "GK"], onChange: () => undefined }));
  assert.ok(!plain.includes("ds-chip-toggle__order") && !plain.includes("--ordered"));
});

test("ChipToggleGroup disabledReasons: a chip that is off and has a reason is disabled, wrapped in a tooltip, and the reason is in its text; a chosen chip stays pressable", () => {
  const html = renderToStaticMarkup(chips(["CM"], { disabledReasons: { GK: "A goalkeeper plays in goal only.", CM: "ignored: it is on" } }));
  assert.match(html, /<span class="ds-tooltip-wrap"><button type="button" class="ds-chip-toggle" aria-pressed="false" disabled="">GK<span class="sr-only">, not available: A goalkeeper plays in goal only\.<\/span><\/button><\/span>/);
  assert.match(html, /aria-pressed="true"[^>]*>CM</);
  assert.doesNotMatch(html, /aria-pressed="true"[^>]*disabled/);
  assert.equal(html.match(/ds-tooltip-wrap/g)?.length, 1);
});

test("ChipToggleGroup invalid: only the first chip carries aria-invalid, so a failed save can focus the group", () => {
  const html = renderToStaticMarkup(chips([], { invalid: true }));
  assert.equal(html.match(/aria-invalid="true"/g)?.length, 1);
  assert.match(html, /aria-invalid="true"[^>]*>GK</);
  assert.ok(!renderToStaticMarkup(chips([])).includes("aria-invalid"));
});

test("FormSection: an action button beside the title and an error count chip that announces itself; plural and none", () => {
  const html = (errorCount: number) => renderToStaticMarkup(h(FormSection, { id: "player", title: "Player", card: true, action: h("button", { type: "button" }, "Edit"), errorCount }, h("p", null, "x")));
  assert.match(html(0), /<div class="form-section__action"><button type="button">Edit<\/button><\/div>/);
  assert.ok(!html(0).includes("form-section__errors"));
  assert.match(html(1), /form-section__errors" role="status"><span class="ds-tone-chip ds-tone-chip--danger ds-tone-chip--mono">1 error<\/span>/);
  assert.match(html(3), /3 errors/);
  assert.match(renderToStaticMarkup(h(FormSection, { id: "p", title: "Player", errorCount: 2 }, h("p", null, "x"))), /form-section--card|form-section__title-row/, "an error count alone makes the heading rich");
});

test("FormGroup: card is a panel of its own and accent gives it a gold edge", () => {
  assert.match(renderToStaticMarkup(h(FormGroup, { title: "Window 2", card: true, tone: "accent" }, h("p", null, "x"))), /class="form-group form-group--card form-group--accent"/);
  assert.match(renderToStaticMarkup(h(FormGroup, { title: "Window 1", card: true }, h("p", null, "x"))), /class="form-group form-group--card"/);
  assert.match(renderToStaticMarkup(h(FormGroup, { title: "Plain" }, h("p", null, "x"))), /class="form-group"/);
});

const levels = [{ value: "1", label: "Jan 2027" }, { value: "2", label: "Amateur", disabled: true, struck: true }, { value: "3", label: "Pro" }];
test("ChoiceGroup: aside sits at the end of the legend row; fill shares the row; struck marks a disabled option; tiles and list are their own variants", () => {
  const html = renderToStaticMarkup(h(ChoiceGroup, { label: "Window 2 level", name: "level", options: levels, value: "3", variant: "segmented", fill: true, aside: "Must be higher than window 1" }));
  assert.match(html, /class="choice-field choice-field--segmented choice-field--fill"/);
  assert.match(html, /<legend id="[^"]+-legend"><span class="choice-field__legend-row"><span>Window 2 level<\/span><span class="choice-field__aside">Must be higher than window 1<\/span><\/span><\/legend>/);
  assert.match(html, /<div class="choice-item choice-item--struck"><button[^>]*disabled=""[^>]*>[^]*?Amateur/);
  assert.equal(html.match(/choice-item--struck/g)?.length, 1);
  assert.match(renderToStaticMarkup(h(ChoiceGroup, { label: "Level", name: "l", options: levels, variant: "tiles" })), /class="choice-field choice-field--tiles"/);
  assert.match(renderToStaticMarkup(h(ChoiceGroup, { label: "Move", name: "m", options: levels, variant: "list" })), /class="choice-field choice-field--list"/);
  const plain = renderToStaticMarkup(h(ChoiceGroup, { label: "Level", name: "l", options: levels.map(({ value, label }) => ({ value, label })) }));
  assert.ok(!plain.includes("legend-row") && !plain.includes("--fill") && !plain.includes("--struck"), "no change without the new props");
});

test("ChoiceGroup: source puts the \"from application\" tag after the legend label, with or without an aside, and a hidden label has none", () => {
  const tag = '<span class="ds-tone-chip ds-tone-chip--info ds-source-tag">from application</span>';
  const plain = renderToStaticMarkup(h(ChoiceGroup, { label: "Current level", name: "l", required: true, variant: "tiles", options: levels, source: "from application" }));
  assert.ok(plain.includes(`<legend id=`) && plain.includes(`Current level (required)${tag}</legend>`), "the tag follows the label and the required mark");
  const aside = renderToStaticMarkup(h(ChoiceGroup, { label: "The move", name: "m", variant: "list", options: levels, aside: "Step 1", source: "from application" }));
  assert.ok(aside.includes(`<span>The move${tag}</span><span class="choice-field__aside">Step 1</span>`), "the tag stays with the label, not the aside");
  assert.ok(!renderToStaticMarkup(h(ChoiceGroup, { label: "Level", name: "l", options: levels })).includes("ds-source-tag"), "no tag without source");
  assert.ok(!renderToStaticMarkup(h(ChoiceGroup, { label: "Level", name: "l", options: levels, labelHidden: true, source: "from application" })).includes("ds-source-tag"), "a hidden label shows no tag");
});

test("CheckboxGroup tiles: one column or more, an aside in the legend row, and the options that cannot be ticked are disabled", () => {
  const options = [{ value: "a", label: "Get signed" }, { value: "b", label: "Play abroad" }, { value: "c", label: "Other" }];
  const html = renderToStaticMarkup(h(CheckboxGroup, { label: "What it's for", name: "p", options, value: ["a", "b"], onChange: () => undefined, variant: "tiles", columns: 1, aside: "2 / 2 selected", disabledValues: ["c"] }));
  assert.match(html, /class="choice-field fxp-checkbox-group fxp-checkbox-group--cols-1 fxp-checkbox-group--tiles"/);
  assert.match(html, /<span class="fxp-checkbox-group__legend-row"><span>What it&#x27;s for<\/span><span class="fxp-checkbox-group__aside">2 \/ 2 selected<\/span><\/span>/);
  assert.match(html, /value="c"[^>]*disabled=""|disabled=""[^>]*value="c"/);
  assert.equal(html.match(/checked=""/g)?.length, 2);
  assert.ok(!/fxp-checkbox--compact/.test(html), "tiles are not the compact tick");
  assert.match(renderToStaticMarkup(h(CheckboxGroup, { label: "x", options, value: [], onChange: () => undefined })), /fxp-checkbox--compact/);
});

test("SelectionDropdown: labelAside at the end of the label row, optionTags after an option's label in the multiple menu", () => {
  const options = [{ value: "IT", label: "Italy" }, { value: "US", label: "United States" }];
  const html = renderToStaticMarkup(h(SelectionDropdown, { label: "Passports", options, multiple: true, maxSelections: 5, value: ["IT"], onChange: () => undefined, labelAside: "1 / 5 max", optionTags: { IT: "EU" } }));
  assert.match(html, /<div class="fxp-selection__head"><label[^>]*>Passports<\/label><span class="fxp-selection__aside">1 \/ 5 max<\/span><\/div>/);
  assert.ok(!renderToStaticMarkup(h(SelectionDropdown, { label: "Passports", options, multiple: true, value: [], onChange: () => undefined })).includes("fxp-selection__head"));
  assert.match(css, /\.fxp-selection__tag/);
});

test("Modal fullOnNarrow: the panel is full screen on a phone", () => {
  const html = (fullOnNarrow: boolean) => renderToStaticMarkup(h(Modal, { open: true, onClose: () => undefined, title: "Edit player details", fullOnNarrow }, h("p", null, "x")));
  assert.match(html(true), /modal--narrow-full/);
  assert.doesNotMatch(html(false), /modal--narrow-full/);
  assert.match(css, /\.modal--narrow-full\{[^}]*(width|inset|height):/);
});

test("Modal fullOnNarrow: the footer is never pushed below the screen (dynamic viewport height, flush sticky footer, home-indicator inset) and is opaque", () => {
  const rules = css.slice(css.indexOf("Modal that fills the screen on a phone"));
  const modal = rules.match(/\.modal\.modal--narrow-full\{[^}]*\}/)?.[0] ?? "", panel = rules.match(/\.modal--narrow-full>\.modal__panel\{[^}]*\}/)?.[0] ?? "", footer = rules.match(/\.modal--narrow-full \.modal__footer\{[^}]*\}/)?.[0] ?? "";
  assert.match(modal, /height:100dvh/); assert.match(modal, /max-height:100dvh/);
  assert.doesNotMatch(modal, /100svh/, "svh is the smallest viewport; dvh follows the address bar");
  assert.match(panel, /padding:var\(--space-4\) var\(--space-4\) 0(;|\})/, "no panel padding under the footer");
  assert.match(footer, /position:sticky/); assert.match(footer, /bottom:0(;|\})/); assert.match(footer, /env\(safe-area-inset-bottom/); assert.match(footer, /background:var\(--surface\)/);
  assert.doesNotMatch(footer, /bottom:calc\(/, "the old negative bottom offset pushed the footer past the edge");
});

test("the stylesheet: ds-allow-hardcode only around the whole file, the gold uses tokens, the preview clamps to its line variable, the tiles and the order badge exist", () => {
  assert.equal(css.match(/ds-allow-hardcode:start/g)?.length, 1);
  assert.match(css, /ds-allow-hardcode:start[^]*ds-allow-hardcode:end \*\/\s*$/, "one allowed block to the end, as the other DS stylesheets that hold measurements");
  assert.match(css, /\.ds-text-preview__text\{[^}]*-webkit-line-clamp:var\(--preview-lines/);
  assert.match(css, /\.ds-chip-toggle__order\{/);
  assert.match(css, /\.choice-field--tiles/); assert.match(css, /\.choice-field--list/); assert.match(css, /\.fxp-checkbox-group--tiles/);
  assert.match(css, /\.choice-item--struck/); assert.match(css, /text-decoration:line-through/);
  assert.match(css, /\.ds-price-strip__price\.is-chosen[^{]*\{[^}]*var\(--gold-text\)/);
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ""), /#[0-9a-f]{3,8}\b|rgba?\(/i, "colours come from tokens");
});

test("FormSection draws its error chip from tone-chip-base, not tone-chip: tone-chip holds the Popover, which the (auth) pages (FormActions) must not load (bundle budget)", () => {
  const section = readFileSync(new URL("../src/components/form-section.tsx", import.meta.url), "utf8");
  assert.match(section, /from "\.\/tone-chip-base"/);
  assert.doesNotMatch(section, /from "\.\/tone-chip"/);
  assert.doesNotMatch(readFileSync(new URL("../src/components/tone-chip-base.tsx", import.meta.url), "utf8"), /^import .*(popover|tone-chip"|\/ui\/)/im, "tone-chip-base imports only React and utils");
  assert.equal(toneChip.ToneChip, toneChipBase.ToneChip, "tone-chip still exports the same ToneChip");
  assert.equal(ds.ToneChip, toneChipBase.ToneChip, "and so does the package");
});
