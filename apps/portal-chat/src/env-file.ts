/** Parses a dotenv file into key → value. Quotes are removed; comments and blank lines are skipped. Pure, so the deploy script and the tests can use it. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    out[match[1]] = value;
  }
  return out;
}

/**
 * Which encrypted settings file a deploy or a script uses (plan 0055): one dotenvx file per environment, `.env.production` and `.env.staging`, chosen by `--env`.
 * Nothing falls back to another file. The same helpers sit in apps/portal/src/lib/env-target.ts. Issue 375: portal-chat has no .env.production by decision (see scripts/wrangler.ts).
 */
export const ENV_TARGETS = ["production", "staging"] as const;
export type EnvTarget = (typeof ENV_TARGETS)[number];
export const envFile = (target: EnvTarget) => `.env.${target}`;

/** The `--env` value in an argument list (`--env x`, `-e x` or `--env=x`), and the other arguments untouched. */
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

/** The target named by `--env`, or an error that lists the choices. */
export function requireTarget(name: string | undefined, what: string): EnvTarget {
  const target = ENV_TARGETS.find(candidate => candidate === name);
  if (!target) throw new Error(`${what} needs --env ${ENV_TARGETS.join(" or --env ")}${name ? ` (got "${name}")` : ""}.`);
  return target;
}

/** The header line dotenvx keeps in each file; it is a public key, not a value. */
export const isPublicKeyName = (name: string) => /^DOTENV_PUBLIC_KEY(_[A-Z0-9_]+)?$/.test(name);

/** Names of the settings in a parsed file whose value is not dotenvx ciphertext (`encrypted:...`). The public-key header is not a setting. */
export const plaintextSettings = (values: Record<string, string>) => Object.entries(values).filter(([name, value]) => !isPublicKeyName(name) && !value.startsWith("encrypted:")).map(([name]) => name);
