import { withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { APPROVAL_TAG, buildContact } from "./onboarding-ghl";
import { createContact, findContactByEmail, getContactFields, updateContact, updateTags } from "./ghl";
import type { GhlConfig } from "./ghl";
import { isPortalOnly } from "./own-contact";
import { addPortalOnlyFlowPlayer } from "./portal-only-players";

/**
 * Plan 0108, phase 3: the new-flow player's contact and the WhatsApp messages the portal asks GHL to send.
 *
 * Contact (closes the phase 2 gap): at setup the player gets a contact, so Steps 1 to 5 work from Proof uploaded. Live GHL: the contact with the player's email is updated, or a
 * contact is created, and tagged `pro_pathway`, as an old-flow approval does. Read-only GHL (staging) or no GHL settings (local): a portal-only `skipped-<uuid>` contact and its
 * Players row, as migration 0028 does for approvals. A live GHL failure, or GHL settings that cannot be read in production (round 7), leaves the player unlinked; the scheduled job retries. The boards hold the material until Funds received.
 *
 * WhatsApp (To confirm items 11 and 24): the portal writes the message values into the contact's "FXP WhatsApp Message" custom field (when the location has it) and re-adds the
 * template's tag (`fxp-wa-<template>`), which a GHL workflow sends. Read-only GHL, no settings or a portal-only contact: nothing leaves the portal (stubbed). Each request is in the
 * evidence log as `whatsapp_requested` with the template, the time and the result. Never the phone number or the message values in a log line.
 */
export type ContactDeps = { database: D1Database; ghl?: () => Promise<GhlConfig>; now?: () => number; newId?: () => string; environment?: string };

export const WHATSAPP_FIELD_LABEL = "FXP WhatsApp Message";
export const WHATSAPP_TEMPLATES = ["set_password", "acceptance_letter", "reminder_1d", "reminder_3d", "reminder_expiry", "youre_in", "second_reminder_7d", "second_reminder_2d", "second_reminder_due"] as const;
export type WhatsappTemplate = typeof WHATSAPP_TEMPLATES[number];
export const whatsappTag = (template: WhatsappTemplate) => `fxp-wa-${template.replaceAll("_", "-")}`;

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

/**
 * As `linkFlowContact`, with why no contact is linked (review round 8, item 3): `ghl_failed` when the GHL settings could not be read in production, else `no_contact`. One
 * settings read per call, so `requestWhatsapp` does not read them twice.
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
    let contactId: string;
    if (config === "stub") contactId = `skipped-${crypto.randomUUID()}`;
    else {
      let stored: Partial<OnboardingAnswers> = {};
      try { stored = JSON.parse(row.answers_json) as Partial<OnboardingAnswers>; } catch { /* the email is enough */ }
      const answers = withDefaults({ ...stored, playerEmail: stored.playerEmail || row.player_email });
      try {
        const fields = await getContactFields(config);
        // Issue #173: the lead the closer picked is the player's contact, even when the email was edited after the pick. Without one, the contact with the player's email.
        const found = row.lead_contact_id ? { id: row.lead_contact_id } : await findContactByEmail(config, answers.playerEmail);
        const { contact } = buildContact(answers, fields, { matchedBy: found ? "player" : "none", withFields: false });
        if (found) { await updateContact(config, found.id, contact); contactId = found.id; }
        else contactId = (await createContact(config, contact)).id;
        await updateTags(config, contactId, "add", [APPROVAL_TAG]);
      } catch { log("payment_contact_ghl_failed"); return none; }
    }
    const linked = await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = ? WHERE id = ? AND ghl_contact_id IS NULL").bind(contactId, submissionId).run();
    if (linked.meta.changes !== 1) {
      const stored = (await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?").bind(submissionId).first<{ ghl_contact_id: string | null }>())?.ghl_contact_id ?? null;
      return stored ? { id: stored } : none;
    }
    if (isPortalOnly(contactId)) await addPortalOnlyFlowPlayer(database, submissionId).run();
    await event(deps, submissionId, "contact_linked", { portalOnly: isPortalOnly(contactId) });
    return { id: contactId };
  } catch { log("payment_contact_link_failed"); return none; }
}

/** The values a GHL workflow puts in the WhatsApp message: portal links, and for `set_password` the live set-password link (owner decision 19 Nov 2026); no bank details. */
export type WhatsappValues = Record<string, string>;

/**
 * Round 12: can a WhatsApp request reach a live GHL contact now? "stub" when the contact is portal-only or GHL is read-only or absent (nothing would be sent);
 * "no_contact" / "failed" as `requestWhatsapp` would answer. Lets a caller skip work (a fresh set-password link) that a request could not deliver.
 */
export async function whatsappReadiness(deps: ContactDeps, submissionId: string): Promise<"live" | "stub" | "no_contact" | "failed"> {
  try {
    const linked = await linkContact(deps, submissionId);
    if (linked.id === null) return linked.reason === "ghl_failed" ? "failed" : "no_contact";
    if (isPortalOnly(linked.id)) return "stub";
    const config = await liveGhl(deps);
    return config === "stub" ? "stub" : config === "failed" ? "failed" : "live";
  } catch { return "failed"; }
}

/**
 * Asks GHL to send one WhatsApp template, and records the request. Answers the result. Never throws. `stillValid` (round 13) runs right before the first GHL write; false
 * cancels the request ("failed", retried), so a set-password link revoked while the contact and fields were read is never sent.
 */
export async function requestWhatsapp(deps: ContactDeps, submissionId: string, template: WhatsappTemplate, values: WhatsappValues, recipient: "player" | "payer" = "player", stillValid?: () => Promise<boolean>): Promise<"requested" | "stubbed" | "no_contact" | "failed"> {
  let result: "requested" | "stubbed" | "no_contact" | "failed" = "failed";
  try {
    const linked = await linkContact(deps, submissionId);
    const contactId = linked.id, config = contactId && !isPortalOnly(contactId) ? await liveGhl(deps) : "stub";
    if (linked.id === null) result = linked.reason === "ghl_failed" ? "failed" : "no_contact";
    else if (config === "failed") result = "failed";
    else if (config === "stub") result = "stubbed";
    else if (contactId) {
      const tag = whatsappTag(template);
      try {
        const field = (await getContactFields(config)).find(item => item.name?.trim().toLowerCase() === WHATSAPP_FIELD_LABEL.toLowerCase());
        if (stillValid && !(await stillValid())) throw new Error("superseded");
        if (field) await updateContact(config, contactId, { customFields: [{ id: field.id, field_value: JSON.stringify({ template, recipient, ...values }) }] });
        // Removing first makes the tag new again, so the workflow's "tag added" trigger fires for a repeat template (the next reminder). Round 14: a failed removal fails
        // the request (retried), because re-adding a tag that is still there fires nothing. GHL answers success for a tag the contact does not have.
        await updateTags(config, contactId, "remove", [tag]);
        await updateTags(config, contactId, "add", [tag]);
        result = "requested";
      } catch { log("payment_whatsapp_failed"); result = "failed"; }
    }
  } catch { log("payment_whatsapp_failed"); result = "failed"; }
  await event(deps, submissionId, "whatsapp_requested", { template, recipient, tag: whatsappTag(template), result, requestedAt: iso(deps) });
  return result;
}
