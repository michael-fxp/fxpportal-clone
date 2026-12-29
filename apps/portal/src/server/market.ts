import { z } from "zod";
import { currentLevel, tierChoiceOk } from "@/lib/levels";
import { EXTRA_CLIPS_MAX, FEEDBACK_ACTION_LABEL, FEEDBACK_KIND_LABEL, MARKET_LEVEL_ERROR, feedbackActionHref, marketChangeSchema, marketRow, marketTimeline, openAction } from "@/lib/market";
import type { FeedbackAction, FeedbackKind, FeedbackRow, MarketRow, TimelineItem } from "@/lib/market";
import { STAGE_UNPAID_LINE, stageName } from "@/lib/player-stage";
import type { ClubFeedback } from "@/lib/player-stage";
import { clipProblem, footageClipSchema, wholeSeconds } from "@/lib/video";
import type { LinkKind } from "@/lib/video";
import { footageOpenSql } from "./held-players";
import { accountCompleted } from "./migrated-access";
import { accountForContact, readLiveState, readPlayerStage, stageSince } from "./player-stage";
import { workflowDenied } from "./player-workflow";
import { requireSameOrigin } from "./security";
import { resolveFootage } from "./video-files";

/**
 * Issue #230: the Market store. Markets (`player_markets`), curated club feedback (`club_feedback`), the dated stage history (`player_stage_history`, written by #229's
 * `setPlayerStage`) and the player's extra clips (`player_extra_clips`). All keyed by the player account. Each admin change is logged to `plan_events` on the player's newest
 * submission (none for an old-flow player without one). A new feedback card notifies the player (best effort: a failed notification never fails the save). Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const NO_STORE = { "cache-control": "no-store" };

type FeedbackDb = { id: string; body: string; kind: FeedbackKind; action: FeedbackAction | null; created_at: string; action_done_at: string | null; resolved_at: string | null };
const feedbackRow = (row: FeedbackDb): FeedbackRow => ({ id: row.id, body: row.body, kind: row.kind, action: row.action, createdAt: row.created_at, actionDoneAt: row.action_done_at, resolvedAt: row.resolved_at });

export async function listMarkets(database: D1Database, accountId: string): Promise<MarketRow[]> {
  const rows = await database.prepare("SELECT id, country, level_tier FROM player_markets WHERE account_id = ? AND active = 1 ORDER BY sort, created_at, rowid").bind(accountId).all<{ id: string; country: string; level_tier: string }>();
  return rows.results.map(marketRow);
}
export async function listFeedback(database: D1Database, accountId: string, limit = 20): Promise<FeedbackRow[]> {
  const rows = await database.prepare("SELECT id, body, kind, action, created_at, action_done_at, resolved_at FROM club_feedback WHERE account_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?")
    .bind(accountId, limit).all<FeedbackDb>();
  return rows.results.map(feedbackRow);
}

/** Home's "One thing today" source (#229 order, step 1): the open feedback cards that ask the player for something, in their own words. */
export async function feedbackForOneThing(database: D1Database, accountId: string): Promise<ClubFeedback[]> {
  return (await listFeedback(database, accountId)).filter(openAction)
    .map(row => ({ title: row.body, actionLabel: FEEDBACK_ACTION_LABEL[row.action!], href: feedbackActionHref(row.action!, row.id), at: row.createdAt }));
}

/** A feedback card as the player's Market shows it: the topic label, and the action while it is open. */
export type FeedbackCardData = { id: string; body: string; topic: string; action: { label: string; href: string } | null; done: string | null };
export type PlayerMarket = { /** Issue #793: a completed player: the past timeline and feedback only. */ past?: true; title: string; timeline: TimelineItem[]; unpaidLine: string | null; markets: MarketRow[]; feedback: FeedbackCardData[] };
export const feedbackCard = (row: FeedbackRow): FeedbackCardData => ({
  id: row.id, body: row.body, topic: FEEDBACK_KIND_LABEL[row.kind],
  action: openAction(row) ? { label: FEEDBACK_ACTION_LABEL[row.action!], href: feedbackActionHref(row.action!, row.id) } : null,
  done: row.action && !openAction(row) ? (row.actionDoneAt ? "Sent. The team is reviewing it." : "Done") : null,
});

