// Issue #277: ListPicker, PositionPicker and CountryPicker pick from a fixed list; unrecognised answers and a soft warning show under the field.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CountryPicker, ListPicker, PositionPicker } from "../src/components/list-picker";

const options = [{ value: "GK", label: "Goalkeeper (GK)", group: "Goalkeeper" }, { value: "CB", label: "Centre Back (CB)", group: "Defense" }, { value: "ST", label: "Striker (ST)", group: "Attack" }];

test("only list values are kept: the chips and the hidden inputs carry known codes, an unknown value is dropped", () => {
  const html = renderToStaticMarkup(createElement(ListPicker, { label: "Positions", name: "positions", options, value: ["CB", "Winger", "ST"], onChange: () => {} }));
  assert.match(html, /<input type="hidden" name="positions" value="CB"\/>/);
  assert.match(html, /<input type="hidden" name="positions" value="ST"\/>/);
  assert.doesNotMatch(html, /value="Winger"/);
  assert.match(html, /Remove Centre Back \(CB\)/);
});

test("unrecognised answers show as a warning under the field, asking to pick from the list", () => {
  const html = renderToStaticMarkup(createElement(PositionPicker, { options, value: ["CB"], unrecognised: ["Winger", "Sweeper"], onChange: () => {} }));
  assert.match(html, /Unrecognised: pick from the list/);
  assert.match(html, /Not on the list: Winger, Sweeper\./);
  assert.match(html, /fxp-alert--warning/);
});

test("the clash warning is a warning, not an error, under its own title; nothing shows without it", () => {
  const warned = renderToStaticMarkup(createElement(PositionPicker, { options, value: ["GK", "ST"], warning: "A goalkeeper is rarely also an outfield player.", onChange: () => {} }));
  assert.match(warned, /Check these positions/);
  assert.match(warned, /A goalkeeper is rarely also an outfield player\./);
  assert.doesNotMatch(warned, /fxp-alert--error|role="alert"/);
  const clean = renderToStaticMarkup(createElement(PositionPicker, { options, value: ["CB"], onChange: () => {} }));
  assert.doesNotMatch(clean, /fxp-alert/);
});

test("CountryPicker defaults to Passports, up to 5", () => {
  const html = renderToStaticMarkup(createElement(CountryPicker, { options: [{ value: "IT", label: "Italy" }], value: ["IT"], onChange: () => {} }));
  assert.match(html, /Passports/);
  assert.match(html, /Choose up to 5 options\./);
});

test("the menu renders group headings and a search box (source contract)", () => {
  const source = fs.readFileSync(new URL("../src/components/selection-dropdown.tsx", import.meta.url), "utf8");
  assert.match(source, /className="fxp-selection__group"/);
  assert.match(source, /className="fxp-selection__search"/);
  const css = fs.readFileSync(new URL("../src/styles/onboarding.css", import.meta.url), "utf8");
  assert.match(css, /\.fxp-selection__group\{/);
  assert.match(css, /\.fxp-selection__search\{/);
});
