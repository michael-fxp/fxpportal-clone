import { actorIdOf } from "@/lib/portal-context";
import { MEMBERSHIP_COPY, UPGRADE_CURRENCY, UPGRADE_REQUEST_MESSAGES, isOneWindow, membershipView } from "@/lib/membership";
import type { MembershipView } from "@/lib/membership";
import { euro } from "@/lib/payment-plan";
import { playerInvoices } from "./invoices";
import { hasSecondPayment, nameOf, playerPlan, scheduleOf, secondPayment } from "./payment-flow";
import type { PlanRow } from "./payment-flow";
import { requireSameOrigin } from "./security";
import { openUpgradeOffer } from "./upgrade-offers";
import { can } from "@/lib/permissions";

/**
 * Issue #233 (Premium Directions screen 12): the paid player's Membership page and its "Upgrade to Two Window" request (migration 0066). Everything reads the session's own
 * newest new-flow plan (`playerPlan`), never an id from the URL or the body. Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const NO_STORE = { "cache-control": "no-store" };
type Deps = { database: D1Database; zone: string; now?: () => number };

/** `member`: funds received (the page). `unpaid`: a new-flow plan without funds received (back to Home). `setting_up`: an old-flow player or no plan. */
export type MembershipState = { kind: "member"; view: MembershipView } | { kind: "unpaid" } | { kind: "setting_up" };

type UpgradeRow = { requested_at: string };
const upgradeRequest = (database: D1Database, submissionId: string) =>
  database.prepare("SELECT requested_at FROM membership_upgrade_requests WHERE submission_id = ?").bind(submissionId).first<UpgradeRow>();

/** The split facts (also the parent's view, issue #270): how many parts, how many recorded in full and the part now payable (`secondPayment`, the payment screen's own reading). */
export async function partsOf(database: D1Database, plan: PlanRow) {
  if (!hasSecondPayment(plan)) return { split: false, parts: 1, paidParts: 1, next: null };
  const parts = scheduleOf(plan)?.length ?? 2;
  // Fully paid (#186: every part is recorded; stamped as `club_outreach_started_at`).
  if (plan.club_outreach_started_at) return { split: true, parts, paidParts: parts, next: null };
  const second = await secondPayment(database, plan);
  if (!second) return { split: true, parts, paidParts: 1, next: null };
  if (second.recordedAt) return { split: true, parts, paidParts: second.seq, next: null };
  return { split: true, parts, paidParts: second.seq - 1, next: { amountMinor: Math.max(second.amountMinor - second.recordedMinor, 0), dueOn: second.dueOn } };
}

export async function membershipState(deps: Deps, account: { id: string; name: string }): Promise<MembershipState> {
  const database = deps.database, plan = await playerPlan(database, account.id);
  if (!plan) return { kind: "setting_up" };
  if (!plan.funds_received_at) return { kind: "unpaid" };
  const [parts, invoices, request, offer] = await Promise.all([partsOf(database, plan), playerInvoices(database, plan.submission_id), upgradeRequest(database, plan.submission_id),
    openUpgradeOffer(database, plan.submission_id, (deps.now ?? Date.now)()).catch(() => null)]);
  return {
    kind: "member",
    view: membershipView({
      name: nameOf(plan) || account.name, reference: plan.reference, fundsReceivedAt: plan.funds_received_at, zone: plan.offer_zone || deps.zone,
      package: plan.package, window1: plan.pw_window1, window2Months: plan.pw_window2_months, windows: plan.windows, oneWindowMinor: plan.pw_one_window_minor, twoWindowMinor: plan.pw_two_window_minor,
      ...parts,
      invoices: invoices.map(row => ({ paymentId: row.payment_id, number: row.invoice_number, issuedAt: row.issued_at, seq: row.seq })),
      upgradeRequestedAt: request?.requested_at ?? null,
      upgradeOfferClosesAt: offer?.closesAt ?? null, upgradeOfferPriceMinor: offer?.priceMinor ?? null,
    }),
  };
}

export type UpgradeRequestResult = { ok: true; requestedAt: string; created: boolean } | { ok: false; status: 404 | 409; error: string };

/**
 * The One Window member's "Upgrade to Two Window" request: one per plan (the primary key). A second request changes nothing and answers the first one's time (`created` false),
 * so the page shows "Request sent". Refused: no new-flow plan (404), funds not received, a Two Window plan, no open upgrade offer (issue #363: 3 days from the video delivery) or no price (409). No payment, price or package changes.
 * The first request logs `membership_upgrade_requested` on the plan and tells the closer and the funds reviewers (else the Player Approvers) in one batch with the row.
 */
