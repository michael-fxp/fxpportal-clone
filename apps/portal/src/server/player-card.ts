import { clubCardData } from "@/lib/club-card";
import type { CardAudience, CardPlan, CardProfile, ClubCardData } from "@/lib/club-card";
import { readCvAnswers } from "@/lib/cv-answers";
import { todayIn } from "@/lib/payment-plan";
import { regionOf } from "@/lib/regions";
import type { RegionMapping } from "@/lib/regions";
import { footageIdOf } from "@/lib/video-files";
import { approvedCv } from "./cv";
import { readAnswersRow, submittedPhotoKey } from "./cv-answers";
import { countryRegions } from "./journey-admin";
import { CONTACT_ID } from "./own-contact";
import { doneVideoLink } from "./videos";

/**
 * Issue #232: the club card's rows, from D1 only (no GHL call, so the public page cannot be used to read GHL). The CV answers are the submitted ones (what the FXP CV was made
 * from), else the draft; the plan is the newest new-flow registration of the contact (and, for the player's own card, of their account); the video is the finished one.
 */
const PLAN_SQL = `SELECT p.playing_level, p.target_country, p.profile_json, g.regions_json, w.window1_level FROM onboarding_submissions s
  JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN player_goals g ON g.submission_id = s.id LEFT JOIN plan_pathway w ON w.submission_id = s.id
  WHERE s.ghl_contact_id = ?1 AND s.flow_version = 2 AND (?2 IS NULL OR s.player_account_id = ?2) ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`;

const quiet = <T>(event: string, work: Promise<T>, fallback: T) => work.catch(() => { console.error(JSON.stringify({ event })); return fallback; });

/** The card for one contact. `accountId`: the signed-in player's own account (their own registrations only); `profile`: the GHL profile the Me tab already read. */
export async function clubCard(database: D1Database, input: { contactId: string; audience: CardAudience; accountId?: string; profile?: CardProfile | null; cvName?: string | null; zone?: string; now?: number }): Promise<ClubCardData> {
  const { contactId } = input;
  const [row, plan, videoUrl, mapping] = await Promise.all([
    quiet("club_card_answers_failed", readAnswersRow(database, contactId), null),
    quiet("club_card_plan_failed", database.prepare(PLAN_SQL).bind(contactId, input.accountId ?? null).first<CardPlan>(), null),
    quiet("club_card_video_failed", doneVideoLink(database, contactId), ""),
    quiet<RegionMapping>("club_card_regions_failed", countryRegions(database), regionOf),
  ]);
  const answers = row ? readCvAnswers(row.submitted_answers ?? row.answers) : null;
  return clubCardData({ contactId, audience: input.audience, today: todayIn(input.zone || "UTC", input.now ?? Date.now()), answers, profile: input.profile, plan, cvName: input.cvName, videoUrl, mapping });
}

/**
 * The public share page `/card/<contactId>` (issue #232): the same rule as the hosted CV `/cv/<contactId>` (#182). Only a contact with an approved CV has a card; anything else,
 * an id that is not a contact id included, is undefined (the page answers 404).
 */
export async function publicClubCard(database: D1Database, contactId: string, zone?: string): Promise<ClubCardData | undefined> {
  if (!CONTACT_ID.test(contactId)) return undefined;
  const cv = await approvedCv(database, contactId);
  if (!cv) return undefined;
  return clubCard(database, { contactId, audience: "public", cvName: cv.player_name, zone });
}

/** The R2 key of the finished highlight video a public card plays, when it is a portal upload and the contact has an approved CV; else undefined (404). */
export async function publicCardVideoKey(database: D1Database, contactId: string): Promise<string | undefined> {
  if (!CONTACT_ID.test(contactId) || !(await approvedCv(database, contactId))) return undefined;
  const row = await database.prepare(`SELECT f.url, f.file_key FROM player_video_files f JOIN player_videos v ON v.id = f.video_id
    WHERE v.ghl_contact_id = ? AND v.status = 'done' AND f.kind = 'final' ORDER BY v.created_at DESC, v.rowid DESC, f.created_at DESC, f.rowid DESC LIMIT 1`).bind(contactId).first<{ url: string; file_key: string | null }>();
  return row?.file_key && footageIdOf(row.url) ? row.file_key : undefined;
}

/** The R2 key of the CV photo a public card shows: the submitted answers' photo, only with an approved CV; else undefined (404). */
export async function publicCardPhotoKey(database: D1Database, contactId: string): Promise<string | undefined> {
  if (!CONTACT_ID.test(contactId) || !(await approvedCv(database, contactId))) return undefined;
  return submittedPhotoKey(database, contactId);
}
