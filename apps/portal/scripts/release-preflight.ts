/**
 * Release preflight (issue #349). Read-only. Run it before each release and paste its Markdown into the release notes.
 *
 *   pnpm --filter @fxp/portal release:preflight --env staging|production [--mail-domain example.com]
 *
 * It reports:
 * - env key parity of the committed encrypted env files (key NAMES only), and keys the code reads that neither file has (PRD story 4a);
 * - private checks (story 4b) as yes, no or not checked: values are decrypted in memory with dotenvx, only when the app's `.env.keys` is on this machine, and never printed or written;
 * - the DOTENV_PRIVATE_KEY secret of each Worker that reads encrypted env, and the current version of each of the five Workers or "first deploy" (stories 5, 6, 6c);
 * - the D1 databases, queues and R2 buckets named in each wrangler.jsonc env block (story 6);
 * - active admins (6a), rejected on-hold records older than 178 days (6b), the staging GHL write switch (staging only) and the Time Travel retention rule (6d);
 * - the live version and appUrl from /api/health, the pending migrations per database, and the row count of each table (counts only, story 29).
 * Exit code 1 on any FAIL. Needs wrangler signed in to the Cloudflare account (or CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in the process environment).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "@dotenvx/dotenvx";
import pkg from "../package.json";
import {
  ACTIVE_ADMINS_SQL, CHAT_APP, ENV_APPS, ENV_WORKERS, PORTAL_ADDRESS, RELEASE_WORKERS, adminCheck, codeKeyChecks, codeKeysOf, d1List, envKeyNames, exitCode, ghlStagingWritesCheck, hasPublicKeyHeader,
  chatKeyCheck, chatKeyEqualCheck, healthChecks, healthUrl, keyParity, migrationCheck, onHoldCheck, onHoldSql, parseHealth, pendingMigrations, privateChecks, releaseEnvOf, renderReport, resourceChecks, resourcesOf, secretCheck,
  secretNames, timeTravelCheck, workerVersionCheck, requiredKeyChecks,
} from "../src/lib/release-checks";
import type { Check, EnvApp, OpenedSettings, ReleaseEnv, Resource, Section } from "../src/lib/release-checks";
import { GHL_SYNC_SETTING } from "../src/lib/ghl-write-gate";
import { isEntry, runMain } from "./lib/staging-target";
import { accessHeaders, appDir, d1Rows, optionOf, readEnvConfig, releaseDatabases, request, scoped, tableCounts, wranglerRunner } from "./lib/release-target";
import type { ReleaseDatabase, Runner } from "./lib/release-target";

/** The Workers whose env blocks name resources. */
const RESOURCE_APPS = ["portal", "portal-search-engine", "welcome-pdf", "ghl-contact-sync", "cv-info-redact", "portal-chat"] as const;
/** The file that declares each app's settings as typed fields (scanned for names in story 4a). */
const TYPE_FILES: Record<EnvApp, string> = { portal: "src/cloudflare.d.ts", "portal-search-engine": "src/types.ts", "ghl-contact-sync": "src/index.ts" };

export type PreflightDeps = {
  run: Runner;
  fetch: typeof fetch;
  /** Reads a committed env file. The text goes straight to `envKeyNames`, which keeps names only. */
  readEnvFile: (app: string, env: ReleaseEnv) => string | null;
  /** The decrypted settings of an app, in memory, or null without a local private key. */
  openSettings: (app: EnvApp, env: ReleaseEnv) => OpenedSettings;
  /** Issue #375: apps/portal-chat's decrypted settings, in memory, or null without its local private key. Optional: without it the equality check says "not checked". */
  openChatSettings?: (env: ReleaseEnv) => OpenedSettings;
  /** The source texts of an app, and its env type file, for the key scan. */
  sources: (app: EnvApp) => { code: string[]; types: string[] };
  /** The migration file names of an app. */
  migrationFiles: (app: string) => string[];
  version: string;
  now: () => number;
  mailDomain?: string;
  baseUrl?: string;
  headers?: Record<string, string>;
};

