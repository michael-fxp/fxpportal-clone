import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { parseEnvFile } from "../src/lib/env-file";
import { ENV_TARGETS, envFile, envTarget, isPublicKeyName, plaintextSettings } from "../src/lib/env-target";

/*
 * Plan 0055: each app commits one dotenvx file per environment, and only ciphertext may be committed (AGENTS.md). This reads all six files, so a plaintext value
 * in any of them fails the suite before it can be pushed. The public-key header (DOTENV_PUBLIC_KEY_<ENV>) is the one line that is not a setting.
 * Plan 0067: staging sends email now (it was off), under the fixed test-inbox guard (lib/mail-guard.ts). The mail settings are OPTIONAL in the lists below: the owner adds them to the encrypted files in
 * their own commit, so this suite is green both before and after that commit. When present they must be ciphertext like everything else, and no file may carry MAIL_TEST_RECIPIENTS (the test recipient is fixed in code).
 * Plan 0083: SYNC_CRON_SECRET, the nightly contact sync's shared secret, is in the portal's files and, with the same value, in apps/ghl-contact-sync (its own key pairs).
 * Issue #375: apps/portal-chat commits .env.staging and .env.production (CHAT_SIGNING_KEY, the same value as the portal's, its own key pair per file); the checks below cover
 * both files like the others.
 */
const CHAT_APP = resolve("../portal-chat");
const APPS = { portal: resolve("."), "portal-search-engine": resolve("../portal-search-engine"), "ghl-contact-sync": resolve("../ghl-contact-sync") } as const;
const SETTINGS = {
  portal: {
    // Plan 0090: production signs sessions with its own BETTER_AUTH_SECRET, required for the release.
    // Issue #217: ZOHO_BOOKS_ENABLED, the Zoho Books switch (off unless `true`), required in both files so the choice is explicit; both carry false.
    production: ["APP_URL", "BETTER_AUTH_SECRET", "BUSINESS_TIME_ZONE", "CHAT_SIGNING_KEY", "DEFAULT_INVITE_PASSWORD", "GHL_LOCATION_ID", "GHL_PAGE_LIMIT", "GHL_PRIVATE_TOKEN", "REQUIRED_CONTACT_TYPE", "RESEND_API_KEY", "SEARCH_ENGINE_TOKEN", "SYNC_CRON_SECRET", "ZOHO_BOOKS_ENABLED"],
    // DEFAULT_INVITE_PASSWORD (PR #617): the shared first password for invited and reset accounts, rotated after the v0.187.2 leak, in both environments.
    // Issue #375: CHAT_SIGNING_KEY, the HMAC key shared with apps/portal-chat (the same value, each app's own key pair), in both environments.
    staging: ["APP_URL", "BUSINESS_TIME_ZONE", "CHAT_SIGNING_KEY", "DEFAULT_INVITE_PASSWORD", "GHL_LOCATION_ID", "GHL_PAGE_LIMIT", "GHL_PRIVATE_TOKEN", "GHL_READ_ONLY", "REQUIRED_CONTACT_TYPE", "SEARCH_ENGINE_TOKEN", "SYNC_CRON_SECRET", "ZOHO_BOOKS_ENABLED"],
  },
  "portal-search-engine": {
    production: ["GHL_LOCATION_ID", "GHL_PAGE_LIMIT", "GHL_PRIVATE_TOKEN", "REQUIRED_CONTACT_TYPE", "SEARCH_ENGINE_TOKEN"],
    staging: ["GHL_LOCATION_ID", "GHL_PAGE_LIMIT", "GHL_PRIVATE_TOKEN", "REQUIRED_CONTACT_TYPE", "SEARCH_ENGINE_TOKEN"],
  },
  "ghl-contact-sync": { production: ["SYNC_CRON_SECRET"], staging: ["SYNC_CRON_SECRET"] },
} as const;
/** Settings that may be present or absent in a file (plan 0067). Anything not required and not listed here fails the exact-list check. */
const OPTIONAL = {
  portal: {
    // Plan 0090: production may hold its own BETTER_AUTH_API_KEY and BETTER_AUTH_SENTINEL too (they were staging only under plans 0081 and 0082).
    // Issue #177: SUPPORT_WHATSAPP. Issue #176: the Zoho Books settings for the Confirmed Payment Invoices. The owner adds them (encrypted); until then the invoices wait and the job retries.
    // Issue #225: the Acceptance Letter's sender and BCC (not secrets, encrypted like every value).
    // Issue #175: the Airwallex credentials for the offer rates (issue #344 adds AIRWALLEX_WEBHOOK_SECRET, which verifies the payment messages); staging may use FX_FAKE_RATES instead (production ignores it).
    // PAYMENT_FLOW_V2: the new payment flow switch (staging only; production uses the D1 setting).
    // Issue #795: the referral link's form address and the secret of the GHL workflow. The team adds them (encrypted) when the live form is ready; until then the feature does nothing.
    // Issue #507: MESSAGES_V2, the live messages switch, set to on in both files so messaging turns on with the release (there is no Settings switch for it).
    production: ["AIRWALLEX_API_KEY", "AIRWALLEX_BASE_URL", "AIRWALLEX_CLIENT_ID", "AIRWALLEX_WEBHOOK_SECRET", "BETTER_AUTH_API_KEY", "BETTER_AUTH_SENTINEL", "CV_FORM_URL", "LETTER_MAIL_BCC", "LETTER_MAIL_FROM", "MESSAGES_V2", "REFERRAL_FORM_URL", "REFERRAL_WEBHOOK_SECRET", "RESEND_MAIL_FROM", "SUPPORT_CONTACT", "SUPPORT_WHATSAPP", "ZOHO_ACCOUNTS_BASE", "ZOHO_BOOKS_API_BASE", "ZOHO_BOOKS_CLIENT_ID", "ZOHO_BOOKS_CLIENT_SECRET", "ZOHO_BOOKS_ITEM_ID", "ZOHO_BOOKS_ORGANIZATION_ID", "ZOHO_BOOKS_READ_ONLY", "ZOHO_BOOKS_REFRESH_TOKEN", "ZOHO_BOOKS_VAT_TAX_ID"],
    staging: ["AIRWALLEX_API_KEY", "AIRWALLEX_BASE_URL", "AIRWALLEX_CLIENT_ID", "AIRWALLEX_WEBHOOK_SECRET", "BETTER_AUTH_API_KEY", "BETTER_AUTH_SECRET", "BETTER_AUTH_SENTINEL", "CV_FORM_URL", "FX_FAKE_RATES", "LETTER_MAIL_BCC", "LETTER_MAIL_FROM", "MESSAGES_V2", "PAYMENT_FLOW_V2", "REFERRAL_FORM_URL", "REFERRAL_WEBHOOK_SECRET", "RESEND_MAIL_FROM", "RESEND_API_KEY", "SUPPORT_CONTACT", "SUPPORT_WHATSAPP", "ZOHO_ACCOUNTS_BASE", "ZOHO_BOOKS_API_BASE", "ZOHO_BOOKS_CLIENT_ID", "ZOHO_BOOKS_CLIENT_SECRET", "ZOHO_BOOKS_ITEM_ID", "ZOHO_BOOKS_ORGANIZATION_ID", "ZOHO_BOOKS_READ_ONLY", "ZOHO_BOOKS_REFRESH_TOKEN", "ZOHO_BOOKS_VAT_TAX_ID"],
  },
  "portal-search-engine": { production: [], staging: [] },
  "ghl-contact-sync": { production: [], staging: [] },
} as const;
const read = (app: keyof typeof APPS, target: (typeof ENV_TARGETS)[number]) => parseEnvFile(readFileSync(resolve(APPS[app], envFile(target)), "utf8"));
const cases = (Object.keys(APPS) as (keyof typeof APPS)[]).flatMap(app => ENV_TARGETS.map(target => [app, target] as const));

