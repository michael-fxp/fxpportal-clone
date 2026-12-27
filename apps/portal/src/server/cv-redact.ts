import { readPageSizes } from "@fxp/cv-info-redact/sizes";
import { PARTNER_PAGE_MAX_BYTES, PARTNER_TOTAL_MAX_BYTES, REDACTOR_VERSION, STORED_FAILURES, isPartnerKeyOf, isSha256, isStemOf, partnerPrefix, redactionStem, sha256Hex, uploadedCopyKey } from "@/lib/cv-redact";
import type { PartnerFailure, PartnerSection, StoredFailure } from "@/lib/cv-redact";
import { CvError, publicCv } from "./cv";
import type { CvRow } from "./cv";
import { CV_MESSAGES, checkCvFile } from "@/lib/cv";
import { CV_ATTACHED_NOTE, checkApprovedPdf } from "@/lib/cv-ghl-import";
import { readContactValues } from "./cv-contact-values";

/**
 * Partner CV without contact information (plan 0113). The Worker (binding CV_REDACT) removes contact text and draws boxes (`<stem>.pdf`, admins only); an admin prepares an image-only
 * partner copy from the pages they see, reviews that stored copy and confirms it. Partners get only a confirmed copy (`partnerCv`), never the original and never the Worker.
 * Logs: event names, codes and timings only; never a contact value, contact id or file name.
 */
export type RedactEnv = { DB: D1Database; PORTAL_FILES?: R2Bucket; CV_REDACT?: Fetcher };

const log = (event: string, extra: Record<string, unknown> = {}) => console.error(JSON.stringify({ event, ...extra }));
const WORKER = "https://cv-info-redact";
const STALE = "This CV has changed since this page loaded. Reload the page.";

export const currentVersion = async (database: D1Database, contactId: string) => (await database.prepare(`SELECT max(1, (SELECT COUNT(*) FROM player_cv_events ve WHERE ve.contact_id = ? AND ve.to_status = 'approved')) AS version`).bind(contactId).first<{ version: number }>())?.version ?? 1;

/** The stem of a partner copy an admin uploaded (issue #742): by the copy's own bytes, not by the contact values, so a new upload is a new candidate and a changed phone number is not. */
const uploadedStem = (row: Pick<CvRow, "contact_id" | "file_key">, version: number, sha256: string) => redactionStem(row.contact_id, version, `${row.file_key}#${sha256}`, []);

/** The candidate stem for this approved CV now: the newest uploaded partner copy, else the Worker's redacted copy. Null when the contact values cannot be read. */
export async function candidateStem(env: Pick<RedactEnv, "DB" | "PORTAL_FILES">, row: Pick<CvRow, "contact_id" | "file_key">, version: number) {
  if (!row.file_key) return null;
  const uploaded = (await env.PORTAL_FILES?.head(uploadedCopyKey(row.contact_id, version)))?.customMetadata?.sha256;
  if (uploaded) return { stem: await uploadedStem(row, version, uploaded), values: [], uploaded: true };
  const values = await readContactValues(env.DB, row.contact_id);
  return values ? { stem: await redactionStem(row.contact_id, version, row.file_key, values), values, uploaded: false } : null;
}

/** Conditional put: never replaces. `null` from R2 means it was already there, which counts as stored. */
const putOnce = (files: R2Bucket, key: string, body: ArrayBuffer | string, options: R2PutOptions = {}) => files.put(key, body, { ...options, onlyIf: { etagDoesNotMatch: "*" } });

/**
 * Makes the redacted copy of the current approved CV if it is not there yet. Never throws. Stores `<stem>.pdf` on success or `<stem>.failed` for a refusal that
 * would repeat; anything else (other 5xx, timeout, version mismatch, missing binding) writes nothing, so the next trigger retries.
 */
