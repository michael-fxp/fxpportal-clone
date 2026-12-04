import assert from "node:assert/strict";
import test from "node:test";
import { PrivateKey, encrypt } from "eciesjs";
import { chatSigningKey, setting } from "../src/env";
import { DEV_SIGNING_KEY } from "../src/signing";
import type { Env } from "../src/types";

/* Issue #375: the signing key comes from the Worker's settings (encrypted values opened with DOTENV_PRIVATE_KEY); the development key only on a local run. */
const seal = (key: PrivateKey, secret: string) => `encrypted:${Buffer.from(encrypt(key.publicKey.toHex(), Buffer.from(secret))).toString("base64")}`;
const env = (values: Record<string, string>) => ({ ROOMS: undefined, ...values }) as unknown as Env;

test("an encrypted CHAT_SIGNING_KEY opens with the private key", () => {
  const key = new PrivateKey();
  assert.equal(setting(env({ CHAT_SIGNING_KEY: seal(key, "s3cret"), DOTENV_PRIVATE_KEY: key.toHex() }), "CHAT_SIGNING_KEY"), "s3cret");
  assert.equal(chatSigningKey(env({ CHAT_SIGNING_KEY: seal(key, "s3cret"), DOTENV_PRIVATE_KEY: key.toHex(), APP_ENV: "staging" })), "s3cret");
});

test("without a key: the development key locally, nothing on staging or production; an unreadable key refuses", () => {
  assert.equal(chatSigningKey(env({})), DEV_SIGNING_KEY);
  assert.equal(chatSigningKey(env({ APP_ENV: "local" })), DEV_SIGNING_KEY);
  assert.equal(chatSigningKey(env({ APP_ENV: "staging" })), undefined);
  assert.equal(chatSigningKey(env({ APP_ENV: "production" })), undefined);
  const errors = console.error;
  console.error = () => undefined;
  try { assert.equal(chatSigningKey(env({ APP_ENV: "staging", CHAT_SIGNING_KEY: seal(new PrivateKey(), "x"), DOTENV_PRIVATE_KEY: new PrivateKey().toHex() })), undefined, "wrong private key"); }
  finally { console.error = errors; }
});
