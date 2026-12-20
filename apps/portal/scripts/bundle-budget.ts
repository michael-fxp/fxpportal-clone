/**
 * Issue #545: the portal Worker's bundle budget, run by `pnpm run check` (root) as `pnpm --filter @fxp/portal bundle:budget`.
 *
 *   tsx scripts/bundle-budget.ts            build the Worker as the deploy does (scripts/opennext.ts build --env staging), then check handler.mjs
 *   tsx scripts/bundle-budget.ts --no-build check the last build only
 *   tsx scripts/bundle-budget.ts --heap     also start the built Worker in local workerd and print its heap right after the first request
 *
 * Why: the Worker is one bundle, and its isolate must stay under Cloudflare's 128 MB. At 0.172.x handler.mjs was 46-48 MB (Turbopack copied the shared server code into
 * 27 routes) and the heap after startup was 144 MB, so every request started cold. After the fix it is about 19.6 MB with a 67 MB heap. The budget (25 MB) leaves room
 * for growth and still fails long before the heap nears the limit. It is in `check` (a build of 2 to 3 minutes) because a bundle regression is invisible in tests.
 * It also fails when the server chunks hold near-copies again (3 or more chunks over 100 KB with the same size), the sign of per-route duplication.
 *
 * Issue #660 (slice 1): it also fails when the first-load JS or CSS (gzip) of an `(auth)` route is over AUTH_BYTE_BUDGET. The files come from the webpack build: the
 * root main files of .next/build-manifest.json, and the chunks and CSS of the route's root layout, segment layouts and page from the route's client reference manifest.
 * On 0.204.0 this matched what Chromium loads on every route (JS exactly; the browser's CSS was 0.9 KB more, the Google Fonts stylesheet, gone since 0.207.0 (#647)).
 * Issue #660 (slice 5): it also fails when an `(auth)` route's own JS (first-load JS without Next's root main files) is over AUTH_ROUTE_JS_LIMIT, or when the route
 * loads app-only code (AUTH_FORBIDDEN: Kanban, charts, DataTable, pdf, the full icon map).
 * Slice 4: it also fails when an `(auth)` route's first-load CSS is more than AUTH_CSS_MAX_FILES files or holds flag-icons (the root layout loads only the generated
 * auth bundle; the full stylesheet is for the other route groups). The root not-found page's CSS counts too: Next loads it on every route.
 * Slice 6: it also fails when a page Cloudflare's cache in front of the Worker keeps (EDGE_CACHED_PAGES in src/server/edge-cache.ts) is not prerendered at build
 * (`○ Static` in `next build`, read from .next/prerender-manifest.json): worker.ts never lets a page rendered per request into that cache, so it would quietly stop being cached.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { EDGE_CACHED_PAGES } from "../src/server/edge-cache";
import { byteSum } from "./lib/perf-auth";

export const HANDLER = ".open-next/server-functions/default/apps/portal/handler.mjs";
export const BUDGET_BYTES = 25_000_000;
export const COPY_MIN_BYTES = 100_000, COPY_MAX = 2;

/** Groups of same-size server chunks over `COPY_MIN_BYTES` with more than `COPY_MAX` members: near-copies of one chunk. */
export function copiedChunks(sizes: readonly number[]): { bytes: number; copies: number }[] {
  const counts = new Map<number, number>();
  for (const size of sizes) if (size >= COPY_MIN_BYTES) counts.set(size, (counts.get(size) ?? 0) + 1);
  return [...counts].filter(([, copies]) => copies > COPY_MAX).map(([bytes, copies]) => ({ bytes, copies })).sort((a, b) => b.bytes * b.copies - a.bytes * a.copies);
}

/** The verdict: the problems (empty when within budget). */
export function budgetProblems(handlerBytes: number, chunkSizes: readonly number[]): string[] {
  const problems: string[] = [];
  if (handlerBytes > BUDGET_BYTES) problems.push(`handler.mjs is ${mb(handlerBytes)} MB, over the ${mb(BUDGET_BYTES)} MB budget.`);
  for (const group of copiedChunks(chunkSizes)) problems.push(`${group.copies} server chunks of ${Math.round(group.bytes / 1000)} KB each: near-copies of one chunk (per-route duplication).`);
  return problems;
}
const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1);

