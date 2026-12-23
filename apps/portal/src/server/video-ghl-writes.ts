import { GhlError, getLocationUsers, updateContact, updateTags } from "./ghl";
import type { GhlConfig } from "./ghl";
import type { FlowDeps } from "./payment-flow";
import { OWNER_UNMATCHED, ghlUserFor, ownerUpdate, stepsDue, tagsToAdd, typeUpdate } from "./video-ghl-payload";
import type { StepProgress, VideoGhlStep } from "./video-ghl-payload";

/**
 * Issue #696 (epic #703): after an Assign, the player's GHL contact gets the tags `pro_pathway` and `cv_complete`, the contact type `customer` and Owner (`assignedTo`, the editor's
 * GHL user: the one saved on their account, issue #724, else the one whose email is their portal email). A reassign sets Owner only. Same shape as the payment writes of issue #506 (`ghl-payment-writes.ts`), kept apart so the video routes
 * load nothing of the payment flow.
 *
 * 1. `queueVideoGhlWrite`: one `video_ghl_writes` row (migration 0124) per video, upserted in the same D1 batch as the assignment, only when that batch assigned. The assignment
 *    never waits for GHL and is never rolled back by it.
 * 2. `runVideoGhlWrite`, after the batch has committed (the route defers it, then the 15-minute cron through `runVideoGhlWrites`): a lease on the row, then the write gate
 *    (`ghlConfig`: GHL_READ_ONLY, and on staging the timed sync switch). Gate closed: nothing is read or written. Production keeps the row pending with no try counted; anywhere else
 *    (staging, local) the row is skipped for good and logged. A portal-only contact (`skipped-` ID) is skipped for good too: it is never written.
 * 3. Each step still due is tried (`stepsDue`: tags, type, owner), and a step that fails does not stop the others: GHL's public contact update lists `assignedTo` but not `type`,
 *    so a refusal of the type must never keep the Owner from being set. A written step is stamped, so a retry repeats only what is missing. Every request is idempotent.
 * 4. No saved GHL user and none has the editor's email: the owner step fails with `owner:no_ghl_user` and is retried (a user may be added in GHL); the admin's video modal shows the warning
 *    (`ownerWarning`). Saving the editor's GHL user queues those again (`requeueOwnerWrites`). A failed try waits 15, 30, 60 then 120 minutes; the 5th failure gives up with a log line. Logs hold event names and short codes only, never an address.
 */
export const VIDEO_GHL_TRIES = 5;
export const VIDEO_GHL_RETRY_BASE_MS = 15 * 60_000;
const LEASE_MS = 2 * 60_000, BATCH = 20;

/** Only what a run needs of the deps: FlowDeps (the cron) and the route's smaller deps both fit. */
export type VideoGhlDeps = Pick<FlowDeps, "database" | "ghl" | "environment" | "now">;
export type VideoGhlOutcome = "done" | "skipped" | "held" | "retry" | "failed" | "busy";
type Row = StepProgress & {
  video_id: string; editor_id: string; attempts: number; last_error: string | null; next_at: string; claimed_until: string | null; queued_at: string;
  done_at: string | null; failed_at: string | null; skipped_at: string | null; skip_reason: string | null;
};
type RunRow = Row & { editor_email: string | null; editor_ghl_user_id: string | null; contact_id: string | null };

/** A row still to be sent: not complete, not given up, not skipped. */
const OPEN = "done_at IS NULL AND failed_at IS NULL AND skipped_at IS NULL";
const DONE_COLUMN: Record<VideoGhlStep, string> = { tags: "tags_done_at", type: "type_done_at", owner: "owner_done_at" };
const iso = (ms: number) => new Date(ms).toISOString();
const log = (event: string, extra: Record<string, unknown> = {}) => console.error(JSON.stringify({ event, ...extra }));

/**
 * The queue statement, for the assignment's batch. `eventId` is the assignment's event: the row is written only when that batch inserted it (the same guard as the assignment).
 * A first assignment (`withTags`) owes the tags and the type again; a reassign keeps what the row says (what is already written stays written, what was never written is still owed)
 * and owes the Owner again. A running try keeps its lease, so the new editor's try waits for it rather than racing it.
 */
