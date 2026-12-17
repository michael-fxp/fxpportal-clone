import { intakeEditSpecs } from "./intake-fields";
import { PLAYING_LEVEL_FIELD_ID, customValue, customValues, matchFieldDefs, toList } from "./players";
import { levelTier, tierOk } from "./levels";
import type { FieldKey, GhlContact, GhlField } from "./players";
import { MAX_PASSPORTS, POSITION_HELP, normalizePassports, normalizePositions, passportsText, positionProblem } from "./field-lists";

/**
 * The Edit player modal (Player Detail, admin): which details can be edited, in which tab, their current values, how a change is checked and how it is written.
 * Pure: the server builds the form from the player's contact (the D1 copy or GHL live) and its field list, checks the changes again and writes them to GHL and the copy.
 * Every editable detail is a GHL contact field (standard or custom), so a save writes GHL like the approval does, then the copy, so the page shows it at once.
 */
export const EDIT_TABS = [
  { value: "profile", label: "Profile" },
  { value: "contact", label: "Contact" },
  { value: "assets", label: "Links" },
  { value: "intake", label: "GHL Details" },
] as const;
export type EditTab = typeof EDIT_TABS[number]["value"];
/**
 * Issue #277: `positions` and `passports` are picked from the fixed lists (lib/field-lists.ts); the value stays comma separated text (codes; country names).
 * Issue #635: `tier` is one of the 6 `LEVEL_TIERS`, picked from a dropdown with no empty option (a level is changed, never cleared).
 */
export type EditKind = "text" | "textarea" | "date" | "link" | "list" | "email" | "phone" | "positions" | "passports" | "tier";
type Standard = "firstName" | "lastName" | "email" | "phone" | "dateOfBirth";

/** One editable detail as the browser gets it. `key` is `std.<name>` for a standard contact field, `cf.<GHL field id>` for a custom one. */
export type EditField = { key: string; label: string; tab: EditTab; group: string; kind: EditKind; value: string; required?: boolean; help?: string };
/** The server's view of a field: how a change reaches GHL. `clear` lists other GHL fields a merged value is read from, emptied so the page shows what was saved. */
export type EditSpec = EditField & { write: { standard: Standard } | { id: string; dataType: string; clear: string[] } };
export type EditForm = { fields: EditField[] };

export const EDIT_TEXT_MAX = 255, EDIT_LONG_MAX = 5000, EDIT_LIST_MAX = 30;
const MULTI = new Set(["MULTIPLE_OPTIONS", "CHECKBOX"]);

/** A date as YYYY-MM-DD: GHL sends epoch milliseconds or ISO text. Anything else is returned as given (trimmed). */
export function isoDay(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value, text = String(raw ?? "").trim();
  if (!text) return "";
  const date = typeof raw === "number" || /^\d{10,}$/.test(text) ? new Date(Number(text)) : /^\d{4}-\d{2}-\d{2}/.test(text) ? new Date(`${text.slice(0, 10)}T00:00:00Z`) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : text;
}

/** A value as one line of text for the form; null for a value that is not text (an object, such as a file), which is not editable here. */
function shown(kind: EditKind, value: unknown): string | null {
  if (kind === "date") return isoDay(value);
  if (kind === "list" || kind === "positions" || kind === "passports") return toList(value).join(", ");
  if (Array.isArray(value)) return toList(value).join(", ");
  if (value !== null && typeof value === "object") return null;
  return String(value ?? "").trim();
}

const kindOf = (dataType: string | undefined, fallback: EditKind): EditKind =>
  dataType === "LARGE_TEXT" ? "textarea" : dataType === "DATE" ? "date" : MULTI.has(dataType ?? "") ? "list" : fallback;

/** Issue #277: the kinds picked from a multi-pick list. */
export const LIST_KINDS: ReadonlySet<EditKind> = new Set<EditKind>(["positions", "passports"]);
/** The kinds picked from a fixed list (issue #635: the tier too): an untouched value may be older free text, which is kept and only needs a fix once it is changed. */
export const PICKED_KINDS: ReadonlySet<EditKind> = new Set<EditKind>([...LIST_KINDS, "tier"]);
/** Intake fields (lib/intake-fields.ts) that hold positions or passports. */
const INTAKE_LIST_KINDS: Readonly<Record<string, EditKind>> = { "Primary Position": "positions", "Secondary Position": "positions", "Passports Held": "passports" };
/** Kinds kept whatever the GHL field type is. */
const FIXED_KINDS = new Set<EditKind>(["link", "date", "positions", "passports", "tier"]);

