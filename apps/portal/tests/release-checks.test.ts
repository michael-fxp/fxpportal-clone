import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { PrivateKey, encrypt } from "eciesjs";
import pkg from "../package.json";
import { signatureOf } from "../src/lib/airwallex-signature";
import {
  PORTAL_ADDRESS, PORTAL_APP_URL, adminCheck, chatKeyCheck, chatKeyEqualCheck, codeKeyChecks, codeKeysOf, countryRegionsCheck, cronCheck, cronSkipped, d1List, envKeyNames, exitCode, ghlStagingWritesCheck, hasPublicKeyHeader, healthChecks,
  isInside, keyParity, ledgerCheck, mailDomainOf, namedIn, onHoldCheck, onHoldSql, paymentJobsStep, parseHealth, pendingMigrations, privateChecks, releaseEnvOf, releaseNotesBlock, renderReport,
  resourceChecks, resourcesOf, rowCountChecks, runAt, secretCheck, secretNames, signedSmokeRequest, signedWebhookCheck, smokeEvent, unsetColumnsCheck, unsignedWebhookCheck, workerVersionCheck,
} from "../src/lib/release-checks";
import type { Check, EnvApp, OpenedSettings, ReleaseEnv } from "../src/lib/release-checks";
import { airwallexWebhook, signatureOf as webhookSignatureOf } from "../src/server/airwallex-deposits";
import type { FlowDeps } from "../src/server/payment-flow";
import { backup, canonicalPath } from "../scripts/release-backup";
import type { BackupDeps } from "../scripts/release-backup";
import { openText, preflight } from "../scripts/release-preflight";
import type { PreflightDeps } from "../scripts/release-preflight";
import { rehearse } from "../scripts/release-rehearse";
import type { RehearseDeps } from "../scripts/release-rehearse";
import { smoke } from "../scripts/release-smoke";
import type { SmokeDeps } from "../scripts/release-smoke";
import { REPO_ROOT, accessHeaders, readEnvConfig, wranglerRunner } from "../scripts/lib/release-target";
import type { RunResult, Runner } from "../scripts/lib/release-target";
import { openPortalDb } from "./portal-db";

/*
 * Issue #349: the release preflight, backup, smoke check and migration rehearsal. Nothing here reaches Cloudflare or a real address: remote wrangler is a fake runner,
 * fetch is a fake, private keys are made up here, and the rehearsal runs wrangler's local simulator only. Rules under test: key names only (no value is ever printed),
 * a missing required key or resource fails, the exports never land in the repo, the signed smoke event uses the webhook's own signature helper and is stored as ignored,
 * and the rehearsal fails on any row-count difference.
 */

const by = (checks: Check[], name: string) => { const found = checks.find(check => check.name === name); assert.ok(found, `no check named ${name}`); return found; };
const ok = (stdout: string): RunResult => ({ status: 0, stdout, stderr: "" });
const failed = (stderr = "✘ [ERROR] Authentication error"): RunResult => ({ status: 1, stdout: "", stderr });
const d1Json = (results: Record<string, unknown>[]) => ok(`${JSON.stringify([{ results, success: true }])}`);

test("--env is required and is staging or production", () => {
  assert.equal(releaseEnvOf(["--env", "staging"]), "staging");
  assert.equal(releaseEnvOf(["x", "--env", "production"]), "production");
  assert.throws(() => releaseEnvOf([]), /--env staging or --env production/);
  assert.throws(() => releaseEnvOf(["--env", "prod"]), /got "prod"/);
});

/* ---------- Env keys ---------- */

const STAGING_FILE = `#/---[DOTENV_PUBLIC_KEY]---/
DOTENV_PUBLIC_KEY_STAGING="02aaaa"
APP_URL=encrypted:STAGINGAPPURLVALUE
AIRWALLEX_WEBHOOK_SECRET=encrypted:STAGINGWEBHOOKVALUE
FX_FAKE_RATES=encrypted:STAGINGFAKEVALUE
GHL_READ_ONLY=encrypted:STAGINGREADONLYVALUE
PAYMENT_FLOW_V2=encrypted:STAGINGFLOWVALUE
`;
const PRODUCTION_FILE = `DOTENV_PUBLIC_KEY_PRODUCTION="03bbbb"
APP_URL="encrypted:PRODUCTIONAPPURLVALUE"
LIVE_ONLY_KEY=encrypted:PRODUCTIONONLYVALUE
`;

test("envKeyNames keeps names only and leaves out the public-key header", () => {
  const names = envKeyNames(STAGING_FILE);
  assert.deepEqual(names, ["AIRWALLEX_WEBHOOK_SECRET", "APP_URL", "FX_FAKE_RATES", "GHL_READ_ONLY", "PAYMENT_FLOW_V2"]);
  assert.equal(JSON.stringify(names).includes("VALUE"), false, "no value comes back");
  assert.equal(hasPublicKeyHeader(STAGING_FILE, "staging"), true);
  assert.equal(hasPublicKeyHeader(STAGING_FILE, "production"), false, "the header is named for the file's own environment");
});

test("production: a key staging has is missing, deliberate staging-only keys are not flagged, and a production-only key is listed", () => {
  const checks = keyParity("portal", "production", { staging: envKeyNames(STAGING_FILE), production: envKeyNames(PRODUCTION_FILE) });
  assert.deepEqual(by(checks, "portal AIRWALLEX_WEBHOOK_SECRET"), { name: "portal AIRWALLEX_WEBHOOK_SECRET", status: "fail", detail: "missing (set in staging)" });
  assert.equal(by(checks, "portal FX_FAKE_RATES").status, "pass");
  assert.equal(by(checks, "portal FX_FAKE_RATES").detail, "missing (staging only, deliberate)");
  assert.equal(by(checks, "portal GHL_READ_ONLY").status, "pass");
  assert.equal(by(checks, "portal PAYMENT_FLOW_V2").detail, "missing (optional)");
  assert.deepEqual(by(checks, "portal LIVE_ONLY_KEY"), { name: "portal LIVE_ONLY_KEY", status: "pass", detail: "set (production only)" });
  assert.equal(by(checks, "portal APP_URL").detail, "set");
  for (const check of checks) assert.match(check.detail, /^(set|missing)\b/, "set or missing, then a reason");
});

test("production carrying a staging-only key fails, and PAYMENT_FLOW_V2 there warns", () => {
  const checks = keyParity("portal", "production", { staging: [], production: ["GHL_READ_ONLY", "PAYMENT_FLOW_V2"] });
  assert.equal(by(checks, "portal GHL_READ_ONLY").status, "fail");
  assert.equal(by(checks, "portal PAYMENT_FLOW_V2").status, "warn");
});

// Issue #527: the live chat's key is required: missing fails in production as in staging. MESSAGES_V2 is optional like PAYMENT_FLOW_V2.
// Issue #507: MESSAGES_V2 is set in production on purpose (no Settings switch), so it passes there; PAYMENT_FLOW_V2 still warns.
test("production without CHAT_SIGNING_KEY fails (live messages off), MESSAGES_V2 is optional and passes when set in production", () => {
  const checks = keyParity("portal", "production", { staging: ["CHAT_SIGNING_KEY", "MESSAGES_V2"], production: [] });
  assert.deepEqual(by(checks, "portal CHAT_SIGNING_KEY"), { name: "portal CHAT_SIGNING_KEY", status: "fail", detail: "missing: live messages are off (pages reload every 30 seconds); set it with `pnpm --filter @fxp/portal-chat signing-key:set --env <env>`" });
  assert.equal(by(checks, "portal MESSAGES_V2").detail, "missing (optional)");
  assert.equal(by(keyParity("portal", "production", { staging: [], production: ["MESSAGES_V2", "CHAT_SIGNING_KEY"] }), "portal MESSAGES_V2").status, "pass");
  assert.equal(by(keyParity("portal", "production", { staging: ["CHAT_SIGNING_KEY"], production: ["CHAT_SIGNING_KEY"] }), "portal CHAT_SIGNING_KEY").status, "pass");
  assert.equal(by(keyParity("portal", "staging", { staging: ["CHAT_SIGNING_KEY"], production: [] }), "portal CHAT_SIGNING_KEY").status, "pass");
  assert.equal(by(keyParity("portal", "staging", { staging: [], production: ["CHAT_SIGNING_KEY"] }), "portal CHAT_SIGNING_KEY").status, "fail", "missing in staging fails too");
  assert.equal(codeKeyChecks("portal", ["MESSAGES_V2"], { staging: [], production: [] })[0].status, "pass", "the code reads it; unset by decision");
});

