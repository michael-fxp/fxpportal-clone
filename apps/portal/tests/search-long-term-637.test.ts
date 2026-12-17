import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { listUsers } from "../src/server/users";
import { containsSql } from "../src/server/sql-text";
import { openPortalDb } from "./portal-db";

/*
 * Issue #637: Cloudflare D1 refuses a LIKE or GLOB pattern over 50 bytes ("LIKE or GLOB pattern too complex"), so a staff search box built on `%<term>%` failed for a long term.
 * Every substring search now uses `containsSql` (instr), which takes any length and treats `%` and `_` as plain characters.
 */
const CONTEXT = Symbol.for("__cloudflare-context__");
async function withDatabase<T>(database: D1Database, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { DB: database }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}

test("Users search: a 120-character term is not a server error, a long email finds its row, a short term and the wildcard characters work as plain text", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const longEmail = `${"u".repeat(100)}@example.test`, add = (id: string, name: string, email: string) =>
      database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,password_reset_required) VALUES (?,?,?,1,'staff','active',0,0)").bind(id, name, email).run();
    await add("u-long", "Long Address", longEmail);
    await add("u-ann", "Ann Staff", "ann@example.test");
    await add("u-pct", "Percy 100% Fit", "percy@example.test");
    const ids = async (q: string) => (await withDatabase(database, () => listUsers(q, "", "", 1))).rows.map(row => row.id).sort();
    assert.deepEqual(await ids(longEmail.toUpperCase()), ["u-long"], "a 113-character term finds its row, any case");
    assert.deepEqual(await ids("z".repeat(120)), [], "a 120-character term that matches nothing is an empty list");
    assert.deepEqual(await ids("ann@"), ["u-ann"], "a short term works as before");
    assert.deepEqual(await ids("100%"), ["u-pct"], "% is a plain character");
    assert.deepEqual(await ids("%"), ["u-pct"], "and not a wildcard");
    assert.deepEqual(await ids("_"), [], "nor is _");
  } finally { await proxy.dispose(); }
});

test("containsSql matches what LIKE did for ordinary terms: case-insensitive for A-Z only, no accent folding, a NULL column never matches", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const find = async (text: string | null, term: string) => (await database.prepare(`SELECT ${containsSql("?1", "?2")} AS hit`).bind(text, term).first<{ hit: number | null }>())?.hit === 1;
    assert.equal(await find("Alice Smith", "ICE S"), true);
    assert.equal(await find("Álvaro", "ÁLVARO"), true, "Á as stored, LVARO folded");
    assert.equal(await find("Álvaro", "álvaro"), false, "SQLite does not fold á to Á, as with LIKE");
    assert.equal(await find("100% Fit", "0% F"), true);
    assert.equal(await find("abc", "a_c"), false, "_ is not a wildcard");
    assert.equal(await find(null, "a"), false);
    assert.equal(await find("x".repeat(200), "x".repeat(150)), true, "no length limit");
  } finally { await proxy.dispose(); }
});

/** Every file under `dir`, as a path relative to `root`. */
function sourceFiles(dir: string, root = dir): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path, root) : /\.(ts|tsx)$/.test(name) ? [path.slice(root.length + 1)] : [];
  });
}

/** Files whose LIKE binds a value they build from a short, validated id (see the file), so it stays far under the limit. */
const BOUND_LIKE_ALLOWED = new Map([
  ["server/video-files.ts", "binds `videos/%/<32 hex characters and an extension>`, under 50 bytes"],
  ["server/payment-flow-seed.ts", "the staging seed script deletes its own rows by seed ids it generated, a short `%:<seed id>%`"],
]);

test("source guard: no query binds a LIKE or GLOB pattern, so no search or key lookup can pass D1's 50-byte limit (use containsSql or startsWithSql)", () => {
  const root = new URL("../src", import.meta.url).pathname, offenders: string[] = [];
  for (const file of sourceFiles(root)) {
    if (BOUND_LIKE_ALLOWED.has(file)) continue;
    readFileSync(join(root, file), "utf8").split("\n").forEach((line, index) => { if (/\b(LIKE|GLOB)\s+(\?\d*|:\w+|\$\d+|\$\{)/i.test(line)) offenders.push(`${file}:${index + 1}`); });
  }
  assert.deepEqual(offenders, [], "a LIKE or GLOB with a bound or interpolated pattern fails on a long value in D1; use containsSql / startsWithSql from server/sql-text.ts");
  for (const [file, reason] of BOUND_LIKE_ALLOWED) assert.match(readFileSync(join(root, file), "utf8"), /\bLIKE\s+(\?|\$\{)/i, `${file} no longer binds a LIKE (${reason}): drop it from the allow list`);
});