export async function getRedactedCv(env: RedactEnv, contactId: string, version: number, { timeoutMs = 25000 }: { timeoutMs?: number } = {}): Promise<void> {
  const started = Date.now();
  try {
    const files = env.PORTAL_FILES, row = await publicCv(env.DB, contactId, version);
    if (!files || !row?.file_key) return;
    const candidate = await candidateStem(env, row, version);
    if (!candidate) { log("cv_redact_failed", { code: "values_unavailable" }); return; }
    if (candidate.uploaded) return;
    if (await files.head(`${candidate.stem}.pdf`) || await files.head(`${candidate.stem}.failed`)) return;
    if (!env.CV_REDACT) { log("cv_redact_failed", { code: "unconfigured" }); return; }
    const original = await files.get(row.file_key);
    if (!original) { log("cv_redact_failed", { code: "no_file" }); return; }
    const form = new FormData();
    form.append("file", new File([await original.arrayBuffer()], "cv.pdf", { type: "application/pdf" }));
    form.append("values", JSON.stringify(candidate.values));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const answer = await Promise.race([
      env.CV_REDACT.fetch(`${WORKER}/redact`, { method: "POST", body: form, signal: AbortSignal.timeout(timeoutMs) }),
      new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Error("timeout")), timeoutMs); }),
    ]).finally(() => clearTimeout(timer));
    if (answer.headers.get("x-redactor-version") !== String(REDACTOR_VERSION)) { await answer.body?.cancel(); log("cv_redact_version_mismatch"); return; }
    if (answer.status === 200) {
      const bytes = await answer.arrayBuffer(), pages = answer.headers.get("x-page-sizes") ?? "";
      if (!validSizes(pages)) { log("cv_redact_failed", { code: "bad_answer" }); return; }
      await putOnce(files, `${candidate.stem}.pdf`, bytes, { httpMetadata: { contentType: "application/pdf" }, customMetadata: { sha256: await sha256Hex(bytes), pages } });
      log("cv_redact_stored", { ms: Date.now() - started });
      return;
    }
    const code = ((await answer.json().catch(() => ({}))) as { error?: unknown }).error;
    const stored = (answer.status === 413 && code === "too_large") || (answer.status === 422 && (code === "no_text_layer" || code === "invalid_pdf" || code === "unsupported_pdf")) || (answer.status === 500 && code === "redaction_incomplete");
    log("cv_redact_failed", { code: typeof code === "string" ? code : `http_${answer.status}` });
    if (stored) await putOnce(files, `${candidate.stem}.failed`, String(code), { httpMetadata: { contentType: "text/plain" } });
  } catch { log("cv_redact_failed", { code: "error" }); }
}

/** `X-Page-Sizes`: a JSON list of [width, height] in pt, 1 to 20 pages. */
function validSizes(text: string): boolean {
  try { const sizes = JSON.parse(text) as unknown; return Array.isArray(sizes) && sizes.length > 0 && sizes.length <= 20 && sizes.every(size => Array.isArray(size) && size.length === 2 && size.every(n => typeof n === "number" && n > 0 && n < 14400)); } catch { return false; }
}
export const pageCount = (pages: string | undefined) => { try { const sizes = JSON.parse(pages ?? "") as unknown; return Array.isArray(sizes) ? sizes.length : 0; } catch { return 0; } };

type Pointer = { confirmation_id: string; stem: string; partner_key: string; sha256: string; confirmed_by: string; confirmed_at: string; by_name: string | null };
const readPointer = (database: D1Database, contactId: string, version: number) => database.prepare("SELECT c.*, a.name AS by_name FROM cv_partner_copies c LEFT JOIN account a ON a.id = c.confirmed_by WHERE c.contact_id = ? AND c.version = ?").bind(contactId, version).first<Pointer>();
const stemRejected = async (database: D1Database, stem: string) => Boolean(await database.prepare("SELECT 1 AS x FROM cv_partner_rejections WHERE stem = ?").bind(stem).first());
const copyRejected = async (database: D1Database, contactId: string, sha256: string) => Boolean(await database.prepare("SELECT 1 AS x FROM cv_partner_rejected_copies WHERE contact_id = ? AND sha256 = ?").bind(contactId, sha256).first());

/** The pointer when partners may see it: right prefix, object present with the pointer's sha256, stem not rejected, bytes not rejected. Throws on a read error. */
async function validPointer(env: RedactEnv, contactId: string, version: number, pointer: Pointer | null) {
  if (!pointer || !env.PORTAL_FILES || !isPartnerKeyOf(pointer.partner_key, contactId, version)) return null;
  if (await stemRejected(env.DB, pointer.stem) || await copyRejected(env.DB, contactId, pointer.sha256)) return null;
  const head = await env.PORTAL_FILES.head(pointer.partner_key);
  return head?.customMetadata?.sha256 === pointer.sha256 ? pointer : null;
}

