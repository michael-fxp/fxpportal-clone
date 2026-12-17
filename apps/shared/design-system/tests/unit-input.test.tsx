// Issue #622: UnitInput, a number with a unit toggle. Run with `pnpm test` in this package. No browser: the markup, the names and the typed-text cleaning are checked.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as ds from "../src/components";
import { FormField } from "../src/components/field";
import { UnitInput, cleanNumber } from "../src/components/unit-input";

const noop = () => undefined;
const height = (extra: object = {}) => h(UnitInput, {
  label: "Height", unit: "cm", onUnitChange: noop, units: [{ value: "cm", label: "cm" }, { value: "ftin", label: "ft / in" }],
  parts: [{ label: "centimetres", value: "182", onChange: noop, suffix: "cm", placeholder: "182" }], ...extra,
});

test("exported from the package index, and the stylesheet is imported", () => {
  assert.ok("UnitInput" in ds);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/unit-input\.css";/);
});

test("one box in centimetres: named with the group's label, the unit after it, and a toggle of both units with the chosen one on", () => {
  const html = renderToStaticMarkup(height());
  assert.match(html, /^<div class="ds-unit-input" role="group" aria-label="Height">/);
  assert.match(html, /<input class="ds-unit-input__input" type="text" inputMode="decimal"[^>]*aria-label="Height, centimetres"[^>]*value="182"/);
  assert.match(html, /<span class="ds-unit-input__suffix" aria-hidden="true">cm<\/span>/);
  assert.match(html, /aria-label="Height unit"/);
  assert.match(html, /data-state="on"[^>]*>cm<\/button>/); assert.match(html, /data-state="off"[^>]*>ft \/ in<\/button>/);
});

test("feet and inches: two boxes, only the first takes the field's id", () => {
  const html = renderToStaticMarkup(height({ unit: "ftin", parts: [
    { label: "feet", value: "6", onChange: noop, suffix: "ft" }, { label: "inches", value: "0", onChange: noop, suffix: "in" },
  ] }));
  assert.equal(html.match(/<input /g)?.length, 2);
  assert.match(html, /aria-label="Height, feet"/); assert.match(html, /aria-label="Height, inches"/);
  const field = renderToStaticMarkup(h(FormField, { label: "Height", required: true, error: "Enter your height." }, height({ unit: "ftin", parts: [
    { label: "feet", value: "", onChange: noop, suffix: "ft" }, { label: "inches", value: "", onChange: noop, suffix: "in" },
  ] })));
  const id = field.match(/<label[^>]*for="([^"]+)"/)![1];
  assert.equal(field.match(new RegExp(`<input[^>]*id="${id}"`, "g"))?.length, 1, "the label points at the first box");
  assert.match(field, /aria-invalid="true"/); assert.match(field, /role="alert">Enter your height\.</, "the error sits under the control");
});

test("disabled disables the boxes and the toggle", () => {
  const html = renderToStaticMarkup(height({ disabled: true }));
  assert.match(html, /<input[^>]*disabled/); assert.match(html, /<button[^>]*disabled/);
});

test("cleanNumber keeps digits and one decimal place: letters and signs are dropped, a comma is a decimal point", () => {
  assert.equal(cleanNumber("18a2"), "182"); assert.equal(cleanNumber("-76"), "76"); assert.equal(cleanNumber("76,55"), "76.5"); assert.equal(cleanNumber("76.5.5"), "76.5"); assert.equal(cleanNumber(""), "");
});
