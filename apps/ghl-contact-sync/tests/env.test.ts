import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrivateKey, encrypt } from "eciesjs";
import { openValue, setting } from "../src/env";
import { envFile, parseEnvFile, plaintextSettings } from "../src/env-file";
import type { PortalFetcher } from "../src/tick";

/* SYNC_CRON_SECRET from the embedded, dotenvx-encrypted .env.<environment>, opened with DOTENV_PRIVATE_KEY (as in portal-search-engine). */
const seal = (key: PrivateKey, secret: string) => `encrypted:${Buffer.from(encrypt(key.publicKey.toHex(), Buffer.from(secret))).toString("base64")}`;
async function withProcessEnv<T>(values: Record<string, string | undefined>, run: () => T | Promise<T>): Promise<T> {
  const before = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  try { return await run(); } finally { for (const [key, value] of Object.entries(before)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
}
function fakePortal() {
  const requests: Request[] = [];
  const portal: PortalFetcher = { fetch: async (request: Request) => { requests.push(request); return Response.json({ status: "done" }); } };
  return { portal: portal as unknown as Fetcher, requests };
}
const controller = (noRetries: number[]) => ({ cron: "30 18 * * *", scheduledTime: 0, noRetry: () => { noRetries.push(1); } }) as ScheduledController;
async function silently<T>(run: () => Promise<T>) { const original = console.log; console.log = () => {}; try { return await run(); } finally { console.log = original; } }

test("a value encrypted with a test key opens with that key only; plain values pass through", () => {
  const key = new PrivateKey();
  assert.equal(openValue(seal(key, "cron-secret-1"), key.toHex()), "cron-secret-1");
  assert.equal(openValue("plain", undefined), "plain");
  assert.throws(() => openValue(seal(key, "x"), undefined), /DOTENV_PRIVATE_KEY/);
  assert.throws(() => openValue(seal(key, "x"), new PrivateKey().toHex()));
});

test("a plain binding wins over process.env and the embedded file; a blank one does not count", async () => {
  await withProcessEnv({ ENCRYPTED_ENV: JSON.stringify({ A: "embedded", B: "embedded" }), B: "process", A: undefined }, () => {
    assert.equal(setting({ A: "binding" }, "A"), "binding");
    assert.equal(setting({ A: " " }, "A"), "embedded");
    assert.equal(setting({}, "B"), "process");
    assert.equal(setting({}, "MISSING"), undefined);
  });
});

test("scheduled() sends the embedded secret, opened with DOTENV_PRIVATE_KEY, in x-fxp-cron", async () => {
  const key = new PrivateKey(), { default: worker } = await import("../src/index");
  await withProcessEnv({ ENCRYPTED_ENV: JSON.stringify({ SYNC_CRON_SECRET: seal(key, "embedded-secret") }), SYNC_CRON_SECRET: undefined, DOTENV_PRIVATE_KEY: undefined }, async () => {
    const { portal, requests } = fakePortal(), retries: number[] = [];
    await silently(() => worker.scheduled(controller(retries), { PORTAL: portal, DOTENV_PRIVATE_KEY: key.toHex() }));
    assert.equal(requests.length, 1);
    assert.equal(requests[0].headers.get("x-fxp-cron"), "embedded-secret");
    assert.equal(retries.length, 0);
  });
});

test("no secret, or no key to open it, means nothing is sent and the run fails without a retry", async () => {
  const key = new PrivateKey(), { default: worker } = await import("../src/index");
  const cases: [string | undefined, string | undefined, RegExp][] = [[undefined, undefined, /SYNC_CRON_SECRET/], [seal(key, "closed-1"), undefined, /DOTENV_PRIVATE_KEY/], [seal(key, "closed-2"), new PrivateKey().toHex(), /./]];
  for (const [embedded, privateKey, error] of cases) {
    await withProcessEnv({ ENCRYPTED_ENV: embedded ? JSON.stringify({ SYNC_CRON_SECRET: embedded }) : undefined, SYNC_CRON_SECRET: undefined, DOTENV_PRIVATE_KEY: undefined }, async () => {
      const { portal, requests } = fakePortal(), retries: number[] = [];
      await assert.rejects(silently(() => worker.scheduled(controller(retries), { PORTAL: portal, ...(privateKey ? { DOTENV_PRIVATE_KEY: privateKey } : {}) })), error);
      assert.equal(requests.length, 0, "nothing is sent");
      assert.equal(retries.length, 1);
    });
  }
});

for (const target of ["production", "staging"] as const) {
  test(`the committed .env.${target} holds ciphertext only: the public key and an encrypted SYNC_CRON_SECRET`, () => {
    const file = parseEnvFile(readFileSync(resolve(envFile(target)), "utf8"));
    assert.deepEqual(plaintextSettings(file), []);
    const { [`DOTENV_PUBLIC_KEY_${target.toUpperCase()}`]: publicKey, ...values } = file;
    assert.match(publicKey, /^[0-9a-f]{66}$/);
    assert.deepEqual(Object.keys(values), ["SYNC_CRON_SECRET"]);
    assert.ok(values.SYNC_CRON_SECRET.startsWith("encrypted:"));
  });
}
