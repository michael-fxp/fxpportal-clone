import assert from "node:assert/strict";
import test from "node:test";
import { unstable_readConfig } from "wrangler";

// Service bindings are not inherited by the env blocks, so each environment has to repeat the search engine binding (plan 0034) and the Welcome PDF binding (plan 0067).
// Production binds portal-search-engine-production (plan 0056) and staging portal-search-engine-staging (plan 0055); the default (local development) keeps portal-search-engine.
// The Welcome PDF Worker follows the same names: welcome-pdf-generator, welcome-pdf-generator-staging, welcome-pdf-generator-production. So does the CV redaction Worker (plan 0113): cv-info-redact, -staging, -production.
// Issue #375: and the live chat Worker as CHAT: portal-chat-local (local dev only), portal-chat-staging, portal-chat-production.
for (const [env, engine, welcome, redact, chat] of [[undefined, "portal-search-engine", "welcome-pdf-generator", "cv-info-redact", "portal-chat-local"], ["staging", "portal-search-engine-staging", "welcome-pdf-generator-staging", "cv-info-redact-staging", "portal-chat-staging"], ["production", "portal-search-engine-production", "welcome-pdf-generator-production", "cv-info-redact-production", "portal-chat-production"]] as const) {
  test(`the ${env ?? "default"} environment binds the search engine Worker as SEARCH_ENGINE, the Welcome PDF Worker as WELCOME_PDF, the CV redaction Worker as CV_REDACT and the chat Worker as CHAT`, () => {
    const config = unstable_readConfig({ config: "wrangler.jsonc", env });
    assert.deepEqual(config.services?.map(({ binding, service }) => ({ binding, service })), [{ binding: "SEARCH_ENGINE", service: engine }, { binding: "WELCOME_PDF", service: welcome }, { binding: "CV_REDACT", service: redact }, { binding: "CHAT", service: chat }]);
  });
}

type Database = { binding: string; database_name?: string; database_id?: string };
const names = (databases: Database[]) => databases.map(({ binding, database_name }) => ({ binding, database_name }));

test("production has its own D1 database and receipts bucket, apart from the default and staging", () => {
  const production = unstable_readConfig({ config: "wrangler.jsonc", env: "production" });
  assert.equal(production.name, "portal-production", "the Worker is not renamed");
  assert.deepEqual(names(production.d1_databases), [{ binding: "DB", database_name: "portal-db-production" }]);
  assert.deepEqual(production.r2_buckets, [{ binding: "PORTAL_FILES", bucket_name: "portal-files-production" }]);
});

// Plan 0055: staging is portal-staging with its own database and bucket, the staging engine and observability like production.
test("staging is portal-staging with its own D1 database, receipts bucket and Workers Logs", () => {
  const staging = unstable_readConfig({ config: "wrangler.jsonc", env: "staging" });
  assert.equal(staging.name, "portal-staging");
  assert.deepEqual(names(staging.d1_databases), [{ binding: "DB", database_name: "portal-db-staging" }]);
  assert.match(staging.d1_databases[0].database_id as string, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, "a real database id, not the REPLACE_ placeholder");
  assert.deepEqual(staging.r2_buckets, [{ binding: "PORTAL_FILES", bucket_name: "portal-files-staging" }]);
  assert.deepEqual(staging.observability, { enabled: true });
  assert.deepEqual(staging.observability, unstable_readConfig({ config: "wrangler.jsonc", env: "production" }).observability);
});

test("no environment shares a database, a bucket, a search engine or a Welcome PDF Worker with another", () => {
  const configs = [undefined, "staging", "production"].map(env => unstable_readConfig({ config: "wrangler.jsonc", env }));
  for (const pick of [
    (c: (typeof configs)[number]) => c.d1_databases[0].database_id,
    (c: (typeof configs)[number]) => c.d1_databases[0].database_name,
    (c: (typeof configs)[number]) => c.r2_buckets[0].bucket_name,
    (c: (typeof configs)[number]) => c.services?.[0].service,
    (c: (typeof configs)[number]) => c.services?.[1].service,
    (c: (typeof configs)[number]) => c.services?.[2].service,
    (c: (typeof configs)[number]) => c.services?.[3].service,
    (c: (typeof configs)[number]) => c.name,
  ]) assert.equal(new Set(configs.map(pick)).size, 3, String(pick));
});

test("APP_ENV says which environment each block is (shown by /api/health and Settings > About); settings and URLs come from the encrypted env files, not from variables", () => {
  const vars = (env?: string) => unstable_readConfig({ config: "wrangler.jsonc", env }).vars;
  assert.equal(vars().APP_ENV, "local");
  assert.deepEqual(vars("staging"), { APP_ENV: "staging" });
  assert.deepEqual(vars("production"), { APP_ENV: "production" });
});

// Issue #817: Workers AI has no local version, so a binding in the default environment would make `next dev`, the tests and the build ask for a Cloudflare login.
test("Workers AI is bound as AI in staging and production, and not in the default (local) environment", () => {
  const ai = (env?: string) => unstable_readConfig({ config: "wrangler.jsonc", env }).ai;
  assert.equal(ai(), undefined);
  for (const env of ["staging", "production"]) assert.equal(ai(env)?.binding, "AI", env);
});

