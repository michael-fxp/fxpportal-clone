import { playerGate } from "@/lib/payment-plan";
import { withDefaults, whatsappNumber } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { registrationRow } from "@/lib/players";
import type { GhlContact, GhlField, GhlPlayerDetail } from "@/lib/players";
import type { GhlConfig } from "./ghl";
import { parseCopy } from "@/lib/ghl-contact";
import { copiedProfile, playerCopyFirst, playerProfile, storedProfile } from "./ghl-copy";
import type { Defer, PlayerProfile } from "./ghl-copy";

/** A GHL contact ID as the Players table has it. Anything else is answered as not found without asking GHL. */
export const CONTACT_ID = /^[A-Za-z0-9_-]{1,120}$/;

/** The signed-in account. It always comes from the session, never from a URL or a request body. */
/** `actorId` (issue #605): the guardian's own account when a guardian acts for this player; absent otherwise (the player acts as themselves). */
export type OwnAccount = { id: string; email: string; name: string; actorId?: string };
export type OwnContact = { status: "ready"; contactId: string; player: GhlPlayerDetail; copiedAt: string | null; contact: GhlContact; fields: GhlField[]; portalOnly?: boolean } | { status: "not_linked" | "not_ready" | "mismatch" };

/**
 * The player's own GHL contact (plan 0073): from the newest submission linked to the account (else the login's stored link, `player_account_contacts`), and only when the contact's email is the account's, ignoring case.
 * That email check is what keeps a player out of a contact matched through a guardian's email at approval. Each refusal logs an event name only.
 * Plan 0084 decision 4: the contact (and its email) comes from the D1 copy; with no `player_contacts` row or no copy yet, GHL is read live as before. So a GHL
 * email change reaches this check after a sync or a Refresh. GHL failures throw `GhlError`.
 */