/** The confirmed partner copy partners see for this approved CV, or null (not available). Reads D1 and R2 only: never the contact values, never the Worker. Throws on a read error. */
export async function partnerCv(env: RedactEnv, contactId: string, version: number): Promise<R2ObjectBody | null> {
  const pointer = await validPointer(env, contactId, version, await readPointer(env.DB, contactId, version));
  if (!pointer) return null;
  const object = await env.PORTAL_FILES!.get(pointer.partner_key);
  if (!object) return null;
  if (object.customMetadata?.sha256 !== pointer.sha256) { await object.body.cancel().catch(() => undefined); return null; }
  return object;
}

/**
 * Owner decision, 18 Dec 2026: a CV staff attached (issue #488) that the Worker refused for having no text layer (an image-only PDF) can never get a partner copy, so the
 * hosted link shows it as it is, contact details included. An imported CV, any other refusal or no answer yet is not shown. Issue #742: nor is a CV with an uploaded partner copy
 * (its note differs, or its candidate is that copy): it is shown only as the confirmed copy.
 */
async function attachedImageCv(env: RedactEnv, row: Pick<CvRow, "contact_id" | "file_key">, version: number) {
  const approval = await env.DB.prepare("SELECT note FROM player_cv_events WHERE contact_id = ? AND to_status = 'approved' ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(row.contact_id).first<{ note: string | null }>();
  if (approval?.note !== CV_ATTACHED_NOTE || !env.PORTAL_FILES) return false;
  const candidate = await candidateStem(env, row, version);
  if (!candidate) return false;
  const state = await stemState(env.PORTAL_FILES, candidate.stem);
  return state.state === "failed" && state.reason === "no_text_layer";
}

/** The file the hosted link /cv/<id> serves for this approved CV: a portal CV's own file, else the confirmed partner copy, else a staff-attached image-only CV; null when none. Throws on a read error. */
export async function hostedCv(env: RedactEnv, cv: CvRow & { version: number; portal_flow: number }): Promise<R2ObjectBody | null> {
  if (cv.portal_flow === 1) return cv.file_key ? await env.PORTAL_FILES?.get(cv.file_key) ?? null : null;
  const copy = await partnerCv(env, cv.contact_id, cv.version);
  if (copy || !cv.file_key || !await attachedImageCv(env, cv, cv.version)) return copy;
  return await env.PORTAL_FILES!.get(cv.file_key) ?? null;
}

/**
 * Issue #652: whether `hostedCv` would find a file for this approved CV, answered from heads and rows without reading any file (a portal CV's file is present; a confirmed partner copy
 * is ready; or a staff-attached image-only CV's file is present). Same answer as `Boolean(await hostedCv(...))`. Throws on a read error.
 */
export async function hostedCvAvailable(env: RedactEnv, cv: Pick<CvRow, "contact_id" | "file_key"> & { version: number; portal_flow: number }): Promise<boolean> {
  if (cv.portal_flow === 1) return Boolean(cv.file_key && await env.PORTAL_FILES?.head(cv.file_key));
  if (await partnerCvReady(env, cv.contact_id, cv.version)) return true;
  return Boolean(cv.file_key && await attachedImageCv(env, cv, cv.version) && await env.PORTAL_FILES!.head(cv.file_key));
}

/** Issue #268, slice B: whether partners may see a confirmed copy of this approved CV now (the same checks as `partnerCv`, without reading the file). Throws on a read error. */
export const partnerCvReady = async (env: RedactEnv, contactId: string, version: number) => Boolean(await validPointer(env, contactId, version, await readPointer(env.DB, contactId, version)));

/** What `<stem>` holds now: the redacted copy (`.pdf` wins), a stored failure, or nothing yet. */
async function stemState(files: R2Bucket, stem: string): Promise<{ state: "ready"; sha256?: string; pages?: string } | { state: "failed"; reason: StoredFailure } | { state: "pending" }> {
  const pdf = await files.head(`${stem}.pdf`);
  if (pdf) return { state: "ready", sha256: pdf.customMetadata?.sha256, pages: pdf.customMetadata?.pages };
  const failed = await files.get(`${stem}.failed`);
  if (!failed) return { state: "pending" };
  const code = await failed.text();
  return { state: "failed", reason: (STORED_FAILURES as readonly string[]).includes(code) ? code as StoredFailure : "invalid_pdf" };
}

/**
 * The Partner copy section of CV Review for an approved CV, and whether a trigger should start (neither `.pdf` nor `.failed` for the candidate). Null on a D1 or R2 read error (no section, logged).
 */
export async function readPartnerSection(env: RedactEnv, row: CvRow, adminId: string): Promise<{ section: PartnerSection; trigger?: { contactId: string; version: number } } | null> {
  try {
    if (row.status !== "approved" || !env.PORTAL_FILES) return null;
    const contactId = row.contact_id, version = await currentVersion(env.DB, contactId), pointer = await readPointer(env.DB, contactId, version);
    const valid = await validPointer(env, contactId, version, pointer), section: PartnerSection = {};
    if (pointer) section.pointerConfirmationId = pointer.confirmation_id;
    if (valid) section.published = { confirmationId: valid.confirmation_id, stem: valid.stem, key: valid.partner_key, sha256: valid.sha256, by: valid.by_name ?? "an admin", at: valid.confirmed_at };
    const candidate = await candidateStem(env, row, version);
    if (!candidate) { log("cv_redact_failed", { code: "values_unavailable" }); section.valuesUnavailable = true; return { section }; }
    if (valid && valid.stem === candidate.stem) return { section };
    const stem = candidate.stem;
    if (await stemRejected(env.DB, stem)) { section.candidate = { stem, state: "failed", reason: "rejected" }; return { section }; }
    const state = await stemState(env.PORTAL_FILES, stem);
    if (state.state === "failed") { section.candidate = { stem, state: "failed", reason: state.reason as PartnerFailure, ...(await attachedImageCv(env, row, version) ? { shownAsIs: true } : {}) }; return { section }; }
    if (state.state === "pending") { section.candidate = { stem, state: "pending" }; return { section, trigger: { contactId, version } }; }
    const prepared = await env.DB.prepare("SELECT partner_key, sha256, reviewed_at FROM cv_partner_prepared WHERE stem = ? AND prepared_by = ? ORDER BY prepared_at DESC, rowid DESC LIMIT 1").bind(stem, adminId).first<{ partner_key: string; sha256: string; reviewed_at: string | null }>();
    section.candidate = { stem, state: "ready", ...(state.sha256 ? { sha256: state.sha256 } : {}), ...(prepared ? { prepared: { key: prepared.partner_key, sha256: prepared.sha256, reviewed: Boolean(prepared.reviewed_at) } } : {}) };
    return { section };
  } catch { log("cv_partner_section_failed"); return null; }
}

/* ---------- A partner copy an admin uploads (issue #742) ---------- */

export const PARTNER_UPLOAD_MESSAGES = {
  protected: "The partner copy is password protected. Choose a PDF without a password.",
  unreadable: "The partner copy could not be read. Choose a PDF with 1 to 20 pages.",
  same: "The partner copy is the same file as the CV. Choose the copy with the contact details blacked out.",
  rejected: "This partner copy was marked as not clean. Upload a corrected copy.",
  storage: "The partner copy could not be stored. Try again.",
} as const;
export type PartnerUpload = { bytes: ArrayBuffer; sha256: string; pages: string };

/** Checks an uploaded partner copy before anything is stored: a PDF of at most 10 MB, no password, 1 to 20 pages, and not the CV itself (`original`). */
export async function readPartnerUpload(file: File, original: ArrayBuffer): Promise<PartnerUpload> {
  const checked = await checkCvFile(file);
  if (!checked.ok) throw new CvError(`Partner copy: ${checked.message}`, checked.status);
  const bytes = await file.arrayBuffer(), problem = checkApprovedPdf(new Uint8Array(bytes));
  if (problem === "protected") throw new CvError(PARTNER_UPLOAD_MESSAGES.protected, 422);
  if (problem) throw new CvError(`Partner copy: ${problem === "too_large" ? CV_MESSAGES.tooLarge : CV_MESSAGES.content}`, problem === "too_large" ? 413 : 415);
  const sha256 = await sha256Hex(bytes);
  if (sha256 === await sha256Hex(original)) throw new CvError(PARTNER_UPLOAD_MESSAGES.same, 422);
  const pages = JSON.stringify(await readPageSizes(new Uint8Array(bytes)));
  if (!validSizes(pages)) throw new CvError(PARTNER_UPLOAD_MESSAGES.unreadable, 422);
  return { bytes, sha256, pages };
}

/** Makes `upload` the candidate of this approval. It takes the place of the Worker's redacted copy, so an admin still prepares, reviews and confirms it before partners see it. */
export async function storePartnerUpload(env: Pick<RedactEnv, "DB" | "PORTAL_FILES">, row: Pick<CvRow, "contact_id" | "file_key">, version: number, upload: PartnerUpload) {
  if (!env.PORTAL_FILES || !row.file_key) throw new CvError(PARTNER_UPLOAD_MESSAGES.storage, 503);
  const stem = await uploadedStem(row, version, upload.sha256);
  if (await stemRejected(env.DB, stem)) throw new CvError(PARTNER_UPLOAD_MESSAGES.rejected, 409);
  await putOnce(env.PORTAL_FILES, `${stem}.pdf`, upload.bytes, { httpMetadata: { contentType: "application/pdf" }, customMetadata: { sha256: upload.sha256, pages: upload.pages } });
  await env.PORTAL_FILES.put(uploadedCopyKey(row.contact_id, version), upload.sha256, { httpMetadata: { contentType: "text/plain" }, customMetadata: { sha256: upload.sha256 } });
  log("cv_partner_uploaded");
}

/** POST …/redaction/upload: an admin's own blacked-out copy of an approved CV, for one the Worker cannot redact or whose copy was not clean. One audit row. */
export async function uploadPartnerCopy(env: RedactEnv, row: CvRow, version: number, adminId: string, file: File) {
  const original = await env.PORTAL_FILES?.get(row.file_key ?? "");
  if (!original) throw new CvError(PARTNER_UPLOAD_MESSAGES.storage, 503);
  await storePartnerUpload(env, row, version, await readPartnerUpload(file, await original.arrayBuffer()));
  await env.DB.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json) VALUES (?, ?, 'cv.partner_uploaded', ?, ?)")
    .bind(crypto.randomUUID(), adminId, row.player_account_id, JSON.stringify({ contactId: row.contact_id })).run().catch(() => log("cv_partner_upload_audit_failed"));
  return { uploaded: true };
}

