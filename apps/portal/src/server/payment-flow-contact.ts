import { whatsappNumber, withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { APPROVAL_TAG, buildContact } from "./onboarding-ghl";
import { whatsappFieldName, whatsappTag } from "@/lib/whatsapp-fields";
import type { WhatsappTemplate } from "@/lib/whatsapp-fields";
import { GhlError, contactIdsByExactPhone, createContact, findContactByEmail, findContactByPhone, getContactFields, getContactIdentity, updateContact, updateTags } from "./ghl";
import type { ContactInput, GhlConfig } from "./ghl";
import { CONTACT_LINK_MAX_TRIES, CONTACT_LINK_RESET_KINDS, CONTACT_LINK_RETRY_MS, PHONE_ELSEWHERE, contactLinkReasonText, countedFailureSql, countsTowardStop } from "@/lib/contact-link";
import { applicantName } from "@/lib/player-approvals";
import { isPortalOnly } from "./own-contact";
import { addPortalOnlyFlowPlayer } from "./portal-only-players";
import { copyNewFlowContact, resetNewFlowRow } from "./ghl-copy";

/**
 * Plan 0108, phase 3: the new-flow player's contact and the WhatsApp messages the portal asks GHL to send.
 *
 * Contact (closes the phase 2 gap): at setup the player gets a contact, so Steps 1 to 5 work from Proof uploaded. Live GHL: the contact with the player's email is updated, or a
 * contact is created, and tagged `pro_pathway`, as an old-flow approval does. Read-only GHL (staging) or no GHL settings (local): a portal-only `skipped-<uuid>` contact and its
 * Players row, as migration 0028 does for approvals. A live GHL failure, or GHL settings that cannot be read in production (round 7), leaves the player unlinked; the scheduled job retries. The boards hold the material until Funds received.
 * Issue #355: a WhatsApp number that another contact holds is left off the write (so GHL does not refuse it with a 400); a refused link is recorded, retried at most hourly and
 * stopped after 5 tries with one notice to the funds reviewers.
 *
 * WhatsApp (To confirm items 11 and 24; issue #155): the portal writes the message values into the template's own contact custom field ("FXP WhatsApp <template>",
 * `lib/whatsapp-fields.ts`; a missing field fails the request) and re-adds the template's tag (`fxp-wa-<template>`), which a GHL workflow sends. Read-only GHL, no settings or a portal-only contact: nothing leaves the portal (stubbed). Each request is in the
 * evidence log as `whatsapp_requested` with the template, the time and the result. Never the phone number or the message values in a log line.
 */
export type ContactDeps = { database: D1Database; ghl?: () => Promise<GhlConfig>; now?: () => number; newId?: () => string; environment?: string };

export { WHATSAPP_TEMPLATES, whatsappFieldName, whatsappTag } from "@/lib/whatsapp-fields";
export type { WhatsappTemplate } from "@/lib/whatsapp-fields";

const log = (event: string) => console.error(JSON.stringify({ event }));
const iso = (deps: ContactDeps) => new Date((deps.now ?? Date.now)()).toISOString();
const event = (deps: ContactDeps, submissionId: string, kind: string, detail: Record<string, unknown>) =>
  deps.database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES (?,?,?,?,NULL,?)")
    .bind((deps.newId ?? (() => crypto.randomUUID()))(), submissionId, iso(deps), kind, JSON.stringify(detail)).run().then(() => undefined, () => log("payment_event_failed"));

/**
 * Live GHL settings; "stub" when the portal is meant to write nothing to GHL (no GHL wired in, read-only GHL, or settings missing outside production); "failed" when the settings
 * could not be read in production (review round 7, item 1): a failure is retried, never turned into a permanent portal-only contact or a stubbed WhatsApp step.
 */
async function liveGhl(deps: ContactDeps): Promise<GhlConfig | "stub" | "failed"> {
  if (!deps.ghl) return "stub";
  try { const config = await deps.ghl(); return config.readOnly ? "stub" : config; }
  catch { if (deps.environment !== "production") return "stub"; log("payment_ghl_config_failed"); return "failed"; }
}

/** Review round 8, item 5: true when the GHL settings cannot be read in production (an outage, not a missing contact). */
export const ghlUnavailable = async (deps: ContactDeps) => (await liveGhl(deps)) === "failed";

/** The submission's contact ID, linking one first when none is stored. Null when live GHL failed (retried by the job). Never throws. */
export async function linkFlowContact(deps: ContactDeps, submissionId: string): Promise<string | null> {
  return (await linkContact(deps, submissionId)).id;
}

/** Issue #355: the WhatsApp number the registration holds (E.164), or "" when none. */
async function registrationPhone(database: D1Database, submissionId: string): Promise<string> {
  const row = await database.prepare("SELECT answers_json FROM onboarding_submissions WHERE id = ?").bind(submissionId).first<{ answers_json: string }>();
  let answers: Partial<OnboardingAnswers> = {};
  try { answers = JSON.parse(row?.answers_json ?? "{}") as Partial<OnboardingAnswers>; } catch { /* no phone */ }
  return whatsappNumber({ phoneCountry: answers.phoneCountry ?? "", whatsappNational: answers.whatsappNational ?? "" });
}

/** Active funds reviewers (else Player Approvers, as the proof alert does). */
export async function fundsReviewers(database: D1Database) {
  let { results } = await database.prepare("SELECT id, email FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1").all<{ id: string; email: string }>();
  if (!results.length) results = (await database.prepare("SELECT id, email FROM account WHERE role = 'admin' AND status = 'active' AND is_player_approver = 1").all<{ id: string; email: string }>()).results;
  return results;
}

/** Issue #355: one in-app notice to every funds reviewer, with the player's name and a link to the Approvals record. */
async function notifyReviewers(deps: ContactDeps, submissionId: string, kind: string, title: (name: string) => string, body: string) {
  try {
    const database = deps.database, audience = await fundsReviewers(database);
    const row = await database.prepare("SELECT answers_json FROM onboarding_submissions WHERE id = ?").bind(submissionId).first<{ answers_json: string }>();
    let name = "";
    try { name = applicantName(JSON.parse(row?.answers_json ?? "{}") as { firstName: string; lastName: string }); } catch { /* "A player" */ }
    if (!audience.length) { log("payment_flag_no_recipient"); return; }
    await database.batch(audience.map(account => database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), account.id, kind, title(name || "A player"), body, `/approvals/${submissionId}`, iso(deps))));
  } catch { log("payment_contact_notice_failed"); }
}

