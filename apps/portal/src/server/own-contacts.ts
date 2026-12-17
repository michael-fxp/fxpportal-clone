import { submissionReference } from "@/lib/onboarding";
import { EMAIL_SUPPORT_ADDRESS } from "@/lib/email-layout";
import { contactEmailHref } from "@/lib/player-contacts";
import { can } from "@/lib/permissions";
import { supportMessagingEnabled } from "./support-messaging";

/**
 * The signed-in player's contacts card (issue #181), in two states by payment (issue #364, R2 §6.1):
 * - Before funds are confirmed: the closer (name, photo and an email link to the closer's account email, with the player's reference). No FXP Support row.
 *   With no closer, or a closer without an email, the onboarding email (`EMAIL_SUPPORT_ADDRESS`).
 * - After funds are confirmed: only the line "Questions or problems with the portal? Email onboarding@futxperform.com." (`fundsConfirmed`); everything else happens in portal Messages.
 * Issue #438: with `support_messaging` on (`messaging`) the card's support entry is "Message the team", a link to the player's team thread, in both states (`playerContactRows`, `playerContactsMessage`).
 * Funds are confirmed when the plan has `funds_received_at`; an old-flow registration (no payment plan) counts once it is approved.
 * Everything comes from the session's account, never from a URL: the newest registration linked to the account (the same record as the payment gate) and the account that
 * submitted it (the closer). Its payment reference (a registration without a payment plan uses its submission reference) goes in the email's subject.
 * Only players get the card (parents have their own page). No chat app link on it (the automatic GHL messages are separate and unchanged).
 */
export type OwnContacts = {
  reference: string | null;
  fundsConfirmed: boolean;
  closer: { id: string; name: string; image: string | null; href: string | null } | null;
  /** Before funds are confirmed, when there is no closer to email: the onboarding email link. Null otherwise. */
  support: { email: string; href: string } | null;
  /** Issue #438: `support_messaging` is on, so the card's support entry is the player's team thread instead of the onboarding email. */
  messaging: boolean;
};

/** A stored photo is shown only when it is an https address or a path on this site. */
const safeImage = (value: string | null) => value && (/^https:\/\//i.test(value) || /^\/(?!\/)/.test(value)) ? value : null;
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

export async function ownContacts(database: D1Database, user: { id: string; role: string; name: string }): Promise<OwnContacts | null> {
  if (!can(user, "player.self")) return null;
  const [messaging, row] = await Promise.all([supportMessagingEnabled(database).catch(() => false), database.prepare(`SELECT s.id, s.status, s.flow_version, p.reference, p.submission_id AS plan_id, p.funds_received_at,
      c.id AS closer_id, c.name AS closer_name, c.image AS closer_image, c.email AS closer_email
    FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN account c ON c.id = s.submitted_by_user_id
    WHERE s.player_account_id = ? ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`).bind(user.id)
    .first<{ id: string; status: string; flow_version: number; reference: string | null; plan_id: string | null; funds_received_at: string | null;
      closer_id: string | null; closer_name: string | null; closer_image: string | null; closer_email: string | null }>()]);
  const reference = row ? row.reference || submissionReference(row.id) : null;
  const fundsConfirmed = !!row && (row.plan_id ? !!row.funds_received_at : row.flow_version !== 2 && row.status === "approved");
  if (fundsConfirmed) return { reference, fundsConfirmed, closer: null, support: null, messaging };
  const closer = row?.closer_id && row.closer_name ? {
    id: row.closer_id, name: row.closer_name, image: safeImage(row.closer_image),
    href: contactEmailHref(row.closer_email, { playerName: user.name, reference, greeting: `Hi ${firstName(row.closer_name) || "there"}` }),
  } : null;
  // No closer, or a closer the player cannot email: the onboarding email, so the card always has a way to reach the team.
  const support = closer?.href ? null : { email: EMAIL_SUPPORT_ADDRESS, href: contactEmailHref(EMAIL_SUPPORT_ADDRESS, { playerName: user.name, reference, greeting: "Hi" })! };
  return { reference, fundsConfirmed, closer, support, messaging };
}
