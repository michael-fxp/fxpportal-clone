import { ACCOUNT_ID, isConversation, isSide } from "./protocol";
import type { Side } from "./protocol";

/**
 * Issue #375: the short-lived signature the portal puts on a socket upgrade and on a publish. HMAC-SHA256 with CHAT_SIGNING_KEY, which both Workers hold.
 * - Upgrade: header `x-chat-ticket` = `<conversation>|<account id>|<side>|<expiry ms>|<hex signature over the first four>`. About 60 s.
 * - Publish: header `x-chat-signature` = `<expiry ms>|<hex signature over "publish|<expiry>|<body>">`.
 * - A constant development key is used only when APP_ENV is local or unset; on staging or production a missing key refuses everything (`signingKey`).
 * Pure Web Crypto, so the portal, the Worker and the tests share it (`@fxp/portal-chat/signing`).
 */
export const TICKET_HEADER = "x-chat-ticket";
export const PUBLISH_HEADER = "x-chat-signature";
export const TICKET_TTL_MS = 60_000;
/** Not a secret: only ever used when APP_ENV is local or unset. */
export const DEV_SIGNING_KEY = "fxp-local-chat-signing-key-not-a-secret";

/** The key to sign or check with: the setting, or the development key on a local run only. Undefined: refuse. */
export function signingKey(setting: string | undefined, appEnv: string | undefined): string | undefined {
  const key = setting?.trim();
  if (key) return key;
  const env = appEnv?.trim().toLowerCase();
  return !env || env === "local" ? DEV_SIGNING_KEY : undefined;
}

const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
async function hmac(key: string, text: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(text)));
}
/** Equal in constant time for strings of the same length. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

export type Ticket = { conversation: string; accountId: string; side: Side; expires: number };

export async function signTicket(key: string, ticket: Omit<Ticket, "expires">, now = Date.now(), ttlMs = TICKET_TTL_MS): Promise<string> {
  const fields = `${ticket.conversation}|${ticket.accountId}|${ticket.side}|${now + ttlMs}`;
  return `${fields}|${await hmac(key, fields)}`;
}

/** The ticket when the header is well formed, signed with this key and not expired; else null. */
export async function verifyTicket(key: string | undefined, header: string | null | undefined, now = Date.now()): Promise<Ticket | null> {
  if (!key || !header || header.length > 400) return null;
  const parts = header.split("|");
  if (parts.length !== 5) return null;
  const [conversation, accountId, side, expiry, signature] = parts;
  const expires = Number(expiry);
  if (!isConversation(conversation) || !ACCOUNT_ID.test(accountId) || !isSide(side) || !/^\d{1,16}$/.test(expiry) || !Number.isSafeInteger(expires)) return null;
  if (expires <= now || expires > now + 5 * TICKET_TTL_MS) return null;
  return same(await hmac(key, parts.slice(0, 4).join("|")), signature) ? { conversation, accountId, side, expires } : null;
}

export async function signPublish(key: string, body: string, now = Date.now(), ttlMs = TICKET_TTL_MS): Promise<string> {
  const expires = now + ttlMs;
  return `${expires}|${await hmac(key, `publish|${expires}|${body}`)}`;
}

export async function verifyPublish(key: string | undefined, header: string | null | undefined, body: string, now = Date.now()): Promise<boolean> {
  if (!key || !header) return false;
  const [expiry, signature, extra] = header.split("|");
  const expires = Number(expiry);
  if (extra !== undefined || !signature || !/^\d{1,16}$/.test(expiry ?? "") || expires <= now || expires > now + 5 * TICKET_TTL_MS) return false;
  return same(await hmac(key, `publish|${expires}|${body}`), signature);
}
