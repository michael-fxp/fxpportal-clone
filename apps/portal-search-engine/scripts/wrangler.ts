/**
 * Runs wrangler for this Worker with the committed .env embedded, the wrangler equivalent of the portal's next.config.ts.
 *
 *   pnpm run deploy    wrangler deploy, with the encrypted .env as the define process.env.ENCRYPTED_ENV (ciphertext only, see src/env.ts)
 *   pnpm dev           wrangler dev --test-scheduled, with the private key from .env.keys passed to the local Worker as DOTENV_PRIVATE_KEY
 *
 * Nothing is printed except wrangler's own output; the private key goes to the child through its environment, never the command line.
 * wrangler dev only hands process variables to the Worker when CLOUDFLARE_INCLUDE_PROCESS_ENV is set, and then hands over all of them, so the child gets
 * a short list of what wrangler needs rather than the whole shell. Extra options pass through (for example --port 8799 or --var GHL_API_BASE:http://127.0.0.1:4599).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnvFile } from "../src/env-file";

const mode = process.argv[2], extra = process.argv.slice(3);
const wrangler = resolve(process.cwd(), "node_modules/.bin/wrangler");
const embedded = existsSync(".env") ? parseEnvFile(readFileSync(".env", "utf8")) : {};
let args: string[], env: NodeJS.ProcessEnv = process.env;

if (mode === "deploy") {
  // A define is a JavaScript expression, so the JSON text goes in as a string literal; wrangler splits the pair at the first colon only.
  args = ["deploy", "--define", `process.env.ENCRYPTED_ENV:${JSON.stringify(JSON.stringify(embedded))}`];
} else if (mode === "dev") {
  const keys = existsSync(".env.keys") ? readFileSync(".env.keys", "utf8") : "";
  const key = /^DOTENV_PRIVATE_KEY=["']?([0-9a-f]+)["']?\s*$/m.exec(keys)?.[1];
  args = ["dev", "--test-scheduled", "--define", `process.env.ENCRYPTED_ENV:${JSON.stringify(JSON.stringify(embedded))}`];
  const needed = Object.entries(process.env).filter(([name]) => /^(PATH|HOME|USER|SHELL|TERM|LANG|LC_\w+|TMPDIR|TZ|NODE_\w+|SSL_CERT_\w+|(HTTPS?|NO|ALL)_PROXY|CLOUDFLARE_\w+|WRANGLER_\w+|XDG_\w+)$/i.test(name));
  env = { ...Object.fromEntries(needed), ...(key ? { DOTENV_PRIVATE_KEY: key } : {}), CLOUDFLARE_INCLUDE_PROCESS_ENV: "true" };
} else throw new Error("Usage: tsx scripts/wrangler.ts deploy|dev [wrangler options]");

const result = spawnSync(wrangler, [...args, ...extra], { stdio: "inherit", env });
process.exit(result.status ?? 1);
