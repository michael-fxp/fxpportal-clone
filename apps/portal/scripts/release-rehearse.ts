/**
 * Migration rehearsal (issue #349, PRD story 34). Local only: it never reaches Cloudflare.
 *
 *   pnpm --filter @fxp/portal release:rehearse --export <file.sql> [--expect-pending 60]
 *
 * Give it a separate read-only export of the portal database (made with the export command of `wrangler d1` for the rehearsal, kept encrypted, outside the repo). It:
 * 1. loads the export into a fresh, empty temporary state folder (`--persist-to`), and prints the pending migration count (with --expect-pending, a different count fails);
 * 2. applies the migrations locally and compares the row count of every table that existed before. Only `player_contacts` may grow, and only through 0028's `skipped-` backfill;
 * 3. checks that the migration ledger gains exactly the pending count, that `country_regions` matches `country_regions_addendum_backup` as 0059 maps it, and that
 *    `player_goals` and `payment_plans` rows have `regions_json`, `struggles_json` and `vat_state`;
 * 4. deletes the temporary folder, also after a failure. Exit code 1 on any difference.
 */
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { COUNTRY_REGIONS_SQL, GROWS_BY_BACKFILL, SKIPPED_CONTACTS_SQL, UNSET_GOALS_SQL, countryRegionsCheck, exitCode, isInside, ledgerCheck, pendingMigrations, renderReport, rowCountChecks, unsetColumnsCheck } from "../src/lib/release-checks";
import type { Check, Section } from "../src/lib/release-checks";
import { redact } from "../src/lib/staging-data";
import { isEntry, runMain } from "./lib/staging-target";
import { PORTAL_DIR, REPO_ROOT, countTables, localPortal, optionOf, wranglerRunner } from "./lib/release-target";
import type { Runner } from "./lib/release-target";

export type RehearseDeps = {
  run: Runner;
  repoRoot: string;
  /** A new, empty folder outside the repo. */
  makeFolder: () => string;
  removeFolder: (folder: string) => void;
  migrationFiles: () => string[];
  expectPending?: number;
};

export const defaultDeps = (args: readonly string[]): RehearseDeps => ({
  run: wranglerRunner(),
  repoRoot: realpathSync.native(REPO_ROOT),
  makeFolder: () => mkdtempSync(join(realpathSync(tmpdir()), "fxp-rehearse-")),
  removeFolder: folder => rmSync(folder, { recursive: true, force: true }),
  migrationFiles: () => readdirSync(resolve(PORTAL_DIR, "migrations")),
  expectPending: optionOf(args, "--expect-pending") === undefined ? undefined : Number(optionOf(args, "--expect-pending")),
});

const one = (rows: Record<string, unknown>[] | null) => rows ? Number(rows[0]?.n ?? 0) : null;

/** The rehearsal as Markdown, and the exit code. The temporary folder is gone when this returns. */
export async function rehearse(exportFile: string | undefined, deps: RehearseDeps): Promise<{ markdown: string; code: number }> {
  if (!exportFile?.trim()) throw new Error("Give --export <file.sql>: an export of the portal database (the export command of wrangler d1).");
  const file = resolve(exportFile.trim());
  if (!existsSync(file)) throw new Error(`No export at ${file}.`);
  if (isInside(realpathSync.native(file).toLowerCase(), deps.repoRoot.toLowerCase())) throw new Error("Refusing an export inside the repo: it holds personal data. Keep it encrypted, outside the repo.");
  const folder = deps.makeFolder();
  if (isInside(folder, deps.repoRoot)) { deps.removeFolder(folder); throw new Error("Refusing a temporary folder inside the repo."); }
  const sections: Section[] = [];
  try {
    const db = localPortal(deps.run, folder);
    const loaded = await db.load(file);
    if (loaded.status !== 0) throw new Error(`The export did not load: ${redact(`${loaded.stderr}\n${loaded.stdout}`)}.`);
    const hasTable = async (name: string) => (one(await db.query(`SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='${name}'`)) ?? 0) > 0;
    const ledger = async () => await hasTable("d1_migrations") ? (await db.query("SELECT name FROM d1_migrations ORDER BY id"))?.map(row => String(row.name)) ?? null : [];
    const skipped = async () => await hasTable(GROWS_BY_BACKFILL) ? one(await db.query(SKIPPED_CONTACTS_SQL)) : 0;

    const appliedBefore = await ledger(), before = await countTables(db.query), skippedBefore = await skipped();
    if (appliedBefore === null || before === null || skippedBefore === null) throw new Error("The loaded export could not be read.");
    const pending = pendingMigrations(deps.migrationFiles(), appliedBefore);
    const pendingCheck: Check = deps.expectPending !== undefined && deps.expectPending !== pending.length
      ? { name: "pending migrations", status: "fail", detail: `${pending.length}, expected ${deps.expectPending}` }
      : { name: "pending migrations", status: "info", detail: pending.length ? `${pending.length} (${pending[0]} to ${pending[pending.length - 1]})` : "0" };
    sections.push({ heading: "Before", checks: [pendingCheck, { name: "tables", status: "info", detail: String(before.length) }, { name: "migration ledger", status: "info", detail: String(appliedBefore.length) }] });

    const migrated = await db.migrate();
    const apply: Check = migrated.status === 0 ? { name: "apply migrations locally", status: "pass", detail: "applied" } : { name: "apply migrations locally", status: "fail", detail: redact(`${migrated.stderr}\n${migrated.stdout}`) };
    const appliedAfter = await ledger(), after = await countTables(db.query), skippedAfter = await skipped();
    const checks: Check[] = [apply];
    checks.push(appliedAfter === null ? { name: "migration ledger", status: "fail", detail: "could not be read" } : ledgerCheck(appliedBefore.length, appliedAfter.length, pending.length));
    if (after === null || skippedAfter === null) checks.push({ name: "row counts", status: "fail", detail: "could not be read after the migrations" });
    else checks.push(...rowCountChecks(Object.fromEntries(before), Object.fromEntries(after), skippedAfter - skippedBefore));
    const regions = await db.query(COUNTRY_REGIONS_SQL), goals = await db.query(UNSET_GOALS_SQL);
    checks.push(countryRegionsCheck(regions?.[0] ? { current: Number(regions[0].current), backup: Number(regions[0].backup), mismatched: Number(regions[0].mismatched) } : null));
    checks.push(unsetColumnsCheck(goals?.[0] ? { goals: Number(goals[0].goals), plans: Number(goals[0].plans) } : null));
    sections.push({ heading: "After the migrations", checks, note: "Every table that existed before keeps its row count. Only player_contacts may grow, through the skipped- backfill (0028)." });
  } finally { deps.removeFolder(folder); }
  sections.push({ heading: "Clean-up", checks: [{ name: "temporary state folder", status: "pass", detail: "deleted" }] });
  return { markdown: renderReport("Migration rehearsal (local)", sections), code: exitCode(sections) };
}

if (isEntry(import.meta.url)) runMain(async () => {
  const args = process.argv.slice(2);
  const { markdown, code } = await rehearse(optionOf(args, "--export"), defaultDeps(args));
  console.log(markdown);
  return code;
});