/** The GHL field a change goes to: the first that holds a value (the one the page shows), else the best match. */
const targetOf = (contact: GhlContact, defs: readonly GhlField[]) => defs.find(def => {
  const value = contact.customFields?.find(entry => entry.id === def.id)?.value;
  return Array.isArray(value) ? value.length : String(value ?? "").trim();
}) ?? defs[0];

/**
 * The player details the page shows (Player Information, Assets and contact), by FIELD_LABELS key, in modal order. Issue #140: partners are not here; they live in
 * D1 and are edited with the Edit partners dialog, so the modal never writes GHL's Partner Access.
 */
const PROFILE: { key: FieldKey; label: string; tab: EditTab; group: string; kind: EditKind; merge?: boolean; help?: string }[] = [
  { key: "primaryPosition", label: "Primary Position", tab: "profile", group: "Football", kind: "positions", help: POSITION_HELP },
  { key: "secondaryPosition", label: "Secondary Position", tab: "profile", group: "Football", kind: "positions", help: POSITION_HELP },
  { key: "currentClub", label: "Current Club", tab: "profile", group: "Football", kind: "text" },
  { key: "passportCountry", label: "Passport Countries", tab: "profile", group: "Eligibility and markets", kind: "passports", help: "Sets the passport region (EU or Non-EU) shown in the header." },
  { key: "preferredCountries", label: "Target Markets", tab: "profile", group: "Eligibility and markets", kind: "list", merge: true },
  { key: "cvUrl", label: "CV Link", tab: "assets", group: "Player assets", kind: "link", help: "An approved CV in the portal is shown before this link." },
  { key: "videoUrl", label: "Highlight Video", tab: "assets", group: "Player assets", kind: "link" },
  { key: "tmUrl", label: "Transfermarkt", tab: "assets", group: "Player assets", kind: "link" },
];

/**
 * Issue #635: the Application Playing Level is the player's level for opportunity matching (it comes before the plan's). It is a tier dropdown on the Profile tab, and the
 * Players list's Set level… saves through the same key.
 */
export const LEVEL_EDIT_KEY = `cf.${PLAYING_LEVEL_FIELD_ID}`;
const LEVEL_HELP = "The level opportunity matching uses. It comes before the level on the player's plan.";

/** Every editable detail of one player, with its current value. A detail with no GHL field on the location is left out (there is nowhere to save it). */
export function editSpecs(contact: GhlContact, fields: readonly GhlField[]): EditSpec[] {
  const defs = matchFieldDefs(fields), byId = new Map(fields.map(field => [field.id, field])), used = new Set<string>(), out: EditSpec[] = [];
  const std = (standard: Standard, label: string, tab: EditTab, group: string, kind: EditKind, extra: Partial<EditField> = {}) =>
    out.push({ key: `std.${standard}`, label, tab, group, kind, value: shown(kind, (contact as Record<string, unknown>)[standard]) ?? "", write: { standard }, ...extra });
  const custom = (found: readonly GhlField[], label: string, tab: EditTab, group: string, fallback: EditKind, merge = false, help?: string) => {
    const known = found.filter(def => byId.has(def.id)), target = merge ? known[0] : targetOf(contact, known);
    if (!target || used.has(target.id)) return;
    const dataType = byId.get(target.id)?.dataType ?? target.dataType ?? "", kind = FIXED_KINDS.has(fallback) ? fallback : kindOf(dataType, fallback);
    const raw = merge ? customValues(contact, known) : customValue(contact, [target]), value = shown(kind, raw);
    if (value === null) return;
    used.add(target.id);
    const clear = merge ? known.slice(1).map(def => def.id).filter(id => id !== target.id) : [];
    for (const id of clear) used.add(id);
    out.push({ key: `cf.${target.id}`, label, tab, group, kind, value, ...(help ? { help } : {}), write: { id: target.id, dataType, clear } });
  };
  std("firstName", "First Name", "profile", "Identity", "text", { required: true });
  std("lastName", "Last Name", "profile", "Identity", "text");
  std("dateOfBirth", "Date of Birth", "profile", "Identity", "date");
  for (const entry of PROFILE.filter(entry => entry.tab === "profile")) custom(defs[entry.key], entry.label, entry.tab, entry.group, entry.kind, entry.merge, entry.help);
  custom([{ id: PLAYING_LEVEL_FIELD_ID, name: "Application Playing Level" }], "Application Playing Level", "profile", "Football", "tier", false, LEVEL_HELP);
  std("email", "Email", "contact", "Contact details", "email", { help: "The player signs in with this email. Their Player Portal only opens their record while both match." });
  std("phone", "Phone", "contact", "Contact details", "phone");
  for (const entry of PROFILE.filter(entry => entry.tab === "assets")) custom(defs[entry.key], entry.label, entry.tab, entry.group, entry.kind, entry.merge, entry.help);
  for (const spec of intakeEditSpecs(fields)) {
    const social = spec.label === "Instagram Handle";
    // Issue #277: the intake's own position and passport fields (when they are other GHL fields than the profile's) are picked from the lists too.
    const listKind: EditKind | null = INTAKE_LIST_KINDS[spec.label] ?? null;
    custom(spec.defs, spec.label, social ? "contact" : "intake", social ? "Social media" : `${spec.collection} · ${spec.group}`, listKind ?? (spec.kind === "link" ? "link" : spec.kind === "date" ? "date" : spec.kind === "list" ? "list" : "text"), spec.merge);
  }
  return out;
}