/* ---------- Admin actions (routes under /api/cv-review/<id>/) ---------- */

/** What every admin route checks first: the CV is approved, and the version is the current one. */
export async function approvedFor(env: RedactEnv, row: CvRow | null) {
  if (!row) throw new CvError("CV not found.", 404);
  if (row.status !== "approved" || !row.file_key) throw new CvError(STALE, 409);
  const version = await currentVersion(env.DB, row.contact_id);
  return { row, version };
}

/** The current candidate stem, or a 409 when `stem` is not it (or the values cannot be read). */
async function requireCandidate(env: RedactEnv, row: CvRow, version: number, stem: unknown) {
  if (!isStemOf(stem, row.contact_id, version)) throw new CvError(STALE, 409);
  const candidate = await candidateStem(env, row, version);
  if (!candidate || candidate.stem !== stem) throw new CvError(STALE, 409);
  return stem;
}

/** GET …/redacted?stem=: the candidate's redacted copy (admins only). */
export async function redactedCopy(env: RedactEnv, row: CvRow, version: number, stem: string | null) {
  const current = await requireCandidate(env, row, version, stem);
  const object = await env.PORTAL_FILES?.get(`${current}.pdf`);
  return object ?? null;
}

/** GET …/partner-copy?key=[&stem=]: a prepared copy or the published one. A prepared copy fetched with its stem sets `fetched_at` on this admin's row only. */
export async function partnerCopyFor(env: RedactEnv, row: CvRow, version: number, adminId: string, key: string | null, stem: string | null) {
  if (!isPartnerKeyOf(key, row.contact_id, version) || !env.PORTAL_FILES) return null;
  const pointer = await readPointer(env.DB, row.contact_id, version);
  const isPublished = pointer?.partner_key === key && (!stem || stem === pointer.stem);
  if (!isPublished) {
    if (!stem || !isStemOf(stem, row.contact_id, version)) return null;
    const prepared = await env.DB.prepare("SELECT 1 AS x FROM cv_partner_prepared WHERE partner_key = ? AND stem = ? AND prepared_by = ?").bind(key, stem, adminId).first();
    if (!prepared) return null;
  }
  const object = await env.PORTAL_FILES.get(key);
  if (!object) return null;
  if (!isPublished) await env.DB.prepare("UPDATE cv_partner_prepared SET fetched_at = coalesce(fetched_at, ?) WHERE partner_key = ? AND stem = ? AND prepared_by = ?").bind(new Date().toISOString(), key, stem, adminId).run();
  return object;
}

