import { intakeEditSpecs } from "./intake-fields";
import { PLAYING_LEVEL_FIELD_ID, customValue, customValues, matchFieldDefs, toList } from "./players";
import { RANGE_ORDER_PROBLEM, levelRange, levelTier, rangeLabel, tierChoiceOk } from "./levels";
import type { LevelRange, LevelTier } from "./levels";
import type { FieldKey, GhlContact, GhlField } from "./players";
import { MAX_PASSPORTS, normalizePassports, normalizePositions, passportsText, positionProblem } from "./field-lists";
import { PLAYER_PARTNERS_MAX } from "./partners";
import type { PartnerRef } from "./partners";
import { DETAIL_TABS } from "./player-detail";
import { PLAYER_SECTIONS } from "./player-sections";
import type { EditOf } from "./player-sections";

/**
 * The Edit player modal (Player Detail, admin): which details can be edited, in which tab, their current values, how a change is checked and how it is written.
 * Pure: the server builds the form from the player's contact (the D1 copy or GHL live) and its field list, checks the changes again and writes them to GHL and the copy.
 * Every editable detail is a GHL contact field (standard or custom), so a save writes GHL like the approval does, then the copy, so the page shows it at once.
 */
/** Issue #659 (option A): the modal's tabs are the page's tabs that the registry has a section for, with the page's names and order (`DETAIL_TABS`). */
export type EditTab = typeof PLAYER_SECTIONS[number]["tab"];
export const EDIT_TABS = DETAIL_TABS.filter((tab): tab is Extract<typeof DETAIL_TABS[number], { value: EditTab }> => PLAYER_SECTIONS.some(section => section.tab === tab.value));
/** Issue #659: the modal opens on the page tab being viewed when that tab is in the modal, else on its first tab. */
export const editTabFor = (tab: string): EditTab => EDIT_TABS.find(entry => entry.value === tab)?.value ?? "overview";
/** The tab that shows the guardian, read only (the player manages it in Settings): where the page shows it (Player Information). */
export const GUARDIAN_TAB: EditTab = "overview";

/**
 * Issue #277: `positions` and `passports` are picked from the fixed lists (lib/field-lists.ts); the value stays comma separated text (codes; country names).
 * Issue #635: `tier` is one of the 7 `LEVEL_TIERS`, picked from a dropdown with no empty option (a level is changed, never cleared).
 * Issue #659: `partners` is the player's partner ids (comma separated, D1 only, saved with PUT /api/players/<id>/partners, never GHL): it is the one kind that is not a GHL contact field.
 */
export type EditKind = "text" | "textarea" | "date" | "link" | "list" | "email" | "phone" | "positions" | "passports" | "tier" | "partners" | "levelRange";
type Standard = "firstName" | "lastName" | "email" | "phone" | "dateOfBirth";

/** One editable detail as the browser gets it. `key` is `std.<name>` for a standard contact field, `cf.<GHL field id>` for a custom one. */
export type EditField = { key: string; label: string; tab: EditTab; group: string; kind: EditKind; value: string; required?: boolean; help?: string; /** `partners` only: the name of each partner id in `value`, so the modal can list them before the partner list has loaded. */ names?: Record<string, string> };
/**
 * The server's view of a field: how a change reaches GHL. `clear` lists other GHL fields a merged value is read from, emptied so the page shows what was saved.
 * `registry` is the registry key (`FIELD_LABELS`, for example `cvUrl`) of a field the registry names that way, so code that needs one particular field finds it by that and not by its label.
 */
export type EditSpec = EditField & { write: { standard: Standard } | { id: string; dataType: string; clear: string[]; registry?: FieldKey } };
export type EditForm = { fields: EditField[] };