// Issue #375: apps/portal-chat holds the other copy of CHAT_SIGNING_KEY. Missing fails in both environments (issue #527); the two copies must be equal. Never a value.
test("portal-chat CHAT_SIGNING_KEY: set passes, missing fails; the equality check says yes, no or not checked", () => {
  assert.deepEqual(chatKeyCheck("production", ["CHAT_SIGNING_KEY"]), { name: "portal-chat CHAT_SIGNING_KEY", status: "pass", detail: "set" });
  assert.equal(chatKeyCheck("production", []).status, "fail");
  assert.match(chatKeyCheck("production", null).detail, /no committed \.env\.production/);
  assert.equal(chatKeyCheck("staging", null).status, "fail");
  assert.deepEqual(chatKeyEqualCheck({ CHAT_SIGNING_KEY: "a" }, { CHAT_SIGNING_KEY: "a" }), { name: "CHAT_SIGNING_KEY equal in portal and portal-chat", status: "pass", detail: "yes" });
  assert.deepEqual(chatKeyEqualCheck({ CHAT_SIGNING_KEY: "a" }, { CHAT_SIGNING_KEY: "b" }), { name: "CHAT_SIGNING_KEY equal in portal and portal-chat", status: "fail", detail: "no" });
  assert.equal(chatKeyEqualCheck({ CHAT_SIGNING_KEY: "a" }, null).detail, "not checked (no private key here)");
  assert.equal(chatKeyEqualCheck({}, { CHAT_SIGNING_KEY: "a" }).detail, "not checked (setting missing)");
});

test("staging: deliberate staging-only keys pass, and a key only production has is missing", () => {
  const checks = keyParity("portal", "staging", { staging: envKeyNames(STAGING_FILE), production: envKeyNames(PRODUCTION_FILE) });
  assert.equal(by(checks, "portal FX_FAKE_RATES").detail, "set (staging only, deliberate)");
  assert.equal(by(checks, "portal PAYMENT_FLOW_V2").status, "pass");
  assert.equal(by(checks, "portal LIVE_ONLY_KEY").status, "fail");
  assert.equal(by(checks, "portal AIRWALLEX_WEBHOOK_SECRET").detail, "set (staging only)");
});

test("story 4a: the key scan finds what the code reads, and a key in neither file fails unless it is optional by decision", () => {
  const keys = codeKeysOf(['await envValue("SUPPORT_CONTACT")', 'read("ZOHO_BOOKS_CLIENT_ID"); env( "MAIL_CAPTURE" )', 'setting(env, "SYNC_CRON_SECRET")', 'envValue("APP_ENV")', 'other("NOT_A_SETTING")'], ["interface E {\n  DB: D1Database;\n  LETTER_MAIL_BCC?: string;\n  DOTENV_PRIVATE_KEY?: string;\n}"]);
  assert.deepEqual(keys, ["LETTER_MAIL_BCC", "MAIL_CAPTURE", "SUPPORT_CONTACT", "SYNC_CRON_SECRET", "ZOHO_BOOKS_CLIENT_ID"], "APP_ENV, DOTENV_PRIVATE_KEY and bindings are not file settings");
  const checks = codeKeyChecks("portal", keys, { staging: ["SYNC_CRON_SECRET"], production: ["SYNC_CRON_SECRET"] });
  assert.deepEqual(by(checks, "portal SUPPORT_CONTACT"), { name: "portal SUPPORT_CONTACT", status: "fail", detail: "missing (read by the code, in neither file)" });
  for (const key of ["LETTER_MAIL_BCC", "MAIL_CAPTURE", "ZOHO_BOOKS_CLIENT_ID"]) assert.equal(by(checks, `portal ${key}`).status, "pass", key);
  assert.equal(checks.some(check => check.name === "portal SYNC_CRON_SECRET"), false, "keys in a file are the parity check's job");
});

// Issues #468, #478 and #493: the Airwallex web settings have safe defaults; the two local test hooks must stay out of both committed files.
test("Airwallex web settings and local test hooks are optional in the code scan; a local hook in a committed file fails; SUPPORT_WHATSAPP may be missing in production", () => {
  const keys = ["AIRWALLEX_WEB_URL", "AIRWALLEX_WEB_BALANCE_PATH", "AIRWALLEX_WEB_CONVERSION_PATH", "CV_IMPORT_LOCAL_ORIGIN", "CV_AI_LOCAL_ORIGIN", "LAUNCH_TEST_CODE"];
  for (const check of codeKeyChecks("portal", keys, { staging: [], production: [] })) assert.equal(check.status, "pass", check.name);
  for (const env of ["staging", "production"] as const) {
    assert.deepEqual(by(keyParity("portal", env, { staging: ["LAUNCH_TEST_CODE"], production: ["LAUNCH_TEST_CODE"] }), "portal LAUNCH_TEST_CODE"), { name: "portal LAUNCH_TEST_CODE", status: "fail", detail: "set, but local only (a test hook): remove it" });
  }
  assert.equal(by(keyParity("portal", "production", { staging: ["CV_IMPORT_LOCAL_ORIGIN"], production: [] }), "portal CV_IMPORT_LOCAL_ORIGIN").detail, "missing (local only, deliberate)");
  assert.equal(by(keyParity("portal", "staging", { staging: ["CV_IMPORT_LOCAL_ORIGIN"], production: [] }), "portal CV_IMPORT_LOCAL_ORIGIN").status, "fail");
  assert.equal(by(keyParity("portal", "production", { staging: ["SUPPORT_WHATSAPP"], production: [] }), "portal SUPPORT_WHATSAPP").detail, "missing (optional)", "issue #177: optional, unset hides the links");
});

test("story 4a on the real portal source: SUPPORT_CONTACT is read and in neither committed file", () => {
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []);
  const keys = codeKeysOf(walk(resolve("src")).map(file => readFileSync(file, "utf8")), [readFileSync(resolve("src/cloudflare.d.ts"), "utf8")]);
  for (const key of ["SUPPORT_CONTACT", "APP_URL", "AIRWALLEX_WEBHOOK_SECRET", "ZOHO_BOOKS_ENABLED", "LETTER_MAIL_BCC"]) assert.ok(keys.includes(key), key);
  const names = { staging: envKeyNames(readFileSync(".env.staging", "utf8")), production: envKeyNames(readFileSync(".env.production", "utf8")) };
  const missing = codeKeyChecks("portal", keys, names).filter(check => check.status === "fail").map(check => check.name);
  assert.ok(missing.includes("portal SUPPORT_CONTACT") || names.staging.includes("SUPPORT_CONTACT"), "until the owner adds it, preflight fails on it");
});

/* ---------- Private checks (story 4b) ---------- */

const keyPair = () => { const key = new PrivateKey(); return { secret: Buffer.from(key.secret).toString("hex"), public: key.publicKey.toHex() }; };
const encryptedFile = (env: ReleaseEnv, publicKey: string, values: Record<string, string>) =>
  [`DOTENV_PUBLIC_KEY_${env.toUpperCase()}="${publicKey}"`, ...Object.entries(values).map(([key, value]) => `${key}="encrypted:${Buffer.from(encrypt(publicKey, Buffer.from(value))).toString("base64")}"`)].join("\n");

test("openText decrypts a dotenvx file in memory with its key, and gives null for a wrong key", () => {
  const pair = keyPair(), other = keyPair(), text = encryptedFile("production", pair.public, { APP_URL: "https://made-up.test/", ZOHO_BOOKS_ENABLED: "false" });
  assert.deepEqual({ APP_URL: openText(text, pair.secret)?.APP_URL, ZOHO_BOOKS_ENABLED: openText(text, pair.secret)?.ZOHO_BOOKS_ENABLED }, { APP_URL: "https://made-up.test/", ZOHO_BOOKS_ENABLED: "false" });
  assert.equal(openText(text, other.secret), null);
});

test("private checks print yes, no or not checked, never a value", () => {
  const portal = { APP_URL: `${PORTAL_APP_URL.production}/`, ZOHO_BOOKS_ENABLED: "false", SUPPORT_WHATSAPP: "+44 7700 900123", SYNC_CRON_SECRET: "cron-secret-made-up", SEARCH_ENGINE_TOKEN: "engine-token-made-up", RESEND_MAIL_FROM: "FutXPerform <hello@mail.example.com>", LETTER_MAIL_FROM: "letters@other.example.com" };
  const opened: Record<EnvApp, OpenedSettings> = { portal, "portal-search-engine": { SEARCH_ENGINE_TOKEN: "engine-token-made-up" }, "ghl-contact-sync": { SYNC_CRON_SECRET: "a-different-secret" } };
  const checks = privateChecks("production", opened, "mail.example.com");
  assert.deepEqual(checks.map(check => [check.name, check.detail, check.status]), [
    [`APP_URL matches ${PORTAL_APP_URL.production}`, "yes", "pass"],
    ["Zoho on", "no", "pass"],
    ["SUPPORT_WHATSAPP valid number", "yes", "pass"],
    ["SYNC_CRON_SECRET equal in portal and ghl-contact-sync", "no", "fail"],
    ["SEARCH_ENGINE_TOKEN equal in portal and portal-search-engine", "yes", "pass"],
    ["RESEND_MAIL_FROM uses the mail domain", "yes", "pass"],
    ["LETTER_MAIL_FROM uses the mail domain", "no", "fail"],
  ]);
  const text = JSON.stringify(checks);
  for (const value of [...Object.values(portal), "a-different-secret"]) if (!value.includes(PORTAL_APP_URL.production)) assert.equal(text.includes(value), false, "no value is printed");
  assert.equal(by(privateChecks("staging", opened), "APP_URL matches https://portal-staging.futxperform1.workers.dev").detail, "no");
  assert.equal(by(privateChecks("production", { ...opened, portal: { ...portal, SUPPORT_WHATSAPP: "call me" } }), "SUPPORT_WHATSAPP valid number").detail, "no");
  assert.equal(by(privateChecks("production", { ...opened, portal: { ...portal, ZOHO_BOOKS_ENABLED: "true" } }), "Zoho on").status, "warn");
});