/** POST …/redaction/prepare: the admin's rendered pages, assembled by the Worker into an image-only PDF and stored at its own hash. */
export async function preparePartnerCopy(env: RedactEnv, row: CvRow, version: number, adminId: string, form: FormData) {
  const stem = await requireCandidate(env, row, version, form.get("stem")), sha256 = form.get("sha256");
  const files = env.PORTAL_FILES;
  if (!files) throw new CvError("The partner copy could not be prepared. Try again.", 503);
  const head = await files.head(`${stem}.pdf`);
  if (!head || !isSha256(sha256) || head.customMetadata?.sha256 !== sha256) throw new CvError(STALE, 409);
  const pages = form.getAll("pages"), sizes = head.customMetadata?.pages ?? "";
  if (!pages.length || pages.length !== pageCount(sizes) || pages.some(page => typeof page === "string")) throw new CvError(STALE, 409);
  const images = pages as File[];
  if (images.some(page => page.size > PARTNER_PAGE_MAX_BYTES) || images.reduce((sum, page) => sum + page.size, 0) > PARTNER_TOTAL_MAX_BYTES) throw new CvError("The pages are too large.", 413);
  if (!env.CV_REDACT) { log("cv_redact_failed", { code: "unconfigured" }); throw new CvError("The partner copy could not be prepared. Try again.", 503); }
  const body = new FormData();
  for (const [index, page] of images.entries()) body.append("pages", new File([await page.arrayBuffer()], `page-${index + 1}.jpg`, { type: "image/jpeg" }));
  body.append("sizes", sizes);
  const answer = await env.CV_REDACT.fetch(`${WORKER}/assemble`, { method: "POST", body, signal: AbortSignal.timeout(25000) });
  if (answer.headers.get("x-redactor-version") !== String(REDACTOR_VERSION)) { await answer.body?.cancel(); log("cv_redact_version_mismatch"); throw new CvError("The partner copy could not be prepared. Try again.", 502); }
  if (answer.status !== 200) { await answer.body?.cancel(); log("cv_redact_failed", { code: `assemble_${answer.status}` }); throw new CvError("The partner copy could not be prepared. Try again.", 502); }
  const bytes = await answer.arrayBuffer(), hash = await sha256Hex(bytes), key = `${partnerPrefix(row.contact_id, version)}${hash.slice(0, 16)}.pdf`;
  await putOnce(files, key, bytes, { httpMetadata: { contentType: "application/pdf" }, customMetadata: { sha256: hash } });
  const stored = await files.head(key);
  if (stored?.customMetadata?.sha256 !== hash) throw new CvError("The partner copy could not be prepared. Try again.", 409);
  await env.DB.prepare("INSERT INTO cv_partner_prepared(partner_key,stem,sha256,prepared_by,prepared_at) VALUES (?,?,?,?,?) ON CONFLICT (partner_key, stem, prepared_by) DO NOTHING").bind(key, stem, hash, adminId, new Date().toISOString()).run();
  return { key, sha256: hash };
}

