import { prefillPositions } from "./field-lists";
import { levelTier } from "./levels";
import type { LevelRange } from "./levels";
import type { PlayerSnapshot } from "./player-import";
import { PLAYING_LEVEL_FIELD_ID, levelFields, levelLabel, mapPlayer, playerRange, shownPositions, toList } from "./players";
import type { FieldDefs, GhlContact, GhlField, Player } from "./players";

/**
 * Issue #876: the level and positions of a player, the two things GHL still changes after the seed. D1 holds them twice (`list_json`, `contact_json`), so there is one rule to write
 * them (`mergeGhl`) and one to read them (`levelPositionsOf` for the snapshot, `asPlayersShow` for the contact copy). Pure: `server/ghl-copy.ts` reads and writes D1.
 */
export type LevelPositions = Pick<Player, "level" | "levelFrom" | "positions" | "primaryPositions" | "secondaryPositions" | "listedPositions">;
const KEYS = ["level", "levelFrom", "positions", "primaryPositions", "secondaryPositions", "listedPositions"] as const satisfies readonly (keyof LevelPositions)[];

const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
const tier = (value: unknown) => (typeof value === "string" ? levelTier(value) : null) ?? undefined;
const codesOf = (value: unknown) => prefillPositions(value).codes;
const namesPosition = (value: unknown) => codesOf(value).length > 0;

/** The level and positions of a stored snapshot, whatever its age or shape. Of `Position/s` only the positions on the list count, never its other text. */
export function levelPositionsOf(snapshot: Partial<Record<keyof LevelPositions, unknown>>): LevelPositions {
  const listed = codesOf(list(snapshot.listedPositions));
  return {
    // Issue #844: the lower end of a GHL text range is kept only while it reads as a range with the level.
    ...levelFields(playerRange({ level: tier(snapshot.level) ?? "", levelFrom: tier(snapshot.levelFrom) })), positions: list(snapshot.positions),
    // Issue #153 PR B: an older snapshot has no split.
    ...(Array.isArray(snapshot.primaryPositions) && Array.isArray(snapshot.secondaryPositions) ? { primaryPositions: list(snapshot.primaryPositions), secondaryPositions: list(snapshot.secondaryPositions) } : {}),
    ...(listed.length ? { listedPositions: listed } : {}),
  };
}

/** `target` (a snapshot or a player) with this level and these positions. */
export function withLevelPositions<T extends object>(target: T, next: LevelPositions): T & LevelPositions {
  const rest = { ...target } as Record<string, unknown>;
  for (const key of KEYS) delete rest[key];
  return { ...rest, ...next } as T & LevelPositions;
}

/** Every key of a level and positions, null for one that is absent: what to set and what to remove in a stored snapshot. */
export const levelPositionKeys = (next: LevelPositions): Record<string, unknown> => Object.fromEntries(KEYS.map(key => [key, next[key] ?? null]));

/** The GHL fields the level and the positions are read from, by id. */
const levelFieldsOf = (defs: FieldDefs) => [PLAYING_LEVEL_FIELD_ID, ...defs.levelText.map(field => field.id)];
const positionFieldsOf = (defs: FieldDefs) => [...defs.primaryPosition, ...defs.secondaryPosition, ...defs.positions].map(field => field.id);
export const levelPositionFields = (defs: FieldDefs) => [...new Set([...levelFieldsOf(defs), ...positionFieldsOf(defs)])];

/** The contact's custom field values by field id. */
export const valuesOf = (contact: GhlContact) => new Map<string, unknown>((contact.customFields ?? []).flatMap(field => (field.id ? [[field.id, field.value] as const] : [])));
const withValues = (contact: GhlContact, values: ReadonlyMap<string, unknown>) => ({ ...contact, customFields: [...values].map(([id, value]) => ({ id, value })) }) as GhlContact;

/** The contact with its level and position fields set so that they read as `next`; a field that already does is left as it was typed. */
function withFields(contact: GhlContact, next: LevelPositions, defs: FieldDefs): GhlContact {
  const values = valuesOf(contact), now = levelPositionsOf(mapPlayer(contact, defs));
  if (levelLabel(now) !== levelLabel(next)) values.set(PLAYING_LEVEL_FIELD_ID, levelLabel(next));
  const partsOf = (from: LevelPositions) => [from.primaryPositions ?? from.positions, from.secondaryPositions ?? [], from.listedPositions ?? []].map(String);
  if (next.primaryPositions || String(shownPositions(now)) !== String(shownPositions(next))) {
    const have = partsOf(now), fields: readonly (readonly GhlField[])[] = [defs.primaryPosition, defs.secondaryPosition, defs.positions];
    partsOf(next).forEach((part, index) => {
      if (part !== have[index]) fields[index].forEach((field, at) => { if (at === 0 && part) values.set(field.id, part); else values.delete(field.id); });
    });
  }
  return withValues(contact, values);
}