test("private checks without a local key, a setting or --mail-domain say not checked and never fail", () => {
  const none = privateChecks("production", { portal: null, "portal-search-engine": null, "ghl-contact-sync": null });
  assert.ok(none.every(check => check.status === "info" && check.detail.startsWith("not checked")), JSON.stringify(none));
  const partial = privateChecks("production", { portal: { APP_URL: PORTAL_APP_URL.production }, "portal-search-engine": null, "ghl-contact-sync": null });
  assert.equal(by(partial, "SUPPORT_WHATSAPP valid number").detail, "not checked (setting missing)");
  assert.equal(by(partial, "RESEND_MAIL_FROM uses the mail domain").detail, "not checked (give --mail-domain)");
  assert.equal(exitCode([{ heading: "x", checks: none }]), 0);
  assert.equal(mailDomainOf("FutXPerform <Onboarding@Mail.Example.com>"), "mail.example.com");
  assert.equal(mailDomainOf("no address"), null);
});

/* ---------- Workers, data, resources, health, migrations ---------- */

test("Worker secrets: names from wrangler's JSON, DOTENV_PRIVATE_KEY required", () => {
  assert.deepEqual(secretNames('[{"name":"DOTENV_PRIVATE_KEY","type":"secret_text"}]'), ["DOTENV_PRIVATE_KEY"]);
  assert.equal(secretNames("✘ [ERROR] Worker not found"), null);
  assert.equal(secretCheck("portal-production", ["DOTENV_PRIVATE_KEY"]).status, "pass");
  assert.equal(secretCheck("portal-production", ["OTHER"]).status, "fail");
  assert.equal(secretCheck("portal-production", null).status, "fail");
});

test("stories 6 and 6c: the current version ID of each Worker, or a first deploy", () => {
  const list = JSON.stringify([{ created_on: "2026-11-01", versions: [{ version_id: "old-id", percentage: 100 }] }, { created_on: "2026-11-20", versions: [{ version_id: "current-id", percentage: 100 }] }]);
  assert.deepEqual(workerVersionCheck("portal-production", ok(list)), { name: "portal-production", status: "pass", detail: "version current-id" });
  assert.equal(workerVersionCheck("cv-info-redact-production", failed('✘ [ERROR] A request to the Cloudflare API failed. This Worker does not exist on your account. [code: 10007]')).detail, "first deploy (no earlier version: a rollback keeps it)");
  assert.equal(workerVersionCheck("x", failed()).status, "warn");
  assert.match(workerVersionCheck("x", ok(JSON.stringify([{ versions: [{ version_id: "a", percentage: 90 }, { version_id: "b", percentage: 10 }] }]))).detail, /a \(90%\), b \(10%\)/);
});

test("stories 6a and 6b: no active admin stops the release, and old rejected on-hold records are flagged for the owner, on the 0.3.66 schema too", () => {
  assert.equal(adminCheck(2).status, "pass");
  assert.equal(adminCheck(0).status, "fail");
  assert.equal(adminCheck(null).status, "fail");
  assert.equal(onHoldCheck(0).status, "pass");
  assert.match(onHoldCheck(3).detail, /^3: the owner decides before the release/);
  const now = Date.parse("2026-12-01T20:00:00Z");
  assert.ok(onHoldSql(true, now).includes("purged_at IS NULL") && onHoldSql(true, now).includes("decided_at <= '2026-06-06T20:00:00.000Z'"));
  assert.equal(onHoldSql(false, now).includes("purged_at"), false, "0.3.66 has no purged_at column");
});

test("story 6b's query counts on a real 0.3.66 schema (migrations up to 0026) and on the current one", async () => {
  const now = Date.parse("2026-12-01T20:00:00Z");
  for (const [upTo, purged] of [["0026_ghl_contact_copy.sql", false], [undefined, true]] as const) {
    const opened = await openPortalDb(upTo);
    try {
      const insert = (id: string, status: string, decided: string | null) => opened.database.prepare("INSERT INTO onboarding_submissions(id, player_email, answers_json, files_json, status, decided_at, ghl_contact_id) VALUES (?, ?, '{}', '[]', ?, ?, 'c')").bind(id, `${id}@example.test`, status, decided).run();
      await insert("old", "rejected", "2026-05-01T00:00:00.000Z");
      await insert("new", "rejected", "2026-11-01T00:00:00.000Z");
      await insert("other", "approved", "2026-01-01T00:00:00.000Z");
      if (purged) { await insert("gone", "rejected", "2026-01-01T00:00:00.000Z"); await opened.database.prepare("UPDATE onboarding_submissions SET purged_at = '2026-07-01' WHERE id = 'gone'").run(); }
      assert.equal(await opened.database.prepare(onHoldSql(purged, now)).first("n"), 1, upTo ?? "current");
    } finally { await opened.proxy.dispose(); }
  }
});

test("staging GHL writes: the D1 switch off passes, on fails", () => {
  const now = Date.parse("2026-12-01T20:00:00Z");
  assert.equal(ghlStagingWritesCheck({ state: "absent" }, now).status, "pass");
  assert.equal(ghlStagingWritesCheck({ state: "set", until: "2026-12-01T19:00:00Z" }, now).detail, "off (expired)");
  assert.equal(ghlStagingWritesCheck({ state: "set", until: "2026-12-01T21:00:00Z" }, now).status, "fail");
  assert.equal(ghlStagingWritesCheck({ state: "failed" }, now).status, "fail");
});

test("resources come from the env blocks, and each must exist with the same database id", () => {
  const engine = readEnvConfig("portal-search-engine", "production");
  const resources = resourcesOf(engine.name, engine);
  assert.deepEqual(resources.map(item => `${item.kind}:${item.name}`), ["D1 database:portal-search-engine-db-production", "queue:portal-search-engine-queue-production", "queue:portal-search-engine-dlq-production"]);
  const id = String(engine.d1_databases?.[0]?.database_id);
  const all = resourceChecks(resources, { d1: [{ name: "portal-search-engine-db-production", uuid: id }], queues: "portal-search-engine-queue-production\nportal-search-engine-dlq-production", buckets: "" });
  assert.deepEqual(all.map(check => check.status), ["pass", "pass", "pass"]);
  const wrong = resourceChecks(resources, { d1: [{ name: "portal-search-engine-db-production", uuid: "other" }], queues: "portal-search-engine-queue-production-old", buckets: null });
  assert.deepEqual(wrong.map(check => check.status), ["fail", "fail", "fail"]);
  assert.equal(namedIn("name: portal-files-production\ncreation_date: x", "portal-files"), false, "a name inside a longer name does not count");
  assert.equal(namedIn("│ portal-files │", "portal-files"), true);
  assert.deepEqual(d1List('[{"uuid":"u1","name":"a"}]'), [{ name: "a", uuid: "u1" }]);
});

test("production: the checks call the public address (Access blocks workers.dev), which is also APP_URL (email links, the browser's origin)", () => {
  assert.equal(PORTAL_ADDRESS.production, "https://portal.futxperform.com");
  assert.equal(PORTAL_APP_URL.production, PORTAL_ADDRESS.production);
  const workersDevAddress = "https://portal-production.futxperform1.workers.dev";
  assert.equal(PORTAL_ADDRESS.staging, "https://portal-staging.futxperform1.workers.dev");
  assert.equal(PORTAL_APP_URL.staging, PORTAL_ADDRESS.staging, "staging has no proxy domain");
  const workersDev = privateChecks("production", { portal: { APP_URL: workersDevAddress }, "portal-search-engine": null, "ghl-contact-sync": null });
  assert.equal(by(workersDev, "APP_URL matches https://portal.futxperform.com").status, "fail", "the old workers.dev APP_URL no longer passes");
  const before = { ready: true, version: "0.89.0", environment: "production", appUrl: workersDevAddress };
  assert.equal(by(healthChecks("production", 200, before, "0.90.0", "preflight"), "appUrl").status, "warn", "before the release, the live build may still have the old APP_URL");
  assert.equal(by(healthChecks("production", 200, before, "0.89.0", "smoke"), "appUrl").status, "fail", "after it, it may not");
  const live = { ready: true, version: "0.170.1", environment: "production", appUrl: PORTAL_ADDRESS.production };
  assert.deepEqual(healthChecks("production", 200, live, "0.170.1", "smoke").map(check => check.status), ["pass", "pass", "pass", "pass"], "the public address reports itself as appUrl");
});

