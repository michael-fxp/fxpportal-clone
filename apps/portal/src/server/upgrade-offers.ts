import { playerDate } from "@/lib/dates";
import { UPGRADE_CURRENCY, isOneWindow, membershipUpgradePrice } from "@/lib/membership";
import { euro } from "@/lib/payment-plan";
import { upgradeOfferMail } from "@/lib/video-mail";
import { recipients, sendOnce } from "./mail-once";
import { nameOf, playerPlan } from "./payment-flow";
import { deliverPlayerMail, playerAccountsOfContact } from "./player-event-mail";
import type { PlayerMailDeps } from "./player-event-mail";

/**
 * Issue #337 (PRD "Email redesign (Black Card)", PR C, email 23; Senior Developer decisions 7 and 9): the Two Window upgrade offer (migration 0083 `upgrade_offers`).
 *
 * The first time a One Window player's video reaches Player review, the plan gets one offer: opened now, closing 3 days later, at today's upgrade price
 * (`membershipUpgradePrice`, EUR minor units). No offer when the plan is Two Window, already has an upgrade request or has no price. The row is written once per plan, in one
 * conditional INSERT, and only that insert sends the email (through the once-per-event claim). Closing changes only the email and the Membership card's "Offer ends" line:
 * requesting the upgrade stays possible after it, as today.
 */
export const UPGRADE_OFFER_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export type UpgradeOfferRow = { submission_id: string; video_id: string; opened_at: string; closes_at: string; price_minor: number; currency: string };
export const readUpgradeOffer = (database: D1Database, submissionId: string) =>
  database.prepare("SELECT * FROM upgrade_offers WHERE submission_id = ?").bind(submissionId).first<UpgradeOfferRow>();

/** The offer's close time while it is still open at `nowMs`, else null (no offer, or closed). */
export async function openUpgradeOfferClose(database: D1Database, submissionId: string, nowMs: number): Promise<string | null> {
  const offer = await readUpgradeOffer(database, submissionId);
  return offer && Date.parse(offer.closes_at) > nowMs ? offer.closes_at : null;
}

/** The plan still qualifies, in SQL: One Window and no upgrade request. Binds: the submission id. */
const STILL_ONE_WINDOW = `EXISTS (SELECT 1 FROM payment_plans p WHERE p.submission_id = ?1 AND p.package = 'one_window' AND p.funds_received_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM membership_upgrade_requests r WHERE r.submission_id = ?1)`;

/**
 * After the final check passed a video to Player review (`eventId` is that move). Stores and sends the offer only on the video's first pass and only for a qualifying plan.
 * Answers how many emails were claimed (0 or 1). Never throws.
 */
export async function upgradeOfferOnReview(database: D1Database, deps: PlayerMailDeps | undefined, input: { videoId: string; eventId: string; contactId: string }): Promise<number> {
  if (!deps) return 0;
  try {
    const nowMs = (deps.now ?? Date.now)(), at = new Date(nowMs).toISOString(), closes = new Date(nowMs + UPGRADE_OFFER_DAYS * DAY_MS).toISOString();
    let claimed = 0;
    for (const account of await playerAccountsOfContact(database, input.contactId)) {
      const plan = await playerPlan(database, account.id);
      if (!plan || !plan.funds_received_at || !isOneWindow(plan.package)) continue;
      const price = membershipUpgradePrice(plan.pw_one_window_minor);
      if (price === null) continue;
      // First pass only: no earlier move of this video to Player review. Repeated in the INSERT, with the plan's checks, so a race or a stale read stores nothing.
      const inserted = await database.prepare(`INSERT INTO upgrade_offers(submission_id, video_id, opened_at, closes_at, price_minor, currency) SELECT ?1, ?2, ?3, ?4, ?5, ?6
          WHERE ${STILL_ONE_WINDOW} AND NOT EXISTS (SELECT 1 FROM player_video_events e WHERE e.video_id = ?2 AND e.to_status = 'player_review' AND e.from_status IS NOT e.to_status AND e.id <> ?7)
          ON CONFLICT(submission_id) DO NOTHING`).bind(plan.submission_id, input.videoId, at, closes, price, UPGRADE_CURRENCY, input.eventId).run();
      if (inserted.meta.changes !== 1) continue;
      const mail = (to: string) => upgradeOfferMail({ to, firstName: nameOf(plan).split(/\s+/)[0] || account.name.split(/\s+/)[0] || "", price: euro(price), endsOn: playerDate(closes, plan.offer_zone || deps.zone), baseUrl: deps.baseUrl });
      claimed += await sendOnce(database, { email: "23", event: plan.submission_id, targets: recipients([{ audience: "player", to: account.email }]), at,
        // Plain `?` binds: the claim puts its own two binds first (mail-once.ts).
        guard: { sql: `EXISTS (SELECT 1 FROM upgrade_offers o WHERE o.submission_id = ? AND o.opened_at = ? AND o.closes_at > ?) AND ${STILL_ONE_WINDOW.replaceAll("?1", "?")}`, binds: [plan.submission_id, at, at, plan.submission_id, plan.submission_id] },
        deliver: target => deliverPlayerMail(database, deps, mail(target.to), "upgrade_offer") });
    }
    return claimed;
  } catch { console.error(JSON.stringify({ event: "upgrade_offer_failed" })); return 0; }
}
