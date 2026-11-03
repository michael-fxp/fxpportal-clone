import assert from "node:assert/strict";
import test from "node:test";
import { unstable_readConfig } from "wrangler";

/* Plan 0067: welcome-pdf is a private Worker (the portal's service binding is its only caller) with its own PUBLIC bucket per environment, never the portal's receipts bucket. */
const config = (env?: string) => unstable_readConfig({ config: "wrangler.jsonc", env });
const ENVIRONMENTS = [[undefined, "welcome-pdf", "portal-welcome-local"], ["staging", "welcome-pdf-staging", "portal-welcome-staging"], ["production", "welcome-pdf-production", "portal-welcome-production"]] as const;

for (const [env, name, bucketName] of ENVIRONMENTS) {
  test(`the ${env ?? "default"} environment is ${name}, writes to ${bucketName} and has no public address, route or preview URL`, () => {
    const c = config(env);
    assert.equal(c.name, name);
    assert.deepEqual(c.r2_buckets?.map(({ binding, bucket_name }: { binding: string; bucket_name?: string }) => ({ binding, bucket_name })), [{ binding: "WELCOME_FILES", bucket_name: bucketName }]);
    assert.equal(c.workers_dev, false); assert.equal(c.preview_urls, false);
    assert.deepEqual(c.routes ?? [], []);
    assert.equal(c.observability?.enabled, true);
    assert.equal(c.vars.PUBLIC_BASE_URL, "", "the owner sets the public address after turning public access on; empty means nothing is made");
  });
}

test("no environment shares a bucket or a name, and none writes to a receipts bucket (portal-files*)", () => {
  const configs = ENVIRONMENTS.map(([env]) => config(env));
  assert.equal(new Set(configs.map(c => c.name)).size, 3);
  assert.equal(new Set(configs.map(c => c.r2_buckets[0].bucket_name)).size, 3);
  for (const c of configs) assert.doesNotMatch(c.r2_buckets[0].bucket_name, /portal-files/);
});
