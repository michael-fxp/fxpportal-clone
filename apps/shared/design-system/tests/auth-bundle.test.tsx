// Issue #660 (slice 4): the signed-out routes' stylesheet, generated from the auth-bundle regions of the design-system sheets (scripts/auth-bundle.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { authBundle, END, LAYER, scan, START } from "../scripts/auth-bundle";

const styles = new URL("../src/styles/", import.meta.url);
const read = (path: string) => readFileSync(path, "utf8");
const bundle = read(fileURLToPath(new URL("auth-bundle.css", styles)));
const sheets = [...bundle.matchAll(/^\/\* ([\w-]+\.css) \*\/$/gm)].map(([, sheet]) => sheet!);

test("auth-bundle.css is what the regions give (run `pnpm css:auth-bundle` after changing a region)", () => {
  assert.equal(bundle, authBundle(fileURLToPath(new URL("index.css", styles)), read));
});

test("the bundle holds no flag-icons and no sheet of the signed-in app", () => {
  assert.ok(sheets.includes("auth.css") && sheets.includes("base.css"), "the auth shell and the base are in");
  assert.doesNotMatch(bundle, /@import|flag-icons|\.fi-[a-z]{2}\b/);
  const appOnly = ["app.css", "messages.css", "staff-dashboard.css", "search.css", "modal.css", "market.css", "opportunities.css", "home.css", "membership.css", "club-card.css"];
  assert.deepEqual(sheets.filter(sheet => appOnly.includes(sheet)), []);
});

test("the bundle stands alone: every custom property it reads without a fallback is defined in it", () => {
  const defined = new Set([...bundle.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name));
  const used = [...bundle.matchAll(/var\((--[\w-]+)\s*\)/g)].map(([, name]) => name);
  assert.deepEqual([...new Set(used.filter(name => !defined.has(name)))], []);
});

test("everything but @font-face sits in one cascade layer, so the full stylesheet wins wherever both are loaded", () => {
  const outside = bundle.slice(0, bundle.indexOf(`@layer ${LAYER}{`)).replace(/\/\*[\s\S]*?\*\//g, "").replace(/@font-face\{[^}]*\}/g, "").trim();
  assert.equal(outside, "");
  assert.ok(bundle.trimEnd().endsWith("}"));
  assert.equal(bundle.match(/@layer /g)?.length, 1);
  // A layered !important beats an unlayered one, so the bundle's must agree with every other sheet's: only display:none and the reduced-motion resets.
  for (const [, body] of bundle.matchAll(/\{([^{}]*!important[^{}]*)\}/g)) assert.match(body!, /^(display:none!important|transition:none!important;scroll-behavior:auto!important)$/);
});

test("scan: regions are top level, paired and not nested; package imports are skipped", () => {
  assert.deepEqual(scan(`@import "./a.css";@import "pkg/b.css";.x{}${START}.y{color:red}${END}`, "t.css"), [{ kind: "import", target: "./a.css" }, { kind: "region", text: ".y{color:red}" }]);
  assert.throws(() => scan(`@media(x){${START}.y{}${END}}`, "t.css"), /inside a block/);
  assert.throws(() => scan(`${START}.y{}`, "t.css"), /without/);
  assert.throws(() => scan(`${START}${START}.y{}${END}`, "t.css"), /inside a region/);
  assert.throws(() => scan(`.y{}${END}`, "t.css"), /without/);
  assert.equal(scan(`.y{content:"${START}"}`, "t.css").length, 0, "a marker inside a string is text");
});

test("authBundle keeps the order of the imports and lifts @font-face out of the layer", () => {
  const files: Record<string, string> = {
    "/s/index.css": `@import "./one.css";@import "./two.css";`,
    "/s/one.css": `.a{}${START}@font-face{font-family:X;src:url(x.woff2)}.b{}${END}.c{}`,
    "/s/two.css": `${START}.d{}${END}`,
  };
  const out = authBundle("/s/index.css", path => files[path]!);
  assert.match(out, /@font-face\{font-family:X;src:url\(x\.woff2\)\}\n@layer fxp-auth\{\n\/\* one\.css \*\/\n\.b\{\}\n\/\* two\.css \*\/\n\.d\{\}\n\}\n$/);
});
