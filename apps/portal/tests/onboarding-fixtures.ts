import { emptyAnswers } from "../src/lib/onboarding";
import type { OnboardingAnswers } from "../src/lib/onboarding";

/** A complete, valid submission with obviously fictional data. */
export function validAnswers(patch: Partial<OnboardingAnswers> = {}): OnboardingAnswers {
  return {
    ...emptyAnswers(),
    firstName: "Test", lastName: "Player", program: "Single Window", respondentRole: "player",
    playerEmail: "Test.Player@Example.com", guardianEmail: "", phoneCountry: "us", whatsappNational: "202 555 0147",
    consent: true,
    ...patch,
  };
}

/** Smallest realistic file contents per receipt type: the real signature followed by filler. Nothing here is a valid document, only the first bytes matter. */
const filler = (size: number) => new Uint8Array(Math.max(0, size)).fill(0x41);
const bytes = (head: number[], size = 1024) => { const out = filler(size); out.set(head); return out; };
export const SIGNATURES = {
  pdf: [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37],
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  jpeg: [0xff, 0xd8, 0xff, 0xe0],
  webp: [0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50],
} as const;

/** A receipt File whose name, declared type and content can each be set, so mismatches can be built. Defaults to a small PNG. */
export function receiptFile(patch: { name?: string; type?: string; head?: readonly number[]; size?: number } = {}): File {
  const content = bytes([...(patch.head ?? SIGNATURES.png)], patch.size ?? 1024);
  return new File([content], patch.name ?? "receipt.png", { type: patch.type ?? "image/png" });
}

/**
 * What the player's upload does to a saved registration (plan 0063), done by hand for the tests of other areas (the real route is tested in payment-links.test.ts): the receipt is
 * listed in files_json (and stored when a bucket is given) and the status becomes pending_review. The version is left alone, so tests can still decide at version 1.
 */
export async function receiptUploaded(database: D1Database, id: string, files?: R2Bucket) {
  const key = `submissions/${id}/${crypto.randomUUID().replaceAll("-", "")}.png`, content = receiptFile();
  if (files) await files.put(key, await content.arrayBuffer(), { httpMetadata: { contentType: "image/png" } });
  await database.prepare("UPDATE onboarding_submissions SET status = 'pending_review', files_json = ? WHERE id = ? AND status = 'awaiting_payment'")
    .bind(JSON.stringify([{ key, name: "receipt.png", size: content.size, type: "image/png" }]), id).run();
}

/**
 * Plan 0106: a save needs the player email verified with a code. `seedVerification` stores a verified, unused row for this actor and email, as the verify route leaves it, and returns its token.
 */
export async function seedVerification(database: D1Database, actorId: string, email: string, verifiedAt = new Date().toISOString()): Promise<string> {
  const { newToken, tokenHash, PURPOSE } = await import("../src/server/email-verification");
  const token = newToken(), id = crypto.randomUUID();
  await database.prepare("INSERT INTO email_verifications(id,email,purpose,actor_user_id,code_hash,attempts,created_at,expires_at,verified_at,token_hash) VALUES (?,?,?,?,'x',0,?,?,?,?)")
    .bind(id, email.trim().toLowerCase(), PURPOSE, actorId, verifiedAt, verifiedAt, verifiedAt, await tokenHash(token)).run();
  return token;
}

/**
 * The save as the form sends it after Verify: for tests written before plan 0106. When the request is a well-formed multipart save by an active admin or closer with no token yet,
 * a verified row is seeded for its player email and the token added to the form; anything else (a refused caller, a lying length, a broken body) goes to the handler as it is.
 */
export async function verifiedOnboarding(request: Request, deps: import("../src/server/onboarding").OnboardingDeps): Promise<Response> {
  const { handleOnboarding } = await import("../src/server/onboarding");
  const passThrough = () => handleOnboarding(request, deps);
  try {
    const declared = request.headers.get("content-length");
    if (!declared || !(request.headers.get("content-type") ?? "").startsWith("multipart/form-data")) return passThrough();
    const actor = await deps.session(request);
    if (!actor || actor.status !== "active" || actor.mustChangePassword || !["admin", "closer"].includes(actor.role)) return passThrough();
    const bytes = new Uint8Array(await request.clone().arrayBuffer());
    if (bytes.byteLength !== Number(declared)) return passThrough();
    const form = await new Response(bytes, { headers: { "content-type": request.headers.get("content-type")! } }).formData();
    const answers = JSON.parse(String(form.get("answers"))) as { playerEmail?: unknown };
    if (form.has("emailVerification") || typeof answers.playerEmail !== "string") return passThrough();
    form.set("emailVerification", await seedVerification(deps.database, actor.id, answers.playerEmail, new Date(deps.now ? deps.now() : Date.now()).toISOString()));
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const headers = new Headers(request.headers);
    headers.set("content-type", encoded.headers.get("content-type")!); headers.set("content-length", String(body.byteLength));
    return handleOnboarding(new Request(request.url, { method: "POST", body, headers }), deps);
  } catch { return passThrough(); }
}

/** A verified token for the account behind a session cookie (`better-auth.session_token=<token>.<signature>`), for tests that save through the real route. */
export async function seedVerificationForCookie(database: D1Database, cookie: string, email: string): Promise<string> {
  const value = decodeURIComponent(cookie.split("=").slice(1).join("=")), token = value.slice(0, value.lastIndexOf("."));
  const row = await database.prepare("SELECT userId FROM session WHERE token = ?").bind(token).first<{ userId: string }>();
  if (!row) throw new Error("no session for this cookie");
  return seedVerification(database, row.userId, email);
}
