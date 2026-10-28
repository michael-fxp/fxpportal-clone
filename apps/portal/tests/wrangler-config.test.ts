import assert from "node:assert/strict";
import test from "node:test";
import { unstable_readConfig } from "wrangler";

// Service bindings are not inherited by the env blocks, so each environment has to repeat the search engine binding (plan 0034).
// Production binds portal-search-engine-production (plan 0056); the default (local development) and staging keep portal-search-engine until plan 0055.
for (const [env, service] of [[undefined, "portal-search-engine"], ["staging", "portal-search-engine"], ["production", "portal-search-engine-production"]] as const) {
  test(`the ${env ?? "default"} environment binds the search engine Worker as SEARCH_ENGINE`, () => {
    const config = unstable_readConfig({ config: "wrangler.jsonc", env });
    assert.deepEqual(config.services?.map(({ binding, service }) => ({ binding, service })), [{ binding: "SEARCH_ENGINE", service }]);
  });
}

test("production has its own D1 database and receipts bucket, apart from the default and staging", () => {
  const production = unstable_readConfig({ config: "wrangler.jsonc", env: "production" });
  assert.equal(production.name, "portal-production", "the Worker is not renamed");
  assert.deepEqual(production.d1_databases.map((database: { binding: string; database_name?: string }) => ({ binding: database.binding, database_name: database.database_name })), [{ binding: "DB", database_name: "portal-db-production" }]);
  assert.deepEqual(production.r2_buckets, [{ binding: "PORTAL_FILES", bucket_name: "portal-files-production" }]);
});
