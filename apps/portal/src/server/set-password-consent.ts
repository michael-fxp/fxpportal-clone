import { DEFAULT_BUSINESS_ZONE } from "@/lib/link-expiry";
import { todayIn } from "@/lib/payment-plan";
import { can } from "@/lib/permissions";
import type { LinkTick, PrivacyTick } from "@/lib/privacy";
import { tokenHash } from "./password";
import { linkedChildren } from "./portal-context";
import { provenAdultAccount } from "./referrals";

/**
 * Issue #791: which Privacy Policy tick a set-password link needs, and for which players it is recorded. Decided from the portal's own rows (the link, the account's role, the dates of
 * birth, the parent links), never from the browser. The page draws the tick from it and POST /api/auth/reset-password checks it again.
 *
 * - A player's invite: the player agrees, or a parent or guardian when the player is under 18.
 * - A parent's invite: the parent agrees for each linked player under 18 whose account is not disabled. With none under 18 there is no tick: an adult player agrees on their own screen.
 * - A parent's invite with no such player at all (staff removed the parent, or disabled the player): "not_connected". It cannot set a password yet, or the parent would be active, and
 *   a player linked later sends an active parent no invite, so nobody would tick for that player.
 * - No date of birth on record counts as under 18, as for the referral link (#795).
 * - A password reset, and a staff or partner invite: no tick (null).
 */
export type RequiredTick = { tick: PrivacyTick; playerIds: string[] } | "not_connected";
export type LinkAccount = { account_id: string; kind: string; role: string };

export async function requiredTick(database: D1Database, link: LinkAccount, nowMs: number, zone?: string): Promise<RequiredTick | null> {
  if (link.kind !== "invite") return null;
  const now = new Date(nowMs).toISOString(), today = todayIn(zone || DEFAULT_BUSINESS_ZONE, nowMs), account = { role: link.role };
  const adult = (playerId: string) => provenAdultAccount(database, playerId, now, today);
  if (can(account, "player.self")) return { tick: await adult(link.account_id) ? "player" : "guardian", playerIds: [link.account_id] };
  if (!can(account, "parent.self")) return null;
  const children = await linkedChildren(database, link.account_id);
  if (!children.length) return "not_connected";
  const adults = await Promise.all(children.map(child => adult(child.id)));
  const playerIds = children.filter((_, index) => !adults[index]).map(child => child.id);
  return playerIds.length ? { tick: "parent", playerIds } : null;
}

/** The tick the page behind a link shows, "not_connected", or null. Read-only: never claims the token, never logs it. A link that cannot set a password shows no tick; the submit refuses it. */
export async function tickOfLink(database: D1Database, token: string | null, nowMs: number, zone?: string): Promise<LinkTick | null> {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const link = await database.prepare("SELECT t.account_id,t.kind,a.role FROM auth_tokens t JOIN account a ON a.id=t.account_id WHERE t.token_hash=? AND t.claim IS NULL AND t.expires_at>? AND a.status<>'disabled'")
    .bind(await tokenHash(token), Math.floor(nowMs / 1000)).first<LinkAccount>();
  const required = link && await requiredTick(database, link, nowMs, zone);
  return required === "not_connected" ? required : required?.tick ?? null;
}
