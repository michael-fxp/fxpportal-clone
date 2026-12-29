/**
 * Export (CSV) and Copy of the Players list (issue #153, plan 0115 PR C). Pure: the routes `POST /api/players/export` and `POST /api/players/copy` and the tests share it.
 * The CSV has the table's visible columns (`visibleColumns`) without Actions (the checkbox is not a column), headers from `COLUMN_HEADERS`, and badge text as plain text.
 * It holds only what the table shows: no email, phone or other contact detail.
 */
import { formatMeasure } from "./body-measures";
import { approvalStatusLabel } from "./player-approvals";
import { COLUMN_HEADERS, visibleColumns } from "./player-columns";
import type { PlayerColumnKey } from "./player-columns";
import { formatPlayerId } from "./player-id";
import { issuesText } from "./player-issues";
import { STATUS_LABELS } from "./player-query";
import type { PlayerQuery } from "./player-query";
import { levelLabel, profileText } from "./players";
import { NO_CLIPS_YET, noClipsSince } from "./too-few-clips";
import type { Player } from "./players";

/** The body both routes take: the page's query string (normalised by `parsePlayerQuery`) and, for an explicit selection, the row ids. */
export type ExportBody = { query: string; ids?: string[] };

/** A text that a spreadsheet would run as a formula (`=`, `+`, `-`, `@`, tab or carriage return first) gets a leading `'` (issue #153 formula guard). */
export const guardFormula = (text: string) => /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
/** One CSV field per RFC 4180: always in double quotes, an inner quote doubled, so commas, quotes and newlines stay in one cell. The formula guard runs first. */
export const csvField = (text: string) => `"${guardFormula(text).replaceAll('"', '""')}"`;
/** The CSV file: UTF-8 with a BOM (so Excel reads accents), CRLF row ends, every field quoted. */
export const toCsv = (rows: readonly (readonly string[])[]) => `\uFEFF${rows.map(row => row.map(csvField).join(",")).join("\r\n")}\r\n`;

/** The columns the CSV writes: the visible ones in table order, without Actions. */
export const exportColumns = (query: Pick<PlayerQuery, "tab" | "cols">): PlayerColumnKey[] => visibleColumns(query.tab, query.cols).filter(key => key !== "actions");

const list = (values: readonly string[] | undefined) => (values ?? []).join(", ");
/** A column's cell as plain text ("" where the table shows the dash). */
export function cellText(player: Player, key: PlayerColumnKey): string {
  switch (key) {
    case "name": return player.name;
    case "status": return player.registration ? approvalStatusLabel(player.registration.status) : player.status ? STATUS_LABELS[player.status] : "";
    case "playerId": return formatPlayerId(player.playerNumber) ?? "";
    case "age": return player.age === null ? "" : String(player.age);
    case "height": return formatMeasure("height", player.heightCm);
    case "weight": return formatMeasure("weight", player.weightKg);
    case "passport": {
      const countries = list(player.passportCountry);
      return player.passportRegion && countries ? `${player.passportRegion} (${countries})` : player.passportRegion || countries;
    }
    case "positions": {
      // Main positions first; an unknown split (an older snapshot, a registration) lists them all as they are.
      if (!player.primaryPositions) return list(player.positions);
      const main = list(player.primaryPositions), other = list(player.secondaryPositions);
      return other ? `${main}${main ? "; " : ""}secondary: ${other}` : main;
    }
    case "level": return levelLabel(player);
    case "payment": {
      const plan = player.payment?.plan ?? "", state = player.payment?.state ?? "";
      return plan && state ? `${plan} (${state})` : plan || state;
    }
    // Issue #356: the labels, critical items first, joined with "; ".
    case "issues": return issuesText(player.issues);
    case "manager": return player.manager?.name ?? "";
    case "video": return player.tooFewClipsAt ? `${NO_CLIPS_YET} (${noClipsSince(player.tooFewClipsAt)})` : player.video ?? "";
    case "youtube": return player.youtubeUrl ?? "";
    case "partners": return list(player.partners);
    case "window": return player.window;
    case "actions": return "";
  }
}

/** The CSV of these players with these columns (header row first). The table shows the club under the player's name, so the file has a Club column after Player. */
export function playersCsv(players: readonly Player[], columns: readonly PlayerColumnKey[]) {
  const headers = columns.flatMap(key => key === "name" ? [COLUMN_HEADERS.name, "Club"] : [COLUMN_HEADERS[key]]);
  return toCsv([headers, ...players.map(player => columns.flatMap(key => key === "name" ? [player.name, player.club] : [cellText(player, key)]))]);
}

/** The file name of an export: players-YYYY-MM-DD.csv (UTC day). */
export const exportFileName = (now = new Date()) => `players-${now.toISOString().slice(0, 10)}.csv`;

/**
 * Copy: one block per player (the row menu's Copy profile text: name, CV, video and TM links), a blank line between blocks. Registrations have no profile and are left out.
 * Issue #356: a block ends with the player's manager and issues (the CSV's text) when there are any.
 */
export function copyText(players: readonly Player[]): { text: string; count: number } {
  const profiles = players.filter(player => !player.registration);
  const block = (player: Player) => [profileText(player), player.manager ? `- Manager - ${player.manager.name}` : "", player.issues && issuesText(player.issues) ? `- Issues - ${issuesText(player.issues)}` : ""].filter(Boolean).join("\n");
  return { text: profiles.map(block).join("\n\n"), count: profiles.length };
}
