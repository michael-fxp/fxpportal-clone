// Issue #153: ChipToggleGroup is a group of pill buttons with aria-pressed; the value keeps the options' order.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

// Issue #473: max cap, disabledValues and the grid layout (the partner's New opportunity positions).
const capped = (value: Code[], extra: Record<string, unknown> = {}, onChange: (value: Code[]) => void = () => undefined) =>
  createElement(ChipToggleGroup<Code>, { label: "Positions", options, value, onChange, ...extra });

test("max: once that many are on, the chips that are off are disabled; the chosen ones stay pressable", () => {
  const html = renderToStaticMarkup(capped(["GK", "CB"], { max: 2 }));
  assert.match(html, /aria-pressed="false" disabled=""[^>]*>ST</, "ST is off and the cap is reached");
  assert.doesNotMatch(html, /aria-pressed="true"[^>]*disabled/, "GK and CB stay pressable, so one can be swapped");
  assert.doesNotMatch(renderToStaticMarkup(capped(["GK"], { max: 2 })), /disabled/, "under the cap nothing is disabled");
});

test("max: a press on an off chip at the cap changes nothing; a chosen one still turns off", () => {
  const calls: Code[][] = [];
  const element = capped(["GK", "CB"], { max: 2 }, value => calls.push(value));
  const group = (ChipToggleGroup as (props: unknown) => { props: { children: { props: { onClick: () => void } }[] } })(element.props);
  group.props.children[2].props.onClick(); // ST: refused
  group.props.children[0].props.onClick(); // GK off
  assert.deepEqual(calls, [["CB"]]);
});

test("disabledValues disables those chips by value; layout grid adds the grid modifier", () => {
  const html = renderToStaticMarkup(capped([], { disabledValues: ["CB"], layout: "grid" }));
  assert.match(html, /^<div class="ds-chip-toggles ds-chip-toggles--grid" role="group"/);
  assert.equal(html.match(/ disabled=""/g)?.length, 1);
  assert.match(html, /disabled=""[^>]*>CB</);
  assert.doesNotMatch(renderToStaticMarkup(capped([])), /ds-chip-toggles--grid/, "row layout by default");
});

test("the grid is 1 column on phones and 3 from 640px", () => {
  const css = readFileSync(new URL("../src/styles/controls.css", import.meta.url), "utf8");
  assert.match(css, /\.ds-chip-toggles--grid\{display:grid;grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css, /@media\(min-width:640px\)\{\.ds-chip-toggles--grid\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}\}/);
});
