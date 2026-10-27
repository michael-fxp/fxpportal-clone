import { decrypt } from "eciesjs";
import type { Env } from "./types";

const PREFIX = "encrypted:";

/** Thrown when a setting the Worker needs is missing. The event name goes to the log; nothing else about it leaves the Worker. */
export class ConfigError extends Error { constructor(readonly event: string) { super(event); } }

/**
 * Plain value of a dotenvx value: "encrypted:<base64>" is decrypted with the private key (ECIES, as dotenvx does), anything else is returned as is.
 * Throws when the key is missing or wrong.
 */
export function openValue(raw: string, privateKey: string | undefined): string {
  if (!raw.startsWith(PREFIX)) return raw;
  if (!privateKey) throw new Error("DOTENV_PRIVATE_KEY is not set.");
  return Buffer.from(decrypt(privateKey, Buffer.from(raw.slice(PREFIX.length), "base64"))).toString("utf8");
}

/** The committed apps/portal-search-engine/.env, embedded at deploy time by scripts/wrangler.ts as this define (ciphertext only). */
const embedded = (): Record<string, string> => { try { return JSON.parse(process.env.ENCRYPTED_ENV ?? "{}") as Record<string, string>; } catch { return {}; } };
const opened = new Map<string, string>();

/**
 * Setting by name. Order: Worker binding or secret, then process.env (a local `dotenvx run`), then the embedded encrypted .env.
 * Encrypted values are decrypted with DOTENV_PRIVATE_KEY, which should live only in the Worker's runtime secrets.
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

/** The bearer token callers must send. Missing means the Worker is not configured, so every request is refused. */
export function searchEngineToken(env: Env): string {
  const token = setting(env, "SEARCH_ENGINE_TOKEN");
  if (!token) throw new ConfigError("engine_not_configured");
  return token;
}
