import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { resolveTheme, themePreference, THEME_INIT_SCRIPT } from "../../shared/design-system/src/components/theme-preference";

test("theme preferences accept explicit modes and default to System", () => {
  assert.equal(themePreference("dark"), "dark"); assert.equal(themePreference("light"), "light"); assert.equal(themePreference("system"), "system");
  for (const value of [undefined, null, "", "invalid", "<script>"]) assert.equal(themePreference(value), "dark", "no saved choice is dark");
  assert.equal(resolveTheme("system", true), "dark"); assert.equal(resolveTheme("system", false), "light");
  assert.equal(resolveTheme("light", true), "light"); assert.equal(resolveTheme("dark", false), "dark");
});
test("head bootstrap resolves System before paint and respects saved explicit preferences", () => {
  for (const preference of ["light", "dark", "system"] as const) for (const matches of [false, true]) {
    const root = { dataset: { themePreference: preference, theme: "light" } };
    runInNewContext(THEME_INIT_SCRIPT, { document: { documentElement: root }, window: { matchMedia: () => ({ matches }) } });
    assert.equal(root.dataset.theme, resolveTheme(preference, matches));
  }
  const root = { dataset: { themePreference: "system", theme: "dark" } };
  runInNewContext(THEME_INIT_SCRIPT, { document: { documentElement: root }, window: {} });
  assert.equal(root.dataset.theme, "light", "unsupported system detection has a readable fallback");
});
