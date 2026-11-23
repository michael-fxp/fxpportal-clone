import { NEW_FLOW_INVITE_DAYS } from "@/lib/player-invite-mail";
import { tokenHash } from "./password";

/**
 * Issue #172 (brief 4.2): how long a new-flow set-password link lives, and what the link shows when it is opened.
 *
 * - A new-flow link (player or parent) lasts 30 days, or until the latest open offer deadline of the account's new-flow plans when that is later. The offer's own expiry is
 *   enforced by the portal (the payment pages), never by the link.
 * - A new offer deadline (a reopen, or a new expiry date) moves the account's links to that deadline when it is later (`extendInvitations`).
 * - Once the password is set, the same link opens sign-in (or the portal when signed in) until it would have expired (`inviteLanding`).
 */
export const inviteLifetimeMs = (nowMs: number, deadlineMs: number | null) => Math.max(nowMs + NEW_FLOW_INVITE_DAYS * 86_400_000, deadlineMs ?? 0);

/** A plan's deadline in ms: the exact deadline when set, else the end of the expiry date (UTC). */
const deadlineOf = (row: { offer_deadline_at: string | null; offer_expires_on: string | null }) => {
  const ms = row.offer_deadline_at ? Date.parse(row.offer_deadline_at) : row.offer_expires_on ? Date.parse(`${row.offer_expires_on}T23:59:59Z`) : NaN;
  return Number.isFinite(ms) ? ms : null;
};

/** The latest offer deadline over the account's new-flow plans (as the player, or as the parent), or null. */
export async function offerDeadlineMs(database: D1Database, accountId: string): Promise<number | null> {
  const { results } = await database.prepare(`SELECT p.offer_deadline_at, p.offer_expires_on FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id
    WHERE s.flow_version = 2 AND (s.player_account_id = ?1 OR p.parent_account_id = ?1)`).bind(accountId).all<{ offer_deadline_at: string | null; offer_expires_on: string | null }>();
  const all = results.map(deadlineOf).filter((ms): ms is number => ms !== null);
  return all.length ? Math.max(...all) : null;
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
