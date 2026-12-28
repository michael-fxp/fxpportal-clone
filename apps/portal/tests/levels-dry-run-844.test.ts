import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { dryRun, fileRange, fileRows, main, nameKey, namesCsv, report } from "../scripts/levels-dry-run";
import type { StoredPlayer } from "../scripts/levels-dry-run";
import { PORTAL_DIR, wranglerRunner } from "../scripts/lib/release-target";
import type { Runner } from "../scripts/lib/release-target";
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

test("review: the stored level is the GHL tier, else the plan's, before it is compared (decision 8)", () => {
  const csv = "Name,Level\nIvy Plan,Mid Semi-Pro\nJo Plan,Low Semi-Pro\nKit None,Amateur\n";
  const result = dryRun(fileRows(csv), [player("c1", "Ivy Plan", "", { plan: "Semi Pro" }), player("c2", "Jo Plan", "", { plan: "Semi Pro" }), player("c3", "Kit None")]);
  assert.deepEqual(result.rows.map(row => [row.stored && rangeLabel(row.stored), row.differs]), [["Semi Pro", false], ["Semi Pro", true], [null, false]]);
  assert.equal(result.counts.noStoredLevel, 1, "only the player with neither a GHL nor a plan level");
});

/** A wrangler stand-in: the player list, the plan levels and the saved ranges, or a failure whose output names a player. */
const fakeWrangler = (failWith?: string): Runner => async args => {
  const sql = args[args.length - 1];
  if (failWith) return { status: 1, stdout: failWith, stderr: failWith };
  const results = sql.includes("FROM player_contacts") ? [{ contact_id: "c1", first_name: "Lia", last_name: "Plan", name: "Lia Plan", level: null, level_from: null }]
    : sql.includes("payment_plans") ? [{ id: "s1", ghl_contact_id: "c1", playing_level: "Semi Pro" }] : [];
  return { status: 0, stdout: JSON.stringify([{ results }]), stderr: "" };
};
async function quietly<T>(run: () => Promise<T>): Promise<{ value: T; printed: string }> {
  const lines: string[] = [], { log, error } = console;
  console.log = (...parts: unknown[]) => { lines.push(parts.join(" ")); };
  console.error = (...parts: unknown[]) => { lines.push(parts.join(" ")); };
  try { return { value: await run(), printed: lines.join("\n") }; } finally { Object.assign(console, { log, error }); }
}

test("review: the run prints fixed messages, never wrangler's output, and wrangler writes no log file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "levels-dry-run-")), csv = join(dir, "levels.csv");
  try {
    writeFileSync(csv, "Name,Level\nLia Plan,Mid Semi-Pro\n");
    const failed = await quietly(() => main([csv, "--out", join(dir, "names.csv"), "--local"], fakeWrangler("Error near Lia Plan, Mid Semi-Pro")));
    assert.equal(failed.value, 1);
    assert.ok(!failed.printed.includes("Lia"), failed.printed);
    assert.equal(existsSync(join(dir, "names.csv")), false);
    const ran = await quietly(() => main([csv, "--out", join(dir, "names.csv"), "--local"], fakeWrangler()));
    assert.equal(ran.value, 0);
    assert.ok(!ran.printed.includes("Lia"), ran.printed);
    assert.match(ran.printed, /Matched player whose stored level differs \| 0 \|/, "the plan's Semi Pro is the stored level");
    // The real runner hands wrangler WRANGLER_WRITE_LOGS=false.
    const bin = join(dir, "env.sh");
    writeFileSync(bin, "#!/bin/sh\nprintf '%s' \"$WRANGLER_WRITE_LOGS\"\n");
    chmodSync(bin, 0o755);
    assert.equal((await wranglerRunner(bin)(["d1"])).stdout, "false");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("review: --out is checked by its real path, created new only, and readable by its owner only", async () => {
  const dir = mkdtempSync(join(tmpdir(), "levels-dry-run-")), csv = join(dir, "levels.csv"), inRepo = mkdtempSync(join(PORTAL_DIR, ".dry-run-out-"));
  try {
    writeFileSync(csv, "Name,Level\nLia Plan,Mid Semi-Pro\n");
    symlinkSync(inRepo, join(dir, "link"));
    const linked = await quietly(() => main([csv, "--out", join(dir, "link", "names.csv"), "--local"], fakeWrangler()));
    assert.equal(linked.value, 1, "a folder that links into the repository is the repository");
    assert.equal(existsSync(join(inRepo, "names.csv")), false);
    writeFileSync(join(dir, "taken.csv"), "keep");
    assert.equal((await quietly(() => main([csv, "--out", join(dir, "taken.csv"), "--local"], fakeWrangler()))).value, 1);
    assert.equal(readFileSync(join(dir, "taken.csv"), "utf8"), "keep", "an existing file is never overwritten");
    symlinkSync(join(inRepo, "planted.csv"), join(dir, "planted.csv"));
    assert.equal((await quietly(() => main([csv, "--out", join(dir, "planted.csv"), "--local"], fakeWrangler()))).value, 1);
    assert.equal(existsSync(join(inRepo, "planted.csv")), false, "a symlink at the name is not written through");
    assert.equal((await quietly(() => main([csv, "--out", join(dir, "names.csv"), "--local"], fakeWrangler()))).value, 0);
    assert.equal(statSync(join(dir, "names.csv")).mode & 0o777, 0o600);
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(inRepo, { recursive: true, force: true }); }
});

test("review 2: a failed read of the saved ranges counts as none only when the table is not there; any other failure exits 1 before the report", async () => {
  const dir = mkdtempSync(join(tmpdir(), "levels-dry-run-")), csv = join(dir, "levels.csv");
  /** The saved-ranges read fails; the table check answers `table` (the table is there, or not) or fails too. */
  const rangesFail = (table: "there" | "absent" | "fail"): Runner => async args => {
    const sql = args[args.length - 1];
    if (sql.includes("FROM player_level_ranges")) return { status: 1, stdout: "", stderr: "network" };
    if (sql.includes("sqlite_master")) return table === "fail" ? { status: 1, stdout: "", stderr: "network" } : { status: 0, stdout: JSON.stringify([{ results: table === "there" ? [{ name: "player_level_ranges" }] : [] }]), stderr: "" };
    return fakeWrangler()(args);
  };
  try {
    writeFileSync(csv, "Name,Level\nLia Plan,Mid Semi-Pro\n");
    for (const table of ["there", "fail"] as const) {
      const out = join(dir, `names-${table}.csv`), run = await quietly(() => main([csv, "--out", out, "--local"], rangesFail(table)));
      assert.equal(run.value, 1, `table ${table}: a transient failure exits non-zero`);
      assert.equal(existsSync(out), false, `table ${table}: no report without the saved ranges`);
      assert.doesNotMatch(run.printed, /Level dry run/);
    }
    const out = join(dir, "names-absent.csv"), absent = await quietly(() => main([csv, "--out", out, "--local"], rangesFail("absent")));
    assert.equal(absent.value, 0, "before migration 0143 there is no saved range anywhere");
    assert.ok(existsSync(out));
    assert.match(absent.printed, /No saved ranges/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
