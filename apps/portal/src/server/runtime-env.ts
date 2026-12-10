import { getCloudflareContext } from "@opennextjs/cloudflare";
import { decrypt } from "eciesjs";

const PREFIX = "encrypted:";

/**
 * Plain value of a dotenvx value: "encrypted:<base64>" is decrypted with the private key (ECIES, as dotenvx does),
 * anything else is returned as is. Throws when the key is missing or wrong.
 */
export function openValue(raw: string, privateKey: string | undefined): string {
  if (!raw.startsWith(PREFIX)) return raw;
  if (!privateKey) throw new Error("DOTENV_PRIVATE_KEY is not set.");
  return Buffer.from(decrypt(privateKey, Buffer.from(raw.slice(PREFIX.length), "base64"))).toString("utf8");
}

/** The committed apps/portal/.env, embedded at build time by next.config.ts (ciphertext only). */
const embedded = (): Record<string, string> => { try { return JSON.parse(process.env.ENCRYPTED_ENV ?? "{}") as Record<string, string>; } catch { return {}; } };
const opened = new Map<string, string>();

/**
 * Setting by name. Order: Worker binding or secret, then process.env (local `dotenvx run`), then the embedded encrypted .env.
 * Encrypted values are decrypted with DOTENV_PRIVATE_KEY, which should live only in Worker runtime secrets.
 */
export async function envValue(key: string): Promise<string | undefined> {
  return settingFrom((await getCloudflareContext({ async: true })).env as unknown as Record<string, unknown>, key);
}

/**
 * The same setting, read synchronously for code that cannot await (requireSameOrigin). Outside a Worker request (tests, build) there are no bindings,
 * so it reads process.env and the embedded .env only.
 */
export function envValueSync(key: string): string | undefined {
  let bindings: Record<string, unknown> = {};
  try { bindings = getCloudflareContext().env as unknown as Record<string, unknown>; } catch { /* no request context */ }
  return settingFrom(bindings, key);
}

function settingFrom(bindings: Record<string, unknown>, key: string): string | undefined {
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
  const privateKey = text(bindings.DOTENV_PRIVATE_KEY) ?? text(process.env.DOTENV_PRIVATE_KEY);
  const raw = text(bindings[key]) ?? text(process.env[key]) ?? text(embedded()[key]);
  if (raw === undefined) return undefined;
  if (!raw.startsWith(PREFIX)) return raw;
  const cached = opened.get(raw);
  if (cached !== undefined) return cached;
  const value = openValue(raw, privateKey);
  opened.set(raw, value);
  return value;
}
