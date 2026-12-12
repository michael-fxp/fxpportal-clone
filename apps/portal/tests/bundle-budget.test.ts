import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BUDGET_BYTES, budgetProblems, copiedChunks } from "../scripts/bundle-budget";

/* Issue #545: the Worker bundle budget that `pnpm run check` runs after a build (scripts/bundle-budget.ts). */
test("the budget: handler.mjs over 25 MB fails; near-copies of one server chunk fail; a deduplicated build passes", () => {
  assert.equal(BUDGET_BYTES, 25_000_000);
  assert.deepEqual(budgetProblems(19_550_960, [500_000, 300_000, 300_000, 90_000, 90_000, 90_000]), [], "two chunks of the same size, or small ones, are fine");
  assert.deepEqual(budgetProblems(48_392_545, []), ["handler.mjs is 48.4 MB, over the 25.0 MB budget."]);
  const turbopack = [...Array(27).fill(770_393), ...Array(23).fill(101_000), 512_131, 512_131];
  assert.deepEqual(copiedChunks(turbopack), [{ bytes: 770_393, copies: 27 }, { bytes: 101_000, copies: 23 }]);
  assert.equal(budgetProblems(19_000_000, turbopack).length, 2);
});

test("check runs the budget; the portal builds with webpack and one copy of each shared server module", () => {
  const root = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
  assert.match(root.scripts.check, /&& pnpm --filter @fxp\/portal bundle:budget$/);
  const portal = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
  assert.match(portal.scripts.build, /next build --webpack"?$/);
  assert.match(readFileSync(new URL("../next.config.ts", import.meta.url), "utf8"), /splitChunks = \{ \.\.\.split, maxInitialRequests: Infinity, maxAsyncRequests: Infinity \}/);
});

test("sessionUser lives in a module with no static import, so a route that only reads the session loads nothing else", () => {
  const source = readFileSync(new URL("../src/server/session-user.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /^import /m);
  assert.doesNotMatch(readFileSync(new URL("../src/server/payment-flow-runtime.ts", import.meta.url), "utf8"), /export async function (parent)?[sS]essionUser/);
  assert.doesNotMatch(readFileSync(new URL("../src/server/payment-flow-runtime.ts", import.meta.url), "utf8"), /^import \{[^}]*\} from "\.\/payment-flow";/m, "the switch comes from payment-flow-switch.ts, not the whole flow");
});
