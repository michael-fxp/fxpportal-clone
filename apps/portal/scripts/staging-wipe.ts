/**
 * Empties staging of its data (plan 0081, Stage 5a): all rows of the portal database, children first, except `d1_migrations`; the engine's two tables; every object in the bucket. The schema stays, so the next deploy applies only what is new.
 * Destructive, and the deleted rows are not kept: gate 2 needs its own yes for this. Staging only; anything else is refused before any configuration is read. Prints table names and counts only.
 *
 *   pnpm staging:wipe                   a dry run: counts what it would delete, changes nothing
 *   pnpm staging:wipe --yes             the wipe
 *   pnpm staging:wipe --yes --rehearse DIR   the same on wrangler's local simulator in DIR; nothing reaches Cloudflare
 *
 * Afterwards: `pnpm staging:check --expect-empty`. Purge the staging queues by hand if they hold anything (`wrangler queues purge`).
 */
import { ENGINE_TABLES, parentFirst, quoteIdentifier, referencesOf, wipeableTables } from "../src/lib/staging-data";
import { countRows, flag, isEntry, runMain, stagingTarget } from "./lib/staging-target";
import type { Bucket, Target } from "./lib/staging-target";

export type WipeSummary = { tables: Record<string, number>; engine: Record<string, number>; objects: number; wiped: boolean };

export async function wipe(target: Target, bucket: Bucket, options: { yes: boolean; log?: (line: string) => void }): Promise<WipeSummary> {
  const log = options.log ?? ((line: string) => console.log(line));
  const rows = await target.query("portal", "SELECT name,sql FROM sqlite_master WHERE type='table'") as { name: string; sql: string | null }[];
  const names = wipeableTables(rows.map(row => row.name));
  const tables = await countRows(target, "portal", names), engine = await countRows(target, "engine", ENGINE_TABLES), keys = await bucket.keys();
  const total = Object.values(tables).reduce((sum, n) => sum + n, 0);
  log(`Portal database: ${total} rows in ${names.length} tables. Engine: ${Object.values(engine).reduce((sum, n) => sum + n, 0)} rows. Bucket: ${keys.length} objects.`);
  for (const [name, n] of Object.entries(tables)) if (n) log(`  ${name}: ${n}`);
  if (!options.yes) { log("Dry run: nothing changed. --yes deletes all of this; the deleted rows are not kept."); return { tables, engine, objects: keys.length, wiped: false }; }
  // D1 checks foreign keys per statement, so children go first.
  const order = parentFirst(rows.filter(row => names.includes(row.name)).map(row => ({ name: row.name, references: referencesOf(row.name, row.sql ?? "") }))).reverse();
  await target.execute("portal", order.map(name => `DELETE FROM ${quoteIdentifier(name)};`).join("\n"));
  await target.execute("engine", ENGINE_TABLES.map(name => `DELETE FROM ${quoteIdentifier(name)};`).join("\n"));
  for (const key of keys) await bucket.remove(key);
  log(`Wiped: ${total} portal rows, ${keys.length} objects. d1_migrations and the schema stay. Now run: pnpm staging:check --expect-empty`);
  return { tables, engine, objects: keys.length, wiped: true };
}

if (isEntry(import.meta.url)) runMain(async () => {
  const args = process.argv.slice(2), { target, bucket, dispose } = stagingTarget(args);
  try { await wipe(target, await bucket(), { yes: flag(args, "--yes") }); return 0; } finally { await dispose(); }
});
