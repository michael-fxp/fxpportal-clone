import { PLAYING_LEVEL_FIELD_ID, customValue, matchLabels } from "./players";
import type { GhlContact, GhlField } from "./players";

/**
 * Issue #455 (PR 1): the one table of where each onboarding form field prefills from in GHL. Read only: nothing here writes to GHL.
 *
 * - Each entry is one form field (`slot`): the forms that read it, its sources in read order, and the pure transform in `lib/` that turns the value into the form's value.
 * - A GHL source names the location's field by its name and key, exactly as in the field list (`tests/fixtures/ghl-fields.json`, staging `ghl_fields` of 6 Dec 2026). The code
 *   matches by name or key (`matchLabels`, case and punctuation ignored), so `prefill-sources.test.ts` checks every pair against the fixture and fails on a missing one.
 * - Source order is fixed: Pre-Call, then Application, then the standard contact field (decision 2). `country` is the one exception (see its note).
 * - Names the location does not have are not listed. Each removed read has a one-line note in `REMOVED_READS`.
 */

export type PrefillOrigin = "precall" | "application" | "standard";
/** Decision 2: the fixed order when sources overlap. Lower reads first. */
export const ORIGIN_RANK: Readonly<Record<PrefillOrigin, number>> = { precall: 0, application: 1, standard: 2 };
/** A GHL custom field: its name and key as the field list has them; `id` when the code reads it by its confirmed GHL ID first (#334). */
export type GhlSource = { origin: "precall" | "application"; name: string; key: string; id?: string };
/** A standard contact field (not a custom field). */
export type StandardSource = { origin: "standard"; field: "firstName" | "lastName" | "email" | "phone" | "country" | "dateOfBirth" | "address1" | "city" | "postalCode" };
export type PrefillSource = GhlSource | StandardSource;
/**
 * `legacy`: the old closer form, opened only to correct a sent-back registration (#455 decision 13: Parent Name and Parent Email Address only).
 * `invoice`: the player's invoice details screen; `guardian`: the guardian card in Settings (#455 PR 4). `footage` also covers the YouTube link of an approved video.
 */
export type PrefillForm = "closer" | "cv" | "footage" | "legacy" | "invoice" | "guardian";
export type PrefillEntry = { forms: readonly PrefillForm[]; sources: readonly PrefillSource[]; transform: string; note?: string };

/** Issue #334: the GHL fields read by ID before any name (the Application's passport countries and country of residence). */
export const PASSPORT_COUNTRIES_FIELD_ID = "QP5lJfuYXgq35z3dVK4a", RESIDENCE_FIELD_ID = "S9fh7lrzRjSccpj0lcie";

const precall = (name: string, key: string): GhlSource => ({ origin: "precall", name, key: `contact.${key}` });
const application = (name: string, key: string, id?: string): GhlSource => ({ origin: "application", name, key: `contact.${key}`, ...(id ? { id } : {}) });
const standard = (field: StandardSource["field"]): StandardSource => ({ origin: "standard", field });

/** Passports, the same order in the closer form and the CV form (issue #455 open question 3): Passport Countries > Passports Held > Passport > List of Passports. */
const PASSPORT_SOURCES = [
  application("Passport Countries", "passport_countries", PASSPORT_COUNTRIES_FIELD_ID), application("Passports Held", "passports_held"),
  application("Passport", "passport"), application("List of Passports", "list_of_passports"),
] as const;

