import { PACK_WAIT_MS, WELCOME_PACK_FILE_NAME, WELCOME_PACK_MAX_BYTES, checkLabel, checkPackFile, packFileName, welcomePackKey } from "@/lib/welcome-pack";
import type { WelcomePackVersion } from "@/lib/welcome-pack";
import { attachmentDisposition, inlineDisposition } from "@/lib/player-approvals";
import { pdfBase64 } from "./acceptance-letter";
import { gate } from "./journey-admin";
import { readCapped } from "./onboarding";

/**
 * Issue #307 (plan 0114): the Welcome Pack store. Admins upload versions in Settings (`welcomePack.manage`); the newest is the current one and every send reads it when it runs.
 * The files are in PORTAL_FILES (private R2) under `welcome-pack/<id>.pdf`; the rows in `welcome_pack_versions`, and each pack sent (or missing) in `welcome_pack_sends`.
 * Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const ID = /^[A-Za-z0-9-]{1,64}$/;
type Actor = Parameters<typeof gate>[1];
export type PackDeps = { database: D1Database; files?: R2Bucket; now?: () => number; newId?: () => string };
type Attachment = { filename: string; content: string };

type VersionRow = { id: string; r2_key: string; file_name: string; version_label: string; size_bytes: number; uploaded_at: string; uploader: string | null };
const toVersion = (row: VersionRow): WelcomePackVersion => ({ id: row.id, fileName: row.file_name, label: row.version_label, sizeBytes: row.size_bytes, uploadedAt: row.uploaded_at, uploadedBy: row.uploader });
const VERSION_SQL = "SELECT v.id, v.r2_key, v.file_name, v.version_label, v.size_bytes, v.uploaded_at, a.name AS uploader FROM welcome_pack_versions v LEFT JOIN account a ON a.id = v.uploaded_by";

/** Every version, newest first (the first is the current one). */
export async function listPackVersions(database: D1Database): Promise<WelcomePackVersion[]> {
  const { results } = await database.prepare(`${VERSION_SQL} ORDER BY v.uploaded_at DESC, v.rowid DESC`).all<VersionRow>();
  return results.map(toVersion);
}
const currentRow = (database: D1Database) => database.prepare(`${VERSION_SQL} ORDER BY v.uploaded_at DESC, v.rowid DESC LIMIT 1`).first<VersionRow>();
export async function currentPackVersion(database: D1Database): Promise<WelcomePackVersion | null> {
  const row = await currentRow(database);
  return row ? toVersion(row) : null;
}

/**
 * The current pack as an attachment, read when the send runs. "none": no version uploaded (the emails go without it, owner decision D2); "unreadable": a version exists but its
 * file could not be read (no bucket, a missing object or a failed read): the step waits for a retry until `PACK_WAIT_MS` after Funds received. Never throws.
 */
export type PackState = { state: "ready"; versionId: string; attachment: Attachment } | { state: "none" } | { state: "unreadable"; versionId: string };
export async function readCurrentPack(deps: Pick<PackDeps, "database" | "files">): Promise<PackState> {
  let row: VersionRow | null;
  try { row = await currentRow(deps.database); } catch { log("welcome_pack_read_failed"); return { state: "unreadable", versionId: "" }; }
  if (!row) return { state: "none" };
  try {
    const object = deps.files ? await deps.files.get(row.r2_key) : null;
    if (!object) { log("welcome_pack_file_missing"); return { state: "unreadable", versionId: row.id }; }
    return { state: "ready", versionId: row.id, attachment: { filename: WELCOME_PACK_FILE_NAME, content: pdfBase64(new Uint8Array(await object.arrayBuffer())) } };
  } catch { log("welcome_pack_file_failed"); return { state: "unreadable", versionId: row.id }; }
}

/** Whether a send that found the pack unreadable may stop waiting and go without it: Funds received `PACK_WAIT_MS` or longer ago. */
export const packWaitOver = (fundsReceivedAt: string, nowMs: number) => nowMs - Date.parse(fundsReceivedAt) >= PACK_WAIT_MS;

export type PackRecipient = "player" | "parent";
export type PackSendKind = "welcome" | "parent_invite" | "resend";
/**
 * Claims the one automatic pack of a recipient (kind welcome or parent_invite; the partial unique index `welcome_pack_sends_once`), or writes a resend. Returns the row's id, or null
 * when that recipient already had their automatic pack (attached or missing): the caller then sends no pack. A failed send releases its claim (`releasePackSend`).
 */
