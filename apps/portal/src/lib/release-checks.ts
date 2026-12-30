/**
 * The release checks (issue #349): preflight before a release, backup right before it, smoke check after it. This file is the pure part: it compares, judges and writes the
 * Markdown report. It makes no network call and runs no command; the scripts in scripts/release-*.ts read wrangler, the configs and the portal, then call these functions.
 *
 * Safety rules, kept here so the tests can prove them:
 * - Env files are read as KEY NAMES only (`envKeyNames`). No value is kept, compared or printed, and nothing is decrypted.
 * - Worker secrets are read as names only. Tables are read as row counts only.
 * - The report says `set` or `missing` for a key. It is safe to paste into a PR, an issue or the release notes.
 */
import { signatureOf } from "./airwallex-signature";
import { isPublicKeyName } from "./env-target";
import { ghlWriteGate } from "./ghl-write-gate";
import type { GhlSyncRead } from "./ghl-write-gate";
import { supportWhatsappUrl } from "./whatsapp";

export const RELEASE_ENVS = ["staging", "production"] as const;
export type ReleaseEnv = (typeof RELEASE_ENVS)[number];

/**
 * The address the release checks call. Production: the public address, because Cloudflare Access now blocks the production workers.dev address for everyone except
 * the proxy (apps/vultr-proxy-server, Go-live order step 2). Staging: its Worker address (Access with a service token).
 */
export const PORTAL_ADDRESS: Record<ReleaseEnv, string> = {
  production: "https://portal.futxperform.com",
  staging: "https://portal-staging.futxperform1.workers.dev",
};

/**
 * The public address of each portal: APP_URL, and so every email link, must have this origin. Production is served at portal.futxperform.com by a proxy
 * (apps/vultr-proxy-server) that forwards to the workers.dev address; staging has no proxy, so it is its Worker address.
 */
export const PORTAL_APP_URL: Record<ReleaseEnv, string> = {
  production: PORTAL_ADDRESS.production,
  staging: PORTAL_ADDRESS.staging,
};

/** `--env staging|production`, required: a release script never guesses its target. */
export function releaseEnvOf(args: readonly string[]): ReleaseEnv {
  const at = args.indexOf("--env"), name = at >= 0 ? args[at + 1] : undefined;
  const env = RELEASE_ENVS.find(candidate => candidate === name);
  if (!env) throw new Error(`Give --env ${RELEASE_ENVS.join(" or --env ")}${name ? ` (got "${name}")` : ""}.`);
  return env;
}
export const otherEnv = (env: ReleaseEnv): ReleaseEnv => env === "production" ? "staging" : "production";

/** `info` is a fact or a manual step, `skip` a check that does not apply here. Only `fail` changes the exit code. */
export type Status = "pass" | "warn" | "fail" | "info" | "skip";
export type Check = { name: string; status: Status; detail: string };
export type Section = { heading: string; checks: Check[]; note?: string };

/* ---------- Env key parity ---------- */

/** The apps that commit encrypted `.env.staging` and `.env.production` files. Each one has its own key pair. */
export const ENV_APPS = ["portal", "portal-search-engine", "ghl-contact-sync"] as const;
export type EnvApp = (typeof ENV_APPS)[number];

/** Deliberate differences: these keys belong in staging only. In production they would fake rates, use the Airwallex demo API or stop GHL writes. */
export const STAGING_ONLY = ["FX_FAKE_RATES", "AIRWALLEX_BASE_URL", "GHL_READ_ONLY"] as const;
/** May be absent anywhere. PAYMENT_FLOW_V2 overrides the D1 switch, so production uses the D1 switch in Settings instead (open question 2). Issue #375: MESSAGES_V2 is the same for messages_v2. */
/** Issue #177: SUPPORT_WHATSAPP is optional (README): unset hides the WhatsApp links and the club card falls back to SUPPORT_CONTACT. Staging has a fictional sample; production has none until the owner adds the real number. */
export const OPTIONAL_KEYS = ["PAYMENT_FLOW_V2", "MESSAGES_V2", "SUPPORT_WHATSAPP"] as const;
/** Optional keys that warn when set in production, because a Settings switch should be used instead. Issue #507: MESSAGES_V2 is set in production on purpose (no Settings switch exists). */
export const PRODUCTION_SWITCH_OVERRIDES = ["PAYMENT_FLOW_V2"] as const;
/**
 * Issue #375: the live chat's signing key (shared with apps/portal-chat, the same value in both apps' `.env.<env>`). Without it the portal-chat Worker refuses every socket.
 * Issue #507: messages still send and notify without it, and pages reload every 30 seconds instead. Issue #527: production has the key, so missing fails in every environment.
 */
export const LIVE_CHAT_KEY = "CHAT_SIGNING_KEY";
/** Issue #375: the app that holds the other copy of CHAT_SIGNING_KEY. Not in ENV_APPS: its file has this one setting, under its own key pair. */
export const CHAT_APP = "portal-chat";
const LIVE_CHAT_MISSING = "missing: live messages are off (pages reload every 30 seconds); set it with `pnpm --filter @fxp/portal-chat signing-key:set --env <env>`";