test("health: parsed from /api/health, every point must match after a release, and an old live version is only reported before one", () => {
  const live = parseHealth(JSON.stringify({ ready: true, version: "0.89.0", environment: "production", appUrl: PORTAL_APP_URL.production }));
  assert.deepEqual(live, { ready: true, version: "0.89.0", environment: "production", appUrl: PORTAL_APP_URL.production });
  assert.deepEqual(healthChecks("production", 200, live, "0.89.0", "smoke").map(check => check.status), ["pass", "pass", "pass", "pass"]);
  const old = parseHealth('{"ready":true,"version":"0.3.66","environment":"production"}');
  assert.equal(old?.appUrl, null, "a build older than 0.89.0 reports no appUrl");
  assert.deepEqual(healthChecks("production", 200, old, "0.89.0", "smoke").map(check => check.status), ["pass", "pass", "fail", "fail"]);
  assert.deepEqual(healthChecks("production", 200, old, "0.89.0", "preflight").map(check => check.status), ["pass", "pass", "pass", "warn"]);
  const wrong = healthChecks("production", 200, { ready: true, version: "0.89.0", environment: "staging", appUrl: PORTAL_APP_URL.staging }, "0.89.0", "smoke");
  assert.equal(by(wrong, "environment").status, "fail");
  assert.equal(by(wrong, "appUrl").detail, `${PORTAL_APP_URL.staging}, expected ${PORTAL_APP_URL.production}`);
  assert.equal(parseHealth("<html>"), null);
  assert.equal(healthChecks("staging", null, null, "0.89.0", "smoke")[0].status, "fail");
  assert.equal(healthChecks("staging", null, null, "0.89.0", "preflight")[0].status, "warn");
});

test("pending migrations are the files the ledger does not list, in order", () => {
  assert.deepEqual(pendingMigrations(["0002_b.sql", "0001_a.sql", "0003_c.sql", "README.md"], ["0001_a.sql"]), ["0002_b.sql", "0003_c.sql"]);
  assert.deepEqual(pendingMigrations(["0001_a.sql"], ["0001_a.sql"]), []);
});

