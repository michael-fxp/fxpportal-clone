import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { AUTH_HERO_FILES, AUTH_WALL_FILES } from "../src/components/portal-auth-layout";

// Issue #660, slice 3: public/_headers, read by Workers static assets, makes content-hashed files immutable for a year and nothing else.

const PUBLIC = join(import.meta.dirname, "../public");
const IMMUTABLE = "public, max-age=31536000, immutable";

/** The rules of a `_headers` file: a path pattern line, then its indented `Name: value` lines. `#` starts a comment. */
function parseHeaders(source: string): { pattern: string; headers: Record<string, string> }[] {
  const rules: { pattern: string; headers: Record<string, string> }[] = [];
  for (const line of source.split("\n")) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) { rules.push({ pattern: line.trim(), headers: {} }); continue; }
    const [name, ...value] = line.trim().split(":");
    rules.at(-1)!.headers[name.trim().toLowerCase()] = value.join(":").trim();
  }
  return rules;
}
const rules = parseHeaders(readFileSync(join(PUBLIC, "_headers"), "utf8"));
/** Cloudflare's matching for the patterns used here: `*` (a splat) matches any characters, `/` included; the rest is literal. */
const matches = (pattern: string, path: string) => new RegExp(`^${pattern.split("*").map(part => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`).test(path);
const cacheControl = (path: string) => rules.filter(rule => matches(rule.pattern, path)).map(rule => rule.headers["cache-control"]).at(-1) ?? null;

test("the rules: /_next/static/* and the hero files (photo and wall), each immutable for a year, with no placeholders or other headers", () => {
  assert.deepEqual(rules, [{ pattern: "/_next/static/*", headers: { "cache-control": IMMUTABLE } }, { pattern: "/auth-hero-*", headers: { "cache-control": IMMUTABLE } }]);
  for (const { pattern } of rules) assert.ok(!pattern.includes(":"), `${pattern}: no :placeholder (the matcher above does not model it)`);
});

test("Next.js build files are immutable; pages, API routes and other /_next paths are not", () => {
  for (const path of ["/_next/static/chunks/4bd1b696-1a2b3c.js", "/_next/static/css/aa530469f6c6fa63.css", "/_next/static/media/geist.3f2a.woff2", "/_next/static/AbCbuildId/_buildManifest.js"]) {
    assert.equal(cacheControl(path), IMMUTABLE, path);
  }
  for (const path of ["/", "/login", "/privacy", "/api/health", "/_next/image", "/_next/data/x.json", "/next/static/a.js", "/x/_next/static/a.js", "/favicon.ico"]) assert.equal(cacheControl(path), null, path);
});

test("every file in public/ that a rule makes immutable has its content hash in its name; the rest (favicon, pdf.js worker, manual, og) keep the default", () => {
  const files = readdirSync(PUBLIC, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile() && entry.name !== "_headers")
    .map(entry => `/${join(entry.parentPath, entry.name).slice(PUBLIC.length + 1)}`);
  const immutable = files.filter(path => cacheControl(path) !== null);
  for (const path of immutable) {
    const hash = createHash("sha256").update(readFileSync(join(PUBLIC, path))).digest("hex").slice(0, 8);
    const expected = path.replace(/^(.*?)(?:\.[0-9a-f]{8})?(\.[^.]+)$/, `$1.${hash}$2`);
    assert.equal(path, expected, `${path} changed: rename it to ${expected} (and update its users)`);
  }
  assert.deepEqual(immutable.sort(), [...Object.values(AUTH_HERO_FILES).flatMap(Object.values), ...Object.values(AUTH_WALL_FILES)].map(name => `/${name}`).sort(), "the immutable files are the hero photo and the wall behind it, all of them in use");
  for (const path of ["/favicon.ico", "/login-bg.jpg"]) assert.ok(files.includes(path) && cacheControl(path) === null, path);
});
