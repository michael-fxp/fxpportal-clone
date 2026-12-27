import { rmSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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

/** The contact's CV, approved: an editor is assigned only with one (issue #819). */
export async function approvedCv(database: D1Database, contactId: string) {
  await database.prepare(`INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, file_key, file_name, created_at, updated_at)
  VALUES (?, 'x', 'x', 'own', 'approved', 'cv/x.pdf', 'x.pdf', '2026-11-01', '2026-11-01') ON CONFLICT(contact_id) DO UPDATE SET status = 'approved'`).bind(contactId).run();
  await database.prepare("INSERT INTO player_cv_events(contact_id, actor_account_id, from_status, to_status, created_at) VALUES (?, 'player', 'ready_for_player', 'approved', '2026-11-01T00:00:00.000Z')").bind(contactId).run();
}

/**
 * A local D1 database and R2 bucket from wrangler's simulator, with the migrations applied in order.
 * `upTo` stops after that migration file (for example "0007_onboarding_submissions.sql") so a test can seed the older shape first.
 * Each call gets its own fresh database: a copy of a migrated template (see `template`), so a test never sees another test's rows.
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
async function startProxy(path: string): Promise<PortalProxy> {
  for (let attempt = 1; ; attempt++) {
    const start = getPlatformProxy<{ DB: D1Database; PORTAL_FILES: R2Bucket }>({ configPath: resolve("wrangler.jsonc"), persist: { path } });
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

const migrationNames = async (upTo?: string) => (await readdir(resolve("migrations"))).filter(name => name.endsWith(".sql")).sort().filter(name => !upTo || name <= upTo);

/** Every database directory this process made, removed on exit in case a test never disposed its proxy. */
const runDirs = new Set<string>();
process.on("exit", () => { for (const dir of runDirs) rmSync(dir, { recursive: true, force: true }); });

/**
 * Running the 107 migrations takes about 2.7 s and starting workerd about 0.4 s, so applying them for every test made the D1 test files take
 * over 2 minutes. The migrations now run once into a template directory in the temp folder, keyed by a hash of the wrangler config and every
 * migration file up to `upTo`, and each test starts workerd on its own copy. Test files run in separate processes: the template is built in a
 * private directory and renamed into place, so a process that loses the race uses the winner's copy. A changed migration gets a new key.
 */
const templates = new Map<string, Promise<string>>();
const template = (upTo?: string) => {
  const key = upTo ?? "";
  if (!templates.has(key)) templates.set(key, buildTemplate(upTo));
  return templates.get(key)!;
};

async function buildTemplate(upTo?: string) {
  const names = await migrationNames(upTo);
  const hash = createHash("sha256").update(await readFile(resolve("wrangler.jsonc")));
  for (const name of names) hash.update(name).update(await readFile(resolve("migrations", name)));
  const root = join(tmpdir(), "fxp-portal-db"), dir = join(root, hash.digest("hex").slice(0, 24));
  if (await stat(join(dir, ".ready")).then(() => true, () => false)) return dir;
  await mkdir(root, { recursive: true });
  const building = await mkdtemp(join(root, "build-"));
  try {
    const proxy = await startProxy(building);
    try { for (const filename of names) await applyMigrationFile(proxy.env.DB, filename); } finally { await proxy.dispose(); }
    await writeFile(join(building, ".ready"), "");
    await rename(building, dir).catch(() => undefined);
  } finally {
    await rm(building, { recursive: true, force: true });
  }
  return dir;
}

export async function openPortalDb(upTo?: string) {
  const source = await template(upTo);
  const path = await mkdtemp(join(tmpdir(), "fxp-portal-db-run-"));
  runDirs.add(path);
  await cp(source, path, { recursive: true });
  const proxy = await startProxy(path);
  const dispose = proxy.dispose.bind(proxy);
  Object.assign(proxy, { dispose: async () => { await dispose(); runDirs.delete(path); await rm(path, { recursive: true, force: true }); } });
  const database = proxy.env.DB;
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