/**
 * First-load gzip bytes per `(auth)` route: 0.204.0's build + 5% (#660 slice 1). Each later slice of #660 lowers its own lines. A new `(auth)` route fails until it has a line.
 * `/privacy` is no route since slice 3: worker.ts answers its 308 (src/server/edge-redirect.ts). CSS: 0.210.0's auth bundle (12,269 bytes) + 5% (slice 4).
 */
export const AUTH_BYTE_BUDGET: Record<string, { js: number; css: number }> = {
  // JS: 0.211.0's build + 5% (#660 slice 5).
  "/login": { js: 168_922, css: 12_883 },
  "/reset-password": { js: 169_515, css: 12_883 },
  // Slice 6: the reset link's page (/reset-password?token=…, rewritten in next.config.ts), the form /reset-password had before; the same line.
  "/reset-password/link": { js: 169_515, css: 12_883 },
  "/accept-invite": { js: 169_515, css: 12_883 },
  "/change-password": { js: 167_338, css: 12_883 },
  "/launch": { js: 171_024, css: 12_883 },
  "/pay/[token]": { js: 176_026, css: 12_883 },
  "/terms": { js: 164_390, css: 12_883 },
};

/** Slice 4: the most CSS files an `(auth)` route may load first, and flag-icons (a `.fi-xx` country class) may not be in any of them. */
export const AUTH_CSS_MAX_FILES = 2;
const FLAG_ICONS = /\.fi-[a-z]{2}\b/;

/** The verdict for the `(auth)` CSS files: one problem per route over AUTH_CSS_MAX_FILES files, and per file with flag-icons. `read` gives a file's text. */
export function authCssProblems(measured: readonly { route: string; cssFiles: readonly string[] }[], read: (file: string) => string): string[] {
  return measured.flatMap(({ route, cssFiles }) => [
    ...(cssFiles.length > AUTH_CSS_MAX_FILES ? [`${route}: first-load CSS is ${cssFiles.length} files, over the ${AUTH_CSS_MAX_FILES}-file budget.`] : []),
    ...cssFiles.filter(file => FLAG_ICONS.test(read(file))).map(file => `${route}: first-load CSS ${file} holds flag-icons, which only the signed-in pages need.`),
  ]);
}

/** Slice 6: the prerendered routes of .next/prerender-manifest.json (`initialRevalidateSeconds` false is `○ Static`; a number is revalidated, `◐`/ISR). */
export type PrerenderRoutes = Record<string, { initialRevalidateSeconds: number | false }>;

/** The verdict for EDGE_CACHED_PAGES: one problem per page that is not prerendered, or is but gets revalidated. */
export function staticProblems(routes: PrerenderRoutes, pages: readonly string[] = EDGE_CACHED_PAGES): string[] {
  return pages.flatMap(page => {
    const route = routes[page];
    if (!route) return [`${page} is not prerendered (○ Static): Cloudflare's edge cache keeps only prerendered pages (src/server/edge-cache.ts). Something on it reads the request.`];
    return route.initialRevalidateSeconds === false ? [] : [`${page} is revalidated every ${route.initialRevalidateSeconds} s; it must be ○ Static for the edge cache.`];
  });
}

/**
 * Issue #660 (slice 5): the most JS gzip an `(auth)` route may load on top of Next's root main files (react-dom and the App Router runtime, about 131 KB on 16.4, the same
 * on every page and cached after the first): 60 KB, 75 KB for /pay. The first-load totals above include those files, so 60 KB there is out of reach with Next.
 */
export const AUTH_ROUTE_JS_LIMIT = 60 * 1024, PAY_ROUTE_JS_LIMIT = 75 * 1024;
export const routeJsLimit = (route: string) => route === "/pay/[token]" ? PAY_ROUTE_JS_LIMIT : AUTH_ROUTE_JS_LIMIT;