export async function claimPackSend(deps: Pick<PackDeps, "database" | "now" | "newId">, input: { submissionId: string; recipient: PackRecipient; kind: PackSendKind; status: "attached" | "missing"; versionId: string | null; actorId?: string | null }): Promise<string | null> {
  const id = (deps.newId ?? (() => crypto.randomUUID()))(), at = new Date((deps.now ?? Date.now)()).toISOString();
  const result = await deps.database.prepare("INSERT OR IGNORE INTO welcome_pack_sends(id, submission_id, recipient, kind, status, version_id, actor_user_id, sent_at) VALUES (?,?,?,?,?,?,?,?)")
    .bind(id, input.submissionId, input.recipient, input.kind, input.status, input.versionId || null, input.actorId ?? null, at).run();
  return result.meta.changes === 1 ? id : null;
}
export const releasePackSend = (database: D1Database, id: string) => database.prepare("DELETE FROM welcome_pack_sends WHERE id = ?").bind(id).run().then(() => undefined, () => log("welcome_pack_release_failed"));
/** Whether this recipient already had their automatic pack (attached or missing) on this registration. */
export const hadAutomaticPack = async (database: D1Database, submissionId: string, recipient: PackRecipient) =>
  !!(await database.prepare("SELECT 1 FROM welcome_pack_sends WHERE submission_id = ? AND recipient = ? AND kind <> 'resend'").bind(submissionId, recipient).first());

/**
 * Sends one email with the pack when the recipient is due their automatic one, recording it. `send` gets the attachments (none when the pack is missing or was already sent) and
 * answers what happened. The claim is written first, so two sends at once give one pack; a send that did not go ("skipped" by the mail guard, or "failed") releases it, so the
 * row says only what was delivered. "wait": the pack is unreadable and the wait is not over, nothing was sent. `ok`: the step may complete (sent or skipped). `missing`: this
 * email went without a pack that was due (no version, or the wait ran out).
 */
export type SendOutcome = "sent" | "skipped" | "failed";
export async function sendWithPack(deps: PackDeps, input: { submissionId: string; recipient: PackRecipient; kind: "welcome" | "parent_invite"; pack: PackState; waitOver: boolean },
  send: (attachments: Attachment[]) => Promise<SendOutcome>): Promise<{ ok: boolean; missing: boolean } | "wait"> {
  const { pack } = input;
  const plain = async () => ({ ok: await send([]).catch((): SendOutcome => "failed") !== "failed", missing: false });
  if (pack.state === "unreadable" && !input.waitOver) {
    // Nothing goes yet, unless this recipient's automatic pack is already recorded (then the email goes without one, as a retry would).
    return await hadAutomaticPack(deps.database, input.submissionId, input.recipient) ? await plain() : "wait";
  }
  const ready = pack.state === "ready";
  const claim = await claimPackSend(deps, { submissionId: input.submissionId, recipient: input.recipient, kind: input.kind, status: ready ? "attached" : "missing", versionId: pack.state === "none" ? null : pack.versionId });
  if (!claim) return await plain();
  const outcome = await send(ready ? [pack.attachment] : []).catch((): SendOutcome => "failed");
  if (outcome !== "sent") await releasePackSend(deps.database, claim);
  return { ok: outcome !== "failed", missing: outcome === "sent" && !ready };
}

/** The sends of a registration, oldest first, for the review page. */
export type PackSendView = { recipient: PackRecipient; kind: PackSendKind; status: "attached" | "missing"; versionLabel: string | null; sentAt: string };
export async function packSends(database: D1Database, submissionId: string): Promise<PackSendView[]> {
  const { results } = await database.prepare("SELECT s.recipient, s.kind, s.status, v.version_label, s.sent_at FROM welcome_pack_sends s LEFT JOIN welcome_pack_versions v ON v.id = s.version_id WHERE s.submission_id = ? ORDER BY s.sent_at, s.rowid")
    .bind(submissionId).all<{ recipient: PackRecipient; kind: PackSendKind; status: "attached" | "missing"; version_label: string | null; sent_at: string }>();
  return results.map(row => ({ recipient: row.recipient, kind: row.kind, status: row.status, versionLabel: row.version_label, sentAt: row.sent_at }));
}

/**
 * The admins' alert for a pack that did not go (owner decision D3: admins only, in the portal): a `welcome_pack_missing` plan event and a notification to each active admin.
 * Once per registration: the event is the claim. Never throws.
 */
export async function packMissingAlert(deps: Pick<PackDeps, "database" | "now" | "newId">, submissionId: string, playerName: string): Promise<void> {
  try {
    const database = deps.database, at = new Date((deps.now ?? Date.now)()).toISOString();
    const event = await database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'welcome_pack_missing',NULL,? WHERE NOT EXISTS (SELECT 1 FROM plan_events WHERE submission_id = ? AND kind = 'welcome_pack_missing')")
      .bind((deps.newId ?? (() => crypto.randomUUID()))(), submissionId, at, JSON.stringify({ recipients: (await packSends(database, submissionId)).filter(row => row.status === "missing").map(row => row.recipient) }), submissionId).run();
    if (event.meta.changes !== 1) return;
    const { results } = await database.prepare("SELECT id FROM account WHERE role = 'admin' AND status = 'active'").all<{ id: string }>();
    const body = "The welcome email went without the Welcome Pack. Upload a version in Settings if there is none, then use Resend Welcome Pack on the registration.";
    if (results.length) await database.batch(results.map(row => database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), row.id, "welcome_pack_missing", `Welcome Pack not attached for ${playerName || "a player"}`, body, `/approvals/${submissionId}`, at)));
  } catch { log("welcome_pack_alert_failed"); }
}

