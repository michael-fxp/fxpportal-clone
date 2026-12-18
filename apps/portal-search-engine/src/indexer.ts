import { ConfigError } from "./env";
import { GhlFailure, fetchContactPage, ghlSettings, searchAfterOf } from "./ghl";
import type { IndexRow } from "./ghl";
import type { Env, IndexMessage } from "./types";

/**
 * The refresh of the contact copy (plan 0034). A run is started by the hourly cron or by POST /seed: it writes a `running` row and sends the first queue
 * message. Each message loads one GHL page into D1, then sends the next page or the finalize message, which deletes every row an earlier run wrote and
 * closes the run. A run that fails never reaches that last step, so the search keeps serving the previous contents.
 */
export const STALE_AFTER_MS = 2 * 60 * 60 * 1000;
/** A chain of pages longer than this is a loop (GHL ignoring the page number), not a contact list: the run fails instead of finishing on partial data. */
export const MAX_PAGES = 2000;
export const DEAD_LETTER_QUEUE = "portal-search-engine-queue-dlq";
/** The dead-letter queue by name: the local one, or the one of an environment (portal-search-engine-dlq-production, plan 0056). */
export const isDeadLetterQueue = (name: string) => name === DEAD_LETTER_QUEUE || /^portal-search-engine-dlq(-[a-z]+)?$/.test(name);

export type Trigger = "cron" | "seed";
/** `full` loads every contact and deletes the rows of other runs; `delta` loads only what GHL changed since the last good run and deletes nothing. */
export type Mode = "full" | "delta";
/** The hour (UTC) of the cron's nightly full load; every other hour is a delta. */
export const FULL_HOUR_UTC = 21;
/** A delta starts this long before the last good run started, so a contact changed while that run paged is not missed. */
export const DELTA_OVERLAP_MS = 15 * 60 * 1000;
/** The mode of the cron at `time`: full at FULL_HOUR_UTC, else delta. */
export const cronMode = (time: number): Mode => (new Date(time).getUTCHours() === FULL_HOUR_UTC ? "full" : "delta");
export type Deps = { fetchImpl?: typeof fetch; now?: () => number };

/** Events go to the log as names with a few numbers; never a contact, a token or a message from GHL. `note` is for what is normal, `log` for what went wrong. */
const note = (event: string, fields: Record<string, unknown> = {}) => console.log(JSON.stringify({ event, ...fields }));
const log = (event: string, fields: Record<string, unknown> = {}) => console.error(JSON.stringify({ event, ...fields }));

/** The run cannot go on and waiting will not help (a refused token, no settings, an empty result): it fails and the message is dropped. */
class RunFailure extends Error { constructor(readonly event: string) { super(event); } }

async function closeRun(database: D1Database, runId: string, status: "done" | "failed", now: number) {
  await database.prepare("UPDATE search_index_runs SET status = ?, finished_at = ? WHERE id = ? AND status = 'running'").bind(status, now, runId).run();
}

/**
 * Starts a run unless one is still running (a run older than two hours counts as dead: it is marked failed and no longer blocks). Returns the run id, or
 * null when a run is in progress and nothing was started. The check and the insert are one statement, so a cron and a seed at the same moment start one run.
 */
export async function startRun(env: Env, trigger: Trigger, now = Date.now(), mode: Mode = "full"): Promise<{ runId: string } | null> {
  await env.DB.prepare("UPDATE search_index_runs SET status = 'failed', finished_at = ? WHERE status = 'running' AND started_at <= ?").bind(now, now - STALE_AFTER_MS).run();
  // A delta needs a good run to count from; without one (a new database, or only failed runs) it is a full load.
  const last = mode === "delta" ? await env.DB.prepare("SELECT MAX(started_at) AS at FROM search_index_runs WHERE status = 'done'").first<{ at: number | null }>() : null;
  const since = last?.at == null ? null : last.at - DELTA_OVERLAP_MS;
  const runId = crypto.randomUUID();
  const inserted = await env.DB.prepare(
    `INSERT INTO search_index_runs (id, "trigger", started_at, status, pages_done, contacts_indexed, failures, mode, since)
     SELECT ?1, ?2, ?3, 'running', 0, 0, 0, ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM search_index_runs WHERE status = 'running')`,
  ).bind(runId, trigger, now, since === null ? "full" : "delta", since).run();
  if (!inserted.meta.changes) return null;
  try { await env.QUEUE.send({ runId, cursor: null }); }
  catch (error) { await closeRun(env.DB, runId, "failed", now); throw error; }
  return { runId };
}

