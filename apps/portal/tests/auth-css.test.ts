import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { authBundle } from "../../shared/design-system/scripts/auth-bundle";

/* Issue #660, slice 4: the root layout loads only the generated auth bundles (the root not-found page, whose CSS Next loads on every route, loads none);
   every route group but (auth) loads globals.css itself. */
const app = new URL("../src/app/", import.meta.url);
const source = (path: string) => readFileSync(new URL(path, app), "utf8");
const importsGlobals = (path: string) => /^import "(\.\.?\/)+globals\.css";$/m.test(source(path));

test("auth-bundle.css is what the regions of globals.css give (run `pnpm css:auth-bundle` after changing a region)", () => {
  assert.equal(source("auth-bundle.css"), authBundle(fileURLToPath(new URL("globals.css", app)), path => readFileSync(path, "utf8")));
});

const cssImports = (path: string) => [...source(path).matchAll(/^import "([^"]+\.css)";$/gm)].map(([, css]) => css);

test("the root layout imports only the two auth bundles; the root not-found page and the (auth) routes import no CSS", () => {
  assert.deepEqual(cssImports("layout.tsx"), ["@fxp/design-system/auth-bundle.css", "./auth-bundle.css"]);
  assert.deepEqual(cssImports("not-found.tsx"), []);
  const auth = readdirSync(new URL("(auth)/", app), { recursive: true, encoding: "utf8" }).filter(file => file.endsWith(".tsx"));
  assert.deepEqual(auth.filter(file => cssImports(`(auth)/${file}`).length), []);
});

test("every other route group or top-level page imports globals.css in its layout (or its page when it has no layout)", () => {
  const dirs = readdirSync(app, { withFileTypes: true }).filter(entry => entry.isDirectory() && !["api", "(auth)"].includes(entry.name)).map(entry => entry.name);
  const pages = (dir: string) => readdirSync(new URL(`${dir}/`, app), { recursive: true, encoding: "utf8" }).some(file => file.endsWith("page.tsx"));
  const missing = dirs.filter(pages).filter(dir => !(existsSync(new URL(`${dir}/layout.tsx`, app)) ? importsGlobals(`${dir}/layout.tsx`) : importsGlobals(`${dir}/page.tsx`)));
  assert.deepEqual(missing, []);
  assert.ok(dirs.filter(pages).length >= 7, `found the route groups: ${dirs.join(", ")}`);
});
