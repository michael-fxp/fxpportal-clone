import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { serializeSignedCookie } from "better-call";
import { getPlatformProxy } from "wrangler";
import { librarySecret } from "../src/server/better-auth";

/**
 * A migration's statements: `--` comments dropped and the text split at each `;`, both only outside a quoted string, as wrangler does.
 * Issue #462: seed rows (migration 0097) hold text such as 'Housing; meals'.
 */
export function splitSql(sql: string): string[] {
  const statements: string[] = [];
  let current = "", quote: string | null = null;
  for (let index = 0; index < sql.length; index++) {
    const char = sql[index];
    if (quote) { current += char; if (char === quote) quote = null; continue; }
    if (char === "'" || char === '"') { quote = char; current += char; continue; }
    if (char === "-" && sql[index + 1] === "-") { while (index < sql.length && sql[index] !== "\n") index++; current += "\n"; continue; }
    if (char === ";") { statements.push(current); current = ""; continue; }
    current += char;
  }
  statements.push(current);
  return statements.map(statement => statement.trim()).filter(Boolean);
}

/** Runs one migration file as the D1 migrations would: comments stripped, statements run in one batch. */
export async function applyMigrationFile(database: D1Database, filename: string) {
  const sql = await readFile(resolve("migrations", filename), "utf8");
  await database.batch(splitSql(sql).map(statement => database.prepare(statement)));
}

/**
 * A local D1 database and R2 bucket from wrangler's simulator, with the migrations applied in order.
 * `upTo` stops after that migration file (for example "0007_onboarding_submissions.sql") so a test can seed the older shape first.
 * Each call gets a fresh, non-persistent database.
 */
type PortalProxy = Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database; PORTAL_FILES: R2Bucket }>>>;

const withLimit = <T>(work: Promise<T>, ms: number, label: string) => new Promise<T>((done, fail) => {
  const timer = setTimeout(() => fail(new Error(`${label} took over ${ms} ms`)), ms);
  work.then(value => { clearTimeout(timer); done(value); }, error => { clearTimeout(timer); fail(error); });
});

/**
 * Starts wrangler's simulator with a time limit and one retry. When several test runs share the machine, a workerd start can stall
 * with no pending handle, and node:test then waits forever on that promise. A stalled start is abandoned (disposed when it settles).
 * `dispose` is bounded too, because a workerd that already exited can leave it pending.
 */
async function startProxy(): Promise<PortalProxy> {
  for (let attempt = 1; ; attempt++) {
    const start = getPlatformProxy<{ DB: D1Database; PORTAL_FILES: R2Bucket }>({ configPath: resolve("wrangler.jsonc"), persist: false });
    try {
      const proxy = await withLimit(start, 30_000, "wrangler simulator start");
      const dispose = proxy.dispose.bind(proxy);
      return Object.assign(proxy, { dispose: () => withLimit(dispose(), 15_000, "wrangler simulator dispose").catch(() => undefined) });
    } catch (error) {
      start.then(late => late.dispose(), () => undefined);
      if (attempt >= 2) throw error;
    }
  }
}

export async function openPortalDb(upTo?: string) {
  const proxy = await startProxy();
  const database = proxy.env.DB;
  const names = (await readdir(resolve("migrations"))).filter(name => name.endsWith(".sql")).sort().filter(name => !upTo || name <= upTo);
  for (const filename of names) await applyMigrationFile(database, filename);
  return { proxy, database, files: proxy.env.PORTAL_FILES };
}

/** Test fixtures insert accounts with a hash after the migrations ran. This carries those hashes over as migration 0023 does for rows that were there (plan 0081). */
export const carryOverPasswords = (database: D1Database) => database.prepare("INSERT OR IGNORE INTO credential(id,accountId,providerId,userId,password) SELECT 'backfill:'||id,id,'credential',id,password_hash FROM account WHERE password_hash IS NOT NULL AND password_reset_required=0").run();

/** The secret a local run uses when none is set. A test whose bindings say another environment passes this, so the cookies its local sign-in made still verify. */
export const TEST_SECRET = librarySecret("local", undefined, "test");

/** A session row and its signed cookie, without a sign-in, for a test that only needs someone signed in. */
export async function sessionCookieFor(database: D1Database, userId: string, appUrl = "http://localhost:3000") {
  const token = crypto.randomUUID();
  await database.prepare("INSERT INTO session(id,expiresAt,token,userId) VALUES (?,?,?,?)").bind(crypto.randomUUID(), new Date(Date.now() + 86_400_000).toISOString(), token, userId).run();
  return (await serializeSignedCookie(`${appUrl.startsWith("https:") ? "__Secure-" : ""}better-auth.session_token`, token, TEST_SECRET)).split(";")[0];
}
