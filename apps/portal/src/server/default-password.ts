import { envValueSync } from "./runtime-env";

/**
 * The setting that holds the shared password every invited or reset staff account started with before issue #900. No account gets it now: an invite and an admin reset each
 * carry a password generated for that one account (lib/generated-password.ts). The setting stays while an older account can still hold it (`pnpm invited:count` lists them).
 * It is read for the player's set-password check (launch.ts) and for the staging seed's invited account. The value lives only in the encrypted `.env.staging` and
 * `.env.production` (dotenvx), never in the repo: until v0.187.2 a hard-coded value was in the code and production showed it to signed-out visitors.
 */
export const DEFAULT_PASSWORD_SETTING = "DEFAULT_INVITE_PASSWORD";
export const DEFAULT_PASSWORD_MISSING = `${DEFAULT_PASSWORD_SETTING} is not set. Add it to the environment's encrypted env file with dotenvx (\`dotenvx set ${DEFAULT_PASSWORD_SETTING} <value> -f .env.<environment>\`).`;

/** The shared default, or undefined when the setting is missing (then no account can hold it: a new password is compared with it, nothing else). */
export function defaultPasswordIfSet(): string | undefined {
  return envValueSync(DEFAULT_PASSWORD_SETTING);
}

/** The shared default, for the staging seed. Throws, naming the setting and never a value, when it is missing. */
export function defaultPassword(): string {
  const value = defaultPasswordIfSet();
  if (!value) throw new Error(DEFAULT_PASSWORD_MISSING);
  return value;
}
