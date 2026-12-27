import { CV_ATTACHED_NOTE, CV_ATTACHED_WITH_COPY_NOTE, CV_IMPORTED_NOTE, CV_IMPORT_BATCH, CV_IMPORT_MAX_BYTES, CV_IMPORT_MAX_REDIRECTS, CV_IMPORT_TIMEOUT_MS, checkApprovedPdf, cvFetchPlan, cvImportHostAllowed, cvRedirectAllowed, driveConfirmUrl, isGoogleSignIn, linkHost, looksPrivate } from "@/lib/cv-ghl-import";
import type { CvImportCounts, CvImportFailed, CvImportFailure, CvImportReport } from "@/lib/cv-ghl-import";
import { CV_MESSAGES, checkCvFile } from "@/lib/cv";
import { cleanFileName } from "@/lib/receipt";
import { rowToPlayer } from "./players-store";
import { CvError, afterAttach, createApprovedCv } from "./cv";
import { currentVersion, readPartnerUpload, storePartnerUpload } from "./cv-redact";
import type { AfterApprove } from "./cv";
import { newCvKey } from "./cv-files";
import { notHeldSql, waitingForFundsSql } from "./held-players";

/*
 * Issue #488 (epic #474 W3, owner decision 2, 8 Dec 2026): existing players' approved CVs. "Import approved CVs" (Players › Import from GHL) fetches the PDF of each player's
 * GHL "Approved CV Link" (`cvUrl` of the Players snapshot in D1; GHL itself is not called and never written) and stores it as the approved CV. "Attach approved CV" (CV Review)
 * is the staff fallback for a failed or missing link. Both only add a CV for a contact with no CV row: never a replace or a delete, and a rerun adds nothing twice.
 * Neither sends an email, a WhatsApp message or an in-app notice. Logs and audit rows carry event names, counts and contact ids only, never emails, names or links.
 * Google Drive and Docs links (198 and 3 of 234 on staging) are fetched through Google's download and export addresses (`cvFetchPlan`).
 * The partner copy (plan 0113): an attach starts it as an admin's approval does; a bulk import does not start 25 at once, and the CV Review page starts it when staff open the
 * approved CV, as for any approved CV whose copy is not there yet. Partners only ever see a copy an admin confirmed, so nothing reaches them sooner either way.
 * Issue #667: the GHL CV Link is switched to the hosted link by the caller's hook after each approval (`switchCvLinkAfter`), which writes GHL only when the hosted link shows the CV:
 * an imported CV mostly waits for its confirmed partner copy, but a contact whose CV answers came from the portal form is shown from its file, so its link is written during the press.
 */

type Fetch = typeof fetch;
export type CvImportOptions = { /** Tests' stub, or a local run's rewrite to a loopback stub (`cvLocalFetch`); the real fetch otherwise. */ fetchImpl?: Fetch; timeoutMs?: number; batch?: number };

const log = (event: string, counts: Record<string, number> = {}) => console.log(JSON.stringify({ event, ...counts }));

type Fetched = { ok: true; bytes: Uint8Array<ArrayBuffer>; fileName: string } | { ok: false; reason: CvImportFailure };

/** The file name a link ends with, or "cv.pdf". Kept only as the download name of the stored PDF. */
function linkFileName(url: string): string {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
    return last.toLowerCase().endsWith(".pdf") && !cvFetchPlan(url)?.id ? cleanFileName(last) : "cv.pdf";
  } catch { return "cv.pdf"; }
}

async function readBody(response: Response, limit: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const reader = response.body?.getReader();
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
  let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
  return bytes;
}

/**
 * Fetches one approved CV by its plan (`cvFetchPlan`): GHL file storage as given, a Google Drive file through its download address, a Google Doc through its PDF export.
 * A redirect only within the plan's hosts (at most 3), no credentials sent, 5 s for the whole fetch with the body, at most 10 MB, and the bytes must be a PDF that is not
 * password protected. For Google, Drive's "virus scan warning" page for a large file is followed once through its download form, still within the allowed hosts; a sign-in
 * redirect, a 401 or 403, or a page asking for access is `private`. `fetchImpl` is the test's stub, or a local run's rewrite to a loopback stub (`cvLocalFetch`).
 */
