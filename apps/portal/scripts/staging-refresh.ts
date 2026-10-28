/**
 * Refreshes staging with a copy of production (plan 0055, item 9). It reads production and writes only to staging.
 *
 *   pnpm staging:refresh                       a dry run: names what it would do, reads and writes nothing
 *   pnpm staging:refresh --yes                 the refresh
 *   pnpm staging:refresh --yes --rehearse DIR  the same against wrangler's local simulator, with state in DIR (a copy of wrangler.jsonc is made there); nothing reaches Cloudflare
 *
 * What it does:
 *   1. Exports portal-db-production (`wrangler d1 export`, one consistent snapshot) to a private temporary folder.
 *   2. Drops every table of portal-db-staging, children first, and recreates the exported schema, so a refresh is a full replace (d1_migrations comes along, so the
 *      next staging deploy applies whatever migrations are newer than production).
 *   3. Loads the rows table by table, parents first: D1 checks foreign keys per statement, so a plain import fails. The tables of live sign-ins and one-time tokens
 *      (session, sign_in_sessions, auth_tokens, verification, auth_rate_limits) are created empty; accounts and their password hashes are copied.
 *   4. Compares the row count of every table in staging with the export, and the index names.
 *   5. Copies the receipts: the keys come from onboarding_submissions.files_json; each object goes from portal-files-production to portal-files-staging under the
 *      same key, and its size and sha256 are compared in both buckets.
 *   The search index is not copied: the admin's seed button fills it from GHL (staging has no cron).
 *
 * Safety: it refuses to run unless the target is the -staging database and bucket of wrangler.jsonc's env.staging and shares nothing with production. The only
 * commands that touch production are `d1 export` and `r2 object get`. The folder with the export is deleted at the end, also on failure. Nothing personal is printed:
 * only table names, counts, a checksum of the receipt manifest and one redacted line of a wrangler error.
 * The copy holds real players' personal details, so run it only once Cloudflare Access protects portal-staging. GHL writes are skipped there and email is off.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { unstable_readConfig } from "wrangler";
import {
  assertStagingEnv, assertStagingTarget, countQuery, dropStatements, isInternalTable, loadFiles, parseExport, planRefresh, receiptKeys, redact, referencesOf,
} from "../src/lib/staging-refresh";
import type { RefreshPlan, Side } from "../src/lib/staging-refresh";

export type Result = { status: number | null; stdout: string; stderr: string };
/** Runs wrangler with these arguments. The tests pass a fake; the script passes the real one. */
export type Runner = (args: string[]) => Result;
export type Options = { yes: boolean; env?: string; rehearse?: string; wrangler?: Runner; log?: (line: string) => void; configPath?: string };
export type Summary = { ok: boolean; tables: number; rows: number; receipts: { copied: number; verified: number; failed: number }; problems: string[] };

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

