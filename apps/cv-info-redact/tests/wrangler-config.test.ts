import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { unstable_readConfig } from "wrangler";
import { MAX_PDF_BYTES, REDACTOR_VERSION } from "../src/contract";

/* Plan 0113: cv-info-redact is private (the portal's service binding CV_REDACT is its only caller), stores nothing and has no bucket, database, KV, variable or secret. */
const config = (env?: string) => unstable_readConfig({ config: "wrangler.jsonc", env });
const portal = (env?: string) => unstable_readConfig({ config: resolve("../portal/wrangler.jsonc"), env });
const ENVIRONMENTS = [[undefined, "cv-info-redact"], ["staging", "cv-info-redact-staging"], ["production", "cv-info-redact-production"]] as const;

for (const [env, name] of ENVIRONMENTS) {
  test(`the ${env ?? "default"} environment is ${name}, is the portal's CV_REDACT, and has no public address, route, storage or variable`, () => {
    const c = config(env);
    assert.equal(c.name, name);
    assert.equal(portal(env).services?.find((s: { binding: string; service?: string }) => s.binding === "CV_REDACT")?.service, name);
    assert.equal(c.workers_dev, false); assert.equal(c.preview_urls, false);
    assert.deepEqual(c.routes ?? [], []);
    assert.equal(c.observability?.enabled, true);
    assert.ok((c.limits?.cpu_ms ?? 0) >= 10000, "Workers Paid CPU limit, at least 10 s");
    for (const key of ["r2_buckets", "d1_databases", "kv_namespaces", "services"] as const) assert.deepEqual((c as Record<string, unknown>)[key] ?? [], [], key);
    assert.deepEqual(c.queues?.producers ?? [], []); assert.deepEqual(c.queues?.consumers ?? [], []);
    assert.deepEqual(Object.keys(c.vars ?? {}), []);
  });
}

test("the portal uses the same redactor version and size limit as the Worker", async () => {
  const portalRedact = await readFile(resolve("../portal/src/lib/cv-redact.ts"), "utf8");
  assert.match(portalRedact, new RegExp(`export const REDACTOR_VERSION = ${REDACTOR_VERSION};`));
  const receipt = await readFile(resolve("../portal/src/lib/receipt.ts"), "utf8");
  assert.match(receipt, /export const MAX_RECEIPT_BYTES = 10 \* 1024 \* 1024;/);
  assert.equal(MAX_PDF_BYTES, 10 * 1024 * 1024);
});
