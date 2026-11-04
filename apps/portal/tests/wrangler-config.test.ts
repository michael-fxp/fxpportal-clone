import assert from "node:assert/strict";
import test from "node:test";
import { unstable_readConfig } from "wrangler";

// Service bindings are not inherited by the env blocks, so each environment has to repeat the search engine binding (plan 0034) and the Welcome PDF binding (plan 0067).
// Production binds portal-search-engine-production (plan 0056) and staging portal-search-engine-staging (plan 0055); the default (local development) keeps portal-search-engine.
// The Welcome PDF Worker follows the same names: welcome-pdf-generator, welcome-pdf-generator-staging, welcome-pdf-generator-production.
for (const [env, engine, welcome] of [[undefined, "portal-search-engine", "welcome-pdf-generator"], ["staging", "portal-search-engine-staging", "welcome-pdf-generator-staging"], ["production", "portal-search-engine-production", "welcome-pdf-generator-production"]] as const) {
  test(`the ${env ?? "default"} environment binds the search engine Worker as SEARCH_ENGINE and the Welcome PDF Worker as WELCOME_PDF`, () => {
    const config = unstable_readConfig({ config: "wrangler.jsonc", env });
    assert.deepEqual(config.services?.map(({ binding, service }) => ({ binding, service })), [{ binding: "SEARCH_ENGINE", service: engine }, { binding: "WELCOME_PDF", service: welcome }]);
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
    (c: (typeof configs)[number]) => c.name,
  ]) assert.equal(new Set(configs.map(pick)).size, 3, String(pick));
});

test("APP_ENV says which environment each block is (shown by /api/health and Settings > About); settings and URLs come from the encrypted env files, not from variables", () => {
  const vars = (env?: string) => unstable_readConfig({ config: "wrangler.jsonc", env }).vars;
  assert.equal(vars().APP_ENV, "local");
  assert.deepEqual(vars("staging"), { APP_ENV: "staging" });
  assert.deepEqual(vars("production"), { APP_ENV: "production" });
});
