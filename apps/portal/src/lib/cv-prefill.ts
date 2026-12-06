import { emptyCvAnswers, isRealDate } from "./cv-answers";
import type { CvAnswers } from "./cv-answers";
import { cvPassportText, readFoot, readHeight } from "./cv-import";
import { customValue, customValues, isFreeAgent, matchLabels, toList } from "./players";
import type { GhlContact, GhlField } from "./players";
import { MAX_POSITIONS, fitPositions, normalizePassports, normalizePositions } from "./field-lists";
import { whatsappNumber, withDefaults } from "./onboarding";
import type { OnboardingAnswers } from "./onboarding";
import { fieldsFor, ghlSources } from "./prefill-sources";
import type { PrefillSlot } from "./prefill-sources";

/**
 * Issue #334 (PR B, PRD section 2 and R2 §6.3): the CV form's prefill, as one pure builder. The server reads the sources (no extra GHL call: the contact `resolveOwnContact`
 * already gave) and this decides, field by field, in this order: the closer-confirmed onboarding record, then the GHL contact, then blank. The pre-call PDF only fills what is
 * still blank, later, in the browser (`POST /api/player/cv/import-intake`). Nationality is not prefilled: the CV form has no nationality field (assumed, issue #334).
 */

/** The onboarding record's parts the CV reads: the registration answers (name, email, WhatsApp) and the plan's lead profile (`planProfile`). Never the payer's details. */
export type CvPrefillRecord = { answers: Partial<OnboardingAnswers> | null; profile: { passports: readonly string[]; positions: readonly string[]; dateOfBirth: string } | null };
export type CvPrefillSource = { record: CvPrefillRecord | null; contact: GhlContact; fields: readonly GhlField[] };
/** GHL values that do not map to the lists, shown as unrecognised in the pickers until the player edits that field. */
export type CvUnmapped = {
  positions: string[]; passports: string[];
  /** Issue #455 PR 3: the GHL text as it is when the club row, the languages or the achievements had to be cut or did not split cleanly (a hint; never saved). */
  previousClub?: string[]; languagesSpoken?: string[]; achievements?: string[];
};
/** Issue #455 PR 3 (decision 10): a read-only "Your application said…" note under About me: the GHL field's name and its answer. Never saved, never on the CV PDF. */
export type CvNote = { label: string; text: string };
/** The pre-call CV file on the contact: its name and link. The link never leaves the server. */
export type IntakeCvFile = { fileName: string; url: string };
/** Issue #455 PR 3: `filled` holds the answer paths filled from GHL by #455 (club row, languages, achievements), for the "from application" label until edited. */
export type CvPrefill = { answers: CvAnswers; unmapped: CvUnmapped; filled: string[] };

/** Issue #455: the GHL fields the CV reads, from the one table (`prefill-sources.ts`): passports in the same order as the closer form. */
const CV_SLOTS = ["primaryPosition", "secondaryPosition", "positions", "passports", "currentClub", "height", "weight", "foot", "previousClub", "previousCountryClub", "inclusiveYears",
  "languagesSpoken", "achievements"] as const satisfies readonly PrefillSlot[];
/** A slot read by field key first, then by name (the pre-call page's CV upload and the Application's video link). */
const keySpec = (slot: "intakeCv" | "applicationVideo") => ({ key: ghlSources(slot)[0].key, label: ghlSources(slot)[0].name });
/** The pre-call page's CV upload and the Application's video link, by field key first, then by label. */
export const INTAKE_CV_FIELD = keySpec("intakeCv");
export const APPLICATION_VIDEO_FIELD = keySpec("applicationVideo");

