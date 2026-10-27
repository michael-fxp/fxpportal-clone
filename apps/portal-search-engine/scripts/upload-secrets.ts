/**
 * Uploads the dotenvx private key to Cloudflare as the Worker secret DOTENV_PRIVATE_KEY. It is the only secret
 * kept outside the repo; every other setting is encrypted in the committed .env.
 *
 *   pnpm secrets:upload     key DOTENV_PRIVATE_KEY from .env.keys, for the Worker portal-search-engine
 *
 * The key is piped to wrangler on stdin and never printed. Run it yourself; it changes the live Worker.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const keys = readFileSync(resolve(process.cwd(), ".env.keys"), "utf8");
const key = new RegExp("^DOTENV_PRIVATE_KEY=[\"']?([0-9a-f]+)[\"']?\\s*$", "m").exec(keys)?.[1];
if (!key) throw new Error("DOTENV_PRIVATE_KEY was not found in .env.keys. Run `pnpm env:encrypt` first.");
execFileSync(resolve(process.cwd(), "node_modules/.bin/wrangler"), ["secret", "put", "DOTENV_PRIVATE_KEY"], { input: key, stdio: ["pipe", "inherit", "inherit"] });
console.log("DOTENV_PRIVATE_KEY uploaded.");
