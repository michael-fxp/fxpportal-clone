// Issue #153: ChipToggleGroup is a group of pill buttons with aria-pressed; the value keeps the options' order.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChipToggleGroup } from "../src/components/chip-toggle-group";

const options = [{ value: "GK", label: "GK", title: "Goalkeeper" }, { value: "CB", label: "CB" }, { value: "ST", label: "ST" }] as const;
type Code = typeof options[number]["value"];
const render = (value: Code[], onChange: (value: Code[]) => void = () => undefined, disabled = false) =>
  createElement(ChipToggleGroup<Code>, { label: "Positions", options, value, onChange, disabled });

test("a named group of buttons, each with aria-pressed; only the chosen ones are pressed", () => {
  const html = renderToStaticMarkup(render(["CB"]));
  assert.match(html, /^<div class="ds-chip-toggles" role="group" aria-label="Positions">/);
  assert.equal(html.match(/<button type="button"/g)?.length, 3);
  assert.equal(html.match(/aria-pressed="true"/g)?.length, 1);
  assert.match(html, /aria-pressed="true"[^>]*>CB</);
  assert.match(html, /aria-label="GK \(Goalkeeper\)"/, "a short code gets a full accessible name");
});

test("pressing adds or removes a chip and keeps the options' order", () => {
  const calls: Code[][] = [];
  const element = render(["ST"], value => calls.push(value));
  // Call the click handlers the way React would: find each button's onClick in the rendered tree.
  const group = (ChipToggleGroup as (props: unknown) => { props: { children: { props: { onClick: () => void } }[] } })(element.props);
  group.props.children[0].props.onClick(); // GK on
  group.props.children[2].props.onClick(); // ST off
  assert.deepEqual(calls, [["GK", "ST"], []]);
});

test("a disabled group disables every chip", () => {
  const html = renderToStaticMarkup(render(["GK"], undefined, true));
  assert.equal(html.match(/ disabled=""/g)?.length, 3);
});