export const PREFILL_SOURCES = {
  // Closer form (`registration.ts` `leadPrefill`) and CV form (`cv-prefill.ts`).
  firstName: { forms: ["closer", "cv"], sources: [standard("firstName")], transform: "trim" },
  lastName: { forms: ["closer", "cv"], sources: [standard("lastName")], transform: "trim" },
  email: { forms: ["closer", "cv"], sources: [standard("email")], transform: "trim, lower case (closer)" },
  dateOfBirth: { forms: ["closer", "cv"], sources: [standard("dateOfBirth")], transform: "registration.birthDate / cv-prefill.ghlBirthDate" },
  /** Issue #455 open question 4: WhatsApp Number before the standard phone. Jaden can reverse it: swap the two sources. */
  whatsapp: { forms: ["closer"], sources: [application("WhatsApp Number", "whatsapp_number"), standard("phone")], transform: "registration.leadWhatsapp (splitPhone)" },
  cvPhone: { forms: ["cv"], sources: [standard("phone")], transform: "trim" },
  country: {
    forms: ["closer"], sources: [standard("country"), application("Current Country of Residence", "current_country_of_residence", RESIDENCE_FIELD_ID)], transform: "registration.countryCode",
    note: "Exception to decision 2, kept from #334: the contact's own country first, the residence answer only when it is blank or unreadable.",
  },
  passports: { forms: ["closer", "cv"], sources: PASSPORT_SOURCES, transform: "field-lists.normalizePassports" },
  primaryPosition: { forms: ["closer", "cv"], sources: [application("Primary Position", "primary_position")], transform: "field-lists.normalizePositions" },
  secondaryPosition: { forms: ["closer", "cv"], sources: [application("Secondary Position", "secondary_position")], transform: "field-lists.normalizePositions" },
  positions: { forms: ["closer", "cv"], sources: [application("Position/s", "positions")], transform: "field-lists.normalizePositions" },
  level: { forms: ["closer"], sources: [{ ...application("What level are you currently playing?", "application_playing_level"), id: PLAYING_LEVEL_FIELD_ID }], transform: "levels.tierOf" },
  playingInfo: { forms: ["closer"], sources: [precall("Playing Level Information", "playing_level_information")], transform: "registration.oneLine" },
  callDay: { forms: ["closer"], sources: [precall("Call Day", "call_day")], transform: "registration.callDayDate" },
  countriesTried: { forms: ["closer"], sources: [precall("Countries Already Tried", "countries_already_tried")], transform: "registration.oneLine" },
  callQuestion: { forms: ["closer"], sources: [precall("Call Question", "call_question")], transform: "registration.oneLine (shown only, never stored)" },
  storyPicked: { forms: ["closer"], sources: [precall("Story Picked", "story_picked")], transform: "letter-fields.storyPreselect" },
  /** The move: Application Motivation only fills it as "Other" with the player's words (there is no Goal Move field). */
  legacyGoal: { forms: ["closer"], sources: [application("Application Motivation", "application_motivation")], transform: "player-goals.goalPrefill (Other + words)" },
  /** What it's for: list options only, an answer off the list stays blank (#334 decision 9). Replaces the dead "Goal Purpose". */
  nextMovePurpose: { forms: ["closer"], sources: [precall("Next Move Purpose", "next_move_purpose")], transform: "player-goals.goalPrefill (GOAL_PURPOSES keys)" },
  preferredCountries: {
    forms: ["closer"], sources: [application("Countries Preferred", "countries_preferred"), application("Country Preferences", "country_preferences")], transform: "player-goals.preferredRegions",
  },
  currentClub: { forms: ["cv"], sources: [application("Current Club", "current_club")], transform: "players.isFreeAgent → blank" },
  height: { forms: ["cv"], sources: [application("Height (cm)", "height_cm")], transform: "cv-import.readHeight" },
  weight: { forms: ["cv"], sources: [application("Weight (kg)", "weight_kg")], transform: "cv-prefill.cvWeight" },
  foot: { forms: ["cv"], sources: [application("Preferred Foot", "preferred_foot")], transform: "cv-import.readFoot" },
  /** Read by key first, then by name (`cv-prefill.keyed`). */
  intakeCv: { forms: ["cv"], sources: [precall("Intake CV Upload", "intake_cv_upload")], transform: "cv-prefill.intakeCvFile" },
  /** Issue #455 PR 2: Preferred Region names add to the regions of Countries Preferred and Country Preferences, before them. */
  preferredRegion: { forms: ["closer"], sources: [application("Preferred Region", "preferred_region")], transform: "player-goals.regionNames" },
  /** Issue #455 PR 2 (decision 8): a parent payer fills only from these, never from the player's own fields. The legacy correction form reads the name and email only. */
  parentName: { forms: ["closer", "legacy"], sources: [application("Parent Name", "parent_name")], transform: "registration.parentPrefill (trim, max 240)" },
  parentEmail: { forms: ["closer", "legacy"], sources: [application("Parent Email", "parent_email")], transform: "registration.parentPrefill (trim, lower case, onboarding.emailOk)" },
  parentPhone: { forms: ["closer", "guardian"], sources: [application("Parent Phone Number", "parent_phone_number")], transform: "registration.parentPrefill (splitPhone, a dialling code required); guardian.guardianPhonePrefill (E.164, the card's phone rule)" },
  /** Issue #455 PR 3 (decision 12): one club history row from these three, only on a fresh CV (no saved answers). */
  previousClub: { forms: ["cv"], sources: [application("Previous Club Name", "previous_club_name")], transform: "cv-prefill.cvClubRow (club, within 120)" },
  previousCountryClub: { forms: ["cv"], sources: [application("Previous Country Club", "previous_country_club")], transform: "cv-prefill.cvClubRow (country or division, within 100)" },
  inclusiveYears: { forms: ["cv"], sources: [application("Inclusive Years", "inclusive_years")], transform: "cv-prefill.cvClubRow (years, within 30)" },
  languagesSpoken: { forms: ["cv"], sources: [application("Languages Spoken", "languages_spoken")], transform: "cv-prefill.splitLanguages (up to 3, within 24, level left empty)" },
  achievements: { forms: ["cv"], sources: [application("Top 3 Football Achievements", "achievements")], transform: "cv-prefill.splitAchievements (up to 3, within 200)" },
  /** Issue #455 PR 3 (decision 10): About me stays blank; these show under it as read-only "Your application said…" notes, never saved, never on the CV PDF. */
  playingStyle: { forms: ["cv"], sources: [application("Playing Style", "how_would_you_describe_your_playing_style")], transform: "cv-prefill.applicationNotes" },
  strongestQuality: { forms: ["cv"], sources: [application("Strongest Quality", "what_are_your_strongest_football_qualities")], transform: "cv-prefill.applicationNotes" },
  rolePlayed: { forms: ["cv"], sources: [application("Role Played", "what_role_do_you_normally_perform_for_your_team")], transform: "cv-prefill.applicationNotes" },
  applicationVideo: { forms: ["footage"], sources: [application("Application Video Link", "application_video_link")], transform: "video.footageLinkProblem" },
  // Issue #455 PR 4 and #686: the invoice details screen. The address is the player's own (standard fields): it fills after the closer's Billing details, when the player pays or a parent in
  // the player's country pays (or, with no parent country known, the player is under 18). The closer form shows it as a hint in Billing details, never fills it.
  invoiceStreet: { forms: ["invoice", "closer"], sources: [standard("address1")], transform: "invoice.invoiceFill (after the closer's entry, one line, within 300); registration.addressLine (closer, hint only)" },
  invoiceCity: { forms: ["invoice", "closer"], sources: [standard("city")], transform: "invoice.invoiceFill (after the closer's entry, one line, within 120); registration.addressLine (closer, hint only)" },
  invoicePostcode: { forms: ["invoice", "closer"], sources: [standard("postalCode")], transform: "invoice.invoiceFill (after the closer's entry, one line, within 30); registration.addressLine (closer, hint only)" },
  parentCountry: { forms: ["invoice"], sources: [application("Parent Country of Residence", "parent_country_of_residence")], transform: "invoice.invoiceFill (parent payer only, after the closer's billing country, field-lists.countryCode)" },
  // Issue #455 PR 4: the YouTube link of an approved video (behind the Shortlist switch); never over a saved link.
  youtubeLink: { forms: ["footage"], sources: [application("Youtube Link", "youtube_link")], transform: "shortlist.youtubePrefill (normalizeYoutubeUrl)" },
} as const satisfies Record<string, PrefillEntry>;
export type PrefillSlot = keyof typeof PREFILL_SOURCES;