/**
 * A contact as the Players list shows its level and positions: what the snapshot has comes first, and the contact's own value stands only for what the snapshot has not. Player
 * Detail, Edit player and every save read the contact through this, so none can show or write back another level or position than Players and matching use. `shown` holds them even
 * when GHL's field list has no field for one of them.
 */
export function asPlayersShow(contact: GhlContact, snapshot: Partial<PlayerSnapshot>, defs: FieldDefs): { contact: GhlContact; shown: LevelPositions } {
  const own = levelPositionsOf(mapPlayer(contact, defs)), stored = levelPositionsOf(snapshot);
  const shown = joined(stored.level ? stored : own, shownPositions(stored).length ? stored : own);
  return { contact: withFields(contact, shown, defs), shown };
}
/** A save's level and positions: `after` where the save changed the contact's own (`before` to `after`), else what the player was `shown` with. */
export function unchangedFrom(shown: LevelPositions, before: LevelPositions, after: LevelPositions): LevelPositions {
  const level = levelLabel(before) === levelLabel(after), partsOf = (from: LevelPositions) => JSON.stringify([from.positions, from.primaryPositions, from.secondaryPositions, from.listedPositions]);
  return joined(level ? shown : after, partsOf(before) === partsOf(after) ? shown : after);
}
/** The level of one with the positions of the other. */
function joined(level: LevelPositions, positions: LevelPositions): LevelPositions {
  const next = { ...positions };
  delete next.levelFrom;
  return { ...next, ...levelFields(playerRange(level)) };
}

/** What D1 holds when a GHL read arrives. `fields`: the contact copy's values of `levelPositionFields`, by field id. `newFlow`: `newFlowContactSql`. */
export type HeldProfile = { newFlow: boolean; range: LevelRange | null; snapshot: Partial<PlayerSnapshot>; fields: ReadonlyMap<string, unknown> };

const filled = (value: unknown) => toList(value).length > 0;
/** GHL's value or the one held: the first that names something, GHL's first; else the first that is not blank. */
const better = (ghl: unknown, held: unknown, names: (value: unknown) => boolean) => [names, filled].map(test => [ghl, held].find(test)).find(value => value !== undefined) ?? ghl;

/**
 * Issue #876 (owner decisions, 29 Dec 2026): THE rule for what a GHL read does to a player's level and positions. Answers the contact and the matching snapshot values, so both copies
 * are written from one result.
 * - The level is the one GHL maps to, from its fields in their order. Only when GHL maps to none does the saved level stay, with its fields.
 * - Each position field counts on its own. One that is absent, blank or a list of blanks, or that names no position, keeps what D1 has.
 * - Of `Position/s` only positions on the list count.
 * - A level range set in the portal is the level, whatever GHL has and whichever field it is in.
 * - A new-flow player's level and positions are GHL's as they are, as before #876 (blank included): their plan stands behind them. Only the range rule is the same.
 */
export function mergeGhl(ghl: GhlContact, held: HeldProfile, defs: FieldDefs): { contact: GhlContact; next: LevelPositions } {
  const values = valuesOf(ghl), before = levelPositionsOf(held.snapshot);
  if (!held.newFlow) {
    const keep = (id: string, value: unknown) => { if (value !== undefined) values.set(id, value); };
    if (!mapPlayer(ghl, defs).level) for (const id of levelFieldsOf(defs)) keep(id, held.fields.get(id));
    for (const id of positionFieldsOf(defs)) keep(id, better(values.get(id), held.fields.get(id), namesPosition));
  }
  const contact = withValues(ghl, values), read = levelPositionsOf(mapPlayer(contact, defs));
  const level: LevelPositions = held.range ? { level: held.range.to, positions: [] } : read.level || held.newFlow ? read : before;
  const next = joined(level, held.newFlow ? read : mergedPositions(read, before));
  return { contact: withFields(contact, next, defs), next };
}
/**
 * The halves GHL or the contact copy names (`read`), each other half as the snapshot has it. A snapshot from before #153 has no split: its positions stay as they are when `read` names
 * none, stand for the primary ones when only the secondary are named, and are never taken for secondary ones.
 */
function mergedPositions(read: LevelPositions, before: LevelPositions): LevelPositions {
  const half = (split: "primaryPositions" | "secondaryPositions", held: string[]) => better(read[split], held, namesPosition) as string[];
  if (!before.primaryPositions && namesPosition(before.positions) && !namesPosition(read.positions)) return before;
  const primaryPositions = half("primaryPositions", before.primaryPositions ?? before.positions.filter(code => !read.secondaryPositions?.includes(code)));
  const secondaryPositions = half("secondaryPositions", before.secondaryPositions ?? []).filter(code => !primaryPositions.includes(code)), positions = [...primaryPositions, ...secondaryPositions];
  const listed = namesPosition(positions) ? undefined : read.listedPositions ?? before.listedPositions;
  return { level: "", positions, primaryPositions, secondaryPositions, ...(listed ? { listedPositions: listed } : {}) };
}
