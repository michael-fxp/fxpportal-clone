/**
 * Issue #660 (slice 4): the signed-out pages' stylesheet. The `(auth)` routes need about 6% of the full stylesheet, so they load a copy of only those rules:
 * every top-level region between `/* auth-bundle:start *\/` and `/* auth-bundle:end *\/` in an entry sheet and the sheets it imports (relative `@import`s, in
 * order; package imports such as flag-icons are skipped). The copy keeps the full sheet's order, so the cascade on a signed-out page is the full sheet's.
 *
 * Everything but `@font-face` goes in `@layer fxp-auth`. Unlayered rules beat layered ones, so wherever the full sheet is also loaded (every signed-in page, and
 * after a client navigation from `(auth)` into the app) the full sheet decides every value, as it did before the split, whatever order the two were inserted in.
 *
 *   tsx scripts/auth-bundle.ts <entry.css> <out.css>           write the copy (the design system: src/styles/index.css -> src/styles/auth-bundle.css)
 *   tsx scripts/auth-bundle.ts <entry.css> <out.css> --check   exit 1 when <out.css> is not what the regions give
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

export const START = "/* auth-bundle:start */";
export const END = "/* auth-bundle:end */";
export const LAYER = "fxp-auth";

type Piece = { kind: "import"; target: string } | { kind: "region"; text: string };

/** The relative `@import`s and the marked regions of one sheet, in source order. Markers must be top level, paired and not nested. */
export function scan(css: string, file: string): Piece[] {
  const pieces: Piece[] = [];
  let depth = 0, open = -1;
  for (let at = 0; at < css.length;) {
    if (css.startsWith("/*", at)) {
      const close = css.indexOf("*/", at + 2);
      if (close < 0) throw new Error(`${file}: unclosed comment`);
      const comment = css.slice(at, close + 2);
      if (comment === START || comment === END) {
        if (depth !== 0) throw new Error(`${file}: ${comment} inside a block; the regions are top level only`);
        if (comment === START) { if (open >= 0) throw new Error(`${file}: ${START} inside a region`); open = close + 2; }
        else { if (open < 0) throw new Error(`${file}: ${END} without ${START}`); pieces.push({ kind: "region", text: css.slice(open, at).trim() }); open = -1; }
      }
      at = close + 2;
      continue;
    }
    const char = css[at]!;
    if (char === "\"" || char === "'") { const close = css.indexOf(char, at + 1); at = close < 0 ? css.length : close + 1; continue; }
    if (char === "{") depth++;
    else if (char === "}") depth--;
    else if (depth === 0 && open < 0 && css.startsWith("@import", at)) {
      const end = css.indexOf(";", at);
      const target = /^@import\s+(?:url\()?["']([^"']+)["']/.exec(css.slice(at, end))?.[1];
      if (target?.startsWith(".")) pieces.push({ kind: "import", target });
      at = end + 1;
      continue;
    }
    at++;
  }
  if (open >= 0) throw new Error(`${file}: ${START} without ${END}`);
  if (depth !== 0) throw new Error(`${file}: unbalanced braces`);
  return pieces;
}

/** Top-level `@font-face` blocks out of a region (they stay outside the layer), and the rest. */
function splitFaces(text: string): { faces: string[]; rest: string } {
  const faces: string[] = [];
  let rest = "", at = 0;
  for (const match of text.matchAll(/@font-face\s*\{[^}]*\}/g)) { faces.push(match[0]); rest += text.slice(at, match.index); at = match.index + match[0].length; }
  return { faces, rest: (rest + text.slice(at)).trim() };
}

/** The bundle for `entry`: its regions and those of the sheets it imports, in order, each under a comment naming its sheet. `read` gets an absolute path. */
export function authBundle(entry: string, read: (path: string) => string): string {
  const faces: string[] = [], sections: string[] = [], seen = new Set<string>();
  const root = dirname(entry);
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const regions: string[] = [];
    for (const piece of scan(read(file), relative(root, file))) {
      if (piece.kind === "import") visit(resolve(dirname(file), piece.target));
      else { const split = splitFaces(piece.text); faces.push(...split.faces); if (split.rest) regions.push(split.rest); }
    }
    if (regions.length) sections.push(`/* ${relative(root, file)} */\n${regions.join("\n")}`);
  };
  visit(entry);
  const name = basename(entry);
  return [
    `/* Generated from the auth-bundle regions of ${name} and the sheets it imports (issue #660). Do not edit: change the regions in the source sheets, then run the`,
    `   css:auth-bundle script of this package. The portal's root layout loads it on every route; only the signed-out (auth) routes and the 404 load nothing else. */`,
    ...faces,
    `@layer ${LAYER}{`,
    ...sections,
    "}",
    "",
  ].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.dirname ?? dirname(new URL(import.meta.url).pathname), "auth-bundle.ts")) {
  const [entry, out, flag] = process.argv.slice(2);
  if (!entry || !out) { console.error("usage: tsx scripts/auth-bundle.ts <entry.css> <out.css> [--check]"); process.exit(2); }
  const next = authBundle(resolve(entry), path => readFileSync(path, "utf8"));
  if (flag === "--check") {
    let current = "";
    try { current = readFileSync(out, "utf8"); } catch { /* missing */ }
    if (current !== next) { console.error(`${out} is out of date: run the css:auth-bundle script.`); process.exit(1); }
  } else writeFileSync(out, next);
  console.log(`${flag === "--check" ? "checked" : "wrote"} ${join(out)} (${next.length} bytes)`);
}
