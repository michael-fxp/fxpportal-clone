/**
 * Which encrypted settings file a build or a script uses (plan 0055). There is one dotenvx file per environment, `.env.production` and `.env.staging`, and the target
 * is named by CLOUDFLARE_ENV (the scripts and the workflows set it from `--env`; opennext's own `--env` does not export it to the Next build). Pure, so next.config.ts,
 * the scripts and the tests can all use it.
 */
export const ENV_TARGETS = ["production", "staging"] as const;
export type EnvTarget = (typeof ENV_TARGETS)[number];

/** The target for a CLOUDFLARE_ENV value. Unset or empty is a local run and means production, as the plain `.env` did; any other name is an error rather than a guess. */
export function envTarget(value: string | undefined): EnvTarget {
  const name = value?.trim() || "production";
  const target = ENV_TARGETS.find(candidate => candidate === name);
  if (!target) throw new Error(`Unknown environment "${name}". Use one of: ${ENV_TARGETS.join(", ")}.`);
  return target;
}

export const envFile = (target: EnvTarget) => `.env.${target}`;

/** The header line dotenvx keeps in each file; it is a public key, not a value. */
export const isPublicKeyName = (name: string) => /^DOTENV_PUBLIC_KEY(_[A-Z0-9_]+)?$/.test(name);

/** Names of the settings in a parsed file whose value is not dotenvx ciphertext (`encrypted:...`). The public-key header is not a setting. */
export const plaintextSettings = (values: Record<string, string>) => Object.entries(values).filter(([name, value]) => !isPublicKeyName(name) && !value.startsWith("encrypted:")).map(([name]) => name);