/**
 * The live player's Market: the stage title, the dated timeline (stage 1 only on a split plan not fully paid), markets and feedback.
 * Issue #793: a completed player keeps the timeline and the feedback's words, without the markets, the unpaid line or an action to send clips.
 */
export async function playerMarket(database: D1Database, accountId: string, zone: string): Promise<PlayerMarket> {
  const [live, completed] = await Promise.all([readLiveState(database, accountId), accountCompleted(database, accountId)]);
  const unpaid = live.newFlow && !live.fullyPaid;
  const [stage, history, markets, feedback] = await Promise.all([
    readPlayerStage(database, accountId, stageSince(live)),
    database.prepare("SELECT stage, set_at FROM player_stage_history WHERE account_id = ?").bind(accountId).all<{ stage: number; set_at: string }>().then(rows => rows.results),
    completed ? [] : listMarkets(database, accountId),
    listFeedback(database, accountId),
  ]);
  return {
    ...(completed ? { past: true as const } : {}), title: stageName(unpaid ? 1 : stage.stage), timeline: marketTimeline(stage, history, stageSince(live), zone, unpaid), unpaidLine: unpaid && !completed ? STAGE_UNPAID_LINE : null,
    markets, feedback: feedback.map(feedbackCard).map(card => (completed ? { ...card, action: null } : card)),
  };
}

/** An extra clip as the admin's Market section lists it. */
export type ExtraClipRow = { id: string; url: string; title: string; timestamps: string; /** Issue #823: null for a file and an older link. */ linkKind: LinkKind | null; status: "pending_review" | "reviewed"; createdAt: string; feedbackId: string | null };
export type AdminMarket = { accountId: string; markets: MarketRow[]; feedback: FeedbackRow[]; clips: ExtraClipRow[] };
export async function adminMarket(database: D1Database, contactId: string): Promise<AdminMarket | null> {
  const accountId = await accountForContact(database, contactId);
  if (!accountId) return null;
  const [markets, feedback, clips] = await Promise.all([
    listMarkets(database, accountId), listFeedback(database, accountId, 50),
    database.prepare(`SELECT id, url, title, timestamps, link_kind, status, created_at, feedback_id FROM player_extra_clips WHERE account_id = ? AND ${footageOpenSql("player_extra_clips.contact_id")} ORDER BY created_at DESC, rowid DESC LIMIT 50`).bind(accountId)
      .all<{ id: string; url: string; title: string; timestamps: string; link_kind: LinkKind | null; status: ExtraClipRow["status"]; created_at: string; feedback_id: string | null }>()
      .then(rows => rows.results.map(row => ({ id: row.id, url: row.url, title: row.title, timestamps: row.timestamps, linkKind: row.link_kind, status: row.status, createdAt: row.created_at, feedbackId: row.feedback_id }))),
  ]);
  return { accountId, markets, feedback, clips };
}

const newestSubmission = (database: D1Database, accountId: string) =>
  database.prepare("SELECT id FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(accountId).first<{ id: string }>();
const event = (database: D1Database, submissionId: string, at: string, kind: string, actorId: string, detail: Record<string, unknown>) =>
  database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(), submissionId, at, kind, actorId, JSON.stringify(detail));

export const FEEDBACK_NOTICE_TITLE = "New club feedback";
export type MarketResult = { ok: true; id?: string } | { ok: false; status: 400 | 404; error: string };
/**
 * One admin change: add, edit or remove a market; add or resolve a feedback card; mark an extra clip reviewed. Each is one batch with its plan event.
 * Unknown rows (or another player's) are 404. Removing a removed market, or resolving a resolved card, changes nothing.
 */
