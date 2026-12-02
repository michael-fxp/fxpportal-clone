// The segmented control shares the JoinedButtonGroup box and checks only the chosen option (a Radix ToggleGroup: a radio group).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SegmentedControl } from "../src/components/controls";

const options = [{ value: "a", label: "Option 1" }, { value: "b", label: "Option 2" }, { value: "c", label: "Option 3" }] as const;
const render = (value: "a" | "b" | "c" | "", disabled = false) => renderToStaticMarkup(createElement(SegmentedControl<"a" | "b" | "c">, { label: "Choice", options, value, disabled, onChange: () => undefined }));

test("it uses the joined group styles and checks only the chosen option", () => {
  const html = render("b");
  assert.match(html, /^<div [^>]*role="radiogroup" class="fxp-joined-group ds-segmented" aria-label="Choice"/);
  assert.equal(html.match(/aria-checked="true"/g)?.length, 1);
  assert.match(html, /aria-checked="true"[^>]*>Option 2</);
});

test("size sm adds the 32px class (the height of a small button); the default has none", () => {
  const html = renderToStaticMarkup(createElement(SegmentedControl<"a" | "b" | "c">, { label: "Choice", options, value: "a", size: "sm", onChange: () => undefined }));
  assert.match(html, /class="fxp-joined-group ds-segmented ds-segmented--sm"/);
  assert.doesNotMatch(render("a"), /ds-segmented--sm/);
});

test("nothing is checked when nothing is chosen", () => {
  assert.doesNotMatch(render(""), /aria-checked="true"/);
});

test("a disabled control keeps its choice and disables every option", () => {
  const html = render("a", true);
  assert.match(html, /aria-checked="true"[^>]*>Option 1</);
  assert.equal(html.match(/<button[^>]* disabled=""/g)?.length, options.length);
});

test("the switch's status region stays in the DOM and only its text changes", async () => {
  const { Switch } = await import("../src/components/controls");
  const render = (status?: string) => renderToStaticMarkup(createElement(Switch, { checked: true, label: "Play a sound", onChange: () => undefined, status }));
  assert.doesNotMatch(render(), /role="status"/);
  assert.match(render(""), /<span class="ds-switch-field"><span role="status" class="ds-switch-field__status"><\/span><button/);
  assert.match(render("Saving…"), /<span role="status" class="ds-switch-field__status">Saving…<\/span><button/);
});