const bodyOf = (body: unknown) => (body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {});

/** POST …/redaction/reviewed {key, sha256, stem}: this admin has seen every page of their stored prepared copy (after its GET). */
export async function markReviewed(env: RedactEnv, row: CvRow, version: number, adminId: string, input: unknown) {
  const { key, sha256, stem } = bodyOf(input);
  const current = await requireCandidate(env, row, version, stem);
  if (!isPartnerKeyOf(key, row.contact_id, version) || !isSha256(sha256)) throw new CvError(STALE, 409);
  const result = await env.DB.prepare("UPDATE cv_partner_prepared SET reviewed_at = ? WHERE partner_key = ? AND sha256 = ? AND stem = ? AND prepared_by = ? AND fetched_at IS NOT NULL").bind(new Date().toISOString(), key, sha256, current, adminId).run();
  if (result.meta.changes !== 1) throw new CvError(STALE, 409);
  return { reviewed: true };
}

/** POST …/redaction/confirm {key, sha256, expectedConfirmationId}: one D1 statement, so a reject or another Confirm in between makes it a 409. */
export async function confirmPartnerCopy(env: RedactEnv, row: CvRow, version: number, adminId: string, input: unknown) {
  const { key, sha256, expectedConfirmationId } = bodyOf(input);
  if (!isPartnerKeyOf(key, row.contact_id, version) || !isSha256(sha256) || !(expectedConfirmationId === null || typeof expectedConfirmationId === "string")) throw new CvError(STALE, 409);
  const candidate = await candidateStem(env, row, version);
  if (!candidate) throw new CvError(STALE, 409);
  const contactId = row.contact_id, id = crypto.randomUUID(), at = new Date().toISOString(), expected = expectedConfirmationId;
  // ?1 contact, ?2 version, ?3 new confirmation id, ?4 admin, ?5 time, ?6 key, ?7 sha256, ?8 candidate stem, ?9 expected pointer id (or null).
  const result = await env.DB.prepare(`INSERT INTO cv_partner_copies(contact_id,version,confirmation_id,stem,partner_key,sha256,confirmed_by,confirmed_at)
      SELECT ?1,?2,?3,p.stem,p.partner_key,p.sha256,?4,?5 FROM cv_partner_prepared p
      WHERE p.partner_key = ?6 AND p.sha256 = ?7 AND p.stem = ?8 AND p.prepared_by = ?4 AND p.reviewed_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM cv_partner_rejections r WHERE r.stem = p.stem)
        AND NOT EXISTS (SELECT 1 FROM cv_partner_rejected_copies x WHERE x.contact_id = ?1 AND x.sha256 = p.sha256)
        AND ((?9 IS NULL AND NOT EXISTS (SELECT 1 FROM cv_partner_copies c WHERE c.contact_id = ?1 AND c.version = ?2)) OR EXISTS (SELECT 1 FROM cv_partner_copies c WHERE c.contact_id = ?1 AND c.version = ?2 AND c.confirmation_id = ?9))
      ON CONFLICT (contact_id, version) DO UPDATE SET confirmation_id = excluded.confirmation_id, stem = excluded.stem, partner_key = excluded.partner_key, sha256 = excluded.sha256, confirmed_by = excluded.confirmed_by, confirmed_at = excluded.confirmed_at
      WHERE cv_partner_copies.confirmation_id = ?9`)
    .bind(contactId, version, id, adminId, at, key, sha256, candidate.stem, expected).run();
  if (result.meta.changes !== 1) throw new CvError(STALE, 409);
  log("cv_redact_confirmed");
  return { confirmationId: id };
}