/** Issue #355: the start of the current count (a reviewer's Retry setup emails or Retry welcome), as SQL on `plan_events`. Bind: the submission ID. */
const RESET_AT_SQL = `COALESCE((SELECT MAX(r.at) FROM plan_events r WHERE r.submission_id = ? AND r.kind IN (${CONTACT_LINK_RESET_KINDS.map(kind => `'${kind}'`).join(", ")})), '')`;

/**
 * Issue #355: may the link try GHL now? No when the retries stopped (`contact_link_stopped` since the last reset), or when the last 4xx refusal is less than an hour old. One
 * try per hour after a refusal, whoever calls (setup, the contacts job, a WhatsApp request), so a refused write is never repeated in a tight loop. An outage (5xx, 429,
 * timeout) is retried on the next call, as before.
 */
async function linkAllowed(deps: ContactDeps, submissionId: string): Promise<boolean> {
  const row = await deps.database.prepare(`SELECT
      (SELECT COUNT(*) FROM plan_events WHERE submission_id = ? AND kind = 'contact_link_stopped' AND at > ${RESET_AT_SQL}) AS stopped,
      (SELECT MAX(e.at) FROM plan_events e WHERE e.submission_id = ? AND e.kind = 'contact_link_failed' AND ${countedFailureSql("e")} AND e.at > ${RESET_AT_SQL}) AS last_at`)
    .bind(submissionId, submissionId, submissionId, submissionId).first<{ stopped: number; last_at: string | null }>();
  if (!row) return true;
  if (row.stopped > 0) return false;
  return !row.last_at || (deps.now ?? Date.now)() - Date.parse(row.last_at) >= CONTACT_LINK_RETRY_MS;
}