/**
 * Issue #455 (PR 1): the names #334 read that the location's field list (refreshed 6 Dec 2026) does not have, and why each read is gone. No field is invented for them.
 * The other dead aliases (for example "Current Level", "Strong Foot", "Passport Held") are dropped the same way: no field of that name exists.
 */
export const REMOVED_READS: Readonly<Record<string, string>> = {
  Nationality: "No nationality field, and the Onboard Player form no longer asks for one (#658): the draft CV and the Me card take it from the first passport.",
  Citizenship: "No citizenship field (same as Nationality).",
  "Goal Move": "No move field; Application Motivation still fills the move as Other with the player's words.",
  "Goal Purpose": "Mapped to Next Move Purpose, which now fills what it's for (list options only).",
  "Target Regions": "No target regions field; Preferred Region, Countries Preferred and Country Preferences fill them (#455 PR 2).",
  Struggles: "No struggles field; Career Bottleneck and Main Barrier wait for the owner review table.",
};

/** The GHL name of each source in order, standard fields left out: the wanted labels for `matchLabels`. */
export const ghlSources = (slot: PrefillSlot): GhlSource[] => (PREFILL_SOURCES[slot].sources as readonly PrefillSource[]).filter((source): source is GhlSource => source.origin !== "standard");
/** A source as wanted labels: its name, then its key as words ("contact.call_day" → "call day"), so the field matches by name or by key, as #334 matched. */
const wantedOf = (source: GhlSource): string[] => [source.name, source.key.replace(/^contact\./, "").replace(/_/g, " ")];
/** The wanted labels of several slots, in source order, for one `matchLabels` call. */
export const labelsOf = <S extends PrefillSlot>(slots: readonly S[]): Record<S, string[]> => Object.fromEntries(slots.map(slot => [slot, ghlSources(slot).flatMap(wantedOf)])) as Record<S, string[]>;
/** The GHL ID a slot is read by first (#334), if any. */
export const firstId = (slot: PrefillSlot): string | undefined =>
  ghlSources(slot).map(source => source.id).find(Boolean);
