import { emptyCvAnswers, isRealDate } from "./cv-answers";
import type { CvAnswers } from "./cv-answers";
import { cvPassportText, readFoot, readHeight } from "./cv-import";
import { FIELD_LABELS, customValue, customValues, isFreeAgent, matchLabels, toList } from "./players";
import type { GhlContact, GhlField } from "./players";
import { MAX_POSITIONS, fitPositions, normalizePassports, normalizePositions } from "./field-lists";
import { whatsappNumber, withDefaults } from "./onboarding";
import type { OnboardingAnswers } from "./onboarding";
import { PASSPORT_COUNTRIES_FIELD_ID } from "./registration";

/**
 * Issue #334 (PR B, PRD section 2 and R2 §6.3): the CV form's prefill, as one pure builder. The server reads the sources (no extra GHL call: the contact `resolveOwnContact`
 * already gave) and this decides, field by field, in this order: the closer-confirmed onboarding record, then the GHL contact, then blank. The pre-call PDF only fills what is
 * still blank, later, in the browser (`POST /api/player/cv/import-intake`). Nationality is not prefilled: the CV form has no nationality field (assumed, issue #334).
 */

/** The onboarding record's parts the CV reads: the registration answers (name, email, WhatsApp) and the plan's lead profile (`planProfile`). Never the payer's details. */
export type CvPrefillRecord = { answers: Partial<OnboardingAnswers> | null; profile: { passports: readonly string[]; positions: readonly string[]; dateOfBirth: string } | null };
export type CvPrefillSource = { record: CvPrefillRecord | null; contact: GhlContact; fields: readonly GhlField[] };
/** GHL values that do not map to the lists, shown as unrecognised in the pickers until the player edits that field. */
export type CvUnmapped = { positions: string[]; passports: string[] };
/** The pre-call CV file on the contact: its name and link. The link never leaves the server. */
export type IntakeCvFile = { fileName: string; url: string };
export type CvPrefill = { answers: CvAnswers; unmapped: CvUnmapped };

/** The GHL fields the CV reads by name (the location's own labels; `matchLabels` also reads the field key, so `contact.current_club` matches "Current Club"). */
const CV_LABELS = {
  primary: FIELD_LABELS.primaryPosition, secondary: FIELD_LABELS.secondaryPosition, positions: ["Positions", "Playing Positions", "Position"],
  passports: ["Passport", ...FIELD_LABELS.passportCountry], currentClub: FIELD_LABELS.currentClub,
  height: ["Height (cm)", "Height"], weight: ["Weight (kg)", "Weight"], foot: ["Preferred Foot", "Strong Foot"],
} as const;
/** The pre-call page's CV upload and the Application's video link, by field key first, then by label. */
export const INTAKE_CV_FIELD = { key: "contact.intake_cv_upload", label: "Intake CV Upload" } as const;
export const APPLICATION_VIDEO_FIELD = { key: "contact.application_video_link", label: "Application Video Link" } as const;

const text = (value: unknown) => (Array.isArray(value) ? value.map(String).join(", ") : value !== null && typeof value === "object" ? "" : String(value ?? "")).trim();
/** A field by its key, else the fields of that label (`matchLabels`). */
function keyed(fields: readonly GhlField[], spec: { key: string; label: string }): GhlField[] {
  const exact = fields.filter(field => field.fieldKey === spec.key);
  return exact.length ? exact : matchLabels(fields, { wanted: [spec.label] }).wanted;
}
/** A field by its confirmed GHL ID first, then the fields its labels match (each once). */
const idFirst = (id: string, defs: readonly GhlField[]): GhlField[] => [{ id }, ...defs.filter(def => def.id !== id)];

