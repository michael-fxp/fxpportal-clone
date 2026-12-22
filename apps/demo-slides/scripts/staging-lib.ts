/**
 * What capture-staging.ts needs to stay on staging: the one allowed host, the health check, the demo accounts' password, and read-only D1 queries.
 * Everything here that decides "is this safe" is pure and unit-tested (tests/staging.test.ts).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export const STAGING_URL = "https://portal-staging.futxperform1.workers.dev";
export const STAGING_HOST = new URL(STAGING_URL).hostname;
export const DEMO_ENV_FILE = path.join(homedir(), ".config", "fxp", "staging-demo.env");
export const CLOSER_EMAIL = "chpecson+demo_closer@gmail.com";
export const ADMIN_EMAIL = "chpecson+demo_admin@gmail.com";

/** Throws unless `url` is the staging portal over https. Production, localhost and every other host are refused. */
export function assertStagingUrl(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid base URL: ${url}`);
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== STAGING_HOST || parsed.port !== "") {
    throw new Error(`Refusing ${url}: capture:staging runs only against ${STAGING_URL}.`);
  }
  return parsed;
}

/** Throws unless `/api/health` says this is the staging environment. */
export function assertStagingHealth(body: unknown): { version: string } {
  const health = body as { ready?: unknown; environment?: unknown; version?: unknown } | null;
  if (!health || health.environment !== "staging") {
    throw new Error(`Refusing to continue: /api/health reports environment "${String((health as { environment?: unknown } | null)?.environment)}", not "staging".`);
  }
  if (health.ready !== true) throw new Error("Staging is not ready (/api/health ready is not true).");
  return { version: String(health.version ?? "unknown") };
}

/** A SQL string the D1 helper may run: reads only. */
export function assertReadOnlySql(sql: string): string {
  const head = sql.trim().replace(/^\(+/, "").slice(0, 8).toUpperCase();
  if (!/^(SELECT|WITH|PRAGMA)\b/.test(head) || /;\s*\S/.test(sql)) throw new Error("The D1 helper runs one read-only statement (SELECT, WITH or PRAGMA).");
  return sql;
}

/** KEY=value lines of an env file, without surrounding quotes. Never logs a value. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (match) out[match[1]] = match[2].replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
  }
  return out;
}

export function demoStaffPassword(): string {
  const value = parseEnvFile(readFileSync(DEMO_ENV_FILE, "utf8")).DEMO_STAFF_PASSWORD;
  if (!value) throw new Error(`DEMO_STAFF_PASSWORD is missing from ${DEMO_ENV_FILE}.`);
  return value;
}

/** Where the Cloudflare token for staging D1 lives: the repo root .env, or (in a worktree) the main checkout's. */
function rootEnvFile(repoRoot: string): string {
  const candidates = [path.join(repoRoot, ".env")];
  try {
    const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: repoRoot, encoding: "utf8" }).trim();
    candidates.push(path.join(path.dirname(common), ".env"));
  } catch {
    /* no git: the first candidate decides */
  }
  const found = candidates.find(file => existsSync(file));
  if (!found) throw new Error(`No root .env with the Cloudflare destination token (looked in ${candidates.join(", ")}).`);
  return found;
}

/** Runs one read-only statement on portal-db-staging and returns its rows. The token never leaves this process's child environment. */
export function stagingD1(repoRoot: string, sql: string): Record<string, unknown>[] {
  assertReadOnlySql(sql);
  const rootEnv = parseEnvFile(readFileSync(rootEnvFile(repoRoot), "utf8"));
  const token = rootEnv.CLOUDFLARE_DESTINATION_TOKEN;
  const account = rootEnv.CLOUDFLARE_DESTINATION_ACCOUNT_ID;
  if (!token || !account) throw new Error("The root .env has no CLOUDFLARE_DESTINATION_TOKEN or CLOUDFLARE_DESTINATION_ACCOUNT_ID.");
  const portal = path.join(repoRoot, "apps", "portal");
  const stdout = execFileSync("pnpm", ["exec", "wrangler", "d1", "execute", "portal-db-staging", "--env", "staging", "--remote", "--json", "--command", sql], {
    cwd: portal,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, TMPDIR: process.env.TMPDIR ?? "/Volumes/external-ssd/tmp/" },
    maxBuffer: 32 * 1024 * 1024,
  });
  const start = stdout.indexOf("[");
  const parsed = JSON.parse(stdout.slice(start)) as { results?: Record<string, unknown>[]; success?: boolean }[];
  const last = parsed[parsed.length - 1];
  if (!last?.success) throw new Error("The D1 query failed.");
  return last.results ?? [];
}

/** The demo player's email for run number `n`: it matches the staging mail guard (a plus address of the project mailbox). */
export const demoPlayerEmail = (n: number): string => `chpecson+demoslide${n}@gmail.com`;
export const DEMO_PLAYER = { first: "Mateo", last: "Demoslide" };
