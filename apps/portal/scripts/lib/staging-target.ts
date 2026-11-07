/**
 * How the staging scripts reach their target (plan 0081): the two D1 databases through wrangler and the bucket through Cloudflare's R2 API, or wrangler's local simulator for a rehearsal.
 * Scripts take these as arguments, so the tests drive them with a local D1 and R2 and nothing reaches Cloudflare.
 */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { getPlatformProxy, unstable_readConfig } from "wrangler";
import { assertStagingEnv, assertStagingTarget, countQuery, redact } from "../../src/lib/staging-data";
import type { Side } from "../../src/lib/staging-data";

export type DatabaseName = "portal" | "engine";
export type Row = Record<string, unknown>;
export type Target = {
  query: (database: DatabaseName, sql: string) => Promise<Row[]>;
  /** Several statements, run as one batch. */
  execute: (database: DatabaseName, sql: string) => Promise<void>;
};
export type Bucket = { keys: () => Promise<string[]>; remove: (key: string) => Promise<void>; put: (key: string, bytes: Uint8Array, contentType: string) => Promise<void> };

/** Rows per table. D1 limits the terms of one compound SELECT, so the tables go a few at a time. */
export async function countRows(target: Target, database: DatabaseName, names: readonly string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (let at = 0; at < names.length; at += 5) for (const row of await target.query(database, countQuery(names.slice(at, at + 5))) as { t: string; n: number }[]) out[row.t] = row.n;
  return out;
}

const ENGINE_CONFIG = "../portal-search-engine/wrangler.jsonc";
const side = (config: string, env: string): Side => {
  const read = unstable_readConfig({ config, env });
  return { database_name: String(read.d1_databases[0].database_name), database_id: String(read.d1_databases[0].database_id), bucket: String(read.r2_buckets[0]?.bucket_name ?? "") };
};

/** The arguments' `--env` value and whether a flag is present. */
export const flag = (args: string[], name: string) => args.includes(name);
export function option(args: string[], name: string) { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : undefined; }

/** Where the script works, after the guard. Only staging is accepted, before any configuration is read. `rehearse` keeps everything in a local folder. */
export function stagingTarget(args: string[]): { target: Target; bucket: () => Promise<Bucket>; dispose: () => Promise<void>; names: { portal: string; engine: string; bucket: string } } {
  const env = option(args, "--env") ?? "staging", rehearse = option(args, "--rehearse");
  assertStagingEnv(env);
  const config = resolve("wrangler.jsonc"), engineConfig = resolve(ENGINE_CONFIG);
  const portal = side(config, "staging");
  assertStagingTarget(env, side(config, "production"), portal);
  const engineName = side(engineConfig, "staging").database_name;
  if (!/-staging$/.test(engineName)) throw new Error("Refusing to run: the search engine's staging database is not a -staging resource.");
  const place = rehearse ? ["--local", "--persist-to", resolve(rehearse)] : ["--remote"];
  const bin = resolve("node_modules/.bin/wrangler");
  const run = (database: DatabaseName, rest: string[]) => {
    const result = spawnSync(bin, ["d1", "execute", database === "portal" ? portal.database_name : engineName, "--config", database === "portal" ? config : engineConfig, "--env", "staging", ...place, "--yes", ...rest], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
    if (result.status !== 0) throw new Error(`wrangler d1 execute failed: ${redact(`${result.stderr}\n${result.stdout}`)}`);
    return result.stdout;
  };
  const target: Target = {
    query: async (database, sql) => {
      const parsed = JSON.parse(run(database, ["--json", "--command", sql]).replace(/^[^[{]*/, "")) as { results?: Row[] }[];
      return parsed[0]?.results ?? [];
    },
    execute: async (database, sql) => { run(database, ["--command", sql]); },
  };
  let disposeProxy = async () => undefined as void;
  const bucket = async (): Promise<Bucket> => {
    if (rehearse) {
      const proxy = await getPlatformProxy<{ PORTAL_FILES: R2Bucket }>({ configPath: config, environment: "staging", persist: { path: resolve(rehearse) } });
      disposeProxy = () => proxy.dispose();
      return localBucket(proxy.env.PORTAL_FILES);
    }
    return cloudflareBucket(portal.bucket);
  };
  return { target, bucket, dispose: () => disposeProxy(), names: { portal: portal.database_name, engine: engineName, bucket: portal.bucket } };
}

export function localBucket(files: R2Bucket): Bucket {
  return {
    keys: async () => { const out: string[] = []; let cursor: string | undefined; do { const page = await files.list({ cursor }); out.push(...page.objects.map(object => object.key)); cursor = page.truncated ? page.cursor : undefined; } while (cursor); return out; },
    remove: key => files.delete(key),
    put: async (key, bytes, contentType) => { await files.put(key, bytes, { httpMetadata: { contentType } }); },
  };
}

/** Cloudflare's R2 API, because wrangler cannot list a bucket. Needs CLOUDFLARE_API_TOKEN with R2 write on this account and CLOUDFLARE_ACCOUNT_ID, from the process environment. Not run yet: token scope is unverified (plan 0081). */
export function cloudflareBucket(name: string): Bucket {
  const token = process.env.CLOUDFLARE_API_TOKEN, account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) throw new Error("Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID to reach the bucket, or empty it in the Cloudflare dashboard.");
  const base = `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${name}/objects`, headers = { authorization: `Bearer ${token}` };
  return {
    keys: async () => {
      const out: string[] = []; let cursor: string | undefined;
      do {
        const response = await fetch(`${base}?per_page=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { headers });
        if (!response.ok) throw new Error(`Listing the bucket failed (${response.status}).`);
        const body = await response.json() as { result?: { key: string }[]; result_info?: { cursor?: string; is_truncated?: boolean } };
        out.push(...(body.result ?? []).map(item => item.key));
        cursor = body.result_info?.is_truncated ? body.result_info.cursor : undefined;
      } while (cursor);
      return out;
    },
    remove: async key => { const response = await fetch(`${base}/${encodeURIComponent(key)}`, { method: "DELETE", headers }); if (!response.ok) throw new Error(`Deleting an object failed (${response.status}).`); },
    put: async (key, bytes, contentType) => { const response = await fetch(`${base}/${encodeURIComponent(key)}`, { method: "PUT", headers: { ...headers, "content-type": contentType }, body: bytes as unknown as BodyInit }); if (!response.ok) throw new Error(`Writing an object failed (${response.status}).`); },
  };
}

/** A script's entry point: prints only a message on failure, and sets the exit code. */
export function runMain(main: () => Promise<number>) { void main().then(code => { process.exitCode = code; }).catch((error: unknown) => { console.error(error instanceof Error ? error.message : "Failed."); process.exitCode = 1; }); }
export const isEntry = (url: string) => !!process.argv[1] && resolve(process.argv[1]) === resolve(new URL(url).pathname);