const text = (value: unknown) => (Array.isArray(value) ? value.map(String).join(", ") : value !== null && typeof value === "object" ? "" : String(value ?? "")).trim();
/** A field by its key, else the fields of that label (`matchLabels`). */
function keyed(fields: readonly GhlField[], spec: { key: string; label: string }): GhlField[] {
  const exact = fields.filter(field => field.fieldKey === spec.key);
  return exact.length ? exact : matchLabels(fields, { wanted: [spec.label] }).wanted;
}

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
export const ghlCurrentClub = (contact: GhlContact, fields: readonly GhlField[]) => text(customValue(contact, fieldsFor(fields, ["currentClub"]).currentClub));

/**
 * The prefilled answers and the GHL values that did not map. Name, email and phone come from the registration answers only (never the payer); date of birth, positions and
 * passports from the plan's lead profile; each falls back to the GHL contact when the record gives nothing valid. Positions and passports from the record skip GHL entirely.
 */
export function buildCvPrefill({ record, contact, fields }: CvPrefillSource): CvPrefill {
  const answers = emptyCvAnswers(), unmapped: CvUnmapped = { positions: [], passports: [] }, defs = fieldsFor(fields, CV_SLOTS);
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
    const ghl = normalizePositions([...customValues(contact, defs.primaryPosition).map(cleanPosition), ...customValues(contact, defs.secondaryPosition).map(cleanPosition), ...customValues(contact, defs.positions)]);
    answers.position = fitPositions(ghl.codes).slice(0, MAX_POSITIONS).join(", ");
    unmapped.positions = ghl.unknown;
  }
  const passportsFromRecord = normalizePassports([...(profile?.passports ?? [])]);
  if (passportsFromRecord.codes.length) answers.personal.passport = cvPassportText(passportsFromRecord.codes);
  else {
    const ghl = normalizePassports(customValues(contact, defs.passports));
    answers.personal.passport = cvPassportText(ghl.codes);
    unmapped.passports = ghl.unknown;
  }

  // Fields only GHL has.
  const club = ghlCurrentClub(contact, fields);
  answers.personal.currentClub = isFreeAgent(club) ? "" : club.replace(/\s+/g, " ").slice(0, 120);
  answers.personal.height = readHeight(text(customValue(contact, defs.height)));
  answers.personal.weight = cvWeight(customValue(contact, defs.weight));
  answers.personal.foot = readFoot(toList(customValue(contact, defs.foot)).join(" "));
  // Issue #455 PR 3 (decision 12): the lists only GHL has, each filled only here, on a fresh CV (a saved draft is never prefilled).
  const filled: string[] = [];
  const clubRow = cvClubRow(customValue(contact, defs.previousClub), customValue(contact, defs.previousCountryClub), customValue(contact, defs.inclusiveYears));
  if (clubRow.row) { answers.clubs = [clubRow.row]; filled.push(...(["name", "country", "years"] as const).filter(key => clubRow.row![key]).map(key => `clubs.0.${key}`)); }
  if (clubRow.raw.length) unmapped.previousClub = clubRow.raw;
  const languages = splitLanguages(customValue(contact, defs.languagesSpoken));
  if (languages.names.length) { answers.languages = languages.names.map(name => ({ name, level: null })); filled.push(...languages.names.map((_, at) => `languages.${at}.name`)); }
  if (languages.raw.length) unmapped.languagesSpoken = languages.raw;
  const achievements = splitAchievements(customValue(contact, defs.achievements));
  if (achievements.items.length) { answers.achievements = achievements.items; filled.push(...achievements.items.map((_, at) => `achievements.${at}`)); }
  if (achievements.raw.length) unmapped.achievements = achievements.raw;
  return { answers, unmapped, filled };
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

/* ---------- Issue #455 PR 3: club history, languages, achievements and the About me notes (pure; decisions 10 and 12) ---------- */

const oneLine = (value: unknown) => text(value).replace(/\s+/g, " ").trim();
/** The CV form's limits for these fields (`cvDraftSchema`). */
export const CV_PREFILL_LIMITS = { club: 120, country: 100, years: 30, language: 24, achievement: 200 } as const;
/**
 * One club history row from Previous Club Name, Previous Country Club and Inclusive Years, each within the form's limit, or null when all three are blank. `raw` holds the
 * answers as GHL has them when one had to be cut (the hint); nothing else changes.
 */
