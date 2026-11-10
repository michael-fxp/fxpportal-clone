/**
 * Runs wrangler for this Worker with the committed .env.<target> embedded, the same wrapper as apps/portal-search-engine/scripts/wrangler.ts (plan 0055: one file per environment).
 *
 *   pnpm run deploy --env staging      wrangler deploy --env staging, with .env.staging as the define process.env.ENCRYPTED_ENV (ciphertext only, see src/env.ts)
 *   pnpm run deploy --env production   the same for production and .env.production
 *   pnpm dev                           wrangler dev --test-scheduled with .env.production, and its private key (DOTENV_PRIVATE_KEY_PRODUCTION in .env.keys)
 *                                      passed to the local Worker as DOTENV_PRIVATE_KEY; `pnpm dev --env staging` does the same for staging
 *
 * The file for the target must exist and hold ciphertext only; nothing falls back to another file, and a deploy without --env stops.
 * Nothing is printed except wrangler's own output; the private key goes to the child through its environment, never the command line.
 * wrangler dev only hands process variables to the Worker when CLOUDFLARE_INCLUDE_PROCESS_ENV is set, and then hands over all of them, so the child gets
 * a short list of what wrangler needs rather than the whole shell. Extra options pass through (for example --port 8799 or --var GHL_API_BASE:http://127.0.0.1:4599).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { envFile, parseEnvFile, plaintextSettings, requireTarget, takeEnv } from "../src/env-file";

const mode = process.argv[2];
if (mode !== "deploy" && mode !== "dev") throw new Error("Usage: tsx scripts/wrangler.ts deploy|dev --env production|staging [wrangler options]");
const { target: named, rest: extra } = takeEnv(process.argv.slice(3));
// A local run defaults to production's settings, as the plain .env did; a deploy has to name its environment.
const target = mode === "dev" && named === undefined ? "production" : requireTarget(named, mode);
const file = envFile(target);
if (!existsSync(file)) throw new Error(`${file} is missing, so there are no settings to embed. Restore it from git; nothing falls back to another file.`);
const embedded = parseEnvFile(readFileSync(file, "utf8"));
const plain = plaintextSettings(embedded);
if (plain.length) throw new Error(`${file} has values that are not encrypted (${plain.join(", ")}). Run \`dotenvx encrypt -f ${file}\` first; this script embeds the file in the Worker.`);
const wrangler = resolve(process.cwd(), "node_modules/.bin/wrangler");
let args: string[], env: NodeJS.ProcessEnv = process.env;

if (mode === "deploy") {
  // A define is a JavaScript expression, so the JSON text goes in as a string literal; wrangler splits the pair at the first colon only.
  args = ["deploy", "--env", target, "--define", `process.env.ENCRYPTED_ENV:${JSON.stringify(JSON.stringify(embedded))}`];
} else {
  const keys = existsSync(".env.keys") ? readFileSync(".env.keys", "utf8") : "";
  const key = new RegExp(`^DOTENV_PRIVATE_KEY_${target.toUpperCase()}=["']?([0-9a-f]+)["']?\\s*$`, "m").exec(keys)?.[1];
  args = ["dev", "--env", target, "--test-scheduled", "--define", `process.env.ENCRYPTED_ENV:${JSON.stringify(JSON.stringify(embedded))}`];
  const needed = Object.entries(process.env).filter(([name]) => /^(PATH|HOME|USER|SHELL|TERM|LANG|LC_\w+|TMPDIR|TZ|NODE_\w+|SSL_CERT_\w+|(HTTPS?|NO|ALL)_PROXY|CLOUDFLARE_\w+|WRANGLER_\w+|XDG_\w+)$/i.test(name));
  env = { ...Object.fromEntries(needed), ...(key ? { DOTENV_PRIVATE_KEY: key } : {}), CLOUDFLARE_INCLUDE_PROCESS_ENV: "true" };
}

const result = spawnSync(wrangler, [...args, ...extra], { stdio: "inherit", env });
process.exit(result.status ?? 1);
