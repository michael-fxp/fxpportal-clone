// Issue #372: the top loading bar is mounted once, in the root layout, and every portal push or replace goes through the router wrapper that starts it.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const src = new URL("../src/", import.meta.url).pathname;
const files = (dir: string): string[] => readdirSync(dir).flatMap(name => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : []; });

test("one bar, in the root layout (every page: staff, player, login and public), inside a Suspense for the query", () => {
  const root = readFileSync(join(src, "app/layout.tsx"), "utf8");
  // Issue #660 (slice 6): the theme context left the root layout (CookieThemeProvider in the route groups); the bar is still the first thing in <body>.
  assert.match(root, /<body><Suspense fallback=\{null\}><RouteTopLoader \/><\/Suspense>\{children\}<\/body>/);
  const mounts = files(src).filter(path => /<(Route)?TopLoader\b/.test(readFileSync(path, "utf8")));
  assert.deepEqual(mounts.map(path => path.slice(src.length)).sort(), ["app/layout.tsx", "components/route-top-loader.tsx"]);
  assert.match(readFileSync(join(src, "components/route-top-loader.tsx"), "utf8"), /<TopLoader routeKey=\{`\$\{pathname\}\?\$\{search\}`\} \/>/);
});

test("no component takes useRouter from next/navigation: the wrapper starts the bar on push and replace to another page", () => {
  const direct = files(src).filter(path => !path.endsWith("lib/router.ts") && /import \{[^}]*\buseRouter\b[^}]*\} from "next\/navigation"/.test(readFileSync(path, "utf8")));
  assert.deepEqual(direct, []);
  const wrapper = readFileSync(join(src, "lib/router.ts"), "utf8");
  assert.match(wrapper, /push: \(\.\.\.args[^)]*\) => \{ if \(elsewhere\(args\[0\]\)\) startTopLoader\(\); router\.push\(\.\.\.args\); \}/);
  assert.match(wrapper, /replace: \(\.\.\.args[^)]*\) => \{ if \(elsewhere\(args\[0\]\)\) startTopLoader\(\); router\.replace\(\.\.\.args\); \}/);
});

test("Save registration runs through useBusyAction and answers \"leaving\" after the full page load to the record (issue #898)", () => {
  const form = readFileSync(join(src, "components/onboarding-form.tsx"), "utf8");
  assert.match(form, /const send = \(\) => action\.run\(async \(\) => \{/);
  assert.match(form, /location\.replace\([^\n]+\n\s+return "leaving";/);
});
