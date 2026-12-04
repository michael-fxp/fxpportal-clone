import assert from "node:assert/strict";
import test from "node:test";
import { unstable_readConfig } from "wrangler";

/* Issue #375: portal-chat is private in every environment, has the ChatRoom Durable Object on the SQLite backend (Workers Free plan) and says which environment it is. */
for (const [env, name, appEnv] of [[undefined, "portal-chat-local", "local"], ["staging", "portal-chat-staging", "staging"], ["production", "portal-chat-production", "production"]] as const) {
  test(`the ${env ?? "default"} environment: private, ROOMS bound to ChatRoom, APP_ENV ${appEnv}`, () => {
    const config = unstable_readConfig({ config: "wrangler.jsonc", env });
    assert.equal(config.name, name);
    assert.equal(config.workers_dev, false);
    assert.equal(config.preview_urls, false);
    assert.deepEqual(config.routes ?? [], []);
    assert.deepEqual(config.observability, { enabled: true });
    assert.deepEqual(config.compatibility_flags, ["nodejs_compat"]);
    assert.deepEqual(config.durable_objects.bindings.map((binding: { name: string; class_name: string }) => ({ name: binding.name, class_name: binding.class_name })), [{ name: "ROOMS", class_name: "ChatRoom" }]);
    assert.deepEqual(config.migrations, [{ tag: "v1", new_sqlite_classes: ["ChatRoom"] }], "the SQLite backend, which the Free plan includes");
    assert.equal(config.vars.APP_ENV, appEnv);
    assert.deepEqual(config.d1_databases, [], "no database: the room stores nothing");
  });
}
