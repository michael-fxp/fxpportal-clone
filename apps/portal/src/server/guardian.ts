import { actorIdOf } from "@/lib/portal-context";
import { GUARDIAN_MESSAGES, guardianAccess, guardianPhonePrefill } from "@/lib/guardian";
import type { GhlContact, GhlField } from "@/lib/players";
import { missingSources, prefillLogLines, slotText } from "@/lib/prefill-sources";
import type { GuardianCardState, GuardianDetails } from "@/lib/guardian";
import { GhlError } from "./ghl";
import type { GhlConfig } from "./ghl";
import { afterResponse } from "./ghl-copy-runtime";
import type { Defer } from "./ghl-copy";
import { OWN_CONTACT_EVENTS, ownContactFromCopy, resolveOwnContact } from "./own-contact";
import { consentStatement } from "./privacy-consent";
import type { OwnAccount } from "./own-contact";

/*
 * A player's guardian (plan 0073), in the existing D1 tables `player_profiles` and `guardian_contacts`. Nothing here writes to GHL or sends mail, so GHL's Parent Email can go stale.
 * Eligibility always comes from the live GHL date of birth, never from the copy stored in `player_profiles`.
 */
export class GuardianError extends Error { constructor(message: string, readonly status: number) { super(message); } }

export async function readGuardian(database: D1Database, accountId: string): Promise<GuardianDetails | null> {
  return database.prepare("SELECT g.name, g.email, g.phone, g.relationship FROM guardian_contacts g JOIN player_profiles p ON p.id = g.player_profile_id WHERE p.user_id = ?").bind(accountId).first<GuardianDetails>();
}

/** Name and email from the newest linked registration, when a guardian submitted it. A player-submitted registration has no guardian data. */
async function guardianPrefill(database: D1Database, accountId: string): Promise<GuardianCardState["prefill"]> {
  const row = await database.prepare("SELECT answers_json FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(accountId).first<{ answers_json: string }>();
  let answers: { respondentRole?: unknown; parentName?: unknown; guardianEmail?: unknown };
  try { answers = JSON.parse(row?.answers_json ?? "{}") as typeof answers; } catch { return null; }
  if (answers?.respondentRole !== "guardian") return null;
  return { name: String(answers.parentName ?? ""), email: String(answers.guardianEmail ?? "") };
}

/**
 * Issue #455 PR 4: Parent Phone Number from the contact already read (the D1 copy, else GHL live; no extra call), in E.164 when it passes the card's phone rule. A number that fails
 * it is left out with the hint. Logs slot names only, never the number. Nothing is written to GHL.
 */
export function withGhlPhone(prefill: GuardianCardState["prefill"], contact: GhlContact, fields: readonly GhlField[]): GuardianCardState["prefill"] {
  const phone = guardianPhonePrefill(slotText(contact, fields, "parentPhone"));
  for (const line of prefillLogLines("guardian", fields.length ? missingSources(fields, "guardian") : [], "invalid" in phone ? ["parentPhone"] : [])) console.warn(line);
  if (!("phone" in phone) && !("invalid" in phone)) return prefill;
  return { name: prefill?.name ?? "", email: prefill?.email ?? "", ...("phone" in phone ? { phone: phone.phone } : { phoneHint: true }) };
}

/**
 * The Settings card. A failure stays inside the card: the rest of Settings still works.
 * Issue #539 (PRD #535, decision 6): the player's contact comes copy first (`ownContactFromCopy`: the D1 copy, one older than 15 minutes refreshed from GHL after the
 * response through `defer`). Only a contact with no D1 copy is read from GHL live (`resolveOwnContact`), and Settings calls this only inside the card's own Suspense
 * (`GuardianSection`), never before the shell.
 */
export async function guardianCardState(database: D1Database, account: OwnAccount, getConfig: () => Promise<GhlConfig>, defer: Defer = afterResponse): Promise<GuardianCardState> {
  let saved: GuardianDetails | null = null;
  try {
    saved = await readGuardian(database, account.id);
    const config = await getConfig(), fast = await ownContactFromCopy(config, database, account, defer);
    // The copy read is quiet; a refusal logs its event here, as `resolveOwnContact` does.
    if (fast.status !== "ready" && fast.status !== "no_copy") console.warn(JSON.stringify({ event: OWN_CONTACT_EVENTS[fast.status] }));
    const own = fast.status === "no_copy" ? await resolveOwnContact(config, database, account) : fast;
    if (own.status !== "ready") return { access: "unavailable", saved, prefill: null, error: GUARDIAN_MESSAGES.not_ready };
    const access = guardianAccess(own.player.age);
    return { access, saved, prefill: access === "eligible" && !saved ? withGhlPhone(await guardianPrefill(database, account.id), own.contact, own.fields) : null };
  } catch (error) {
    if (!(error instanceof GhlError)) console.error(JSON.stringify({ event: "guardian_card_failed" }));
    return { access: "unavailable", saved, prefill: null, error: error instanceof GhlError ? error.message : "Guardian details could not be loaded. Try again." };
  }
}

/** Saves after checking the age on the server. One D1 batch: profile, guardian and an audit row with no names or addresses. Refused or failed means nothing is written. */
export async function saveGuardian(config: GhlConfig, database: D1Database, account: OwnAccount, input: GuardianDetails, options: { guardianConsent?: boolean } = {}): Promise<GuardianDetails> {
  const own = await resolveOwnContact(config, database, account);
  if (own.status !== "ready") throw new GuardianError(GUARDIAN_MESSAGES.not_ready, 403);
  const access = guardianAccess(own.player.age);
  if (access !== "eligible") throw new GuardianError(GUARDIAN_MESSAGES[access], 403);
  if (!own.player.dateOfBirth) throw new GuardianError(GUARDIAN_MESSAGES.unknown, 403);
  const now = new Date().toISOString();
  await database.batch([
    database.prepare("INSERT INTO player_profiles(id,user_id,date_of_birth,created_at,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET date_of_birth = excluded.date_of_birth, updated_at = excluded.updated_at")
      .bind(crypto.randomUUID(), account.id, own.player.dateOfBirth, now, now),
    database.prepare(`INSERT INTO guardian_contacts(id,player_profile_id,name,email,phone,relationship,created_at,updated_at) VALUES (?,(SELECT id FROM player_profiles WHERE user_id = ?),?,?,?,?,?,?)
      ON CONFLICT(player_profile_id) DO UPDATE SET name = excluded.name, email = excluded.email, phone = excluded.phone, relationship = excluded.relationship, updated_at = excluded.updated_at`)
      .bind(crypto.randomUUID(), account.id, input.name, input.email, input.phone, input.relationship, now, now),
    database.prepare("INSERT INTO audit_events(id,actor_user_id,action,affected_user_id,metadata_json) VALUES (?,?,'player.guardian_saved',?,'{}')").bind(crypto.randomUUID(), actorIdOf(account), account.id),
    // Issue #279: the player (16 or under) ticked that their guardian agreed to the Privacy Policy: a consent row with the version and the time.
    ...(options.guardianConsent ? [consentStatement(database, { kind: "guardian", at: now, actorId: actorIdOf(account), accountId: account.id, respondent: "guardian" })] : []),
  ]);
  return input;
}
