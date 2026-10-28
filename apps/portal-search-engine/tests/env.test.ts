import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrivateKey, encrypt } from "eciesjs";
import { ConfigError, openValue, searchEngineToken, setting } from "../src/env";
import { envFile, parseEnvFile, plaintextSettings, requireTarget, takeEnv } from "../src/env-file";
import type { Env } from "../src/types";

const seal = (key: PrivateKey, secret: string) => `encrypted:${Buffer.from(encrypt(key.publicKey.toHex(), Buffer.from(secret))).toString("base64")}`;
const env = (values: Record<string, string>) => values as unknown as Env;
/** Runs with process.env settings changed, then restores them. */
async function withProcessEnv<T>(values: Record<string, string | undefined>, run: () => T | Promise<T>): Promise<T> {
  const before = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  try { return await run(); } finally { for (const [key, value] of Object.entries(before)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
}

test("dotenv files parse into key/value pairs", () => {
  assert.deepEqual(parseEnvFile('# comment\n\nA=1\nB="two words"\nexport C=\'3\'\nD=encrypted:abc==\nnot a pair\n'), { A: "1", B: "two words", C: "3", D: "encrypted:abc==" });
});

test("encrypted values open with the private key; plain values pass through", () => {
  const key = new PrivateKey();
  assert.equal(openValue(seal(key, "ghl-token-123"), key.toHex()), "ghl-token-123");
  assert.equal(openValue("plain", undefined), "plain");
  assert.throws(() => openValue(seal(key, "x"), undefined), /DOTENV_PRIVATE_KEY/);
  assert.throws(() => openValue(seal(key, "x"), new PrivateKey().toHex()));
});

test("a setting comes from the Worker binding first, then process.env, then the embedded .env", async () => {
  await withProcessEnv({ ENCRYPTED_ENV: JSON.stringify({ A: "from-embedded", B: "from-embedded", C: "from-embedded" }), B: "from-process", C: "from-process" }, () => {
    assert.equal(setting(env({ C: "from-binding" }), "C"), "from-binding");
    assert.equal(setting(env({}), "B"), "from-process");
    assert.equal(setting(env({}), "A"), "from-embedded");
    assert.equal(setting(env({}), "MISSING"), undefined);
    assert.equal(setting(env({ C: "   " }), "C"), "from-process", "a blank binding does not count");
  });
});

test("an encrypted embedded value is opened with DOTENV_PRIVATE_KEY from the Worker secret", async () => {
  const key = new PrivateKey();
  // Each case has its own ciphertext: an opened value is cached by its ciphertext.
  const embed = (secret: string) => ({ ENCRYPTED_ENV: JSON.stringify({ GHL_PRIVATE_TOKEN: seal(key, secret) }), DOTENV_PRIVATE_KEY: undefined });
  await withProcessEnv(embed("real-token"), () => assert.equal(setting(env({ DOTENV_PRIVATE_KEY: key.toHex() }), "GHL_PRIVATE_TOKEN"), "real-token"));
  await withProcessEnv(embed("closed-token"), () => assert.throws(() => setting(env({}), "GHL_PRIVATE_TOKEN"), /DOTENV_PRIVATE_KEY/, "without the key the value stays closed"));
  await withProcessEnv(embed("wrong-key-token"), () => assert.throws(() => setting(env({ DOTENV_PRIVATE_KEY: new PrivateKey().toHex() }), "GHL_PRIVATE_TOKEN"), "a wrong key does not open it either"));
});

test("the bearer token must be configured; without it the Worker refuses to serve", async () => {
  await withProcessEnv({ ENCRYPTED_ENV: undefined, SEARCH_ENGINE_TOKEN: undefined }, () => {
    assert.equal(searchEngineToken(env({ SEARCH_ENGINE_TOKEN: "t" })), "t");
    assert.throws(() => searchEngineToken(env({})), (error: unknown) => error instanceof ConfigError && error.event === "engine_not_configured");
  });
});

for (const target of ["production", "staging"] as const) {
  test(`the committed .env.${target} holds ciphertext only (AGENTS.md): every value but the public key is encrypted, and the five settings are there`, () => {
    const file = parseEnvFile(readFileSync(resolve(envFile(target)), "utf8"));
    assert.deepEqual(plaintextSettings(file), []);
    const { [`DOTENV_PUBLIC_KEY_${target.toUpperCase()}`]: publicKey, ...values } = file;
    assert.match(publicKey, /^[0-9a-f]{66}$/);
    assert.deepEqual(Object.keys(values).sort(), ["GHL_LOCATION_ID", "GHL_PAGE_LIMIT", "GHL_PRIVATE_TOKEN", "REQUIRED_CONTACT_TYPE", "SEARCH_ENGINE_TOKEN"]);
    for (const [name, value] of Object.entries(values)) assert.ok(value.startsWith("encrypted:"), `${name} is encrypted`);
  });
}

test("a plain .env is not read any more: the target decides the file, and a name that is not an environment stops", () => {
  assert.equal(envFile("staging"), ".env.staging");
  assert.equal(requireTarget("production", "deploy"), "production");
  assert.throws(() => requireTarget(undefined, "deploy"), /deploy needs --env production or --env staging/);
  assert.throws(() => requireTarget("preview", "deploy"), /got "preview"/);
  assert.deepEqual(takeEnv(["--env", "staging", "--port", "1"]), { target: "staging", rest: ["--port", "1"] });
  assert.deepEqual(takeEnv(["--env=production"]), { target: "production", rest: [] });
  assert.deepEqual(takeEnv(["--port", "1"]), { target: undefined, rest: ["--port", "1"] });
  assert.throws(() => takeEnv(["--env"]), /--env needs a name/);
  assert.throws(() => takeEnv(["--env", "--port"]), /--env needs a name/);
});
