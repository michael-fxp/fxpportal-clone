/**
 * Read-only dry run (issue #844 slice B). Reads a file of players and their marked levels (a CSV with a name column and a level column) and the players in D1, writes
 * nothing to any database, and prints five counts: rows that match one player, no player, more than one player, rows whose level has no portal name, and matched players
 * whose stored level differs. Then how those counts overlap. The owner decides on loading after reading them.
 *
 *   pnpm --filter @fxp/portal levels:dry-run <file.csv> --out <names.csv> --local
 *   pnpm --filter @fxp/portal levels:dry-run <file.csv> --out <names.csv> --env staging|production
 *
 * Matching uses the full name only: case, spaces and accents are ignored; there is no close-match guessing. File names map to portal names by decisions 16 and 17 (Academy is
 * High Amateur, for this file only). The stored level is the portal's (decision 8): the GHL tier, else the newest plan's. Player names go only to the `--out` file, a new
 * file (never one that exists) in a folder whose real path is outside the repository, readable by its owner only; the terminal shows counts and fixed messages only, never
 * wrangler's output, and wrangler writes no log file. The database is read with SELECT only. `--name-column` and `--level-column` name the columns when the header has no
 * column with "name" or "level" in it. Exit code 1 on a read failure, before any file is written; a failed read of the saved ranges counts as none only when the table is
 * confirmed absent (before migration 0143 is released).
 */
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { effectiveRange, levelNameKey, levelRange, levelTier, playerTier, rangeLabel } from "../src/lib/levels";
import type { LevelRange, LevelTier } from "../src/lib/levels";
import { NEWEST, PLAN_LEVELS_SQL, planTiersOf } from "../src/lib/plan-levels";
import type { PlanLevelRow } from "../src/lib/plan-levels";
import { releaseEnvOf } from "../src/lib/release-checks";
import type { ReleaseEnv } from "../src/lib/release-checks";
import { isEntry, option, runMain } from "./lib/staging-target";
import { REPO_ROOT, configOf, d1Rows, releaseDatabases, wranglerRunner } from "./lib/release-target";
import type { Row, Runner } from "./lib/release-target";

/** Decisions 16 and 17: the file's level names (case, spaces and hyphens ignored) and the portal tier each one is. */
const FILE_LEVELS: ReadonlyMap<string, LevelTier> = new Map([
  ["lowsemipro", "Entry Semi Pro"], ["midsemipro", "Semi Pro"], ["highsemipro", "High Semi Pro"], ["lowpro", "Entry Pro"], ["amateur", "Amateur"], ["academy", "High Amateur"],
]);
/** A file level as a portal range: one name, or "X to Y" with X at or below Y. Null when a name has no portal name or the range goes down. */
export function fileRange(text: string): LevelRange | null {
  const sides = text.trim().split(/\s+to\s+/i).map(side => FILE_LEVELS.get(levelNameKey(side)));
  if (sides.length > 2 || sides.some(side => !side)) return null;
  return levelRange(sides[0], sides[sides.length - 1]);
}

/** A name for matching: no accents, no case, no spaces. */
export const nameKey = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, "");

/** One player as D1 holds them: names, the GHL level copy (`level`, and `level_from` from a GHL text range), the newest plan's tier and the range an admin saved. */
export type StoredPlayer = {
  contact_id: string; first_name: string | null; last_name: string | null; name: string | null; level: string | null; level_from: string | null;
  plan?: LevelTier | null; saved_from?: string | null; saved_to?: string | null;
};
/** The stored level in use, as the portal reads it (decision 8): the GHL tier, else the plan's, is the upper end; the saved range while it ends there, then the GHL text range, else one level. */
export function storedRange(player: StoredPlayer): LevelRange | null {
  const ghl = levelTier(player.level), tier = playerTier(ghl, player.plan);
  return effectiveRange(tier, levelRange(player.saved_from, player.saved_to), ghl ? levelRange(player.level_from, ghl) : null);
}

export type Match = "one" | "none" | "many";
export type RowResult = { line: number; name: string; level: string; range: LevelRange | null; match: Match; contactIds: string[]; stored: LevelRange | null; differs: boolean };
export type DryRun = { rows: RowResult[]; counts: { one: number; none: number; many: number; noPortalName: number; differs: number; noStoredLevel: number } };

