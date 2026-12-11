/**
 * Issue #527: sets CHAT_SIGNING_KEY for one environment in both apps, so that nobody ever sees it.
 *
 *   pnpm signing-key:set --env production            refuses when either file already holds the key
 *   pnpm signing-key:set --env production --rotate   replaces it (only when it leaked: there is no rotation schedule)
 *
 * The value is 32 random bytes from node:crypto as hex. It stays in this process: dotenvx encrypts it in process into apps/portal-chat/.env.<env> and then
 * apps/portal/.env.<env>, each under its own key pair. Both files are then decrypted with their local private keys and compared. Only "set" and the two
 * file names are printed; the value never reaches a command line, a log or stdout.
 *
 * Nothing leaves the machine and nothing asks a question: a missing portal-chat key pair is made here and kept in the local .env.keys, so dotenvx never
 * offers its key custody choice (Dotenvx Armor, a password manager or the OS keychain), and every external store is switched off as well.
 * Everything is checked before the first write (folders writable, public-key header present, the local private key matches it). A failure after the
 * first write puts every touched file back, so the two files never hold different values.
 *
 * After it: deploy portal-chat (a new key pair also needs `pnpm secrets:upload --env <env>`), then release the portal.
 * `--portal <dir>` and `--chat <dir>` point at other app folders (the tests use temporary ones).
 */