for (const [app, target] of cases) {
  test(`${app}/${envFile(target)} holds only ciphertext, apart from the public-key header`, () => {
    const file = read(app, target);
    assert.deepEqual(plaintextSettings(file), [], "every value is encrypted:...");
    const headers = Object.keys(file).filter(isPublicKeyName);
    assert.deepEqual(headers, [`DOTENV_PUBLIC_KEY_${target.toUpperCase()}`], "one header, named for the file's environment");
    assert.match(file[headers[0]], /^[0-9a-f]{66}$/, "a compressed public key");
    const names = Object.keys(file).filter(name => !isPublicKeyName(name)).sort();
    const required: readonly string[] = SETTINGS[app][target], optional: readonly string[] = OPTIONAL[app][target];
    assert.deepEqual(names.filter(name => required.includes(name)).sort(), [...required].sort(), "every required setting is there");
    assert.deepEqual(names.filter(name => !required.includes(name) && !optional.includes(name)), [], "nothing else is there (the optional mail settings may be absent)");
    for (const [name, value] of Object.entries(file)) if (!isPublicKeyName(name)) assert.match(value, /^encrypted:[A-Za-z0-9+/=]{40,}$/, `${name} is a dotenvx ciphertext`);
  });
}

test("staging has its own key pair in each app, and production's file does not carry staging-only settings", () => {
  for (const app of Object.keys(APPS) as (keyof typeof APPS)[]) {
    assert.notEqual(read(app, "production").DOTENV_PUBLIC_KEY_PRODUCTION, read(app, "staging").DOTENV_PUBLIC_KEY_STAGING, `${app}: different key pairs`);
    assert.equal("GHL_READ_ONLY" in read(app, "production"), false, `${app}: GHL_READ_ONLY is staging only`);
    for (const target of ENV_TARGETS) assert.equal("MAIL_TEST_RECIPIENTS" in read(app, target), false, `${app}/${target}: the test recipient is fixed in code (lib/mail-guard.ts), never a setting`);
  }
  assert.notEqual(read("portal", "staging").DOTENV_PUBLIC_KEY_STAGING, read("portal-search-engine", "staging").DOTENV_PUBLIC_KEY_STAGING, "the apps do not share a key either");
  assert.notEqual(read("portal", "staging").DOTENV_PUBLIC_KEY_STAGING, read("ghl-contact-sync", "staging").DOTENV_PUBLIC_KEY_STAGING, "nor does the contact sync");
  assert.notEqual(read("portal", "production").DOTENV_PUBLIC_KEY_PRODUCTION, read("ghl-contact-sync", "production").DOTENV_PUBLIC_KEY_PRODUCTION, "nor in production");
});

