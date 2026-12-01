import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import pkg from "../package.json";
import { AboutCard } from "../src/components/about-card";
import { GET as health } from "../src/app/api/health/route";
import { APP_VERSION, healthBody, originOf, parseEnvironment } from "../src/lib/version";
import { appEnvironment } from "../src/server/environment";

/*
 * Plan 0048: the portal version comes from package.json, is the body of /api/health (ready first) and shows on the Settings About card.
 * Plan 0055: the same two places also say which environment this is (production, staging or local), from the Worker variable APP_ENV.
 * Issue #349: /api/health also gives `appUrl`, the origin of APP_URL, so the release smoke check can compare it with the environment's address.
 */
// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

test("APP_VERSION is the version in package.json", () => {
  assert.equal(APP_VERSION, pkg.version);
  assert.match(APP_VERSION, /^\d+\.\d+\.\d+/);
});

test("healthBody answers ready, the package version, the environment and the app address, with ready as the first key", () => {
  assert.deepEqual(healthBody(true, "staging"), { ready: true, version: pkg.version, environment: "staging", appUrl: null });
  assert.deepEqual(healthBody(false, "production", "https://portal-production.futxperform1.workers.dev"), { ready: false, version: pkg.version, environment: "production", appUrl: "https://portal-production.futxperform1.workers.dev" });
  assert.equal(Object.keys(healthBody(true, "local"))[0], "ready");
});

test("the serialized health body starts with the exact text the deploy workflow greps for", () => {
  assert.ok(JSON.stringify(healthBody(true, "staging")).includes('"ready":true'));
  assert.ok(JSON.stringify(healthBody(false, "staging")).includes('"ready":false'));
  assert.ok(JSON.stringify(healthBody(true, "production")).startsWith('{"ready":true,'));
});

test("originOf keeps only the origin of APP_URL, and gives null for nothing or a value that is not a URL", () => {
  assert.equal(originOf("https://portal-production.futxperform1.workers.dev/some/path?x=1"), "https://portal-production.futxperform1.workers.dev");
  assert.equal(originOf(" http://localhost:3000 "), "http://localhost:3000");
  for (const value of [undefined, null, "", "  ", "not a url"]) assert.equal(originOf(value), null, String(value));
});

test("the environment is production or staging when APP_ENV says so, and local otherwise", () => {
  assert.equal(parseEnvironment("production"), "production");
  assert.equal(parseEnvironment(" Staging "), "staging");
  assert.equal(parseEnvironment("local"), "local");
  for (const value of [undefined, "", "prod", "development", "staging-2"]) assert.equal(parseEnvironment(value), "local", String(value));
});

/** Runs with a fake Cloudflare context (the Worker bindings), then restores the real one. */
async function withBindings<T>(env: Record<string, unknown>, run: () => Promise<T>): Promise<T> {
  const context = Symbol.for("__cloudflare-context__"), global = globalThis as unknown as Record<symbol, unknown>, previous = global[context], saved = process.env.APP_ENV;
  delete process.env.APP_ENV;
  global[context] = { env, cf: {}, ctx: { waitUntil: () => undefined } };
  try { return await run(); } finally { global[context] = previous; if (saved !== undefined) process.env.APP_ENV = saved; }
}
const database = (works: boolean) => ({ prepare: () => ({ first: async () => { if (!works) throw new Error("database down"); return { 1: 1 }; } }) });

test("/api/health reports ready, the version, the environment and the origin of APP_URL of the Worker", async () => {
  for (const environment of ["staging", "production"]) {
    const address = `https://portal-${environment}.futxperform1.workers.dev`;
    const response = await withBindings({ DB: database(true), APP_ENV: environment, APP_URL: `${address}/`, BETTER_AUTH_SECRET: "made-up-secret-value" }, () => health());
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.equal(text, JSON.stringify({ ready: true, version: pkg.version, environment, appUrl: address }));
    assert.ok(text.startsWith('{"ready":true,'));
  }
});

test("/api/health still says which environment it is when the database is down", async () => {
  const response = await withBindings({ DB: database(false), APP_ENV: "staging", BETTER_AUTH_SECRET: "made-up-secret-value" }, () => health());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ready: false, version: pkg.version, environment: "staging", appUrl: null }, "no APP_URL: null");
});

test("a Worker without APP_ENV reports local, and a broken lookup never throws", async () => {
  assert.equal((await withBindings({ DB: database(true) }, () => health()).then(response => response.json()) as { environment: string }).environment, "local");
  assert.equal(await withBindings({ APP_ENV: "staging" }, () => appEnvironment()), "staging");
  assert.equal(await withBindings({}, () => appEnvironment()), "local");
});

test("the About card shows the portal name, the version and the environment, and nothing about the engine", () => {
  const text = (html: string) => html.replace(/<!-- -->/g, "");
  const html = renderToStaticMarkup(createElement(AboutCard, { version: APP_VERSION, environment: "staging" }) as never);
  assert.match(html, /<h2>About<\/h2>/);
  assert.match(html, /FUTXPERFORM Portal/);
  assert.ok(text(html).includes(`Version ${pkg.version}`));
  assert.ok(text(html).includes("Environment staging"));
  assert.doesNotMatch(html, /engine|search/i);
  assert.ok(text(renderToStaticMarkup(createElement(AboutCard, { version: "9.8.7", environment: "production" }) as never)).includes("Version 9.8.7"));
  assert.ok(text(renderToStaticMarkup(createElement(AboutCard, { version: "9.8.7", environment: "production" }) as never)).includes("Environment production"));
});
