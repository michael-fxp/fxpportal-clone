import { SEND, requestWhatsapp } from "./payment-flow-contact";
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

export type StoredLink = { state: "live"; link: string; id: string } | { state: "accepted" } | { state: "none" };
/** The plan's stored link, as it stands now: live (open and not expired at `nowMs`), accepted (the player set a password: the account is active or the invitation was used), or none. */
export async function currentInviteLink(database: D1Database, submissionId: string, accountId: string, nowMs: number, holder: LinkHolder = "player"): Promise<StoredLink> {
  const column = COLUMNS[holder];
  const row = await database.prepare(`SELECT p.${column.link} AS link, p.${column.id} AS id, i.accepted_at AS accepted, (i.revoked_at IS NULL AND i.expires_at > datetime(?, 'unixepoch')) AS open,
      (SELECT status FROM account WHERE id = ?) AS status
    FROM payment_plans p LEFT JOIN invitations i ON i.id = p.${column.id} AND i.user_id = ? WHERE p.submission_id = ?`)
    .bind(Math.floor(nowMs / 1000), accountId, accountId, submissionId).first<{ link: string | null; id: string | null; accepted: string | null; open: number | null; status: string | null }>();
  if (!row) return { state: "none" };
  if (row.status === "active" || row.accepted) return { state: "accepted" };
  return row.link && row.id && row.open === 1 ? { state: "live", link: row.link, id: row.id } : { state: "none" };
}

/**
 * Issue #155: the player's stored invitation as the setup WhatsApp reads it (read only: it never mints or revokes). `accepted`: the player set a password. `live`: open and not
 * expired. `expired`: still open but past its expiry (renewed by email first). `revoked`: replaced or withdrawn. `none`: no
 * invitation is stored.
 */
export type SetupInvite = { state: "accepted" } | { state: "live"; id: string; link: string } | { state: "expired"; id: string } | { state: "revoked"; id: string } | { state: "none" };
export async function setupInvite(database: D1Database, submissionId: string, accountId: string, nowMs: number): Promise<SetupInvite> {
  const row = await database.prepare(`SELECT p.invite_link AS link, p.invite_id AS id, i.id AS found, i.accepted_at AS accepted, i.revoked_at AS revoked,
      (i.expires_at > datetime(?, 'unixepoch')) AS unexpired, (SELECT status FROM account WHERE id = ?) AS status
    FROM payment_plans p LEFT JOIN invitations i ON i.id = p.invite_id AND i.user_id = ? WHERE p.submission_id = ?`)
    .bind(Math.floor(nowMs / 1000), accountId, accountId, submissionId)
    .first<{ link: string | null; id: string | null; found: string | null; accepted: string | null; revoked: string | null; unexpired: number | null; status: string | null }>();
  if (!row) return { state: "none" };
  if (row.status === "active" || row.accepted) return { state: "accepted" };
  if (!row.id || !row.found || !row.link) return { state: "none" };
  if (row.revoked) return { state: "revoked", id: row.id };
  if (row.unexpired !== 1) return { state: "expired", id: row.id };
  return { state: "live", id: row.id, link: row.link };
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
  return requestWhatsapp(deps, submissionId, "set_password", { ...values, setPasswordUrl: current.link }, { check: async () => {
    // Issue #155: checked first, and again with a fresh clock right before the tag add: never a revoked, used, expired or replaced link (closed, no retry: the resend owns it).
    const now = await currentInviteLink(deps.database, submissionId, accountId, (deps.now ?? Date.now)());
    return now.state === "live" && now.link === current.link ? SEND : { skip: now.state === "accepted" ? "password_set" : "link_changed" };
  } });
}
