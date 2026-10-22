import { MAX_ANSWERS_BYTES, MAX_REQUEST_BYTES, RECEIPT_MESSAGES, checkReceipt, checkReceiptMeta, cleanFileName, receiptType, validateAll } from "@/lib/onboarding";
import type { FieldErrors, StoredReceipt } from "@/lib/onboarding";
import { ONBOARDING_TAG, buildContact } from "@/lib/onboarding-ghl";
import type { GhlField } from "@/lib/players";
import { GhlError, addContactNote, getContactFields, updateTags, upsertContact } from "./ghl";
import type { GhlConfig } from "./ghl";
import { requireSameOrigin } from "./security";

/**
 * The public onboarding submission: multipart with the answers (a JSON string), one payment receipt (PDF or image, 10 MB), the honeypot and the Turnstile token.
 * No session: abuse is limited by the same-origin check, a body cap enforced on the bytes actually received, a hidden honeypot field, a per-IP rate limit (D1),
 * Cloudflare Turnstile, strict validation and a receipt whose extension, declared type and first bytes must agree.
 * The receipt goes to private R2 storage first, then GHL (contact, tag, note), then the D1 row; any failure after the upload deletes the stored file.
 * Everything the client may see is generic; details go to the log without answers, file names or personal data.
 */
export const RATE_LIMIT = 12, RATE_WINDOW_SECONDS = 60 * 60;

export type OnboardingDeps = {
  database: D1Database;
  /** Private R2 bucket (PORTAL_FILES) for receipts. Without it the submission is refused (503) rather than accepted without its receipt. */
  files: R2Bucket | undefined;
  /** GHL settings; rejects (with a GhlError) when GHL is not configured. */
  ghl: () => Promise<GhlConfig>;
  /** Turnstile secret, or undefined when none is set. */
  turnstileSecret: string | undefined;
  /** True in a production runtime. Without a Turnstile secret, production refuses submissions and development allows them. */
  production: boolean;
  fetchImpl?: typeof fetch;
  now?: () => number;
  newId?: () => string;
};

const json = (body: Record<string, unknown>, status: number, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const generic = (status: number, error = "The application could not be sent. Check the form and try again.") => json({ error }, status);
/** The only parts a submission may carry. Anything else is not our form. */
const FORM_PARTS = new Set(["answers", "website", "turnstileToken", "receipt"]);
const fail = (stage: string, status: number) => console.error(JSON.stringify({ event: "onboarding_failed", stage, status }));

async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Count this request against the caller's IP for the current hour. True when it is within the limit. */
export async function withinRateLimit(database: D1Database, ip: string, now = Date.now()): Promise<boolean> {
  const seconds = Math.floor(now / 1000), bucket = await digest(`onboarding-ip:${ip}:${Math.floor(seconds / RATE_WINDOW_SECONDS)}`);
  const row = await database.prepare("INSERT INTO auth_rate_limits(bucket,attempts,expires_at) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts").bind(bucket, seconds + RATE_WINDOW_SECONDS).first<{ attempts: number }>();
  await database.prepare("DELETE FROM auth_rate_limits WHERE expires_at<?").bind(seconds).run();
  return (row?.attempts ?? RATE_LIMIT + 1) <= RATE_LIMIT;
}

/** Ask Cloudflare whether the Turnstile token is valid. Any failure to get an answer counts as not valid. */
export async function verifyTurnstile(secret: string, token: string, ip: string | undefined, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  if (!token || token.length > 2048) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set("remoteip", ip);
    const response = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body, signal: AbortSignal.timeout(5000) });
    if (!response.ok) return false;
    return ((await response.json()) as { success?: boolean }).success === true;
  } catch { return false; }
}