export async function requestMembershipUpgrade(deps: { database: D1Database; now?: () => number }, account: { id: string; actorId?: string }): Promise<UpgradeRequestResult> {
  const database = deps.database, plan = await playerPlan(database, account.id);
  if (!plan) return { ok: false, status: 404, error: UPGRADE_REQUEST_MESSAGES.notMember };
  if (!plan.funds_received_at) return { ok: false, status: 409, error: UPGRADE_REQUEST_MESSAGES.notMember };
  if (!isOneWindow(plan.package)) return { ok: false, status: 409, error: UPGRADE_REQUEST_MESSAGES.notOneWindow };
  const existing = await upgradeRequest(database, plan.submission_id);
  if (existing) return { ok: true, requestedAt: existing.requested_at, created: false };
  // Issue #363: only while the 3-day offer is open (from the final video's delivery), at its frozen price (Two Window minus One Window). From day 4: 409.
  const offer = await openUpgradeOffer(database, plan.submission_id, (deps.now ?? Date.now)());
  if (!offer) return { ok: false, status: 409, error: UPGRADE_REQUEST_MESSAGES.closed };
  const price = offer.priceMinor;
  if (!(price > 0)) return { ok: false, status: 409, error: UPGRADE_REQUEST_MESSAGES.noPrice };

  const at = new Date((deps.now ?? Date.now)()).toISOString();
  let { results: staff } = await database.prepare("SELECT id FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1").all<{ id: string }>();
  if (!staff.length) staff = (await database.prepare("SELECT id FROM account WHERE role = 'admin' AND status = 'active' AND is_player_approver = 1").all<{ id: string }>()).results;
  const recipients = [...new Set([...(plan.submitted_by_user_id ? [plan.submitted_by_user_id] : []), ...staff.map(row => row.id)])];
  const name = nameOf(plan) || "A player", body = `Upgrade price ${euro(price)} (Two Window minus One Window). Contact the player about the payment and the next steps; no payment has changed.`;
  // Every statement after the insert runs only when this call inserted the row (changes() of the insert), so two clicks at the same moment notify once.
  const inserted = "(SELECT requested_at = ?1 AND requested_by = ?2 FROM membership_upgrade_requests WHERE submission_id = ?3)";
  try {
    await database.batch([
      database.prepare("INSERT INTO membership_upgrade_requests(submission_id, requested_at, requested_by, price_minor, currency) VALUES (?,?,?,?,?) ON CONFLICT(submission_id) DO NOTHING")
        .bind(plan.submission_id, at, actorIdOf(account), price, UPGRADE_CURRENCY),
      database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?4, ?3, ?1, 'membership_upgrade_requested', ?2, ?5 WHERE ${inserted}`)
        .bind(at, actorIdOf(account), plan.submission_id, crypto.randomUUID(), JSON.stringify({ priceMinor: price, currency: UPGRADE_CURRENCY, offerClosesAt: offer.closesAt })),
      ...recipients.map(id => database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) SELECT ?4, ?5, 'membership_upgrade', ?6, ?7, ?8, ?1 WHERE ${inserted}`)
        .bind(at, actorIdOf(account), plan.submission_id, crypto.randomUUID(), id, `${name} asked to upgrade to Two Window`, body, `/approvals/${plan.submission_id}`)),
    ]);
  } catch (error) { log("membership_upgrade_request_failed"); throw error; }
  const saved = await upgradeRequest(database, plan.submission_id);
  return { ok: true, requestedAt: saved?.requested_at ?? at, created: saved?.requested_at === at };
}

/** POST /api/player/membership/upgrade: an active player, same origin. The plan is the session's, never the body's. */
export async function membershipUpgradeRoute(request: Request, deps: { database: D1Database; now?: () => number }, user: { id: string; actorId?: string; role: string; status: string } | null | undefined): Promise<Response> {
  const answer = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: NO_STORE });
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  if (!user || user.status !== "active") return answer({ error: "Sign in required." }, 401);
  if (!can(user, "player.self")) return answer({ error: "Not allowed." }, 403);
  try {
    const result = await requestMembershipUpgrade(deps, user);
    return result.ok ? answer({ ok: true, requestedAt: result.requestedAt }) : answer({ error: result.error }, result.status);
  } catch { return answer({ error: MEMBERSHIP_COPY.requestFailed }, 500); }
}
