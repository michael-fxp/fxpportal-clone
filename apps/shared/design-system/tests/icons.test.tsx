// Issue #660: `<Icon name>` draws every name in every build, while client code outside `FullIconMap` carries only the core set. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { prerender } from "react-dom/static";
import { FullIconMap } from "../src/components/full-icon-map";
import { Icon as BrowserIcon } from "../src/components/icon.browser";
import { coreIcons } from "../src/components/icon-core";
import { icons } from "../src/components/icon-map";
import { Icon as ServerIcon } from "../src/components/icon.server";
import { Icon } from "../src/components/icons";

const svg = (name: keyof typeof icons, size = 20) => renderToStaticMarkup(createElement(ServerIcon, { name, size }));

test("each core icon is the same glyph as in the full map", () => {
  for (const [name, glyph] of Object.entries(coreIcons)) assert.equal(glyph, icons[name as keyof typeof icons], name);
});

test("#icon resolves to the server build for server components, the browser build in the browser, else the Node build", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { imports: Record<string, Record<string, string>> };
  assert.deepEqual(Object.keys(pkg.imports["#icon"]), ["types", "react-server", "browser", "default"], "the first matching condition wins, so the order matters");
  assert.equal(pkg.imports["#icon"]["react-server"], "./src/components/icon.server.tsx");
  assert.equal(pkg.imports["#icon"].browser, "./src/components/icon.browser.tsx");
  assert.equal(pkg.imports["#icon"].default, "./src/components/icon.node.tsx");
});

test("a client <Icon> draws a core name and any other name the same as the server one, with or without FullIconMap", () => {
  assert.match(svg("eye-off"), /^<svg /);
  for (const name of ["eye-off", "google-drive-logo"] as const) {
    assert.equal(renderToStaticMarkup(createElement(Icon, { name })), svg(name));
    assert.equal(renderToStaticMarkup(createElement(FullIconMap, null, createElement(Icon, { name }))), svg(name));
  }
  assert.equal(renderToStaticMarkup(createElement(Icon, { name: "sun", size: 14, "aria-label": "Light" })), renderToStaticMarkup(createElement(ServerIcon, { name: "sun", size: 14, "aria-label": "Light" })));
});

test("outside the core set, the server render and the browser wrap the icon in the same Suspense boundary, so hydration matches", () => {
  const node = renderToString(createElement(Icon, { name: "google-drive-logo" }));
  assert.equal(node, `<!--$-->${svg("google-drive-logo")}<!--/$-->`);
  assert.equal(renderToString(createElement(Icon, { name: "eye" })), svg("eye"), "a core name has no boundary");
  assert.equal(renderToString(createElement(FullIconMap, null, createElement(Icon, { name: "google-drive-logo" }))), svg("google-drive-logo"), "nor any name under FullIconMap");
});

test("in the browser build, a name outside the core set loads the full map and then draws", async () => {
  const { prelude } = await prerender(createElement(BrowserIcon, { name: "google-drive-logo" }));
  const html = await new Response(prelude).text();
  assert.equal(html, `<!--$-->${svg("google-drive-logo")}<!--/$-->`);
});
