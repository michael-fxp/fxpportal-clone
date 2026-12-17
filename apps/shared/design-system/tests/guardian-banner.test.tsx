// Portal issue #605: the strip at the top of the player's frame while a guardian acts for a child.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GuardianBanner, PlayerShell } from "../src/components";

const children = [{ id: "a", name: "Alex" }, { id: "b", name: "Bea" }];

test("the banner says who the guardian acts for; the switcher shows only with two or more children", () => {
  const one = renderToStaticMarkup(h(GuardianBanner, { line: "Acting as Guardian for Alex", choices: [children[0]], activeId: "a", onSwitch: () => undefined }));
  assert.match(one, /<div class="ds-guardian-banner" role="region" aria-label="Guardian">/);
  assert.match(one, /<p class="ds-guardian-banner__line">Acting as Guardian for Alex<\/p>/);
  assert.doesNotMatch(one, /Switch child/);
  const two = renderToStaticMarkup(h(GuardianBanner, { line: "Acting as Guardian for Alex", choices: children, activeId: "a", onSwitch: () => undefined }));
  assert.match(two, /aria-label="Switch child"/);
  assert.match(two, /Alex/);
});

test("the player shell puts the banner above everything, on every screen", () => {
  for (const props of [{}, { lean: true }, { live: true }]) {
    const html = renderToStaticMarkup(h(PlayerShell, { name: "Alex", banner: h("div", { id: "banner" }, "Guardian"), ...props }, "page"));
    assert.ok(html.indexOf('id="banner"') > 0 && html.indexOf('id="banner"') < html.indexOf('id="main"'), JSON.stringify(props));
  }
});