export async function fetchApprovedCv(url: string, options: CvImportOptions = {}): Promise<Fetched> {
  const plan = cvFetchPlan(url);
  if (!plan) return { ok: false, reason: "host" };
  const google = plan.kind !== "storage";
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<Fetched>(resolve => { timer = setTimeout(() => { controller.abort(); resolve({ ok: false, reason: "timeout" }); }, options.timeoutMs ?? CV_IMPORT_TIMEOUT_MS); });
  const work = (async (): Promise<Fetched> => {
    let current = plan.url, confirmed = false;
    for (let hop = 0; ; hop += 1) {
      let response: Response;
      try { response = await (options.fetchImpl ?? fetch)(current, { redirect: "manual", signal: controller.signal, credentials: "omit", headers: { Accept: "application/pdf" } }); }
      catch { return { ok: false, reason: controller.signal.aborted ? "timeout" : "fetch" }; }
      if (response.status >= 300 && response.status < 400) {
        void response.body?.cancel().catch(() => undefined);
        const location = response.headers.get("location");
        let next = "";
        try { next = location ? new URL(location, current).href : ""; } catch { next = ""; }
        if (google && next && isGoogleSignIn(next)) return { ok: false, reason: "private" };
        if (!next || hop >= CV_IMPORT_MAX_REDIRECTS || !cvRedirectAllowed(plan, next)) return { ok: false, reason: "redirect" };
        current = next;
        continue;
      }
      if (google && (response.status === 401 || response.status === 403)) { void response.body?.cancel().catch(() => undefined); return { ok: false, reason: "private" }; }
      if (!response.ok) { void response.body?.cancel().catch(() => undefined); return { ok: false, reason: "status" }; }
      if (Number(response.headers.get("content-length") ?? 0) > CV_IMPORT_MAX_BYTES) { void response.body?.cancel().catch(() => undefined); return { ok: false, reason: "too_large" }; }
      let bytes: Uint8Array<ArrayBuffer> | undefined;
      try { bytes = await readBody(response, CV_IMPORT_MAX_BYTES); } catch { return { ok: false, reason: controller.signal.aborted ? "timeout" : "fetch" }; }
      if (!bytes) return { ok: false, reason: "too_large" };
      const problem = checkApprovedPdf(bytes);
      if (problem === "not_pdf" && google) {
        const html = new TextDecoder().decode(bytes.subarray(0, 512 * 1024));
        const confirm = confirmed ? null : driveConfirmUrl(html, current, plan.id);
        if (confirm && cvRedirectAllowed(plan, confirm)) { confirmed = true; current = confirm; continue; }
        return { ok: false, reason: looksPrivate(html) ? "private" : "not_pdf" };
      }
      return problem ? { ok: false, reason: problem } : { ok: true, bytes, fileName: linkFileName(url) };
    }
  })();
  try { return await Promise.race([work, timeout]); } finally { clearTimeout(timer); }
}

