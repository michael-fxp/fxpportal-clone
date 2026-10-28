import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import pkg from "../package.json";
import { AboutCard } from "../src/components/about-card";
import { APP_VERSION, healthBody } from "../src/lib/version";

/* Plan 0048: the portal version comes from package.json, is the body of /api/health (ready first) and shows on the Settings About card. */
// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

test("APP_VERSION is the version in package.json", () => {
  assert.equal(APP_VERSION, pkg.version);
  assert.match(APP_VERSION, /^\d+\.\d+\.\d+/);
});

test("healthBody answers ready and the package version, with ready as the first key", () => {
  assert.deepEqual(healthBody(true), { ready: true, version: pkg.version });
  assert.deepEqual(healthBody(false), { ready: false, version: pkg.version });
  assert.equal(Object.keys(healthBody(true))[0], "ready");
});

test("the serialized health body starts with the exact text the deploy workflow greps for", () => {
  assert.ok(JSON.stringify(healthBody(true)).includes('"ready":true'));
  assert.ok(JSON.stringify(healthBody(false)).includes('"ready":false'));
  assert.ok(JSON.stringify(healthBody(true)).startsWith('{"ready":true,'));
});

test("the About card shows the portal name and the version, and nothing about the engine", () => {
  const html = renderToStaticMarkup(createElement(AboutCard, { version: APP_VERSION }) as never);
  assert.match(html, /<h2>About<\/h2>/);
  assert.match(html, /FutXPerform Portal/);
  assert.ok(html.replace(/<!-- -->/g, "").includes(`Version ${pkg.version}`));
  assert.doesNotMatch(html, /engine|search/i);
  assert.ok(renderToStaticMarkup(createElement(AboutCard, { version: "9.8.7" }) as never).replace(/<!-- -->/g, "").includes("Version 9.8.7"));
});