/** Issue #660 (slice 5): client modules no `(auth)` route may load: the Kanban, charts, DataTable and pdf viewers, and the provider of the full icon map. */
export const AUTH_FORBIDDEN = /\/design-system\/src\/components\/(?:kanban|ui\/kanban|charts|data-table[a-z-]*|pdf-[a-z-]+|full-icon-map)\.tsx$|\/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?(?:react-pdf|pdfjs-dist)\//;

/** What a page's client reference manifest holds that the byte sum needs (webpack builds). */
export type ClientManifest = { clientModules: Record<string, { chunks: readonly string[] }>; entryCSSFiles: Record<string, readonly { path: string }[]> };

/** The manifest object in a `page_client-reference-manifest.js` file (`globalThis.__RSC_MANIFEST["/(auth)/login/page"]={...}`). */
export function parseClientManifest(source: string): ClientManifest {
  const json = /__RSC_MANIFEST\["[^"]+"\]=(\{[\s\S]*\});?\s*$/.exec(source)?.[1];
  if (!json) throw new Error("not a client reference manifest");
  return JSON.parse(json) as ClientManifest;
}

/**
 * The files a first load of `route` (an app directory path such as `(auth)/pay/[token]`) fetches: the root main files, then the chunks of every client module that sits
 * in the entry chunk of the root layout, a layout on the route's path or its page, and those entries' CSS, plus the root not-found page's CSS (Next loads it on every
 * route). A page's manifest also lists other layouts' modules (`(app)/layout`), which this route never loads; the entry chunk tells them apart. Chunk paths are
 * URL-encoded (`%5Btoken%5D`) in the manifest; they come back decoded.
 */
export function firstLoadFiles(manifest: ClientManifest, route: string, rootMainFiles: readonly string[]): { js: string[]; css: string[] } {
  const segments = route.split("/");
  const entries = ["layout", ...segments.map((_, at) => `${segments.slice(0, at + 1).join("/")}/layout`), `${route}/page`].map(entry => `app/${entry}`);
  const cssEntries = [...entries, "app/not-found"];
  const isEntryChunk = (file: string) => entries.some(entry => file.startsWith(`static/chunks/${entry}-`));
  const js = new Set(rootMainFiles);
  for (const module of Object.values(manifest.clientModules)) {
    const files = module.chunks.filter(chunk => chunk.endsWith(".js")).map(decodeURIComponent);
    if (files.some(isEntryChunk)) for (const file of files) js.add(file);
  }
  const css = new Set<string>();
  for (const [entry, files] of Object.entries(manifest.entryCSSFiles)) if (cssEntries.some(name => entry.endsWith(`/src/${name}`))) for (const file of files) css.add(file.path);
  return { js: [...js], css: [...css] };
}

/**
 * The forbidden client modules a first load holds: those whose chunks are all among `js` (so the chunk with the module itself is fetched). Paths are as in the manifest,
 * without the `#export` suffix.
 */
