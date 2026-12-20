import { PASSWORD_NAME } from "./password-name";

/**
 * Where to send an address that carries a password (`refusePasswordInUrl` and worker.ts's `passwordRedirect`): `path` with every other query parameter in order,
 * less the password ones and `email`, which travelled with it. Null when no parameter is named like a password, so there is nothing to strip.
 * Relative imports only: worker.ts bundles this file outside Next.js.
 */
export function passwordFreeTarget(path: string, query: Iterable<readonly [string, string]>): string | null {
  const entries = [...query];
  if (!entries.some(([name]) => PASSWORD_NAME.test(name))) return null;
  const kept = new URLSearchParams();
  for (const [name, value] of entries) if (!PASSWORD_NAME.test(name) && name.toLowerCase() !== "email") kept.append(name, value);
  const rest = kept.toString();
  return rest ? `${path}?${rest}` : path;
}
