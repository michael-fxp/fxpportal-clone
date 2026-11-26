import { submissionReference } from "@/lib/onboarding";
import { contactMessage, whatsappDigits, whatsappLink } from "@/lib/whatsapp";
import { can } from "@/lib/permissions";

/**
 * The signed-in player's contacts card (issue #181): their closer and FXP Support, with WhatsApp links that carry the player's reference.
 * Everything comes from the session's account, never from a URL: the newest registration linked to the account (the same record as the payment gate), the account that
 * submitted it (the closer: name, photo, WhatsApp) and its payment reference (a registration without a payment plan uses its submission reference).
 * The closer without a valid number: the closer button goes to FXP Support, naming the closer. FXP Support without a valid SUPPORT_WHATSAPP: no support row.
 * Only players get the card (parents have their own page).
 */
export type OwnContacts = {
  reference: string | null;
  closer: { id: string; name: string; image: string | null; href: string | null; viaSupport: boolean } | null;
  support: { href: string } | null;
};

/** A stored photo is shown only when it is an https address or a path on this site. */
const safeImage = (value: string | null) => value && (/^https:\/\//i.test(value) || /^\/(?!\/)/.test(value)) ? value : null;

export async function ownContacts(database: D1Database, user: { id: string; role: string; name: string }, supportNumber: string | undefined): Promise<OwnContacts | null> {
  if (!can(user, "player.self")) return null;
  const row = await database.prepare(`SELECT s.id, p.reference, c.id AS closer_id, c.name AS closer_name, c.image AS closer_image, c.whatsapp AS closer_whatsapp
    FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN account c ON c.id = s.submitted_by_user_id
    WHERE s.player_account_id = ? ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`).bind(user.id)
    .first<{ id: string; reference: string | null; closer_id: string | null; closer_name: string | null; closer_image: string | null; closer_whatsapp: string | null }>();
  const reference = row ? row.reference || submissionReference(row.id) : null;
  const message = (target: "closer" | "support", viaSupport = false) => contactMessage({ target, playerName: user.name, reference, closerName: row?.closer_name ?? undefined, viaSupport });
  const support = whatsappDigits(supportNumber) ? { href: whatsappLink(supportNumber, message("support"))! } : null;
  let closer: OwnContacts["closer"] = null;
  if (row?.closer_id && row.closer_name) {
    const own = whatsappLink(row.closer_whatsapp, message("closer"));
    const viaSupport = !own;
    closer = { id: row.closer_id, name: row.closer_name, image: safeImage(row.closer_image), href: own ?? whatsappLink(supportNumber, message("closer", true)), viaSupport };
  }
  return { reference, closer, support };
}