/** Whether apps/portal-chat's committed `.env.<env>` holds CHAT_SIGNING_KEY (names only; null: no file). Missing fails, like the portal's (issue #527). */
export function chatKeyCheck(env: ReleaseEnv, names: readonly string[] | null): Check {
  const name = `${CHAT_APP} ${LIVE_CHAT_KEY}`;
  if (names?.includes(LIVE_CHAT_KEY)) return { name, status: "pass", detail: "set" };
  const detail = names ? LIVE_CHAT_MISSING : `${LIVE_CHAT_MISSING} (no committed .env.${env})`;
  return { name, status: "fail", detail };
}
/** Whether the portal and portal-chat hold the same CHAT_SIGNING_KEY: yes, no or not checked, never a value. A different key refuses every socket and publish. */
export function chatKeyEqualCheck(portal: OpenedSettings, chat: OpenedSettings): Check {
  const name = `${LIVE_CHAT_KEY} equal in portal and ${CHAT_APP}`;
  if (!portal || !chat) return { name, status: "info", detail: "not checked (no private key here)" };
  const a = portal[LIVE_CHAT_KEY]?.trim(), b = chat[LIVE_CHAT_KEY]?.trim();
  if (!a || !b) return { name, status: "info", detail: "not checked (setting missing)" };
  return a === b ? { name, status: "pass", detail: "yes" } : { name, status: "fail", detail: "no" };
}
/**
 * Settings an app must have in every environment's committed file, with what breaks without them. Checked by name only, never a value.
 * DEFAULT_INVITE_PASSWORD: the shared password staff accounts started with before issue #900 (it was hard-coded until v0.187.2, and production showed it to signed-out visitors).
 * It stays required while an account invited or reset before then can still hold it.
 */
export const REQUIRED_KEYS: Partial<Record<EnvApp, Record<string, string>>> = {
  portal: { DEFAULT_INVITE_PASSWORD: "an account invited or reset before issue #900 can still hold it, and the staging seed needs it; add it in apps/portal with `dotenvx set DEFAULT_INVITE_PASSWORD <value> -f .env.<env>`" },
};
/** Each required setting of the app in the target environment's file: set passes, missing fails with what breaks. */
export function requiredKeyChecks(app: EnvApp, env: ReleaseEnv, names: readonly string[]): Check[] {
  return Object.entries(REQUIRED_KEYS[app] ?? {}).map(([key, why]): Check => has(names, key)
    ? { name: `${app} ${key}`, status: "pass", detail: "set (required)" }
    : { name: `${app} ${key}`, status: "fail", detail: `missing in .env.${env} (required): ${why}` });
}
/** PRD story 4a: keys the code reads that may stay unset in both files, by decision. Issue #375: MESSAGES_V2 (the D1 switch is used instead). */
/**
 * Issue #468: AIRWALLEX_WEB_URL and the two path settings only override safe built-in defaults (the live Airwallex web app in production, the sandbox elsewhere).
 * Issues #493, #478 and #817: CV_IMPORT_LOCAL_ORIGIN, LAUNCH_TEST_CODE and CV_AI_LOCAL_ORIGIN are read in a local run only; see LOCAL_ONLY.
 */
export const CODE_OPTIONAL = [
  "LETTER_MAIL_BCC", "ZOHO_BOOKS_READ_ONLY", "GHL_API_BASE", "MAIL_CAPTURE", "ZOHO_ACCOUNTS_BASE", "MESSAGES_V2",
  "AIRWALLEX_WEB_URL", "AIRWALLEX_WEB_BALANCE_PATH", "AIRWALLEX_WEB_CONVERSION_PATH", "CV_IMPORT_LOCAL_ORIGIN", "CV_AI_LOCAL_ORIGIN", "LAUNCH_TEST_CODE",
] as const;
/** Local QA hooks (issues #478, #493 and #817): the code ignores them outside a local run, and they must never be in a committed staging or production file. */
export const LOCAL_ONLY = ["LAUNCH_TEST_CODE", "CV_IMPORT_LOCAL_ORIGIN", "CV_AI_LOCAL_ORIGIN"] as const;
const codeOptional = (key: string) => has(CODE_OPTIONAL, key) || (key.startsWith("ZOHO_BOOKS_") && key !== "ZOHO_BOOKS_ENABLED");
/** Names the code reads that never come from an env file: Worker variables, the runtime secret and the build's own values. */
export const NOT_FILE_KEYS = ["APP_ENV", "DOTENV_PRIVATE_KEY", "ENCRYPTED_ENV", "NODE_ENV", "CLOUDFLARE_ENV"] as const;

/** The setting names of a dotenv file, without the public-key header. Values are dropped on read and never returned. */
function has(list: readonly string[], name: string) { return list.includes(name); }

export function envKeyNames(text: string): string[] {
  const names = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const name = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1];
    if (name && !isPublicKeyName(name)) names.add(name);
  }
  return [...names].sort();
}
/** Whether the file carries its own environment's public-key header (`DOTENV_PUBLIC_KEY_STAGING` in `.env.staging`). The header name differs per file by design. */
export const hasPublicKeyHeader = (text: string, env: ReleaseEnv) => new RegExp(`^\\s*DOTENV_PUBLIC_KEY_${env.toUpperCase()}\\s*=`, "m").test(text);