/** POST …/redaction/reject: Not clean, on the candidate stem or on the published copy. Never deleted; a rejected stem stays rejected. */
export async function rejectPartnerCopy(env: RedactEnv, row: CvRow, version: number, adminId: string, input: unknown) {
  const body = bodyOf(input), contactId = row.contact_id, at = new Date().toISOString();
  if (body.target === "candidate") {
    const stem = await requireCandidate(env, row, version, body.stem);
    const result = await env.DB.prepare("INSERT INTO cv_partner_rejections(stem,rejected_by,rejected_at) SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM cv_partner_copies WHERE contact_id = ? AND version = ? AND stem = ?) ON CONFLICT (stem) DO NOTHING")
      .bind(stem, adminId, at, contactId, version, stem).run();
    if (result.meta.changes !== 1 && !(await stemRejected(env.DB, stem) && !(await env.DB.prepare("SELECT 1 AS x FROM cv_partner_copies WHERE contact_id = ? AND version = ? AND stem = ?").bind(contactId, version, stem).first()))) throw new CvError(STALE, 409);
    log("cv_redact_rejected");
    return { rejected: true };
  }
  if (body.target === "published" && typeof body.confirmationId === "string") {
    const where = "FROM cv_partner_copies WHERE contact_id = ? AND version = ? AND confirmation_id = ?", values = [contactId, version, body.confirmationId];
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO cv_partner_rejections(stem,rejected_by,rejected_at) SELECT stem,?,? ${where} ON CONFLICT (stem) DO NOTHING`).bind(adminId, at, ...values),
      env.DB.prepare(`INSERT INTO cv_partner_rejected_copies(contact_id,sha256) SELECT contact_id,sha256 ${where} ON CONFLICT (contact_id, sha256) DO NOTHING`).bind(...values),
    ]);
    // Both inserts were conditional on this pointer; if another Confirm replaced it, nothing was written for it.
    const still = await env.DB.prepare(`SELECT stem, sha256 ${where}`).bind(...values).first<{ stem: string; sha256: string }>();
    if (!still || !(await stemRejected(env.DB, still.stem)) || !(await copyRejected(env.DB, contactId, still.sha256))) throw new CvError(STALE, 409);
    log("cv_redact_rejected");
    return { rejected: true };
  }
  throw new CvError("Choose what is not clean.", 400);
}
