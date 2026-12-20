import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { AUTH_BYTE_BUDGET, AUTH_CSS_MAX_FILES, authByteProblems, authCssProblems, authRouteProblems, AUTH_FORBIDDEN, BUDGET_BYTES, budgetProblems, copiedChunks, firstLoadFiles, forbiddenModules, holdsIconMap, iconMapNames, parseClientManifest, routeJsLimit, staticProblems } from "../scripts/bundle-budget";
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

test("#660 slice 5: barrel imports resolve to one module, and the design system marks only its stylesheets as side effects, so no CSS import is dropped", () => {
  assert.match(readFileSync(new URL("../next.config.ts", import.meta.url), "utf8"), /optimizePackageImports: \["@fxp\/design-system", "radix-ui"\]/);
  const designSystem = JSON.parse(readFileSync(new URL("../../shared/design-system/package.json", import.meta.url), "utf8")) as { sideEffects: string[] };
  assert.deepEqual(designSystem.sideEffects, ["*.css"]);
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

/* Issue #660, slice 5: an (auth) route's own JS has a limit, and app-only code (Kanban, charts, DataTable, pdf, the full icon map) fails the build. */
test("forbiddenModules: a forbidden client module counts only when all its chunks load; other modules and other layouts' chunks do not count", () => {
  const DS = "/repo/apps/shared/design-system/src/components";
  const manifest = parseClientManifest(`globalThis.__RSC_MANIFEST["/(auth)/login/page"]=${JSON.stringify({
    clientModules: {
      [`${DS}/kanban.tsx`]: { chunks: ["30", "static/chunks/30-k.js", "10", "static/chunks/10-a.js"] },
      [`${DS}/charts.tsx#BarChart`]: { chunks: ["31", "static/chunks/31-c.js"] },
      [`${DS}/data-table.tsx`]: { chunks: ["32", "static/chunks/32-d.js"] },
      [`${DS}/full-icon-map.tsx`]: { chunks: ["33", "static/chunks/33-i.js", "10", "static/chunks/10-a.js"] },
      [`${DS}/pdf-modal-frame.tsx`]: { chunks: [] },
      [`/repo/node_modules/.pnpm/react-pdf@11.1.0/node_modules/react-pdf/dist/index.js`]: { chunks: ["34", "static/chunks/34-p.js"] },
      [`${DS}/theme.tsx`]: { chunks: ["10", "static/chunks/10-a.js"] },
    },
    entryCSSFiles: {},
  })};`);
  assert.deepEqual(forbiddenModules(manifest, ["static/chunks/10-a.js", "static/chunks/app/(auth)/login/page-l.js"]), [], "kanban and the icon map need a chunk the page does not load");
  assert.deepEqual(forbiddenModules(manifest, ["static/chunks/10-a.js", "static/chunks/30-k.js", "static/chunks/31-c.js", "static/chunks/33-i.js", "static/chunks/34-p.js"]), [
    `${DS}/charts.tsx`, `${DS}/full-icon-map.tsx`, `${DS}/kanban.tsx`, "/repo/node_modules/.pnpm/react-pdf@11.1.0/node_modules/react-pdf/dist/index.js",
  ]);
});

test("the full icon map is found by the names the core set lacks: half of them or more in one file; a few icon props do not count", () => {
  const map = `export const icons = { "expand-all": A, "collapse-all": B, "external-link": C, "eye-off": D, "zoom-in": E, clock: F } satisfies X;`;
  const core = `export const coreIcons = { "eye-off": D, sun: S } satisfies Y;`;
  const names = iconMapNames(map, core);
  assert.deepEqual(names, ["expand-all", "collapse-all", "external-link", "zoom-in"]);
  assert.equal(holdsIconMap(`let a={"expand-all":n(1),"collapse-all":n(2),"external-link":n(3)}`, names), true);
  assert.equal(holdsIconMap(`x({icon:"external-link"});y("eye-off")`, names), false);
  assert.equal(holdsIconMap("anything", []), false);
});

test("authRouteProblems: 60 KB of the route's own JS (75 KB on /pay) passes, more fails; each forbidden module fails", () => {
  assert.equal(routeJsLimit("/login"), 61_440);
  assert.equal(routeJsLimit("/pay/[token]"), 76_800);
  assert.deepEqual(authRouteProblems([{ route: "/login", routeJs: 61_440, forbidden: [] }, { route: "/pay/[token]", routeJs: 76_800, forbidden: [] }]), []);
  assert.deepEqual(authRouteProblems([{ route: "/terms", routeJs: 61_441, forbidden: ["/ds/kanban.tsx"] }]), [
    "/terms: its own first-load JS is 60.0 KB gzip (without Next's root main files), over the 60.0 KB limit.",
    "/terms loads /ds/kanban.tsx, app-only code (AUTH_FORBIDDEN).",
  ]);
});

test("AUTH_FORBIDDEN names the design system's real Kanban, chart, DataTable, pdf and full icon map files, and none of the modules the sign-in pages use", () => {
  const components = new URL("../../shared/design-system/src/components/", import.meta.url);
  const appOnly = ["kanban.tsx", "ui/kanban.tsx", "charts.tsx", "data-table.tsx", "pdf-modal.tsx", "pdf-modal-frame.tsx", "pdf-thumbnail.tsx", "full-icon-map.tsx"];
  for (const file of appOnly) {
    const path = fileURLToPath(new URL(file, components));
    assert.ok(existsSync(path), `${file} is gone: update AUTH_FORBIDDEN`);
    assert.match(path, AUTH_FORBIDDEN);
  }
  assert.match("/repo/node_modules/.pnpm/react-pdf@11.1.0/node_modules/react-pdf/dist/index.js", AUTH_FORBIDDEN);
  assert.match("/repo/node_modules/.pnpm/pdfjs-dist@5.4.0/node_modules/pdfjs-dist/build/pdf.mjs", AUTH_FORBIDDEN);
  for (const file of ["icons.tsx", "icon.browser.tsx", "icon-core.ts", "theme.tsx", "auth.tsx", "activity-table.tsx", "people.tsx"]) assert.doesNotMatch(fileURLToPath(new URL(file, components)), AUTH_FORBIDDEN, file);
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
