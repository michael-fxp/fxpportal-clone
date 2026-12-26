import { readPdfText } from "@fxp/cv-info-redact/text";
import type { PdfText } from "@fxp/cv-info-redact/text";
import { CV_PREFILL_UPLOADED, checkCvFile } from "@/lib/cv";
import { actorIdOf } from "@/lib/portal-context";
import { CV_IMPORT_MESSAGES, factFields, readCvFacts } from "@/lib/cv-import";
import type { CvFacts, CvImportField } from "@/lib/cv-import";
import { contactIntakeCv, ghlCurrentClub, isExplicitFreeAgent } from "@/lib/cv-prefill";
import { MAX_RECEIPT_BYTES, cleanFileName, sniffReceipt } from "@/lib/receipt";
import { inlineDisposition } from "@/lib/player-approvals";
import { CvError, readCv } from "./cv";
import { completeCvFacts, cvAiOffer } from "./cv-ai";
import type { CvAi } from "./cv-ai";
import { isOpen, ownContactOf, readAnswersRow } from "./cv-answers";
import { cvNotFound } from "./cv-files";
import { GHL_API_HOST, GHL_API_VERSION } from "./ghl";
import type { GhlConfig } from "./ghl";
import { intakeKeyOf } from "./cv-prefill";
import { readCapped } from "./onboarding";
import { isHeld } from "./held-players";
import type { OwnAccount } from "./own-contact";

/**
 * Issue #235: the player's own CV, uploaded to prefill the FXP CV form. It never becomes the CV: the CV stays on the FXP template (owner decision 1).
 * The file is kept in the private bucket under `cv-upload/<contact>/`, apart from `cv/` (the made CVs, which partners and the redaction read), and only admins open it (decision 5).
 * The key starts with the upload time in milliseconds, so the newest sorts last. The CV status does not move. Issue #619: the file's metadata names the account that uploaded it (`actorId`:
 * the guardian's own account when a guardian acts for the player) and one `cv.prefill_uploaded` audit row says the same, for the CV history and the activity log.
 */
export const CV_UPLOAD_KEY = /^cv-upload\/([A-Za-z0-9_-]{1,120})\/(\d{13})-[0-9a-f]{32}\.pdf$/;
export const cvUploadPrefix = (contactId: string) => `cv-upload/${contactId}/`;
export const newCvUploadKey = (contactId: string, now = Date.now()) => `${cvUploadPrefix(contactId)}${String(now).padStart(13, "0")}-${crypto.randomUUID().replaceAll("-", "")}.pdf`;

export type CvImportResult = {
  facts: CvFacts; found: CvImportField[];
  /** Issue #817: the facts a model read (absent when none). The form keeps them out of every autosave until the person confirms them. */ fromAi?: CvImportField[];
  /** Issue #817: the facts a model could still look for in the pre-call CV, only if the person asks for it (absent when none, or with the setting off). */ aiOffer?: CvImportField[];
};
const withAi = (facts: CvFacts, ruled: CvFacts): CvImportResult => { const fromAi = factFields(facts).filter(field => !(field in ruled)); return { facts, found: factFields(facts), ...(fromAi.length ? { fromAi } : {}) }; };
type ReadText = (bytes: Uint8Array) => Promise<PdfText>;

const REFUSED: Record<Exclude<PdfText, { ok: true }>["reason"], string> = {
  no_text_layer: CV_IMPORT_MESSAGES.noText, invalid_pdf: CV_IMPORT_MESSAGES.unreadable, unsupported_pdf: CV_IMPORT_MESSAGES.protected, too_large: CV_IMPORT_MESSAGES.tooLarge,
};

/**
 * POST /api/player/cv/upload: checks the PDF, reads its text layer and answers the facts found. A PDF with no usable text (a scan) is refused with 422 and is not kept (decision 3).
 * A readable PDF is kept for staff. The answers are not saved here: the browser fills the form's gaps and the player saves (decision 7). Only while the CV form is open.
 * Issue #817: with the admin setting on, `ai` reads the facts the rules missed, never a current club for a player recorded as a free agent.
 */