/** Weight as "<kg> kg" for a bare number from 40 to 130; any other answer as typed, trimmed, within 20 characters. */
export function cvWeight(value: unknown): string {
  const raw = text(value), match = /^(\d{2,3})(?:[.,]\d+)?\s*(?:kg|kgs)?$/i.exec(raw);
  if (match && Number(match[1]) >= 40 && Number(match[1]) <= 130) return `${Number(match[1])} kg`;
  return raw.slice(0, 20);
}
/** A GHL date of birth (epoch ms or ISO text) as a real YYYY-MM-DD, else "". */
function ghlBirthDate(value: GhlContact["dateOfBirth"]): string {
  if (value === null || value === undefined || value === "") return "";
  const date = new Date(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return "";
  const iso = date.toISOString().slice(0, 10);
  return isRealDate(iso) ? iso : "";
}
/** "Free agent", "N/A" or "None" typed as the club: an answer, so an older PDF's club never replaces it (`isFreeAgent` is also true for a blank). */
export const isExplicitFreeAgent = (club: string) => Boolean(club.trim()) && isFreeAgent(club);
/** The contact's Current Club answer as typed ("" when blank). */
export const ghlCurrentClub = (contact: GhlContact, fields: readonly GhlField[]) => text(customValue(contact, matchLabels(fields, { club: CV_LABELS.currentClub }).club));

/**
 * The prefilled answers and the GHL values that did not map. Name, email and phone come from the registration answers only (never the payer); date of birth, positions and
 * passports from the plan's lead profile; each falls back to the GHL contact when the record gives nothing valid. Positions and passports from the record skip GHL entirely.
 */
export function buildCvPrefill({ record, contact, fields }: CvPrefillSource): CvPrefill {
  const answers = emptyCvAnswers(), unmapped: CvUnmapped = { positions: [], passports: [] }, defs = matchLabels(fields, CV_LABELS);
  const registration = record?.answers ? withDefaults(record.answers) : null, profile = record?.profile ?? null;
  const recordName = registration ? `${registration.firstName ?? ""} ${registration.lastName ?? ""}`.trim() : "";
  answers.name = (recordName || `${contact.firstName ?? ""} ${contact.lastName ?? ""}`.trim() || (contact.contactName ?? "").trim()).slice(0, 120);
  answers.contact.email = ((registration?.playerEmail ?? "").trim() || (contact.email ?? "").trim()).slice(0, 254);
  answers.contact.phone = ((registration ? whatsappNumber(registration) : "") || (contact.phone ?? "").trim()).slice(0, 40);
  const recordDob = (profile?.dateOfBirth ?? "").trim();
  answers.personal.dob = isRealDate(recordDob) ? recordDob : ghlBirthDate(contact.dateOfBirth);

  // Positions: the one rule set (issue #360), at most 3. The record's valid codes win; else GHL, with what does not map returned for the picker.
  const fromRecord = normalizePositions([...(profile?.positions ?? [])]);
  if (fromRecord.codes.length) answers.position = fitPositions(fromRecord.codes).slice(0, MAX_POSITIONS).join(", ");
  else {
    const ghl = normalizePositions([...customValues(contact, defs.primary).map(cleanPosition), ...customValues(contact, defs.secondary).map(cleanPosition), ...customValues(contact, defs.positions)]);
    answers.position = fitPositions(ghl.codes).slice(0, MAX_POSITIONS).join(", ");
    unmapped.positions = ghl.unknown;
  }
  const passportsFromRecord = normalizePassports([...(profile?.passports ?? [])]);
  if (passportsFromRecord.codes.length) answers.personal.passport = cvPassportText(passportsFromRecord.codes);
  else {
    const ghl = normalizePassports(customValues(contact, idFirst(PASSPORT_COUNTRIES_FIELD_ID, defs.passports)));
    answers.personal.passport = cvPassportText(ghl.codes);
    unmapped.passports = ghl.unknown;
  }

  // Fields only GHL has.
  const club = ghlCurrentClub(contact, fields);
  answers.personal.currentClub = isFreeAgent(club) ? "" : club.replace(/\s+/g, " ").slice(0, 120);
  answers.personal.height = readHeight(text(customValue(contact, defs.height)));
  answers.personal.weight = cvWeight(customValue(contact, defs.weight));
  answers.personal.foot = readFoot(toList(customValue(contact, defs.foot)).join(" "));
  return { answers, unmapped };
}
/** Position options in GHL read like "CB (3/4)": the code. */
const cleanPosition = (value: string) => value.replace(/\s*\([^)]*\)\s*$/, "").trim();

/** A file's name from its link: the last path segment, without the query, decoded when it can be. */
function nameFromUrl(href: string): string {
  try {
    const last = new URL(href).pathname.split("/").pop() ?? "";
    try { return decodeURIComponent(last); } catch { return last; }
  } catch { return ""; }
}
/** An https link, or "". */
function httpsUrl(value: unknown): string {
  try { const url = new URL(String(value ?? "").trim()); return url.protocol === "https:" ? url.href : ""; } catch { return ""; }
}
const isPdfName = (name: string) => /\.pdf$/i.test(name.trim());

/**
 * The first PDF in a GHL file-upload value: one file object (`{ url, meta: { originalname } }`), a list of them, an object of them keyed by upload ID, or a bare link.
 * The name is the upload's original name, else the link's last path segment (never its query). Only https links; nothing else is a file.
 */
export function intakeCvFile(value: unknown): IntakeCvFile | null {
  const isFileObject = (entry: unknown) => Boolean(entry && typeof entry === "object" && !Array.isArray(entry) && "url" in (entry as object));
  const entries: unknown[] = Array.isArray(value) ? value : isFileObject(value) ? [value] : value && typeof value === "object" ? Object.values(value as Record<string, unknown>) : [value];
  for (const entry of entries) {
    if (typeof entry === "string") { const url = httpsUrl(entry), name = url ? nameFromUrl(url) : ""; if (url && isPdfName(name)) return { fileName: name.slice(0, 200), url }; continue; }
    if (!isFileObject(entry)) continue;
    const file = entry as { url?: unknown; meta?: { originalname?: unknown; name?: unknown }; name?: unknown };
    const url = httpsUrl(file.url);
    if (!url) continue;
    const name = String(file.meta?.originalname ?? file.meta?.name ?? file.name ?? "").trim() || nameFromUrl(url);
    if (isPdfName(name)) return { fileName: name.slice(0, 200), url };
  }
  return null;
}
/** The contact's pre-call CV PDF, or null. */
export const contactIntakeCv = (contact: GhlContact, fields: readonly GhlField[]): IntakeCvFile | null => {
  for (const def of keyed(fields, INTAKE_CV_FIELD)) {
    const found = intakeCvFile(contact.customFields?.find(entry => entry.id === def.id)?.value);
    if (found) return found;
  }
  return null;
};
/** The Application's video link as typed (trimmed), or "". The footage form checks it with `footageLinkProblem` before it fills a clip. */
export const contactApplicationVideo = (contact: GhlContact, fields: readonly GhlField[]) => text(customValue(contact, keyed(fields, APPLICATION_VIDEO_FIELD))).slice(0, 2000);
