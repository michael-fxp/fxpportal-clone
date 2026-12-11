import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { set } from "@dotenvx/dotenvx";
import { PrivateKey } from "eciesjs";
import { dotenvxWrite, setSigningKey } from "../scripts/set-signing-key";
import { openValue } from "../src/env";
import { parseEnvFile } from "../src/env-file";

/* Issue #527: the script that sets CHAT_SIGNING_KEY in both apps. Run on temporary app folders only, never on the committed files (that would rotate the live key). */
const tsx = resolve("node_modules/.bin/tsx");
const run = (portal: string, chat: string, ...args: string[]) => spawnSync(tsx, ["scripts/set-signing-key.ts", "--env", "production", "--portal", portal, "--chat", chat, ...args], { encoding: "utf8" });
const fileOf = (dir: string) => parseEnvFile(readFileSync(join(dir, ".env.production"), "utf8"));
const keyOf = (dir: string) => /^DOTENV_PRIVATE_KEY_PRODUCTION=["']?([0-9a-f]+)/m.exec(readFileSync(join(dir, ".env.keys"), "utf8"))![1];
const plainOf = (dir: string) => openValue(fileOf(dir).CHAT_SIGNING_KEY, keyOf(dir));

async function folders() {
  const root = mkdtempSync(join(tmpdir(), "set-signing-key-")), portal = join(root, "portal"), chat = join(root, "chat");
  mkdirSync(portal); mkdirSync(chat);
  // The portal's file exists already, with its own key pair and another setting, as in the repo.
  const options: Parameters<typeof set>[2] & { quiet: true } = { path: join(portal, ".env.production"), envKeysFile: join(portal, ".env.keys"), quiet: true };
  await set("APP_URL", "https://portal.example.test", options);
  return { root, portal, chat };
}

test("sets one 64-character hex value, encrypted in both files under their own key pairs, and prints only the file names", async () => {
  const { root, portal, chat } = await folders();
  try {
    const portalPublic = fileOf(portal).DOTENV_PUBLIC_KEY_PRODUCTION;
    const result = run(portal, chat);
    assert.equal(result.status, 0, result.stderr);
    const value = plainOf(portal);
    assert.match(value, /^[0-9a-f]{64}$/);
    assert.equal(plainOf(chat), value, "the same value in both apps");
    for (const dir of [portal, chat]) assert.match(fileOf(dir).CHAT_SIGNING_KEY, /^encrypted:/);
    assert.equal(fileOf(portal).DOTENV_PUBLIC_KEY_PRODUCTION, portalPublic, "the portal keeps its key pair");
    assert.notEqual(fileOf(chat).DOTENV_PUBLIC_KEY_PRODUCTION, portalPublic, "portal-chat has its own key pair");
    assert.equal(openValue(fileOf(portal).APP_URL, keyOf(portal)), "https://portal.example.test", "other settings are kept");
    assert.match(result.stdout, /^CHAT_SIGNING_KEY set: \S+chat\/\.env\.production and \S+portal\/\.env\.production\n$/);
    for (const text of [result.stdout, result.stderr, readFileSync(join(portal, ".env.production"), "utf8"), readFileSync(join(chat, ".env.production"), "utf8")]) assert.equal(text.includes(value), false, "the plain value is never printed or stored in a committed file");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("refuses without --rotate when a key exists, and changes nothing; --rotate replaces it in both files", async () => {
  const { root, portal, chat } = await folders();
  try {
    assert.equal(run(portal, chat).status, 0);
    const first = plainOf(portal), files = [portal, chat].map(dir => readFileSync(join(dir, ".env.production"), "utf8"));
    const refused = run(portal, chat);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /already in .* Pass --rotate/);
    assert.deepEqual([portal, chat].map(dir => readFileSync(join(dir, ".env.production"), "utf8")), files, "nothing changed");

    const rotated = run(portal, chat, "--rotate");
    assert.equal(rotated.status, 0, rotated.stderr);
    assert.notEqual(plainOf(portal), first);
    assert.equal(plainOf(chat), plainOf(portal));
    assert.equal(`${rotated.stdout}${rotated.stderr}`.includes(plainOf(portal)), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("stops before writing when an existing file's private key is not here", async () => {
  const { root, portal, chat } = await folders();
  try {
    writeFileSync(join(portal, ".env.keys"), "# no key\n");
    const before = readFileSync(join(portal, ".env.production"), "utf8");
    const result = run(portal, chat);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /DOTENV_PRIVATE_KEY_PRODUCTION .* Nothing changed\./);
    assert.equal(readFileSync(join(portal, ".env.production"), "utf8"), before);
    assert.equal("CHAT_SIGNING_KEY" in fileOf(portal), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

/** Every file the script may touch, as text (null: absent). Equal snapshots mean nothing changed. */
const snapshot = (portal: string, chat: string) => [join(portal, ".env.production"), join(portal, ".env.keys"), join(chat, ".env.production"), join(chat, ".env.keys")].map(path => existsSync(path) ? readFileSync(path, "utf8") : null);
const options = (portal: string, chat: string, rotate = false) => ({ target: "production" as const, rotate, portalDir: portal, chatDir: chat });

test("never asks a question, even on a terminal: a new portal-chat key pair is made here and kept in the local .env.keys", async () => {
  const { root, portal, chat } = await folders();
  const stdin = Object.getOwnPropertyDescriptor(process.stdin, "isTTY"), stderr = Object.getOwnPropertyDescriptor(process.stderr, "isTTY");
  // dotenvx offers its key custody choice (Armor, a password manager, the keychain) only on a terminal: pretend to be one.
  Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
  Object.defineProperty(process.stderr, "isTTY", { value: true, configurable: true });
  try {
    writeFileSync(join(chat, ".env.keys"), "# .env.staging\nDOTENV_PRIVATE_KEY_STAGING=\"aa\"\n");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const prompted = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("waited for input: dotenvx prompted")), 10_000); });
    try { await Promise.race([setSigningKey(options(portal, chat)), prompted]); } finally { clearTimeout(timer); }
    assert.equal(plainOf(chat), plainOf(portal));
    const keys = readFileSync(join(chat, ".env.keys"), "utf8");
    assert.match(keys, /^DOTENV_PRIVATE_KEY_STAGING="aa"$/m, "the staging key line is kept");
    assert.equal(PrivateKey.fromHex(keyOf(chat)).publicKey.toHex(), fileOf(chat).DOTENV_PUBLIC_KEY_PRODUCTION, "the local private key matches the new header");
  } finally {
    for (const [stream, descriptor] of [[process.stdin, stdin], [process.stderr, stderr]] as const) {
      if (descriptor) Object.defineProperty(stream, "isTTY", descriptor); else delete (stream as { isTTY?: boolean }).isTTY;
    }
    rmSync(root, { recursive: true, force: true });
  }
});

test("checks both apps before writing: a wrong private key, a missing header, a missing portal file or a read-only folder stops with nothing changed", async () => {
  const cases: [string, (portal: string, chat: string) => void, RegExp][] = [
    ["wrong private key", portal => writeFileSync(join(portal, ".env.keys"), `DOTENV_PRIVATE_KEY_PRODUCTION="${Buffer.from(new PrivateKey().secret).toString("hex")}"\n`), /does not match the public key .* wrong private key\. Nothing changed\./],
    ["no header", portal => writeFileSync(join(portal, ".env.production"), readFileSync(join(portal, ".env.production"), "utf8").replace(/^DOTENV_PUBLIC_KEY_PRODUCTION=.*$/m, "")), /has no DOTENV_PUBLIC_KEY_PRODUCTION header\. Nothing changed\./],
    ["no portal file", portal => rmSync(join(portal, ".env.production")), /the portal's file must exist\. Nothing changed\./],
    ["read-only chat folder", (_portal, chat) => chmodSync(chat, 0o500), /is missing or not writable\. Nothing changed\./],
  ];
  for (const [name, breakIt, message] of cases) {
    const { root, portal, chat } = await folders();
    try {
      breakIt(portal, chat);
      const before = snapshot(portal, chat);
      const result = run(portal, chat);
      assert.equal(result.status, 1, name);
      assert.match(result.stderr, message, name);
      assert.deepEqual(snapshot(portal, chat), before, `${name}: nothing changed`);
    } finally { chmodSync(chat, 0o700); rmSync(root, { recursive: true, force: true }); }
  }
});

test("a failure after the first write puts every file back, so the two files never hold different values", async () => {
  const { root, portal, chat } = await folders();
  try {
    const failPortal = async (app: Parameters<typeof dotenvxWrite>[0], value: string) => { if (app.name === "portal") throw new Error("disk full"); await dotenvxWrite(app, value); };
    // New portal-chat file: the half-done run is removed, the portal file is untouched.
    const fresh = snapshot(portal, chat);
    await assert.rejects(setSigningKey(options(portal, chat), failPortal), /disk full Every file was put back as it was\. Nothing changed\./);
    assert.deepEqual(snapshot(portal, chat), fresh);

    // Rotation: both files keep the old, equal value.
    await setSigningKey(options(portal, chat));
    const old = plainOf(portal), afterFirst = snapshot(portal, chat);
    await assert.rejects(setSigningKey(options(portal, chat, true), failPortal), /Nothing changed/);
    assert.deepEqual(snapshot(portal, chat), afterFirst);
    assert.equal(plainOf(chat), old);
    assert.equal(plainOf(portal), old);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
