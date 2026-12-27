/**
 * Read-only (issue #815). The rows that still hold a level name from before the rename: "Low semi pro", "Semi pro" (small p), "Low pro" and "Mid pro", per table and column.
 * The owner reads these counts and says yes before migration `level_tiers` runs on staging or production. After it, a count above 0 is a value the old Worker wrote before the
 * new one was live (the portal reads it as its new tier), or a saved view too long to rename.
 *
 *   pnpm --filter @fxp/portal levels:count --env staging|production
 *   pnpm --filter @fxp/portal levels:count --local
 *
 * Prints counts only: no name, no email, no id. Needs wrangler signed in to the Cloudflare account (or CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in the process
 * environment), except with `--local`. Exit code 1 when the database cannot be read.
 */
import { releaseEnvOf } from "../src/lib/release-checks";
import { isEntry, runMain } from "./lib/staging-target";
import { configOf, d1Rows, releaseDatabases, wranglerRunner } from "./lib/release-target";
import type { Row } from "./lib/release-target";

export const OLD_LEVELS = ["Low semi pro", "Semi pro", "Low pro", "Mid pro"] as const;

/** A place a level is stored: `where` finds the rows with an old name (`?` stands for its text), and `rows` is the number of rows the place has. */
type Place = { place: string; table: string; only?: string; where: (level: string) => string };
/** A column that holds the level alone. Free text can be in any case, and "Semi Pro" itself is the new name. */
const column = (table: string, name: string, value = name): Place => ({
  place: `${table}.${name}`, table, where: level => `lower(trim(${value})) = '${level.toLowerCase()}'${level === "Semi pro" ? ` AND trim(${value}) <> 'Semi Pro'` : ""}`,
});
/** The fields of a stored document that hold a level, each alone: a letter's free text can be the same words. */
const inFields = (table: string, name: string, paths: readonly string[], only: string): Place => {
  const fields = paths.map(path => column(table, name, `CASE WHEN json_valid(${name}) THEN json_extract(${name}, '${path}') END`));
  return { place: `${table}.${name}`, table, only, where: level => fields.map(field => `(${field.where(level)})`).join(" OR ") };
};
/** The level as a whole JSON text inside a stored document. */
const inJson = (table: string, name: string, only: string): Place => ({ place: `${table}.${name}`, table, only, where: level => `instr(${name}, '"${level}"') > 0` });

export const PLACES: readonly Place[] = [
  column("opportunities", "level_tier"), column("partner_opportunities", "level_tier"), column("results", "level_tier"), column("results", "level_tag"),
  column("payment_plans", "playing_level"), column("plan_pathway", "window1_level"), column("plan_pathway", "window2_level"), column("player_markets", "level_tier"),
  column("player_contacts", "list_json.level", "CASE WHEN json_valid(list_json) THEN json_extract(list_json, '$.level') END"),
  { place: "player_views.query", table: "player_views", where: level => `instr('&' || query || '&', '&level=${level.replaceAll(" ", "+")}&') > 0` },
  inJson("plan_events", "detail_json", "kind IN ('market_added', 'market_updated', 'market_removed')"),
  inFields("payment_plans", "letter_snapshot_json", ["$.personalised.playingLevel", "$.pathway.nowLevel", "$.pathway.window1.level", "$.pathway.window2.level"], `letter_sent_at IS NULL AND NOT EXISTS (SELECT 1 FROM scheduled_sends s WHERE s.key = 'activation:letter:' || payment_plans.submission_id
    AND s.completed_at IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM plan_versions v WHERE v.submission_id = payment_plans.submission_id)`),
];

/** One SELECT per place: its rows, then the rows with each old name. */
export const placeSql = ({ place, table, only, where }: Place) =>
  `SELECT '${place}' AS place, COUNT(*) AS total, ${OLD_LEVELS.map((level, at) => `COALESCE(SUM(CASE WHEN ${where(level)} THEN 1 ELSE 0 END), 0) AS n${at}`).join(", ")} FROM ${table}${only ? ` WHERE ${only}` : ""}`;

export type Query = (sql: string) => Promise<Row[] | null>;
/** The report's lines, or null when the database could not be read. */
export async function levelsCount(query: Query, name: string): Promise<string[] | null> {
  const lines = [`Rows with an old level name (${name}). Read only: nothing was changed.`, "", `| Table and column | Rows | ${OLD_LEVELS.join(" | ")} | To rename |`, `|---|---|${OLD_LEVELS.map(() => "---|").join("")}---|`];
  let sum = 0;
  // D1 limits a compound SELECT to 5 terms.
  for (let at = 0; at < PLACES.length; at += 5) {
    const rows = await query(PLACES.slice(at, at + 5).map(placeSql).join(" UNION ALL "));
    if (!rows) return null;
    for (const row of rows) {
      const counts = OLD_LEVELS.map((_, index) => Number(row[`n${index}`])), total = counts.reduce((a, b) => a + b, 0);
      sum += total;
      lines.push(`| ${String(row.place)} | ${Number(row.total)} | ${counts.join(" | ")} | ${total} |`);
    }
  }
  return [...lines, "", `Total: ${sum}. "Semi pro" counts only the old spelling with a small p (now "Semi Pro").`,
    "Not counted, because the migration leaves them: letters already sent, the raw GHL copy (player_contacts.contact_json), and sentences in notices and opportunity requirements."];
}

if (isEntry(import.meta.url)) runMain(async () => {
  const args = process.argv.slice(2), local = args.includes("--local"), run = wranglerRunner();
  const failed = (message: string) => console.error(`The database could not be read: ${message}`);
  let lines: string[] | null;
  if (local) {
    lines = await levelsCount(async sql => {
      const result = await run(["d1", "execute", "portal-db-local", "--local", "--config", configOf("portal"), "--json", "--command", sql]);
      if (result.status !== 0) { failed(result.stderr || result.stdout); return null; }
      return (JSON.parse(result.stdout.replace(/^[^[{]*/, "")) as { results?: Row[] }[])[0]?.results ?? [];
    }, "local");
  } else {
    const env = releaseEnvOf(args), target = releaseDatabases(env).portal;
    lines = await levelsCount(sql => d1Rows(run, target, env, sql, failed), env);
  }
  if (!lines) return 1;
  console.log(lines.join("\n"));
  return 0;
});
