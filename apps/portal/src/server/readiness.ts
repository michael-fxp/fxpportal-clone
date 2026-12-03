import { FIRST_WEEK_VIDEO_SETTING, welcomeVideoUrl } from "@/lib/player-tasks";
import { READINESS_TOTAL, liveWindowName, onboardByText } from "@/lib/readiness";
import type { Readiness } from "@/lib/readiness";

/**
 * The readiness home's plan facts and the "You are live" claim (issue #227), for the signed-in player's own newest new-flow registration only. Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));

export type ReadinessPlan = {
  /** "Fri 27 Nov": the plan's last day to onboard; "" when unknown. */ onboardBy: string;
  /** The window the live screen names ("January"), or null. */ window: string | null;
  /** The plan is fully paid (a split counts once its last payment is recorded). Issue #391: this is not when club outreach starts (R2: once the CV and video are approved). */ fullyPaid: boolean;
  /** "Your first week, from Jay" (the `first_week_video_url` setting, https only), or null: a placeholder card. */ firstWeekVideoUrl: string | null;
};
type Row = { offer_expires_on: string | null; windows: string | null; window1: string | null; club_outreach_started_at: string | null; first_week: string | null };

/** The plan facts the readiness home and the live screen show. Null without a new-flow plan; never throws. */
export async function readinessPlan(database: D1Database, accountId: string): Promise<ReadinessPlan | null> {
  try {
    const row = await database.prepare(`SELECT p.offer_expires_on, p.windows, w.window1, x.club_outreach_started_at, (SELECT value FROM portal_settings WHERE key = ?) AS first_week
      FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN payment_plan_extras x ON x.submission_id = s.id LEFT JOIN plan_pathway w ON w.submission_id = s.id
      WHERE s.player_account_id = ? AND s.flow_version = 2 ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`).bind(FIRST_WEEK_VIDEO_SETTING, accountId).first<Row>();
    if (!row) return null;
    return { onboardBy: onboardByText(row.offer_expires_on), window: liveWindowName(row.window1, row.windows), fullyPaid: !!row.club_outreach_started_at, firstWeekVideoUrl: welcomeVideoUrl(row.first_week) };
  } catch { log("readiness_plan_failed"); return null; }
}

/**
 * At 100 (decision 3): stores when the profile went live (`profile_live_at`, once) and claims the player's first sight of "You are live" (`live_seen_at`, once). Both are conditional
 * writes in one batch, so two Home loads at once open the screen once. True only for the load that claims it; under 100 it writes nothing.
 */
export async function claimLive(deps: { database: D1Database; now?: () => number }, accountId: string, readiness: Pick<Readiness, "score">): Promise<boolean> {
  if (readiness.score < READINESS_TOTAL) return false;
  const database = deps.database;
  const found = await database.prepare("SELECT s.id FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.player_account_id = ? AND s.flow_version = 2 ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1")
    .bind(accountId).first<{ id: string }>();
  if (!found) return false;
  const at = new Date((deps.now ?? Date.now)()).toISOString();
  const results = await database.batch([
    database.prepare(`INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?)
      ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at WHERE payment_plan_extras.profile_live_at IS NULL`).bind(found.id, at),
    database.prepare("UPDATE payment_plan_extras SET live_seen_at = ? WHERE submission_id = ? AND live_seen_at IS NULL AND profile_live_at IS NOT NULL").bind(at, found.id),
  ]);
  return results[1].meta.changes === 1;
}