/** Compares the key names of the target env with the other env's. `set` or `missing` and a reason; never a value. */
export function keyParity(app: EnvApp, env: ReleaseEnv, names: Record<ReleaseEnv, readonly string[]>): Check[] {
  const mine = names[env], theirs = names[otherEnv(env)], other = otherEnv(env);
  // A required key has its own check (`requiredKeyChecks`), in both environments.
  const all = [...new Set([...mine, ...theirs])].filter(key => !(key in (REQUIRED_KEYS[app] ?? {}))).sort();
  return all.map((key): Check => {
    const name = `${app} ${key}`, stagingOnly = has(STAGING_ONLY, key), optional = has(OPTIONAL_KEYS, key);
    if (has(LOCAL_ONLY, key)) return has(mine, key)
      ? { name, status: "fail", detail: "set, but local only (a test hook): remove it" }
      : { name, status: "pass", detail: "missing (local only, deliberate)" };
    if (has(mine, key)) {
      if (env === "production" && stagingOnly) return { name, status: "fail", detail: "set, but staging only: remove it from production" };
      if (env === "production" && has(PRODUCTION_SWITCH_OVERRIDES, key)) return { name, status: "warn", detail: "set: it overrides the D1 switch in Settings (use the D1 switch)" };
      if (!has(theirs, key)) return { name, status: "pass", detail: stagingOnly || optional ? "set (staging only, deliberate)" : `set (${env} only)` };
      return { name, status: "pass", detail: "set" };
    }
    if (stagingOnly && env === "production") return { name, status: "pass", detail: "missing (staging only, deliberate)" };
    if (key === LIVE_CHAT_KEY) return { name, status: "fail", detail: LIVE_CHAT_MISSING };
    if (optional) return { name, status: "pass", detail: "missing (optional)" };
    return { name, status: "fail", detail: `missing (set in ${other})` };
  });
}

/**
 * PRD story 4a: the setting names an app's source reads. Calls `envValue("X")`, `read("X")`, `env("X")` and `setting(env, "X")`, and the string fields of its env type
 * (`X?: string;` in cloudflare.d.ts or types.ts). Names only; the scan never runs code.
 */