const walk = (dir: string): string[] => existsSync(dir) ? readdirSync(dir).flatMap(name => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : /\.tsx?$/.test(name) ? [path] : []; }) : [];

/**
 * The app's settings decrypted with its own private key from `<app>/.env.keys` (gitignored, never in the repo), in memory only. Null when there is no key or it does not open
 * every value: the checks then say "not checked".
 */
export function openWithLocalKey(app: string, env: ReleaseEnv, text: string | null): OpenedSettings {
  const keysFile = resolve(appDir(app), ".env.keys");
  if (!text || !existsSync(keysFile)) return null;
  const privateKey = new RegExp(`^DOTENV_PRIVATE_KEY_${env.toUpperCase()}=["']?([0-9a-f]+)["']?\\s*$`, "m").exec(readFileSync(keysFile, "utf8"))?.[1];
  return privateKey ? openText(text, privateKey) : null;
}
/** Decrypts a dotenvx file's text with one private key. Null when any value stays encrypted. dotenvx's own messages are silenced: they could name a key. */
export function openText(text: string, privateKey: string): OpenedSettings {
  const log = console.log, error = console.error, warn = console.warn;
  console.log = console.error = console.warn = () => undefined;
  try {
    const opened = parse(text, { privateKey, processEnv: {} }) as Record<string, string>;
    return Object.values(opened).some(value => String(value).startsWith("encrypted:")) ? null : opened;
  } catch { return null; } finally { console.log = log; console.error = error; console.warn = warn; }
}

export const defaultDeps = (args: readonly string[]): PreflightDeps => {
  const readEnvFile = (app: string, env: ReleaseEnv) => { try { return readFileSync(resolve(appDir(app), `.env.${env}`), "utf8"); } catch { return null; } };
  return {
    run: wranglerRunner(),
    fetch,
    readEnvFile,
    openSettings: (app, env) => openWithLocalKey(app, env, readEnvFile(app, env)),
    openChatSettings: env => openWithLocalKey(CHAT_APP, env, readEnvFile(CHAT_APP, env)),
    sources: app => ({ code: walk(resolve(appDir(app), "src")).map(file => readFileSync(file, "utf8")), types: [readFileSync(resolve(appDir(app), TYPE_FILES[app]), "utf8")] }),
    migrationFiles: app => { try { return readdirSync(resolve(appDir(app), "migrations")); } catch { return []; } },
    version: pkg.version,
    now: () => Date.now(),
    mailDomain: optionOf(args, "--mail-domain"),
    baseUrl: optionOf(args, "--base-url"),
    headers: accessHeaders(),
  };
};