/** The dry run itself, pure: each file row matched by full name, its level mapped, and the five counts. */
export function dryRun(file: readonly { line: number; name: string; level: string }[], players: readonly StoredPlayer[]): DryRun {
  const byName = new Map<string, StoredPlayer[]>();
  for (const player of players) {
    const keys = new Set([player.name ?? "", `${player.first_name ?? ""} ${player.last_name ?? ""}`].map(nameKey).filter(Boolean));
    for (const key of keys) byName.set(key, [...(byName.get(key) ?? []), player]);
  }
  const rows = file.map(entry => {
    const found = byName.get(nameKey(entry.name)) ?? [], range = fileRange(entry.level);
    const match: Match = found.length === 1 ? "one" : found.length ? "many" : "none", stored = match === "one" ? storedRange(found[0]) : null;
    return { ...entry, range, match, contactIds: found.map(player => player.contact_id), stored, differs: !!(range && stored && rangeLabel(range) !== rangeLabel(stored)) };
  });
  const count = (keep: (row: RowResult) => boolean) => rows.filter(keep).length;
  return { rows, counts: {
    one: count(row => row.match === "one"), none: count(row => row.match === "none"), many: count(row => row.match === "many"),
    noPortalName: count(row => !row.range), differs: count(row => row.differs), noStoredLevel: count(row => row.match === "one" && !row.stored),
  } };
}

/** The lines printed: counts only, never a name. */
export function report(result: DryRun, source: string): string[] {
  const { rows, counts } = result, noName = (match: Match) => rows.filter(row => !row.range && row.match === match).length;
  return [
    `Level dry run (${source}). Read only: nothing was written to the database.`, "",
    `| Count | Rows |`, `|---|---|`,
    `| Match one player | ${counts.one} |`, `| Match no player | ${counts.none} |`, `| Match more than one player | ${counts.many} |`,
    `| Level with no portal name | ${counts.noPortalName} |`, `| Matched player whose stored level differs | ${counts.differs} |`, "",
    `File rows: ${rows.length}. Each row is in exactly one of the first three counts.`,
    `Overlaps: of the ${counts.noPortalName} rows with no portal name, ${noName("one")} match one player, ${noName("none")} match none and ${noName("many")} match more than one.`,
    `The ${counts.differs} rows that differ are all among the ${counts.one} that match one player. Of those ${counts.one}, ${counts.noStoredLevel} have no stored level yet (not counted as differing).`,
  ];
}

/** A CSV text as rows of cells: quoted cells may hold commas, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (quoted) {
      if (char === '"' && text[at + 1] === '"') { cell += '"'; at++; } else if (char === '"') quoted = false; else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") { if (char === "\r" && text[at + 1] === "\n") at++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(cells => cells.some(value => value.trim()));
}

/** The file's rows: the name and level columns found by header (or named), with their line numbers. */
export function fileRows(text: string, columns: { name?: string; level?: string } = {}): { line: number; name: string; level: string }[] {
  const [header = [], ...rows] = parseCsv(text.replace(/^\uFEFF/, "")), heads = header.map(cell => cell.trim().toLowerCase());
  const find = (given: string | undefined, word: string) => given ? heads.indexOf(given.trim().toLowerCase()) : heads.findIndex(cell => cell.includes(word));
  const name = find(columns.name, "name"), level = find(columns.level, "level");
  if (name < 0 || level < 0) throw new Error("The file needs a name column and a level column. Give --name-column and --level-column when the header does not say.");
  return rows.map((cells, index) => ({ line: index + 2, name: (cells[name] ?? "").trim(), level: (cells[level] ?? "").trim() }));
}

/** The names file for the owner: one line per file row with its outcome. */
export function namesCsv(result: DryRun): string {
  const cell = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
  const lines = result.rows.map(row => [String(row.line), row.name, row.level, row.range ? rangeLabel(row.range) : "no portal name", row.match, row.contactIds.join(" "), row.stored ? rangeLabel(row.stored) : "", row.differs ? "yes" : ""].map(cell).join(","));
  return `${["Line", "Name", "File level", "Portal level", "Match", "Contact IDs", "Stored level", "Differs"].join(",")}\n${lines.join("\n")}\n`;
}

