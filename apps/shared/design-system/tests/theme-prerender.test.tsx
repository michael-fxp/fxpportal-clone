// Issue #660 (slice 6): THEME_INIT_SCRIPT picks the theme from the cookie in the browser, so the server markup carries no theme and a page can be prerendered;
// ThemeProvider with no server-read preference renders one markup for everyone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ThemeProvider, ThemeToggle } from "../src/components/theme";
import { ThemeSelector } from "../src/components/theme-selector";
import { THEME_COOKIE, THEME_INIT_SCRIPT, themePreference } from "../src/components/theme-preference";
import type { ThemePreference } from "../src/components/theme-preference";

Object.assign(globalThis, { React });

/** Runs the script against a stand-in `<html>` with this cookie string and system setting; returns the root's dataset. */
function run(cookie: string, systemDark = false) {
  const dataset: Record<string, string> = {};
  runInNewContext(THEME_INIT_SCRIPT, { document: { cookie, documentElement: { dataset } }, window: { matchMedia: (query: string) => ({ matches: systemDark && query === "(prefers-color-scheme: dark)" }) } });
  return dataset;
}

test("THEME_INIT_SCRIPT sets the preference and the theme from the fxp_theme cookie, with themePreference's rule", () => {
  assert.equal(THEME_COOKIE, "fxp_theme");
  assert.deepEqual(run(""), { themePreference: "dark", theme: "dark" }, "no cookie is dark");
  assert.deepEqual(run("fxp_theme=light"), { themePreference: "light", theme: "light" });
  assert.deepEqual(run("fxp_theme=dark"), { themePreference: "dark", theme: "dark" });
  assert.deepEqual(run("a=1; fxp_theme=light; b=2"), { themePreference: "light", theme: "light" }, "found among other cookies");
  assert.deepEqual(run("fxp_theme=system", true), { themePreference: "system", theme: "dark" });
  assert.deepEqual(run("fxp_theme=system", false), { themePreference: "system", theme: "light" });
  for (const cookie of ["fxp_theme=blue", "xfxp_theme=light", "fxp_themes=light", "other=fxp_theme=light"]) assert.equal(run(cookie).themePreference, "dark", cookie);
  for (const value of ["light", "dark", "system", "blue", ""]) assert.equal(run(`fxp_theme=${value}`).themePreference, themePreference(value), `same rule as the server for "${value}"`);
});

test("THEME_INIT_SCRIPT falls back to light when the browser throws", () => {
  const dataset: Record<string, string> = {};
  runInNewContext(THEME_INIT_SCRIPT, { document: { get cookie(): string { throw new Error("blocked"); }, documentElement: { dataset } }, window: {} });
  assert.equal(dataset.theme, "light");
});

test("ThemeProvider with no preference (a prerendered page) renders the controls as Dark, the same markup for every visitor", () => {
  const markup = (preference?: ThemePreference) => renderToStaticMarkup(h(ThemeProvider, preference ? { initialPreference: preference } : {}, h(ThemeSelector, { variant: "segmented" }), h(ThemeToggle)));
  assert.equal(markup(), markup("dark"));
  assert.match(markup(), /aria-checked="true"[^>]*data-theme-option="dark"/);
  assert.match(markup(), /aria-pressed="true"/);
  assert.match(markup("light"), /aria-checked="true"[^>]*data-theme-option="light"/, "a server-read preference still renders as itself");
});