/** A SHA-256 of the link, so a failure is remembered per link without storing it: a new link in GHL is tried again. */
async function linkHash(url: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url)));
  return [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/** The account a contact's CV row belongs to: the import's login link, else the newest registration's account. */
const ACCOUNT_SQL = (contact: string) => `coalesce((SELECT l.account_id FROM player_account_contacts l JOIN account a ON a.id = l.account_id WHERE l.contact_id = ${contact} AND a.role = 'player'),
  (SELECT s.player_account_id FROM onboarding_submissions s JOIN account a ON a.id = s.player_account_id WHERE s.ghl_contact_id = ${contact} AND a.role = 'player' ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1))`;

type ContactRow = { contact_id: string; first_name: string; last_name: string; list_json: string; account_id: string | null; has_cv: number; waiting: number; failed_hash: string | null; failed_reason: CvImportFailure | null };
type Contact = { contactId: string; name: string; link: string; accountId: string | null; hasCv: boolean; waiting: boolean; failedHash: string | null; failedReason: CvImportFailure | null };

/** Every player contact with what the import needs, in contact order. A few hundred rows, read whole (as the Players list does). */
async function readContacts(database: D1Database): Promise<Contact[]> {
  const { results } = await database.prepare(`SELECT p.contact_id, p.first_name, p.last_name, p.list_json, ${ACCOUNT_SQL("p.contact_id")} AS account_id,
      EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = p.contact_id) AS has_cv,
      (NOT ${notHeldSql("p.contact_id")} OR ${waitingForFundsSql("p.contact_id")}) AS waiting,
      i.link_hash AS failed_hash, i.reason AS failed_reason
    FROM player_contacts p LEFT JOIN player_cv_imports i ON i.contact_id = p.contact_id ORDER BY p.contact_id`).all<ContactRow>();
  return results.map(row => {
    const player = rowToPlayer(row);
    return { contactId: row.contact_id, name: player.name, link: player.cvUrl.trim(), accountId: row.account_id, hasCv: row.has_cv === 1, waiting: row.waiting === 1, failedHash: row.failed_hash, failedReason: row.failed_reason };
  });
}

type Sorted = { counts: CvImportCounts; todo: (Contact & { hash: string })[]; failures: CvImportFailed[] };

/** Sorts the contacts into the counts: the ones to try now (`todo`, allowed host or not) and the skipped ones. Reads only. */
async function sortContacts(contacts: Contact[]): Promise<Sorted> {
  const counts: CvImportCounts = { wouldImport: 0, noLink: 0, badLink: 0, hasCv: 0, noAccount: 0, failedBefore: 0, waiting: 0, otherHosts: {} };
  const todo: Sorted["todo"] = [], failures: CvImportFailed[] = [];
  for (const contact of contacts) {
    if (contact.hasCv) { counts.hasCv += 1; continue; }
    if (contact.failedReason) failures.push({ contactId: contact.contactId, name: contact.name, reason: contact.failedReason });
    if (!contact.link) { counts.noLink += 1; continue; }
    if (!contact.accountId) { counts.noAccount += 1; continue; }
    if (contact.waiting) { counts.waiting += 1; continue; }
    const hash = await linkHash(contact.link);
    if (contact.failedHash === hash) { counts.failedBefore += 1; continue; }
    if (cvImportHostAllowed(contact.link)) counts.wouldImport += 1;
    else { counts.badLink += 1; const host = linkHost(contact.link); counts.otherHosts[host] = (counts.otherHosts[host] ?? 0) + 1; }
    todo.push({ ...contact, hash });
  }
  return { counts, todo, failures };
}

/** The failures still without a CV, read again after a press. */
async function openFailures(database: D1Database): Promise<CvImportFailed[]> {
  const { results } = await database.prepare(`SELECT p.contact_id, p.first_name, p.last_name, p.list_json, i.reason FROM player_cv_imports i JOIN player_contacts p ON p.contact_id = i.contact_id
    WHERE NOT EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = i.contact_id) ORDER BY p.contact_id`).all<{ contact_id: string; first_name: string; last_name: string; list_json: string; reason: CvImportFailure }>();
  return results.map(row => ({ contactId: row.contact_id, name: rowToPlayer(row).name, reason: row.reason }));
}

/**
 * Import approved CVs. `dryRun` (Check counts) fetches nothing and writes nothing. Otherwise up to 25 contacts are tried, one after the other: a good PDF is stored under `cv/`
 * and becomes the approved CV (`createApprovedCv`); a failure is remembered for that contact and link. Then one audit row with the counts and contact ids.
 * Issue #667: `afterImport` runs for each imported CV (the CV Link switch, which never throws; an imported CV waits for its partner copy, so it is recorded as such).
 */
export async function importApprovedCvs(database: D1Database, files: Pick<R2Bucket, "put" | "delete"> | undefined, actor: { id: string }, dryRun: boolean, options: CvImportOptions = {}, afterImport?: (contactId: string) => Promise<unknown>): Promise<CvImportReport> {
  const sorted = await sortContacts(await readContacts(database));
  if (dryRun) return { dryRun: true, counts: sorted.counts, failures: sorted.failures };
  if (!files) { console.error(JSON.stringify({ event: "cv_storage_unconfigured" })); throw new CvError("CVs cannot be stored right now. Try again later.", 503); }
  const batch = sorted.todo.slice(0, options.batch ?? CV_IMPORT_BATCH), importedIds: string[] = [], failed: { contactId: string; reason: CvImportFailure }[] = [];
  for (const contact of batch) {
    const at = new Date().toISOString();
    const fetched = await fetchApprovedCv(contact.link, options);
    let reason: CvImportFailure | null = fetched.ok ? null : fetched.reason;
    if (fetched.ok) {
      const key = newCvKey(contact.contactId);
      let moved = false;
      try {
        await files.put(key, fetched.bytes, { httpMetadata: { contentType: "application/pdf" } });
        moved = await createApprovedCv(database, { contactId: contact.contactId, accountId: contact.accountId!, name: contact.name, actorId: actor.id, fileKey: key, fileName: fetched.fileName, note: CV_IMPORTED_NOTE, at });
        if (moved) importedIds.push(contact.contactId);
      } catch { reason = "storage"; }
      finally { if (!moved) await files.delete(key).catch(() => console.error(JSON.stringify({ event: "cv_file_cleanup_failed" }))); }
      if (moved) await afterImport?.(contact.contactId);
      // A CV row made meanwhile by someone else: not a failure, nothing to remember.
      if (!moved && !reason) continue;
    }
    if (reason) {
      failed.push({ contactId: contact.contactId, reason });
      await database.prepare(`INSERT INTO player_cv_imports (contact_id, link_hash, reason, actor_user_id, attempted_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (contact_id) DO UPDATE SET link_hash = excluded.link_hash, reason = excluded.reason, actor_user_id = excluded.actor_user_id, attempted_at = excluded.attempted_at`)
        .bind(contact.contactId, contact.hash, reason, actor.id, at).run().catch(() => console.error(JSON.stringify({ event: "cv_ghl_import_failure_note_failed" })));
    }
  }
  const counts = sorted.counts, skipped = counts.noLink + counts.hasCv + counts.noAccount + counts.failedBefore + counts.waiting;
  const remaining = Math.max(0, sorted.todo.length - batch.length);
  const run = { imported: importedIds.length, failed: failed.length, skipped, remaining };
  if (batch.length) {
    await database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json) VALUES (?, ?, 'cv.ghl_import', ?, ?)")
      .bind(crypto.randomUUID(), actor.id, actor.id, JSON.stringify({ ...run, importedIds, failedIds: failed.map(item => item.contactId), reasons: failed.map(item => item.reason) })).run()
      .catch(() => console.error(JSON.stringify({ event: "cv_ghl_import_audit_failed" })));
  }
  log("cv_ghl_import", run);
  return { dryRun: false, counts, ...run, failures: await openFailures(database) };
}