/** Issue #659: the key of the partners field in the form (it is never sent to the contact save; the modal PUTs it to /api/players/<id>/partners). */
export const PARTNERS_EDIT_KEY = "partners";
/** The partners field of the form: the player's partner ids from D1, with their names. It sits in the Opportunities tab under Partner access, as on the page. */
const partnersField = (partners: readonly PartnerRef[]): EditField => ({
  key: PARTNERS_EDIT_KEY, label: "Partners", tab: "opportunities", group: "Partner access", kind: "partners", value: partners.map(partner => partner.id).sort().join(","),
  names: Object.fromEntries(partners.map(partner => [partner.id, partner.name])),
  help: `Choose up to ${PLAYER_PARTNERS_MAX} partners. Archived partners cannot be added. Partners are saved in the portal only, never in GHL.`,
});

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
export const PICKED_KINDS: ReadonlySet<EditKind> = new Set<EditKind>([...LIST_KINDS, "tier", "levelRange"]);
/** Intake fields (lib/intake-fields.ts) that hold positions or passports. */
const INTAKE_LIST_KINDS: Readonly<Record<string, EditKind>> = { "Primary Position": "positions", "Secondary Position": "positions", "Passports Held": "passports" };
/** Kinds kept whatever the GHL field type is. */
const FIXED_KINDS = new Set<EditKind>(["link", "date", "positions", "passports", "tier"]);

/** The GHL field a change goes to: the first that holds a value (the one the page shows), else the best match. */
const targetOf = (contact: GhlContact, defs: readonly GhlField[]) => defs.find(def => {
  const value = contact.customFields?.find(entry => entry.id === def.id)?.value;
  return Array.isArray(value) ? value.length : String(value ?? "").trim();
}) ?? defs[0];

export const LEVEL_EDIT_KEY = `cf.${PLAYING_LEVEL_FIELD_ID}`;

/** Every editable detail of one player, with its current value. A detail with no GHL field on the location is left out (there is nowhere to save it). */
export function editSpecs(contact: GhlContact, fields: readonly GhlField[]): EditSpec[] {
  const defs = matchFieldDefs(fields), byId = new Map(fields.map(field => [field.id, field])), used = new Set<string>(), out: EditSpec[] = [];
  const std = (standard: Standard, label: string, tab: EditTab, group: string, kind: EditKind, extra: Partial<EditField> = {}) =>
    out.push({ key: `std.${standard}`, label, tab, group, kind, value: shown(kind, (contact as Record<string, unknown>)[standard]) ?? "", write: { standard }, ...extra });
  const custom = (found: readonly GhlField[], label: string, tab: EditTab, group: string, fallback: EditKind, merge = false, help?: string, registry?: FieldKey) => {
    const known = found.filter(def => byId.has(def.id)), target = merge ? known[0] : targetOf(contact, known);
    if (!target || used.has(target.id)) return;
    const dataType = byId.get(target.id)?.dataType ?? target.dataType ?? "", kind = FIXED_KINDS.has(fallback) ? fallback : kindOf(dataType, fallback);
    const raw = merge ? customValues(contact, known) : customValue(contact, [target]), value = shown(kind, raw);
    if (value === null) return;
    used.add(target.id);
    const clear = merge ? known.slice(1).map(def => def.id).filter(id => id !== target.id) : [];
    for (const id of clear) used.add(id);
    out.push({ key: `cf.${target.id}`, label, tab, group, kind, value, ...(help ? { help } : {}), write: { id: target.id, dataType, clear, ...(registry ? { registry } : {}) } });
  };
  // Issue #659: the registry's editable fields, in the page's tab and row order.
  for (const section of PLAYER_SECTIONS) for (const row of section.rows) for (const edit of row.edit ?? []) {
    const { as, label, kind, merge, required, help }: EditOf = edit;
    if ("partners" in as) continue;
    if ("std" in as) std(as.std, label, section.tab, section.group, kind, { ...(required ? { required } : {}), ...(help ? { help } : {}) });
    else custom("key" in as ? defs[as.key] : [{ id: as.id, name: label }], label, section.tab, section.group, kind, merge, help, "key" in as ? as.key : undefined);
  }
  for (const spec of intakeEditSpecs(fields)) {
    // Issue #277: the intake's own position and passport fields (when they are other GHL fields than the profile's) are picked from the lists too.
    const listKind: EditKind | null = INTAKE_LIST_KINDS[spec.label] ?? null;
    custom(spec.defs, spec.label, "ghl", `${spec.collection} · ${spec.group}`, listKind ?? (spec.kind === "link" ? "link" : spec.kind === "date" ? "date" : spec.kind === "list" ? "list" : "text"), spec.merge);
  }
  return out;
}

/**
 * Issue #844: the key of the level in the form. The browser gets the Application Playing Level as a range ("From to To", or one name), saved with PUT /api/players/<id>/level
 * and never with the contact save: GHL takes only the upper end.
 */