test("the report is Markdown with one table per section, and only a FAIL sets exit code 1", () => {
  const sections = [{ heading: "A", checks: [{ name: "x|y", status: "pass" as const, detail: "set" }] }, { heading: "B", checks: [{ name: "z", status: "warn" as const, detail: "late" }, { name: "m", status: "info" as const, detail: "manual" }, { name: "s", status: "skip" as const, detail: "skipped" }] }];
  const text = renderReport("Title", sections, [{ heading: "Rows", rows: [["account", 3]] }]);
  assert.match(text, /^## Title\n\nResult: PASS \(1 pass, 1 warn, 0 fail, 1 info, 1 skipped\)/);
  assert.ok(text.includes("| x\\|y | PASS | set |") && text.includes("| m | INFO | manual |") && text.includes("| s | SKIP | skipped |"));
  assert.ok(text.includes("| account | 3 |"));
  assert.equal(exitCode(sections), 0);
  assert.equal(exitCode([...sections, { heading: "C", checks: [{ name: "q", status: "fail", detail: "missing" }] }]), 1);
});

/* ---------- Preflight end to end, with fakes ---------- */

const RESOURCE_APPS = ["portal", "portal-search-engine", "welcome-pdf", "ghl-contact-sync", "cv-info-redact", "portal-chat"];
type AccountOptions = { dropBucket?: boolean; secretless?: string; admins?: number; onHold?: number; ghlSwitchUntil?: string; newWorker?: string };
/** A fake account where everything the env blocks name exists, every Worker has its key and a version, and each database has all migrations but the last. */
function fakeAccount(env: ReleaseEnv, options: AccountOptions = {}) {
  const configs = RESOURCE_APPS.map(app => readEnvConfig(app, env)), calls: string[][] = [];
  const databases = configs.flatMap(config => config.d1_databases ?? []).map(item => ({ uuid: String(item.database_id), name: String(item.database_name) }));
  const queues = configs.flatMap(config => [...(config.queues?.producers ?? []).map(item => item.queue), ...(config.queues?.consumers ?? []).flatMap(item => [item.queue, item.dead_letter_queue ?? ""])]);
  const buckets = configs.flatMap(config => config.r2_buckets ?? []).map(item => String(item.bucket_name)).filter(name => !options.dropBucket || !name.startsWith("portal-files"));
  const files = (app: string) => readdirSync(resolve("..", app, "migrations")).filter(name => name.endsWith(".sql")).sort();
  const run: Runner = async args => {
    calls.push(args);
    const line = args.join(" ");
    if (line.startsWith("secret list")) return options.secretless && line.includes(`/${options.secretless}/`) ? ok("[]") : ok('[{"name":"DOTENV_PRIVATE_KEY","type":"secret_text"}]');
    if (line.startsWith("deployments list")) return options.newWorker && line.includes(`/${options.newWorker}/`) ? failed("This Worker does not exist on your account. [code: 10007]") : ok(JSON.stringify([{ versions: [{ version_id: `${line.split("/apps/")[1].split("/")[0]}-version-id`, percentage: 100 }] }]));
    if (line.startsWith("d1 list")) return ok(JSON.stringify(databases));
    if (line.startsWith("queues list")) return ok(queues.map(name => `│ ${name} │ 1 │`).join("\n"));
    if (line.startsWith("r2 bucket list")) return ok(buckets.map(name => `name: ${name}\ncreation_date: 2026-01-01`).join("\n\n"));
    if (line.startsWith("d1 execute")) {
      const sql = args[args.indexOf("--command") + 1], app = line.includes("portal-search-engine") ? "portal-search-engine" : "portal";
      if (sql.includes("FROM d1_migrations")) return d1Json(files(app).slice(0, -1).map(name => ({ name })));
      if (sql.includes("FROM account WHERE role = 'admin'")) return d1Json([{ n: options.admins ?? 2 }]);
      if (sql.includes("name='onboarding_submissions'")) return d1Json([{ sql: "CREATE TABLE onboarding_submissions (id TEXT, status TEXT, decided_at TEXT, purged_at TEXT)" }]);
      if (sql.includes("status = 'rejected'")) return d1Json([{ n: options.onHold ?? 0 }]);
      if (sql.includes("name='portal_settings'")) return d1Json([{ n: 1 }]);
      if (sql.includes("FROM portal_settings")) return d1Json(options.ghlSwitchUntil ? [{ value: options.ghlSwitchUntil }] : []);
      if (sql.includes("sqlite_master")) return d1Json([{ name: "_cf_KV" }, { name: "d1_migrations" }, { name: "account" }, { name: "payments" }]);
      if (sql.includes("COUNT(*)")) return d1Json([...sql.matchAll(/'([^']+)' AS t/g)].map(match => ({ t: match[1], n: match[1].length })));
    }
    return failed();
  };
  return { run, calls };
}
const fakeFetch = (routes: Record<string, { status: number; body: string }>, seen: { url: string; init?: RequestInit }[] = []): typeof fetch => (async (url: string | URL | Request, init?: RequestInit) => {
  seen.push({ url: String(url), init });
  const route = Object.entries(routes).find(([path]) => String(url).split("?")[0].endsWith(path));
  if (!route) throw new Error("no route");
  return new Response(route[1].body, { status: route[1].status });
}) as typeof fetch;
const realEnvFile = (app: string, env: ReleaseEnv) => readFileSync(resolve("..", app, `.env.${env}`), "utf8");
const NOW_MS = Date.parse("2026-12-01T21:00:00Z");
const noSources = () => ({ code: [], types: [] });

test("preflight on the committed env files prints key names and set or missing, and never a value", async () => {
  const account = fakeAccount("production");
  const deps: PreflightDeps = { run: account.run, fetch: fakeFetch({ "/api/health": { status: 200, body: '{"ready":true,"version":"0.3.66","environment":"production"}' } }), readEnvFile: realEnvFile, openSettings: () => null, sources: noSources, migrationFiles: app => readdirSync(resolve("..", app, "migrations")), version: "0.89.0", now: () => NOW_MS };
  const { markdown } = await preflight("production", deps);
  const values = ["portal", "portal-search-engine", "ghl-contact-sync"].flatMap(app => (["staging", "production"] as const).flatMap(env => realEnvFile(app, env).split(/\r?\n/).map(line => /=\s*"?([^"\s]+)/.exec(line)?.[1] ?? "").filter(value => value.length > 12)));
  assert.ok(values.length > 20, "the files hold values to look for");
  for (const value of values) {
    assert.equal(markdown.includes(value), false, "no value of an env file is printed");
    assert.equal(markdown.includes(value.slice("encrypted:".length, "encrypted:".length + 16)), false, "nor a piece of one");
  }
  assert.equal(markdown.includes("encrypted:"), false);
  assert.match(markdown, /\| portal APP_URL \| PASS \| set \|/);
  assert.match(markdown, /\| portal FX_FAKE_RATES \| PASS \| missing \(staging only, deliberate\) \|/);
  assert.match(markdown, /\| version \| PASS \| live 0\.3\.66, release 0\.89\.0 \|/);
  assert.match(markdown, /\| appUrl \| WARN \| not reported \(build older than 0\.89\.0\) \|/);
  assert.match(markdown, /portal-db-production migrations \| PASS \| 1 pending/);
  assert.match(markdown, /\| cv-info-redact-production current version \| PASS \| version cv-info-redact-version-id \|/);
  assert.match(markdown, /\| portal-chat-production current version \| PASS \| version portal-chat-version-id \|/, "issue #375: the chat Worker is a release Worker too");
  assert.match(markdown, /\| portal CHAT_SIGNING_KEY \| PASS \| set \|/, "issue #375: production has the chat key");
  assert.match(markdown, /\| portal-chat CHAT_SIGNING_KEY \| PASS \| set \|/, "and so does portal-chat's committed .env.production");
  assert.match(markdown, /\| portal-chat-production DOTENV_PRIVATE_KEY \| PASS \| set \|/, "the chat Worker's secret is listed with the others");
  assert.match(markdown, /\| active admins \| PASS \| 2 \|/);
  assert.match(markdown, /\| D1 Time Travel retention \| INFO \| plan: check \(30 days on Workers Paid, 7 days on Free\)/);
  assert.match(markdown, /\| APP_URL matches https:\/\/portal\.futxperform\.com \| INFO \| not checked \(no private key here\) \|/);
  assert.equal(markdown.includes("ghl_staging_writes"), false, "the GHL switch is a staging check");
  assert.match(markdown, /### Row counts: portal-db-production\n\n\| Table \| Rows \|\n\| --- \| ---: \|\n\| account \| 7 \|\n\| payments \| 8 \|/);
  assert.equal(markdown.includes("_cf_KV"), false, "D1's own tables are not counted");
  assert.ok(account.calls.every(args => !args.includes("--local")) && account.calls.filter(args => args[0] === "d1" && args[1] === "execute").every(args => args.includes("--remote") && args.includes("--json") && args.includes("production")));
  for (const args of account.calls.filter(args => args[1] === "execute")) assert.match(args[args.indexOf("--command") + 1], /^SELECT /, "read-only queries only");
});

test("preflight exits 1 on a missing key, a missing resource, a Worker without its key or no active admin, lists a first deploy, and is 0 when all is there", async () => {
  const files: Record<string, string> = { "portal:staging": "DOTENV_PUBLIC_KEY_STAGING=02\nA=encrypted:x\nDEFAULT_INVITE_PASSWORD=encrypted:d\nFX_FAKE_RATES=encrypted:z", "portal:production": "DOTENV_PUBLIC_KEY_PRODUCTION=03\nA=encrypted:x\nDEFAULT_INVITE_PASSWORD=encrypted:d" };
  const read = (app: string, env: ReleaseEnv) => files[`${app}:${env}`] ?? `DOTENV_PUBLIC_KEY_${env.toUpperCase()}=02\nK=encrypted:k${app === "portal-chat" ? "\nCHAT_SIGNING_KEY=encrypted:c" : ""}`;
  const base = (run: Runner, overrides: Partial<PreflightDeps> = {}): PreflightDeps =>
    ({ run, fetch: fakeFetch({ "/api/health": { status: 200, body: JSON.stringify({ ready: true, version: pkg.version, environment: "production", appUrl: PORTAL_APP_URL.production }) } }), readEnvFile: read, openSettings: () => null, sources: noSources, migrationFiles: () => [], version: pkg.version, now: () => NOW_MS, ...overrides });
  assert.equal((await preflight("production", base(fakeAccount("production").run))).code, 0, "everything there");
  assert.equal((await preflight("production", base(fakeAccount("production").run, { readEnvFile: (app, env) => app === "portal" && env === "production" ? "DOTENV_PUBLIC_KEY_PRODUCTION=03\nDEFAULT_INVITE_PASSWORD=encrypted:d" : read(app, env) }))).code, 1, "A is missing");
  // The default invite password is required in both environments: missing fails with what breaks, even with the other file missing it too.
  for (const env of ["staging", "production"] as const) {
    const without = await preflight(env, base(fakeAccount(env).run, { fetch: fakeFetch({ "/api/health": { status: 200, body: JSON.stringify({ ready: true, version: pkg.version, environment: env, appUrl: PORTAL_APP_URL[env] }) } }), readEnvFile: (app, target) => app === "portal" ? read(app, target).replace("\nDEFAULT_INVITE_PASSWORD=encrypted:d", "") : read(app, target) }));
    assert.equal(without.code, 1, `${env} without DEFAULT_INVITE_PASSWORD fails`);
    assert.match(without.markdown, new RegExp(`\\| portal DEFAULT_INVITE_PASSWORD \\| FAIL \\| missing in \\.env\\.${env} \\(required\\): an account invited or reset before issue #900 can still hold it`));
  }
  const noChatKey = await preflight("production", base(fakeAccount("production").run, { readEnvFile: (app, env) => app === "portal-chat" ? `DOTENV_PUBLIC_KEY_${env.toUpperCase()}=02` : read(app, env) }));
  assert.equal(noChatKey.code, 1, "issue #527: production without CHAT_SIGNING_KEY fails");
  assert.match(noChatKey.markdown, /\| portal-chat CHAT_SIGNING_KEY \| FAIL \| missing: live messages are off/);
  assert.equal((await preflight("production", base(fakeAccount("production").run, { sources: app => app === "portal" ? { code: ['envValue("SUPPORT_CONTACT")'], types: [] } : noSources() }))).code, 1, "a key the code reads is in neither file");
  const noBucket = await preflight("production", base(fakeAccount("production", { dropBucket: true }).run));
  assert.equal(noBucket.code, 1);
  assert.match(noBucket.markdown, /\| R2 bucket portal-files-production \(portal-production\) \| FAIL \| missing \|/);
  const noKey = await preflight("production", base(fakeAccount("production", { secretless: "ghl-contact-sync" }).run));
  assert.equal(noKey.code, 1);
  assert.match(noKey.markdown, /ghl-contact-sync-production DOTENV_PRIVATE_KEY \| FAIL/);
  assert.equal((await preflight("production", base(fakeAccount("production", { admins: 0 }).run))).code, 1, "no active admin");
  const first = await preflight("production", base(fakeAccount("production", { newWorker: "cv-info-redact", onHold: 4 }).run));
  assert.equal(first.code, 0, "a first deploy and old on-hold records do not fail by themselves");
  assert.match(first.markdown, /\| cv-info-redact-production current version \| INFO \| first deploy/);
  assert.match(first.markdown, /\| rejected on-hold records older than 178 days \| WARN \| 4: the owner decides before the release/);
  const offline = await preflight("production", base(async () => failed()));
  assert.equal(offline.code, 1, "an account that cannot be read is not a pass");
});

test("staging preflight fails while the GHL write switch is on, and passes once it is off", async () => {
  const deps = (run: Runner): PreflightDeps => ({ run, fetch: fakeFetch({ "/api/health": { status: 200, body: JSON.stringify({ ready: true, version: pkg.version, environment: "staging", appUrl: PORTAL_APP_URL.staging }) } }), readEnvFile: (_app, env) => `DOTENV_PUBLIC_KEY_${env.toUpperCase()}=02\nK=encrypted:k\nCHAT_SIGNING_KEY=encrypted:c\nDEFAULT_INVITE_PASSWORD=encrypted:d`, openSettings: () => null, sources: noSources, migrationFiles: () => [], version: pkg.version, now: () => NOW_MS });
  const on = await preflight("staging", deps(fakeAccount("staging", { ghlSwitchUntil: "2026-12-01T21:30:00Z" }).run));
  assert.equal(on.code, 1);
  assert.match(on.markdown, /\| staging GHL writes \(ghl_staging_writes\) \| FAIL \| on until 2026-12-01T21:30:00Z/);
  assert.equal((await preflight("staging", deps(fakeAccount("staging").run))).code, 0);
});

test("preflight's private checks run on made-up encrypted files with made-up keys and print no value", async () => {
  const pairs = { portal: keyPair(), "portal-search-engine": keyPair(), "ghl-contact-sync": keyPair() }, chatPair = keyPair();
  const settings: Record<EnvApp, Record<string, string>> = {
    portal: { APP_URL: PORTAL_APP_URL.production, ZOHO_BOOKS_ENABLED: "false", SUPPORT_WHATSAPP: "+447700900123", SYNC_CRON_SECRET: "cron-made-up-1234567890", SEARCH_ENGINE_TOKEN: "token-made-up-1234567890", RESEND_MAIL_FROM: "a@example.com", LETTER_MAIL_FROM: "b@example.com", CHAT_SIGNING_KEY: "chat-made-up-1234567890", DEFAULT_INVITE_PASSWORD: "invite-made-up-1234567890" },
    "portal-search-engine": { SEARCH_ENGINE_TOKEN: "token-made-up-1234567890" },
    "ghl-contact-sync": { SYNC_CRON_SECRET: "cron-made-up-1234567890" },
  };
  const texts = Object.fromEntries((Object.keys(pairs) as EnvApp[]).map(app => [app, encryptedFile("production", pairs[app].public, settings[app])])) as Record<EnvApp, string>;
  const chatText = encryptedFile("production", chatPair.public, { CHAT_SIGNING_KEY: "chat-made-up-1234567890" });
  const fileOf = (app: string) => app === "portal-chat" ? chatText : texts[app as EnvApp];
  const deps: PreflightDeps = { run: fakeAccount("production").run, fetch: fakeFetch({ "/api/health": { status: 200, body: JSON.stringify({ ready: true, version: pkg.version, environment: "production", appUrl: PORTAL_APP_URL.production }) } }),
    readEnvFile: (app, env) => env === "production" ? fileOf(app) : fileOf(app).replace("DOTENV_PUBLIC_KEY_PRODUCTION", "DOTENV_PUBLIC_KEY_STAGING"),
    openChatSettings: env => env === "production" ? openText(chatText, chatPair.secret) : null, openSettings: (app, env) => openText(texts[app], pairs[app].secret) && env === "production" ? openText(texts[app], pairs[app].secret) : null,
    sources: noSources, migrationFiles: () => [], version: pkg.version, now: () => NOW_MS, mailDomain: "example.com" };
  const { markdown, code } = await preflight("production", deps);
  assert.equal(code, 0, markdown);
  for (const line of ["APP_URL matches https://portal.futxperform.com | PASS | yes", "Zoho on | PASS | no", "SUPPORT_WHATSAPP valid number | PASS | yes", "SYNC_CRON_SECRET equal in portal and ghl-contact-sync | PASS | yes", "SEARCH_ENGINE_TOKEN equal in portal and portal-search-engine | PASS | yes", "RESEND_MAIL_FROM uses the mail domain | PASS | yes", "CHAT_SIGNING_KEY equal in portal and portal-chat | PASS | yes"]) assert.ok(markdown.includes(line), line);
  for (const value of ["cron-made-up-1234567890", "token-made-up-1234567890", "chat-made-up-1234567890", "+447700900123", "a@example.com", chatPair.secret, ...Object.values(pairs).map(pair => pair.secret)]) assert.equal(markdown.includes(value), false, "no value or key is printed");
});

/* ---------- Backup ---------- */

function backupDeps(options: { folder?: string; canonical?: (path: string) => string; noBookmark?: boolean; failExport?: string } = {}) {
  const calls: string[][] = [], secured: string[] = [], prepared: string[] = [], discarded: string[] = [], folders: string[] = [];
  const run: Runner = async args => {
    calls.push(args);
    if (args[1] === "time-travel") return options.noBookmark ? failed() : ok(`${JSON.stringify({ bookmark: `bm-${args[3]}` })}`);
    if (args[1] === "export") return options.failExport === args[2] ? failed() : ok("🌀 Exported");
    return failed();
  };
  const deps: BackupDeps = { run, now: () => new Date("2026-12-01T20:45:00.000Z"), version: "0.89.0", repoRoot: REPO_ROOT,
    canonical: path => options.canonical?.(path) ?? path, prepareFolder: path => { folders.push(path); return options.folder ?? path; },
    prepareFile: path => { prepared.push(path); }, secure: path => { secured.push(path); }, discard: path => { discarded.push(path); } };
  return { deps, calls, secured, prepared, discarded, folders };
}

test("backup records both bookmarks and exports both databases, owner-only, and prints the restore commands and the personal-data warning", async () => {
  const { deps, calls, secured, prepared } = backupDeps();
  const { record, block } = await backup("production", "/tmp/fxp-backup", deps);
  assert.equal(record.portal.bookmark, "bm-portal-db-production");
  assert.equal(record.engine.bookmark, "bm-portal-search-engine-db-production");
  assert.equal(record.portal.exportPath, "/tmp/fxp-backup/portal-db-production-2026-12-01T20-45-00-000Z.sql");
  assert.equal(record.engine.exportPath, "/tmp/fxp-backup/portal-search-engine-db-production-2026-12-01T20-45-00-000Z.sql");
  assert.deepEqual(secured, [record.portal.exportPath, record.engine.exportPath], "each export is made mode 0600");
  assert.deepEqual(prepared, secured, "each export file is created owner-only before wrangler writes it");
  const exports = calls.filter(args => args[1] === "export");
  assert.deepEqual(exports.map(args => args.slice(0, 6)), [["d1", "export", "portal-db-production", "--remote", "--output", record.portal.exportPath], ["d1", "export", "portal-search-engine-db-production", "--remote", "--output", record.engine.exportPath]]);
  assert.ok(exports[1].join(" ").includes("/apps/portal-search-engine/wrangler.jsonc"), "the engine export uses the engine's config");
  for (const text of [record.portal.bookmark, record.engine.bookmark, record.portal.exportPath, record.engine.exportPath]) assert.ok(block.includes(text), text);
  assert.ok(block.includes("wrangler d1 time-travel restore portal-db-production --bookmark=bm-portal-db-production --env production"));
  assert.ok(block.includes("wrangler d1 time-travel restore portal-search-engine-db-production --bookmark=bm-portal-search-engine-db-production --env production"));
  assert.match(block, /personal data \(PII\)[\s\S]*encrypted disk[\s\S]*Delete them after the 48-hour watch/);
  assert.equal(releaseNotesBlock({ ...record, env: "staging" }).startsWith("### Backup before v0.89.0-staging (staging)"), true);
});

test("backup refuses an output folder inside the repo, also through a symlink, and runs nothing then", async () => {
  for (const out of [REPO_ROOT, resolve(REPO_ROOT, "backups"), resolve(REPO_ROOT, "apps/portal/tmp")]) {
    const { deps, calls } = backupDeps();
    await assert.rejects(() => backup("production", out, deps), /Refusing to write the export inside the repo/);
    assert.equal(calls.length, 0);
  }
  const linked = backupDeps({ folder: resolve(REPO_ROOT, "linked") });
  await assert.rejects(() => backup("production", "/tmp/link-to-repo", linked.deps), /inside the repo/);
  assert.equal(linked.calls.length, 0);
  await assert.rejects(() => backup("production", undefined, backupDeps().deps), /Give --out/);
  assert.equal(isInside("/a/bc", "/a/b"), false);
  assert.equal(isInside("/a/b/c", "/a/b/"), true);
});

test("backup stops before any export when a bookmark cannot be taken, and fails when an export fails", async () => {
  const { deps, calls } = backupDeps({ noBookmark: true });
  await assert.rejects(() => backup("staging", "/tmp/fxp-backup", deps), /No Time Travel bookmark for portal-db-staging[\s\S]*do not release without a backup/);
  assert.equal(calls.some(args => args[1] === "export"), false);
  const failing = backupDeps({ failExport: "portal-search-engine-db-production" });
  await assert.rejects(() => backup("production", "/tmp/fxp-backup", failing.deps), /export of portal-search-engine-db-production failed/);
  assert.deepEqual(failing.discarded, ["/tmp/fxp-backup/portal-search-engine-db-production-2026-12-01T20-45-00-000Z.sql"], "the failed export is deleted");
});

test("backup refuses the repo typed in another letter case, or reached through a symlink, before it creates any folder (QA on 31f8a41e)", async () => {
  const upper = backupDeps({ canonical: () => resolve(REPO_ROOT, "backups") });
  await assert.rejects(() => backup("production", REPO_ROOT.toUpperCase() + "/backups", upper.deps), /inside the repo/);
  assert.deepEqual([upper.calls.length, upper.folders.length], [0, 0], "nothing runs and no folder is made");
  const linked = backupDeps({ canonical: () => resolve(REPO_ROOT, "linked/new") });
  await assert.rejects(() => backup("production", "/tmp/link-to-repo/new", linked.deps), /inside the repo/);
  assert.equal(linked.folders.length, 0);
  // The real helper: an existing folder typed in another case gives the case on disk, and a missing tail is kept.
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "fxp-canon-")));
  try {
    mkdirSync(join(base, "Backups"));
    if (process.platform === "darwin") assert.equal(canonicalPath(join(base, "BACKUPS", "new")), join(base, "Backups", "new"));
    assert.equal(canonicalPath(join(base, "Backups", "a", "b")), join(base, "Backups", "a", "b"));
  } finally { rmSync(base, { recursive: true, force: true }); }
});

