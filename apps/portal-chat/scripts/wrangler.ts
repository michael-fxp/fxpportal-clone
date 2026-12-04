/**
 * Runs wrangler for the portal-chat Worker with the committed .env.<target> embedded, like apps/portal-search-engine/scripts/wrangler.ts (plan 0055: one file per environment).
 *
 *   pnpm run deploy --env staging      wrangler deploy --env staging, with .env.staging as the define process.env.ENCRYPTED_ENV (ciphertext only, see src/env.ts)
 *   pnpm run deploy --env production   the same for production. Issue #375: production has NO .env.production yet (owner decision), so nothing is embedded and the
 *                                      Worker refuses every upgrade until the owner adds CHAT_SIGNING_KEY (`dotenvx set CHAT_SIGNING_KEY ... -f .env.production`).
 *   pnpm dev                           wrangler dev with APP_ENV local: the constant development signing key, no settings needed. `pnpm dev --env staging` embeds
 *                                      .env.staging and passes its private key (DOTENV_PRIVATE_KEY_STAGING in .env.keys) as DOTENV_PRIVATE_KEY.
 *
 * A file that exists must hold ciphertext only. Nothing falls back to another file, and a deploy without --env stops.
 * Nothing is printed except a one-line note and wrangler's own output; the private key goes to the child through its environment, never the command line.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { envFile, parseEnvFile, plaintextSettings, requireTarget, takeEnv } from "../src/env-file";

const mode = process.argv[2];
if (mode !== "deploy" && mode !== "dev") throw new Error("Usage: tsx scripts/wrangler.ts deploy|dev --env production|staging [wrangler options]");
const { target: named, rest: extra } = takeEnv(process.argv.slice(3));
const wrangler = resolve(process.cwd(), "node_modules/.bin/wrangler");

// A plain `pnpm dev` is the local Worker (top-level config, APP_ENV local, development key): nothing to embed.
if (mode === "dev" && named === undefined) process.exit(spawnSync(wrangler, ["dev", ...extra], { stdio: "inherit" }).status ?? 1);

const target = requireTarget(named, mode);
const file = envFile(target);
let embedded: Record<string, string> = {};
if (existsSync(file)) {
  embedded = parseEnvFile(readFileSync(file, "utf8"));
  const plain = plaintextSettings(embedded);
  if (plain.length) throw new Error(`${file} has values that are not encrypted (${plain.join(", ")}). Run \`dotenvx encrypt -f ${file}\` first; this script embeds the file in the Worker.`);
} else console.log(`${file} does not exist: nothing is embedded, so portal-chat (${target}) refuses every socket upgrade until CHAT_SIGNING_KEY is set.`);
const define = `process.env.ENCRYPTED_ENV:${JSON.stringify(JSON.stringify(embedded))}`;
let args: string[], env: NodeJS.ProcessEnv = process.env;

if (mode === "deploy") {
  args = ["deploy", "--env", target, "--define", define];
} else {
  const keys = existsSync(".env.keys") ? readFileSync(".env.keys", "utf8") : "";
  const key = new RegExp(`^DOTENV_PRIVATE_KEY_${target.toUpperCase()}=["']?([0-9a-f]+)["']?\\s*$`, "m").exec(keys)?.[1];
  args = ["dev", "--env", target, "--define", define];
  const needed = Object.entries(process.env).filter(([name]) => /^(PATH|HOME|USER|SHELL|TERM|LANG|LC_\w+|TMPDIR|TZ|NODE_\w+|SSL_CERT_\w+|(HTTPS?|NO|ALL)_PROXY|CLOUDFLARE_\w+|WRANGLER_\w+|XDG_\w+)$/i.test(name));
  env = { ...Object.fromEntries(needed), ...(key ? { DOTENV_PRIVATE_KEY: key } : {}), CLOUDFLARE_INCLUDE_PROCESS_ENV: "true" };
}

const result = spawnSync(wrangler, [...args, ...extra], { stdio: "inherit", env });
process.exit(result.status ?? 1);
