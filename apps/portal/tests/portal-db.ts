import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { serializeSignedCookie } from "better-call";
import { getPlatformProxy } from "wrangler";
import { librarySecret } from "../src/server/better-auth";

/** Runs one migration file as the D1 migrations would: comments stripped, statements run in one batch. */
export async function applyMigrationFile(database: D1Database, filename: string) {
  const sql = await readFile(resolve("migrations", filename), "utf8");
  await database.batch(sql.replace(/--[^\n]*/g, "").split(";").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
}

/**
 * A local D1 database and R2 bucket from wrangler's simulator, with the migrations applied in order.
 * `upTo` stops after that migration file (for example "0007_onboarding_submissions.sql") so a test can seed the older shape first.
 * Each call gets a fresh, non-persistent database.
 */
export async function openPortalDb(upTo?: string) {
  const proxy = await getPlatformProxy<{ DB: D1Database; PORTAL_FILES: R2Bucket }>({ configPath: resolve("wrangler.jsonc"), persist: false });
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
