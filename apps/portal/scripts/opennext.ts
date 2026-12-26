/**
 * Builds and deploys the portal for one environment (plan 0055), the portal's equivalent of the engine's scripts/wrangler.ts.
 *
 *   pnpm run deploy --env staging                   build, then deploy portal-staging
 *   pnpm run deploy --env production                build, then deploy portal-production
 *   tsx scripts/opennext.ts deploy-built --env staging   deploy what `build` made, without building again (the workflows)
 *   tsx scripts/opennext.ts build --env staging     the build alone (the workflows build first and run the D1 migrations before they deploy)
 *
 * What it does that a bare `opennextjs-cloudflare build --env X` does not:
 *   1. Sets CLOUDFLARE_ENV=X. opennext's --env goes to wrangler only (checked: it is not exported to the Next build), but next.config.ts picks the encrypted
 *      settings file `.env.X` from CLOUDFLARE_ENV, so without this a staging build would embed production's file. A missing `.env.X` stops the build.
 *   2. Hides the dotenvx private keys from the build (no `dotenvx run`, no DOTENV_PRIVATE_KEY* in the environment). opennext reads every .env* file it finds and
 *      decrypts what it can, so a build that held a key would put plaintext secrets into the bundle.
 *   3. Empties .open-next/cloudflare/next-env.mjs after the build. opennext fills it from every .env file of the app AND of the repository root (it is loaded into
 *      process.env at runtime, ahead of the embedded settings). Left alone it would carry `.env.production`'s ciphertext into a staging bundle (which would shadow
 *      staging's settings with values its key cannot open) and, on a machine with plaintext files (a root .env, a .env.local), those plaintext values. The portal
 *      reads its settings from the Worker bindings and the embedded ciphertext only (src/server/runtime-env.ts), so nothing is lost.
 *   4. Deploys with `wrangler deploy`, not `opennextjs-cloudflare deploy` (issue #817). opennext first opens the target's bindings with `getPlatformProxy`, and the Workers AI binding
 *      then starts a remote preview session, which can fail (Cloudflare Access on staging) after the workflow has already migrated the database. The rest of opennext's deploy is to fill
 *      its caches and map deployments for skew protection; open-next.config.ts has neither, so nothing else is lost.
 */
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ENV_TARGETS, envFile } from "../src/lib/env-target";
import type { EnvTarget } from "../src/lib/env-target";

/** The `--env` value in the arguments (`--env x` or `--env=x`), and the other arguments untouched. */
export function takeEnv(args: string[]): { target?: string; rest: string[] } {
  const rest: string[] = [];
  let target: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--env" || arg === "-e") { target = args[++index]; if (!target || target.startsWith("-")) throw new Error("--env needs a name: production or staging."); }
    else if (arg.startsWith("--env=")) target = arg.slice("--env=".length);
    else rest.push(arg);
  }
  return { target, rest };
}

/** The environment of a child build: this process's, minus every dotenvx key, with CLOUDFLARE_ENV set. */
export function buildEnvironment(source: NodeJS.ProcessEnv, target: EnvTarget): NodeJS.ProcessEnv {
  const kept = Object.fromEntries(Object.entries(source).filter(([name]) => !/^DOTENV_(PRIVATE_)?KEY/i.test(name)));
  return { ...kept, CLOUDFLARE_ENV: target };
}

/** What replaces next-env.mjs: the three modes opennext writes, all empty. */
export const EMPTY_NEXT_ENV = "// Emptied by scripts/opennext.ts (plan 0055): the Worker takes its settings from its bindings and the embedded ciphertext, not from .env files.\nexport const production = {};\nexport const development = {};\nexport const test = {};\n";

/** What opennext sets for its own `wrangler deploy`: without OPEN_NEXT_DEPLOY wrangler hands the command back to opennext, and it must not read the .env files as Worker variables. */
export const WRANGLER_DEPLOY_ENV = { OPEN_NEXT_DEPLOY: "true", CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false" } as const;

function run(bin: "opennextjs-cloudflare" | "wrangler", command: string[], env: NodeJS.ProcessEnv) {
  const result = spawnSync(resolve(process.cwd(), "node_modules/.bin", bin), command, { stdio: "inherit", env });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function main() {
  const [mode, ...args] = process.argv.slice(2);
  if (mode !== "build" && mode !== "deploy" && mode !== "deploy-built") throw new Error("Usage: tsx scripts/opennext.ts build|deploy|deploy-built --env production|staging [options]");
  const { target: name, rest } = takeEnv(args);
  const target = ENV_TARGETS.find(candidate => candidate === name);
  if (!target) throw new Error(`${mode} needs --env ${ENV_TARGETS.join(" or --env ")}${name ? ` (got "${name}")` : ""}.`);
  const file = envFile(target);
  if (!existsSync(file)) throw new Error(`${file} is missing, so the ${target} build has no settings to embed. Restore it from git; nothing falls back to another file.`);
  for (const stray of [".env", ".env.local", ".env.production.local", ".env.development.local"]) if (existsSync(stray)) console.warn(`Warning: ${stray} exists. It is left out of the bundle, but delete it: Next.js loads it for builds and it would shadow ${file} locally.`);
  const env = buildEnvironment(process.env, target);
  if (mode !== "deploy-built") {
    run("opennextjs-cloudflare", ["build", "--env", target, ...(mode === "build" ? rest : [])], env);
    writeFileSync(resolve(process.cwd(), ".open-next/cloudflare/next-env.mjs"), EMPTY_NEXT_ENV);
    console.log(`Built portal for ${target} with ${file}; next-env.mjs emptied.`);
  }
  if (mode !== "build") run("wrangler", ["deploy", "--env", target, ...rest], { ...env, ...WRANGLER_DEPLOY_ENV });
}

// Imported by the tests without running the build.
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename ?? "")) main();
