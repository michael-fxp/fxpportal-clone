/**
 * How the release scripts (issue #349) reach Cloudflare and the portal: wrangler through an injected runner, the portal through an injected fetch. The tests give fakes for
 * both, so nothing reaches Cloudflare or a real address from a test. The judging lives in src/lib/release-checks.ts.
 */
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unstable_readConfig } from "wrangler";
import { countQuery, isInternalTable, redact } from "../../src/lib/staging-data";
import type { ConfigResources, ReleaseEnv } from "../../src/lib/release-checks";

export type RunResult = { status: number; stdout: string; stderr: string };
/** Runs wrangler with these arguments. Never through a shell. */
export type Runner = (args: string[]) => Promise<RunResult>;
export type Row = Record<string, unknown>;

export const PORTAL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const REPO_ROOT = resolve(PORTAL_DIR, "../..");
export const appDir = (app: string) => resolve(REPO_ROOT, "apps", app);
export const configOf = (app: string) => resolve(appDir(app), "wrangler.jsonc");

/**
 * The portal's wrangler, with its output captured (the scripts print only what they judged, never wrangler's raw output). `WRANGLER_WRITE_LOGS` off: wrangler's debug log file
 * would keep that raw output (query rows, player names) on disk (issue #844).
 */
export function wranglerRunner(bin = resolve(PORTAL_DIR, "node_modules/.bin/wrangler")): Runner {
  return args => new Promise(done => {
    const child = spawn(bin, args, { cwd: PORTAL_DIR, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_WRITE_LOGS: "false", FORCE_COLOR: "0" } });
    let stdout = "", stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.on("error", error => done({ status: 1, stdout, stderr: `${stderr}\n${error.message}` }));
    child.on("close", status => done({ status: status ?? 1, stdout, stderr }));
  });
}

/** One env block of an app's wrangler.jsonc, read locally. */
export function readEnvConfig(app: string, env: ReleaseEnv): ConfigResources & { name: string } {
  // Wrangler warns that the top-level vars are not inherited; that is by design here (APP_URL comes from the encrypted env file) and would only clutter the report.
  const level = process.env.WRANGLER_LOG;
  process.env.WRANGLER_LOG = "error";
  let read: ReturnType<typeof unstable_readConfig>;
  try { read = unstable_readConfig({ config: configOf(app), env }); } finally { if (level === undefined) delete process.env.WRANGLER_LOG; else process.env.WRANGLER_LOG = level; }
  return { name: read.name ?? app, d1_databases: read.d1_databases, r2_buckets: read.r2_buckets, queues: read.queues };
}

/** The two databases a release migrates: the portal's and the search engine's, named by the env block. */
export function releaseDatabases(env: ReleaseEnv) {
  const name = (app: string) => String(readEnvConfig(app, env).d1_databases?.[0]?.database_name ?? "");
  return { portal: { app: "portal", database: name("portal") }, engine: { app: "portal-search-engine", database: name("portal-search-engine") } };
}
export type ReleaseDatabase = ReturnType<typeof releaseDatabases>["portal"];

/** `wrangler … --env <env> --config <app>/wrangler.jsonc`. */
export const scoped = (app: string, env: ReleaseEnv, args: string[]) => [...args, "--config", configOf(app), "--env", env];

/** A read-only query on the remote database. Null when wrangler fails (its message is redacted). */
export async function d1Rows(run: Runner, target: ReleaseDatabase, env: ReleaseEnv, sql: string, onError?: (message: string) => void): Promise<Row[] | null> {
  const result = await run(scoped(target.app, env, ["d1", "execute", target.database, "--remote", "--json", "--command", sql]));
  if (result.status !== 0) { onError?.(redact(`${result.stderr}\n${result.stdout}`)); return null; }
  try { return (JSON.parse(result.stdout.replace(/^[^[{]*/, "")) as { results?: Row[] }[])[0]?.results ?? []; } catch { onError?.("unreadable wrangler output"); return null; }
}

/** Rows per application table (D1's own tables and the migration ledger are left out), a few tables per query. Counts only. */
export const tableCounts = (run: Runner, target: ReleaseDatabase, env: ReleaseEnv) => countTables(sql => d1Rows(run, target, env, sql));

/** The same count through any read-only query function. */
export async function countTables(query: (sql: string) => Promise<Row[] | null>): Promise<[string, number][] | null> {
  const tables = await query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
  if (!tables) return null;
  const names = tables.map(row => String(row.name)).filter(name => !isInternalTable(name) && name !== "d1_migrations"), out: [string, number][] = [];
  for (let at = 0; at < names.length; at += 5) {
    const rows = await query(countQuery(names.slice(at, at + 5)));
    if (!rows) return null;
    for (const row of rows) out.push([String(row.t), Number(row.n)]);
  }
  return out;
}

/** Cloudflare Access service-token headers for staging, from the process environment when both are set. Their values are never printed. */
export function accessHeaders(source: Record<string, string | undefined> = process.env): Record<string, string> {
  const id = source.CF_ACCESS_CLIENT_ID?.trim(), secret = source.CF_ACCESS_CLIENT_SECRET?.trim();
  return id && secret ? { "CF-Access-Client-Id": id, "CF-Access-Client-Secret": secret } : {};
}

/** Status and body text of one request, or null status when the address does not answer. Redirects are not followed, so a sign-in redirect is not taken for a page. */
export async function request(fetchImpl: typeof fetch, url: string, init: RequestInit = {}): Promise<{ status: number | null; text: string }> {
  try {
    const response = await fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(20_000), ...init });
    return { status: response.status, text: await response.text().catch(() => "") };
  } catch { return { status: null, text: "" }; }
}

export const optionOf = (args: readonly string[], name: string) => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : undefined; };

/** The portal's local database (`portal-db-local`, the default block of wrangler.jsonc) in a state folder of its own. Nothing here reaches Cloudflare. */
export function localPortal(run: Runner, folder: string) {
  const place = ["portal-db-local", "--local", "--persist-to", folder, "--config", configOf("portal")];
  const query = async (sql: string): Promise<Row[] | null> => {
    const result = await run(["d1", "execute", ...place, "--json", "--command", sql]);
    if (result.status !== 0) return null;
    try { return (JSON.parse(result.stdout.replace(/^[^[{]*/, "")) as { results?: Row[] }[])[0]?.results ?? []; } catch { return null; }
  };
  return {
    query,
    load: (file: string) => run(["d1", "execute", ...place, "--yes", "--file", file]),
    migrate: () => run(["d1", "migrations", "apply", ...place]),
  };
}