function envSection(env: ReleaseEnv, deps: PreflightDeps): Section[] {
  const parity: Check[] = [], code: Check[] = [];
  for (const app of ENV_APPS) {
    const texts = { staging: deps.readEnvFile(app, "staging"), production: deps.readEnvFile(app, "production") };
    const mine = texts[env];
    if (mine === null) { parity.push({ name: `${app} .env.${env}`, status: "fail", detail: "missing (no committed file)" }); continue; }
    if (!hasPublicKeyHeader(mine, env)) parity.push({ name: `${app} DOTENV_PUBLIC_KEY_${env.toUpperCase()}`, status: "fail", detail: "missing (the file's public-key header)" });
    const names = { staging: envKeyNames(texts.staging ?? ""), production: envKeyNames(texts.production ?? "") };
    parity.push(...keyParity(app, env, names), ...requiredKeyChecks(app, env, names[env]));
    const source = deps.sources(app);
    code.push(...codeKeyChecks(app, codeKeysOf(source.code, source.types), names));
  }
  // Issue #375: the other copy of the live chat's signing key, in apps/portal-chat.
  const chatText = deps.readEnvFile(CHAT_APP, env);
  parity.push(chatKeyCheck(env, chatText === null ? null : envKeyNames(chatText)));
  const opened = Object.fromEntries(ENV_APPS.map(app => [app, deps.openSettings(app, env)])) as Record<EnvApp, OpenedSettings>;
  return [
    { heading: "Env keys", checks: parity, note: `Key names from the committed \`.env.${env}\` compared with the other environment's. Values are never printed. Deliberate staging-only keys: FX_FAKE_RATES, AIRWALLEX_BASE_URL, GHL_READ_ONLY. Optional: PAYMENT_FLOW_V2, MESSAGES_V2, SUPPORT_WHATSAPP. CHAT_SIGNING_KEY (portal and portal-chat) is required in both environments (issue #527): missing fails. DEFAULT_INVITE_PASSWORD (portal) is required in both environments: missing fails.` },
    { heading: "Keys the code reads that neither file has", checks: code, note: "Optional and unset by decision (story 4a): LETTER_MAIL_BCC, ZOHO_BOOKS_* other than ZOHO_BOOKS_ENABLED, ZOHO_ACCOUNTS_BASE, GHL_API_BASE, MAIL_CAPTURE, MESSAGES_V2, AIRWALLEX_WEB_URL, AIRWALLEX_WEB_BALANCE_PATH, AIRWALLEX_WEB_CONVERSION_PATH (safe defaults). Local only, must stay out of both files: LAUNCH_TEST_CODE, CV_IMPORT_LOCAL_ORIGIN." },
    { heading: "Private checks", checks: [...privateChecks(env, opened, deps.mailDomain), chatKeyEqualCheck(opened.portal, deps.openChatSettings?.(env) ?? null)], note: "yes, no or not checked only. Values are decrypted in memory with the app's local `.env.keys`; nothing is printed or written. Without the key: not checked." },
  ];
}

async function workerSection(env: ReleaseEnv, deps: PreflightDeps): Promise<Section> {
  const checks: Check[] = [];
  for (const app of ENV_APPS) {
    const result = await deps.run(scoped(app, env, ["secret", "list", "--format", "json"]));
    checks.push(secretCheck(readEnvConfig(app, env).name || ENV_WORKERS[app], result.status === 0 ? secretNames(result.stdout) : null));
  }
  // Issue #375: portal-chat opens its committed CHAT_SIGNING_KEY with the Worker secret DOTENV_PRIVATE_KEY. No file, nothing to open (chatKeyCheck reports it).
  if (deps.readEnvFile(CHAT_APP, env) !== null) {
    const result = await deps.run(scoped(CHAT_APP, env, ["secret", "list", "--format", "json"]));
    checks.push(secretCheck(readEnvConfig(CHAT_APP, env).name, result.status === 0 ? secretNames(result.stdout) : null));
  }
  for (const app of RELEASE_WORKERS) checks.push({ ...workerVersionCheck(readEnvConfig(app, env).name, await deps.run(scoped(app, env, ["deployments", "list", "--json"]))), name: `${readEnvConfig(app, env).name} current version` });
  return { heading: "Workers", checks, note: "Secret names only. Record the version IDs: a rollback goes back to them (`wrangler rollback <version id>`)." };
}

async function resourceSection(env: ReleaseEnv, deps: PreflightDeps): Promise<Section> {
  const resources: Resource[] = RESOURCE_APPS.flatMap(app => resourcesOf(readEnvConfig(app, env).name, readEnvConfig(app, env)));
  const text = async (args: string[]) => { const result = await deps.run(args); return result.status === 0 ? result.stdout : null; };
  const d1 = await text(["d1", "list", "--json"]);
  const checks = resourceChecks(resources, { d1: d1 === null ? null : d1List(d1), queues: resources.some(item => item.kind === "queue") ? await text(["queues", "list"]) : "", buckets: resources.some(item => item.kind === "R2 bucket") ? await text(["r2", "bucket", "list"]) : "" });
  return { heading: "Cloudflare resources", checks: [...checks, timeTravelCheck()], note: "Each D1 database, queue and R2 bucket named in the wrangler.jsonc env blocks." };
}