/** The form for the browser: the specs without their write instructions. */
export const editForm = (specs: readonly EditSpec[]): EditForm => ({ fields: specs.map(spec => { const field: EditField & { write?: unknown } = { ...spec }; delete field.write; return field; }) });

/** A value as the server stores it: trimmed, and a list as "a, b" without empty or repeated items. */
export function normalizeEdit(kind: EditKind, value: string): string {
  const text = value.trim();
  // Issue #277: list answers read through the lists (codes; country names). A value with an answer that does not map is kept as it is, so an untouched field is unchanged.
  if (kind === "positions") { const read = normalizePositions(text); return read.unknown.length ? [...new Set(toList(text))].join(", ") : read.codes.join(", "); }
  if (kind === "passports") { const read = normalizePassports(text); return read.unknown.length ? [...new Set(toList(text))].join(", ") : passportsText(read.codes); }
  if (kind === "list") return [...new Set(toList(text))].join(", ");
  // Issue #635: a tier in any case or spacing is written as the tier, so it reads back as the same tier.
  if (kind === "tier") return levelTier(text) ?? text.replace(/\s+/g, " ");
  return kind === "textarea" ? text.replace(/\r\n/g, "\n") : text.replace(/\s+/g, " ");
}

/** Why a value cannot be saved, or "" when it can. `today` is YYYY-MM-DD (UTC). */
export function editProblem(field: Pick<EditField, "kind" | "label" | "required">, value: string, today = new Date().toISOString().slice(0, 10)): string {
  if (field.kind === "tier") return tierOk(value) ? "" : "Pick a level from the list.";
  if (!value) return field.required ? `${field.label} is required.` : "";
  const max = field.kind === "textarea" ? EDIT_LONG_MAX : field.kind === "link" ? 2000 : field.kind === "list" ? 2000 : EDIT_TEXT_MAX;
  if (value.length > max) return `${field.label} can be at most ${max} characters.`;
  if (field.kind === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return "Enter an email address such as name@example.com.";
  if (field.kind === "phone" && (!/^\+?[\d\s().-]+$/.test(value) || value.replace(/\D/g, "").length < 6 || value.replace(/\D/g, "").length > 15)) return "Enter a phone number with the country code, such as +44 7700 900123.";
  if (field.kind === "date") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) return "Pick a full date.";
    if (field.label === "Date of Birth" && (value > today || value < "1900-01-01")) return "Enter a date of birth in the past.";
  }
  if (field.kind === "link") { try { const url = new URL(value); if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(); } catch { return "Enter a full link starting with https://."; } }
  if (field.kind === "positions") {
    const read = normalizePositions(value);
    if (read.unknown.length) return `Pick the positions from the list (not on it: ${read.unknown.join(", ")}).`;
  }
  if (field.kind === "passports") {
    const read = normalizePassports(value);
    if (read.unknown.length) return `Pick the passports from the country list (not on it: ${read.unknown.join(", ")}).`;
    if (read.codes.length > MAX_PASSPORTS) return `Pick up to ${MAX_PASSPORTS} passports.`;
  }
  if (field.kind === "list") { const items = toList(value); if (items.length > EDIT_LIST_MAX) return `${field.label} can have at most ${EDIT_LIST_MAX} entries.`; if (items.some(item => item.length > 100)) return "Each entry can be at most 100 characters."; }
  return "";
}

/**
 * Issue #360: the player's positions fields (Primary Position, then Secondary Position) read as one set, the first code primary, and the set's rule problem keyed to the first
 * positions field; null when the set can be saved. A saved set that breaks a rule loads unchanged, and every save is refused until it is fixed.
 */
export function editPositionsProblem(fields: readonly Pick<EditField, "key" | "kind">[], valueOf: (key: string) => string): { key: string; problem: string } | null {
  const own = fields.filter(field => field.kind === "positions");
  const problem = positionProblem([...new Set(own.flatMap(field => normalizePositions(valueOf(field.key)).codes))]);
  return own.length && problem ? { key: own[0].key, problem } : null;
}