export function codeKeysOf(sources: readonly string[], typeSources: readonly string[] = []): string[] {
  const keys = new Set<string>();
  for (const text of sources) for (const match of text.matchAll(/\b(?:envValue|read|env)\(\s*"([A-Z][A-Z0-9_]+)"|\bsetting\(\s*env\s*,\s*"([A-Z][A-Z0-9_]+)"/g)) keys.add(match[1] ?? match[2]);
  for (const text of typeSources) for (const match of text.matchAll(/^\s*([A-Z][A-Z0-9_]+)\??:\s*string\s*;/gm)) keys.add(match[1]);
  return [...keys].filter(key => !has(NOT_FILE_KEYS, key)).sort();
}
/** Keys the code reads that neither env file has: a failure, unless 4a lists them as optional and unset by decision. */
export function codeKeyChecks(app: EnvApp, codeKeys: readonly string[], names: Record<ReleaseEnv, readonly string[]>): Check[] {
  return codeKeys.filter(key => !has(names.staging, key) && !has(names.production, key)).map((key): Check => codeOptional(key)
    ? { name: `${app} ${key}`, status: "pass", detail: "missing (read by the code; optional, unset by decision)" }
    : { name: `${app} ${key}`, status: "fail", detail: "missing (read by the code, in neither file)" });
}

/* ---------- Private checks (PRD story 4b) ---------- */

/** Decrypted settings of one app, held in memory only. Null when no private key is available locally. */
export type OpenedSettings = Record<string, string> | null;
/** The address in a sender such as `FutXPerform <onboarding@example.com>` or `onboarding@example.com`, lower case; null when there is none. */
export const mailDomainOf = (sender: string) => /@([A-Za-z0-9.-]+)>?\s*$/.exec(sender.trim())?.[1]?.toLowerCase() ?? null;

/**
 * Yes, no or not checked, never a value. A missing private key or a missing setting gives `not checked` (INFO), never a failure; the key parity above already
 * reports a missing setting.
 */
export function privateChecks(env: ReleaseEnv, opened: Record<EnvApp, OpenedSettings>, mailDomain?: string): Check[] {
  const portal = opened.portal, notChecked = (name: string, why: string): Check => ({ name, status: "info", detail: `not checked (${why})` });
  const value = (settings: OpenedSettings, key: string) => settings?.[key]?.trim() || undefined;
  const answer = (name: string, ok: boolean, whenNo: Status = "fail"): Check => ({ name, status: ok ? "pass" : whenNo, detail: ok ? "yes" : "no" });
  const one = (name: string, settings: OpenedSettings, keys: string[], judge: (...values: string[]) => Check): Check => {
    if (!settings) return notChecked(name, "no private key here");
    const values = keys.map(key => value(settings, key));
    return values.some(item => item === undefined) ? notChecked(name, "setting missing") : judge(...values as string[]);
  };
  const equal = (key: string, other: EnvApp): Check => {
    const name = `${key} equal in portal and ${other}`;
    if (!portal || !opened[other]) return notChecked(name, "no private key here");
    const a = value(portal, key), b = value(opened[other], key);
    return a === undefined || b === undefined ? notChecked(name, "setting missing") : answer(name, a === b);
  };
  const domain = (key: string): Check => {
    const name = `${key} uses the mail domain`;
    if (!mailDomain?.trim()) return notChecked(name, "give --mail-domain");
    return one(name, portal, [key], sender => answer(name, mailDomainOf(sender) === mailDomain.trim().toLowerCase()));
  };
  const address = PORTAL_APP_URL[env];
  return [
    one(`APP_URL matches ${address}`, portal, ["APP_URL"], url => { let origin = ""; try { origin = new URL(url).origin; } catch { /* no */ } return answer(`APP_URL matches ${address}`, origin === address); }),
    portal ? { name: "Zoho on", status: value(portal, "ZOHO_BOOKS_ENABLED")?.toLowerCase() === "true" ? "warn" : "pass", detail: value(portal, "ZOHO_BOOKS_ENABLED")?.toLowerCase() === "true" ? "yes (stays off until its keys and VAT rule are confirmed)" : "no" } : notChecked("Zoho on", "no private key here"),
    one("SUPPORT_WHATSAPP valid number", portal, ["SUPPORT_WHATSAPP"], number => answer("SUPPORT_WHATSAPP valid number", supportWhatsappUrl(number) !== undefined)),
    equal("SYNC_CRON_SECRET", "ghl-contact-sync"),
    equal("SEARCH_ENGINE_TOKEN", "portal-search-engine"),
    domain("RESEND_MAIL_FROM"),
    domain("LETTER_MAIL_FROM"),
  ];
}

/* ---------- Workers, admins, on-hold records, GHL writes, Time Travel ---------- */

/** The six Workers a release deploys, in deploy order. Issue #375: portal-chat before the portal (its CHAT binding). */
export const RELEASE_WORKERS = ["portal-search-engine", "welcome-pdf", "cv-info-redact", "portal-chat", "portal", "ghl-contact-sync"] as const;

/**
 * PRD stories 6 and 6c: the current version of a Worker from `wrangler deployments list --json` (oldest first), for rollback. A Worker that does not exist yet is a first
 * deploy. Anything else that fails is a warning: the rollback then has no recorded target.
 */
export function workerVersionCheck(worker: string, result: { status: number; stdout: string; stderr: string }): Check {
  if (result.status !== 0) {
    return /not found|does not exist|10007/i.test(`${result.stderr}\n${result.stdout}`)
      ? { name: worker, status: "info", detail: "first deploy (no earlier version: a rollback keeps it)" }
      : { name: worker, status: "warn", detail: "version not read: record it by hand before the release" };
  }
  try {
    const list = JSON.parse(result.stdout.slice(Math.max(0, result.stdout.indexOf("[")))) as { versions?: { version_id?: string; percentage?: number }[] }[];
    const latest = list[list.length - 1];
    if (!latest) return { name: worker, status: "info", detail: "first deploy (no earlier version: a rollback keeps it)" };
    const versions = (latest.versions ?? []).map(item => `${item.version_id}${item.percentage !== undefined && item.percentage !== 100 ? ` (${item.percentage}%)` : ""}`);
    return { name: worker, status: "pass", detail: `version ${versions.join(", ") || "unknown"}` };
  } catch { return { name: worker, status: "warn", detail: "version not read: record it by hand before the release" }; }
}

/** PRD story 6a: active admins only (the funds roles do not exist on 0.3.66). None means stop and decide the path before the release. */
export const ACTIVE_ADMINS_SQL = "SELECT count(*) n FROM account WHERE role = 'admin' AND status = 'active'";
export function adminCheck(count: number | null): Check {
  if (count === null) return { name: "active admins", status: "fail", detail: "could not be read" };
  return count > 0 ? { name: "active admins", status: "pass", detail: String(count) } : { name: "active admins", status: "fail", detail: "0: stop, and decide how the first admin is made before the release" };
}

/** PRD story 6b: the daily sync purges rejected on-hold records 180 days after the decision. 178 days catches those that cross it during the 48-hour watch. */
export const ON_HOLD_NOTICE_DAYS = 178;
/** Works on the 0.3.66 schema, where `purged_at` (migration 0029) does not exist yet. */
export const onHoldSql = (hasPurgedAt: boolean, nowMs: number) =>
  `SELECT count(*) n FROM onboarding_submissions WHERE status = 'rejected'${hasPurgedAt ? " AND purged_at IS NULL" : ""} AND decided_at IS NOT NULL AND decided_at <= '${new Date(nowMs - ON_HOLD_NOTICE_DAYS * 86_400_000).toISOString()}'`;
export function onHoldCheck(count: number | null): Check {
  const name = `rejected on-hold records older than ${ON_HOLD_NOTICE_DAYS} days`;
  if (count === null) return { name, status: "warn", detail: "could not be read: count them by hand before the release" };
  return count === 0 ? { name, status: "pass", detail: "0" } : { name, status: "warn", detail: `${count}: the owner decides before the release (postpone, or export their files first); the first scheduled sync purges them` };
}

/** Testing decision "Staging GHL writes": the D1 switch `ghl_staging_writes` must be off for the whole rehearsal, because it allows writes to the production GHL location. */
export function ghlStagingWritesCheck(sync: GhlSyncRead, nowMs: number): Check {
  const name = "staging GHL writes (ghl_staging_writes)";
  if (sync.state === "failed") return { name, status: "fail", detail: "could not be read" };
  const gate = ghlWriteGate({ environment: "staging", readOnlySetting: undefined, sync, now: nowMs });
  return gate.readOnly ? { name, status: "pass", detail: sync.state === "absent" ? "off" : "off (expired)" } : { name, status: "fail", detail: `on until ${sync.state === "set" ? sync.until : "?"}: turn it off in Settings before the rehearsal` };
}

/** PRD story 6d. Neither wrangler nor the D1 API shows the plan, so the rule is printed for a check by hand. */
export const timeTravelCheck = (): Check => ({ name: "D1 Time Travel retention", status: "info", detail: "plan: check (30 days on Workers Paid, 7 days on Free); a bookmark older than that cannot be restored" });

/* ---------- Worker secrets ---------- */

/** The Workers that open an encrypted env file at runtime, so each needs its DOTENV_PRIVATE_KEY secret (`pnpm secrets:upload --env X` in the app). */
export const ENV_WORKERS: Record<EnvApp, string> = { portal: "portal", "portal-search-engine": "portal-search-engine", "ghl-contact-sync": "ghl-contact-sync" };
export const workerName = (base: string, env: ReleaseEnv) => `${base}-${env}`;

/** Names from `wrangler secret list --format json` (an array of `{ name, type }`). Anything else gives null. */
export function secretNames(stdout: string): string[] | null {
  try {
    const parsed = JSON.parse(stdout.slice(Math.max(0, stdout.indexOf("[")))) as unknown;
    return Array.isArray(parsed) ? parsed.map(item => String((item as { name?: unknown }).name ?? "")).filter(Boolean) : null;
  } catch { return null; }
}
export function secretCheck(worker: string, names: string[] | null): Check {
  const name = `${worker} DOTENV_PRIVATE_KEY`;
  if (!names) return { name, status: "fail", detail: "missing (the Worker or its secret list could not be read)" };
  return names.includes("DOTENV_PRIVATE_KEY") ? { name, status: "pass", detail: "set" } : { name, status: "fail", detail: "missing: run `pnpm secrets:upload --env <env>` in the app" };
}

/* ---------- Cloudflare resources ---------- */

export type ResourceKind = "D1 database" | "queue" | "R2 bucket";
export type Resource = { kind: ResourceKind; name: string; id?: string; app: string };
/** The parts of a read wrangler config that name resources (the result of wrangler's `unstable_readConfig` for one env). */
export type ConfigResources = {
  d1_databases?: { database_name?: string; database_id?: string }[];
  r2_buckets?: { bucket_name?: string }[];
  queues?: { producers?: { queue: string }[]; consumers?: { queue: string; dead_letter_queue?: string }[] };
};

/** Every D1 database, queue and R2 bucket that one env block names, once each. */
export function resourcesOf(app: string, config: ConfigResources): Resource[] {
  const out: Resource[] = [], seen = new Set<string>();
  const add = (resource: Resource) => { const key = `${resource.kind}:${resource.name}`; if (resource.name && !seen.has(key)) { seen.add(key); out.push(resource); } };
  for (const database of config.d1_databases ?? []) add({ kind: "D1 database", name: String(database.database_name ?? ""), id: database.database_id, app });
  for (const queue of [...(config.queues?.producers ?? []).map(item => item.queue), ...(config.queues?.consumers ?? []).flatMap(item => [item.queue, item.dead_letter_queue ?? ""])]) add({ kind: "queue", name: queue, app });
  for (const bucket of config.r2_buckets ?? []) add({ kind: "R2 bucket", name: String(bucket.bucket_name ?? ""), app });
  return out;
}

/** `wrangler d1 list --json`: name and id of each database. */
export function d1List(stdout: string): { name: string; uuid: string }[] | null {
  try {
    const parsed = JSON.parse(stdout.slice(Math.max(0, stdout.indexOf("[")))) as unknown;
    return Array.isArray(parsed) ? parsed.map(item => ({ name: String((item as { name?: unknown }).name ?? ""), uuid: String((item as { uuid?: unknown }).uuid ?? "") })) : null;
  } catch { return null; }
}
/** A name stands alone in wrangler's text output (`portal-files` is not found inside `portal-files-production`). */
export const namedIn = (text: string, name: string) => new RegExp(`(^|[^A-Za-z0-9_-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^A-Za-z0-9_-])`, "m").test(text);

export type AccountLists = { d1: { name: string; uuid: string }[] | null; queues: string | null; buckets: string | null };
export function resourceChecks(resources: Resource[], lists: AccountLists): Check[] {
  return resources.map((resource): Check => {
    const name = `${resource.kind} ${resource.name} (${resource.app})`;
    if (resource.kind === "D1 database") {
      if (!lists.d1) return { name, status: "fail", detail: "missing (the database list could not be read)" };
      const found = lists.d1.find(item => item.name === resource.name);
      if (!found) return { name, status: "fail", detail: "missing" };
      return resource.id && found.uuid !== resource.id ? { name, status: "fail", detail: "exists, but its id differs from wrangler.jsonc" } : { name, status: "pass", detail: "exists" };
    }
    const text = resource.kind === "queue" ? lists.queues : lists.buckets;
    if (text === null) return { name, status: "fail", detail: `missing (the ${resource.kind} list could not be read)` };
    return namedIn(text, resource.name) ? { name, status: "pass", detail: "exists" } : { name, status: "fail", detail: "missing" };
  });
}

/* ---------- Health ---------- */

/**
 * The health URL a release check reads. The unique `check` query makes the URL miss Cloudflare's cache in front of the Worker (Workers Caching, issue #660): on the
 * 0.212.2 release the Frankfurt colo kept the old Worker's `/api/health` answer (no cache header, so stored by default) after the deploy, and the smoke check read version
 * 0.196.5 from it. A query the cache has never seen always reaches the Worker.
 */
export const healthUrl = (base: string, now: number) => `${base.replace(/\/+$/, "")}/api/health?check=${now}`;

export type Health = { ready: boolean; version: string; environment: string; appUrl: string | null };

/** The body of GET /api/health. `appUrl` is null on a build older than 0.89.0. Anything that is not a health body gives null. */
export function parseHealth(text: string): Health | null {
  let body: Record<string, unknown>;
  try { body = JSON.parse(text) as Record<string, unknown>; } catch { return null; }
  if (!body || typeof body !== "object" || typeof body.ready !== "boolean" || typeof body.version !== "string") return null;
  return { ready: body.ready, version: body.version, environment: typeof body.environment === "string" ? body.environment : "unknown", appUrl: typeof body.appUrl === "string" ? body.appUrl : null };
}

/**
 * Judges the live health. `mode` is "smoke" after a release (every point must match) or "preflight" before it (the live version is old by design, so a different version is
 * reported, not failed, and an old build without `appUrl` or with a different `appUrl` is a warning).
 */
export function healthChecks(env: ReleaseEnv, status: number | null, health: Health | null, version: string, mode: "smoke" | "preflight"): Check[] {
  if (status === null || !health) return [{ name: "health", status: mode === "smoke" ? "fail" : "warn", detail: status === null ? "no answer from /api/health" : `/api/health answered ${status} without a health body` }];
  const expected = PORTAL_APP_URL[env], old = mode === "preflight" ? "warn" : "fail";
  return [
    { name: "ready", status: health.ready ? "pass" : "fail", detail: health.ready ? "ready" : `not ready (${status})` },
    { name: "environment", status: health.environment === env ? "pass" : "fail", detail: health.environment === env ? env : `${health.environment}, expected ${env}` },
    health.version === version ? { name: "version", status: "pass", detail: version }
      : { name: "version", status: mode === "smoke" ? "fail" : "pass", detail: `live ${health.version}, ${mode === "smoke" ? "expected" : "release"} ${version}` },
    health.appUrl === null ? { name: "appUrl", status: old, detail: mode === "preflight" ? "not reported (build older than 0.89.0)" : "not reported" }
      // Before a release the live build may still carry the APP_URL the release changes (0.166.1: workers.dev to the proxy domain): a warning, as an old version is.
      // The committed APP_URL is checked by the private checks; after the release the smoke check fails any difference.
      : { name: "appUrl", status: health.appUrl === expected ? "pass" : old, detail: health.appUrl === expected ? expected : `${health.appUrl}, expected ${expected}` },
  ];
}

/* ---------- Migrations and row counts ---------- */

/** Migration files (`NNNN_name.sql`) that the database's `d1_migrations` table does not list, in order. */
export function pendingMigrations(files: readonly string[], applied: readonly string[]): string[] {
  const done = new Set(applied);
  return files.filter(file => /^\d+_.+\.sql$/.test(file) && !done.has(file)).sort();
}
export function migrationCheck(database: string, pending: string[] | null): Check {
  const name = `${database} migrations`;
  if (!pending) return { name, status: "fail", detail: "the applied list could not be read" };
  if (!pending.length) return { name, status: "pass", detail: "0 pending" };
  return { name, status: "pass", detail: `${pending.length} pending (${pending[0]} to ${pending[pending.length - 1]})` };
}

/* ---------- Report ---------- */

const MARK: Record<Status, string> = { pass: "PASS", warn: "WARN", fail: "FAIL", info: "INFO", skip: "SKIP" };
const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
export const exitCode = (sections: Section[]) => sections.some(section => section.checks.some(check => check.status === "fail")) ? 1 : 0;

/** Markdown with one table per section and a summary line. Only names, statuses, counts and versions go in. */
export function renderReport(title: string, sections: Section[], tables: { heading: string; rows: [string, number][] }[] = []): string {
  const all = sections.flatMap(section => section.checks), count = (status: Status) => all.filter(check => check.status === status).length;
  const lines = [`## ${title}`, "", `Result: ${count("fail") ? "**FAIL**" : "PASS"} (${count("pass")} pass, ${count("warn")} warn, ${count("fail")} fail, ${count("info")} info, ${count("skip")} skipped)`];
  for (const section of sections) {
    lines.push("", `### ${section.heading}`, "");
    if (section.note) lines.push(section.note, "");
    if (!section.checks.length) { lines.push("Nothing to check."); continue; }
    lines.push("| Check | Result | Detail |", "| --- | --- | --- |", ...section.checks.map(check => `| ${cell(check.name)} | ${MARK[check.status]} | ${cell(check.detail)} |`));
  }
  for (const table of tables) {
    lines.push("", `### ${table.heading}`, "");
    if (!table.rows.length) { lines.push("No tables."); continue; }
    lines.push("| Table | Rows |", "| --- | ---: |", ...table.rows.map(([name, rows]) => `| ${cell(name)} | ${rows} |`));
  }
  return `${lines.join("\n")}\n`;
}

/* ---------- Backup ---------- */

/** True when `target` is `root` or inside it. Both are absolute, resolved paths (the adapter resolves them). */
export function isInside(target: string, root: string): boolean {
  const strip = (path: string) => path.replace(/[\\/]+$/, "") || "/";
  const a = strip(target), b = strip(root);
  return a === b || a.startsWith(b === "/" ? "/" : `${b}/`) || a.startsWith(`${b}\\`);
}
/** The bookmark from `wrangler d1 time-travel info <db> --json`. */
export function bookmarkOf(stdout: string): string | null {
  try { const parsed = JSON.parse(stdout.slice(Math.max(0, stdout.indexOf("{")))) as { bookmark?: unknown }; return typeof parsed.bookmark === "string" && parsed.bookmark ? parsed.bookmark : null; } catch { return null; }
}
export const exportFileName = (database: string, at: Date) => `${database}-${at.toISOString().replace(/[:.]/g, "-")}.sql`;

export type BackupRecord = { env: ReleaseEnv; version: string; at: Date; portal: { database: string; bookmark: string; exportPath: string }; engine: { database: string; bookmark: string; exportPath: string } };
/** The block to paste into the release notes: both bookmarks, both export paths, the personal-data warning and the restore commands. */
export function releaseNotesBlock(record: BackupRecord): string {
  const { env } = record;
  return [
    `### Backup before v${record.version}${env === "staging" ? "-staging" : ""} (${env})`,
    "",
    `Taken ${record.at.toISOString()}.`,
    "",
    `- ${record.portal.database} bookmark: \`${record.portal.bookmark}\``,
    `- ${record.engine.database} bookmark: \`${record.engine.bookmark}\``,
    `- Export of ${record.portal.database}: \`${record.portal.exportPath}\``,
    `- Export of ${record.engine.database}: \`${record.engine.exportPath}\``,
    "",
    "The export files hold personal data (PII), password hashes and sessions. Keep them on an encrypted disk, outside the repo (mode 0600). Delete them after the 48-hour watch.",
    "",
    "Restore (only before the first real registration or payment; a restore drops every later write):",
    "",
    "```sh",
    `cd apps/portal && pnpm exec wrangler d1 time-travel restore ${record.portal.database} --bookmark=${record.portal.bookmark} --env ${env}`,
    `cd apps/portal-search-engine && pnpm exec wrangler d1 time-travel restore ${record.engine.database} --bookmark=${record.engine.bookmark} --env ${env}`,
    "```",
    "",
  ].join("\n");
}

/* ---------- Smoke ---------- */

/** Not in the webhook's HANDLED_EVENTS, so the webhook only stores it as ignored (PRD story 15). */
export const SMOKE_EVENT = "smoke.check";
/** The test event: a name the webhook does not handle, so it is stored as `ignored` and touches no deposit. A new id per run, else the webhook answers `duplicate`. */
export const smokeEvent = (nowMs: number) => ({ id: `smoke_${nowMs}`, name: SMOKE_EVENT, data: { object: {} } });

/** The signed POST for the test event: `x-timestamp` is now in milliseconds and `x-signature` uses the webhook's own helper. The secret goes into the HMAC only. */
export async function signedSmokeRequest(baseUrl: string, secret: string, nowMs: number): Promise<{ url: string; init: RequestInit & { headers: Record<string, string>; body: string }; eventId: string }> {
  const event = smokeEvent(nowMs), body = JSON.stringify(event), timestamp = String(nowMs);
  return { url: `${baseUrl}/api/webhooks/airwallex`, eventId: event.id, init: { method: "POST", headers: { "content-type": "application/json", "x-timestamp": timestamp, "x-signature": await signatureOf(secret, timestamp, body) }, body } };
}

export function unsignedWebhookCheck(status: number | null): Check {
  const name = "webhook without signature";
  if (status === 401) return { name, status: "pass", detail: "401" };
  if (status === 503) return { name, status: "fail", detail: "503: AIRWALLEX_WEBHOOK_SECRET is not set for this Worker" };
  if (status === 404) return { name, status: "fail", detail: "404: this build has no Airwallex webhook" };
  return { name, status: "fail", detail: status === null ? "no answer" : `${status}, expected 401` };
}
export function signedWebhookCheck(status: number | null, text: string): Check {
  const name = `signed ${SMOKE_EVENT} event`;
  let body: { ignored?: unknown; duplicate?: unknown } = {};
  try { body = JSON.parse(text) as typeof body; } catch { /* judged below */ }
  if (status === 200 && body.ignored === true) return { name, status: "pass", detail: "200, ignored" };
  if (status === 200 && body.duplicate === true) return { name, status: "fail", detail: "200, duplicate: the event id was used before (each run needs a new id)" };
  if (status === 401) return { name, status: "fail", detail: "401: the signature or the time is wrong (another secret, or a clock more than 5 minutes off)" };
  if (status === 400) return { name, status: "fail", detail: "400: the test body is malformed (not a signature problem)" };
  if (status === 503) return { name, status: "fail", detail: "503: AIRWALLEX_WEBHOOK_SECRET is not set for this Worker" };
  return { name, status: "fail", detail: status === null ? "no answer" : `${status}, expected 200 and ignored:true` };
}
export const pageCheck = (name: string, status: number | null): Check =>
  status === 200 ? { name, status: "pass", detail: "200" } : { name, status: "fail", detail: status === null ? "no answer" : `${status}, expected 200` };

/** How old the latest cron run may be: the search engine runs hourly, the contact sync every 15 minutes (issue #502; daily before), so an hour is four missed runs. */
export const CRON_LIMIT_MS = { engine: 2 * 3_600_000, contactSync: 1 * 3_600_000 } as const;
export type CronRun = { at: number; status: string } | null;
const CRON_NAMES = { engine: "search engine index run", contactSync: "contact sync run" } as const;
/** PRD story 16: production only. Within the limit and done is a pass; late, failed, missing or unreadable is a fail. */
export function cronCheck(job: keyof typeof CRON_LIMIT_MS, run: CronRun | undefined, nowMs: number): Check {
  const name = CRON_NAMES[job];
  if (run === undefined) return { name, status: "fail", detail: "the run list could not be read" };
  if (run === null) return { name, status: "fail", detail: "no cron run yet" };
  const age = nowMs - run.at, when = `${new Date(run.at).toISOString()} (${Math.max(0, Math.round(age / 60_000))} min ago, ${run.status})`;
  if (run.status !== "done") return { name, status: "fail", detail: `latest ${when}` };
  return age <= CRON_LIMIT_MS[job] ? { name, status: "pass", detail: `latest ${when}` } : { name, status: "fail", detail: `latest ${when}, older than ${CRON_LIMIT_MS[job] / 3_600_000} h` };
}
/** Staging has no crons (both wrangler configs keep them empty): the cron checks print skipped there. */
export const cronSkipped = (): Check[] => (Object.keys(CRON_NAMES) as (keyof typeof CRON_NAMES)[]).map(job => ({ name: CRON_NAMES[job], status: "skip", detail: "skipped (staging has no crons)" }));
/** The 15-minute payment-jobs run keeps no run row, so it is a step by hand. */
export const paymentJobsStep = (env: ReleaseEnv): Check => env === "production"
  ? { name: "15-minute payment-jobs run", status: "info", detail: "manual: in the Cloudflare dashboard, ghl-contact-sync-production > trigger history or Workers Logs, confirm a */15 run after the deploy" }
  : { name: "15-minute payment-jobs run", status: "skip", detail: "skipped (staging has no crons)" };

/** A run time from D1: the engine stores Unix milliseconds, the contact sync an ISO text. */
export function runAt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) { const parsed = /^\d+$/.test(value.trim()) ? Number(value.trim()) : Date.parse(value.trim().replace(" ", "T").replace(/(T[\d:.]+)$/, "$1Z")); return Number.isFinite(parsed) ? parsed : null; }
  return null;
}

