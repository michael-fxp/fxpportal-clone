/**
 * Cloudflare Workers' WebCrypto rejects PBKDF2 with more than 100,000 iterations, so this is the strongest setting that runs there.
 * Sign-in attempts are rate limited per email and per IP (see account-auth.ts) to compensate.
 */
export const ITERATIONS = 100_000;
const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, "0")).join("");
function decode(value: string) {
  if (!/^[a-f0-9]+$/.test(value) || value.length % 2) throw new Error("Invalid password encoding");
  return Uint8Array.from(value.match(/../g)!, byte => parseInt(byte, 16));
}
async function derive(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, key, 256));
}
export async function hashPassword(password: string) {
  if (password.length < 8 || password.length > 256) throw new Error("Password must contain 8–256 characters.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${ITERATIONS}$${hex(salt)}$${hex(await derive(password, salt, ITERATIONS))}`;
}
export async function verifyPassword(password: string, encoded: string | null) {
  const parts = encoded?.split("$");
  const valid = parts?.length === 4 && parts[0] === "pbkdf2-sha256" && /^\d+$/.test(parts[1]) && Number(parts[1]) >= ITERATIONS && Number(parts[1]) <= 2_000_000 && /^[a-f0-9]{32}$/.test(parts[2]) && /^[a-f0-9]{64}$/.test(parts[3]);
  // Perform the same work for nonexistent and reset-required accounts.
  let actual: Uint8Array;
  // Hashes made with more iterations than the runtime allows (for example from a Node-only setup) cannot be checked here.
  try { actual = await derive(password, valid ? decode(parts![2]) : new Uint8Array(16), valid ? Number(parts![1]) : ITERATIONS); } catch { return false; }
  const expected = valid ? decode(parts![3]) : new Uint8Array(32);
  let difference = 0;
  for (let i = 0; i < actual.length; i++) difference |= actual[i] ^ expected[i];
  return !!valid && difference === 0;
}
export const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export async function tokenHash(token: string) { return hex(await crypto.subtle.digest("SHA-256", encoder.encode(token))); }