export async function changeMarket(deps: { database: D1Database; now?: () => number }, actor: { id: string }, contactId: string, body: unknown): Promise<MarketResult> {
  const parsed = marketChangeSchema.safeParse(body);
  if (!parsed.success) return { ok: false, status: 400, error: parsed.error.issues[0]?.message ?? "Check the details." };
  const database = deps.database, accountId = await accountForContact(database, contactId);
  if (!accountId) return { ok: false, status: 404, error: "This player has no portal account." };
  const change = parsed.data, at = new Date((deps.now ?? Date.now)()).toISOString(), submission = await newestSubmission(database, accountId);
  const logged = (kind: string, detail: Record<string, unknown>) => (submission ? [event(database, submission.id, at, kind, actor.id, detail)] : []);
  const missing = (what: string): MarketResult => ({ ok: false, status: 404, error: `This ${what} was not found.` });
  switch (change.op) {
    case "add_market": {
      const id = crypto.randomUUID();
      const sort = (await database.prepare("SELECT COALESCE(MAX(sort), 0) + 1 AS next FROM player_markets WHERE account_id = ?").bind(accountId).first<{ next: number }>())?.next ?? 1;
      await database.batch([
        database.prepare("INSERT INTO player_markets(id, account_id, country, level_tier, sort, active, created_by, created_at, updated_by, updated_at) VALUES (?,?,?,?,?,1,?,?,?,?)")
          .bind(id, accountId, change.country, change.levelTier, sort, actor.id, at, actor.id, at),
        ...logged("market_added", { country: change.country, levelTier: change.levelTier }),
      ]);
      return { ok: true, id };
    }
    case "edit_market": case "remove_market": {
      const row = await database.prepare("SELECT country, level_tier, active FROM player_markets WHERE id = ? AND account_id = ?").bind(change.id, accountId).first<{ country: string; level_tier: string; active: number }>();
      if (!row || (change.op === "edit_market" && !row.active)) return missing("market");
      if (change.op === "remove_market") {
        if (!row.active) return { ok: true, id: change.id };
        await database.batch([
          database.prepare("UPDATE player_markets SET active = 0, updated_by = ?, updated_at = ? WHERE id = ?").bind(actor.id, at, change.id),
          ...logged("market_removed", { country: row.country, levelTier: currentLevel(row.level_tier) }),
        ]);
        return { ok: true, id: change.id };
      }
      if (!tierChoiceOk(change.levelTier, row.level_tier)) return { ok: false, status: 400, error: MARKET_LEVEL_ERROR };
      if (row.country === change.country && currentLevel(row.level_tier) === change.levelTier) return { ok: true, id: change.id };
      await database.batch([
        database.prepare("UPDATE player_markets SET country = ?, level_tier = ?, updated_by = ?, updated_at = ? WHERE id = ?").bind(change.country, change.levelTier, actor.id, at, change.id),
        ...logged("market_updated", { from: { country: row.country, levelTier: currentLevel(row.level_tier) }, to: { country: change.country, levelTier: change.levelTier } }),
      ]);
      return { ok: true, id: change.id };
    }
    case "add_feedback": {
      const id = crypto.randomUUID();
      await database.batch([
        database.prepare("INSERT INTO club_feedback(id, account_id, body, kind, action, created_by, created_at) VALUES (?,?,?,?,?,?,?)").bind(id, accountId, change.body, change.kind, change.action, actor.id, at),
        ...logged("club_feedback_added", { id, kind: change.kind, action: change.action }),
      ]);
      // Best effort, after the save: the card is stored even when the bell fails.
      try {
        await database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
          .bind(crypto.randomUUID(), accountId, "club_feedback", FEEDBACK_NOTICE_TITLE, change.body, "/player/market", at).run();
      } catch { log("club_feedback_notice_failed"); }
      return { ok: true, id };
    }
    case "resolve_feedback": {
      const row = await database.prepare("SELECT resolved_at FROM club_feedback WHERE id = ? AND account_id = ?").bind(change.id, accountId).first<{ resolved_at: string | null }>();
      if (!row) return missing("feedback");
      if (row.resolved_at) return { ok: true, id: change.id };
      await database.batch([
        database.prepare("UPDATE club_feedback SET resolved_at = ?, resolved_by = ? WHERE id = ?").bind(at, actor.id, change.id),
        ...logged("club_feedback_resolved", { id: change.id }),
      ]);
      return { ok: true, id: change.id };
    }
    case "review_clip": {
      const row = await database.prepare(`SELECT status FROM player_extra_clips WHERE id = ? AND account_id = ? AND ${footageOpenSql("player_extra_clips.contact_id")}`).bind(change.id, accountId).first<{ status: string }>();
      if (!row) return missing("clip");
      if (row.status === "reviewed") return { ok: true, id: change.id };
      await database.batch([
        database.prepare("UPDATE player_extra_clips SET status = 'reviewed', reviewed_at = ?, reviewed_by = ? WHERE id = ?").bind(at, actor.id, change.id),
        ...logged("extra_clip_reviewed", { id: change.id }),
      ]);
      return { ok: true, id: change.id };
    }
  }
}

