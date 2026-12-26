import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BANK_MIGRATION, BANK_SEED_JSON, bankFiles, readBankSheet } from "../scripts/opportunity-bank-sql";
import { sheetCountry, sheetPassportGroup, sheetPositions } from "../src/lib/opportunity-bank";
import { listBank } from "../src/server/opportunity-bank";
import { applyMigrationFile, openPortalDb, splitSql } from "./portal-db";

/**
 * Issue #462: migration 0097 adds the Opportunity Bank with its CHECKs and the 141 rows of the export. The generator is committed and idempotent: the xlsx gives the
 * committed migration and staging-seed JSON byte for byte. Countries map with 4 aliases (USA, Czechia, Hong Kong, Macau); FB, W and AM expand; "Any" and "All positions" are Any.
 */
const M0097 = "0097_opportunity_bank.sql";
const sheet = readBankSheet();
const text = (value: unknown) => value === null || value === undefined ? null : String(value).replace(/\s+/g, " ").trim() || null;

test("the generator is idempotent: the xlsx gives the committed migration and seed JSON byte for byte, twice", () => {
  const first = bankFiles(), second = bankFiles();
  assert.equal(first.migration, second.migration);
  assert.equal(first.json, second.json);
  assert.equal(readFileSync(BANK_MIGRATION, "utf8"), first.migration, "migrations/0097_opportunity_bank.sql is what the generator writes");
  assert.equal(readFileSync(BANK_SEED_JSON, "utf8"), first.json, "scripts/lib/opportunity-bank-rows.json is what the generator writes");
  assert.equal(sheet.length, 141);
  assert.equal(splitSql(first.migration).filter(statement => statement.startsWith("INSERT")).length, 141, "one INSERT per row, even with ';' inside the text");
});

test("the export's country names map to ISO-2, with the 4 aliases", () => {
  assert.equal(sheetCountry("USA"), "US");
  assert.equal(sheetCountry("Czechia"), "CZ");
  assert.equal(sheetCountry("Hong Kong"), "HK");
  assert.equal(sheetCountry("Macau"), "MO");
  assert.equal(sheetCountry("Faroe Islands"), "FO");
  assert.equal(sheetCountry("Laos"), "LA");
  assert.throws(() => sheetCountry("Atlantis"), /Unknown country/);
  const names = [...new Set(sheet.map(row => String(row.Country)))];
  assert.equal(names.length, 29);
  for (const name of ["USA", "Czechia", "Hong Kong", "Macau"]) assert.ok(names.includes(name), `${name} is in the export`);
});

test("positions: FB is RB and LB, W is RW and LW, AM is CAM, the rest as they are; Any and All positions are an empty list; no 4-position limit", () => {
  assert.deepEqual(sheetPositions("FB"), ["RB", "LB"]);
  assert.deepEqual(sheetPositions("W"), ["RW", "LW"]);
  assert.deepEqual(sheetPositions("AM"), ["CAM"]);
  assert.deepEqual(sheetPositions("ST; CB; GK; CM"), ["ST", "CB", "GK", "CM"]);
  assert.deepEqual(sheetPositions("Any"), []);
  assert.deepEqual(sheetPositions("All positions"), []);
  assert.deepEqual(sheetPositions("ST; W; CM; AM; CB; GK"), ["ST", "RW", "LW", "CM", "CAM", "CB", "GK"], "7 codes: no limit");
  assert.deepEqual(sheetPositions("W; FB; W"), ["RW", "LW", "RB", "LB"], "repeats dropped");
  assert.throws(() => sheetPositions("Libero"), /Unknown position/);
  assert.equal(sheetPassportGroup("Asian/OFC slot"), "asian_ofc_slot");
  assert.throws(() => sheetPassportGroup("Maybe"), /Unknown passport group/);
});