const UPSERT = `INSERT INTO search_contact (id, first_name, last_name, email, first_name_lc, last_name_lc, email_lc, run_id, is_lead) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
  ON CONFLICT(id) DO UPDATE SET first_name = excluded.first_name, last_name = excluded.last_name, email = excluded.email,
  first_name_lc = excluded.first_name_lc, last_name_lc = excluded.last_name_lc, email_lc = excluded.email_lc, run_id = excluded.run_id, is_lead = excluded.is_lead`;

/**
 * One page into D1: a batch (one transaction) of single-row upserts, which stay under D1's 100 bound parameters per statement, then the run's progress.
 * The progress is set, not added to, so a page loaded twice leaves the same numbers.
 */
async function storePage(database: D1Database, runId: string, page: number, rows: IndexRow[]) {
  const upsert = database.prepare(UPSERT);
  await database.batch([
    ...rows.map(row => upsert.bind(row.id, row.firstName, row.lastName, row.email, row.firstNameLc, row.lastNameLc, row.emailLc, runId, row.isLead ? 1 : 0)),
    database.prepare("UPDATE search_index_runs SET pages_done = MAX(pages_done, ?1), contacts_indexed = (SELECT COUNT(*) FROM search_contact WHERE run_id = ?2) WHERE id = ?2").bind(page, runId),
  ]);
}

/**
 * The last step. A full run deletes contacts GHL no longer has (rows another run wrote) and closes the run, in one batch. A delta only closes the run: it saw
 * changed contacts only, so it cannot tell a removed contact, and finding none is normal. The nightly full load removes what GHL deleted.
 */
async function finalizeRun(database: D1Database, runId: string, now: number, mode: Mode) {
  const loaded = (await database.prepare("SELECT COUNT(*) AS n FROM search_contact WHERE run_id = ?").bind(runId).first<{ n: number }>())?.n ?? 0;
  if (mode === "delta") {
    await database.prepare("UPDATE search_index_runs SET status = 'done', finished_at = ?, contacts_indexed = ? WHERE id = ? AND status = 'running'").bind(now, loaded, runId).run();
    return;
  }
  // A run that found no contact at all is more likely a GHL failure than an empty account: keep what is there rather than delete it all.
  if (!loaded) throw new RunFailure("index_run_empty");
  await database.batch([
    database.prepare("DELETE FROM search_contact WHERE run_id <> ?").bind(runId),
    database.prepare("UPDATE search_index_runs SET status = 'done', finished_at = ?, contacts_indexed = ? WHERE id = ? AND status = 'running'").bind(now, loaded, runId),
  ]);
}

/** Does the work of one message. Throws to have it tried again; a RunFailure, GhlFailure(retry false) or ConfigError fails the run instead. */
export async function processMessage(env: Env, message: IndexMessage, deps: Deps = {}): Promise<void> {
  const run = await env.DB.prepare("SELECT status, mode, since FROM search_index_runs WHERE id = ?").bind(message.runId).first<{ status: string; mode: Mode; since: number | null }>();
  // A run that is over (failed as stale, or done) must not write: its rows would carry an old run id and the next finalize would delete them.
  if (run?.status !== "running") { note("run_not_running", { runId: message.runId }); return; }
  const now = (deps.now ?? Date.now)();
  if (message.finalize) { await finalizeRun(env.DB, message.runId, now, run.mode); note("run_done", { runId: message.runId, mode: run.mode }); return; }
  const page = message.cursor ?? 1;
  if (page > MAX_PAGES) throw new RunFailure("index_too_many_pages");
  const { rows, last, after } = await fetchContactPage(ghlSettings(env, deps.fetchImpl), page, message.after, run.mode === "delta" && run.since !== null ? run.since : undefined);
  await storePage(env.DB, message.runId, page, rows);
  await env.QUEUE.send(last ? { runId: message.runId, finalize: true } : { runId: message.runId, cursor: page + 1, ...(after ? { after } : {}) });
}

