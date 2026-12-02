// Issue #360: the picker shows the caller's rules: blocked options greyed out with their reason (aria-disabled), Primary / Secondary tags on the chips, and a slot count
// that is not one per value (LW and RW share one slot).
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PositionPicker } from "../src/components/list-picker";

const options = ["CM", "RW", "LW", "CAM", "ST", "RB"].map(value => ({ value, label: `${value} name (${value})`, group: "All" }));

test("the chips carry the caller's tags in order: Primary first, then Secondary", () => {
  const html = renderToStaticMarkup(createElement(PositionPicker, { options, value: ["ST", "CAM"], chipTags: ["Primary", "Secondary"], onChange: () => {} }));
  assert.match(html, /<span class="fxp-selection__chip-tag">Primary<\/span><span>ST name \(ST\)<\/span>/);
  assert.match(html, /<span class="fxp-selection__chip-tag">Secondary<\/span><span>CAM name \(CAM\)<\/span>/);
  const plain = renderToStaticMarkup(createElement(PositionPicker, { options, value: ["ST"], onChange: () => {} }));
  assert.doesNotMatch(plain, /fxp-selection__chip-tag/, "no tags unless the caller gives them");
});

test("with a slot count the caller owns the limit: 4 values in 3 slots are all kept, and the count is the caller's", () => {
  const html = renderToStaticMarkup(createElement(PositionPicker, { name: "positions", options, value: ["CM", "RW", "LW", "CAM"], selectionCount: 3, max: 3, onChange: () => {} }));
  for (const code of ["CM", "RW", "LW", "CAM"]) assert.match(html, new RegExp(`<input type="hidden" name="positions" value="${code}"/>`), code);
  const capped = renderToStaticMarkup(createElement(PositionPicker, { name: "positions", options, value: ["CM", "RW", "LW", "CAM"], max: 3, onChange: () => {} }));
  assert.doesNotMatch(capped, /value="CAM"/, "without a slot count the limit is one per value, as before");
});

test("a blocked option is aria-disabled with its reason under the label, never for a chosen value, and a click on it changes nothing (source contract)", () => {
  const source = fs.readFileSync(new URL("../src/components/selection-dropdown.tsx", import.meta.url), "utf8");
  assert.match(source, /const reason = checked \? "" : disabledReasons\[item\.value\] \?\? "";/);
  assert.match(source, /description=\{reason \|\| undefined\}/);
  assert.match(source, /aria-disabled=\{reason \? true : undefined\}/);
  assert.match(source, /reason && "is-blocked"/);
  assert.match(source, /if \(!reason\) commit\(/);
  assert.match(source, /selectionCount === undefined && atLimit && !checked/);
});

test("the blocked and tag styles live in their own file, imported by the stylesheet", () => {
  const css = fs.readFileSync(new URL("../src/styles/selection-rules.css", import.meta.url), "utf8");
  assert.match(css, /\.fxp-selection__menu>\.fxp-selection__option\.is-blocked\{cursor:not-allowed\}/);
  assert.match(css, /\.fxp-selection__chip-tag\{flex:none;white-space:nowrap;/, "the tag never wraps mid-word in a narrow picker (QA, PR #378)");
  assert.match(fs.readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/selection-rules\.css";/);
  const chips = fs.readFileSync(new URL("../src/styles/onboarding.css", import.meta.url), "utf8");
  assert.match(chips, /\.fxp-selection__chip\{display:inline-flex;flex-wrap:wrap;/, "a narrow chip moves its tag to its own line");
  assert.match(chips, /\.fxp-selection__chip>span\{min-width:0;overflow-wrap:break-word\}/, "a chip label never splits a word to make room for its tag (QA, PR #378)");
});