/* ---------- Migration rehearsal (PRD story 34) ---------- */

/** `player_contacts` may grow only through migration 0028's `skipped-` backfill (expected 0 rows on production). */
export const GROWS_BY_BACKFILL = "player_contacts";
export const SKIPPED_CONTACTS_SQL = "SELECT count(*) n FROM player_contacts WHERE contact_id LIKE 'skipped-%'";

/** Every application table that existed before the migrations keeps its row count. A missing table is a difference. */
export function rowCountChecks(before: Record<string, number>, after: Record<string, number>, skippedGrowth: number): Check[] {
  return Object.keys(before).sort().map((table): Check => {
    const was = before[table], now = after[table];
    if (now === undefined) return { name: table, status: "fail", detail: `${was} rows before, table gone after` };
    if (table === GROWS_BY_BACKFILL && now - was === skippedGrowth && skippedGrowth > 0) return { name: table, status: "pass", detail: `${was} to ${now} (the skipped- backfill only)` };
    return now === was ? { name: table, status: "pass", detail: String(now) } : { name: table, status: "fail", detail: `${was} before, ${now} after` };
  });
}
export function ledgerCheck(before: number, after: number, pending: number): Check {
  return after - before === pending ? { name: "migration ledger", status: "pass", detail: `${before} to ${after} (+${pending})` } : { name: "migration ledger", status: "fail", detail: `${before} to ${after}, expected +${pending}` };
}

