// Tests for ThemeSelector segmented radiogroup variant and arrow-key roving tabindex navigation.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ThemeProvider } from "../src/components/theme";
import { ThemeSelector, themeRadioTarget } from "../src/components/theme-selector";

Object.assign(globalThis, { React });

test("ThemeSelector segmented renders a radiogroup with Light, Dark, System radios and roving tabindex", () => {
  const darkHtml = renderToStaticMarkup(
    h(ThemeProvider, { initialPreference: "dark" }, h(ThemeSelector, { variant: "segmented", labelledBy: "heading-appearance" })),
  );
  assert.match(darkHtml, /role="radiogroup"/);
  assert.match(darkHtml, /aria-labelledby="heading-appearance"/);
  assert.doesNotMatch(darkHtml, /aria-label="Color theme"/, "uses labelledBy when provided");
  assert.match(darkHtml, /role="radio"[^>]*aria-checked="false"[^>]*tabindex="-1"[^>]*data-theme-option="light"[^>]*>Light<\/button>/);
  assert.match(darkHtml, /role="radio"[^>]*aria-checked="true"[^>]*tabindex="0"[^>]*data-theme-option="dark"[^>]*>Dark<\/button>/);
  assert.match(darkHtml, /role="radio"[^>]*aria-checked="false"[^>]*tabindex="-1"[^>]*data-theme-option="system"[^>]*>System<\/button>/);

  const systemHtml = renderToStaticMarkup(
    h(ThemeProvider, { initialPreference: "system" }, h(ThemeSelector, { variant: "segmented" })),
  );
  assert.match(systemHtml, /aria-label="Color theme"/);
  assert.match(systemHtml, /aria-checked="true"[^>]*tabindex="0"[^>]*data-theme-option="system"/);
  assert.equal(systemHtml.match(/tabindex="0"/g)?.length, 1, "only one active radio is in the tab order");
  assert.equal(systemHtml.match(/tabindex="-1"/g)?.length, 2, "inactive radios have tabindex -1");
});

test("themeRadioTarget handles ArrowRight, ArrowDown, ArrowLeft, ArrowUp, Home and End with wrapping", () => {
  assert.equal(themeRadioTarget(0, "ArrowRight", 3), 1);
  assert.equal(themeRadioTarget(2, "ArrowRight", 3), 0);
  assert.equal(themeRadioTarget(1, "ArrowDown", 3), 2);
  assert.equal(themeRadioTarget(0, "ArrowLeft", 3), 2);
  assert.equal(themeRadioTarget(0, "ArrowUp", 3), 2);
  assert.equal(themeRadioTarget(2, "Home", 3), 0);
  assert.equal(themeRadioTarget(0, "End", 3), 2);
  assert.equal(themeRadioTarget(1, "Tab", 3), -1);
  assert.equal(themeRadioTarget(0, "ArrowRight", 0), -1);
});

test("ThemeSelector segmented styles use semantic tokens only and dark theme has an active surface rule", () => {
  const controls = readFileSync(new URL("../src/styles/controls.css", import.meta.url), "utf8");
  const theme = readFileSync(new URL("../src/styles/theme.css", import.meta.url), "utf8");
  const block = controls.slice(controls.indexOf(".ds-theme-radio{"));
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, "no hardcoded hex in segmented theme selector");
  assert.match(block, /border-radius:999px/);
  assert.match(theme, /\[data-theme=dark\] \.ds-theme-radio__option\[aria-checked=true\]\{background:var\(--menu-surface\)/);
});
