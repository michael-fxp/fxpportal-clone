// Issue #647: Geist and Geist Mono are self-hosted. No stylesheet asks Google Fonts, every @font-face file exists, and the preload is the file the CSS uses.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GeistPreload } from "../src";

const styles = new URL("../src/styles/", import.meta.url);
const base = readFileSync(new URL("base.css", styles), "utf8");
const faces = [...base.matchAll(/@font-face\{([^}]*)\}/g)].map(([, body]) => ({
  family: /font-family:"([^"]+)"/.exec(body!)?.[1],
  url: /src:url\("([^"]+)"\)/.exec(body!)?.[1],
  range: /unicode-range:([^;}]+)/.exec(body!)?.[1],
  body: body!,
}));
const files = (family: string) => faces.filter(face => face.family === family && face.url).map(face => face.url!);

test("no stylesheet in the design system or the portal asks Google Fonts", () => {
  const roots = [styles, new URL("../../../portal/src/", import.meta.url)];
  const css = roots.flatMap(root => readdirSync(root, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith(".css")).map(file => [file, readFileSync(new URL(file, root), "utf8")] as const));
  assert.ok(css.length > 50, "found the stylesheets");
  assert.deepEqual(css.filter(([, text]) => /fonts\.(googleapis|gstatic)\.com/.test(text)).map(([file]) => file), []);
});

test("Geist and Geist Mono each have a latin and an ext file, all present, variable 100-900, with the OFL beside them", () => {
  assert.deepEqual(files("Geist"), ["../assets/fonts/geist-ext.woff2", "../assets/fonts/geist-latin.woff2"]);
  assert.deepEqual(files("Geist Mono"), ["../assets/fonts/geist-mono-ext.woff2", "../assets/fonts/geist-mono-latin.woff2"]);
  for (const face of faces.filter(face => face.url)) {
    assert.ok(existsSync(new URL(face.url!, styles)), `${face.url} exists`);
    assert.match(face.body, /font-weight:100 900;font-style:normal;font-display:/);
    assert.ok(face.range, `${face.url} has a unicode-range`);
  }
  // The latin file is declared last, so it wins the characters both ranges list (U+0304, U+0308, U+0329), as in Google's CSS.
  assert.match(faces.find(face => face.url?.endsWith("/geist-latin.woff2"))!.range!, /^U\+0000-00FF,/);
  assert.ok(existsSync(new URL("../src/assets/fonts/OFL.txt", import.meta.url)));
});

test("Geist Auth is the Geist files with font-display optional, for the signed-out auth shell only; every other face swaps (#735)", () => {
  const rest = (family: string) => faces.filter(face => face.family === family).map(({ url, range }) => ({ url, range }));
  assert.deepEqual(rest("Geist Auth"), rest("Geist"));
  const display = faces.filter(face => face.url).map(face => [face.family, /font-display:(\w+)/.exec(face.body)?.[1]]);
  assert.deepEqual(display, [["Geist", "swap"], ["Geist", "swap"], ["Geist Auth", "optional"], ["Geist Auth", "optional"], ["Geist Mono", "swap"], ["Geist Mono", "swap"]]);

  const stack = (sheet: string, rule: string) => new RegExp(`^${rule}\\{[^}]*--font:([^;}]+)`, "m").exec(readFileSync(new URL(sheet, styles), "utf8"))?.[1];
  assert.equal(stack("auth.css", "\\.auth-shell:not\\(\\.auth-shell--signed-in\\)"), stack("onboarding.css", ":root")!.replace('"Geist"', '"Geist Auth"'));
  const roots = [styles, new URL("../../../portal/src/", import.meta.url)];
  const named = roots.flatMap(root => readdirSync(root, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith(".css") && readFileSync(new URL(file, root), "utf8").includes('"Geist Auth"')));
  assert.deepEqual(named.sort(), ["auth-bundle.css", "auth.css", "base.css"], "no other sheet names the family");
});

test("the fallback faces are local fonts resized to Geist, and the font tokens list them right after Geist", () => {
  for (const family of ["Geist Fallback", "Geist Mono Fallback"]) {
    const face = faces.find(face => face.family === family);
    assert.ok(face, family);
    assert.match(face.body, /src:local\("[^"]+"\)/);
    assert.match(face.body, /size-adjust:[\d.]+%;ascent-override:[\d.]+%;descent-override:[\d.]+%;line-gap-override:0%/);
  }
  const tokens = readFileSync(new URL("onboarding.css", styles), "utf8");
  assert.match(tokens, /--font:"Geist","Geist Fallback",/);
  assert.match(tokens, /--font-mono:"Geist Mono","Geist Mono Fallback",/);
});

test("GeistPreload preloads the latin Geist file that base.css declares, as a CORS font", () => {
  const html = renderToStaticMarkup(createElement(GeistPreload));
  const href = /href="([^"]+)"/.exec(html)![1]!;
  assert.match(html, /^<link rel="preload" as="font" type="font\/woff2" href="[^"]+" crossorigin="anonymous"\/>$/);
  assert.equal(fileURLToPath(href), fileURLToPath(new URL("../assets/fonts/geist-latin.woff2", styles)));
});