export function queueVideoGhlWrite(database: D1Database, input: { videoId: string; editorId: string; withTags: boolean; at: string; eventId: string }): D1PreparedStatement {
  const table = "video_ghl_writes", first = input.withTags;
  return database.prepare(`INSERT INTO ${table}(video_id, editor_id, with_tags, next_at, queued_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM player_video_events WHERE id = ?)
    ON CONFLICT(video_id) DO UPDATE SET editor_id = excluded.editor_id, with_tags = ${first ? "1" : `${table}.with_tags`}, tags_done_at = ${first ? "NULL" : `${table}.tags_done_at`}, type_done_at = ${first ? "NULL" : `${table}.type_done_at`},
      owner_done_at = NULL, attempts = 0, last_error = NULL, next_at = excluded.next_at, queued_at = excluded.queued_at, done_at = NULL, failed_at = NULL, skipped_at = NULL, skip_reason = NULL`)
    .bind(input.videoId, input.editorId, first ? 1 : 0, input.at, input.at, input.eventId);
}

/**
 * Issue #724: the editor's GHL user was saved, so their Owner writes that gave up or found no match go back into the queue, in the save's batch. A written Owner and a skipped
 * job stay as they are. `queued_at` moves, so a try that was already running cannot put its old failure back (`fail`).
 */
export function requeueOwnerWrites(database: D1Database, editorId: string, at: string): D1PreparedStatement {
  return database.prepare(`UPDATE video_ghl_writes SET attempts = 0, failed_at = NULL, last_error = NULL, next_at = ?, queued_at = ?
    WHERE editor_id = ? AND owner_done_at IS NULL AND skipped_at IS NULL AND (failed_at IS NOT NULL OR instr(last_error, '${OWNER_UNMATCHED}') > 0)`).bind(at, at, editorId);
}

/** A short code for a failed step: GHL's status (`ghl_502`), the portal's own reason, or the unmatched owner. Never a message. */
const errorCode = (error: unknown) => error instanceof GhlError ? `ghl_${error.upstream ?? error.status}` : error instanceof OwnerUnmatched ? "no_ghl_user" : "error";
class OwnerUnmatched extends Error {}

/** One step's request. */
async function write(config: GhlConfig, step: VideoGhlStep, row: RunRow, contactId: string) {
  if (step === "tags") return updateTags(config, contactId, "add", tagsToAdd());
  if (step === "type") return updateContact(config, contactId, typeUpdate());
  const userId = row.editor_ghl_user_id ?? ghlUserFor(await getLocationUsers(config), row.editor_email)?.id;
  if (!userId) throw new OwnerUnmatched();
  return updateContact(config, contactId, ownerUpdate(userId));
}