export const LEVEL_RANGE_EDIT_KEY = "levelRange";
/** The level field of the form: the tier field with the admin's range (`range`) as its value; the GHL text as it is when it names no tier. */
const levelRangeField = (field: EditField, range: LevelRange | null): EditField => ({ ...field, key: LEVEL_RANGE_EDIT_KEY, kind: "levelRange", value: range ? rangeLabel(range) : field.value });

/**
 * The form for the browser: the specs without their write instructions, the level as a range (issue #844, `range` is the admin's), then (issue #659) the player's partners when
 * the caller has read them from D1.
 */
export const editForm = (specs: readonly EditSpec[], partners?: readonly PartnerRef[], range: LevelRange | null = null): EditForm => ({
  fields: [...specs.map(spec => {
    const field: EditField & { write?: unknown } = { ...spec };
    delete field.write;
    return field.key === LEVEL_EDIT_KEY ? levelRangeField(field, range) : field;
  }), ...(partners ? [partnersField(partners)] : [])],
});

/** Issue #844: the two ends a level field's value names ("From to To", or one name for both), each null when it names no tier. */
export function rangeEnds(value: string): { from: LevelTier | null; to: LevelTier | null } {
  const sides = value.split(" to ");
  return sides.length === 2 ? { from: levelTier(sides[0]), to: levelTier(sides[1]) } : { from: levelTier(value), to: levelTier(value) };
}
/** The value a pick of two ends gives the level field: one name when they are the same tier. */
export const rangeValue = (from: string, to: string): string => (from && from === to ? from : `${from} to ${to}`);

/** A value as the server stores it: trimmed, and a list as "a, b" without empty or repeated items. */
export function normalizeEdit(kind: EditKind, value: string): string {
  const text = value.trim();
  // Issue #277: list answers read through the lists (codes; country names). A value with an answer that does not map is kept as it is, so an untouched field is unchanged.
  if (kind === "positions") { const read = normalizePositions(text); return read.unknown.length ? [...new Set(toList(text))].join(", ") : read.codes.join(", "); }
  if (kind === "passports") { const read = normalizePassports(text); return read.unknown.length ? [...new Set(toList(text))].join(", ") : passportsText(read.codes); }
  if (kind === "list") return [...new Set(toList(text))].join(", ");
  // Issue #659: partner ids in one order, so the same set is never a change.
  if (kind === "partners") return [...new Set(toList(text))].sort().join(",");
  // Issue #635: a tier in any case or spacing is written as the tier, so it reads back as the same tier.
  if (kind === "tier") return levelTier(text) ?? text.replace(/\s+/g, " ");
  // Issue #844: a range by its label, a single level as one name.
  if (kind === "levelRange") { const { from, to } = rangeEnds(text.replace(/\s+/g, " ")), range = levelRange(from, to); return range ? rangeLabel(range) : text.replace(/\s+/g, " "); }
  return kind === "textarea" ? text.replace(/\r\n/g, "\n") : text.replace(/\s+/g, " ");
}

/** Why a value cannot be saved, or "" when it can. `today` is YYYY-MM-DD (UTC). */
export function editProblem(field: Pick<EditField, "kind" | "label" | "required"> & { value?: string }, value: string, today = new Date().toISOString().slice(0, 10)): string {
  if (field.kind === "tier") return tierChoiceOk(value) ? "" : "Pick a level from the list.";
  // Issue #844: both ends from the list (College or academy only where the saved range has it), From at or below To.
  if (field.kind === "levelRange") {
    const { from, to } = rangeEnds(value), saved = rangeEnds(field.value ?? ""), kept = (end: LevelTier | null) => !!end && tierChoiceOk(end, end === saved.from || end === saved.to ? end : null);
    return !kept(from) || !kept(to) ? "Pick a From and a To level from the list." : levelRange(from, to) ? "" : RANGE_ORDER_PROBLEM;
  }
  if (field.kind === "partners") return toList(value).length > PLAYER_PARTNERS_MAX ? `A player can have at most ${PLAYER_PARTNERS_MAX} partners.` : "";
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

/** The refusal of a save that changes nothing. The server turns it into the `nothing_changed` code of its `EditError`, which the CV link switch reads as "already saved". */
export const NOTHING_CHANGED = "Nothing has changed.";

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
  if (!changed.length) return { ok: false, errors: {}, error: NOTHING_CHANGED };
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
