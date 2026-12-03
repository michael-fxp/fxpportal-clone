import { playerDate } from "@/lib/dates";
import { UPGRADE_CURRENCY, isOneWindow, membershipUpgradePrice } from "@/lib/membership";
import { euro } from "@/lib/payment-plan";
import { upgradeOfferMail } from "@/lib/video-mail";
import { can } from "@/lib/permissions";
import { requireSameOrigin } from "./security";
import { recipients, sendOnce } from "./mail-once";
import { nameOf, playerPlan } from "./payment-flow";
import { deliverPlayerMail, playerAccountsOfContact } from "./player-event-mail";
import type { PlayerMailDeps } from "./player-event-mail";

/**
 * Issue #337 (PRD "Email redesign (Black Card)", PR C, email 23; Senior Developer decisions 7 and 9): the Two Window upgrade offer (migration 0083 `upgrade_offers`).
 *
 * Issue #363 (R2 §5.2, decisions Q3 and Q4): the offer opens when the player's final highlight video is delivered (the video reaches `done`), not at Player review, at the
 * Two Window price minus the One Window price frozen on the plan (`membershipUpgradePrice`, EUR minor units). It is open for 3 days: a pop-up once (`popup_seen_at`), a banner
 * with a countdown and the request on the Membership page. From day 4 all three are gone and a request is refused (409). No offer when the plan is Two Window, already has an
 * upgrade request or has no price. The row is written once per plan, in one conditional INSERT, and only that insert sends the email (through the once-per-event claim).
 */
export const UPGRADE_OFFER_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export type UpgradeOfferRow = { submission_id: string; video_id: string; opened_at: string; closes_at: string; price_minor: number; currency: string; popup_seen_at?: string | null };
export const readUpgradeOffer = (database: D1Database, submissionId: string) =>
  database.prepare("SELECT * FROM upgrade_offers WHERE submission_id = ?").bind(submissionId).first<UpgradeOfferRow>();

/** The offer while it is still open at `nowMs` (its close time and frozen price), else null (no offer, or closed). */
export async function openUpgradeOffer(database: D1Database, submissionId: string, nowMs: number): Promise<{ closesAt: string; priceMinor: number; popupSeen: boolean } | null> {
  const offer = await readUpgradeOffer(database, submissionId);
  return offer && Date.parse(offer.closes_at) > nowMs ? { closesAt: offer.closes_at, priceMinor: offer.price_minor, popupSeen: !!offer.popup_seen_at } : null;
}
/** The offer's close time while it is still open at `nowMs`, else null (no offer, or closed). */
export async function openUpgradeOfferClose(database: D1Database, submissionId: string, nowMs: number): Promise<string | null> {
  return (await openUpgradeOffer(database, submissionId, nowMs))?.closesAt ?? null;
}
/** Issue #363: claims the player's one sight of the upgrade pop-up: true once only, while the offer is open and no request was sent (a conditional write on `popup_seen_at`). */
export async function claimUpgradePopup(database: D1Database, submissionId: string, nowMs: number): Promise<boolean> {
  const at = new Date(nowMs).toISOString();
  const result = await database.prepare(`UPDATE upgrade_offers SET popup_seen_at = ? WHERE submission_id = ? AND popup_seen_at IS NULL AND closes_at > ?
    AND NOT EXISTS (SELECT 1 FROM membership_upgrade_requests r WHERE r.submission_id = upgrade_offers.submission_id)`).bind(at, submissionId, at).run();
  return result.meta.changes === 1;
}

/** The plan still qualifies, in SQL: One Window and no upgrade request. Binds: the submission id. */
const STILL_ONE_WINDOW = `EXISTS (SELECT 1 FROM payment_plans p WHERE p.submission_id = ?1 AND p.package = 'one_window' AND p.funds_received_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM membership_upgrade_requests r WHERE r.submission_id = ?1)`;

