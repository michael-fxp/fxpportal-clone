import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AUTH_BYTE_BUDGET, AUTH_CSS_MAX_FILES, authByteProblems, authCssProblems, BUDGET_BYTES, budgetProblems, copiedChunks, firstLoadFiles, parseClientManifest, staticProblems } from "../scripts/bundle-budget";
import { AUTH_ROUTES, byteSum } from "../scripts/lib/perf-auth";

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

/* Issue #660, slice 1: the first-load bytes of each (auth) route, read from the webpack build's manifests. */
const SRC = "/repo/apps/portal/src";
const manifestSource = `globalThis.__RSC_MANIFEST=(globalThis.__RSC_MANIFEST||{});globalThis.__RSC_MANIFEST["/(auth)/pay/[token]/page"]=${JSON.stringify({
  moduleLoading: { prefix: "/_next/" },
  clientModules: {
    [`${SRC}/components/theme.tsx`]: { id: 1, name: "*", chunks: ["10", "static/chunks/10-a.js", "7177", "static/chunks/app/layout-r.js"], async: false },
    [`${SRC}/components/pay-view.tsx`]: { id: 2, name: "*", chunks: ["20", "static/chunks/20-b.js", "10", "static/chunks/10-a.js", "72", "static/chunks/app/(auth)/pay/%5Btoken%5D/page-p.js"], async: false },
    [`${SRC}/components/kanban.tsx`]: { id: 3, name: "*", chunks: ["30", "static/chunks/30-big.js", "9", "static/chunks/app/(app)/layout-x.js"], async: false },
    [`${SRC}/components/no-chunks.tsx`]: { id: 4, name: "*", chunks: [], async: false },
  },
  entryCSSFiles: {
    [`${SRC}/app/layout`]: [{ inlined: false, path: "static/css/root.css" }],
    [`${SRC}/app/(app)/layout`]: [{ inlined: false, path: "static/css/app.css" }],
    [`${SRC}/app/not-found`]: [{ inlined: false, path: "static/css/not-found.css" }],
    [`${SRC}/app/(auth)/pay/[token]/page`]: [{ inlined: false, path: "static/css/pay.css" }],
  },
})};`;

test("firstLoadFiles: the root main files, then the root layout's, the route's layouts' and the page's chunks and CSS, and the root not-found page's CSS; another layout's modules are left out", () => {
  const files = firstLoadFiles(parseClientManifest(manifestSource), "(auth)/pay/[token]", ["static/chunks/webpack-w.js", "static/chunks/main-app-m.js"]);
  assert.deepEqual(files.js, ["static/chunks/webpack-w.js", "static/chunks/main-app-m.js", "static/chunks/10-a.js", "static/chunks/app/layout-r.js", "static/chunks/20-b.js", "static/chunks/app/(auth)/pay/[token]/page-p.js"]);
  assert.deepEqual(files.css, ["static/css/root.css", "static/css/not-found.css", "static/css/pay.css"], "Next loads the root not-found page's CSS on every route");
  const sizes: Record<string, number> = { "static/chunks/webpack-w.js": 2, "static/chunks/main-app-m.js": 3, "static/chunks/10-a.js": 100, "static/chunks/app/layout-r.js": 5, "static/chunks/20-b.js": 40, "static/chunks/app/(auth)/pay/[token]/page-p.js": 7 };
  assert.equal(byteSum(files.js, file => sizes[file], [".js"]), 157, "a chunk shared by the layout and the page counts once");
  assert.throws(() => parseClientManifest("module.exports = {}"), /not a client reference manifest/);
});

test("authByteProblems: at budget passes; over budget fails per kind; a route with no line fails", () => {
  const budget = { "/login": { js: 550_000, css: 100_000 } };
  assert.deepEqual(authByteProblems([{ route: "/login", js: 550_000, css: 100_000 }], budget), []);
  assert.deepEqual(authByteProblems([{ route: "/login", js: 560_000, css: 100_001 }], budget), [
    "/login: first-load JS 546.9 KB gzip, over the 537.1 KB budget.",
    "/login: first-load CSS 97.7 KB gzip, over the 97.7 KB budget.",
  ]);
  assert.deepEqual(authByteProblems([{ route: "/signup", js: 1024, css: 0 }], budget), ["/signup has no line in AUTH_BYTE_BUDGET (first-load JS 1.0 KB, CSS 0.0 KB gzip)."]);
});

test("AUTH_BYTE_BUDGET has a line for each (auth) route perf:auth measures and the reset link's page (#660 slice 6); /privacy is no route since #660 slice 3 (worker.ts answers it)", () => {
  assert.deepEqual(Object.keys(AUTH_BYTE_BUDGET).sort(), [...AUTH_ROUTES.filter(route => route !== "/privacy"), "/reset-password/link"].sort());
});

/* Issue #660, slice 6: the pages the edge cache keeps must be prerendered. */
test("staticProblems: each edge-cached page must be prerendered and never revalidated", () => {
  const routes = { "/login": { initialRevalidateSeconds: false }, "/reset-password": { initialRevalidateSeconds: false }, "/terms": { initialRevalidateSeconds: false } } as const;
  assert.deepEqual(staticProblems(routes), []);
  assert.deepEqual(staticProblems({ ...routes, "/terms": { initialRevalidateSeconds: 60 } }), ["/terms is revalidated every 60 s; it must be ○ Static for the edge cache."]);
  const rest = { "/reset-password": routes["/reset-password"], "/terms": routes["/terms"] };
  assert.match(staticProblems(rest)[0], /^\/login is not prerendered \(○ Static\)/);
  assert.equal(staticProblems(rest).length, 1);
});

/* Issue #660, slice 4: the (auth) routes load the auth bundle only. */
test("authCssProblems: up to 2 CSS files without flag-icons pass; a third file or a flag-icons rule fails", () => {
  const files: Record<string, string> = { "a.css": ".auth-shell{display:grid}", "b.css": ".pay-form{display:grid}", "flags.css": ".fi{background-size:contain}.fi-ph{background-image:url(/_next/static/media/ph.svg)}", "c.css": "" };
  const read = (file: string) => files[file]!;
  assert.equal(AUTH_CSS_MAX_FILES, 2);
  assert.deepEqual(authCssProblems([{ route: "/login", cssFiles: ["a.css", "b.css"] }], read), []);
  assert.deepEqual(authCssProblems([{ route: "/login", cssFiles: ["a.css", "b.css", "c.css"] }], read), ["/login: first-load CSS is 3 files, over the 2-file budget."]);
  assert.deepEqual(authCssProblems([{ route: "/terms", cssFiles: ["flags.css"] }], read), ["/terms: first-load CSS flags.css holds flag-icons, which only the signed-in pages need."]);
  assert.deepEqual(authCssProblems([{ route: "/terms", cssFiles: [".file-result{}"].map(() => "a.css") }], () => ".file-result{display:flex}.fi{}"), [], "a class that only starts with fi is not a flag");
});

test("the CSS budget of every (auth) route is the slice 4 bundle, under 15 KB gzip", () => {
  for (const [route, line] of Object.entries(AUTH_BYTE_BUDGET)) assert.ok(line.css <= 15 * 1024, `${route}: ${line.css}`);
});
