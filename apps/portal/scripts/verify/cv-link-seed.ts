/**
 * Local QA only (issue #652), in the local D1 and R2 only (`wrangler d1 execute --local` and `wrangler r2 object put --local`, never --remote). Run `db:migrate:local`, `verify:cv-import-seed`
 * (the admin and the six made-up players) and `verify:cv-link-stub` first. For those players it adds what the switch needs as preconditions:
 * the player's contact copy (`contact_json`, `list_json`, `ghl_fields`) built from the stub's GHL contacts with the portal's own `importContact`, so an update reads the copy as production does,
 * and an approved CV for four of them with its PDF in the local bucket. Plus one portal-only player (`skipped-qa-1`).
 *
 *   qa-cv-ann, qa-cv-bo, qa-cv-dee  portal CV (Drive file, Drive open link, Google Doc link): would switch (qa-cv-bo's saved positions break the rule: it switches all the same;
 *                                   start the stub with CV_LINK_STUB_REFUSE=qa-cv-dee to see a player GHL refuses skipped and listed)
 *   qa-cv-cy                        legacy CV with no partner copy: skipped, no partner copy
 *   qa-cv-ed                        portal CV, CV Link already the portal link (the stub's origin): skipped, already switched
 *   qa-cv-fi                        no CV: skipped, no portal CV
 *   skipped-qa-1                    portal-only player GHL never had: skipped, not in GHL
 *
 *   pnpm --filter @fxp/portal verify:cv-link-seed        (stub on port 4652: CV_LINK_STUB_PORT). Safe to run again.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { contactRow, importContact } from "../../src/lib/player-import";
import { readPlayerContacts } from "../../src/server/ghl";
import { CV_IMPORT_PLAYERS } from "./cv-import-players";

const port = Number(process.env.CV_LINK_STUB_PORT ?? 4652), wrangler = resolve("node_modules/.bin/wrangler"), at = new Date().toISOString(), quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const KIND: Record<string, "portal" | "legacy" | "none"> = { "qa-cv-ann": "portal", "qa-cv-bo": "portal", "qa-cv-dee": "portal", "qa-cv-cy": "legacy", "qa-cv-ed": "portal", "qa-cv-fi": "none" };

const { contacts, defs, fields } = await readPlayerContacts({ token: "stub", locationId: "stub", contactType: "player", baseUrl: `http://127.0.0.1:${port}` });
const dir = mkdtempSync(join(tmpdir(), "fxp-cv-link-seed-"));
const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
doc.addPage([595, 842]).drawText("Made-up CV (local QA, issue #652)", { x: 50, y: 780, size: 18, font });
const pdf = join(dir, "cv.pdf");
writeFileSync(pdf, await doc.save());

const statements: string[] = [];
statements.push(...fields.map(field => `INSERT INTO ghl_fields (id, field_key, name, data_type, updated_at) VALUES (${quote(field.id)},${quote(field.fieldKey || field.id)},${quote(field.name ?? "")},${quote(field.dataType ?? "")},${quote(at)})
  ON CONFLICT (id) DO UPDATE SET field_key = excluded.field_key, name = excluded.name, data_type = excluded.data_type, updated_at = excluded.updated_at;`));
for (const contact of contacts) {
  const imported = importContact(contact, defs, fields), row = contactRow(imported);
  statements.push(`UPDATE player_contacts SET first_name = ${quote(row.first)}, last_name = ${quote(row.last)}, email = ${quote(row.email)}, list_json = ${quote(row.list)}, contact_json = ${quote(JSON.stringify(imported.copy))}, contact_copied_at = ${quote(at)}, updated_at = ${quote(at)} WHERE contact_id = ${quote(contact.id)};`);
}
for (const player of CV_IMPORT_PLAYERS) {
  const kind = KIND[player.contactId];
  statements.push(`DELETE FROM player_cvs WHERE contact_id = ${quote(player.contactId)}; DELETE FROM player_cv_events WHERE contact_id = ${quote(player.contactId)}; DELETE FROM player_cv_answers WHERE contact_id = ${quote(player.contactId)};`);
  if (kind === "none") continue;
  const key = `cv/${player.contactId}/${"a".repeat(32)}.pdf`;
  statements.push(`INSERT INTO player_cvs (contact_id, player_account_id, player_name, source, status, file_key, file_name, approved_at, created_at, updated_at) VALUES (${quote(player.contactId)},${quote(player.id)},${quote(`${player.first} ${player.last}`)},${kind === "portal" ? "'generated'" : "'own'"},'approved',${quote(key)},'cv.pdf',${quote(at)},${quote(at)},${quote(at)});`);
  statements.push(`INSERT INTO player_cv_events (contact_id, actor_account_id, from_status, to_status, note, created_at) VALUES (${quote(player.contactId)},'qa-cv-admin','ready_for_player','approved',NULL,${quote(at)});`);
  if (kind === "portal") statements.push(`INSERT INTO player_cv_answers (contact_id, answers, portal_flow, updated_at) VALUES (${quote(player.contactId)},'{}',1,${quote(at)});`);
  execFileSync(wrangler, ["r2", "object", "put", `portal-files/${key}`, "--local", "--file", pdf, "--content-type", "application/pdf"], { stdio: ["ignore", "ignore", "inherit"] });
}
// A portal-only player: an approval with GHL read-only stores a `skipped-` contact ID that GHL never had.
statements.push(`INSERT OR REPLACE INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at) VALUES ('skipped-qa-1','QA Gus','Portalonly','qa-gus@example.test','onboarding',${quote(JSON.stringify({ name: "QA Gus Portalonly", window: "Single", cvUrl: "" }))},'portal-approval',${quote(at)},${quote(at)});`);
execFileSync(wrangler, ["d1", "execute", "portal-db-local", "--local", "--command", statements.join("\n")], { stdio: ["ignore", "ignore", "inherit"] });
console.log(`Seeded ${contacts.length} contact copies, ${Object.values(KIND).filter(kind => kind !== "none").length} approved CVs with their PDFs and one portal-only player in the local D1 and R2.`);
