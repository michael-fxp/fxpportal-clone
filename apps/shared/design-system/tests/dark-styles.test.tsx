// Plan 0062: the shared styles read as plain CSS (no browser here). The Assigned role label uses theme tokens, the dark choice pills are explicit, and light mode keeps its rules.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/styles");
const read = (file: string) => fs.readFileSync(path.join(dir, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** Every top-level rule as [selector, body]. */
const rules = (css: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => [match[1].trim(), match[2]] as const);
const rulesFor = (file: string, selector: string) => rules(read(file)).filter(([sel]) => sel.split(",").some(part => part.trim() === selector));

test(".fxp-label takes its color from a theme token, not a fixed hex", () => {
  const found = rulesFor("admin.css", ".fxp-label");
  assert.equal(found.length, 1);
  assert.match(found[0][1], /(^|;)color:var\(--text-secondary\)/);
  assert.doesNotMatch(found[0][1], /#[0-9a-fA-F]{3,8}\b/);
  assert.equal(rules(read("theme.css")).filter(([sel]) => sel.includes(".fxp-label")).length, 0, "no per-theme override is needed");
});

test("theme.css has dark rules for the choice pills: a visible border, a distinct selected fill, hover", () => {
  const css = read("theme.css");
  const dark = (suffix: string) => rules(css).find(([sel]) => sel === `[data-theme=dark] .choice-item${suffix}`);
  const base = dark(""), hover = dark(":hover"), selected = dark(":has(>.choice-option[data-state=checked])");
  assert.ok(base && hover && selected, "base, hover and selected dark rules exist");
  assert.match(base[1], /border-color:var\(--muted\)/);
  assert.match(selected[1], /background:var\(--gold-selected\)/);
  assert.match(selected[1], /border-color:var\(--accent\)/);
  assert.match(selected[1], /color:var\(--gold-text\)/);
  assert.notEqual(selected[1].match(/background:([^;]+)/)?.[1], base[1].match(/background:([^;]+)/)?.[1]);
  assert.match(hover[1], /border-color:/);
  assert.match(css, /:root\[data-theme=dark\]\{[^}]*--gold-selected:#[0-9a-fA-F]{6}/);
});

test("every .choice-item rule in theme.css is dark only, so light mode and the onboarding form keep onboarding.css", () => {
  const items = rules(read("theme.css")).filter(([sel]) => sel.includes(".choice-item"));
  assert.ok(items.length >= 3);
  for (const [selector] of items) assert.match(selector, /^\[data-theme=dark\]/);
});

test("the light choice pill rules are unchanged", () => {
  const onboarding = read("onboarding.css");
  assert.match(onboarding, /\.choice-item\{background:#fff;border-color:#cbd5e4;color:var\(--ink\)\}/);
  assert.match(onboarding, /\.choice-item:has\(>\.choice-option\[data-state=checked\]\)\{background:#fff4d9;border-color:#cda249;color:#31250e\}/);
});

test("the audited fixed light colors each have a dark rule that uses tokens", () => {
  const dark = rules(read("theme.css")).filter(([sel]) => sel.startsWith("[data-theme=dark]"));
  for (const selector of [".fxp-badge--muted", ".ds-table-actions a", ".ds-table-avatar", ".ds-switch:not([aria-checked=true])", ".ds-range__track", ".wizard-track", ".search-field__empty", ".welcome-unavailable", ".fxp-empty", "button:focus-visible"]) {
    const found = dark.find(([sel]) => sel === `[data-theme=dark] ${selector}`);
    assert.ok(found, `${selector} has a dark rule`);
    assert.doesNotMatch(found[1], /#[0-9a-fA-F]{3,8}\b/, `${selector} uses tokens, not hex`);
  }
});

test("no dark rule paints the .choice-option label: it sits inside the rounded pill and a square background would cover the pill's corners and selected fill", () => {
  const painted = rules(read("theme.css")).filter(([sel, body]) => sel.split(",").some(part => /\.choice-option\b/.test(part.replace(/:has\([^)]*\)/g, ""))) && /background/.test(body));
  assert.deepEqual(painted, []);
});

test("the dark neutrals are pure greys that start from the #131313 page color, with no blue cast", () => {
  const block = /:root\[data-theme=dark\]\{([^}]*)\}/.exec(read("theme.css"))?.[1] ?? "";
  const token = (name: string) => new RegExp(`--${name}:(#[0-9a-fA-F]{6})`).exec(block)?.[1];
  assert.equal(token("canvas"), "#131313");
  assert.equal(token("sidebar"), "#0f0f0f");
  for (const name of ["canvas", "surface", "surface-subtle", "ink", "text-secondary", "muted", "line", "sidebar", "sidebar-active", "sidebar-line", "menu-surface", "menu-hover", "control-off"]) {
    const value = token(name);
    assert.ok(value, `${name} is set`);
    assert.equal(value.slice(1, 3), value.slice(3, 5), `${name} ${value}`);
    assert.equal(value.slice(3, 5), value.slice(5, 7), `${name} ${value}`);
  }
});

test("cards with the page color and bordered fields keep a themed edge in dark mode", () => {
  assert.match(rules(read("theme.css")).find(([sel]) => sel === "[data-theme=dark] .form-card.users-table-card")?.[1] ?? "", /border:1px solid var\(--line\)/);
  for (const selector of ["[data-theme=dark] .field", "[data-theme=dark] .compound"]) {
    assert.match(rules(read("theme.css")).find(([sel]) => sel === selector)?.[1] ?? "", /border-color:var\(--line\)/, selector);
  }
});

test("a keyboard-focused action row has a dark theme background from a token, like hover and selected (plan 0101)", () => {
  const focus = ".ds-record-table tbody tr.ds-table-row--action:focus-visible td";
  const dark = rules(read("theme.css")).find(([sel]) => sel.startsWith("[data-theme=dark]") && sel.includes(focus));
  assert.ok(dark, "dark rule for the focused row exists");
  assert.match(dark[1], /background:var\(--surface-subtle\)/);
});
