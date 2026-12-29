import { fromCopy, toCopy } from "./ghl-contact";
import type { ContactCopy } from "./ghl-contact";
import { birthDate, customValue, mapPlayer, PLAYER_TABS, playerList } from "./players";
import { levelPositionsOf, withLevelPositions } from "./level-positions";
import { cellValue, headerKey, STANDARD_HEADERS } from "./sheet-profile";
import type { HeaderMap, UnmappedHeader } from "./sheet-profile";
import type { FieldDefs, GhlContact, GhlField, Player, PlayerTab } from "./players";

/**
 * Pure part of the seed (plan 0083; issue #532): name matching of the status tabs against Sheet1, the preview, the list snapshot, and what the browser sends on Confirm.
 * No I/O: src/server/player-import.ts reads D1 and writes.
 */
export type PlayerStatus = PlayerTab;
export const PLAYER_STATUSES = PLAYER_TABS;
export const statusLabels: Record<PlayerStatus, string> = { onboarding: "Onboarding", active: "Active", paused: "Paused", completed: "Completed" };
export const isPlayerStatus = (value: unknown): value is PlayerStatus => PLAYER_STATUSES.includes(value as PlayerStatus);

/** The list columns kept in `player_contacts.list_json` (decision 9): the Players row with the date of birth instead of the age, which changes by itself. */
export type PlayerSnapshot = Omit<Player, "age" | "pauseReason" | "registration" | "status" | "playerNumber" | "youtubeUrl" | "payment" | "video"> & { dateOfBirth: string | null };

/**
 * One GHL contact as the import uses it. `ghlStatus` is the tab the GHL rule gives it (null: not in a list); `listJson` is the snapshot as stored; `copy` is the
 * contact as `player_contacts.contact_json` stores it (plan 0084), keyed by the given field list. */
export type ImportContact = {
  contactId: string; firstName: string; lastName: string; email: string; name: string; tags: string[]; ghlStatus: PlayerStatus | null; listJson: string; copy: ContactCopy;
};

export function importContact(contact: GhlContact, defs: FieldDefs, fields: readonly GhlField[] = []): ImportContact {
  const player = mapPlayer(contact, defs), row: Partial<Player> = withLevelPositions(player, levelPositionsOf(player));
  delete row.age;
  const tags = contact.tags ?? [], snapshot = { ...row, dateOfBirth: birthDate(contact.dateOfBirth) } as PlayerSnapshot;
  const programStatus = String(customValue(contact, defs.programStatus) ?? "").trim();
  return {
    contactId: contact.id, firstName: (contact.firstName ?? "").trim(), lastName: (contact.lastName ?? "").trim(), email: (contact.email ?? "").trim(), name: snapshot.name, tags,
    ghlStatus: playerList(tags, programStatus), listJson: JSON.stringify(snapshot), copy: toCopy(contact, fields),
  };
}

/** The columns an apply writes for one contact: one item of the JSON parameter the batch reads with `json_each`. */
export const contactRow = (contact: ImportContact) => ({ id: contact.contactId, first: contact.firstName, last: contact.lastName, email: contact.email, list: contact.listJson });

/**
 * Issue #532 (mapping table): one Sheet1 row as the GHL contact it stands for, then through `importContact`, so `contact_json`, `list_json` and the GHL rule's
 * `ghl_status` are built exactly as from a GHL read. Standard headers go to their own keys (`email`, `phone`, `dateOfBirth`, `tags`); every other header goes to
 * `custom["<GHL field key>"]` through `headers` (a header with no field is skipped). Empty cells write nothing. `contactType` is the portal's GHL contact type.
 * Values are typed by `cellValue` (link columns as typed, issue #542); the caller has already refused a file with a failing value, and a value that fails here anyway is left out.
 */
export function sheetContactCopy(row: SheetContact, headers: HeaderMap, fields: readonly GhlField[], defs: FieldDefs, contactType: string): ImportContact {
  const copy: ContactCopy = { id: row.contactId, type: contactType, firstName: row.firstName, lastName: row.lastName, custom: {} };
  for (const [header, raw] of Object.entries(row.values)) {
    const value = cellValue(header, raw);
    if (value === undefined || value === null) continue;
    const standard = STANDARD_HEADERS[headerKey(header) as keyof typeof STANDARD_HEADERS];
    if (standard === "tags") copy.tags = String(value).split(",").map(tag => tag.trim()).filter(Boolean);
    else if (standard === "email" || standard === "phone" || standard === "dateOfBirth") copy[standard] = value;
    else if (!standard && headers.fields.has(header)) copy.custom[headers.fields.get(header)!] = value;
  }
  return importContact(fromCopy(copy, fields), defs, fields);
}