/* ---------- Admin routes (Settings) ---------- */

/** GET /api/welcome-pack: every version, newest first. */
export async function packListRoute(request: Request, deps: PackDeps, user: Actor): Promise<Response> {
  try {
    const denial = gate(request, user, "welcomePack.manage");
    if (denial) return denial;
    return json({ versions: await listPackVersions(deps.database) });
  } catch { log("welcome_pack_list_failed"); return json({ error: "The Welcome Pack could not be loaded. Try again." }, 500); }
}

const sha256 = async (bytes: Uint8Array<ArrayBuffer>) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(byte => byte.toString(16).padStart(2, "0")).join("");

/**
 * POST /api/welcome-pack (multipart: `file`, `label`): a new version. Only a PDF (`application/pdf` and `%PDF-` first bytes) of at most 10 MB, with a label of 1-40 characters.
 * The file is written first, then the row; a refused upload changes nothing, and old versions stay.
 */
export async function packUploadRoute(request: Request, deps: PackDeps, user: Actor): Promise<Response> {
  try {
    const denial = gate(request, user, "welcomePack.manage");
    if (denial) return denial;
    if (!deps.files) return json({ error: "File storage is not set up, so the Welcome Pack cannot be uploaded." }, 503);
    const type = request.headers.get("content-type") ?? "";
    if (!type.toLowerCase().startsWith("multipart/form-data")) return json({ error: "Send the PDF as a file upload." }, 415);
    const body = await readCapped(request, WELCOME_PACK_MAX_BYTES + 64 * 1024);
    if (!body) return json({ error: "Choose a PDF of 10 MB or less." }, 413);
    let form: FormData;
    try { form = await new Response(body, { headers: { "content-type": type } }).formData(); } catch { return json({ error: "The upload could not be read. Try again." }, 400); }
    const label = checkLabel(form.get("label"));
    if ("error" in label) return json({ error: label.error, errors: { label: label.error } }, 400);
    const file = form.get("file");
    if (!file || typeof file === "string") return json({ error: "Choose a PDF file.", errors: { file: "Choose a PDF file." } }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const problem = checkPackFile(file, bytes);
    if (problem) return json({ error: problem.error, errors: { file: problem.error } }, file.size > WELCOME_PACK_MAX_BYTES ? 413 : 400);
    const id = (deps.newId ?? (() => crypto.randomUUID()))(), key = welcomePackKey(id), at = new Date((deps.now ?? Date.now)()).toISOString();
    await deps.files.put(key, bytes, { httpMetadata: { contentType: "application/pdf" } });
    await deps.database.prepare("INSERT INTO welcome_pack_versions(id, r2_key, file_name, version_label, size_bytes, sha256, uploaded_by, uploaded_at) VALUES (?,?,?,?,?,?,?,?)")
      .bind(id, key, packFileName(file.name), label.label, bytes.length, await sha256(bytes), user!.id, at).run();
    return json({ ok: true, versions: await listPackVersions(deps.database) });
  } catch { log("welcome_pack_upload_failed"); return json({ error: "The Welcome Pack could not be uploaded. Try again." }, 500); }
}

/** GET /api/welcome-pack/[id]: a stored version for admins only, inline (preview) or as a download (`?download=1`). Anyone else gets 404. */
export async function packFileRoute(request: Request, deps: PackDeps, user: Actor, id: string): Promise<Response> {
  const missing = () => json({ error: "Not found." }, 404);
  try {
    if (["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")) return missing();
    if (gate(request, user, "welcomePack.manage") || !ID.test(id) || !deps.files) return missing();
    const row = await deps.database.prepare("SELECT r2_key, file_name FROM welcome_pack_versions WHERE id = ?").bind(id).first<{ r2_key: string; file_name: string }>();
    const object = row ? await deps.files.get(row.r2_key) : null;
    if (!row || !object) return missing();
    const download = new URL(request.url).searchParams.get("download") === "1";
    return new Response(object.body, { headers: {
      "content-type": "application/pdf", "content-disposition": (download ? attachmentDisposition : inlineDisposition)(row.file_name), "content-length": String(object.size),
      "cache-control": "private, no-store", "x-content-type-options": "nosniff",
    } });
  } catch { log("welcome_pack_file_route_failed"); return missing(); }
}
