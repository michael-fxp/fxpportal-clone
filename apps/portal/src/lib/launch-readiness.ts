/**
 * Issue #505 (epic #500, decision 9): the launch-readiness panel on Players › Import from GHL. Pure and client-safe: the counts, their words, which counts a player
 * falls in, and the CSV. The rows come from `server/readiness.ts`, one read that the panel, the drill-down list and the export all share (build-note decision 3).
 */
import { BALANCE_UNKNOWN, dueText, ghlBalanceState, staffOwingLine } from "./ghl-balance";
import type { GhlBalance } from "./ghl-balance";
import { toCsv } from "./player-export";
import { formatPlayerId } from "./player-id";
import { statusLabels } from "./player-import";
import type { PlayerStatus } from "./player-import";

/** The counts in panel order (PRD decision 2). `missing` is "missing an approved CV or a YouTube link". */
export const READINESS_COUNTS = ["cv", "youtube", "missing", "shared_email", "bad_email", "owing", "unknown"] as const;
export type ReadinessCount = typeof READINESS_COUNTS[number];
export const isReadinessCount = (value: unknown): value is ReadinessCount => typeof value === "string" && (READINESS_COUNTS as readonly string[]).includes(value);

export const READINESS_LABELS: Record<ReadinessCount, string> = {
  cv: "Has approved CV", youtube: "Has YouTube link", missing: "Missing CV or link", shared_email: "Shared email", bad_email: "Bad or missing email", owing: "Balance owing", unknown: "Balance unknown",
};
/** What each count means, under the list title. */
export const READINESS_HELP: Record<ReadinessCount, string> = {
  cv: "Migrated players with an approved CV in the portal.",
  youtube: "Migrated players with a YouTube link in the portal or a highlight video link in GHL.",
  missing: "Migrated players without an approved CV, without a YouTube link, or without both.",
  shared_email: "Migrated players whose email another player also uses. Create accounts skips them.",
  bad_email: "Migrated players with no email or an email that is not valid. Create accounts skips them.",
  owing: "Migrated players whose GHL FXP Total Price is above what Total Amount Paid shows. An empty Total Amount Paid counts as nothing paid.",
  unknown: "Migrated players with no FXP Total Price in GHL. Apply is not locked for them.",
};
/** The heading of the count's own CSV column (build-note decision 4). */
export const READINESS_COLUMN: Record<ReadinessCount, string> = {
  cv: "CV", youtube: "YouTube link", missing: "Missing", shared_email: "Email problem", bad_email: "Email problem", owing: "Balance", unknown: "Balance",
};

/** One migrated player as the server reads them. `emailProblem` is `planAccounts`' rule; `balance` is the #501 GHL balance in the contact copy. */
export type ReadinessPlayer = {
  contactId: string; playerNumber: number | null; name: string; email: string; status: string;
  cvApproved: boolean; portalYoutube: boolean; ghlVideo: boolean; emailProblem: "no_email" | "invalid_email" | "shared_email" | null; balance: GhlBalance;
};

const hasYoutube = (player: ReadinessPlayer) => player.portalYoutube || player.ghlVideo;
/** Whether the player falls in the count. Build-note decision 1: a portal YouTube URL or a GHL highlight link counts. Issue #501: owing above 0, or no total (unknown). */
export function inCount(player: ReadinessPlayer, count: ReadinessCount): boolean {
  switch (count) {
    case "cv": return player.cvApproved;
    case "youtube": return hasYoutube(player);
    case "missing": return !player.cvApproved || !hasYoutube(player);
    case "shared_email": return player.emailProblem === "shared_email";
    case "bad_email": return player.emailProblem === "no_email" || player.emailProblem === "invalid_email";
    case "owing": { const state = ghlBalanceState(player.balance); return !!state && state.owingMinor > 0; }
    case "unknown": return ghlBalanceState(player.balance) === null;
  }
}

export type ReadinessCounts = Record<ReadinessCount, number>;
export const readinessCounts = (players: readonly ReadinessPlayer[]): ReadinessCounts =>
  Object.fromEntries(READINESS_COUNTS.map(count => [count, players.filter(player => inCount(player, count)).length])) as ReadinessCounts;

/** The count's own column for one player. */
export function countValue(player: ReadinessPlayer, count: ReadinessCount): string {
  switch (count) {
    case "cv": return "Approved";
    case "youtube": return [player.portalYoutube && "Portal", player.ghlVideo && "GHL highlight"].filter(Boolean).join(" and ");
    case "missing": return [!player.cvApproved && "Approved CV", !hasYoutube(player) && "YouTube link"].filter(Boolean).join(" and ");
    case "shared_email": return "Shared with another player";
    case "bad_email": return player.emailProblem === "no_email" ? "No email" : "Not a valid email";
    case "owing": { const state = ghlBalanceState(player.balance)!; return `${staffOwingLine(state)}${state.dueOn ? `, due ${dueText(state.dueOn)}` : ""}`; }
    case "unknown": return BALANCE_UNKNOWN;
  }
}

/** One row of a drill-down list, as the panel shows it and the CSV writes it. */
export type ReadinessRow = { contactId: string; playerId: string; name: string; email: string; status: string; value: string };
export const readinessRow = (player: ReadinessPlayer, count: ReadinessCount): ReadinessRow => ({
  contactId: player.contactId, playerId: formatPlayerId(player.playerNumber) ?? "", name: player.name, email: player.email,
  status: statusLabels[player.status as PlayerStatus] ?? player.status, value: countValue(player, count),
});
export const readinessRows = (players: readonly ReadinessPlayer[], count: ReadinessCount): ReadinessRow[] => players.filter(player => inCount(player, count)).map(player => readinessRow(player, count));

/** The CSV (build-note decisions 4 and 5): contact ID, player number, name, email, status and the count's own column; `toCsv` adds the `'` formula guard. */
export const readinessCsv = (rows: readonly ReadinessRow[], count: ReadinessCount) =>
  toCsv([["Contact ID", "Player ID", "Name", "Email", "Status", READINESS_COLUMN[count]], ...rows.map(row => [row.contactId, row.playerId, row.name, row.email, row.status, row.value])]);
/** "launch-readiness-balance-owing-2026-12-10.csv". */
export const readinessFileName = (count: ReadinessCount, today: string) => `launch-readiness-${READINESS_LABELS[count].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${today}.csv`;
