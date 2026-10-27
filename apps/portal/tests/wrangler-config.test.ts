import assert from "node:assert/strict";
import test from "node:test";
import { unstable_readConfig } from "wrangler";

// Service bindings are not inherited by the env blocks, so each environment has to repeat the search engine binding (plan 0034).
for (const env of [undefined, "staging", "production"]) {
  test(`the ${env ?? "default"} environment binds the search engine Worker as SEARCH_ENGINE`, () => {
    const config = unstable_readConfig({ config: "wrangler.jsonc", env });
    assert.deepEqual(config.services?.map(({ binding, service }) => ({ binding, service })), [{ binding: "SEARCH_ENGINE", service: "portal-search-engine" }]);
  });
}
