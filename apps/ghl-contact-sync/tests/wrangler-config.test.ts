import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { unstable_readConfig } from "wrangler";

/*
 * Plan 0083 (decisions 10 and 12): ghl-contact-sync is a private cron Worker whose only job is to call the portal of its own environment through the
 * service binding PORTAL. The portal names are checked against the portal's own config, so a renamed portal fails here.
 */
const config = (env?: string) => unstable_readConfig({ config: "wrangler.jsonc", env });
const portal = (env?: string) => unstable_readConfig({ config: resolve("../portal/wrangler.jsonc"), env });
type Service = { binding: string; service: string };
const ENVIRONMENTS = [[undefined, "ghl-contact-sync", "portal", []], ["staging", "ghl-contact-sync-staging", "portal-staging", []], ["production", "ghl-contact-sync-production", "portal-production", ["7,22,37,52 * * * *", "*/15 * * * *"]]] as const;

for (const [env, name, portalName, crons] of ENVIRONMENTS) {
  test(`the ${env ?? "default"} environment is ${name}, binds ${portalName} as PORTAL, runs on [${crons.join(", ")}] and has no public address, route, preview URL or variable`, () => {
    const c = config(env);
    assert.equal(c.name, name);
    assert.deepEqual(c.services?.map(({ binding, service }: Service) => ({ binding, service })), [{ binding: "PORTAL", service: portalName }]);
    assert.equal(portal(env).name, portalName, "exactly the portal Worker of the same environment");
    assert.deepEqual(c.triggers.crons, [...crons]);
    assert.equal(c.workers_dev, false); assert.equal(c.preview_urls, false);
    assert.deepEqual(c.routes ?? [], []);
    assert.equal(c.observability?.enabled, true);
    assert.deepEqual(Object.keys(c.vars ?? {}), [], "SYNC_CRON_SECRET comes from the encrypted .env.<environment>, never a plain variable");
    assert.deepEqual(c.d1_databases ?? [], [], "no database: the sync writes through the portal");
    assert.equal(c.main && resolve(c.main), resolve("src/index.ts"));
  });
}

test("no environment shares a Worker name or a portal with another", () => {
  const configs = ENVIRONMENTS.map(([env]) => config(env));
  assert.equal(new Set(configs.map(c => c.name)).size, 3);
  assert.equal(new Set(configs.map(c => c.services?.[0].service)).size, 3);
});