/* ---------- Smoke ---------- */

const NOW = Date.parse("2026-12-01T21:00:00Z"), SECRET = "whsec_smoke_test_only";

test("the signed smoke.check event uses the webhook's own signature helper, a fresh smoke_ id and a millisecond timestamp", async () => {
  assert.equal(webhookSignatureOf, signatureOf, "the webhook and the smoke check share one helper");
  const signed = await signedSmokeRequest(PORTAL_ADDRESS.staging, SECRET, NOW);
  assert.equal(signed.url, `${PORTAL_ADDRESS.staging}/api/webhooks/airwallex`);
  assert.equal(signed.eventId, `smoke_${NOW}`);
  assert.deepEqual(JSON.parse(signed.init.body), smokeEvent(NOW));
  assert.equal(smokeEvent(NOW).name, "smoke.check");
  assert.match(signed.init.headers["x-timestamp"], /^\d{13}$/);
  assert.equal(signed.init.headers["x-timestamp"], String(NOW));
  assert.equal(signed.init.headers["x-signature"], await signatureOf(SECRET, String(NOW), signed.init.body));
  assert.equal(JSON.stringify(signed).includes(SECRET), false, "the secret goes into the HMAC only");
});

test("the real webhook accepts the signed smoke event and stores it as ignored; a repeat is a duplicate and fails; 401, 503 and 400 have their own messages", async () => {
  const opened = await openPortalDb();
  try {
    const flow = { database: opened.database, now: () => NOW } as unknown as FlowDeps, signed = await signedSmokeRequest("https://portal.test", SECRET, NOW);
    const quiet = async (work: () => Promise<Response>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };
    const answer = await quiet(() => airwallexWebhook(new Request(signed.url, signed.init), flow, SECRET));
    assert.deepEqual(signedWebhookCheck(answer.status, await answer.text()), { name: "signed smoke.check event", status: "pass", detail: "200, ignored" });
    assert.deepEqual(await opened.database.prepare("SELECT event_id, name, state FROM airwallex_events").all().then(result => result.results), [{ event_id: `smoke_${NOW}`, name: "smoke.check", state: "ignored" }]);
    assert.equal(await opened.database.prepare("SELECT count(*) n FROM airwallex_deposits").first("n"), 0, "no deposit");
    const again = await quiet(() => airwallexWebhook(new Request(signed.url, signed.init), flow, SECRET));
    assert.deepEqual(signedWebhookCheck(again.status, await again.text()).status, "fail", "a repeated id answers duplicate, which fails");
    const stale = await quiet(() => airwallexWebhook(new Request(signed.url, signed.init), { ...flow, now: () => NOW + 6 * 60_000 } as FlowDeps, SECRET));
    assert.match(signedWebhookCheck(stale.status, await stale.text()).detail, /^401: the signature or the time is wrong/);
    const bad = await signedSmokeRequest("https://portal.test", SECRET, NOW), body = "{\"not\":\"an event\"}", headers = { ...bad.init.headers, "x-signature": await signatureOf(SECRET, String(NOW), body) };
    const malformed = await quiet(() => airwallexWebhook(new Request(bad.url, { method: "POST", headers, body }), flow, SECRET));
    assert.match(signedWebhookCheck(malformed.status, await malformed.text()).detail, /^400: the test body is malformed/);
    assert.match(signedWebhookCheck(503, "{}").detail, /^503: AIRWALLEX_WEBHOOK_SECRET is not set/);
    const unsigned = await quiet(() => airwallexWebhook(new Request(signed.url, { method: "POST", body: "{}" }), flow, SECRET));
    assert.equal(unsignedWebhookCheck(unsigned.status).status, "pass");
    assert.equal(unsignedWebhookCheck((await quiet(() => airwallexWebhook(new Request(signed.url, { method: "POST", body: "{}" }), flow, undefined))).status).detail, "503: AIRWALLEX_WEBHOOK_SECRET is not set for this Worker");
  } finally { await opened.proxy.dispose(); }
});

