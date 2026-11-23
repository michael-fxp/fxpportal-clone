import { playerGate } from "@/lib/payment-plan";
import { withDefaults, whatsappNumber } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { registrationRow } from "@/lib/players";
import type { GhlContact, GhlField, GhlPlayerDetail } from "@/lib/players";
import type { GhlConfig } from "./ghl";
import { playerProfile } from "./ghl-copy";
import type { PlayerProfile } from "./ghl-copy";

/** A GHL contact ID as the Players table has it. Anything else is answered as not found without asking GHL. */
export const CONTACT_ID = /^[A-Za-z0-9_-]{1,120}$/;

/** The signed-in account. It always comes from the session, never from a URL or a request body. */
export type OwnAccount = { id: string; email: string; name: string };
export type OwnContact = { status: "ready"; contactId: string; player: GhlPlayerDetail; copiedAt: string | null; contact: GhlContact; fields: GhlField[]; portalOnly?: boolean } | { status: "not_linked" | "not_ready" | "mismatch" };

/**
 * The player's own GHL contact (plan 0073): from the newest submission linked to the account (else the login's stored link, `player_account_contacts`), and only when the contact's email is the account's, ignoring case.
 * That email check is what keeps a player out of a contact matched through a guardian's email at approval. Each refusal logs an event name only.
 * Plan 0084 decision 4: the contact (and its email) comes from the D1 copy; with no `player_contacts` row or no copy yet, GHL is read live as before. So a GHL
 * email change reaches this check after a sync or a Refresh. GHL failures throw `GhlError`.
 */
export async function resolveOwnContact(config: GhlConfig, database: D1Database, account: OwnAccount, options: { quiet?: boolean } = {}): Promise<OwnContact> {
  // `quiet`: no event; the caller logs it once (the player pages resolve once per request for the sidebar and the page, issue #143).
  const refuse = (status: "not_linked" | "not_ready" | "mismatch", event: string): OwnContact => { if (!options.quiet) console.warn(JSON.stringify({ event })); return { status }; };
  const contactId = await ownContactId(database, account.id);
  if (!contactId) return refuse("not_linked", "player_home_not_linked");
  if (!CONTACT_ID.test(contactId)) return refuse("not_ready", "player_home_not_ready");
  const profile = isPortalOnly(contactId) ? undefined : await playerProfile(config, database, contactId);
  if (!profile) {
    // No GHL contact to read (a `skipped-` ID on read-only GHL, or the contact is gone): the account's own approved registration for this contact, whose player email is the account's.
    const portal = await portalProfile(database, contactId, account);
    if (!portal) return refuse("not_ready", "player_home_not_ready");
    return { status: "ready", contactId, ...portal, portalOnly: true };
  }
  const { player, copiedAt, contact, fields } = profile;
  if (!player.email || player.email.toLowerCase() !== account.email.trim().toLowerCase()) return refuse("mismatch", "player_home_contact_mismatch");
  return { status: "ready", contactId, player, copiedAt, contact, fields };
}

/** The event `resolveOwnContact` logs for each refusal. */
export const OWN_CONTACT_EVENTS = { not_linked: "player_home_not_linked", not_ready: "player_home_not_ready", mismatch: "player_home_contact_mismatch" } as const;

/** A contact ID approval stored while GHL was read-only (`createContact` answers `skipped-<uuid>`): GHL never had it, so it is never asked. */
export const isPortalOnly = (contactId: string) => contactId.startsWith("skipped-");

type ApprovedRow = { answers_json: string; player_email: string };

/**
 * The profile built from the portal's own data when GHL has no contact: the newest approved registration stored against this contact ID. With an account, only that account's
 * registrations whose player email is the account's; a new-flow registration (plan 0108) counts from setup, the payment gate decides when it opens (the email check of a real contact, on the registration instead). Fields GHL alone holds (date of birth, positions, passport, club) stay empty.
 */
export async function portalProfile(database: D1Database, contactId: string, account?: OwnAccount): Promise<PlayerProfile | undefined> {
  const row = account
    ? await database.prepare("SELECT answers_json, player_email FROM onboarding_submissions WHERE ghl_contact_id = ? AND (status = 'approved' OR flow_version = 2) AND player_account_id = ? AND lower(trim(player_email)) = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1")
      .bind(contactId, account.id, account.email.trim().toLowerCase()).first<ApprovedRow>()
    : await database.prepare("SELECT answers_json, player_email FROM onboarding_submissions WHERE ghl_contact_id = ? AND (status = 'approved' OR flow_version = 2) ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(contactId).first<ApprovedRow>();
  if (!row) return undefined;
  let stored: Partial<OnboardingAnswers> = {};
  try { stored = JSON.parse(row.answers_json) as Partial<OnboardingAnswers>; } catch { /* an unreadable row still has its email */ }
  const answers = withDefaults(stored), email = (answers.playerEmail || row.player_email).trim(), phone = whatsappNumber(answers);
  const base = registrationRow({ id: contactId, status: "pending_review", submittedAt: "", answers: { ...answers, playerEmail: email } });
  delete base.registration;
  const player: GhlPlayerDetail = { ...base, dateOfBirth: null, email, phone, programStatus: "" };
  const contact: GhlContact = { id: contactId, firstName: answers.firstName, lastName: answers.lastName, email, ...(phone ? { phone } : {}) };
  return { player, copiedAt: null, contact, fields: [] };
}

/** The account's contact ID: the newest linked submission first, else the link stored when the login was created (`player_account_contacts`). Unchecked: callers verify the email. */
export async function ownContactId(database: D1Database, accountId: string): Promise<string | null> {
  const link = await database.prepare(`SELECT s.ghl_contact_id, s.flow_version, s.status, p.terms_accepted_at, EXISTS (SELECT 1 FROM invoice_details d WHERE d.submission_id = s.id) AS details
    FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id
    WHERE s.player_account_id = ? ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`).bind(accountId).first<{ ghl_contact_id: string | null; flow_version: number; status: string; terms_accepted_at: string | null; details: number }>();
  // Plan 0108: a new-flow player who may open only the payment screen reaches no contact, so every player API (CV, footage) refuses them, as the pages redirect them.
  // Issue #176: the same while the invoice details screen is open. The CV and footage APIs also check `workOpenFor` (funds confirmed and details in).
  if (link && playerGate({ flowVersion: link.flow_version, status: link.status, termsAccepted: link.terms_accepted_at !== null, invoiceDetails: link.details === 1 })) return null;
  if (link?.ghl_contact_id) return link.ghl_contact_id;
  const stored = await database.prepare("SELECT contact_id FROM player_account_contacts WHERE account_id = ?").bind(accountId).first<{ contact_id: string }>();
  return stored?.contact_id ?? null;
}