export function cvClubRow(name: unknown, country: unknown, years: unknown): { row: CvAnswers["clubs"][number] | null; raw: string[] } {
  const values = { name: oneLine(name), country: oneLine(country), years: oneLine(years) };
  if (!values.name && !values.country && !values.years) return { row: null, raw: [] };
  const row = { name: values.name.slice(0, CV_PREFILL_LIMITS.club), country: values.country.slice(0, CV_PREFILL_LIMITS.country), years: values.years.slice(0, CV_PREFILL_LIMITS.years) };
  const raw = (["name", "country", "years"] as const).filter(key => row[key] !== values[key]).map(key => values[key]);
  return { row, raw };
}
/**
 * Languages Spoken as up to 3 language names (each within 24), split on commas, "and" or "/". Text that does not split stays whole in row 1, cut to 24. `raw` holds the answer
 * as GHL has it when anything was cut or left out (more than 3), for the hint. The level is never filled: the player picks it.
 */
export function splitLanguages(value: unknown): { names: string[]; raw: string[] } {
  const whole = oneLine(value);
  if (!whole) return { names: [], raw: [] };
  const parts = whole.split(/\s*,\s*|\s+and\s+|\s*\/\s*|\s*&\s*/i).map(part => part.trim()).filter(Boolean);
  const names = (parts.length > 1 ? parts.slice(0, 3) : [whole]).map(part => part.slice(0, CV_PREFILL_LIMITS.language));
  const changed = parts.length > 3 || (parts.length > 1 ? parts.slice(0, 3) : [whole]).some(part => part.length > CV_PREFILL_LIMITS.language);
  return { names, raw: changed ? [whole] : [] };
}
/** A list marker at the start of an item: "1.", "1)", "-", "•" or "*". */
const MARKER = /^\s*(?:\d{1,2}[.)]|[-•*])\s*/;
/**
 * Top 3 Football Achievements as up to 3 items (each within 200), split on new lines or numbering ("1.", "1)", "-", "•"; "1." and "1)" also inside a line). Text that does not
 * split stays whole in row 1, cut to 200. `raw` holds the answer as GHL has it when anything was cut or left out, for the hint.
 */
export function splitAchievements(value: unknown): { items: string[]; raw: string[] } {
  const source = (Array.isArray(value) ? value.map(String).join("\n") : text(value)).replace(/\r\n?/g, "\n").trim();
  if (!source) return { items: [], raw: [] };
  const parts = source.split("\n").flatMap(line => line.split(/\s+(?=\d{1,2}[.)]\s)/)).map(part => part.replace(MARKER, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  const whole = source.replace(MARKER, "").replace(/\s+/g, " ").trim();
  const kept = parts.length > 1 ? parts.slice(0, 3) : [whole];
  const changed = parts.length > 3 || kept.some(item => item.length > CV_PREFILL_LIMITS.achievement);
  return { items: kept.map(item => item.slice(0, CV_PREFILL_LIMITS.achievement)), raw: changed ? [source.replace(/\s+/g, " ").slice(0, 2000)] : [] };
}
/** The About me notes: Playing Style, Strongest Quality and Role Played, in that order, each only when the contact has an answer (whitespace collapsed, within 600). */
export function applicationNotes(contact: GhlContact, fields: readonly GhlField[]): CvNote[] {
  const defs = fieldsFor(fields, ["playingStyle", "strongestQuality", "rolePlayed"] as const);
  return ([["Playing style", defs.playingStyle], ["Strongest quality", defs.strongestQuality], ["Role played", defs.rolePlayed]] as const)
    .map(([label, found]) => ({ label, text: oneLine(customValue(contact, found)).slice(0, 600) })).filter(note => note.text);
}
