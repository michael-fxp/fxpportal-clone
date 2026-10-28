/**
 * Uploads the dotenvx private key to Cloudflare as the Worker secret DOTENV_PRIVATE_KEY. It is the only secret
 * kept outside the repo; every other setting is encrypted in the committed .env.
 *
 *   pnpm secrets:upload                      key DOTENV_PRIVATE_KEY from .env.keys, for the Worker portal-search-engine (local development setup)
 *   pnpm secrets:upload --env production     the same key for the Worker portal-search-engine-production (key DOTENV_PRIVATE_KEY_PRODUCTION if present)
 *
 * The key is piped to wrangler on stdin and never printed. Run it yourself; it changes the live Worker.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const index = process.argv.indexOf("--env"), target = index > -1 ? process.argv[index + 1] : undefined;
if (index > -1 && !target) throw new Error("--env needs a name, for example --env production.");
const keys = readFileSync(resolve(process.cwd(), ".env.keys"), "utf8");
const find = (name: string) => new RegExp(`^${name}=["']?([0-9a-f]+)["']?\\s*$`, "m").exec(keys)?.[1];
const key = (target && find(`DOTENV_PRIVATE_KEY_${target.toUpperCase()}`)) || find("DOTENV_PRIVATE_KEY");
if (!key) throw new Error("DOTENV_PRIVATE_KEY was not found in .env.keys. Run `pnpm env:encrypt` first.");
execFileSync(resolve(process.cwd(), "node_modules/.bin/wrangler"), ["secret", "put", "DOTENV_PRIVATE_KEY", ...(target ? ["--env", target] : [])], { input: key, stdio: ["pipe", "inherit", "inherit"] });
console.log("DOTENV_PRIVATE_KEY uploaded.");