import { randomBytes } from "node:crypto";
import { accessSync, constants, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { set } from "@dotenvx/dotenvx";
import { PrivateKey } from "eciesjs";
import { openValue } from "../src/env";
import { envFile, parseEnvFile, requireTarget, takeEnv } from "../src/env-file";
import type { EnvTarget } from "../src/env-file";

const KEY = "CHAT_SIGNING_KEY";

export type App = { name: "portal" | "portal-chat"; dir: string; file: string; keys: string };
export type SetSigningKeyOptions = { target: EnvTarget; rotate: boolean; portalDir: string; chatDir: string };
/** Writes the value into one app's file. The default is dotenvx in process, with no external key store and no prompt. */
export type WriteKey = (app: App, value: string) => Promise<void>;

/** A failure with the recovery step in its message. */
export class SigningKeyError extends Error {}

const shown = (path: string) => relative(process.cwd(), path) || path;
const readOrNull = (path: string) => existsSync(path) ? readFileSync(path, "utf8") : null;
const privateKeyIn = (keysText: string | null, keyName: string) => keysText ? new RegExp(`^${keyName}=["']?([0-9a-f]+)["']?\\s*$`, "m").exec(keysText)?.[1] : undefined;
const publicKeyOf = (secret: string) => PrivateKey.fromHex(secret).publicKey;
const writable = (path: string) => { try { accessSync(path, constants.W_OK); return true; } catch { return false; } };

export const dotenvxWrite: WriteKey = async (app, value) => {
  // quiet: dotenvx's logger reads it at run time, though its SetOptions type omits it. The no* options keep every key store local.
  const options: Parameters<typeof set>[2] & { quiet: true } = { path: app.file, envKeysFile: app.keys, quiet: true, noArmor: true, noNative: true, no1Password: true, noBitwarden: true };
  const result = await set(KEY, value, options);
  if (result.processedEnvs.some(processed => processed.error)) throw new Error(`dotenvx could not write ${shown(app.file)}.`);
};

const HEADER = (target: EnvTarget, publicKey: string) => `#/-------------------[DOTENV_PUBLIC_KEY]--------------------/
#/            public-key encryption for .env files          /
#/       [how it works](https://dotenvx.com/encryption)     /
#/----------------------------------------------------------/
DOTENV_PUBLIC_KEY_${target.toUpperCase()}="${publicKey}"

# .env.${target}
`;
const KEYS_HEADER = `#/------------------!DOTENV_PRIVATE_KEYS!-------------------/
#/ private decryption keys. DO NOT commit to source control /
#/     [how it works](https://dotenvx.com/encryption)       /
#/----------------------------------------------------------/
`;

/**
 * Checks both apps before anything is written. Returns the portal-chat key pair to create when its file is new (the portal's file must exist).
 * Every problem is a SigningKeyError that says nothing was changed.
 */
function validate(apps: App[], options: SetSigningKeyOptions): { create?: { publicKey: string; secret: string } } {
  const { target, rotate } = options, keyName = `DOTENV_PRIVATE_KEY_${target.toUpperCase()}`, headerName = `DOTENV_PUBLIC_KEY_${target.toUpperCase()}`;
  const stop = (why: string) => new SigningKeyError(`${why} Nothing changed.`);
  let create: { publicKey: string; secret: string } | undefined;
  const present = apps.filter(app => { const text = readOrNull(app.file); return text !== null && KEY in parseEnvFile(text); });
  if (present.length && !rotate) throw stop(`${KEY} is already in ${present.map(app => shown(app.file)).join(" and ")}. Pass --rotate to replace it (only when it leaked).`);
  for (const app of apps) {
    if (!existsSync(app.dir) || !writable(app.dir)) throw stop(`The folder ${shown(app.dir)} is missing or not writable.`);
    const text = readOrNull(app.file), secret = privateKeyIn(readOrNull(app.keys), keyName);
    if (text === null) {
      if (app.name === "portal") throw stop(`${shown(app.file)} is missing: the portal's file must exist.`);
      if (secret) throw stop(`${shown(app.keys)} already has ${keyName} but ${shown(app.file)} is missing. Restore the file, or remove that key line, then rerun.`);
      if (existsSync(app.keys) && !writable(app.keys)) throw stop(`${shown(app.keys)} is not writable.`);
      const key = new PrivateKey();
      create = { secret: Buffer.from(key.secret).toString("hex"), publicKey: key.publicKey.toHex() };
      continue;
    }
    if (!writable(app.file)) throw stop(`${shown(app.file)} is not writable.`);
    const header = parseEnvFile(text)[headerName]?.toLowerCase();
    if (!header) throw stop(`${shown(app.file)} has no ${headerName} header.`);
    if (!secret) throw stop(`${keyName} for ${shown(app.file)} is not in ${shown(app.keys)}.`);
    let matches = false;
    try { const publicKey = publicKeyOf(secret); matches = [publicKey.toHex(true), publicKey.toHex(false)].includes(header); } catch { /* not a key */ }
    if (!matches) throw stop(`${keyName} in ${shown(app.keys)} does not match the public key in ${shown(app.file)}: it is the wrong private key.`);
  }
  return { create };
}

/** Sets the key in portal-chat first, then the portal, and checks both. Any failure after the first write restores every file it touched. Answers the two file paths. */
export async function setSigningKey(options: SetSigningKeyOptions, write: WriteKey = dotenvxWrite): Promise<string[]> {
  const file = envFile(options.target), keyName = `DOTENV_PRIVATE_KEY_${options.target.toUpperCase()}`;
  const at = (name: App["name"], dir: string): App => ({ name, dir: resolve(dir), file: resolve(dir, file), keys: resolve(dir, ".env.keys") });
  const chat = at("portal-chat", options.chatDir), portal = at("portal", options.portalDir), apps = [chat, portal];
  const { create } = validate(apps, options);

  const touched = [chat.file, chat.keys, portal.file, portal.keys];
  const before = new Map(touched.map(path => [path, readOrNull(path)]));
  const restore = () => {
    const failed: string[] = [];
    for (const [path, text] of before) {
      try { if (text === null) rmSync(path, { force: true }); else if (readOrNull(path) !== text) writeFileSync(path, text); } catch { failed.push(path); }
    }
    return failed;
  };

  try {
    if (create) {
      writeFileSync(chat.file, HEADER(options.target, create.publicKey));
      const keys = before.get(chat.keys) ?? KEYS_HEADER;
      writeFileSync(chat.keys, `${keys}${keys.endsWith("\n") ? "" : "\n"}\n# .env.${options.target}\n${keyName}="${create.secret}"\n`, { mode: 0o600 });
    }
    const value = randomBytes(32).toString("hex");
    for (const app of apps) await write(app, value);
    for (const app of apps) {
      const raw = parseEnvFile(readFileSync(app.file, "utf8"))[KEY], secret = privateKeyIn(readOrNull(app.keys), keyName);
      if (!raw?.startsWith("encrypted:") || !secret) throw new Error(`${shown(app.file)} has no encrypted ${KEY} that its private key opens.`);
      if (openValue(raw, secret) !== value) throw new Error(`${shown(app.file)} does not decrypt to the value that was set.`);
    }
    return apps.map(app => app.file);
  } catch (error) {
    const why = error instanceof Error ? error.message : "The write failed.";
    const failed = restore();
    throw new SigningKeyError(failed.length
      ? `${why} Some files could not be put back: restore them with \`git restore ${[chat.file, portal.file].map(shown).join(" ")}\` (and check ${shown(chat.keys)}), then rerun.`
      : `${why} Every file was put back as it was. Nothing changed.`);
  }
}

function option(args: string[], name: string): { value?: string; rest: string[] } {
  const index = args.indexOf(name);
  if (index < 0) return { rest: args };
  const value = args[index + 1];
  if (!value || value.startsWith("-")) throw new SigningKeyError(`${name} needs a folder. Nothing changed.`);
  return { value, rest: [...args.slice(0, index), ...args.slice(index + 2)] };
}

async function main(argv: string[]) {
  const { target: named, rest: afterEnv } = takeEnv(argv);
  const target = requireTarget(named, "signing-key:set");
  const portal = option(afterEnv, "--portal"), chat = option(portal.rest, "--chat");
  const unknown = chat.rest.filter(arg => arg !== "--rotate");
  if (unknown.length) throw new SigningKeyError(`Unknown options: ${unknown.join(" ")}. Usage: signing-key:set --env production|staging [--rotate]. Nothing changed.`);
  const files = await setSigningKey({ target, rotate: chat.rest.includes("--rotate"), portalDir: portal.value ?? "../portal", chatDir: chat.value ?? "." });
  console.log(`${KEY} set: ${files.map(shown).join(" and ")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof SigningKeyError ? error.message : `${error instanceof Error ? error.message : "signing-key:set failed."} Nothing changed.`);
    process.exit(1);
  });
}
