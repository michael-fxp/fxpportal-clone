import type { GhlContact, GhlField, GhlPlayerDetail } from "@/lib/players";
import type { GhlConfig } from "./ghl";
import { playerProfile } from "./ghl-copy";

/** A GHL contact ID as the Players table has it. Anything else is answered as not found without asking GHL. */
export const CONTACT_ID = /^[A-Za-z0-9_-]{1,120}$/;

/** The signed-in account. It always comes from the session, never from a URL or a request body. */
export type OwnAccount = { id: string; email: string; name: string };
export type OwnContact = { status: "ready"; contactId: string; player: GhlPlayerDetail; copiedAt: string | null; contact: GhlContact; fields: GhlField[] } | { status: "not_linked" | "not_ready" | "mismatch" };

/**
 * The player's own GHL contact (plan 0073): from the newest submission linked to the account, and only when the contact's email is the account's, ignoring case.
 * That email check is what keeps a player out of a contact matched through a guardian's email at approval. Each refusal logs an event name only.
 * Plan 0084 decision 4: the contact (and its email) comes from the D1 copy; with no `player_contacts` row or no copy yet, GHL is read live as before. So a GHL
 * email change reaches this check after a sync or a Refresh. GHL failures throw `GhlError`.
 */
export async function resolveOwnContact(config: GhlConfig, database: D1Database, account: OwnAccount): Promise<OwnContact> {
  const refuse = (status: "not_linked" | "not_ready" | "mismatch", event: string): OwnContact => { console.warn(JSON.stringify({ event })); return { status }; };
  const link = await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(account.id).first<{ ghl_contact_id: string | null }>();
  if (!link?.ghl_contact_id) return refuse("not_linked", "player_home_not_linked");
  if (!CONTACT_ID.test(link.ghl_contact_id)) return refuse("not_ready", "player_home_not_ready");
  const profile = await playerProfile(config, database, link.ghl_contact_id);
  if (!profile) return refuse("not_ready", "player_home_not_ready");
  const { player, copiedAt, contact, fields } = profile;
  if (!player.email || player.email.toLowerCase() !== account.email.trim().toLowerCase()) return refuse("mismatch", "player_home_contact_mismatch");
  return { status: "ready", contactId: link.ghl_contact_id, player, copiedAt, contact, fields };
}