/** 0059's mapping of the Addendum A regions to the pack's 8, as SQL on the backup row `b` (copied from migrations/0059_pack_struggles_regions.sql, section 5). */
const MAPPED_REGION = `CASE
    WHEN b.region IS NULL THEN NULL
    WHEN b.region = 'nordic_baltic' THEN 'scandinavia'
    WHEN b.region = 'europe' THEN CASE
      WHEN b.country IN ('GB', 'IE', 'IM', 'JE', 'GG') THEN 'uk_ireland'
      WHEN b.country IN ('FR', 'BE', 'NL', 'LU', 'MC', 'ES', 'PT', 'AD', 'IT', 'SM', 'VA', 'MT', 'GI') THEN 'western_europe'
      WHEN b.country IN ('HR', 'BA', 'RS', 'ME', 'MK', 'AL', 'XK', 'GR', 'CY', 'BG', 'RO', 'MD', 'UA', 'BY', 'RU', 'TR', 'GE', 'AM', 'AZ', 'IL') THEN 'eastern_europe'
      ELSE 'central_europe' END
    WHEN b.region IN ('north_america', 'oceania', 'asia') THEN b.region
    ELSE NULL END`;
/** One row: the two counts and the number of countries whose region is not 0059's mapping of the backup (or that are in one table only). */
export const COUNTRY_REGIONS_SQL = `SELECT (SELECT count(*) FROM country_regions) current, (SELECT count(*) FROM country_regions_addendum_backup) backup,
  (SELECT count(*) FROM country_regions_addendum_backup b LEFT JOIN country_regions c ON c.country = b.country WHERE c.country IS NULL OR c.region IS NOT (${MAPPED_REGION})) mismatched`;