/** Read the body, giving up as soon as more than `limit` bytes arrive: the declared length is only a claim, so this is what enforces the cap. */
async function readCapped(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) { await reader.cancel().catch(() => undefined); return undefined; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

async function readForm(request: Request, contentType: string): Promise<FormData | "too_large" | "invalid"> {
  const bytes = await readCapped(request, MAX_REQUEST_BYTES);
  if (!bytes) return "too_large";
  try { return await new Response(bytes, { headers: { "content-type": contentType } }).formData(); }
  catch { return "invalid"; }
}

export async function handleOnboarding(request: Request, deps: OnboardingDeps): Promise<Response> {
  const now = deps.now ?? Date.now;
  try { requireSameOrigin(request); } catch { return generic(403, "Forbidden."); }
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) return generic(400);
  const length = Number(request.headers.get("content-length"));
  if (!request.headers.get("content-length") || !Number.isFinite(length)) return generic(411, "The request needs a length.");
  if (length > MAX_REQUEST_BYTES) return generic(413, "The request is too large.");

  const ip = request.headers.get("cf-connecting-ip") || "local";
  try {
    if (!(await withinRateLimit(deps.database, ip, now()))) return json({ error: "Too many attempts. Try again later." }, 429, { "retry-after": String(RATE_WINDOW_SECONDS) });
  } catch { fail("rate_limit", 500); return generic(500, "The application could not be sent. Try again."); }

  const form = await readForm(request, contentType);
  if (form === "too_large") return generic(413, "The request is too large.");
  if (form === "invalid") return generic(400);
  const keys = [...form.keys()];
  if (keys.some(key => !FORM_PARTS.has(key)) || new Set(keys).size !== keys.length) return generic(400);

  // Hidden field a person never fills. Answer like a success so a bot learns nothing (nothing is stored or sent).
  const website = form.get("website");
  if (typeof website === "string" && website.trim()) return json({ ok: true, reference: "FXP-00000000" }, 200);

  const rawAnswers = form.get("answers");
  let parsed: unknown;
  try {
    if (typeof rawAnswers !== "string" || rawAnswers.length > MAX_ANSWERS_BYTES) return generic(400);
    parsed = JSON.parse(rawAnswers);
  } catch { return generic(400); }
  const checked = validateAll(parsed);

  // The receipt: present, a supported type by name and declared type, within the size cap, and with matching first bytes.
  const entry = form.get("receipt");
  const file = entry !== null && typeof entry !== "string" ? entry : undefined;
  let receiptStatus: 400 | 413 | 415 = 400, receiptError = "", kind;
  if (!file) receiptError = RECEIPT_MESSAGES.missing;
  else {
    const meta = checkReceiptMeta(file);
    const full = meta.ok ? checkReceipt(file, new Uint8Array(await file.slice(0, 16).arrayBuffer())) : meta;
    if (full.ok) kind = full.kind; else { receiptStatus = full.status; receiptError = full.message; }
  }
  if (!checked.ok) return json({ error: "Check the form and try again.", fields: { ...checked.errors, ...(receiptError ? { receipt: receiptError } : {}) } satisfies FieldErrors }, 400);
  if (!file || !kind) return json({ error: receiptError, fields: { receipt: receiptError } satisfies FieldErrors }, receiptStatus);
  const answers = checked.answers;

  if (deps.turnstileSecret) {
    const token = form.get("turnstileToken");
    if (typeof token !== "string" || !(await verifyTurnstile(deps.turnstileSecret, token, ip === "local" ? undefined : ip, deps.fetchImpl))) return generic(403, "We could not verify you are human. Reload the page and try again.");
  } else if (deps.production) {
    // Fail closed: a public form without bot protection must not accept submissions.
    fail("turnstile_unconfigured", 503);
    return generic(503, "The form is unavailable right now. Try again later.");
  }
  if (!deps.files) { fail("files_unconfigured", 503); return generic(503, "The form is unavailable right now. Try again later."); }

  const id = (deps.newId ?? (() => crypto.randomUUID()))(), reference = `FXP-${id.replaceAll("-", "").slice(0, 8).toUpperCase()}`;
  const type = receiptType(kind);
  // Private object: a random name under the submission's folder. The player's file name is kept in files_json only, never in the key.
  const key = `submissions/${id}/${crypto.randomUUID().replaceAll("-", "")}.${type.ext}`;
  const stored: StoredReceipt = { key, name: cleanFileName(file.name), size: file.size, type: type.mime };
  let uploaded = false, committed = false;
  try {
    try { await deps.files.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: type.mime } }); uploaded = true; }
    catch { fail("storage", 500); return generic(500, "The application could not be sent. Try again later."); }

    let contactId: string;
    try {
      const config = await deps.ghl();
      let fields: GhlField[] = [];
      try { fields = await getContactFields(config); } catch { fail("ghl_fields", 502); }
      const receipt = { kind, size: file.size };
      let built = buildContact(answers, fields, { reference, receipt });
      let result;
      try { result = await upsertContact(config, built.contact); }
      catch (error) {
        // A field value GHL refuses must not lose the whole application: retry once with every answer in the note.
        if (!(error instanceof GhlError) || (error.upstream !== 400 && error.upstream !== 422) || !built.contact.customFields.length) throw error;
        fail("ghl_fields_rejected", error.upstream);
        built = buildContact(answers, fields, { reference, withFields: false, receipt });
        result = await upsertContact(config, built.contact);
      }
      contactId = result.id;
      await updateTags(config, contactId, "add", [ONBOARDING_TAG]);
      try { await addContactNote(config, contactId, built.note); } catch { fail("ghl_note", 502); }
    } catch (error) {
      fail("ghl", error instanceof GhlError ? error.status : 500);
      return generic(error instanceof GhlError && error.status === 503 ? 503 : 502, "The application could not be sent. Try again later.");
    }

    try {
      await deps.database.prepare("INSERT INTO onboarding_submissions(id,created_at,player_email,guardian_email,ghl_contact_id,answers_json,files_json) VALUES (?,?,?,?,?,?,?)")
        .bind(id, new Date(now()).toISOString(), answers.playerEmail, answers.guardianEmail || null, contactId, JSON.stringify(answers), JSON.stringify([stored])).run();
      committed = true;
    } catch {
      fail("database", 500);
      return generic(500, "The application could not be sent. Try again later.");
    }
    return json({ ok: true, reference }, 200);
  } finally {
    // Any failure after the upload leaves no file behind.
    if (uploaded && !committed) await deps.files.delete(key).catch(() => fail("storage_cleanup", 500));
  }
}
