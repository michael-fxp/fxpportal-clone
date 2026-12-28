/**
 * Local QA only (issue #844), in the local D1 only (`wrangler d1 execute --local`, never --remote). Run `db:migrate:local` first, and start the dev server in no-key mode
 * (`.agent/skills/fxp-qa/scripts/dev-no-key.sh` or the verify skill's launch.mjs): GHL is read-only there, so a level save skips GHL and writes the portal only.
 * Marks the player seed applied (so the Players list shows rows) and adds five made-up Active players with a GHL contact copy (built with the portal's own `importContact`, as a sync writes it), so Player Detail and the saves read them:
 *
 *   qa-lvl-ann  GHL Semi Pro, saved range Entry Semi Pro to Semi Pro        shows Entry Semi Pro to Semi Pro
 *   qa-lvl-bo   GHL text "Low Semi-Pro to Mid Semi-Pro", nothing saved      shows Entry Semi Pro to Semi Pro (read from GHL text)
 *   qa-lvl-cy   GHL Entry Pro, saved range Entry Semi Pro to Semi Pro       shows Entry Pro (the saved range no longer ends at the level)
 *   qa-lvl-dee  no level                                                     Level not set
 *   qa-lvl-ed   GHL Semi Pro, nothing saved                                  shows Semi Pro, as before
 *
 *   pnpm --filter @fxp/portal exec tsx scripts/verify/level-range-seed.ts       Safe to run again: it replaces these rows.
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { contactRow, importContact } from "../../src/lib/player-import";
import { PLAYING_LEVEL_FIELD_ID, matchFieldDefs } from "../../src/lib/players";
import type { GhlContact, GhlField } from "../../src/lib/players";

const wrangler = resolve("node_modules/.bin/wrangler"), at = new Date().toISOString(), quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const FIELDS: GhlField[] = [
  { id: PLAYING_LEVEL_FIELD_ID, name: "What level are you currently playing?", fieldKey: "contact.application_playing_level", dataType: "SINGLE_OPTIONS" },
  { id: "qa-lvl-pos", name: "Primary Position", fieldKey: "contact.primary_position", dataType: "TEXT" },
];
const PLAYERS: { id: string; first: string; last: string; level: string; saved?: [string, string] }[] = [
  { id: "qa-lvl-ann", first: "QA Ann", last: "Range", level: "Semi Pro", saved: ["Entry Semi Pro", "Semi Pro"] },
  { id: "qa-lvl-bo", first: "QA Bo", last: "Ghltext", level: "Low Semi-Pro to Mid Semi-Pro" },
  { id: "qa-lvl-cy", first: "QA Cy", last: "Moved", level: "Entry Pro", saved: ["Entry Semi Pro", "Semi Pro"] },
  { id: "qa-lvl-dee", first: "QA Dee", last: "Nolevel", level: "" },
  { id: "qa-lvl-ed", first: "QA Ed", last: "Single", level: "Semi Pro" },
];

// The Players list shows rows only once the seed is marked applied.
const statements = [`INSERT OR IGNORE INTO player_seed (id, apply_id, applied_by, applied_at) VALUES (1, 'qa-seed', 'qa-seed', ${quote(at)});`, ...FIELDS.map(field => `INSERT OR REPLACE INTO ghl_fields (id, field_key, name, data_type, updated_at) VALUES (${quote(field.id)},${quote(field.fieldKey ?? field.id)},${quote(field.name ?? "")},${quote(field.dataType ?? "")},${quote(at)});`)];
for (const player of PLAYERS) {
  const email = `${player.id}@example.test`;
  const contact: GhlContact = { id: player.id, firstName: player.first, lastName: player.last, email, tags: ["pro_pathway", "shortlist_completed"],
    customFields: [{ id: "qa-lvl-pos", value: "ST" }, ...(player.level ? [{ id: PLAYING_LEVEL_FIELD_ID, value: player.level }] : [])] };
  const imported = importContact(contact, matchFieldDefs(FIELDS), FIELDS), row = contactRow(imported);
  statements.push(`DELETE FROM player_level_ranges WHERE contact_id = ${quote(player.id)};`, `DELETE FROM player_contacts WHERE contact_id = ${quote(player.id)};`,
    `INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at)
      VALUES (${quote(player.id)},${quote(player.first)},${quote(player.last)},${quote(email)},'active',${quote(row.list)},${quote(JSON.stringify(imported.copy))},${quote(at)},'qa-seed',${quote(at)},${quote(at)});`);
  if (player.saved) statements.push(`INSERT INTO player_level_ranges (contact_id, level_from, level_to, updated_at, updated_by) VALUES (${quote(player.id)},${quote(player.saved[0])},${quote(player.saved[1])},${quote(at)},'qa-seed');`);
}
execFileSync(wrangler, ["d1", "execute", "portal-db-local", "--local", "--command", statements.join("\n")], { stdio: ["ignore", "ignore", "inherit"] });
console.log(`Seeded ${PLAYERS.length} made-up level players (qa-lvl-*) in the local D1.`);
