import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { unstable_readConfig } from "wrangler";

/*
 * Plan 0067 (changed at gate 2): welcome-pdf is a private Worker (the portal's service binding is its only caller) that writes into the portal's OWN bucket, the one it binds as PORTAL_FILES,
 * under the prefix welcome/ only. That bucket holds payment receipts and stays private: nothing here may give it a public address. The names are checked against the portal's own config.
 */
const config = (env?: string) => unstable_readConfig({ config: "wrangler.jsonc", env });
const portal = (env?: string) => unstable_readConfig({ config: resolve("../portal/wrangler.jsonc"), env });
const ENVIRONMENTS = [[undefined, "welcome-pdf-generator", "portal-files"], ["staging", "welcome-pdf-generator-staging", "portal-files-staging"], ["production", "welcome-pdf-generator-production", "portal-files-production"]] as const;
type Bucket = { binding: string; bucket_name?: string };

for (const [env, name, bucketName] of ENVIRONMENTS) {
  test(`the ${env ?? "default"} environment is ${name}, binds the portal's bucket ${bucketName} as WELCOME_FILES (the same as its PORTAL_FILES) and has no public address, route, preview URL or variable`, () => {
    const c = config(env);
    assert.equal(c.name, name);
    assert.deepEqual(c.r2_buckets?.map(({ binding, bucket_name }: Bucket) => ({ binding, bucket_name })), [{ binding: "WELCOME_FILES", bucket_name: bucketName }]);
    assert.equal(portal(env).r2_buckets?.find((bucket: Bucket) => bucket.binding === "PORTAL_FILES")?.bucket_name, bucketName, "exactly the bucket the portal reads from");
    assert.equal(c.workers_dev, false); assert.equal(c.preview_urls, false);
    assert.deepEqual(c.routes ?? [], []);
    assert.equal(c.observability?.enabled, true);
    assert.deepEqual(Object.keys(c.vars ?? {}), [], "no PUBLIC_BASE_URL or any other variable: the link is the portal's address plus /welcome/<id>.pdf");
  });
}

test("no environment shares a Worker name or a bucket with another, and there is no separate welcome bucket", () => {
  const configs = ENVIRONMENTS.map(([env]) => config(env));
  assert.equal(new Set(configs.map(c => c.name)).size, 3);
  assert.equal(new Set(configs.map(c => c.r2_buckets[0].bucket_name)).size, 3);
  for (const c of configs) assert.doesNotMatch(c.r2_buckets[0].bucket_name, /welcome/);
});