/**
 * Issue #355, criteria 5 and 6: records a failed link (`contact_link_failed`: the reason, GHL's status, GHL's allowlisted code and the try count; no personal data). After
 * CONTACT_LINK_MAX_TRIES failures in a row with the same 4xx reason (429 excluded), the retries stop: one `contact_link_stopped` event (a conditional insert, so two calls at
 * the same time record it once) and one notice to the funds reviewers. A 5xx, a 429 or a timeout is retried on the next call, without a limit, and not counted.
 */
async function linkFailed(deps: ContactDeps, submissionId: string, error: unknown) {
  const ghlError = error instanceof GhlError ? error : undefined, status = ghlError?.upstream ?? 0;
  const reason = ghlError?.code === "duplicate_phone" ? "duplicate_phone" : status ? `ghl_${status}` : "ghl_unreachable";
  console.error(JSON.stringify({ event: "payment_contact_ghl_failed", status, code: ghlError?.code ?? "other" }));
  const database = deps.database;
  const { results } = await database.prepare(`SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'contact_link_failed' AND at > ${RESET_AT_SQL} ORDER BY at, rowid`)
    .bind(submissionId, submissionId).all<{ detail_json: string }>();
  let tries = countsTowardStop(status) ? 1 : 0;
  if (tries) for (const row of [...results].reverse()) {
    let detail: { reason?: string; status?: number } = {};
    try { detail = JSON.parse(row.detail_json) as typeof detail; } catch { /* not counted */ }
    if (!countsTowardStop(Number(detail.status) || 0)) continue;
    if (detail.reason !== reason) break;
    tries++;
  }
  const text = contactLinkReasonText(reason, status);
  await event(deps, submissionId, "contact_link_failed", { reason, status, code: ghlError?.code ?? "other", tries, summary: tries ? `${text} (try ${tries} of ${CONTACT_LINK_MAX_TRIES})` : `${text}, tried again on the next run` });
  if (tries < CONTACT_LINK_MAX_TRIES) return;
  const at = iso(deps);
  const stopped = await database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'contact_link_stopped',NULL,?
      WHERE NOT EXISTS (SELECT 1 FROM plan_events WHERE submission_id = ? AND kind = 'contact_link_stopped' AND at > ${RESET_AT_SQL})`)
    .bind((deps.newId ?? (() => crypto.randomUUID()))(), submissionId, at, JSON.stringify({ reason, status, tries, summary: `${text}: stopped after ${tries} tries` }), submissionId, submissionId)
    .run().catch(() => { log("payment_event_failed"); return null; });
  if (stopped?.meta.changes !== 1) return;
  await notifyReviewers(deps, submissionId, "payment_contact_link_failed", name => `GHL contact not linked for ${name}`,
    `${text}. The portal stopped after ${tries} tries, so the player cannot open CV and Video. Fix the contact in GHL; the Approvals record shows the reason.`);
}

/** The contact without its phone (issue #355): the number stays on the contact that holds it, and the player's contact keeps its own phone. */
const withoutPhone = (contact: ContactInput): ContactInput => { const rest = { ...contact }; delete rest.phone; return rest; };

/**
 * As `linkFlowContact`, with why no contact is linked (review round 8, item 3): `ghl_failed` when the GHL settings could not be read in production, else `no_contact`. One
 * settings read per call, so `requestWhatsapp` does not read them twice.
 *
 * Issue #355: before the write, a read-only search by the registration's WhatsApp number. When another contact holds it (a parent or an agent, say), the lead or email contact is
 * updated, or a contact created, without `phone`, so GHL's duplicate rule does not refuse it; that contact is never written to. A 400 that names the phone as the duplicate gets
 * one retry without it. Either way the link records `phoneOnOtherContact` (no number, no other contact ID), the player's WhatsApp is skipped, and the funds reviewers are told
 * once. Any other failure is recorded (`linkFailed`) and retried at most hourly, until the stop.
 */
async function linkContact(deps: ContactDeps, submissionId: string): Promise<{ id: string } | { id: null; reason: "ghl_failed" | "no_contact" }> {
  const none = { id: null, reason: "no_contact" } as const;
  try {
    const database = deps.database;
    const row = await database.prepare("SELECT s.ghl_contact_id, s.answers_json, s.player_email, p.lead_contact_id FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ? AND s.flow_version = 2").bind(submissionId).first<{ lead_contact_id: string | null; ghl_contact_id: string | null; answers_json: string; player_email: string }>();
    if (!row) return none;
    if (row.ghl_contact_id) return { id: row.ghl_contact_id };
    const config = await liveGhl(deps);
    if (config === "failed") return { id: null, reason: "ghl_failed" };
    let contactId: string, phoneOnOtherContact = false;
    if (config === "stub") contactId = `skipped-${crypto.randomUUID()}`;
    else {
      if (!(await linkAllowed(deps, submissionId))) return none;
      let stored: Partial<OnboardingAnswers> = {};
      try { stored = JSON.parse(row.answers_json) as Partial<OnboardingAnswers>; } catch { /* the email is enough */ }
      const answers = withDefaults({ ...stored, playerEmail: stored.playerEmail || row.player_email });
      try {
        const fields = await getContactFields(config);
        // Issue #173: the lead the closer picked is the player's contact, even when the email was edited after the pick. Without one, the contact with the player's email.
        const found = row.lead_contact_id ? { id: row.lead_contact_id } : await findContactByEmail(config, answers.playerEmail);
        const { contact } = buildContact(answers, fields, { matchedBy: found ? "player" : "none", withFields: false });
        // Issue #355: read only. A match on another contact means GHL would refuse the phone.
        const holder = contact.phone ? await findContactByPhone(config, contact.phone) : undefined;
        phoneOnOtherContact = !!holder && holder.id !== found?.id;
        const write = async (body: ContactInput) => { if (found) { await updateContact(config, found.id, body); return found.id; } return (await createContact(config, body)).id; };
        try { contactId = await write(phoneOnOtherContact ? withoutPhone(contact) : contact); }
        catch (error) {
          // Criterion 3: one retry without the phone, only for a 400 that names it; any other refusal is not retried in this call.
          if (phoneOnOtherContact || !contact.phone || !(error instanceof GhlError && error.upstream === 400 && error.code === "duplicate_phone")) throw error;
          phoneOnOtherContact = true;
          contactId = await write(withoutPhone(contact));
        }
        await updateTags(config, contactId, "add", [APPROVAL_TAG]);
      } catch (error) { await linkFailed(deps, submissionId, error); return none; }
    }
    const linked = await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = ? WHERE id = ? AND ghl_contact_id IS NULL").bind(contactId, submissionId).run();
    if (linked.meta.changes !== 1) {
      const stored = (await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?").bind(submissionId).first<{ ghl_contact_id: string | null }>())?.ghl_contact_id ?? null;
      return stored ? { id: stored } : none;
    }
    if (isPortalOnly(contactId)) await addPortalOnlyFlowPlayer(database, submissionId).run();
    else {
      // Issue #516 QA round 2 (O1): a row the sync added in the race before this link (as migrated) becomes a new-flow player's row again, even when GHL is down for the copy.
      // A long-standing migrated player's row is kept; the warning (with the contact ID) lets staff look.
      await resetNewFlowRow(database, contactId, submissionId, iso(deps)).then(outcome => {
        if (outcome === "reset") log("new_flow_row_reset");
        else if (outcome === "kept") console.warn(JSON.stringify({ event: "new_flow_on_migrated_row", contactId }));
      }, () => log("new_flow_row_reset_failed"));
      // Issue #516: a real contact gets its D1 copy now, so the player's pages never read GHL live. Never blocks setup: a failure is logged and the nightly sync copies it.
      if (config !== "stub") await copyFlowContact(deps, config, contactId);
    }
    await event(deps, submissionId, "contact_linked", { portalOnly: isPortalOnly(contactId), ...(phoneOnOtherContact ? { phoneOnOtherContact: true, summary: `Linked without the phone: ${PHONE_ELSEWHERE}` } : {}) });
    // Criterion 6: the first duplicate phone tells the funds reviewers once (this link happens once: the update above changed one row).
    if (phoneOnOtherContact) await notifyReviewers(deps, submissionId, "payment_contact_phone_elsewhere", name => `WhatsApp off for ${name}`,
      `${PHONE_ELSEWHERE} (for example a parent or an agent). The player's contact is linked without it, so CV and Video work, but the portal skips the player's WhatsApp messages. The emails still go.`);
    return { id: contactId };
  } catch { log("payment_contact_link_failed"); return none; }
}

/**
 * Issue #516 QA F2: the contact the copy just read, kept for every WhatsApp recipient check of the same setup run (`deps`: the set-password and the acceptance-letter
 * messages), so setup reads the contact once. It lives as long as that run's `deps` (a WeakMap); a later run reads GHL again. Held in memory only, never logged.
 */
const justRead = new WeakMap<ContactDeps, Map<string, { email: string; phone: string }>>();
const takeJustRead = (deps: ContactDeps, contactId: string) => justRead.get(deps)?.get(contactId);

/** Issue #516: the new-flow player's `player_contacts` row and copy (`copyNewFlowContact`). Never throws; GHL with no player-type contact or a failure logs an event name only. */
async function copyFlowContact(deps: ContactDeps, config: GhlConfig, contactId: string) {
  try {
    const contact = await copyNewFlowContact(config, deps.database, contactId, iso(deps));
    if (!contact) { log("new_flow_copy_missing"); return; }
    const held = justRead.get(deps) ?? new Map<string, { email: string; phone: string }>();
    held.set(contactId, { email: contact.email ?? "", phone: contact.phone ?? "" });
    justRead.set(deps, held);
  } catch { log("new_flow_copy_failed"); }
}

/** Issue #355: true when the player's contact was linked without the phone, because another GHL contact holds the number. */
async function phoneOnOtherContact(database: D1Database, submissionId: string): Promise<boolean> {
  return !!(await database.prepare("SELECT 1 FROM plan_events WHERE submission_id = ? AND kind = 'contact_linked' AND json_extract(detail_json, '$.phoneOnOtherContact') = 1 LIMIT 1").bind(submissionId).first());
}
/** The `whatsapp_skipped` reason when the number is on another contact (issue #355, criterion 7). */
export const PHONE_ON_OTHER_CONTACT = "phone_on_other_contact";

/** The values a GHL workflow puts in the WhatsApp message: portal links, and for `set_password` the live set-password link (owner decision 19 Nov 2026); no bank details. */
export type WhatsappValues = Record<string, string>;

/**
 * Issue #155: the outcome of a WhatsApp request. `requested` and `stubbed` complete the step (or reminder row); `failed` and `no_contact` leave it open for the owning job (0108
 * retry); `cancelled` (a pre-send check failed, recorded as `whatsapp_skipped` with its reason) closes it and is never retried; `pending` (its required email is still open, or the
 * link expired and is renewed first) leaves it open and is not a failure.
 */
export type WhatsappResult = "requested" | "stubbed" | "no_contact" | "failed" | "cancelled" | "pending";
/** A pre-send check (the Pre-send check table of issue #155): send, wait (`pending`, with why) or skip for good (`cancelled`, with the reason). */
export type WhatsappCheck = { ok: true } | { wait: string } | { skip: string };
export const SEND: WhatsappCheck = { ok: true };
export type WhatsappOptions = {
  /**
   * Who the message is for. `player` (default): the linked contact, whose email and primary phone must be the registration's. `payer` (reminders, issue #155 part B): the one GHL
   * contact whose primary phone is `payerPhone` (a paginated exact-phone search, exactly one match, then re-read), so a payer with their own number gets it on their own contact.
   */
  recipient?: "player" | "payer";
  /** The payer's WhatsApp number (`payer_whatsapp`), for `recipient: "payer"`. Compared in memory only, never logged. */
  payerPhone?: string;
  /** The template's pre-send check. Run with a fresh clock first, and again after the field write and the tag removal, right before the one try of the tag add. */
  check?: () => Promise<WhatsappCheck>;
};

/**
 * Round 12: can a WhatsApp request reach a live GHL contact now? "stub" when the contact is portal-only or GHL is read-only or absent (nothing would be sent);
 * "no_contact" / "failed" as `requestWhatsapp` would answer. Lets a caller skip work (a fresh set-password link) that a request could not deliver.
 */
export async function whatsappReadiness(deps: ContactDeps, submissionId: string): Promise<"live" | "stub" | "no_contact" | "failed" | "phone_elsewhere"> {
  try {
    const linked = await linkContact(deps, submissionId);
    if (linked.id === null) return linked.reason === "ghl_failed" ? "failed" : "no_contact";
    if (isPortalOnly(linked.id)) return "stub";
    const config = await liveGhl(deps);
    if (config === "stub" || config === "failed") return config;
    // Issue #355: the number is on another contact, so the player's WhatsApp is skipped for good (the caller records `whatsapp_skipped`).
    return await phoneOnOtherContact(deps.database, submissionId) ? "phone_elsewhere" : "live";
  } catch { return "failed"; }
}

/** The request outcome in the evidence log (`whatsapp_requested`: template, recipient, tag, result and time; never the phone, the link or the values). */
export const noteWhatsapp = (deps: ContactDeps, submissionId: string, template: WhatsappTemplate, result: "requested" | "stubbed" | "no_contact" | "failed", recipient: "player" | "payer" = "player") =>
  event(deps, submissionId, "whatsapp_requested", { template, recipient, tag: whatsappTag(template), result, requestedAt: iso(deps) });
/** A WhatsApp closed without a request (`whatsapp_skipped`, the template and the reason). */
export const skipWhatsapp = (deps: ContactDeps, submissionId: string, template: WhatsappTemplate, reason: string) => event(deps, submissionId, "whatsapp_skipped", { template, reason });

const digits = (value: string) => value.replace(/\D/g, "");
/**
 * Issue #155: the player's linked contact is the registered player: its email is the registration's player email and its primary phone the registration's WhatsApp number.
 * "missing" when GHL has no such contact (no_contact, retried). Compared in memory only; neither value is logged.
 */
async function playerRecipient(deps: ContactDeps, config: GhlConfig, submissionId: string, contactId: string): Promise<"ok" | "wrong" | "missing"> {
  const row = await deps.database.prepare("SELECT player_email, answers_json FROM onboarding_submissions WHERE id = ?").bind(submissionId).first<{ player_email: string; answers_json: string }>();
  if (!row) return "missing";
  let answers: Partial<OnboardingAnswers> = {};
  try { answers = JSON.parse(row.answers_json) as Partial<OnboardingAnswers>; } catch { /* no phone */ }
  const phone = whatsappNumber({ phoneCountry: answers.phoneCountry ?? "", whatsappNational: answers.whatsappNational ?? "" });
  const contact = takeJustRead(deps, contactId) ?? await getContactIdentity(config, contactId);
  if (!contact) return "missing";
  return contact.email.trim().toLowerCase() === row.player_email.trim().toLowerCase() && digits(contact.phone) === digits(phone) ? "ok" : "wrong";
}

type Target = { contactId: string; config: GhlConfig } | { result: "failed" | "no_contact" | "stubbed" };
/** The player's linked contact (linked first when none is stored) and live GHL; else the result (no contact, GHL failed, or nothing to send: stubbed). */
async function playerTarget(deps: ContactDeps, submissionId: string): Promise<Target> {
  const linked = await linkContact(deps, submissionId);
  if (linked.id === null) return { result: linked.reason === "ghl_failed" ? "failed" : "no_contact" };
  if (isPortalOnly(linked.id)) return { result: "stubbed" };
  const config = await liveGhl(deps);
  return config === "failed" ? { result: "failed" } : config === "stub" ? { result: "stubbed" } : { contactId: linked.id, config };
}
/**
 * Issue #155 part B: live GHL for a payer reminder. The payer contact is searched by phone (`payerContact`), so the player's contact is not linked or created here. A portal-only
 * player (no GHL at setup) or read-only/absent GHL sends nothing (stubbed). The contact ID is filled in by the payer search.
 */
async function payerTarget(deps: ContactDeps, submissionId: string): Promise<Target> {
  const row = await deps.database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ? AND flow_version = 2").bind(submissionId).first<{ ghl_contact_id: string | null }>();
  if (!row) return { result: "no_contact" };
  if (row.ghl_contact_id && isPortalOnly(row.ghl_contact_id)) return { result: "stubbed" };
  const config = await liveGhl(deps);
  return config === "failed" ? { result: "failed" } : config === "stub" ? { result: "stubbed" } : { contactId: "", config };
}
/**
 * Issue #155 part B: the payer's GHL contact. A paginated exact-phone search on the payer's number must find exactly one contact, and a re-read of that contact must still show
 * the number as its primary phone; else undefined (`no_contact`: zero or several matches, or a changed phone). Only the match count is logged, never the number.
 */
async function payerContact(config: GhlConfig, phone: string): Promise<string | undefined> {
  if (!digits(phone)) { log("payment_whatsapp_payer_no_phone"); return undefined; }
  const ids = await contactIdsByExactPhone(config, phone);
  if (ids.length !== 1) { console.error(JSON.stringify({ event: "payment_whatsapp_payer_matches", matches: ids.length })); return undefined; }
  const contact = await getContactIdentity(config, ids[0]);
  if (!contact || digits(contact.phone) !== digits(phone)) { log("payment_whatsapp_payer_changed"); return undefined; }
  return ids[0];
}

/**
 * Asks GHL to send one WhatsApp template, and records the request. Answers the result. Never throws.
 *
 * Issue #155, the order: the pre-send check; the contact (live GHL only); the recipient check (player: the registration's email and phone; payer: one exact phone match); the template's own field (missing: failed, no tag); the field write; the
 * tag removal (so the "tag added" trigger fires again for a repeat template; a failed removal fails the request, round 14); the pre-send check again with a fresh clock; then one
 * try of the tag add (GHL's internal retries off, so the check runs before every try: a failed add is retried by the job, which checks again). Staging, read-only GHL, no settings
 * and portal-only contacts send nothing (`stubbed`), after the first check. No log line holds a phone number, a link or the values.
 */
export async function requestWhatsapp(deps: ContactDeps, submissionId: string, template: WhatsappTemplate, values: WhatsappValues, options: WhatsappOptions = {}): Promise<WhatsappResult> {
  const recipient = options.recipient ?? "player";
  let result = "failed" as WhatsappResult, reason = "";
  /** True when the check passes; else the result is set (pending or cancelled). */
  const passes = async () => {
    if (!options.check) return true;
    const answer = await options.check();
    if ("ok" in answer) return true;
    if ("wait" in answer) { result = "pending"; reason = answer.wait; } else { result = "cancelled"; reason = answer.skip; }
    return false;
  };
  try {
    if (await passes()) {
      const target = recipient === "payer" ? await payerTarget(deps, submissionId) : await playerTarget(deps, submissionId);
      if ("result" in target) result = target.result;
      else {
        const { config } = target;
        let contactId = target.contactId;
        const tag = whatsappTag(template), label = whatsappFieldName(template).toLowerCase();
        try {
          let who: "ok" | "wrong" | "missing" | "elsewhere";
          // Issue #355, criterion 7: the player's number is on another contact (a parent or an agent): never sent there, never written there. A payer reminder to that same
          // number is skipped too; a payer with a number of their own is unchanged.
          if (await phoneOnOtherContact(deps.database, submissionId) && (recipient === "player" || digits(options.payerPhone ?? "") === digits(await registrationPhone(deps.database, submissionId)))) who = "elsewhere";
          else if (recipient === "player") who = await playerRecipient(deps, config, submissionId, contactId);
          else { const payer = await payerContact(config, options.payerPhone ?? ""); who = payer ? "ok" : "missing"; contactId = payer ?? contactId; }
          if (who === "missing") result = "no_contact";
          else if (who === "elsewhere") { result = "cancelled"; reason = PHONE_ON_OTHER_CONTACT; }
          else if (who === "wrong") { result = "cancelled"; reason = "wrong_recipient"; }
          else {
            const field = (await getContactFields(config)).find(item => item.name?.trim().toLowerCase() === label);
            if (!field) { log("payment_whatsapp_field_missing"); result = "failed"; }
            else {
              await updateContact(config, contactId, { customFields: [{ id: field.id, field_value: JSON.stringify({ template, recipient, ...values }) }] });
              await updateTags(config, contactId, "remove", [tag]);
              if (await passes()) { await updateTags(config, contactId, "add", [tag], { retry: false }); result = "requested"; }
            }
          }
        } catch { log("payment_whatsapp_failed"); result = "failed"; }
      }
    }
  } catch { log("payment_whatsapp_failed"); result = "failed"; }
  if (result === "cancelled") await skipWhatsapp(deps, submissionId, template, reason);
  else if (result !== "pending") await noteWhatsapp(deps, submissionId, template, result, recipient);
  return result;
}
