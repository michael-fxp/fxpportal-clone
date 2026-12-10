import { parseCopy, sameCopy, toCopy } from "./ghl-contact";
import type { ContactCopy } from "./ghl-contact";
import { birthDate, customValue, mapPlayer, PLAYER_TABS, playerList } from "./players";
import type { FieldDefs, GhlContact, GhlField, Player, PlayerTab } from "./players";

/**
 * Pure part of the manual import (plan 0083): name matching of the Lark sheet against Sheet1, the status and action rules (decisions 4 to 6), the list snapshot,
 * and what the browser sends on Confirm. No I/O: src/server/player-import.ts reads GHL and D1 and writes.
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
  const row: Partial<Player> = mapPlayer(contact, defs);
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

/** Accents, case, punctuation and extra spaces removed (decision 6). Apostrophes and dots are dropped; other separators become one space. */
export const normalizeName = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’`.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** The first and the last word of a normalised name: the looser key for a "possible" match. */
const firstLast = (name: string) => { const words = name.split(" ").filter(Boolean); return words.length > 1 ? `${words[0]} ${words.at(-1)}` : name; };

export const LARK_TABS = ["apc", "onboarding"] as const;
export type LarkTab = typeof LARK_TABS[number];
export const larkTabLabels: Record<LarkTab, string> = { apc: "Active, Paused & Completed", onboarding: "Onboarding" };
/** A Sheet1 row: the only place the sheet has contact ids. */
export type SheetContact = { contactId: string; firstName: string; lastName: string };
/** A status-tab row, by name only. `details` carries the Onboarding columns shown in the preview only (payment, CV, video, window). */
export type LarkRow = { tab: LarkTab; name: string; status: PlayerStatus; details?: string };
export type LarkInput = { sheet1: SheetContact[]; rows: LarkRow[] };
export const MATCH_KINDS = ["exact", "possible", "ambiguous", "none"] as const;
export type MatchKind = typeof MATCH_KINDS[number];
export type LarkMatch = { row: LarkRow; match: MatchKind; contactIds: string[] };

/** Joins each status-tab row to Sheet1 by normalised name: one full-name hit is exact, several are ambiguous; with none, one first-and-last-word hit is possible. */
export function matchLarkRows(input: LarkInput): LarkMatch[] {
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

export const PREVIEW_ACTIONS = ["new", "refresh", "no_change", "skip"] as const;
export type PreviewAction = typeof PREVIEW_ACTIONS[number];
export type PreviewWarning = "not_in_ghl" | "not_in_list" | "both_tabs" | "lark_disagrees";
export const warningLabels: Record<PreviewWarning, string> = { not_in_ghl: "Not in GHL", not_in_list: "Not in a list", both_tabs: "In both Lark tabs", lark_disagrees: "Lark and GHL disagree" };
/** A `player_contacts` row as the preview compares it. `contactJson` is the stored copy ('{}' when there is none, plan 0084). */
export type ExistingPlayer = { contactId: string; firstName: string; lastName: string; email: string; status: PlayerStatus; listJson: string; contactJson: string };

export type PreviewRow = {
  contactId: string; name: string; email: string;
  /** The status in D1, or null for a contact that is not a player yet. */
  currentStatus: PlayerStatus | null;
  ghlStatus: PlayerStatus | null;
  /** What a new row is added as unless the admin changes it; an existing player's own status. Null: skipped, not in a list. */
  proposedStatus: PlayerStatus | null;
  action: PreviewAction; selected: boolean; warnings: PreviewWarning[];
  lark?: { name: string; tab: LarkTab; status: PlayerStatus; match: "exact" | "possible"; details?: string };
};
export type UnappliedReason = "ambiguous" | "none" | "not_in_ghl" | "duplicate";
export const unappliedLabels: Record<UnappliedReason, string> = { ambiguous: "Same name on several contacts", none: "No match in Sheet1", not_in_ghl: "Sheet1 contact not returned by GHL", duplicate: "Another Lark row matched this contact" };
export type UnappliedLarkRow = { name: string; tab: LarkTab; status: PlayerStatus; details?: string; reason: UnappliedReason; candidates: { contactId: string; name: string; email: string }[] };
export type MatchCounts = Record<LarkTab, Record<MatchKind, number>>;
export type ImportPreview = { seed: boolean; rows: PreviewRow[]; unapplied: UnappliedLarkRow[]; counts: { actions: Record<PreviewAction, number>; matches?: MatchCounts } };

const zero = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map(key => [key, 0])) as Record<K, number>;
const byName = (a: { name: string; contactId: string }, b: { name: string; contactId: string }) => a.name.localeCompare(b.name) || a.contactId.localeCompare(b.contactId);

/**
 * The preview (decisions 4 to 6, 8): one row per GHL contact and per D1 player GHL did not return, the Lark rows that did not resolve, and the counts.
 * - An existing player keeps its status; it is a refresh when its name, email, list columns or GHL copy changed (the copy ignoring `dateUpdated`, `lastActivity`
 *   and `followers`, plan 0084 decision 8; a player with no copy yet is a refresh), else no change.
 * - A new contact is proposed with its Lark status (seed), else the GHL rule's; with neither it is skipped (not in a list) until the admin picks a status.
 * - Only exact Lark matches are pre-selected; a possible match is proposed but not selected. Active, Paused & Completed wins over Onboarding.
 */
export function buildPreview(contacts: readonly ImportContact[], existing: readonly ExistingPlayer[], lark?: LarkInput): ImportPreview {
  const inGhl = new Map(contacts.map(contact => [contact.contactId, contact])), stored = new Map(existing.map(player => [player.contactId, player]));
  const sheetNames = new Map((lark?.sheet1 ?? []).map(row => [row.contactId, `${row.firstName} ${row.lastName}`.trim()]));
  const chosen = new Map<string, LarkMatch & { tabs: Set<LarkTab> }>(), unapplied: UnappliedLarkRow[] = [];
  const matches = lark ? matchLarkRows(lark) : [];
  for (const found of matches) {
    const { row } = found;
    if (found.match === "exact" || found.match === "possible") {
      const id = found.contactIds[0];
      if (!inGhl.has(id)) { unapplied.push({ ...rowOf(row), reason: "not_in_ghl", candidates: candidatesOf(found.contactIds, inGhl, sheetNames) }); continue; }
      const current = chosen.get(id), tabs = new Set([...(current?.tabs ?? []), row.tab]);
      const better = !current || (current.row.tab !== "apc" && row.tab === "apc") || (current.row.tab === row.tab && current.match === "possible" && found.match === "exact");
      // Two rows of the same tab on one contact: the loser is listed, never dropped silently. Across tabs the winner carries the "both tabs" flag instead.
      const loser = current && current.row.tab === row.tab ? (better ? current : found) : undefined;
      if (loser) unapplied.push({ ...rowOf(loser.row), reason: "duplicate", candidates: candidatesOf([id], inGhl, sheetNames) });
      chosen.set(id, { ...(better ? found : current!), tabs });
    } else unapplied.push({ ...rowOf(row), reason: found.match, candidates: candidatesOf(found.contactIds, inGhl, sheetNames) });
  }
  const rows: PreviewRow[] = contacts.map(contact => {
    const player = stored.get(contact.contactId), found = chosen.get(contact.contactId);
    const larkPart = found && { name: found.row.name, tab: found.row.tab, status: found.row.status, match: found.match as "exact" | "possible", ...(found.row.details ? { details: found.row.details } : {}) };
    const warnings: PreviewWarning[] = [];
    if (!contact.ghlStatus) warnings.push("not_in_list");
    if (found && found.tabs.size > 1) warnings.push("both_tabs");
    if (larkPart && larkPart.status !== contact.ghlStatus) warnings.push("lark_disagrees");
    const base = { contactId: contact.contactId, name: contact.name, email: contact.email, ghlStatus: contact.ghlStatus, warnings, ...(larkPart ? { lark: larkPart } : {}) };
    if (player) {
      const changed = player.firstName !== contact.firstName || player.lastName !== contact.lastName || player.email !== contact.email || player.listJson !== contact.listJson
        || !sameCopy(parseCopy(player.contactJson), contact.copy);
      return { ...base, currentStatus: player.status, proposedStatus: player.status, action: changed ? "refresh" : "no_change", selected: changed };
    }
    const action: PreviewAction = contact.ghlStatus || larkPart?.match === "exact" ? "new" : "skip";
    return { ...base, currentStatus: null, proposedStatus: larkPart?.status ?? contact.ghlStatus, action, selected: action === "new" && larkPart?.match !== "possible" };
  });
  for (const player of existing) if (!inGhl.has(player.contactId)) {
    const name = `${player.firstName} ${player.lastName}`.trim() || "Unnamed player";
    rows.push({ contactId: player.contactId, name, email: player.email, currentStatus: player.status, ghlStatus: null, proposedStatus: player.status, action: "no_change", selected: false, warnings: ["not_in_ghl"] });
  }
  rows.sort(byName);
  const actions = zero(PREVIEW_ACTIONS);
  for (const row of rows) actions[row.action]++;
  const counts: ImportPreview["counts"] = { actions };
  if (lark) {
    counts.matches = { apc: zero(MATCH_KINDS), onboarding: zero(MATCH_KINDS) };
    for (const found of matches) counts.matches[found.row.tab][found.match]++;
  }
  return { seed: !!lark, rows, unapplied: unapplied.sort((a, b) => a.name.localeCompare(b.name)), counts };
}

const rowOf = (row: LarkRow) => ({ name: row.name, tab: row.tab, status: row.status, ...(row.details ? { details: row.details } : {}) });
const candidatesOf = (ids: string[], inGhl: Map<string, ImportContact>, sheetNames: Map<string, string>) =>
  ids.map(id => ({ contactId: id, name: inGhl.get(id)?.name ?? sheetNames.get(id) ?? "", email: inGhl.get(id)?.email ?? "" }));

/** What the admin decided in the browser for one row: included or not, and the status of a new row. */
export type RowChoice = { selected: boolean; status: PlayerStatus | null };
export type ApplyRequest = { seed: boolean; newRows: { contactId: string; status: PlayerStatus }[]; refreshIds: string[] };

/** The row's choice: the admin's when made, else the preview's default. A new or skipped row is only included with a status. */
export const choiceOf = (row: PreviewRow, choices: ReadonlyMap<string, RowChoice>): RowChoice => choices.get(row.contactId) ?? { selected: row.selected, status: row.currentStatus ? null : row.proposedStatus };
/** Rows that can be written: a contact that is not a player yet, or a player whose name, email or list columns changed. */
export const isWritable = (row: PreviewRow) => (row.currentStatus === null && !row.warnings.includes("not_in_ghl")) || row.action === "refresh";

/** The body of Confirm: new rows with their status, refresh ids. An excluded row, a row with no status and an unchanged player send nothing. */
export function applyRequest(preview: ImportPreview, choices: ReadonlyMap<string, RowChoice>): ApplyRequest {
  const request: ApplyRequest = { seed: preview.seed, newRows: [], refreshIds: [] };
  for (const row of preview.rows) {
    const choice = choiceOf(row, choices);
    if (!choice.selected || !isWritable(row)) continue;
    if (row.currentStatus === null) { if (choice.status) request.newRows.push({ contactId: row.contactId, status: choice.status }); }
    else request.refreshIds.push(row.contactId);
  }
  return request;
}

/** The numbers in the confirm dialog (decision 8 and Risks): included and excluded rows, excluded new rows the nightly sync will add anyway, Lark rows not applied. */
export function confirmSummary(preview: ImportPreview, choices: ReadonlyMap<string, RowChoice>) {
  const request = applyRequest(preview, choices), included = new Set([...request.newRows.map(row => row.contactId), ...request.refreshIds]);
  const writable = preview.rows.filter(isWritable), excluded = writable.filter(row => !included.has(row.contactId));
  return { added: request.newRows.length, refreshed: request.refreshIds.length, excluded: excluded.length, syncWillAdd: excluded.filter(syncWillAdd).length, unapplied: preview.unapplied.length };
}

/** Import by email (decision 14): what the admin reads when no player-type contact has the email. */
export const EMAIL_OTHER_TYPE = "No player-type contact was found for this email. Another GHL contact uses it, often a parent. If that contact is the player, change its type in GHL, then try again.";
export const EMAIL_NO_CONTACT = "No GHL contact has this email.";

/** An excluded new contact that the GHL rule puts in a tab: the nightly sync adds it anyway (decision 8). */
export const syncWillAdd = (row: PreviewRow) => row.currentStatus === null && row.ghlStatus !== null && !row.warnings.includes("not_in_ghl");