/** A field by its confirmed GHL ID first (when the slot has one), then the fields its names match (each once), so a legacy field of the same name never outranks it. */
export function slotFields(slot: PrefillSlot, matched: readonly GhlField[]): GhlField[] {
  const id = firstId(slot);
  return id ? [{ id }, ...matched.filter(def => def.id !== id)] : [...matched];
}
/** The location's fields for each slot: by ID first, then by name, in the table's order. */
export function fieldsFor<S extends PrefillSlot>(fields: readonly GhlField[], slots: readonly S[]): Record<S, GhlField[]> {
  const matched = matchLabels(fields, labelsOf(slots));
  return Object.fromEntries(slots.map(slot => [slot, slotFields(slot, matched[slot])])) as Record<S, GhlField[]>;
}
/** A slot's first non-empty custom value as one trimmed text (a list joined with ", "; an object is ""). */
export function slotText(contact: GhlContact, fields: readonly GhlField[], slot: PrefillSlot): string {
  const value = customValue(contact, fieldsFor(fields, [slot])[slot]);
  return (Array.isArray(value) ? value.map(String).join(", ") : value !== null && typeof value === "object" ? "" : String(value ?? "")).trim();
}
/** The slots of a form, in the table's order. */
export const slotsOf = (form: PrefillForm): PrefillSlot[] => (Object.keys(PREFILL_SOURCES) as PrefillSlot[]).filter(slot => (PREFILL_SOURCES[slot].forms as readonly PrefillForm[]).includes(form));

/** The slots of a form with a GHL source the location's field list does not match (for the `prefill_source_missing` event). Names only, never values. */
export function missingSources(fields: readonly GhlField[], form: PrefillForm): PrefillSlot[] {
  return slotsOf(form).filter(slot => ghlSources(slot).some(source => !matchLabels(fields, { wanted: wantedOf(source) }).wanted.length));
}

/**
 * Issue #455: the prefill log lines, as JSON text. Event names, the form and the slot names only: never a value, an email, a phone, a contact ID or a GHL field ID.
 * `prefill_source_missing`: a slot's GHL name is not in the location's field list. `prefill_invalid`: a GHL value failed the form's rules (left for the user to pick).
 */
export function prefillLogLines(form: PrefillForm, missing: readonly PrefillSlot[], invalid: readonly PrefillSlot[]): string[] {
  const lines: string[] = [];
  if (missing.length) lines.push(JSON.stringify({ event: "prefill_source_missing", form, slots: [...missing] }));
  if (invalid.length) lines.push(JSON.stringify({ event: "prefill_invalid", form, slots: [...invalid] }));
  return lines;
}
/** The slots whose GHL values did not map to the form's lists (the `unmapped` of the closer and CV prefills; `purposes`: the closer's Next Move Purpose). */
export const invalidSlots = (unmapped: { positions?: readonly string[]; passports?: readonly string[]; purposes?: readonly string[]; regions?: readonly string[]; parentEmail?: readonly string[]; parentPhone?: readonly string[];
  previousClub?: readonly string[]; languagesSpoken?: readonly string[]; achievements?: readonly string[] }): PrefillSlot[] =>
  ([["positions", unmapped.positions], ["passports", unmapped.passports], ["nextMovePurpose", unmapped.purposes], ["preferredRegion", unmapped.regions],
    ["parentEmail", unmapped.parentEmail], ["parentPhone", unmapped.parentPhone], ["previousClub", unmapped.previousClub], ["languagesSpoken", unmapped.languagesSpoken],
    ["achievements", unmapped.achievements]] as const).filter(([, list]) => list?.length).map(([slot]) => slot);