test("migration 0097: 141 active rows that match the xlsx, region derived, and the CHECKs refuse bad rows", async () => {
  const { proxy, database } = await openPortalDb("0096_filming_guide.sql");
  try {
    await applyMigrationFile(database, M0097);
    const rows = await listBank(database);
    assert.equal(rows.length, 141);
    assert.equal(rows.filter(row => !row.archived).length, 141, "every seed row is active");
    assert.deepEqual(rows.map(row => row.id), sheet.map((_, index) => `bank-${String(index + 1).padStart(3, "0")}`), "ids bank-001 to bank-141 in the export's order");
    sheet.forEach((record, index) => {
      const row = rows[index], where = `${row.id}`;
      assert.equal(row.country, sheetCountry(String(record.Country)), where);
      assert.equal(row.league, text(record["League / tier"]), where);
      assert.deepEqual(row.positions, sheetPositions(String(record.Positions)), where);
      assert.equal(row.passportRule, text(record["Passport rule"]), where);
      assert.equal(row.passportGroup, sheetPassportGroup(String(record["Passport group"])), where);
      assert.equal(row.pay, text(record.Pay), where);
      assert.equal(row.perks, text(record.Perks), where);
      assert.equal(row.requirements, text(record.Requirements), where);
      assert.equal(row.timing, text(record["Timing / signing"]), where);
      assert.ok(row.region, `${where}: every export country is in one of the 8 regions`);
    });
    const byCountry = (code: string) => rows.filter(row => row.country === code);
    for (const code of ["US", "CZ", "HK", "MO"]) assert.ok(byCountry(code).length > 0, `${code} rows exist`);
    assert.equal(byCountry("HK")[0].region, "target_asia");
    assert.equal(byCountry("US")[0].region, "target_north_america");
    assert.equal(byCountry("CZ")[0].region, "target_central_eastern_europe");
    const anyRows = sheet.map((record, index) => [String(record.Positions), rows[index]] as const).filter(([positions]) => /^(any|all positions)$/i.test(positions));
    assert.ok(anyRows.length >= 2, "the export has Any and All positions rows");
    for (const [, row] of anyRows) assert.deepEqual(row.positions, []);
    const nulls = await database.prepare("SELECT sum(perks IS NULL) perks, sum(requirements IS NULL) requirements, sum(timing IS NULL) timing FROM opportunity_bank").first<Record<string, number>>();
    assert.deepEqual({ ...nulls }, { perks: 32, requirements: 29, timing: 58 }, "blank cells stay NULL");

    const insert = (patch: Record<string, string | null>) => {
      const row = { id: "x", country: "SE", league: "Div 2", positions_json: "[]", passport_rule: "Open", passport_group: "open_non_eu", pay: "SEK 1", perks: null, requirements: null, timing: null, ...patch };
      return database.prepare(`INSERT INTO opportunity_bank(id,country,league,positions_json,passport_rule,passport_group,pay,perks,requirements,timing,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'t','t')`)
        .bind(row.id, row.country, row.league, row.positions_json, row.passport_rule, row.passport_group, row.pay, row.perks, row.requirements, row.timing).run();
    };
    await insert({ id: "ok-1" });
    await assert.rejects(insert({ id: "bad-country", country: "SWE" }), "country is 2 letters");
    await assert.rejects(insert({ id: "bad-lower", country: "se" }), "country is upper case");
    await assert.rejects(insert({ id: "bad-group", passport_group: "eu" }), "passport group is one of the 5");
    await assert.rejects(insert({ id: "bad-league", league: "x".repeat(61) }), "league is at most 60");
    await assert.rejects(insert({ id: "blank-league", league: "  " }), "league is required");
    await assert.rejects(insert({ id: "bad-rule", passport_rule: "x".repeat(121) }), "passport rule is at most 120");
    await assert.rejects(insert({ id: "bad-pay", pay: "x".repeat(81) }), "pay is at most 80");
    await assert.rejects(insert({ id: "bad-perks", perks: "x".repeat(121) }), "perks is at most 120");
    await assert.rejects(insert({ id: "bad-req", requirements: "x".repeat(201) }), "requirements is at most 200");
    await assert.rejects(insert({ id: "bad-timing", timing: "x".repeat(81) }), "timing is at most 80");
    await assert.rejects(insert({ id: "bad-json", positions_json: "ST" }), "positions is a JSON list");
    await assert.rejects(insert({ id: "bad-json-object", positions_json: "{}" }), "positions is a JSON list, not an object");
  } finally { await proxy.dispose(); }
});