export function countryRegionsCheck(row: { current: number; backup: number; mismatched: number } | null): Check {
  const name = "country_regions against country_regions_addendum_backup";
  if (!row) return { name, status: "fail", detail: "could not be read" };
  return row.current === row.backup && row.mismatched === 0 ? { name, status: "pass", detail: `${row.current} countries, keys and regions as 0059 maps them` } : { name, status: "fail", detail: `${row.current} countries, ${row.backup} in the backup, ${row.mismatched} not as 0059 maps them` };
}
/** Where player_goals and payment_plans rows exist, `regions_json`, `struggles_json` and `vat_state` are set. */
export const UNSET_GOALS_SQL = "SELECT (SELECT count(*) FROM player_goals WHERE regions_json IS NULL OR struggles_json IS NULL) goals, (SELECT count(*) FROM payment_plans WHERE vat_state IS NULL) plans";
export function unsetColumnsCheck(row: { goals: number; plans: number } | null): Check {
  const name = "player_goals regions and struggles, payment_plans vat_state";
  if (!row) return { name, status: "fail", detail: "could not be read" };
  return row.goals === 0 && row.plans === 0 ? { name, status: "pass", detail: "set on every row" } : { name, status: "fail", detail: `${row.goals} goals rows and ${row.plans} plans without them` };
}