export async function resolveOwnContact(config: GhlConfig, database: D1Database, account: OwnAccount, options: { quiet?: boolean; profile?: (contactId: string) => Promise<PlayerProfile | undefined> } = {}): Promise<OwnContact> {
  // `quiet`: no event; the caller logs it once (the player pages resolve once per request for the sidebar and the page, issue #143).
  const refuse = (status: "not_linked" | "not_ready" | "mismatch", event: string): OwnContact => { if (!options.quiet) console.warn(JSON.stringify({ event })); return { status }; };
  const contactId = await ownContactId(database, account.id);
  if (!contactId) return refuse("not_linked", "player_home_not_linked");
  if (!CONTACT_ID.test(contactId)) return refuse("not_ready", "player_home_not_ready");
  // `profile`: how the contact is read (issue #538: the copy-first read); by default the D1 copy, else GHL live.
  const profile = isPortalOnly(contactId) ? undefined : await (options.profile ?? (id => playerProfile(config, database, id)))(contactId);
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

/**
 * Issue #538 (PRD #535, AC 6): `resolveOwnContact` from D1 alone, for the render path: the same link, gate and email check on the D1 copy (`playerCopyFirst`; a copy older
 * than 15 minutes is refreshed after the response). `no_copy`: the contact is a GHL contact with no copy yet, so only GHL can answer; the caller then reads it in a streamed
 * section (`resolveOwnContact`), never before the shell. Quiet, as the player pages' per-request read.
 */
export async function ownContactFromCopy(config: GhlConfig, database: D1Database, account: OwnAccount, defer: Defer): Promise<OwnContact | { status: "no_copy" }> {
  let noCopy = false;
  const own = await resolveOwnContact(config, database, account, { quiet: true, profile: async contactId => {
    const read = await playerCopyFirst(config, database, contactId, defer);
    if (read.status === "copy") return read.value;
    noCopy = true;
    return undefined;
  } });
  return noCopy ? { status: "no_copy" } : own;
}

/** What D1 alone says about the account's own contact (issue #510): owned, refused (the same refusal `resolveOwnContact` gives), or undecided (only GHL can tell). */
export type D1Ownership = { status: "owned"; contactId: string } | { status: "refused" } | { status: "undecided" };

/**
 * Issue #510: the fast path of `resolveOwnContact` for routes that only need the contact ID (the footage files), so a page that asks for several files at once makes no GHL
 * call per file. The same link and payment gate (`ownContactId`). Owned: the D1 copy's email is the account's, or with no copy, the account's own registration for this contact
 * has the account's email (as `portalProfile`). Refused, with no GHL call, wherever `resolveOwnContact` would refuse without GHL: no link, a bad ID, a copy with another email,
 * a portal-only ID with no such registration. Undecided otherwise (a GHL contact with no copy and no matching registration): the caller asks `resolveOwnContact`.
 */
export async function ownContactFromD1(database: D1Database, account: OwnAccount): Promise<D1Ownership> {
  const contactId = await ownContactId(database, account.id);
  if (!contactId || !CONTACT_ID.test(contactId)) return { status: "refused" };
  const email = account.email.trim().toLowerCase(), owned = { status: "owned", contactId } as const, refused = { status: "refused" } as const;
  if (!isPortalOnly(contactId)) {
    const row = await database.prepare("SELECT contact_json, contact_copied_at FROM player_contacts WHERE contact_id = ?").bind(contactId).first<{ contact_json: string; contact_copied_at: string | null }>();
    const copy = row?.contact_copied_at ? parseCopy(row.contact_json) : null;
    // The email `storedProfile` would give (`mapPlayerDetail`: the copy's email, trimmed), checked as `resolveOwnContact` checks it.
    if (copy) { const copied = String(copy.email ?? "").trim().toLowerCase(); return copied && copied === email ? owned : refused; }
  }
  const registration = await database.prepare("SELECT 1 AS found FROM onboarding_submissions WHERE ghl_contact_id = ? AND (status = 'approved' OR flow_version = 2) AND player_account_id = ? AND lower(trim(player_email)) = ? LIMIT 1")
    .bind(contactId, account.id, email).first();
  if (registration) return owned;
  return isPortalOnly(contactId) ? refused : { status: "undecided" };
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
  const link = await database.prepare(`SELECT s.ghl_contact_id, s.flow_version, s.status, EXISTS (SELECT 1 FROM invoice_details d WHERE d.submission_id = s.id) AS details
    FROM onboarding_submissions s
    WHERE s.player_account_id = ? ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`).bind(accountId).first<{ ghl_contact_id: string | null; flow_version: number; status: string; details: number }>();
  // Plan 0108: a new-flow player who may open only the payment screen reaches no contact, so every player API (CV, footage) refuses them, as the pages redirect them.
  // Issue #176: the same while the invoice details screen is open. The CV and footage APIs also check `workOpenFor` (issue #366: Proof uploaded or Funds received, with the details in).
  if (link && playerGate({ flowVersion: link.flow_version, status: link.status, invoiceDetails: link.details === 1 })) return null;
  if (link?.ghl_contact_id) return link.ghl_contact_id;
  const stored = await database.prepare("SELECT contact_id FROM player_account_contacts WHERE account_id = ?").bind(accountId).first<{ contact_id: string }>();
  return stored?.contact_id ?? null;
}

/** The highlight video link of the player's profile, as the player's Home reads it (the portal-only profile, else the D1 contact copy). D1 only: no copy counts as none. */
export async function profileHasVideo(database: D1Database, contactId: string): Promise<boolean> {
  if (isPortalOnly(contactId)) return !!(await portalProfile(database, contactId))?.player.videoUrl;
  if (!(await database.prepare("SELECT 1 FROM ghl_fields LIMIT 1").first())) return false;
  const stored = await storedProfile({ token: "", locationId: "", contactType: "", readOnly: true } satisfies GhlConfig, database, contactId);
  return !!stored?.player.videoUrl;
}

/**
 * Everything `ownVideoLink` reads, as one text: the account's email, the contact's D1 copy and the GHL field list, whose names decide which field is the highlight link. Binds the
 * contact and the account; NULL without a copy. The read and the check inside a write both use it, so the check covers whatever the read used.
 */
export const VIDEO_LINK_SOURCE_SQL = `SELECT a.email || char(10) || c.contact_json || char(10) || (SELECT json_group_array(json_array(f.id, f.field_key, f.name, f.data_type)) FROM (SELECT * FROM ghl_fields ORDER BY id) f)
  FROM player_contacts c JOIN account a ON c.contact_id = ? AND a.id = ? WHERE c.contact_copied_at IS NOT NULL`;
/** The account's own highlight link, and what it was read from: a write that relies on the link holds while `VIDEO_LINK_SOURCE_SQL` still gives that text. */
export type OwnVideoLink = { url: string; source: string };
/**
 * Issue #875: the highlight link of the account's own profile, or null. The one answer to "does this player have their own GHL video, and which": the link the profile selects
 * (`player.videoUrl`), and only from a copy whose email is the account's, as `resolveOwnContact` checks it, so a link to another person's contact gives nothing. D1 only: with no
 * copy there is none, and a portal-only contact has none. `source` is read first, so a sync between the two reads makes the write's check fail, never pass.
 */
export async function ownVideoLink(database: D1Database, accountId: string, contactId: string): Promise<OwnVideoLink | null> {
  const row = await database.prepare(`SELECT email, (${VIDEO_LINK_SOURCE_SQL}) AS source FROM account WHERE id = ?`).bind(contactId, accountId, accountId).first<{ email: string; source: string | null }>();
  const player = row?.source ? (await copiedProfile(database, contactId))?.player : undefined;
  if (!player?.videoUrl || player.email.toLowerCase() !== row!.email.trim().toLowerCase()) return null;
  return { url: player.videoUrl, source: row!.source! };
}