export async function importOwnCv(config: GhlConfig, database: D1Database, files: Pick<R2Bucket, "put"> | undefined, account: OwnAccount, file: File, options: { read?: ReadText; ai?: CvAi } = {}): Promise<CvImportResult> {
  const own = await ownContactOf(config, database, account);
  if (!isOpen((await readCv(database, own.contactId))?.status)) throw new CvError("Your CV form is not open right now.", 409);
  const checked = await checkCvFile(file);
  if (!checked.ok) throw new CvError(checked.message, checked.status);
  if (!files) { console.error(JSON.stringify({ event: "cv_storage_unconfigured" })); throw new CvError("CVs cannot be uploaded right now. Try again later.", 503); }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text: PdfText;
  try { text = await (options.read ?? readPdfText)(bytes); } catch { text = { ok: false, reason: "invalid_pdf" }; }
  if (!text.ok) {
    console.log(JSON.stringify({ event: "cv_import_refused", reason: text.reason }));
    throw new CvError(REFUSED[text.reason], 422);
  }
  const ruled = readCvFacts(text.rows);
  const now = Date.now(), key = newCvUploadKey(own.contactId, now), actor = actorIdOf(account);
  await files.put(key, bytes, { httpMetadata: { contentType: "application/pdf" }, customMetadata: { fileName: cleanFileName(file.name), accountId: account.id, actorId: actor } });
  try {
    await database.prepare("INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), actor, CV_PREFILL_UPLOADED, account.id, JSON.stringify({ contactId: own.contactId, key }), new Date(now).toISOString()).run();
  } catch { console.error(JSON.stringify({ event: "cv_prefill_upload_audit_failed" })); }
  const facts = await completeCvFacts(database, options.ai, { accountId: account.id, rows: text.rows, facts: ruled, freeAgent: isExplicitFreeAgent(ghlCurrentClub(own.contact, own.fields)) });
  return withAi(facts, ruled);
}

/**
 * Issue #334 (PR B): the hosts a pre-call CV PDF may be fetched from: GHL's own API host (its document downloads, the only host that gets the GHL token) and GHL's file
 * storage. HTTPS only; any other host, a redirect or a link with a user name or port is refused. Assumed, to confirm against a real `contact.intake_cv_upload` link.
 */
export const INTAKE_HOSTS: readonly { host: string; path?: string; token?: true }[] = [
  { host: GHL_API_HOST, path: "/documents/", token: true },
  { host: "storage.googleapis.com", path: "/msgsndr/" },
  { host: "msgsndr.storage.googleapis.com" },
  { host: "msgsndr-private.storage.googleapis.com" },
  { host: "assets.cdn.filesafe.space" },
];
/** The allowed host entry for a link, or undefined. */
export function intakeHostOf(url: string): (typeof INTAKE_HOSTS)[number] | undefined {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return undefined; }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) return undefined;
  return INTAKE_HOSTS.find(entry => parsed.hostname === entry.host && (!entry.path || parsed.pathname.startsWith(entry.path)));
}
export const INTAKE_TIMEOUT_MS = 5_000;
const NOTHING: CvImportResult = { facts: {}, found: [] };
const skip = (reason: string): CvImportResult => { console.log(JSON.stringify({ event: "cv_intake_import_skipped", reason })); return NOTHING; };

/**
 * POST /api/player/cv/import-intake: reads the pre-call CV PDF on the player's own contact and answers its facts, for the form to fill only its blank fields (the browser decides).
 * The link comes only from the contact (never the request). The route checks same origin, the player and the rate limit first; `ownContactOf` then checks the work gate (#366).
 * A closed form is 409; a form already saved (revision 1 or more) gets no facts. The fetch: an allowed host only, no redirect, 5 s, at most 10 MB, and the bytes must start as a
 * PDF. A file that cannot be used (not a PDF, a scan, password protected, a failed fetch) gives no facts and no error. An explicit "Free agent" on GHL keeps the club blank.
 * Issue #817: the form asks for this by itself when it opens, so the rules alone read the file then, and `aiOffer` says what a model could still look for. The model reads it only when the
 * person asked (`byPerson`, the button in the form); a form saved meanwhile still gets the facts then, since they fill only blank fields and wait for the person.
 * Decision 10: the first good fetch keeps one copy in `cv-upload/<contact>/` (`source: "intake"`, its key), for admins; a failed copy is logged and does not stop the import.
 */
