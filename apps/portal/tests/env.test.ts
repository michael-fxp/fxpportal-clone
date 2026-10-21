import assert from "node:assert/strict";
import test from "node:test";
import { encrypt, PrivateKey } from "eciesjs";
import { parseEnvFile } from "../src/lib/env-file";
import { openValue } from "../src/server/runtime-env";

test("dotenv files parse into key/value pairs", () => {
  assert.deepEqual(parseEnvFile('# comment\n\nA=1\nB="two words"\nexport C=\'3\'\nD=encrypted:abc==\nnot a pair\n'), { A: "1", B: "two words", C: "3", D: "encrypted:abc==" });
});

test("encrypted values open with the private key; plain values pass through", () => {
  const key = new PrivateKey(), secret = "ghl-token-123";
  const raw = `encrypted:${Buffer.from(encrypt(key.publicKey.toHex(), Buffer.from(secret))).toString("base64")}`;
  assert.equal(openValue(raw, key.toHex()), secret);
  assert.equal(openValue("plain", undefined), "plain");
  assert.throws(() => openValue(raw, undefined), /DOTENV_PRIVATE_KEY/);
  assert.throws(() => openValue(raw, new PrivateKey().toHex()));
});
