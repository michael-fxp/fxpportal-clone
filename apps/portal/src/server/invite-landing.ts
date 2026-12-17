import { DEFAULT_BUSINESS_ZONE, heldEndMs, linkExpiryMs, liveHeldDate } from "@/lib/link-expiry";
import type { HeldDate, LinkPlan } from "@/lib/link-expiry";
import { zoneCity } from "@/lib/letter-fields";
import { playerDate } from "@/lib/dates";
import type { LinkLife } from "@/lib/player-invite-mail";
import { readR3Settings } from "@/lib/r3-settings";
import { tokenHash } from "./password";

/**
 * Issue #172 (brief 4.2), issue #595 (R3 4.4): how long a set-password link lives, and what the link shows when it is opened.
 *
 * - A link works until the account's place held date at 23:59 in the player's zone (the latest held date over the account's new-flow plans, as the player or as the parent), and never
 *   less than `link_min_hours` from when it is sent; with no held date (none left: paid, or its end has passed) it works `link_no_held_date_days` days (`inviteLife`, `lib/link-expiry.ts`). The offer's own expiry is enforced
 *   by the portal (the payment pages), never by the link.
 * - A new offer deadline (a reopen, or a new expiry date) moves the account's links to that day's end when it is later (`extendInvitations`).
 * - Once the password is set, the same link opens sign-in (or the portal when signed in) until it would have expired (`inviteLanding`).
 */

/** The latest held date over the account's new-flow plans (as the player, or as the parent) that still waits for payment and ends after `sentAtMs`, or null. */
export async function heldDateOfAccount(database: D1Database, accountId: string, sentAtMs: number, businessZone = DEFAULT_BUSINESS_ZONE): Promise<HeldDate | null> {
  const { results } = await database.prepare(`SELECT p.offer_expires_on, p.offer_deadline_at, p.offer_zone, s.status FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id
    WHERE s.flow_version = 2 AND (s.player_account_id = ?1 OR p.parent_account_id = ?1)`).bind(accountId).all<LinkPlan>();
  const held = results.flatMap(row => liveHeldDate(row, sentAtMs, businessZone) ?? []);
  return held.length ? held.reduce((latest, next) => heldEndMs(next) > heldEndMs(latest) ? next : latest) : null;
}

/** When a link sent now to this account stops working, and how its email says so. */
export async function inviteLife(database: D1Database, accountId: string, sentAtMs: number): Promise<{ expiresMs: number; life: LinkLife }> {
  const [settings, held] = await Promise.all([readR3Settings(database), heldDateOfAccount(database, accountId, sentAtMs)]);
  return { expiresMs: linkExpiryMs({ sentAtMs, held, settings }), life: held ? { heldUntil: playerDate(held.date), city: zoneCity(held.zone) } : { days: settings.link_no_held_date_days } };
}

/** Moves every unrevoked link of the account (open or used) to `untilMs` when that is later than its current expiry. */
export async function extendInvitations(database: D1Database, accountId: string, untilMs: number): Promise<void> {
  const until = Math.floor(untilMs / 1000);
  await database.batch([
    database.prepare("UPDATE auth_tokens SET expires_at = ? WHERE account_id = ? AND kind = 'invite' AND expires_at < ? AND token_hash IN (SELECT token_hash FROM invitations WHERE user_id = ? AND revoked_at IS NULL AND token_hash IS NOT NULL)")
      .bind(until, accountId, until, accountId),
    database.prepare("UPDATE invitations SET expires_at = datetime(?, 'unixepoch') WHERE user_id = ? AND revoked_at IS NULL AND token_hash IS NOT NULL AND expires_at < datetime(?, 'unixepoch')")
      .bind(until, accountId, until),
  ]);
}

export type InviteLanding = { state: "open"; firstName: string } | { state: "used" } | { state: "none" };

/**
 * What /accept-invite shows for `token` at `nowMs`: "open" (set the password; greets the first name), "used" (the password is set and the link has not expired: go to sign-in),
 * or "none" (no such link, revoked, replaced or expired: the page shows "Invalid or expired link" and the new-link form, no password form). Read-only: never claims
 * or consumes the token, never logs it.
 */
export async function inviteLanding(database: D1Database, token: string | null | undefined, nowMs: number): Promise<InviteLanding> {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return { state: "none" };
  const row = await database.prepare(`SELECT a.name, a.status, i.accepted_at FROM invitations i JOIN account a ON a.id = i.user_id
    WHERE i.token_hash = ? AND i.revoked_at IS NULL AND i.expires_at > datetime(?, 'unixepoch') AND a.status <> 'disabled'`)
    .bind(await tokenHash(token), Math.floor(nowMs / 1000)).first<{ name: string | null; status: string; accepted_at: string | null }>();
  if (!row) return { state: "none" };
  if (row.accepted_at || row.status === "active") return { state: "used" };
  // Read-only twin of the submit-time claim in account-auth: the link's token must still be unclaimed and unexpired (a replaced or claimed token answers "none").
  const live = await database.prepare("SELECT 1 FROM auth_tokens WHERE token_hash = ? AND kind = 'invite' AND claim IS NULL AND expires_at > ?")
    .bind(await tokenHash(token), Math.floor(nowMs / 1000)).first();
  if (!live) return { state: "none" };
  return { state: "open", firstName: (row.name ?? "").trim().split(/\s+/)[0] ?? "" };
}