test("the ciphertext of staging's settings is not production's", () => {
  for (const app of Object.keys(APPS) as (keyof typeof APPS)[]) for (const name of [...SETTINGS[app].staging, ...OPTIONAL[app].staging]) {
    const production = read(app, "production")[name];
    if (production !== undefined) assert.notEqual(read(app, "staging")[name], production, `${app} ${name}`);
  }
});

test("portal-chat/.env.staging and .env.production hold only ciphertext: CHAT_SIGNING_KEY under their own key pairs (issue #375)", () => {
  for (const target of ENV_TARGETS) {
    const file = parseEnvFile(readFileSync(resolve(CHAT_APP, envFile(target)), "utf8")), header = `DOTENV_PUBLIC_KEY_${target.toUpperCase()}`;
    assert.deepEqual(plaintextSettings(file), [], `${target}: every value is encrypted:...`);
    assert.deepEqual(Object.keys(file).filter(isPublicKeyName), [header]);
    assert.match(file[header], /^[0-9a-f]{66}$/);
    assert.deepEqual(Object.keys(file).filter(name => !isPublicKeyName(name)), ["CHAT_SIGNING_KEY"]);
    assert.match(file.CHAT_SIGNING_KEY, /^encrypted:[A-Za-z0-9+/=]{40,}$/);
    for (const app of Object.keys(APPS) as (keyof typeof APPS)[]) assert.notEqual(read(app, target)[header], file[header], `portal-chat does not share ${app}'s ${target} key pair`);
  }
  assert.notEqual(parseEnvFile(readFileSync(resolve(CHAT_APP, ".env.staging"), "utf8")).DOTENV_PUBLIC_KEY_STAGING, parseEnvFile(readFileSync(resolve(CHAT_APP, ".env.production"), "utf8")).DOTENV_PUBLIC_KEY_PRODUCTION, "one key pair per environment");
});

test("git ignores a plain .env, .env.local and .env.keys, and not the four committed files", () => {
  // Without the hook's GIT_DIR: in a linked worktree the pre-push hook sets it, and git then takes the current folder (apps/portal) as the top level.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8", env }).trim();
  const ignored = (path: string) => spawnSync("git", ["check-ignore", "--no-index", "-q", path], { cwd: root, env }).status === 0;
  for (const name of [".env", ".env.local", ".env.keys"]) assert.equal(ignored(`apps/portal-chat/${name}`), true, `apps/portal-chat/${name} stays ignored`);
  for (const target of ENV_TARGETS) assert.equal(ignored(`apps/portal-chat/${envFile(target)}`), false, `apps/portal-chat/${envFile(target)} can be committed`);
  assert.equal(ignored("apps/portal-chat/.env.example"), false);
  for (const app of ["apps/portal", "apps/portal-search-engine"]) {
    for (const name of [".env", ".env.local", ".env.production.local", ".env.keys"]) assert.equal(ignored(`${app}/${name}`), true, `${app}/${name} stays ignored`);
    for (const target of ENV_TARGETS) assert.equal(ignored(`${app}/${envFile(target)}`), false, `${app}/${envFile(target)} can be committed`);
    assert.equal(ignored(`${app}/.env.example`), false);
  }
});

test("envTarget: production when unset (a local run), staging or production by name, anything else is an error", () => {
  assert.equal(envTarget(undefined), "production");
  assert.equal(envTarget(""), "production");
  assert.equal(envTarget(" staging "), "staging");
  assert.equal(envTarget("production"), "production");
  assert.throws(() => envTarget("preview"), /Unknown environment "preview"/);
  assert.throws(() => envTarget("Staging"), /Unknown environment/);
  assert.equal(envFile("staging"), ".env.staging");
});

test("plaintextSettings finds a value that is not ciphertext and ignores the public-key header", () => {
  assert.deepEqual(plaintextSettings({ DOTENV_PUBLIC_KEY_STAGING: "02abc", A: "encrypted:xyz", B: "plain", C: "" }), ["B", "C"]);
  assert.deepEqual(plaintextSettings({ DOTENV_PUBLIC_KEY: "02abc", A: "encrypted:xyz" }), []);
});
