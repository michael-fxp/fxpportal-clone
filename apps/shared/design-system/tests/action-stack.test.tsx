import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActionStack, Alert } from "../src/components/feedback";
import { Button } from "../src/components/button";

const css = readFileSync(new URL("../src/styles/admin.css", import.meta.url), "utf8");

test("ActionStack puts the notice under its button, and is just the button without one", () => {
  const html = renderToStaticMarkup(createElement(ActionStack, { notice: createElement(Alert, { tone: "success" }, "Done.") }, createElement(Button, { type: "button" }, "Go")));
  assert.ok(html.startsWith('<div class="fxp-action-stack"><button class="btn btn-primary" type="button">Go</button><div class="fxp-alert fxp-alert--success" role="status">'), "the notice follows the button");
  assert.match(html, /<p class="fxp-alert__title">Done<\/p><div class="fxp-alert__description">Done\.<\/div><\/div><\/div><\/div>$/);
  assert.equal(renderToStaticMarkup(createElement(ActionStack, null, createElement(Button, null, "Go"))), '<div class="fxp-action-stack"><button class="btn btn-primary">Go</button></div>');
  assert.match(css, /\.fxp-action-stack\{display:flex;flex-direction:column/);
  assert.match(css, /:is\([^)]*\.fxp-action-stack[^)]*\)>\.fxp-alert\{margin-block:0\}/);
});