const PLAYERS_SQL = `SELECT contact_id, first_name, last_name, CASE WHEN json_valid(list_json) THEN json_extract(list_json, '$.name') END AS name,
  CASE WHEN json_valid(list_json) THEN json_extract(list_json, '$.level') END AS level, CASE WHEN json_valid(list_json) THEN json_extract(list_json, '$.levelFrom') END AS level_from FROM player_contacts`;
const RANGES_SQL = "SELECT contact_id, level_from AS saved_from, level_to AS saved_to FROM player_level_ranges";
const RANGES_TABLE_SQL = "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'player_level_ranges'";

/**
 * A read-only query on the portal database, local or remote. Null when wrangler fails: its output is never passed on, because it can echo the rows it read (player names).
 */
export type Query = (sql: string) => Promise<Row[] | null>;
export function d1Query(run: Runner, env: ReleaseEnv | null): Query {
  return async sql => {
    if (env) return d1Rows(run, releaseDatabases(env).portal, env, sql);
    const result = await run(["d1", "execute", "portal-db-local", "--local", "--config", configOf("portal"), "--json", "--command", sql]);
    if (result.status !== 0) return null;
    try { return (JSON.parse(result.stdout.replace(/^[^[{]*/, "")) as { results?: Row[] }[])[0]?.results ?? []; } catch { return null; }
  };
}

/** The real path `--out` names (its folder's symlinks resolved), or null when that is inside the repository. Throws when the folder does not exist. */
export function outPath(out: string, repo = REPO_ROOT): string | null {
  const target = resolve(out), real = join(realpathSync(dirname(target)), basename(target)), root = realpathSync(repo);
  return `${real}${sep}`.startsWith(`${root}${sep}`) ? null : real;
}

/** The whole run: answers the exit code. Prints counts and fixed messages only. */
export async function main(args: readonly string[], run: Runner = wranglerRunner()): Promise<number> {
  const valued = new Set(["--out", "--env", "--name-column", "--level-column"]), list = [...args];
  const csv = args.find((arg, at) => !arg.startsWith("--") && !valued.has(args[at - 1])), out = option(list, "--out"), local = args.includes("--local");
  if (!csv || !out) { console.error("Give the file and --out <names file>, then --local or --env staging|production."); return 1; }
  let target: string | null;
  try { target = outPath(out); } catch { console.error("The folder of the --out file does not exist."); return 1; }
  if (!target) { console.error("Write --out outside the repository: it holds player names."); return 1; }
  const env = local ? null : releaseEnvOf(list), query = d1Query(run, env);
  const file = fileRows(readFileSync(csv, "utf8"), { name: option(list, "--name-column"), level: option(list, "--level-column") });
  const [players, plans] = [await query(PLAYERS_SQL), await query(`${PLAN_LEVELS_SQL} ${NEWEST}`)];
  if (!players || !plans) { console.error("The database could not be read. Check that wrangler is signed in (or the local database is migrated), then run again."); return 1; }
  // Before migration 0143 there is no saved range anywhere. Only a table confirmed absent counts as none; any other failure stops before the report.
  const ranges = (await query(RANGES_SQL)) ?? ((await query(RANGES_TABLE_SQL))?.length === 0 ? [] : null);
  if (!ranges) { console.error("The saved level ranges could not be read. Run again."); return 1; }
  if (!ranges.length) console.error("No saved ranges read (none saved, or the table is not there yet); counting GHL and plan levels only.");
  const saved = new Map(ranges.map(row => [String(row.contact_id), row])), planTiers = planTiersOf(plans as PlanLevelRow[]).contacts;
  const result = dryRun(file, (players as StoredPlayer[]).map(player => ({ ...player, plan: planTiers.get(player.contact_id) ?? null, ...saved.get(player.contact_id) })));
  // `wx`: a new file only, so an existing file (or a symlink planted at the name) is never written through.
  try { writeFileSync(target, namesCsv(result), { flag: "wx", mode: 0o600 }); }
  catch { console.error("The --out file could not be written. Give a new file name: an existing file is never overwritten."); return 1; }
  console.log(report(result, env ?? "local").join("\n"));
  console.log(`\nThe names are in the --out file only.`);
  return 0;
}

if (isEntry(import.meta.url)) runMain(() => main(process.argv.slice(2)));