test("cron recency is checked on production only; staging prints skipped; the payment-jobs run is a step by hand", () => {
  const hour = 3_600_000;
  assert.equal(cronCheck("engine", { at: NOW - hour, status: "done" }, NOW).status, "pass");
  assert.equal(cronCheck("engine", { at: NOW - 3 * hour, status: "done" }, NOW).status, "fail");
  assert.equal(cronCheck("engine", { at: NOW - hour, status: "failed" }, NOW).status, "fail");
  // Issue #502: the contact sync runs every 15 minutes, so an hour is the limit.
  assert.equal(cronCheck("contactSync", { at: NOW - 20 * 60_000, status: "done" }, NOW).status, "pass");
  assert.equal(cronCheck("contactSync", { at: NOW - 2 * hour, status: "done" }, NOW).status, "fail");
  assert.equal(cronCheck("contactSync", null, NOW).status, "fail");
  assert.equal(cronCheck("contactSync", undefined, NOW).status, "fail");
  assert.deepEqual(cronSkipped().map(check => [check.status, check.detail]), [["skip", "skipped (staging has no crons)"], ["skip", "skipped (staging has no crons)"]]);
  assert.equal(paymentJobsStep("production").status, "info");
  assert.match(paymentJobsStep("production").detail, /^manual: .*trigger history or Workers Logs/);
  assert.equal(paymentJobsStep("staging").status, "skip");
  assert.equal(runAt(NOW), NOW);
  assert.equal(runAt("2026-12-01T21:00:00.000Z"), NOW);
  assert.equal(runAt("2026-12-01 21:00:00"), NOW, "SQLite's own text is UTC");
  assert.equal(runAt("soon"), null);
});

function smokeFetch(health: Record<string, unknown>, options: { webhook?: number; login?: number; signed?: Record<string, unknown> } = {}) {
  const seen: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), init });
    const path = new URL(String(url)).pathname;
    if (path === "/api/health") return Response.json(health);
    if (path === "/login") return new Response("<html>", { status: options.login ?? 200 });
    if (path === "/api/webhooks/airwallex") {
      const headers = new Headers(init?.headers), body = String(init?.body ?? "");
      if (!headers.get("x-signature")) return Response.json({ error: "Unauthorized." }, { status: options.webhook ?? 401 });
      return headers.get("x-signature") === await signatureOf(SECRET, headers.get("x-timestamp") ?? "", body) ? Response.json(options.signed ?? { ok: true, ignored: true }) : Response.json({ error: "Unauthorized." }, { status: 401 });
    }
    return new Response("", { status: 404 });
  }) as typeof fetch;
  return { fetchImpl, seen };
}

test("smoke passes a healthy release and sends the signed event only with the secret, never printing it", async () => {
  const live = { ready: true, version: "0.89.0", environment: "production", appUrl: PORTAL_APP_URL.production };
  const run: Runner = async args => {
    const sql = args[args.indexOf("--command") + 1];
    return sql.includes("search_index_runs") ? d1Json([{ at: NOW - 600_000, status: "done" }]) : d1Json([{ at: "2026-12-01T20:52:00.000Z", status: "done" }]);
  };
  const withSecret = smokeFetch(live);
  const deps: SmokeDeps = { fetch: withSecret.fetchImpl, run, now: () => NOW, version: "0.89.0", webhookSecret: SECRET, headers: accessHeaders({ CF_ACCESS_CLIENT_ID: "id-value", CF_ACCESS_CLIENT_SECRET: "access-secret-value" }) };
  const result = await smoke("production", deps);
  assert.equal(result.code, 0, result.markdown);
  assert.match(result.markdown, new RegExp(`\\| signed smoke\\.check event smoke_${NOW} \\| PASS \\| 200, ignored \\|`));
  assert.match(result.markdown, /\| sign-in page \| PASS \| 200 \|/);
  assert.match(result.markdown, /\| webhook without signature \| PASS \| 401 \|/);
  assert.match(result.markdown, /\| search engine index run \| PASS \|/);
  assert.match(result.markdown, /\| contact sync run \| PASS \|/);
  assert.match(result.markdown, /\| 15-minute payment-jobs run \| INFO \| manual: /);
  for (const secret of [SECRET, "access-secret-value"]) assert.equal(result.markdown.includes(secret), false, "no secret is printed");
  assert.ok(withSecret.seen.every(call => call.url.startsWith(PORTAL_ADDRESS.production)), "production's own address");
  assert.equal(withSecret.seen.find(call => new URL(call.url).pathname === "/api/health")?.url, `${PORTAL_ADDRESS.production}/api/health?check=${NOW}`, "health is read past the edge cache");
  assert.ok(withSecret.seen.every(call => new Headers(call.init?.headers).get("CF-Access-Client-Id") === "id-value"), "the Access headers go with every request");
  const without = smokeFetch(live);
  const plain = await smoke("production", { ...deps, fetch: without.fetchImpl, webhookSecret: undefined, run: undefined });
  assert.equal(plain.code, 0);
  assert.equal(without.seen.filter(call => new Headers(call.init?.headers).get("x-signature")).length, 0, "no signed event without the secret");
  assert.match(plain.markdown, /Signed event skipped/);
  assert.equal(plain.markdown.includes("Cron runs"), false, "--no-cron leaves the cron checks out");
  const duplicate = await smoke("production", { ...deps, fetch: smokeFetch(live, { signed: { ok: true, duplicate: true } }).fetchImpl });
  assert.equal(duplicate.code, 1, "a duplicate answer fails");
});

test("smoke fails a wrong version, a wrong appUrl, a missing webhook secret or a broken sign-in page; staging prints the crons as skipped and reads no database", async () => {
  const base: SmokeDeps = { fetch: smokeFetch({}).fetchImpl, now: () => NOW, version: "0.89.0" };
  const run = (health: Record<string, unknown>, options = {}) => smoke("production", { ...base, fetch: smokeFetch(health, options).fetchImpl });
  const good = { ready: true, version: "0.89.0", environment: "production", appUrl: PORTAL_APP_URL.production };
  assert.equal((await run(good)).code, 0);
  assert.equal((await run({ ...good, version: "0.88.0" })).code, 1);
  assert.equal((await run({ ...good, appUrl: PORTAL_APP_URL.staging })).code, 1);
  assert.equal((await run(good, { webhook: 503 })).code, 1);
  assert.equal((await run(good, { login: 500 })).code, 1);
  const calls: string[][] = [];
  const staging = await smoke("staging", { ...base, fetch: smokeFetch({ ...good, environment: "staging", appUrl: PORTAL_APP_URL.staging }).fetchImpl, run: async args => { calls.push(args); return d1Json([]); } });
  assert.equal(staging.code, 0);
  assert.match(staging.markdown, /\| search engine index run \| SKIP \| skipped \(staging has no crons\) \|/);
  assert.match(staging.markdown, /\| contact sync run \| SKIP \| skipped \(staging has no crons\) \|/);
  assert.equal(calls.length, 0, "no wrangler call on staging");
});

