import { readPdfText } from "@fxp/cv-info-redact/text";
import type { PdfText } from "@fxp/cv-info-redact/text";
import { checkCvFile } from "@/lib/cv";
import { CV_IMPORT_MESSAGES, factFields, readCvFacts } from "@/lib/cv-import";
import type { CvFacts, CvImportField } from "@/lib/cv-import";
import { cleanFileName } from "@/lib/receipt";
import { inlineDisposition } from "@/lib/player-approvals";
import { CvError, readCv } from "./cv";
import { isOpen, ownContactOf, readAnswersRow } from "./cv-answers";
import { cvNotFound } from "./cv-files";
import type { GhlConfig } from "./ghl";
import { isHeld } from "./held-players";
import type { OwnAccount } from "./own-contact";

/**
 * Issue #235: the player's own CV, uploaded to prefill the FXP CV form. It never becomes the CV: the CV stays on the FXP template (owner decision 1).
 * The file is kept in the private bucket under `cv-upload/<contact>/`, apart from `cv/` (the made CVs, which partners and the redaction read), and only admins open it (decision 5).
 * The key starts with the upload time in milliseconds, so the newest sorts last. Nothing is written to D1 and the CV status does not move.
 */
export const CV_UPLOAD_KEY = /^cv-upload\/([A-Za-z0-9_-]{1,120})\/(\d{13})-[0-9a-f]{32}\.pdf$/;
export const cvUploadPrefix = (contactId: string) => `cv-upload/${contactId}/`;
export const newCvUploadKey = (contactId: string, now = Date.now()) => `${cvUploadPrefix(contactId)}${String(now).padStart(13, "0")}-${crypto.randomUUID().replaceAll("-", "")}.pdf`;

export type CvImportResult = { facts: CvFacts; found: CvImportField[] };
type ReadText = (bytes: Uint8Array) => Promise<PdfText>;

const REFUSED: Record<Exclude<PdfText, { ok: true }>["reason"], string> = {
  no_text_layer: CV_IMPORT_MESSAGES.noText, invalid_pdf: CV_IMPORT_MESSAGES.unreadable, unsupported_pdf: CV_IMPORT_MESSAGES.protected, too_large: CV_IMPORT_MESSAGES.tooLarge,
};

/**
 * POST /api/player/cv/upload: checks the PDF, reads its text layer and answers the facts found. A PDF with no usable text (a scan) is refused with 422 and is not kept (decision 3).
 * A readable PDF is kept for staff. The answers are not saved here: the browser fills the form's gaps and the player saves (decision 7). Only while the CV form is open.
 */
export async function importOwnCv(config: GhlConfig, database: D1Database, files: Pick<R2Bucket, "put"> | undefined, account: OwnAccount, file: File, read: ReadText = readPdfText): Promise<CvImportResult> {
  const own = await ownContactOf(config, database, account);
  const [cv, row] = await Promise.all([readCv(database, own.contactId), readAnswersRow(database, own.contactId)]);
  if (!isOpen(cv?.status, row?.portal_flow === 1)) throw new CvError("Your CV form is not open right now.", 409);
  const checked = await checkCvFile(file);
  if (!checked.ok) throw new CvError(checked.message, checked.status);
  if (!files) { console.error(JSON.stringify({ event: "cv_storage_unconfigured" })); throw new CvError("CVs cannot be uploaded right now. Try again later.", 503); }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text: PdfText;
  try { text = await read(bytes); } catch { text = { ok: false, reason: "invalid_pdf" }; }
  if (!text.ok) {
    console.log(JSON.stringify({ event: "cv_import_refused", reason: text.reason }));
    throw new CvError(REFUSED[text.reason], 422);
  }
  const facts = readCvFacts(text.rows);
  await files.put(newCvUploadKey(own.contactId), bytes, { httpMetadata: { contentType: "application/pdf" }, customMetadata: { fileName: cleanFileName(file.name), accountId: account.id } });
  return { facts, found: factFields(facts) };
}

export type UploadedCv = { key: string; fileName: string; uploadedAt: string };

/** The player's uploads, newest first. Only keys of the exact shape under this contact's folder. */
export async function listUploadedCvs(files: Pick<R2Bucket, "list"> | undefined, contactId: string): Promise<UploadedCv[]> {
  if (!files) return [];
  const listed = await files.list({ prefix: cvUploadPrefix(contactId), include: ["customMetadata"] } as R2ListOptions);
  return listed.objects
    .map(object => ({ object, match: CV_UPLOAD_KEY.exec(object.key) }))
    .filter(({ match }) => match?.[1] === contactId)
    .map(({ object, match }) => ({ key: object.key, fileName: object.customMetadata?.fileName || "cv.pdf", uploadedAt: new Date(Number(match![2])).toISOString() }))
    .sort((a, b) => b.key.localeCompare(a.key));
}

/** Staff reads of the player's uploads: none while the player is held, as `readStaffCv`. */
export async function staffUploadedCvs(database: D1Database, files: Pick<R2Bucket, "list"> | undefined, contactId: string) {
  return await isHeld(database, contactId) ? [] : listUploadedCvs(files, contactId);
}

const HEADERS = {
  "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow, noarchive", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; frame-ancestors 'self'",
} as const;

/** GET /api/cv-review/[id]/upload: the newest upload, inline, for an admin only (the route checks the role first). A 404 for anything else. */
export async function serveUploadedCv(database: D1Database, files: Pick<R2Bucket, "list" | "get"> | undefined, contactId: string): Promise<Response> {
  const [latest] = await staffUploadedCvs(database, files, contactId);
  if (!files || !latest) return cvNotFound();
  const object = await files.get(latest.key).catch(() => null);
  if (!object) return cvNotFound();
  if (object.httpMetadata?.contentType !== "application/pdf") { await object.body.cancel().catch(() => undefined); return cvNotFound(); }
  return new Response(object.body, { headers: { ...HEADERS, "content-type": "application/pdf", "content-disposition": inlineDisposition(latest.fileName), "content-length": String(object.size) } });
}