/** Seconds to wait before the next try: what GHL asked for (Retry-After), else 30 seconds doubling with each attempt, at most 15 minutes. */
export function retryDelay(error: unknown, attempts: number): number {
  if (error instanceof GhlFailure && error.retryAfter !== undefined) return Math.min(3600, Math.max(1, Math.ceil(error.retryAfter)));
  return Math.min(900, 30 * 2 ** Math.max(0, attempts - 1));
}

/** The shape of a message body; anything else is dropped. */
export function parseMessage(body: unknown): IndexMessage | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const { runId, cursor, finalize, after } = body as Record<string, unknown>;
  if (typeof runId !== "string" || !runId) return undefined;
  if (finalize === true) return { runId, finalize: true };
  if (cursor === null) return { runId, cursor: null };
  if (!Number.isInteger(cursor) || (cursor as number) < 1) return undefined;
  if (after === undefined) return { runId, cursor: cursor as number };
  const checked = searchAfterOf({ searchAfter: after });
  return checked ? { runId, cursor: cursor as number, after: checked } : undefined;
}

/**
 * The queue handler. On the main queue each message is one step: done and acknowledged, or tried again after a delay (a GHL 429 or 5xx, a D1 or queue error),
 * or the run fails and the message is dropped. After its last retry the platform moves the message to the dead-letter queue, whose messages mark their
 * run failed.
 */
export async function handleBatch(batch: MessageBatch<unknown>, env: Env, deps: Deps = {}): Promise<void> {
  const now = deps.now ?? Date.now;
  for (const message of batch.messages) {
    const body = parseMessage(message.body);
    if (!body) { log("index_message_invalid"); message.ack(); continue; }
    if (isDeadLetterQueue(batch.queue)) {
      try { await closeRun(env.DB, body.runId, "failed", now()); log("run_dead_lettered", { runId: body.runId }); message.ack(); }
      catch { log("run_dead_letter_failed"); message.retry(); }
      continue;
    }
    try {
      await processMessage(env, body, deps);
      message.ack();
    } catch (error) {
      await env.DB.prepare("UPDATE search_index_runs SET failures = failures + 1 WHERE id = ?").bind(body.runId).run().catch(() => undefined);
      const stop = error instanceof RunFailure ? error.event : error instanceof ConfigError ? error.event : error instanceof GhlFailure && !error.retry ? `index_ghl_${error.status}` : undefined;
      if (stop) {
        log(stop, { runId: body.runId });
        await closeRun(env.DB, body.runId, "failed", now()).catch(() => undefined);
        message.ack();
      } else {
        const delaySeconds = retryDelay(error, message.attempts);
        log("index_step_retry", { runId: body.runId, attempt: message.attempts, status: error instanceof GhlFailure ? error.status : undefined, delaySeconds });
        message.retry({ delaySeconds });
      }
    }
  }
}

type RunRow = { id: string; trigger: string; mode: Mode; started_at: number; finished_at: number | null; status: string; pages_done: number; contacts_indexed: number; failures: number };
const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
const runSummary = (row: RunRow | null) => row && { id: row.id, trigger: row.trigger, mode: row.mode, status: row.status, startedAt: iso(row.started_at), finishedAt: iso(row.finished_at), pagesDone: row.pages_done, contactsIndexed: row.contacts_indexed, failures: row.failures };

/** GET /status: the latest run (progress of a run in flight), the last run that finished well (freshness) and how many contacts are searchable now. */
export async function indexStatus(database: D1Database) {
  const [latest, success, count] = await database.batch([
    database.prepare("SELECT * FROM search_index_runs ORDER BY started_at DESC, rowid DESC LIMIT 1"),
    database.prepare("SELECT * FROM search_index_runs WHERE status = 'done' ORDER BY finished_at DESC, rowid DESC LIMIT 1"),
    database.prepare("SELECT COUNT(*) AS n FROM search_contact"),
  ]);
  return {
    run: runSummary((latest.results[0] as RunRow | undefined) ?? null),
    lastSuccess: runSummary((success.results[0] as RunRow | undefined) ?? null),
    contacts: (count.results[0] as { n: number } | undefined)?.n ?? 0,
  };
}
