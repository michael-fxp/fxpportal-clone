import assert from "node:assert/strict";
import test from "node:test";
import { dryRun, fileRange, fileRows, nameKey, namesCsv, report } from "../scripts/levels-dry-run";
import type { StoredPlayer } from "../scripts/levels-dry-run";
import { rangeLabel } from "../src/lib/levels";

/* Issue #844 slice B: the dry run of the marked levels file. Made-up names only. */
const label = (text: string) => { const range = fileRange(text); return range ? rangeLabel(range) : null; };

test("file level names map to portal names by decisions 16 and 17; anything else has no portal name", () => {
  assert.equal(label("Low Semi-Pro to Mid Semi-Pro"), "Entry Semi Pro to Semi Pro");
  assert.equal(label("Mid Semi-Pro to High Semi-Pro"), "Semi Pro to High Semi Pro");
  assert.equal(label("High Semi-Pro to Low Pro"), "High Semi Pro to Entry Pro");
  assert.equal(label("Academy to Low Semi-Pro"), "High Amateur to Entry Semi Pro", "Academy is High Amateur in the file");
  assert.equal(label("Amateur to Low Semi-Pro"), "Amateur to Entry Semi Pro");
  assert.equal(label("mid  semi pro"), "Semi Pro");
  assert.equal(label("Low Pro"), "Entry Pro");
  assert.equal(label("Semi Pro"), null, "a portal name is not a file name");
  assert.equal(label("Mid Semi-Pro to Low Semi-Pro"), null, "a range that goes down");
  assert.equal(label(""), null);
});

test("names match whole, ignoring case, spaces and accents; never a close match", () => {
  assert.equal(nameKey("  José  da Silva "), nameKey("jose DaSilva"));
  assert.notEqual(nameKey("Jose Silva"), nameKey("Jose da Silva"));
});

const player = (contact_id: string, name: string, level = "", extra: Partial<StoredPlayer> = {}): StoredPlayer => ({ contact_id, first_name: name.split(" ")[0], last_name: name.split(" ").slice(1).join(" "), name, level, level_from: null, ...extra });

test("the five counts and their overlaps, from a made-up file; names stay out of the printed report", () => {
  const csv = `\uFEFFFull Name,Marked level\r\nAda Example,Low Semi-Pro to Mid Semi-Pro\r\n"Bo Sample, Jr",Mid Semi-Pro\r\nCy Twin,Low Pro\r\nDee Nobody,Amateur\r\nÉva Accent,High Semi-Pro\r\nFay Odd,Pro-ish\r\nGus Same,Mid Semi-Pro\r\nHal Ranged,Low Semi-Pro to Mid Semi-Pro\r\n`;
  const players = [
    player("c1", "Ada Example", "Semi Pro"),
    player("c2", "Bo Sample, Jr", "Entry Semi Pro"),
    player("c3", "Cy Twin"), player("c4", "Cy Twin", "Entry Pro"),
    player("c5", "Eva Accent"),
    player("c6", "Fay Odd", "Amateur"),
    player("c7", "Gus Same", "Semi Pro"),
    player("c8", "Hal Ranged", "Semi Pro", { saved_from: "Entry Semi Pro", saved_to: "Semi Pro" }),
  ];
  const result = dryRun(fileRows(csv), players);
  assert.deepEqual(result.counts, { one: 6, none: 1, many: 1, noPortalName: 1, differs: 2, noStoredLevel: 1 });
  assert.deepEqual(result.rows.filter(row => row.differs).map(row => row.contactIds[0]), ["c1", "c2"], "Hal's saved range equals the file; Gus's single level equals it");
  const printed = report(result, "local").join("\n");
  for (const name of ["Ada", "Bo Sample", "Cy Twin", "Dee", "Accent", "Fay", "Gus", "Hal"]) assert.ok(!printed.includes(name), `${name} not printed`);
  assert.match(printed, /Match one player \| 6 \|/);
  assert.match(printed, /of the 1 rows with no portal name, 1 match one player, 0 match none and 0 match more than one/);
  const names = namesCsv(result).split("\n");
  assert.equal(names[0], "Line,Name,File level,Portal level,Match,Contact IDs,Stored level,Differs");
  assert.equal(names[2], `3,"Bo Sample, Jr",Mid Semi-Pro,Semi Pro,one,c2,Entry Semi Pro,yes`);
});

test("columns by header word or by name; a file without them is refused", () => {
  assert.deepEqual(fileRows("Player,Grade\nAda Example,Amateur\n", { name: "player", level: "grade" }), [{ line: 2, name: "Ada Example", level: "Amateur" }]);
  assert.throws(() => fileRows("Player,Grade\nAda Example,Amateur\n"), /name column and a level column/);
});