/** POST /api/players/<contact id>/market `{ op, ... }`: `players.market` (admins and Creatives staff, issue #274), same origin. 200 `{ ok, id }`; 400, 401, 403 or 404 with `{ error }`. */
export async function marketRoute(request: Request, deps: { database: D1Database; now?: () => number }, user: (Parameters<typeof workflowDenied>[0] & { id: string }) | null | undefined, contactId: string): Promise<Response> {
  try { requireSameOrigin(request); } catch { return Response.json({ error: "Not allowed." }, { status: 403, headers: NO_STORE }); }
  const denied = workflowDenied(user, "players.market");
  if (denied) return denied;
  const body = await request.json().catch(() => undefined);
  try {
    const result = await changeMarket(deps, user!, contactId, body);
    return result.ok ? Response.json({ ok: true, id: result.id ?? null }, { headers: NO_STORE }) : Response.json({ error: result.error }, { status: result.status, headers: NO_STORE });
  } catch { log("market_change_failed"); return Response.json({ error: "The change could not be saved. Try again." }, { status: 500, headers: NO_STORE }); }
}

/** The player's extra clips for a feedback card: 1 to 5 clips (uploaded first to /api/player/video/upload, or links), each under the clip rule of the footage form. */
export const extraClipsSchema = z.strictObject({
  feedbackId: z.string().trim().min(1).max(64).nullable().prefault(null),
  clips: z.array(footageClipSchema).min(1, "Add at least one clip.").max(EXTRA_CLIPS_MAX, `Add at most ${EXTRA_CLIPS_MAX} clips.`).prefault([]),
}).superRefine((value, context) => {
  const problem = value.clips.map((item, index) => clipProblem(item, index + 1)).find(Boolean);
  if (problem) context.addIssue({ code: "custom", message: problem, path: ["clips"] });
});
export class MarketError extends Error { constructor(message: string, readonly status: number) { super(message); } }

/**
 * Stores the player's extra clips as pending review items. An uploaded file must be in the player's own folder (`resolveFootage`). A feedback card named by the player must be theirs;
 * its "Upload extra clips" action is then done, so it leaves Home's "One thing today". Logged as `extra_clips_sent` on the newest submission.
 */
export async function submitExtraClips(deps: { database: D1Database; files: Pick<R2Bucket, "head"> | undefined; now?: () => number }, own: { accountId: string; contactId: string; actorId?: string }, body: unknown): Promise<{ count: number }> {
  const parsed = extraClipsSchema.safeParse(body);
  if (!parsed.success) throw new MarketError(parsed.error.issues[0]?.message ?? "Check the clips.", 400);
  const database = deps.database, input = parsed.data, at = new Date((deps.now ?? Date.now)()).toISOString();
  if (input.feedbackId && !(await database.prepare("SELECT 1 FROM club_feedback WHERE id = ? AND account_id = ?").bind(input.feedbackId, own.accountId).first()))
    throw new MarketError("This feedback was not found.", 404);
  const { clips } = await resolveFootage(deps.files, own.contactId, { photos: [], clips: input.clips }, database);
  const submission = await newestSubmission(database, own.accountId);
  await database.batch([
    ...clips.map(clip => database.prepare(`INSERT INTO player_extra_clips(id, account_id, contact_id, feedback_id, url, file_key, title, timestamps, duration_seconds, link_kind, status, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,'pending_review',?)`).bind(crypto.randomUUID(), own.accountId, own.contactId, input.feedbackId, clip.url, clip.fileKey, clip.title, clip.timestamps, wholeSeconds(clip.durationSeconds), clip.linkKind, at)),
    ...(input.feedbackId ? [database.prepare("UPDATE club_feedback SET action_done_at = ? WHERE id = ? AND action = 'upload_extra_clips' AND action_done_at IS NULL").bind(at, input.feedbackId)] : []),
    ...(submission ? [event(database, submission.id, at, "extra_clips_sent", own.actorId ?? own.accountId, { count: clips.length, feedbackId: input.feedbackId })] : []),
  ]);
  return { count: clips.length };
}