/**
 * Issue #363: after the player approved their final highlight video (it moved to `done`; `eventId` is that move). Stores and sends the offer only on the video's first delivery
 * and only for a qualifying plan. Answers how many emails were claimed (0 or 1). Never throws.
 */
export async function upgradeOfferOnDelivery(database: D1Database, deps: PlayerMailDeps | undefined, input: { videoId: string; eventId: string; contactId: string }): Promise<number> {
  if (!deps) return 0;
  try {
    const nowMs = (deps.now ?? Date.now)(), at = new Date(nowMs).toISOString(), closes = new Date(nowMs + UPGRADE_OFFER_DAYS * DAY_MS).toISOString();
    let claimed = 0;
    for (const account of await playerAccountsOfContact(database, input.contactId)) {
      const plan = await playerPlan(database, account.id);
      if (!plan || !plan.funds_received_at || !isOneWindow(plan.package)) continue;
      const price = membershipUpgradePrice(plan.pw_one_window_minor, plan.pw_two_window_minor);
      if (price === null) continue;
      // First delivery only: no earlier move of this video to done. Repeated in the INSERT, with the plan's checks, so a race or a stale read stores nothing.
      const inserted = await database.prepare(`INSERT INTO upgrade_offers(submission_id, video_id, opened_at, closes_at, price_minor, currency) SELECT ?1, ?2, ?3, ?4, ?5, ?6
          WHERE ${STILL_ONE_WINDOW} AND NOT EXISTS (SELECT 1 FROM player_video_events e WHERE e.video_id = ?2 AND e.to_status = 'done' AND e.from_status IS NOT e.to_status AND e.id <> ?7)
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

/**
 * Issue #363: what the player frame shows for the upgrade offer: the price and the close time while the offer of the player's own One Window plan is open and no request was
 * sent, and whether the pop-up still has to show (`popup_seen_at` empty). Reading changes nothing: the pop-up claims its one sight from the browser once it is on screen
 * (`upgradePopupSeenRoute`), so a page that only redirects (`/` to `/player/home` after sign in) never uses it up. Null otherwise; a failed read is null (nothing shows).
 */
export async function upgradePrompt(database: D1Database, accountId: string, nowMs: number): Promise<{ price: string; closesAt: string; popup: boolean } | null> {
  try {
    const plan = await playerPlan(database, accountId);
    if (!plan || !plan.funds_received_at || !isOneWindow(plan.package)) return null;
    const requested = await database.prepare("SELECT 1 AS n FROM membership_upgrade_requests WHERE submission_id = ?").bind(plan.submission_id).first<{ n: number }>();
    if (requested) return null;
    const offer = await openUpgradeOffer(database, plan.submission_id, nowMs);
    if (!offer) return null;
    return { price: euro(offer.priceMinor), closesAt: offer.closesAt, popup: !offer.popupSeen };
  } catch { console.error(JSON.stringify({ event: "upgrade_prompt_failed" })); return null; }
}

/**
 * POST /api/player/membership/offer-seen (issue #363): the pop-up was shown, so it is claimed for the session's own plan (never an id from the body). Same origin, an active player.
 * Answers `{ claimed }` (true the first time only). Nothing else changes.
 */
export async function upgradePopupSeenRoute(request: Request, deps: { database: D1Database; now?: () => number }, user: { id: string; role: string; status: string } | null | undefined): Promise<Response> {
  const answer = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  if (!user || user.status !== "active") return answer({ error: "Sign in required." }, 401);
  if (!can(user, "player.self")) return answer({ error: "Not allowed." }, 403);
  try {
    const plan = await playerPlan(deps.database, user.id);
    if (!plan) return answer({ claimed: false });
    return answer({ claimed: await claimUpgradePopup(deps.database, plan.submission_id, (deps.now ?? Date.now)()) });
  } catch { console.error(JSON.stringify({ event: "upgrade_popup_seen_failed" })); return answer({ error: "Not saved." }, 500); }
}