export type CheckedEdit = { ok: true; changed: { spec: EditSpec; value: string }[] } | { ok: false; errors: Record<string, string>; error: string };

/**
 * Checks a save against the current form: every key must be a field of the form (else 400), each value valid; only values that differ from the current one count.
 * At least one change is needed.
 */
export function checkEdit(specs: readonly EditSpec[], changes: unknown, today?: string): CheckedEdit {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return { ok: false, errors: {}, error: "Send the changes to save." };
  const byKey = new Map(specs.map(spec => [spec.key, spec])), errors: Record<string, string> = {}, changed: { spec: EditSpec; value: string }[] = [];
  for (const [key, raw] of Object.entries(changes as Record<string, unknown>)) {
    const spec = byKey.get(key);
    if (!spec) return { ok: false, errors: {}, error: "One of the details cannot be edited here. Reload the page and try again." };
    if (typeof raw !== "string") { errors[key] = `${spec.label} must be text.`; continue; }
    const value = normalizeEdit(spec.kind, raw);
    // Issue #277: an untouched list field may hold older free text; only a change has to come from the list.
    if (PICKED_KINDS.has(spec.kind) && value === normalizeEdit(spec.kind, spec.value)) continue;
    const problem = editProblem(spec, value, today);
    if (problem) { errors[key] = problem; continue; }
    if (value !== normalizeEdit(spec.kind, spec.value)) changed.push({ spec, value });
  }
  const sent = new Map(changed.map(({ spec, value }) => [spec.key, value]));
  const positions = editPositionsProblem(specs, key => sent.get(key) ?? byKey.get(key)?.value ?? "");
  if (positions) errors[positions.key] ??= positions.problem;
  if (Object.keys(errors).length) return { ok: false, errors, error: "Some details need a fix before they can be saved." };
  if (!changed.length) return { ok: false, errors: {}, error: "Nothing has changed." };
  return { ok: true, changed };
}

/**
 * Issue #277: picked position codes as GHL holds them: a code the field already had keeps GHL's own option text ("CB (3/4)"), so a multiple-option field still matches its
 * option; a new code is written as the code.
 */
export function positionsForGhl(codes: readonly string[], current: string): string[] {
  const before = toList(current);
  return codes.map(code => before.find(item => normalizePositions(item).codes[0] === code && !normalizePositions(item).unknown.length) ?? code);
}

/** A custom value in GHL's input shape: a list for multiple-choice fields, else text. */
const encoded = (spec: EditSpec, value: string): string | string[] => {
  const items = spec.kind === "positions" ? positionsForGhl(toList(value), spec.value) : toList(value);
  return "id" in spec.write && MULTI.has(spec.write.dataType) ? items : spec.kind === "positions" ? items.join(", ") : value;
};

export type GhlContactUpdate = { firstName?: string; lastName?: string; email?: string; phone?: string; dateOfBirth?: string | null; customFields?: { id: string; field_value: string | string[] }[] };

/** The GHL update (only the changed fields) and the contact as it reads after it, for the D1 copy. */
export function applyEdit(contact: GhlContact, changed: readonly { spec: EditSpec; value: string }[]): { update: GhlContactUpdate; contact: GhlContact } {
  const update: GhlContactUpdate = {}, next: GhlContact & Record<string, unknown> = { ...contact, customFields: [...(contact.customFields ?? [])] };
  const setCustom = (id: string, value: string | string[]) => {
    (update.customFields ??= []).push({ id, field_value: value });
    const at = next.customFields!.findIndex(entry => entry.id === id);
    if (at >= 0) next.customFields![at] = { ...next.customFields![at], value }; else next.customFields!.push({ id, value });
  };
  for (const { spec, value } of changed) {
    if ("standard" in spec.write) {
      const name = spec.write.standard;
      if (name === "dateOfBirth") { update.dateOfBirth = value || null; next.dateOfBirth = value || null; }
      else { update[name] = value; next[name] = value; }
      // GHL builds the full name from the first and last names; the copy's old one would hide the edit.
      if (name === "firstName" || name === "lastName") delete next.contactName;
    } else {
      setCustom(spec.write.id, encoded(spec, value));
      for (const id of spec.write.clear) setCustom(id, MULTI.has(spec.write.dataType) ? [] : "");
    }
  }
  return { update, contact: next };
}

/** The labels of the changed details, in form order, for the activity entry. */
export const changedLabels = (changed: readonly { spec: EditSpec }[]) => [...new Set(changed.map(entry => entry.spec.label))];

/** Labels used by tests and the UI. */
export const EDITABLE_PROFILE_LABELS = ["First Name", "Last Name", "Date of Birth", ...PROFILE.map(entry => entry.label)];