function realWrangler(cwd: string): Runner {
  const bin = resolve(cwd, "node_modules/.bin/wrangler");
  return args => {
    const result = spawnSync(bin, args, { cwd, encoding: "utf8", maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
    return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };
}

/** The rows of a `d1 execute --json` answer. */
function rowsOf(stdout: string): Record<string, unknown>[] {
  const start = stdout.search(/[[{]/);
  const parsed = JSON.parse(stdout.slice(Math.max(0, start))) as { results?: Record<string, unknown>[] }[] | { results?: Record<string, unknown>[] };
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  return first?.results ?? [];
}

export async function refresh(options: Options): Promise<Summary> {
  const log = options.log ?? ((line: string) => console.log(line));
  const cwd = process.cwd();
  const configPath = options.configPath ?? resolve(cwd, "wrangler.jsonc");
  const envName = options.env ?? "staging";
  assertStagingEnv(envName); // production (or any other name) is refused before the configuration is even read
  const side = (env: string): Side => {
    const config = unstable_readConfig({ config: configPath, env });
    return { database_name: String(config.d1_databases[0].database_name), database_id: String(config.d1_databases[0].database_id), bucket: String(config.r2_buckets[0].bucket_name) };
  };
  // The guard comes first: nothing is read or written before it passes.
  const source = side("production"), target = side("staging");
  assertStagingTarget(envName, source, target);

  log(`Source (read only): ${source.database_name}, ${source.bucket}`);
  log(`Target (replaced):  ${target.database_name}, ${target.bucket}`);
  if (!options.yes) {
    log("Dry run: nothing was read or written. A refresh would export the source database, drop and recreate every staging table, load the rows parents first, leaving out");
    log("the sign-in and token tables, compare row counts, and copy the receipts with checksums. The staging database and bucket would hold a copy of real players' personal details,");
    log("so run it with --yes only once Cloudflare Access protects portal-staging.");
    return { ok: true, tables: 0, rows: 0, receipts: { copied: 0, verified: 0, failed: 0 }, problems: [] };
  }

  let place: string[], config = configPath;
  if (options.rehearse) {
    const directory = resolve(options.rehearse);
    mkdirSync(directory, { recursive: true });
    config = join(directory, "wrangler.jsonc");
    copyFileSync(configPath, config);
    place = ["--local", "--config", config];
    log(`Rehearsal: local simulator state in ${directory}; nothing reaches Cloudflare.`);
  } else place = ["--remote"];
  const wrangler = options.wrangler ?? realWrangler(cwd);
  const must = (step: string, args: string[]) => {
    const result = wrangler(args);
    if (result.status !== 0) throw new Error(`${step} failed (wrangler exit ${result.status}): ${redact(result.stderr + "\n" + result.stdout)}`);
    return result.stdout;
  };
  const staging = (...rest: string[]) => [...rest, ...place, "--env", envName];
  const execute = (step: string, file: string) => must(step, ["d1", "execute", target.database_name, ...staging(), "--yes", "--file", file]);
  const query = (step: string, sql: string) => rowsOf(must(step, ["d1", "execute", target.database_name, ...staging(), "--json", "--command", sql]));

  const directory = mkdtempSync(join(tmpdir(), "fxp-staging-refresh-"));
  // An interrupted run still deletes the folder that holds the export.
  const onSignal = () => { rmSync(directory, { recursive: true, force: true }); process.exit(130); };
  process.once("SIGINT", onSignal); process.once("SIGTERM", onSignal);
  const problems: string[] = [];
  let summary: Summary = { ok: false, tables: 0, rows: 0, receipts: { copied: 0, verified: 0, failed: 0 }, problems };
  try {
    log("1/6 Exporting the source database (a read) ...");
    const exportFile = join(directory, "export.sql");
    must("export", ["d1", "export", source.database_name, ...place, "--env", "production", "--output", exportFile, ...(options.rehearse ? [] : ["--skip-confirmation"])]);
    const parsed = parseExport(readFileSync(exportFile, "utf8"));
    rmSync(exportFile); // parsed in memory; the personal data does not stay on disk longer than it has to
    log(`    ${parsed.tables.length} tables, ${parsed.indexes.length} indexes, ${parsed.tables.reduce((total, table) => total + table.inserts.length, 0)} rows in the snapshot.`);

    log("2/6 Reading the staging schema, then dropping it ...");
    const existing = query("list staging tables", "SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .map(row => ({ name: String(row.name), references: referencesOf(String(row.name), String(row.sql ?? "")) })).filter(table => !isInternalTable(table.name));
    const plan: RefreshPlan = planRefresh(parsed, existing);
    const write = (name: string, text: string) => { const path = join(directory, name); writeFileSync(path, text, { mode: 0o600 }); return path; };
    if (plan.drop.length) execute("drop staging tables", write("drop.sql", dropStatements(plan.drop).join("\n") + "\n"));
    log(`    dropped ${plan.drop.length} tables (children first).`);

    log("3/6 Creating the schema and loading the rows, parents first ...");
    execute("create tables", write("create.sql", plan.create.join("\n") + "\n"));
    loadFiles(plan.data).forEach((file, index) => execute(`load ${file.tables[0]}${file.tables.length > 1 ? ` to ${file.tables.at(-1)}` : ""}`, write(`load-${index}.sql`, file.text)));
    let loaded = 0;
    for (const { table, statements } of plan.data) {
      loaded += statements.length;
      log(`    ${table}: ${statements.length} rows${statements.length === 0 && parsed.tables.find(found => found.name === table)!.inserts.length ? " (left out on purpose)" : ""}`);
    }
    if (plan.sequence.length) {
      try { execute("set autoincrement counters", write("sequence.sql", plan.sequence.join("\n") + "\n")); }
      catch (error) { log(`    autoincrement counters not copied (${(error as Error).message.slice(0, 120)}); they follow the loaded rows instead.`); }
    }
    if (plan.indexes.length) execute("create indexes", write("indexes.sql", plan.indexes.join("\n") + "\n"));

    log("4/6 Comparing row counts and indexes with the snapshot ...");
    const names = Object.keys(plan.expected);
    // D1 allows only a few SELECTs in one compound query (5 at the time of writing; 18 tables failed with SQLITE_ERROR 7500), so the counts are read in batches.
    const batches = Array.from({ length: Math.ceil(names.length / 5) }, (_, index) => names.slice(index * 5, index * 5 + 5));
    const counts = new Map(batches.flatMap(batch => query("count staging rows", countQuery(batch))).map(row => [String(row.t), Number(row.n)]));
    for (const name of names) {
      const have = counts.get(name), want = plan.expected[name];
      if (have !== want) problems.push(`${name}: staging has ${have ?? "no count"}, the snapshot has ${want}`);
    }
    const haveIndexes = query("list staging indexes", "SELECT name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name").map(row => String(row.name)).filter(name => !isInternalTable(name)).sort();
    if (haveIndexes.join(",") !== plan.indexNames.join(",")) problems.push(`indexes differ: staging has ${haveIndexes.length}, the snapshot has ${plan.indexNames.length}`);
    log(problems.length ? `    MISMATCH in ${problems.length} place(s).` : `    all ${names.length} tables match (${loaded} rows) and all ${plan.indexNames.length} indexes exist.`);

    log("5/6 Copying the receipts ...");
    const submissions = names.includes("onboarding_submissions") ? query("read receipt keys", "SELECT files_json FROM onboarding_submissions WHERE files_json IS NOT NULL AND files_json <> ''") : [];
    const { files: receipts, unusable } = receiptKeys(submissions.map(row => (typeof row.files_json === "string" ? row.files_json : null)));
    if (unusable) problems.push(`${unusable} receipt entr${unusable === 1 ? "y" : "ies"} had no usable key`);
    const receiptSummary = { copied: 0, verified: 0, failed: 0 };
    const manifest: string[] = [];
    for (const { key, type } of receipts) {
      const original = join(directory, "receipt.source"), back = join(directory, "receipt.staging");
      try {
        must("read receipt", ["r2", "object", "get", `${source.bucket}/${key}`, ...place, "--file", original]);
        const bytes = readFileSync(original), digest = sha256(bytes);
        must("write receipt", ["r2", "object", "put", `${target.bucket}/${key}`, ...place, "--file", original, ...(type ? ["--content-type", type] : [])]);
        receiptSummary.copied++;
        must("read back receipt", ["r2", "object", "get", `${target.bucket}/${key}`, ...place, "--file", back]);
        const copy = readFileSync(back);
        if (copy.length === bytes.length && sha256(copy) === digest) { receiptSummary.verified++; manifest.push(`${key}:${bytes.length}:${digest}`); }
        else { receiptSummary.failed++; problems.push("a receipt differs after the copy (size or sha256)"); }
      } catch (error) {
        receiptSummary.failed++;
        problems.push(`a receipt could not be copied: ${(error as Error).message.slice(0, 160)}`);
      } finally { rmSync(original, { force: true }); rmSync(back, { force: true }); }
    }
    log(`    ${receipts.length} receipts: ${receiptSummary.copied} copied, ${receiptSummary.verified} with equal size and sha256 in both buckets, ${receiptSummary.failed} failed.`);
    if (manifest.length) log(`    manifest sha256 ${sha256(Buffer.from(manifest.sort().join("\n")))}`);

    log("6/6 Removing the temporary export ...");
    summary = { ok: problems.length === 0, tables: names.length, rows: loaded, receipts: receiptSummary, problems };
  } finally {
    process.off("SIGINT", onSignal); process.off("SIGTERM", onSignal);
    rmSync(directory, { recursive: true, force: true });
    log(existsSync(directory) ? "    WARNING: the temporary folder could not be removed." : "    temporary folder removed.");
  }
  log(summary.ok ? "Refresh complete: counts equal, receipts verified." : `Refresh finished with problems:\n  - ${problems.join("\n  - ")}`);
  return summary;
}

function main() {
  const args = process.argv.slice(2);
  let yes = false, env: string | undefined, rehearse: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--yes") yes = true;
    else if (arg === "--env" || arg === "--rehearse") {
      const value = args[++index];
      if (!value || value.startsWith("-")) throw new Error(`${arg} needs a value${arg === "--env" ? "; only staging is accepted" : " (a folder for the local simulator state)"}.`);
      if (arg === "--env") env = value; else rehearse = value;
    } else throw new Error(`Unknown option ${arg}. Usage: pnpm staging:refresh [--yes] [--rehearse DIR]`);
  }
  refresh({ yes, env, rehearse })
    .then(summary => process.exit(summary.ok ? 0 : 1))
    .catch((error: Error) => { console.error(`staging:refresh stopped: ${error.message}`); process.exit(1); });
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename ?? "")) main();