export async function importIntakeCv(config: GhlConfig, database: D1Database, files: Pick<R2Bucket, "put" | "list"> | undefined, account: OwnAccount, options: { fetchImpl?: typeof fetch; read?: ReadText; ai?: CvAi; byPerson?: boolean } = {}): Promise<CvImportResult> {
  const own = await ownContactOf(config, database, account);
  const [cv, row] = await Promise.all([readCv(database, own.contactId), readAnswersRow(database, own.contactId)]);
  if (!isOpen(cv?.status)) throw new CvError("Your CV form is not open right now.", 409);
  if (row && row.revision > 0 && !options.byPerson) return NOTHING;
  const file = contactIntakeCv(own.contact, own.fields);
  if (!file) return NOTHING;
  const host = intakeHostOf(file.url);
  if (!host) return skip("host");
  let bytes: Uint8Array<ArrayBuffer> | undefined;
  try {
    const response = await (options.fetchImpl ?? fetch)(file.url, {
      redirect: "error", signal: AbortSignal.timeout(INTAKE_TIMEOUT_MS),
      // Only GHL's own API host gets the token; storage hosts get none.
      headers: host.token ? { Authorization: `Bearer ${config.token}`, Version: GHL_API_VERSION, Accept: "application/pdf" } : { Accept: "application/pdf" },
    });
    if (!response.ok) { await response.body?.cancel().catch(() => undefined); return skip("status"); }
    if (Number(response.headers.get("content-length") ?? 0) > MAX_RECEIPT_BYTES) { await response.body?.cancel().catch(() => undefined); return skip("too_large"); }
    bytes = await readCapped(response, MAX_RECEIPT_BYTES);
  } catch { return skip("fetch"); }
  if (!bytes) return skip("too_large");
  if (sniffReceipt(bytes.subarray(0, 16)) !== "pdf") return skip("not_pdf");
  if (files) await keepIntakeCopy(files, own.contactId, account.id, actorIdOf(account), file.fileName, await intakeKeyOf(own.contactId, file.url), bytes);
  let text: PdfText;
  try { text = await (options.read ?? readPdfText)(bytes); } catch { text = { ok: false, reason: "invalid_pdf" }; }
  if (!text.ok) return skip(text.reason);
  const ruled = readCvFacts(text.rows), freeAgent = isExplicitFreeAgent(ghlCurrentClub(own.contact, own.fields));
  if (freeAgent) delete ruled.currentClub;
  const read = { rows: text.rows, facts: ruled, freeAgent };
  if (options.byPerson) return withAi(await completeCvFacts(database, options.ai, { accountId: account.id, ...read }), ruled);
  const aiOffer = await cvAiOffer(database, options.ai, read);
  return { facts: ruled, found: factFields(ruled), ...(aiOffer.length ? { aiOffer } : {}) };
}

/** Keeps one copy of an intake PDF per file: skipped when an upload with the same key is already there. A failed list or put is logged only. */
async function keepIntakeCopy(files: Pick<R2Bucket, "put" | "list">, contactId: string, accountId: string, actorId: string, fileName: string, intakeKey: string, bytes: Uint8Array) {
  try {
    const listed = await files.list({ prefix: cvUploadPrefix(contactId), include: ["customMetadata"] } as R2ListOptions);
    if (listed.objects.some(object => object.customMetadata?.intakeKey === intakeKey)) return;
    await files.put(newCvUploadKey(contactId), bytes, { httpMetadata: { contentType: "application/pdf" }, customMetadata: { fileName: cleanFileName(fileName), accountId, actorId, source: "intake", intakeKey } });
  } catch { console.error(JSON.stringify({ event: "cv_intake_archive_failed" })); }
}

/** `source` is "intake" for the copy of the pre-call CV (issue #334), absent for "Upload my CV". */
export type UploadedCv = { key: string; fileName: string; uploadedAt: string; source?: "intake" };

/** The player's uploads, newest first. Only keys of the exact shape under this contact's folder. */
export async function listUploadedCvs(files: Pick<R2Bucket, "list"> | undefined, contactId: string): Promise<UploadedCv[]> {
  if (!files) return [];
  const listed = await files.list({ prefix: cvUploadPrefix(contactId), include: ["customMetadata"] } as R2ListOptions);
  return listed.objects
    .map(object => ({ object, match: CV_UPLOAD_KEY.exec(object.key) }))
    .filter(({ match }) => match?.[1] === contactId)
    .map(({ object, match }) => ({ key: object.key, fileName: object.customMetadata?.fileName || "cv.pdf", uploadedAt: new Date(Number(match![2])).toISOString(), ...(object.customMetadata?.source === "intake" ? { source: "intake" as const } : {}) }))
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