/* ---------- Migration rehearsal (story 34) ---------- */

test("rehearsal comparisons: any row-count difference fails; player_contacts may grow by the skipped- backfill only", () => {
  assert.deepEqual(rowCountChecks({ account: 2, player_contacts: 1 }, { account: 2, player_contacts: 1, new_table: 9 }, 0).map(check => check.status), ["pass", "pass"]);
  assert.equal(by(rowCountChecks({ player_contacts: 1 }, { player_contacts: 3 }, 2), "player_contacts").status, "pass");
  assert.equal(by(rowCountChecks({ player_contacts: 1 }, { player_contacts: 3 }, 1), "player_contacts").status, "fail");
  assert.equal(by(rowCountChecks({ account: 2 }, { account: 1 }, 0), "account").status, "fail");
  assert.equal(by(rowCountChecks({ payments: 2 }, {}, 0), "payments").detail, "2 rows before, table gone after");
  assert.equal(ledgerCheck(23, 83, 60).status, "pass");
  assert.equal(ledgerCheck(23, 82, 60).status, "fail");
  assert.equal(countryRegionsCheck({ current: 3, backup: 3, mismatched: 0 }).status, "pass");
  assert.equal(countryRegionsCheck({ current: 3, backup: 2, mismatched: 0 }).status, "fail");
  assert.equal(countryRegionsCheck({ current: 3, backup: 3, mismatched: 1 }).status, "fail");
  assert.equal(unsetColumnsCheck({ goals: 0, plans: 1 }).status, "fail");
});

test("rehearsal with a fake runner: a count that changes gives exit code 1, and the temporary folder is deleted even when a step throws", async () => {
  const removed: string[] = [], folder = mkdtempSync(join(realpathSync(tmpdir()), "fxp-rehearse-fake-")), file = join(folder, "export.sql");
  writeFileSync(file, "-- made up");
  let applied = false;
  const run: Runner = async args => {
    if (args[1] === "migrations") { applied = true; return ok("applied"); }
    if (args.includes("--file")) { applied = false; return ok("loaded"); }
    const sql = args[args.indexOf("--command") + 1];
    if (sql.includes("sqlite_master WHERE type='table' AND name=")) return d1Json([{ n: 1 }]);
    if (sql.includes("FROM d1_migrations")) return d1Json((applied ? ["0001_a.sql", "0002_b.sql"] : ["0001_a.sql"]).map(name => ({ name })));
    if (sql.startsWith("SELECT name FROM sqlite_master")) return d1Json([{ name: "account" }]);
    if (sql.includes("COUNT(*)")) return d1Json([{ t: "account", n: applied ? 1 : 2 }]);
    if (sql.includes("skipped-")) return d1Json([{ n: 0 }]);
    if (sql.includes("country_regions")) return d1Json([{ current: 0, backup: 0, mismatched: 0 }]);
    if (sql.includes("player_goals")) return d1Json([{ goals: 0, plans: 0 }]);
    return failed();
  };
  const deps: RehearseDeps = { run, repoRoot: REPO_ROOT, makeFolder: () => mkdtempSync(join(realpathSync(tmpdir()), "fxp-rehearse-state-")), removeFolder: dir => { removed.push(dir); rmSync(dir, { recursive: true, force: true }); }, migrationFiles: () => ["0001_a.sql", "0002_b.sql"] };
  try {
    const result = await rehearse(file, deps);
    assert.equal(result.code, 1, result.markdown);
    assert.match(result.markdown, /\| account \| FAIL \| 2 before, 1 after \|/);
    assert.match(result.markdown, /\| migration ledger \| PASS \| 1 to 2 \(\+1\) \|/);
    assert.equal(removed.length, 1);
    assert.equal(existsSync(removed[0]), false);
    await assert.rejects(() => rehearse(file, { ...deps, run: async () => failed("boom") }), /did not load/);
    assert.equal(removed.length, 2, "deleted after a failure too");
    await assert.rejects(() => rehearse(resolve("package.json"), deps), /inside the repo/);
    assert.equal((await rehearse(file, { ...deps, expectPending: 60 })).markdown.includes("| pending migrations | FAIL | 1, expected 60 |"), true);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

/**
 * A made-up export like one of 0.3.66 production: migrations 0001 to 0026 applied by local wrangler into a throwaway folder, made-up rows (one approved registration with a
 * `skipped-` contact id, so 0028's backfill adds a player_contacts row), then `wrangler d1 export --local`. No real data and nothing remote.
 */
function fakeExport(folder: string): string {
  const wrangler = resolve("node_modules/.bin/wrangler"), env = { ...process.env, WRANGLER_SEND_METRICS: "false", FORCE_COLOR: "0", CI: "true" };
  mkdirSync(join(folder, "migrations"));
  for (const name of readdirSync(resolve("migrations")).filter(name => name.endsWith(".sql") && name <= "0026_~")) copyFileSync(resolve("migrations", name), join(folder, "migrations", name));
  writeFileSync(join(folder, "wrangler.jsonc"), JSON.stringify({ name: "fake-old-portal", compatibility_date: "2026-10-20", d1_databases: [{ binding: "DB", database_name: "fake-db", database_id: "fake", migrations_dir: "migrations" }] }));
  const config = ["--local", "--config", join(folder, "wrangler.jsonc")], step = (args: string[]) => { const result = spawnSync(wrangler, args, { cwd: folder, env, encoding: "utf8" }); assert.equal(result.status, 0, `${args.slice(0, 3).join(" ")}: ${result.stderr}`); };
  step(["d1", "migrations", "apply", "fake-db", ...config]);
  step(["d1", "execute", "fake-db", ...config, "--command", [
    "INSERT INTO account(id, name, email, role, status, emailVerified) VALUES ('admin-1', 'Made Up Admin', 'admin@example.test', 'admin', 'active', 1)",
    "INSERT INTO onboarding_submissions(id, player_email, answers_json, files_json, status, decided_at, ghl_contact_id) VALUES ('sub-1', 'player@example.test', '{\"firstName\":\"Made\",\"lastName\":\"Up\"}', '[]', 'approved', '2026-10-01T00:00:00.000Z', 'skipped-sub-1')",
    "INSERT INTO onboarding_submissions(id, player_email, answers_json, files_json, status, decided_at) VALUES ('sub-2', 'other@example.test', '{}', '[]', 'rejected', '2026-04-01T00:00:00.000Z')",
  ].join("; ")]);
  const file = join(folder, "export.sql");
  step(["d1", "export", "fake-db", ...config, "--output", file]);
  return file;
}

test("release:rehearse on a made-up 0.3.66-style export: 60 pending, local apply, counts kept, ledger +60, country_regions checked, folder deleted", { timeout: 900_000 }, async () => {
  const folder = mkdtempSync(join(realpathSync(tmpdir()), "fxp-fake-export-")), calls: string[][] = [], made: string[] = [];
  try {
    const file = fakeExport(folder), local = wranglerRunner();
    const pending = readdirSync(resolve("migrations")).filter(name => name.endsWith(".sql") && name > "0026_~").length;
    const deps: RehearseDeps = {
      run: args => { calls.push(args); return local(args); }, repoRoot: REPO_ROOT,
      makeFolder: () => { const dir = mkdtempSync(join(realpathSync(tmpdir()), "fxp-rehearse-")); made.push(dir); return dir; }, removeFolder: dir => rmSync(dir, { recursive: true, force: true }),
      migrationFiles: () => readdirSync(resolve("migrations")), expectPending: pending,
    };
    const { markdown, code } = await rehearse(file, deps);
    assert.equal(code, 0, markdown);
    assert.ok(pending >= 60);
    assert.match(markdown, new RegExp(`\\| pending migrations \\| INFO \\| ${pending} \\(0027_player_account_contacts\\.sql to `));
    assert.match(markdown, new RegExp(`\\| migration ledger \\| PASS \\| \\d+ to \\d+ \\(\\+${pending}\\) \\|`));
    assert.match(markdown, /\| player_contacts \| PASS \| 0 to 1 \(the skipped- backfill only\) \|/);
    assert.match(markdown, /\| account \| PASS \| 1 \|/);
    assert.match(markdown, /\| onboarding_submissions \| PASS \| 2 \|/);
    assert.match(markdown, /\| country_regions against country_regions_addendum_backup \| PASS \|/);
    assert.equal(made.length, 1);
    assert.equal(existsSync(made[0]), false, "the temporary state folder is deleted");
    assert.ok(calls.every(args => args.includes("--local") && !args.includes("--remote") && args.includes("portal-db-local")), "local only");
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
