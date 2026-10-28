/**
 * Uploads the dotenvx private key of one environment to Cloudflare as the Worker secret DOTENV_PRIVATE_KEY. It is the only secret
 * kept outside the repo; every other setting is encrypted in the committed .env.production and .env.staging (plan 0055).
 *
 *   pnpm secrets:upload --env production   key DOTENV_PRIVATE_KEY_PRODUCTION from .env.keys, for the Worker portal-production
 *   pnpm secrets:upload --env staging      key DOTENV_PRIVATE_KEY_STAGING from .env.keys, for the Worker portal-staging (it has to be deployed once first)
 *
 * It needs --env, reads only that environment's key (never another one) and stops unless the key opens every value of .env.<env>, so a wrong key
 * cannot be uploaded. The key is piped to wrangler on stdin and never printed. Run it yourself; it changes the live Worker.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { decrypt } from "eciesjs";
import { parseEnvFile } from "../src/lib/env-file";
import { ENV_TARGETS, envFile } from "../src/lib/env-target";

const index = process.argv.indexOf("--env"), name = index > -1 ? process.argv[index + 1] : undefined;
const target = ENV_TARGETS.find(candidate => candidate === name);
if (!target) throw new Error(`secrets:upload needs --env ${ENV_TARGETS.join(" or --env ")}${name ? ` (got "${name}")` : ""}.`);
const file = envFile(target), keyName = `DOTENV_PRIVATE_KEY_${target.toUpperCase()}`;
if (!existsSync(file)) throw new Error(`${file} is missing; there is nothing for the key to open.`);
const keys = readFileSync(resolve(process.cwd(), ".env.keys"), "utf8");
const key = new RegExp(`^${keyName}=["']?([0-9a-f]+)["']?\\s*$`, "m").exec(keys)?.[1];
if (!key) throw new Error(`${keyName} was not found in .env.keys. Create the file's keys with \`dotenvx encrypt -f ${file}\`, or rename the old DOTENV_PRIVATE_KEY line to ${keyName}.`);
const values = Object.entries(parseEnvFile(readFileSync(file, "utf8"))).filter(([, value]) => value.startsWith("encrypted:"));
if (!values.length) throw new Error(`${file} has no encrypted values.`);
for (const [setting, value] of values) {
  try { decrypt(key, Buffer.from(value.slice("encrypted:".length), "base64")); }
  catch { throw new Error(`${keyName} does not open ${setting} in ${file}; nothing was uploaded.`); }
}
execFileSync(resolve(process.cwd(), "node_modules/.bin/wrangler"), ["secret", "put", "DOTENV_PRIVATE_KEY", "--env", target], { input: key, stdio: ["pipe", "inherit", "inherit"] });
console.log(`DOTENV_PRIVATE_KEY uploaded for ${target} (it opens all ${values.length} values of ${file}).`);
