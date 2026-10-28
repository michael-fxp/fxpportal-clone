// The sidebar marks one item as current: the most specific match. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { activeHref } from "../src/components/utils";

const hrefs = ["/", "/closers", "/closers/onboarding", "/closers/players", "/settings"];

test("a child page lights up its own item and not its parent", () => {
  assert.equal(activeHref("/closers/players", hrefs), "/closers/players");
  assert.equal(activeHref("/closers/onboarding", hrefs), "/closers/onboarding");
});

test("the parent is current on its own address and on pages below it that have no item", () => {
  assert.equal(activeHref("/closers", hrefs), "/closers");
  assert.equal(activeHref("/closers/7f3a-id", hrefs), "/closers");
});

test("the home address matches only itself, and an unknown page matches nothing", () => {
  assert.equal(activeHref("/", hrefs), "/");
  assert.equal(activeHref("/elsewhere", hrefs), undefined);
});

test("a query string, a hash and a trailing slash do not matter", () => {
  assert.equal(activeHref("/closers/players/?tab=pending#x", hrefs), "/closers/players");
});