/** Accents, case, punctuation and extra spaces removed (decision 6). Apostrophes and dots are dropped; other separators become one space. */
export const normalizeName = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’`.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** The first and the last word of a normalised name: the looser key for a "possible" match. */
const firstLast = (name: string) => { const words = name.split(" ").filter(Boolean); return words.length > 1 ? `${words[0]} ${words.at(-1)}` : name; };

export const LARK_TABS = ["apc", "onboarding"] as const;
export type LarkTab = typeof LARK_TABS[number];
export const larkTabLabels: Record<LarkTab, string> = { apc: "Active, Paused & Completed", onboarding: "Onboarding" };
/**
 * A Sheet1 row (issue #532): the contact ID, the names, and every other non-empty cell as text keyed by its header (`values`), checked by `checkColumns` and mapped by
 * `sheetContactCopy`. Sheet1 is the only place the sheet has contact IDs and the only source of profile data.
 */
export type SheetContact = { contactId: string; firstName: string; lastName: string; values: Record<string, string> };
/**
 * A status-tab row, by name only. `status` is null for a blank or unknown Status (`statusText` keeps the unknown text); "VSL only" is Onboarding with `vslOnly`
 * (decision 8). `details` carries the tab's other columns, for the import detail note.
 */
export type LarkRow = { tab: LarkTab; name: string; status: PlayerStatus | null; vslOnly?: boolean; statusText?: string; details?: string };
/** `headers`: Sheet1's non-blank headers, in sheet order. */
export type LarkInput = { headers: string[]; sheet1: SheetContact[]; rows: LarkRow[] };
export const MATCH_KINDS = ["exact", "possible", "ambiguous", "none"] as const;
export type MatchKind = typeof MATCH_KINDS[number];
export type LarkMatch = { row: LarkRow; match: MatchKind; contactIds: string[] };

/** Joins each status-tab row to Sheet1 by normalised name: one full-name hit is exact, several are ambiguous; with none, one first-and-last-word hit is possible. */
export function matchLarkRows(input: Pick<LarkInput, "sheet1" | "rows">): LarkMatch[] {
  const exact = new Map<string, string[]>(), loose = new Map<string, string[]>();
  const add = (map: Map<string, string[]>, key: string, id: string) => { if (!key) return; const ids = map.get(key) ?? []; if (!ids.includes(id)) ids.push(id); map.set(key, ids); };
  for (const contact of input.sheet1) { const full = normalizeName(`${contact.firstName} ${contact.lastName}`); add(exact, full, contact.contactId); add(loose, firstLast(full), contact.contactId); }
  return input.rows.map(row => {
    const name = normalizeName(row.name), hits = exact.get(name) ?? [];
    if (hits.length) return { row, match: hits.length === 1 ? "exact" : "ambiguous", contactIds: hits };
    const near = loose.get(firstLast(name)) ?? [];
    return { row, match: near.length === 1 ? "possible" : near.length ? "ambiguous" : "none", contactIds: near };
  });
}

/**
 * One seed preview row (issue #532): a Sheet1 contact that a status-tab row resolved to. `status` and `vslOnly` come from the tab only (decision 1). `currentStatus` is
 * set for a contact that is a player already: it is shown, never written. Only an exact match is ticked; a possible match is listed unticked (decision 7).
 */
export type PreviewRow = {
  contactId: string; name: string; email: string; status: PlayerStatus; vslOnly: boolean; currentStatus: PlayerStatus | null; selected: boolean; bothTabs: boolean;
  lark: { name: string; tab: LarkTab; match: "exact" | "possible"; details?: string };
};
export type UnappliedReason = "ambiguous" | "none" | "duplicate" | "blank_status" | "unknown_status";
export const unappliedLabels: Record<UnappliedReason, string> = {
  ambiguous: "Same name on several Sheet1 contacts", none: "No match in Sheet1", duplicate: "Another row of this tab matched this contact", blank_status: "Status is blank", unknown_status: "Status not recognised",
};
export type UnappliedLarkRow = { name: string; tab: LarkTab; status: PlayerStatus | null; statusText?: string; details?: string; reason: UnappliedReason; candidates: { contactId: string; name: string; email: string }[] };
/** A Sheet1 contact that no status-tab row names: not imported (decision 1, AC 4). */
export type NotOnTab = { contactId: string; name: string; email: string };
export type MatchCounts = Record<LarkTab, Record<MatchKind, number>>;
export type ImportPreview = {
  rows: PreviewRow[]; unapplied: UnappliedLarkRow[]; notOnTab: NotOnTab[];
  /** Sheet1 headers with no GHL field: their values are not written. */
  unmapped: UnmappedHeader[];
  counts: { new: number; existing: number; matches: MatchCounts };
};

const zero = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map(key => [key, 0])) as Record<K, number>;

/** What the preview needs of each Sheet1 contact: its name and email as the sheet gives them. */
export type SheetPerson = { contactId: string; name: string; email: string };

/**
 * The seed preview (issue #532), pure. One row per Sheet1 contact a status-tab row resolved to; the Active, Paused & Completed tab wins over Onboarding (decision 8); two rows
 * of one tab on one contact list the loser as a duplicate. Rows with a blank or unknown status, and names that match no contact or several, are listed with the reason.
 * Sheet1 contacts on no tab are listed as not imported. Nothing reads GHL.
 */
export function buildPreview(input: LarkInput, people: ReadonlyMap<string, SheetPerson>, existing: ReadonlyMap<string, PlayerStatus>, unmapped: UnmappedHeader[] = []): ImportPreview {
  const chosen = new Map<string, LarkMatch & { tabs: Set<LarkTab> }>(), unapplied: UnappliedLarkRow[] = [];
  const candidates = (ids: string[]) => ids.map(id => people.get(id) ?? { contactId: id, name: "", email: "" });
  const rowOf = (row: LarkRow) => ({ name: row.name, tab: row.tab, status: row.status, ...(row.statusText ? { statusText: row.statusText } : {}), ...(row.details ? { details: row.details } : {}) });
  const matches = matchLarkRows(input), counts = { new: 0, existing: 0, matches: { apc: zero(MATCH_KINDS), onboarding: zero(MATCH_KINDS) } };
  for (const found of matches) {
    const { row } = found;
    counts.matches[row.tab][found.match]++;
    if (!row.status) { unapplied.push({ ...rowOf(row), reason: row.statusText ? "unknown_status" : "blank_status", candidates: candidates(found.contactIds) }); continue; }
    if (found.match !== "exact" && found.match !== "possible") { unapplied.push({ ...rowOf(row), reason: found.match, candidates: candidates(found.contactIds) }); continue; }
    const id = found.contactIds[0], current = chosen.get(id), tabs = new Set([...(current?.tabs ?? []), row.tab]);
    const better = !current || (current.row.tab !== "apc" && row.tab === "apc") || (current.row.tab === row.tab && current.match === "possible" && found.match === "exact");
    // Two rows of the same tab on one contact: the loser is listed, never dropped silently. Across tabs the winner carries the "both tabs" flag instead.
    const loser = current && current.row.tab === row.tab ? (better ? current : found) : undefined;
    if (loser) unapplied.push({ ...rowOf(loser.row), reason: "duplicate", candidates: candidates([id]) });
    chosen.set(id, { ...(better ? found : current!), tabs });
  }
  const rows: PreviewRow[] = [...chosen.entries()].map(([id, found]) => {
    const person = people.get(id) ?? { contactId: id, name: found.row.name, email: "" }, currentStatus = existing.get(id) ?? null;
    if (currentStatus) counts.existing++; else counts.new++;
    return {
      contactId: id, name: person.name || found.row.name, email: person.email, status: found.row.status!, vslOnly: !!found.row.vslOnly, currentStatus,
      selected: !currentStatus && found.match === "exact", bothTabs: found.tabs.size > 1,
      lark: { name: found.row.name, tab: found.row.tab, match: found.match as "exact" | "possible", ...(found.row.details ? { details: found.row.details } : {}) },
    };
  });
  const notOnTab = [...people.values()].filter(person => !chosen.has(person.contactId)).map(person => ({ contactId: person.contactId, name: person.name, email: person.email }));
  const byName = (a: { name: string; contactId?: string }, b: { name: string; contactId?: string }) => a.name.localeCompare(b.name) || (a.contactId ?? "").localeCompare(b.contactId ?? "");
  return { rows: rows.sort(byName), unapplied: unapplied.sort(byName), notOnTab: notOnTab.sort(byName), unmapped, counts };
}

/** A row the seed can write: a contact that is not a player yet. A player already in D1 keeps its row as it is. */
export const isWritable = (row: PreviewRow) => row.currentStatus === null;
/** The admin's ticks in the browser, keyed by contact ID; a row with none keeps the preview's default. */
export const isSelected = (row: PreviewRow, choices: ReadonlyMap<string, boolean>) => isWritable(row) && (choices.get(row.contactId) ?? row.selected);
/** The contact IDs Confirm sends: the ticked rows that can be written. Statuses are not sent: the server reads them from the tabs again. */
export const selectedIds = (preview: ImportPreview, choices: ReadonlyMap<string, boolean>) => preview.rows.filter(row => isSelected(row, choices)).map(row => row.contactId);

/** The numbers in the confirm dialog: added, left out, and the rows that will not be imported. */
export function confirmSummary(preview: ImportPreview, choices: ReadonlyMap<string, boolean>) {
  const added = selectedIds(preview, choices).length, writable = preview.rows.filter(isWritable).length;
  return { added, excluded: writable - added, unapplied: preview.unapplied.length, notOnTab: preview.notOnTab.length };
}

/** Import by email (decision 14): what the admin reads when no player-type contact has the email. */
export const EMAIL_OTHER_TYPE = "No player-type contact was found for this email. Another GHL contact uses it, often a parent. If that contact is the player, change its type in GHL, then try again.";
export const EMAIL_NO_CONTACT = "No GHL contact has this email.";

