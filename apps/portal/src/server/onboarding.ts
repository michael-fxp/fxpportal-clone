import { MAX_ANSWERS_BYTES, MAX_REQUEST_BYTES, RECEIPT_MESSAGES, checkReceipt, checkReceiptMeta, cleanFileName, receiptType, submissionReference, validateAll } from "@/lib/onboarding";
import type { FieldErrors, StoredReceipt } from "@/lib/onboarding";
import { canOnboard } from "@/lib/hubs";
import { requireSameOrigin } from "./security";
import { openingLedger, postEntries } from "./payments-ledger";
import type { OpeningLedger } from "./payments-ledger";

/**
 * The onboarding submission (plan 0022; closers added by plan 0026): multipart with the answers (a JSON string) and one payment receipt (PDF or image, 10 MB).
 * Checks, in order: same origin (403), an active session (401), an admin or closer who has finished the first password change (403), a per-account rate limit (D1),
 * a body cap enforced on the bytes actually received, strict validation, and a receipt whose extension, declared type and first bytes must agree.
 * The receipt goes to private R2 storage first, then the D1 row (status pending_review) with the submitting admin; a failed row write deletes the stored file.
 * The same batch posts the opening ledger entries (plan 0037): the price and the amount reported as paid (unverified), and for a correction it moves the replaced submission's unverified lines.
 * Nothing is sent to GHL here and the player is not admitted: a submission reaches GHL only when the approver approves it (see player-approvals.ts).
 * Everything the client may see is generic; details go to the log without answers, file names or personal data.
 */
export const RATE_LIMIT = 60, RATE_WINDOW_SECONDS = 60 * 60;

/** The signed-in account, as far as this handler needs it. */
export type OnboardingActor = { id: string; email: string; role: string; status: string; mustChangePassword: boolean };

export type OnboardingDeps = {
  database: D1Database;
  /** Private R2 bucket (PORTAL_FILES) for receipts. Without it the submission is refused (503) rather than accepted without its receipt. */
  files: R2Bucket | undefined;
  /** The signed-in account for this request, or null without a valid session. */
  session: (request: Request) => Promise<OnboardingActor | null>;
  now?: () => number;
  newId?: () => string;
};

