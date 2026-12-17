import { envValueSync } from "./runtime-env";

/**
 * The setting that holds the password given to every newly invited staff account (and to an account an admin resets). It is shared and known to admins, so the account can
 * only be used to reach /change-password until the user chooses their own (see must_change_password). The value lives only in the encrypted `.env.staging` and
 * `.env.production` (dotenvx), never in the repo: until v0.187.2 a hard-coded value was in the code and production showed it to signed-out visitors.
 */
export const DEFAULT_PASSWORD_SETTING = "DEFAULT_INVITE_PASSWORD";
export const DEFAULT_PASSWORD_MISSING = `${DEFAULT_PASSWORD_SETTING} is not set. Add it to the environment's encrypted env file with dotenvx (\`dotenvx set ${DEFAULT_PASSWORD_SETTING} <value> -f .env.<environment>\`).`;

/** The default password, or undefined when the setting is missing (then no account can hold it: a new password is compared with it, nothing else). */
export function defaultPasswordIfSet(): string | undefined {
  return envValueSync(DEFAULT_PASSWORD_SETTING);
}

/** The default password, for inviting, resetting and showing it to admins. Throws, naming the setting and never a value, when it is missing. */
export function defaultPassword(): string {
  const value = defaultPasswordIfSet();
  if (!value) throw new Error(DEFAULT_PASSWORD_MISSING);
  return value;
}
