import { cleanValues } from "@/lib/cv-redact";
import type { ContactValue, ContactValueKind } from "@/lib/cv-redact";
import { parseCopy } from "@/lib/ghl-contact";
import { whatsappNumber } from "@/lib/onboarding";

/**
 * The contact values removed from a player's CV for partners (plan 0113, "Contact values"). D1 only: never GHL, never `storedProfile`/`playerProfile` (they can read GHL live).
 * Any read error is `null` ("values_unavailable"): the caller then calls no Worker and writes nothing. Values are never logged.
 */
/** Custom fields of the contact copy: Alternative WhatsApp, Original Entered Phone (phones) and Instagram Handle (handle). */
export const CONTACT_CUSTOM_FIELDS: readonly { id: string; kind: ContactValueKind }[] = [
  { id: "qi1QYbPb6faftRHYwpGR", kind: "phone" },
  { id: "MhMFywznLFecBXRPQ3u0", kind: "phone" },
  { id: "rLlV5qRoMkRVYgch85zQ", kind: "handle" },
];

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");
/** A JSON column as an object, or undefined when it is not one. */
function objectOf(json: string): Record<string, unknown> | undefined {
  try { const value = JSON.parse(json) as unknown; return isObject(value) ? value : undefined; } catch { return undefined; }
}

export async function readContactValues(database: D1Database, contactId: string): Promise<ContactValue[] | null> {
  try {
    const values: ContactValue[] = [], add = (kind: ContactValueKind, value: unknown) => { const raw = text(value); if (raw.trim()) values.push({ kind, value: raw }); };
    const cv = await database.prepare("SELECT player_account_id FROM player_cvs WHERE contact_id = ?").bind(contactId).first<{ player_account_id: string }>();
    const accountId = cv?.player_account_id ?? null;

    const contact = await database.prepare("SELECT email, contact_json, contact_copied_at FROM player_contacts WHERE contact_id = ?").bind(contactId).first<{ email: string; contact_json: string; contact_copied_at: string | null }>();
    if (contact) {
      add("email", contact.email);
      if (contact.contact_copied_at) {
        const copy = parseCopy(contact.contact_json);
        if (!copy) return null;
        add("email", copy.email); add("phone", copy.phone); add("address", copy.address); add("address", copy.address1); add("postal", copy.postalCode);
        for (const extra of Array.isArray(copy.additionalEmails) ? copy.additionalEmails : []) add("email", isObject(extra) ? extra.email : extra);
        for (const extra of Array.isArray(copy.additionalPhones) ? copy.additionalPhones : []) add("phone", isObject(extra) ? extra.phone : extra);
        const { results: fields } = await database.prepare(`SELECT id, field_key FROM ghl_fields WHERE id IN (${CONTACT_CUSTOM_FIELDS.map(() => "?").join(",")})`).bind(...CONTACT_CUSTOM_FIELDS.map(field => field.id)).all<{ id: string; field_key: string }>();
        const keys = new Map(fields.map(field => [field.id, field.field_key]));
        for (const field of CONTACT_CUSTOM_FIELDS) { const key = keys.get(field.id); add(field.kind, (key ? copy.custom[key] : undefined) ?? copy.custom[field.id]); }
      }
    }

    const { results: submissions } = await database.prepare("SELECT player_email, guardian_email, answers_json FROM onboarding_submissions WHERE (ghl_contact_id = ? OR (? IS NOT NULL AND player_account_id = ?)) AND purged_at IS NULL")
      .bind(contactId, accountId, accountId).all<{ player_email: string; guardian_email: string | null; answers_json: string }>();
    for (const row of submissions) {
      const answers = objectOf(row.answers_json);
      if (!answers) return null;
      add("email", row.player_email); add("email", row.guardian_email);
      add("phone", answers.whatsappNational);
      if (typeof answers.phoneCountry === "string" && answers.phoneCountry && typeof answers.whatsappNational === "string" && answers.whatsappNational) add("phone", whatsappNumber({ phoneCountry: answers.phoneCountry, whatsappNational: answers.whatsappNational }));
    }

    if (accountId) {
      const guardian = await database.prepare("SELECT g.email, g.phone FROM guardian_contacts g JOIN player_profiles p ON p.id = g.player_profile_id WHERE p.user_id = ?").bind(accountId).first<{ email: string | null; phone: string | null }>();
      if (guardian) { add("email", guardian.email); add("phone", guardian.phone); }
      add("email", (await database.prepare("SELECT email FROM account WHERE id = ?").bind(accountId).first<{ email: string }>())?.email);
    }

    // TC2 and TC3: the portal CV form's contact and references, in the live and the submitted answers.
    const answersRow = await database.prepare("SELECT answers, submitted_answers FROM player_cv_answers WHERE contact_id = ?").bind(contactId).first<{ answers: string; submitted_answers: string | null }>();
    for (const column of answersRow ? [answersRow.answers, answersRow.submitted_answers] : []) {
      if (column === null) continue;
      const answers = objectOf(column);
      if (!answers) return null;
      const contactPart = isObject(answers.contact) ? answers.contact : {};
      add("phone", contactPart.phone); add("email", contactPart.email);
      for (const reference of Array.isArray(answers.references) ? answers.references : []) if (isObject(reference)) { add("phone", reference.phone); add("email", reference.email); }
    }
    return cleanValues(values);
  } catch { return null; }
}
