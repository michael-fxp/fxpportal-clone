import { birthDate } from "./registration";
import { countryName } from "./payment-plan";
import { shortDate } from "./dates";
import { customValue, safeUrl } from "./players";
import type { GhlContact, GhlField } from "./players";

/**
 * Issue #792: what a closer reads in "From their application" about the lead they picked. This list is the permission: the server sends these fields and nothing else about the contact.
 *
 * - A GHL field is read by its exact key, never by a similar name, so a field that is new in GHL or in `intake-fields.ts` stays absent until somebody adds it here.
 * - Left out on purpose (owner, epic #787): payment data, investment and funding answers, sales handoff, attribution, commitments, internal ids, the referral name and staff notes.
 * - Also left out: "Is there anything else that should be highlighted?" of the CV form (free text, where a player can write about an injury or surgery) and Transfer Delay Reason (no form asks for it).
 * - "Why they apply now" is one of four fixed answers of the application form and is what the call starts from. One of them says that the player paid an agent or academy before; that is their reason, not
 *   payment data of FUTXPERFORM, and the closer form already fills "The move" from it.
 * - `intake-fields.ts` has a staff-only flag for players. It is not the permission here: it covers the whole application form, football answers and funding answers alike.
 */
type LeadContact = GhlContact & { country?: string };
type FieldSpec = {
  label: string;
  /** A standard contact field; `name` is the first and last name. */
  standard?: "name" | "email" | "phone" | "country" | "dateOfBirth";
  /** The GHL keys, best first, without "contact."; the first one with a value shows. */
  keys?: readonly string[];
  kind?: "date" | "link";
};
export const LEAD_APPLICATION_FIELDS: readonly { title: string; fields: readonly FieldSpec[] }[] = [
  { title: "Contact", fields: [
    { label: "Name", standard: "name" }, { label: "Email", standard: "email" }, { label: "Phone", standard: "phone" },
    { label: "WhatsApp number", keys: ["whatsapp_number"] }, { label: "Other WhatsApp number", keys: ["alternative_whats_app_number"] }, { label: "Instagram", keys: ["instagram_handle"] },
    { label: "Country", standard: "country" }, { label: "Lives in", keys: ["current_country_of_residence"] }, { label: "Date of birth", standard: "dateOfBirth" },
  ] },
  { title: "Football background", fields: [
    { label: "Current club", keys: ["current_club"] }, { label: "Contract ends", keys: ["contract_expiry_date"], kind: "date" }, { label: "Current level", keys: ["application_playing_level"] },
    { label: "Primary position", keys: ["primary_position"] }, { label: "Secondary position", keys: ["secondary_position"] }, { label: "Positions", keys: ["positions"] },
    { label: "Preferred foot", keys: ["preferred_foot"] }, { label: "Height (cm)", keys: ["height_cm"] }, { label: "Weight (kg)", keys: ["weight_kg"] },
    { label: "Previous club", keys: ["previous_club_name"] }, { label: "Previous club's country", keys: ["previous_country_club"] }, { label: "Years there", keys: ["inclusive_years"] },
    { label: "Video link", keys: ["application_video_link"], kind: "link" }, { label: "Highlights or match footage", keys: ["highlight_video_or_match_footage_link_optional"], kind: "link" },
    { label: "Highlights video status", keys: ["highlights_video_status"] }, { label: "Transfermarkt", keys: ["transfermarkt_link"], kind: "link" },
    { label: "Playing history", keys: ["playing_level_information"] }, { label: "Top 3 achievements", keys: ["achievements"] },
    { label: "Playing style", keys: ["how_would_you_describe_your_playing_style"] }, { label: "Strongest quality", keys: ["what_are_your_strongest_football_qualities"] },
    { label: "Role in the team", keys: ["what_role_do_you_normally_perform_for_your_team"] }, { label: "How a coach or teammate describes them", keys: ["how_would_a_coach_or_teammate_describe_you"] },
  ] },
  { title: "Useful on the call", fields: [
    { label: "Age band", keys: ["application_age_band"] }, { label: "Passports", keys: ["passport_countries", "passports_held", "passport", "list_of_passports"] },
    { label: "EU passport through family", keys: ["eu_passport_eligibility"] }, { label: "Visas", keys: ["visas_held"] },
    { label: "Ready to move", keys: ["transfer_timeline"] }, { label: "Available from", keys: ["available_date"], kind: "date" },
    { label: "Preferred countries", keys: ["countries_preferred", "country_preferences"] }, { label: "Preferred region", keys: ["preferred_region"] },
    { label: "Countries already tried", keys: ["countries_already_tried"] }, { label: "Why they apply now", keys: ["application_motivation"] },
    { label: "What holds their career back", keys: ["career_bottleneck"] }, { label: "Purpose of the next move", keys: ["next_move_purpose"] },
    { label: "Languages", keys: ["languages_spoken"] }, { label: "Education", keys: ["education"] }, { label: "Their question for the call", keys: ["call_question"] },
  ] },
];

/** One answer as plain text. `href` only on a link field whose value is an http(s) address. */
export type LeadApplicationRow = { label: string; text: string; href?: string };
export type LeadApplicationSection = { title: string; rows: LeadApplicationRow[] };

/** The longest answer sent; it only bounds the response. */
const ANSWER_MAX = 2000;
/** Text, a number or a list of them. An object (a file upload) has no text. */
function plain(value: unknown): string {
  const text = (Array.isArray(value) ? value : [value]).filter(item => typeof item === "string" || typeof item === "number").map(item => String(item).trim()).filter(Boolean).join(", ");
  return text.slice(0, ANSWER_MAX);
}
/** A GHL date (epoch milliseconds or ISO text) as "14 Mar 2007"; anything else as given. */
function dateText(value: unknown): string {
  const text = plain(value), iso = birthDate(/^-?\d{1,13}$/.test(text) ? Number(text) : text);
  return iso ? shortDate(iso) : text;
}

function standardText(contact: LeadContact, field: NonNullable<FieldSpec["standard"]>): string {
  if (field === "name") return [plain(contact.firstName), plain(contact.lastName)].filter(Boolean).join(" ");
  if (field === "dateOfBirth") return dateText(contact.dateOfBirth);
  return field === "country" ? countryName(plain(contact.country)) : plain(contact[field]);
}

/** The answers of one contact that a closer may read, empty ones left out; no sections when the lead has none. */
export function leadApplication(contact: LeadContact, fields: readonly GhlField[]): LeadApplicationSection[] {
  const byKey = new Map(fields.map(field => [field.fieldKey, field]));
  const row = (spec: FieldSpec): LeadApplicationRow => {
    if (spec.standard) return { label: spec.label, text: standardText(contact, spec.standard) };
    const value = customValue(contact, (spec.keys ?? []).flatMap(key => byKey.get(`contact.${key}`) ?? []));
    const text = spec.kind === "date" ? dateText(value) : plain(value), href = spec.kind === "link" ? safeUrl(text) : "";
    return { label: spec.label, text, ...(href ? { href } : {}) };
  };
  return LEAD_APPLICATION_FIELDS.map(({ title, fields: specs }) => ({ title, rows: specs.map(row).filter(({ text }) => text) })).filter(({ rows }) => rows.length);
}
