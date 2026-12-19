import { cvCan, cvFlow } from "@/lib/cv";
import { GENERATOR_ORIGIN } from "@/lib/cv-generator-handoff";
import { readCvAnswers, toGeneratorData } from "@/lib/cv-answers";
import type { GeneratorData } from "@/lib/cv-answers";
import { CvError, readStaffCv } from "./cv";
import { readAnswersRow } from "./cv-answers";
import { notHeldSql } from "./held-players";

/*
 * The CV Generator handoff (issue #164, plan 0112). An admin on CV Review gets a one-time token (32 random bytes; only its SHA-256 is stored; 10 minutes; bound to the current
 * `submission_id`) and sends it to the generator tab by `postMessage`. The Shopify page redeems it once at POST /api/cv-generator/data and gets the submitted answers plus a photo URL
 * signed with CV_PHOTO_SIGNING_KEY for 5 minutes. This handoff never puts a token, contact or player data in a URL or a log line (the `?cv=` link of issue #675, built in `cv-generator-link.ts`, is the separate path the owner chose).
 */
export const TOKEN_MINUTES = 10, PHOTO_URL_SECONDS = 5 * 60;
export const GENERATOR_PHOTO_PATH = "/api/cv-generator/photo/";

const hex = (bytes: Uint8Array) => [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
export const sha256Hex = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const HASH = /^[0-9a-f]{64}$/;

/**
 * POST /api/cv-review/[id]/generator-token: only where the lifecycle table has an `open_generator` row for the CV's status and flow (issue #653), with submitted answers (else 409),
 * through `readStaffCv` so the payment hold applies (404).
 */
export async function issueGeneratorToken(database: D1Database, contactId: string, adminId: string, now = Date.now()): Promise<{ token: string; expiresAt: string }> {
  const cv = await readStaffCv(database, contactId);
  if (!cv) throw new CvError("CV not found.", 404);
  const row = await readAnswersRow(database, contactId);
  if (!cvCan("admin", cv.status, cvFlow(row?.portal_flow === 1), "open_generator") || !row?.submitted_answers || !row.submission_id) throw new CvError("The generator opens for the submitted answers of a CV the team is working on.", 409);
  const token = base64url(crypto.getRandomValues(new Uint8Array(32))), expiresAt = new Date(now + TOKEN_MINUTES * 60_000).toISOString();
  await database.prepare("INSERT INTO cv_generator_tokens(token_hash,contact_id,admin_id,submission_id,expires_at) VALUES (?,?,?,?,?)").bind(await sha256Hex(token), contactId, adminId, row.submission_id, expiresAt).run();
  return { token, expiresAt };
}

/**
 * Uses a token up, atomically: one UPDATE that succeeds only while it is unused, unexpired, still bound to the contact's current submission, and the contact is not held.
 * Any failure is `undefined` (the route answers 401 with no detail).
 */
export async function redeemGeneratorToken(database: D1Database, token: unknown, now = Date.now()): Promise<{ contactId: string; tokenHash: string } | undefined> {
  if (typeof token !== "string" || !TOKEN.test(token)) return undefined;
  const tokenHash = await sha256Hex(token), at = new Date(now).toISOString();
  const row = await database.prepare(`UPDATE cv_generator_tokens SET used_at = ?1 WHERE token_hash = ?2 AND used_at IS NULL AND expires_at > ?1
      AND submission_id = (SELECT x.submission_id FROM player_cv_answers x WHERE x.contact_id = cv_generator_tokens.contact_id) AND ${notHeldSql("cv_generator_tokens.contact_id")} RETURNING contact_id`)
    .bind(at, tokenHash).first<{ contact_id: string }>();
  return row ? { contactId: row.contact_id, tokenHash } : undefined;
}

async function hmac(key: string, message: string) {
  const imported = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", imported, new TextEncoder().encode(message))));
}
/** Constant-time compare of two strings of the same alphabet. */
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let diff = 0; for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index); return diff === 0; };

/** The photo URL for the generator: `/api/cv-generator/photo/<token hash>?sig=<expiry>.<hmac>`. The id is the used token's hash, which cannot be redeemed and names no player. */
export async function signedPhotoPath(key: string, tokenHash: string, now = Date.now()) {
  const expires = Math.floor(now / 1000) + PHOTO_URL_SECONDS;
  return `${GENERATOR_PHOTO_PATH}${tokenHash}?sig=${expires}.${await hmac(key, `${tokenHash}.${expires}`)}`;
}
/** True when `sig` is this id's signature and has not expired. */
export async function photoSignatureValid(key: string, id: string, sig: string | null, now = Date.now()) {
  if (!HASH.test(id) || !sig) return false;
  const [expires, mac] = sig.split(".");
  if (!expires || !mac || !/^\d{1,12}$/.test(expires) || Number(expires) < Math.floor(now / 1000)) return false;
  return same(mac, await hmac(key, `${id}.${expires}`));
}

/** The answer to a redeemed token: the submitted answers as generator data, About me and the blank required paths, plus the signed photo URL (absolute) when there is a photo. */
export async function generatorPayload(database: D1Database, contactId: string, tokenHash: string, signingKey: string, origin: string): Promise<{ data: GeneratorData; aboutMe: string; missing: string[]; photo: string | null }> {
  const row = await readAnswersRow(database, contactId), answers = readCvAnswers(row?.submitted_answers);
  const { data, aboutMe, missing } = toGeneratorData(answers);
  return { data, aboutMe, missing, photo: answers.photoFileId ? origin + await signedPhotoPath(signingKey, tokenHash) : null };
}

/** The contact of a used token whose submission is still current, for the photo route. */
export async function photoContact(database: D1Database, tokenHash: string) {
  return (await database.prepare(`SELECT t.contact_id FROM cv_generator_tokens t JOIN player_cv_answers x ON x.contact_id = t.contact_id AND x.submission_id = t.submission_id
      WHERE t.token_hash = ? AND t.used_at IS NOT NULL AND ${notHeldSql("t.contact_id")}`).bind(tokenHash).first<{ contact_id: string }>())?.contact_id;
}

/** CORS for the generator routes: only `https://futxperform.com`, never cached. */
export const generatorHeaders = (methods: string) => ({
  "access-control-allow-origin": GENERATOR_ORIGIN, "access-control-allow-methods": methods, "access-control-allow-headers": "content-type", "access-control-max-age": "600",
  vary: "Origin", "cache-control": "no-store",
});
export const fromGenerator = (request: Request) => request.headers.get("origin") === GENERATOR_ORIGIN;
/** The rate limit's key: the client's address, hashed by `withinRateLimit`, so no address is stored. */
export const clientAddress = (request: Request) => request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip") ?? "unknown";