export const ATTACH_EXISTS = "This player already has a CV. Open it in CV Review instead.";
export const ATTACH_NO_ACCOUNT = "This player has no portal login yet. Create accounts on Players › Import from GHL first.";
export const ATTACH_WAITING = "This player's payment is not confirmed yet, so no CV can be approved.";
export const ATTACH_PROTECTED = "This PDF is password protected. Choose a PDF without a password.";

/** Who Attach approved CV is for: a player contact with no CV row. Null for an unknown contact (404). */
export async function attachTarget(database: D1Database, contactId: string) {
  const row = await database.prepare(`SELECT p.contact_id, p.first_name, p.last_name, p.list_json, ${ACCOUNT_SQL("p.contact_id")} AS account_id,
      EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = p.contact_id) AS has_cv, NOT ${notHeldSql("p.contact_id")} AS held, ${waitingForFundsSql("p.contact_id")} AS waiting,
      (SELECT reason FROM player_cv_imports i WHERE i.contact_id = p.contact_id) AS failed_reason
    FROM player_contacts p WHERE p.contact_id = ?`).bind(contactId)
    .first<{ contact_id: string; first_name: string; last_name: string; list_json: string; account_id: string | null; has_cv: number; held: number; waiting: number; failed_reason: CvImportFailure | null }>();
  // A held player answers as missing, as CV Review does for one (issue #366).
  if (!row || row.held === 1) return null;
  const player = rowToPlayer(row);
  return { contactId, name: player.name, hasLink: !!player.cvUrl.trim(), accountId: row.account_id, hasCv: row.has_cv === 1, waiting: row.waiting === 1, failedReason: row.failed_reason };
}

