import { requestWhatsapp } from "./payment-flow-contact";
import type { ContactDeps } from "./payment-flow-contact";

/**
 * Plan 0108, review round 13: the new-flow player's current set-password link (owner decision 19 Nov 2026, criterion 3: the WhatsApp message carries the same live link as the email).
 *
 * - `payment_plans.invite_link` / `invite_id` hold the link of the newest emailed invitation. `storeInviteLink` writes them only while that invitation is still open (not revoked, not
 *   accepted), in one statement, so a slower writer whose invitation a newer one revoked cannot overwrite the newer link.
 * - `withInviteLock` serialises every new-flow invitation writer (setup's email, the WhatsApp re-issue, Users > Resend invite) and the set-password WhatsApp request for one account:
 *   a link is never revoked while it is being emailed or sent to WhatsApp by another of these callers. A lock older than the lease is taken as abandoned.
 * - The link is a secret: never logged, never in the evidence log, never selected into an admin API or page payload.
 */
export const INVITE_LOCK_MS = 10 * 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

/** Runs `work` holding the account's invitation lock (`scheduled_sends` key `invite_lock:<account>`). Answers "held" without running it when another caller holds the lock. */
export async function withInviteLock<T>(database: D1Database, accountId: string, nowMs: number, work: () => Promise<T>): Promise<T | "held"> {
  const key = `invite_lock:${accountId}`, token = `${iso(nowMs)}#${crypto.randomUUID()}`;
  const claimed = (await database.prepare(`INSERT INTO scheduled_sends(key, sent_at) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET sent_at = excluded.sent_at WHERE scheduled_sends.sent_at <= ?`).bind(key, token, iso(nowMs - INVITE_LOCK_MS)).run()).meta.changes === 1;
  if (!claimed) return "held";
  try { return await work(); }
  finally { await database.prepare("DELETE FROM scheduled_sends WHERE key = ? AND sent_at = ?").bind(key, token).run().catch(() => undefined); }
}

/** Plan 0109: whose link a plan column pair holds: the player's (`invite_link`, `invite_id`) or the parent's (`parent_invite_link`, `parent_invite_id`). */
export type LinkHolder = "player" | "parent";
const COLUMNS: Record<LinkHolder, { link: string; id: string }> = { player: { link: "invite_link", id: "invite_id" }, parent: { link: "parent_invite_link", id: "parent_invite_id" } };

/** Stores the link for the plan only while its invitation is the open one. True when stored. */
export async function storeInviteLink(database: D1Database, submissionId: string, href: string, invitationId: string, holder: LinkHolder = "player"): Promise<boolean> {
  const column = COLUMNS[holder];
  const result = await database.prepare(`UPDATE payment_plans SET ${column.link} = ?, ${column.id} = ? WHERE submission_id = ?
    AND EXISTS (SELECT 1 FROM invitations WHERE id = ? AND revoked_at IS NULL AND accepted_at IS NULL)`).bind(href, invitationId, submissionId, invitationId).run();
  return result.meta.changes === 1;
}

export type StoredLink = { state: "live"; link: string } | { state: "accepted" } | { state: "none" };
/** The plan's stored link, as it stands now: live (open and not expired at `nowMs`), accepted (the player set a password: the account is active or the invitation was used), or none. */
export async function currentInviteLink(database: D1Database, submissionId: string, accountId: string, nowMs: number, holder: LinkHolder = "player"): Promise<StoredLink> {
  const column = COLUMNS[holder];
  const row = await database.prepare(`SELECT p.${column.link} AS link, i.accepted_at AS accepted, (i.revoked_at IS NULL AND i.expires_at > datetime(?, 'unixepoch')) AS open,
      (SELECT status FROM account WHERE id = ?) AS status
    FROM payment_plans p LEFT JOIN invitations i ON i.id = p.${column.id} AND i.user_id = ? WHERE p.submission_id = ?`)
    .bind(Math.floor(nowMs / 1000), accountId, accountId, submissionId).first<{ link: string | null; accepted: string | null; open: number | null; status: string | null }>();
  if (!row) return { state: "none" };
  if (row.status === "active" || row.accepted) return { state: "accepted" };
  return row.link && row.open === 1 ? { state: "live", link: row.link } : { state: "none" };
}

/**
 * Requests the set_password WhatsApp with the stored live link. Call it holding the account's invitation lock. The link is read again right before the request (after the
 * contact and settings reads inside `requestWhatsapp` would be too late to change it, so it is read last before the call): "no_link" when no live link is stored, "accepted"
 * when the player already set a password (nothing sent).
 */
export async function requestSetPasswordWhatsapp(deps: ContactDeps, submissionId: string, accountId: string, values: Record<string, string>):
  Promise<Awaited<ReturnType<typeof requestWhatsapp>> | "no_link" | "accepted"> {
  const current = await currentInviteLink(deps.database, submissionId, accountId, (deps.now ?? Date.now)());
  if (current.state !== "live") return current.state === "accepted" ? "accepted" : "no_link";
  return requestWhatsapp(deps, submissionId, "set_password", { ...values, setPasswordUrl: current.link }, "player", async () => {
    // Re-checked as close to the GHL write as possible (after the contact and field reads): never a revoked, used or replaced link.
    const now = await currentInviteLink(deps.database, submissionId, accountId, (deps.now ?? Date.now)());
    return now.state === "live" && now.link === current.link;
  });
}
