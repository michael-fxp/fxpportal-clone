import type { GhlContact, GhlField } from "./players";

/**
 * The D1 copy of a player's GHL contact (plan 0084), pure: no I/O. `player_contacts.contact_json` holds the contact as GHL returns it, every standard field,
 * with `customFields: [{ id, value }]` replaced by `custom: { "<field key>": value }` (for example "contact.cv_link"), so a value stays readable by key whatever
 * GHL's ids are. A custom field id that the field list does not know is kept under its id. `searchAfter` (an artefact of the contact search) is never stored.
 */
export type ContactCopy = { id: string; custom: Record<string, unknown> } & Record<string, unknown>;

/** Standard fields that change without a profile change; the import preview ignores them when it compares copies (decision 8). */
export const VOLATILE_FIELDS = ["dateUpdated", "lastActivity", "followers"] as const;

/** A field's key in the copy: its GHL key, or its id when GHL gave none. */
const keyOf = (field: GhlField) => field.fieldKey || field.id;

/** GHL contact to the stored copy: custom fields re-keyed by field key, unknown ids kept, `searchAfter` dropped. */
export function toCopy(contact: GhlContact, fields: readonly GhlField[]): ContactCopy {
  const { customFields, ...rest } = contact as GhlContact & Record<string, unknown>;
  delete rest.searchAfter;
  const keys = new Map(fields.map(field => [field.id, keyOf(field)]));
  const custom: Record<string, unknown> = {};
  for (const entry of customFields ?? []) if (entry?.id) custom[keys.get(entry.id) ?? entry.id] = entry.value;
  return { ...rest, id: contact.id, custom };
}

/** The stored copy back to GHL's read shape (`customFields: [{ id, value }]`), so `matchFieldDefs`, `mapPlayer` and `mapPlayerDetail` run unchanged (decision 9). */
export function fromCopy(copy: ContactCopy, fields: readonly GhlField[]): GhlContact {
  const { custom, ...rest } = copy;
  const ids = new Map(fields.map(field => [keyOf(field), field.id]));
  return { ...rest, id: copy.id, customFields: Object.entries(custom ?? {}).map(([key, value]) => ({ id: ids.get(key) ?? key, value })) } as GhlContact;
}

/** The stored text as a copy, or null when there is none: the column default '{}', an empty or broken value, or no contact id. */
export function parseCopy(json: string | null | undefined): ContactCopy | null {
  if (!json) return null;
  try {
    const value = JSON.parse(json) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const copy = value as Partial<ContactCopy>;
    if (typeof copy.id !== "string" || !copy.id) return null;
    return { ...copy, custom: copy.custom && typeof copy.custom === "object" && !Array.isArray(copy.custom) ? copy.custom : {} } as ContactCopy;
  } catch { return null; }
}

/** JSON with object keys sorted at every level, so two copies compare equal whatever order GHL sent the keys in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().filter(key => (value as Record<string, unknown>)[key] !== undefined).map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  return JSON.stringify(value ?? null);
}

/** Equal copies, ignoring `dateUpdated`, `lastActivity` and `followers` (decision 8). A missing copy never equals a present one. */
export function sameCopy(a: ContactCopy | null, b: ContactCopy | null): boolean {
  if (!a || !b) return a === b;
  const strip = (copy: ContactCopy) => { const rest: Record<string, unknown> = { ...copy }; for (const key of VOLATILE_FIELDS) delete rest[key]; return rest; };
  return canonical(strip(a)) === canonical(strip(b));
}

/** A `ghl_fields` row as D1 returns it, and back to GHL's field shape. */
export type GhlFieldRow = { id: string; field_key: string; name: string; data_type: string };
export const fieldOfRow = (row: GhlFieldRow): GhlField => ({ id: row.id, fieldKey: row.field_key, name: row.name, dataType: row.data_type });

/**
 * Items split into chunks whose JSON stays under `limit` bytes (D1 takes at most 2 MB in one bound value, plan 0084 Risks). By bytes, not by count: one contact's
 * notes can be large. An item that alone passes the limit is returned in `tooLarge` and never written.
 */
export function chunkByBytes<T>(items: readonly T[], limit: number): { chunks: T[][]; tooLarge: T[] } {
  const encoder = new TextEncoder(), chunks: T[][] = [], tooLarge: T[] = [];
  let current: T[] = [], size = 2;
  for (const item of items) {
    const bytes = encoder.encode(JSON.stringify(item)).length + 1;
    if (bytes + 2 > limit) { tooLarge.push(item); continue; }
    if (current.length && size + bytes > limit) { chunks.push(current); current = []; size = 2; }
    current.push(item); size += bytes;
  }
  if (current.length) chunks.push(current);
  return { chunks, tooLarge };
}