async function dataSection(env: ReleaseEnv, deps: PreflightDeps, portal: ReleaseDatabase): Promise<Section> {
  const number = (rows: Record<string, unknown>[] | null) => rows ? Number(rows[0]?.n ?? 0) : null;
  const schema = await d1Rows(deps.run, portal, env, "SELECT sql FROM sqlite_master WHERE type='table' AND name='onboarding_submissions'");
  const onHold = schema === null ? null : schema.length === 0 ? 0 : number(await d1Rows(deps.run, portal, env, onHoldSql(/\bpurged_at\b/.test(String(schema[0]?.sql ?? "")), deps.now())));
  const checks = [adminCheck(number(await d1Rows(deps.run, portal, env, ACTIVE_ADMINS_SQL))), onHoldCheck(onHold)];
  if (env === "staging") {
    const table = await d1Rows(deps.run, portal, env, "SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='portal_settings'");
    const rows = table && Number(table[0]?.n ?? 0) > 0 ? await d1Rows(deps.run, portal, env, `SELECT value FROM portal_settings WHERE key = '${GHL_SYNC_SETTING}'`) : table ? [] : null;
    checks.push(ghlStagingWritesCheck(rows === null ? { state: "failed" } : rows.length ? { state: "set", until: String(rows[0].value) } : { state: "absent" }, deps.now()));
  }
  return { heading: "Portal data", checks, note: "Read-only counts." };
}

async function healthSection(env: ReleaseEnv, deps: PreflightDeps): Promise<Section> {
  const base = deps.baseUrl ?? PORTAL_ADDRESS[env], answer = await request(deps.fetch, healthUrl(base, deps.now()), { headers: deps.headers });
  return { heading: "Live portal", checks: healthChecks(env, answer.status, answer.status === null ? null : parseHealth(answer.text), deps.version, "preflight"), note: `${base}/api/health. The live version is older than the release until the release runs.` };
}

async function migrationSection(env: ReleaseEnv, deps: PreflightDeps, databases: ReleaseDatabase[]): Promise<Section> {
  const checks: Check[] = [];
  for (const target of databases) {
    let applied = await d1Rows(deps.run, target, env, "SELECT name FROM d1_migrations ORDER BY id");
    if (applied === null) {
      // A database that never had a migration has no ledger: every file is pending.
      const ledger = await d1Rows(deps.run, target, env, "SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='d1_migrations'");
      if (ledger && Number(ledger[0]?.n ?? 0) === 0) applied = [];
    }
    checks.push(migrationCheck(target.database, applied === null ? null : pendingMigrations(deps.migrationFiles(target.app), applied.map(row => String(row.name)))));
  }
  return { heading: "Migrations", checks };
}

/** The whole preflight as Markdown, and the exit code. */
export async function preflight(env: ReleaseEnv, deps: PreflightDeps): Promise<{ markdown: string; code: number }> {
  const databases = releaseDatabases(env), list = [databases.portal, databases.engine];
  const sections = [...envSection(env, deps), await workerSection(env, deps), await resourceSection(env, deps), await dataSection(env, deps, databases.portal), await healthSection(env, deps), await migrationSection(env, deps, list)];
  const tables: { heading: string; rows: [string, number][] }[] = [];
  for (const target of list) {
    const counts = await tableCounts(deps.run, target, env);
    if (counts) tables.push({ heading: `Row counts: ${target.database}`, rows: counts });
    else sections.push({ heading: `Row counts: ${target.database}`, checks: [{ name: target.database, status: "warn", detail: "the table list could not be read" }] });
  }
  return { markdown: renderReport(`Release preflight: ${env}, v${deps.version}`, sections, tables), code: exitCode(sections) };
}

if (isEntry(import.meta.url)) runMain(async () => {
  const args = process.argv.slice(2), env = releaseEnvOf(args);
  const { markdown, code } = await preflight(env, defaultDeps(args));
  console.log(markdown);
  return code;
});
