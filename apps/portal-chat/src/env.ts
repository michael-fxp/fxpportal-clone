import { decrypt } from "eciesjs";
import { signingKey } from "./signing";
import type { Env } from "./types";

const PREFIX = "encrypted:";

/**
 * Plain value of a dotenvx value: "encrypted:<base64>" is decrypted with the private key (ECIES, as dotenvx does), anything else is returned as is.
 * Throws when the key is missing or wrong. The same as apps/portal-search-engine/src/env.ts.
 */
export function openValue(raw: string, privateKey: string | undefined): string {
  if (!raw.startsWith(PREFIX)) return raw;
  if (!privateKey) throw new Error("DOTENV_PRIVATE_KEY is not set.");
  return Buffer.from(decrypt(privateKey, Buffer.from(raw.slice(PREFIX.length), "base64"))).toString("utf8");
}

/** The committed .env.<environment>, embedded at deploy time by scripts/wrangler.ts as this define (ciphertext only). Empty when the environment has no file (production today). */
const embedded = (): Record<string, string> => { try { return JSON.parse(process.env.ENCRYPTED_ENV ?? "{}") as Record<string, string>; } catch { return {}; } };
const opened = new Map<string, string>();

/**
 * Setting by name. Order: Worker binding or secret, then process.env, then the embedded encrypted .env.
 * Encrypted values are decrypted with DOTENV_PRIVATE_KEY, which lives only in the Worker's runtime secrets.
 */
export function setting(env: Env, key: string): string | undefined {
  const bindings = env as unknown as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
  const raw = text(bindings[key]) ?? text(process.env[key]) ?? text(embedded()[key]);
  if (raw === undefined || !raw.startsWith(PREFIX)) return raw;
  const cached = opened.get(raw);
  if (cached !== undefined) return cached;
  const value = openValue(raw, text(bindings.DOTENV_PRIVATE_KEY) ?? text(process.env.DOTENV_PRIVATE_KEY));
  opened.set(raw, value);
  return value;
}

/** The signing key for this environment, or undefined (refuse everything). A key that cannot be opened counts as missing; the event goes to the log. */
export function chatSigningKey(env: Env): string | undefined {
  let value: string | undefined;
  try { value = setting(env, "CHAT_SIGNING_KEY"); }
  catch { console.error(JSON.stringify({ event: "chat_key_unreadable" })); return undefined; }
  return signingKey(value, env.APP_ENV);
}