const json = (body: Record<string, unknown>, status: number, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const generic = (status: number, error = "The application could not be sent. Check the form and try again.") => json({ error }, status);
/** The only parts a submission may carry. Anything else is not our form. `from` is the submission being corrected (plan 0031). */
const FORM_PARTS = new Set(["answers", "receipt", "from"]);
const SUBMISSION_ID = /^[A-Za-z0-9-]{1,64}$/;
const fail = (stage: string, status: number) => console.error(JSON.stringify({ event: "onboarding_failed", stage, status }));

async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Count this request against the signed-in admin for the current hour, in the bucket of `scope`. True when it is within `limit`. */
export async function withinRateLimit(database: D1Database, adminId: string, now = Date.now(), scope = "onboarding-admin", limit = RATE_LIMIT): Promise<boolean> {
  const seconds = Math.floor(now / 1000), bucket = await digest(`${scope}:${adminId}:${Math.floor(seconds / RATE_WINDOW_SECONDS)}`);
  const row = await database.prepare("INSERT INTO auth_rate_limits(bucket,attempts,expires_at) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts").bind(bucket, seconds + RATE_WINDOW_SECONDS).first<{ attempts: number }>();
  await database.prepare("DELETE FROM auth_rate_limits WHERE expires_at<?").bind(seconds).run();
  return (row?.attempts ?? limit + 1) <= limit;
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
  // Hiding the tab is not protection: every request is checked here. Failed checks answer before the body is read.
  let actor: OnboardingActor | null;
  try { actor = await deps.session(request); } catch { fail("session", 500); return generic(500, "The application could not be sent. Try again."); }
  if (!actor || actor.status !== "active") return generic(401, "Sign in required.");
  if (!canOnboard(actor.role) || actor.mustChangePassword) return generic(403, "Only admins and closers can onboard players.");
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) return generic(400);
  const length = Number(request.headers.get("content-length"));
  if (!request.headers.get("content-length") || !Number.isFinite(length)) return generic(411, "The request needs a length.");
  if (length > MAX_REQUEST_BYTES) return generic(413, "The request is too large.");

  try {
    if (!(await withinRateLimit(deps.database, actor.id, now()))) return json({ error: "Too many attempts. Try again later." }, 429, { "retry-after": String(RATE_WINDOW_SECONDS) });
  } catch { fail("rate_limit", 500); return generic(500, "The application could not be sent. Try again."); }

  const form = await readForm(request, contentType);
  if (form === "too_large") return generic(413, "The request is too large.");
  if (form === "invalid") return generic(400);
  const keys = [...form.keys()];
  if (keys.some(key => !FORM_PARTS.has(key)) || new Set(keys).size !== keys.length) return generic(400);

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

  // A correction names the submission the approver sent back. It must be this account's own, still waiting for changes, and not corrected already.
  let replaces: string | null = null;
  const from = form.get("from");
  if (from !== null) {
    if (typeof from !== "string" || !SUBMISSION_ID.test(from)) return generic(400);
    try {
      const original = await deps.database.prepare("SELECT id FROM onboarding_submissions s WHERE s.id = ? AND s.submitted_by_user_id = ? AND s.status = 'changes_requested' AND NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id)").bind(from, actor.id).first();
      if (!original) return generic(409, "That application can no longer be corrected.");
    } catch { fail("resubmit_lookup", 500); return generic(500, "The application could not be sent. Try again."); }
    replaces = from;
  }

  if (!deps.files) { fail("files_unconfigured", 503); return generic(503, "The form is unavailable right now. Try again later."); }

  const id = (deps.newId ?? (() => crypto.randomUUID()))(), reference = submissionReference(id);
  const type = receiptType(kind);
  // Private object: a random name under the submission's folder. The player's file name is kept in files_json only, never in the key.
  const key = `submissions/${id}/${crypto.randomUUID().replaceAll("-", "")}.${type.ext}`;
  const stored: StoredReceipt = { key, name: cleanFileName(file.name), size: file.size, type: type.mime };
  // The opening ledger entries are planned before the upload, so a correction that cannot move its payments stores nothing.
  const at = new Date(now()).toISOString();
  let ledger: OpeningLedger;
  try { ledger = await openingLedger(deps.database, { submissionId: id, answers, actorUserId: actor.id, at, replaces, newId: () => crypto.randomUUID() }); }
  catch { fail("ledger_plan", 500); return generic(500, "The application could not be sent. Try again."); }
  if (!ledger.ok) return generic(409, ledger.message);
  let uploaded = false, committed = false;
  try {
    try { await deps.files.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: type.mime } }); uploaded = true; }
    catch { fail("storage", 500); return generic(500, "The application could not be sent. Try again later."); }

    try {
      const insert = deps.database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,guardian_email,answers_json,files_json,status,version,submitted_by_user_id,submitted_by_email,resubmitted_from) VALUES (?,?,?,?,?,?,?,?,'pending_review',1,?,?,?)")
        .bind(id, at, at, at, answers.playerEmail, answers.guardianEmail || null, JSON.stringify(answers), JSON.stringify([stored]), actor.id, actor.email, replaces);
      const posted = await postEntries(deps.database, ledger.entries, { before: [insert], after: ledger.after });
      if (posted.conflict) throw new Error("ledger conflict");
      committed = true;
      // A payment the price had no room for (an amount above the price) is left out of the ledger; the answers keep what was typed.
      if (posted.posted.some(done => !done)) console.error(JSON.stringify({ event: "onboarding_ledger_entry_skipped" }));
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
