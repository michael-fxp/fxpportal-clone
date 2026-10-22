import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getPlatformProxy } from "wrangler";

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