export function forbiddenModules(manifest: ClientManifest, js: readonly string[], forbidden: RegExp = AUTH_FORBIDDEN): string[] {
  const loaded = new Set(js);
  const found = new Set<string>();
  for (const [key, module] of Object.entries(manifest.clientModules)) {
    const path = key.replace(/#.*$/, ""), files = module.chunks.filter(chunk => chunk.endsWith(".js")).map(decodeURIComponent);
    if (forbidden.test(path) && files.length && files.every(file => loaded.has(file))) found.add(path);
  }
  return [...found].sort();
}

/**
 * The full icon map (src/components/icon-map.ts) is no client module, so it is found by its names: the quoted names with a hyphen (`"eye-off"`) that the map has and
 * the core set (icon-core.ts) does not. A first-load file that holds half of them or more holds the map; a few (an `icon="…"` prop) do not count.
 */
export function iconMapNames(mapSource: string, coreSource: string): string[] {
  const names = (source: string) => new Set([...source.matchAll(/"([a-z]+(?:-[a-z]+)+)":/g)].map(match => match[1]));
  const core = names(coreSource);
  return [...names(mapSource)].filter(name => !core.has(name));
}
export function holdsIconMap(source: string, names: readonly string[]): boolean {
  return names.length > 0 && names.filter(name => source.includes(`"${name}"`)).length * 2 >= names.length;
}

/** The verdict for the `(auth)` bytes: one problem per value over its budget, and per route with no budget line. */
export function authByteProblems(measured: readonly { route: string; js: number; css: number }[], budget: Record<string, { js: number; css: number }>): string[] {
  return measured.flatMap(({ route, js, css }) => {
    const line = budget[route];
    if (!line) return [`${route} has no line in AUTH_BYTE_BUDGET (first-load JS ${kb(js)} KB, CSS ${kb(css)} KB gzip).`];
    return ([["JS", js, line.js], ["CSS", css, line.css]] as const).filter(([, value, limit]) => value > limit).map(([kind, value, limit]) => `${route}: first-load ${kind} ${kb(value)} KB gzip, over the ${kb(limit)} KB budget.`);
  });
}

/** The verdict for the route's own JS and the app-only code it loads (#660 slice 5). */
export function authRouteProblems(measured: readonly { route: string; routeJs: number; forbidden: readonly string[] }[]): string[] {
  return measured.flatMap(({ route, routeJs, forbidden }) => [
    ...routeJs > routeJsLimit(route) ? [`${route}: its own first-load JS is ${kb(routeJs)} KB gzip (without Next's root main files), over the ${kb(routeJsLimit(route))} KB limit.`] : [],
    ...forbidden.map(module => `${route} loads ${module}, app-only code (AUTH_FORBIDDEN).`),
  ]);
}
const kb = (bytes: number) => (bytes / 1024).toFixed(1);

const DESIGN_SYSTEM = resolve(dirname(fileURLToPath(import.meta.url)), "../../shared/design-system/src/components");

/**
 * First-load JS and CSS gzip bytes of each `(auth)` route in the last build, as `/login`, `/pay/[token]`; `routeJs` leaves out Next's root main files, `cssFiles` lists
 * the route's first-load stylesheets, and `forbidden` lists the app-only code the route loads.
 */
export function authRouteBytes(nextDir = ".next"): { route: string; js: number; css: number; cssFiles: string[]; routeJs: number; forbidden: string[] }[] {
  const group = join(nextDir, "server/app/(auth)");
  const { rootMainFiles } = JSON.parse(readFileSync(join(nextDir, "build-manifest.json"), "utf8")) as { rootMainFiles: string[] };
  const gzip = (file: string) => gzipSync(readFileSync(join(nextDir, file))).length;
  const icons = iconMapNames(readFileSync(join(DESIGN_SYSTEM, "icon-map.ts"), "utf8"), readFileSync(join(DESIGN_SYSTEM, "icon-core.ts"), "utf8"));
  return readdirSync(group, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith("page_client-reference-manifest.js")).sort().map(file => {
    const route = file.split("/").slice(0, -1).join("/");
    const manifest = parseClientManifest(readFileSync(join(group, file), "utf8"));
    const files = firstLoadFiles(manifest, `(auth)/${route}`, rootMainFiles);
    const iconMap = files.js.filter(chunk => holdsIconMap(readFileSync(join(nextDir, chunk), "utf8"), icons)).map(chunk => `the full icon map (${chunk})`);
    return {
      route: `/${route}`, js: byteSum(files.js, gzip, [".js"]), css: byteSum(files.css, gzip, [".css"]), cssFiles: files.css.filter(file => file.endsWith(".css")),
      routeJs: byteSum(files.js.filter(chunk => !rootMainFiles.includes(chunk)), gzip, [".js"]), forbidden: [...forbiddenModules(manifest, files.js), ...iconMap],
    };
  });
}

function chunkSizes(dir: string): number[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile() && entry.name.endsWith(".js")).map(entry => statSync(join(entry.parentPath, entry.name)).size);
}

