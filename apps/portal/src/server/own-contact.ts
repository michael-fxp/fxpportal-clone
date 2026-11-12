import type { GhlContact, GhlField, GhlPlayerDetail } from "@/lib/players";
import type { GhlConfig } from "./ghl";
import { playerProfile } from "./ghl-copy";

/** A GHL contact ID as the Players table has it. Anything else is answered as not found without asking GHL. */
export const CONTACT_ID = /^[A-Za-z0-9_-]{1,120}$/;

/** The signed-in account. It always comes from the session, never from a URL or a request body. */
export type OwnAccount = { id: string; email: string; name: string };
export type OwnContact = { status: "ready"; contactId: string; player: GhlPlayerDetail; copiedAt: string | null; contact: GhlContact; fields: GhlField[] } | { status: "not_linked" | "not_ready" | "mismatch" };

/**
 * The player's own GHL contact (plan 0073): from the newest submission linked to the account (else the login's stored link, `player_account_contacts`), and only when the contact's email is the account's, ignoring case.
 * That email check is what keeps a player out of a contact matched through a guardian's email at approval. Each refusal logs an event name only.
 * Plan 0084 decision 4: the contact (and its email) comes from the D1 copy; with no `player_contacts` row or no copy yet, GHL is read live as before. So a GHL
 * email change reaches this check after a sync or a Refresh. GHL failures throw `GhlError`.
 */
export async function resolveOwnContact(config: GhlConfig, database: D1Database, account: OwnAccount): Promise<OwnContact> {
  const refuse = (status: "not_linked" | "not_ready" | "mismatch", event: string): OwnContact => { console.warn(JSON.stringify({ event })); return { status }; };
  const contactId = await ownContactId(database, account.id);
  if (!contactId) return refuse("not_linked", "player_home_not_linked");
  if (!CONTACT_ID.test(contactId)) return refuse("not_ready", "player_home_not_ready");
  const profile = await playerProfile(config, database, contactId);
  if (!profile) return refuse("not_ready", "player_home_not_ready");
  const { player, copiedAt, contact, fields } = profile;
  if (!player.email || player.email.toLowerCase() !== account.email.trim().toLowerCase()) return refuse("mismatch", "player_home_contact_mismatch");
  return { status: "ready", contactId, player, copiedAt, contact, fields };
}

/** The account's contact ID: the newest linked submission first, else the link stored when the login was created (`player_account_contacts`). Unchecked: callers verify the email. */
export async function ownContactId(database: D1Database, accountId: string): Promise<string | null> {
  const link = await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(accountId).first<{ ghl_contact_id: string | null }>();
  if (link?.ghl_contact_id) return link.ghl_contact_id;
  const stored = await database.prepare("SELECT contact_id FROM player_account_contacts WHERE account_id = ?").bind(accountId).first<{ contact_id: string }>();
  return stored?.contact_id ?? null;
}