test("both deploy workflows deploy the CV redaction Worker before the portal (plan 0113)", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const [file, env] of [["deploy-staging.yml", "staging"], ["deploy-production.yml", "production"]] as const) {
    const workflow = await readFile(new URL(`../../../.github/workflows/${file}`, import.meta.url), "utf8");
    const job = workflow.match(/\n  deploy-cv-redact:\n([\s\S]*?)\n  deploy-/)?.[1] ?? "";
    assert.ok(job, `${file} has a deploy-cv-redact job`);
    assert.match(job, new RegExp(`group: deploy-${env}-cv-redact\\n`), "its own concurrency group");
    assert.match(job, /working-directory: apps\/cv-info-redact\n\s+run: pnpm exec wrangler deploy --env /);
    assert.match(workflow, /\n  deploy-portal:\n    needs: \[[^\]]*\bdeploy-cv-redact\b[^\]]*\]/, "the portal waits for it");
  }
});

// Issue #789: a new letter sends the PDF Worker a field that the last release's Worker refuses, so that Worker goes first.
test("both deploy workflows deploy the welcome PDF Worker before the portal (issue #789)", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const file of ["deploy-staging.yml", "deploy-production.yml"]) {
    const workflow = await readFile(new URL(`../../../.github/workflows/${file}`, import.meta.url), "utf8");
    assert.match(workflow, /\n  deploy-welcome-pdf:\n/, `${file} has the job`);
    assert.match(workflow, /\n  deploy-portal:\n    needs: \[[^\]]*\bdeploy-welcome-pdf\b[^\]]*\]/, "the portal waits for it");
  }
});

// Issue #375: the chat Worker is deployed before the portal too, with its encrypted .env.<env> embedded (pnpm run deploy, not a bare wrangler deploy).
test("both deploy workflows deploy the chat Worker before the portal, with its settings embedded (issue #375)", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const [file, env] of [["deploy-staging.yml", "staging"], ["deploy-production.yml", "production"]] as const) {
    const workflow = await readFile(new URL(`../../../.github/workflows/${file}`, import.meta.url), "utf8");
    const job = workflow.match(/\n  deploy-portal-chat:\n([\s\S]*?)\n  deploy-/)?.[1] ?? "";
    assert.ok(job, `${file} has a deploy-portal-chat job`);
    assert.match(job, new RegExp(`group: deploy-${env}-portal-chat\\n`), "its own concurrency group");
    assert.match(job, new RegExp(`working-directory: apps/portal-chat\\n\\s+run: pnpm run deploy --env ${env}\\n`));
    assert.match(workflow, /\n  deploy-portal:\n    needs: \[[^\]]*\bdeploy-portal-chat\b[^\]]*\]/, "the portal waits for it");
  }
});

// Issue #349: each deploy workflow ends with a smoke job after the contact sync. It runs the release smoke check with no secret (the signed webhook event and the cron
// checks stay manual), and the portal's migrate step warns that its migrations can rebuild tables.
test("both deploy workflows end with the smoke job, which uses no app secret, and the portal's migrate step names the backup", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const [file, env] of [["deploy-staging.yml", "staging"], ["deploy-production.yml", "production"]] as const) {
    const workflow = await readFile(new URL(`../../../.github/workflows/${file}`, import.meta.url), "utf8");
    const jobs = [...workflow.matchAll(/\n  ([a-z-]+):\n/g)].map(match => match[1]);
    assert.equal(jobs[jobs.length - 1], "smoke", `${file}: smoke is the last job`);
    const job = workflow.slice(workflow.indexOf("\n  smoke:\n"));
    assert.match(job, /\n    needs: \[deploy-contact-sync\]\n/, "after the contact sync, so after every Worker");
    assert.ok(job.includes(`pnpm exec tsx scripts/release-smoke.ts --env ${env} --no-cron`), "health, version, appUrl, sign-in and the unsigned webhook");
    assert.match(job, /shell: bash\n/, "pipefail keeps a FAIL through tee");
    const secrets = [...job.matchAll(/secrets\.([A-Z_]+)/g)].map(match => match[1]);
    assert.deepEqual(secrets, env === "staging" ? ["CF_ACCESS_CLIENT_ID", "CF_ACCESS_CLIENT_SECRET"] : [], "no Cloudflare token, no dotenvx key, no webhook secret");
    assert.doesNotMatch(job, /AIRWALLEX|DOTENV|CLOUDFLARE_API_TOKEN|dotenvx/);
    assert.match(workflow, /can rebuild tables[\s\S]*?\n      - name: Apply D1 migrations\n        working-directory: apps\/portal\n/, "the portal's migrate step says so");
    assert.match(workflow, new RegExp(`release:backup --env ${env}`));
    assert.match(workflow, /The search engine's migrations only add to its schema/);
  }
});

// Issue #533: Smart Placement is off. It added about 0.9 s per request and never moved the Worker (cf-placement local-FRA, local-MNL).
test("the portal Worker has no placement setting in any environment", () => {
  for (const env of [undefined, "staging", "production"]) assert.equal(unstable_readConfig({ config: "wrangler.jsonc", env }).placement, undefined, env ?? "default");
});

// Issue #660 (slice 6): Workers Caching (the cache in front of the Worker) is on in every environment, keyed by the Worker version, so a deploy never answers with
// the last build's page. What it may store is decided per response in worker.ts (src/server/edge-cache.ts, tests/edge-cache.test.ts).
test("the cache in front of the portal Worker is on in every environment and never shared across versions", () => {
  for (const env of [undefined, "staging", "production"]) {
    const cache = unstable_readConfig({ config: "wrangler.jsonc", env }).cache;
    assert.equal(cache?.enabled, true, env ?? "default");
    assert.notEqual(cache?.cross_version_cache, true, env ?? "default");
  }
});