function build() {
  // `next build` rewrites next-env.d.ts for production types; put the committed (dev) one back so a check leaves the tree clean.
  const nextEnv = existsSync("next-env.d.ts") ? readFileSync("next-env.d.ts", "utf8") : null;
  try { buildOnce(); } finally { if (nextEnv !== null) writeFileSync("next-env.d.ts", nextEnv); }
}
function buildOnce() {
  const run = () => spawnSync(resolve("node_modules/.bin/tsx"), ["scripts/opennext.ts", "build", "--env", "staging"], { encoding: "utf8", maxBuffer: 1 << 28 });
  let result = run();
  // Next.js stops a build once to show a security advisory and continues on the next run ("Retry the same command to continue").
  if (result.status !== 0 && /SecurityFatalError/.test(`${result.stdout}${result.stderr}`)) result = run();
  if (result.status !== 0) { process.stdout.write(result.stdout); process.stderr.write(result.stderr); throw new Error("The Worker build failed, so the bundle budget was not checked."); }
}

/** Starts the built Worker in local workerd, sends one request, and reads the isolate's heap through the inspector. */
async function heapAfterStart(): Promise<number> {
  const port = 3190, inspector = 9390;
  const child = spawn(resolve("node_modules/.bin/wrangler"), ["dev", "--port", String(port), "--inspector-port", String(inspector)], { stdio: ["ignore", "pipe", "pipe"], detached: true });
  try {
    let output = "";
    child.stdout.on("data", chunk => { output += chunk; });
    for (let i = 0; i < 120 && !output.includes("Ready on"); i++) await new Promise(done => setTimeout(done, 500));
    await (await fetch(`http://127.0.0.1:${port}/api/health`)).text();
    const socket = new WebSocket(`ws://127.0.0.1:${inspector}/ws`, { headers: { origin: "https://devtools.devprod.cloudflare.dev" } } as unknown as string[]);
    await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
    const ask = (id: number, method: string) => new Promise<Record<string, number>>(done => {
      socket.addEventListener("message", event => { const data = JSON.parse(String(event.data)); if (data.id === id) done(data.result); });
      socket.send(JSON.stringify({ id, method, params: {} }));
    });
    await ask(9001, "Runtime.enable");
    const used = (await ask(9002, "Runtime.getHeapUsage")).usedSize;
    socket.close();
    return used;
  } finally { try { process.kill(-child.pid!, "SIGKILL"); } catch { /* gone */ } }
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.includes("--no-build")) build();
  if (!existsSync(HANDLER)) throw new Error(`${HANDLER} is missing: build first.`);
  const handlerBytes = statSync(HANDLER).size, sizes = chunkSizes(".next/server/chunks");
  console.log(`handler.mjs ${mb(handlerBytes)} MB (budget ${mb(BUDGET_BYTES)} MB); ${sizes.length} server chunks.`);
  if (args.includes("--heap")) console.log(`Heap after startup (local workerd): ${((await heapAfterStart()) / 1048576).toFixed(1)} MiB.`);
  const auth = authRouteBytes();
  console.log("(auth) first-load gzip (budget):");
  for (const { route, js, css, cssFiles, routeJs } of auth) console.log(`  ${route.padEnd(18)} JS ${kb(js).padStart(6)} KB (${AUTH_BYTE_BUDGET[route] ? kb(AUTH_BYTE_BUDGET[route].js) : "none"}), own ${kb(routeJs).padStart(5)} KB (${kb(routeJsLimit(route))})  CSS ${kb(css).padStart(5)} KB (${AUTH_BYTE_BUDGET[route] ? kb(AUTH_BYTE_BUDGET[route].css) : "none"}) in ${cssFiles.length} file(s)`);
  const { routes } = JSON.parse(readFileSync(".next/prerender-manifest.json", "utf8")) as { routes: PrerenderRoutes };
  console.log(`Prerendered (○ Static) for the edge cache: ${EDGE_CACHED_PAGES.map(page => `${page} ${routes[page]?.initialRevalidateSeconds === false ? "yes" : "NO"}`).join(", ")}`);
  const problems = [...budgetProblems(handlerBytes, sizes), ...authByteProblems(auth, AUTH_BYTE_BUDGET), ...authCssProblems(auth, file => readFileSync(join(".next", file), "utf8")), ...authRouteProblems(auth), ...staticProblems(routes)];
  if (problems.length) { for (const problem of problems) console.error(problem); process.exit(1); }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve("scripts/bundle-budget.ts")) void main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