/**
 * Attach approved CV: an admin's PDF becomes the approved CV of a player contact with no CV row (409 when one exists), with the "Attached by staff" event and one audit row.
 * No email and no notice. The PDF must be a PDF of at most 10 MB and not password protected. The partner copy starts as after an admin's approval.
 * Issue #742: with `partner`, the admin's own blacked-out copy, that copy is the one to review and confirm, and the CV itself is never shown to partners. A copy that cannot be used
 * refuses the whole attach; one that cannot be stored after the approval leaves the CV hidden (`partnerCopy: "failed"`), and CV Review takes the copy again.
 */
export async function attachApprovedCv(database: D1Database, files: R2Bucket | undefined, actor: { id: string }, contactId: string, file: File, afterApprove?: AfterApprove, partner?: File): Promise<{ status: "approved"; partnerCopy?: "stored" | "failed" }> {
  const target = await attachTarget(database, contactId);
  if (!target) throw new CvError("Player not found.", 404);
  if (target.hasCv) throw new CvError(ATTACH_EXISTS, 409);
  if (!target.accountId) throw new CvError(ATTACH_NO_ACCOUNT, 409);
  if (target.waiting) throw new CvError(ATTACH_WAITING, 409);
  const checked = await checkCvFile(file);
  if (!checked.ok) throw new CvError(checked.message, checked.status);
  const bytes = new Uint8Array(await file.arrayBuffer()), problem = checkApprovedPdf(bytes);
  if (problem === "protected") throw new CvError(ATTACH_PROTECTED, 422);
  if (problem) throw new CvError(problem === "too_large" ? CV_MESSAGES.tooLarge : CV_MESSAGES.content, problem === "too_large" ? 413 : 415);
  if (!files) { console.error(JSON.stringify({ event: "cv_storage_unconfigured" })); throw new CvError("CVs cannot be uploaded right now. Try again later.", 503); }
  const upload = partner ? await readPartnerUpload(partner, bytes.buffer) : undefined;
  const key = newCvKey(contactId);
  await files.put(key, bytes, { httpMetadata: { contentType: "application/pdf" } });
  let moved = false;
  try { moved = await createApprovedCv(database, { contactId, accountId: target.accountId, name: target.name, actorId: actor.id, fileKey: key, fileName: cleanFileName(file.name), note: upload ? CV_ATTACHED_WITH_COPY_NOTE : CV_ATTACHED_NOTE }); }
  finally { if (!moved) await files.delete(key).catch(() => console.error(JSON.stringify({ event: "cv_file_cleanup_failed" }))); }
  if (!moved) throw new CvError(ATTACH_EXISTS, 409);
  await database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json) VALUES (?, ?, 'cv.attached', ?, ?)")
    .bind(crypto.randomUUID(), actor.id, target.accountId, JSON.stringify({ contactId, ...(upload ? { partnerCopy: true } : {}) })).run().catch(() => console.error(JSON.stringify({ event: "cv_attach_audit_failed" })));
  log("cv_attached");
  let partnerCopy: "stored" | "failed" | undefined;
  if (upload) {
    try { await storePartnerUpload({ DB: database, PORTAL_FILES: files }, { contact_id: contactId, file_key: key }, await currentVersion(database, contactId), upload); partnerCopy = "stored"; }
    catch { console.error(JSON.stringify({ event: "cv_partner_upload_failed" })); partnerCopy = "failed"; }
  }
  await afterAttach(database, contactId, afterApprove);
  return { status: "approved", ...(partnerCopy ? { partnerCopy } : {}) };
}