/** One job, once: a lease on the row, then the gate, then each step still due. Never throws. */
export async function runVideoGhlWrite(deps: VideoGhlDeps, videoId: string): Promise<VideoGhlOutcome> {
  const database = deps.database, nowMs = (deps.now ?? Date.now)(), at = iso(nowMs), until = iso(nowMs + LEASE_MS);
  let claimed = false;
  try {
    const claim = await database.prepare(`UPDATE video_ghl_writes SET claimed_until = ? WHERE video_id = ? AND ${OPEN} AND next_at <= ? AND (claimed_until IS NULL OR claimed_until <= ?)`)
      .bind(until, videoId, at, at).run();
    if (claim.meta.changes !== 1) return "busy";
    claimed = true;
    const row = await database.prepare(`SELECT w.*, a.email AS editor_email, a.ghl_user_id AS editor_ghl_user_id, v.ghl_contact_id AS contact_id FROM video_ghl_writes w
      JOIN player_videos v ON v.id = w.video_id LEFT JOIN account a ON a.id = w.editor_id WHERE w.video_id = ?`).bind(videoId).first<RunRow>();
    if (!row) return "busy";
    // A portal-only contact is never written (the ID was made up when GHL was read-only).
    if (!row.contact_id || row.contact_id.startsWith("skipped-")) return await skip(database, row, at, "portal_only_contact");
    let config: GhlConfig | null = null;
    if (deps.ghl) { try { config = await deps.ghl(); } catch (error) { return await fail(database, row, nowMs, `config:${errorCode(error)}`); } }
    // Only production writes. Staging (which reads the production location) and a local run skip for good, even with the GHL sync switch on.
    // Production with the gate closed (GHL_READ_ONLY on): pending, no try counted, sent once it is off.
    const reason = !config ? "no_ghl" : config.readOnly ? "read_only" : "not_production";
    if (deps.environment !== "production") return await skip(database, row, at, `${deps.environment}_${reason}`);
    if (!config || config.readOnly) { log("video_ghl_write_held", { reason }); return "held"; }
    const failures: string[] = [];
    for (const step of stepsDue(row)) {
      try {
        // The editor may have been changed while this try ran: the new editor's own try writes the Owner.
        if (step === "owner" && !(await database.prepare("SELECT 1 AS one FROM video_ghl_writes WHERE video_id = ? AND editor_id = ?").bind(videoId, row.editor_id).first())) return "busy";
        await write(config, step, row, row.contact_id);
        await database.prepare(`UPDATE video_ghl_writes SET ${DONE_COLUMN[step]} = ? WHERE video_id = ? AND editor_id = ?`).bind(at, videoId, row.editor_id).run();
      } catch (error) {
        failures.push(`${step}:${errorCode(error)}`);
        if (error instanceof OwnerUnmatched) log("video_ghl_owner_unmatched");
      }
    }
    if (failures.length) return await fail(database, row, nowMs, failures.join(","));
    const finished = await database.prepare(`UPDATE video_ghl_writes SET done_at = ?, attempts = attempts + 1, last_error = NULL WHERE video_id = ? AND editor_id = ? AND ${OPEN} AND owner_done_at IS NOT NULL
      AND (with_tags = 0 OR (tags_done_at IS NOT NULL AND type_done_at IS NOT NULL))`).bind(at, videoId, row.editor_id).run();
    if (finished.meta.changes !== 1) return "busy";
    log("video_ghl_write_done", { videoId });
    return "done";
  } catch {
    log("video_ghl_write_error", { videoId });
    return "retry";
  } finally {
    if (claimed) await database.prepare("UPDATE video_ghl_writes SET claimed_until = NULL WHERE video_id = ? AND claimed_until = ?").bind(videoId, until).run().catch(() => undefined);
  }
}

/** A job that must never be sent: final, with its reason, and logged. */
async function skip(database: D1Database, row: Row, at: string, reason: string): Promise<VideoGhlOutcome> {
  log("video_ghl_write_skipped", { videoId: row.video_id, reason });
  await database.prepare(`UPDATE video_ghl_writes SET skipped_at = ?, skip_reason = ? WHERE video_id = ? AND editor_id = ? AND ${OPEN}`).bind(at, reason, row.video_id, row.editor_id).run();
  return "skipped";
}

/** A failed try: counted, with its codes and the next try's time; the last one gives up, logged. A try for an editor who has since been replaced, or for a row queued again since it started, counts for nothing. */
async function fail(database: D1Database, row: Row, nowMs: number, codes: string): Promise<VideoGhlOutcome> {
  const attempts = row.attempts + 1, error = codes.slice(0, 200), last = attempts >= VIDEO_GHL_TRIES;
  log(last ? "video_ghl_write_gave_up" : "video_ghl_write_failed", { videoId: row.video_id, attempt: attempts, code: error });
  await database.prepare(`UPDATE video_ghl_writes SET attempts = ?, last_error = ?, next_at = ?, failed_at = ? WHERE video_id = ? AND editor_id = ? AND queued_at = ? AND ${OPEN}`)
    .bind(attempts, error, iso(nowMs + VIDEO_GHL_RETRY_BASE_MS * 2 ** (attempts - 1)), last ? iso(nowMs) : null, row.video_id, row.editor_id, row.queued_at).run();
  return last ? "failed" : "retry";
}

/** The 15-minute cron: every job due whose lease is free, oldest first. Counts the ones completed. Never throws. */
export async function runVideoGhlWrites(deps: VideoGhlDeps): Promise<number> {
  const at = iso((deps.now ?? Date.now)());
  const { results } = await deps.database.prepare(`SELECT video_id FROM video_ghl_writes WHERE ${OPEN} AND next_at <= ? AND (claimed_until IS NULL OR claimed_until <= ?) ORDER BY queued_at LIMIT ?`)
    .bind(at, at, BATCH).all<{ video_id: string }>().catch(() => ({ results: [] as { video_id: string }[] }));
  let done = 0;
  for (const row of results) if ((await runVideoGhlWrite(deps, row.video_id)) === "done") done++;
  return done;
}
