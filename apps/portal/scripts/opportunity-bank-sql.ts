/**
 * Issue #462: writes migration 0097 (the Opportunity Bank table and its seed rows) and the staging seed's copy of the rows from the Opportunity Bank export.
 * Run once from apps/portal; running it again on the same xlsx writes the same bytes (tests/opportunity-bank-migration.test.ts checks it).
 *
 *   pnpm exec tsx scripts/opportunity-bank-sql.ts           writes both files
 *   pnpm exec tsx scripts/opportunity-bank-sql.ts --check   fails when either file differs from what the xlsx gives
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import * as XLSX from "xlsx";
import { bankMigrationSql, bankRowsFromSheet } from "../src/lib/opportunity-bank";
import type { BankSeedRow, SheetRecord } from "../src/lib/opportunity-bank";
import { isEntry, runMain } from "./lib/staging-target";

const ROOT = resolve(import.meta.dirname, "..");
export const BANK_XLSX = resolve(ROOT, "../../docs/references/FXP_Opportunity_Bank_Portal_Export.xlsx");
export const BANK_MIGRATION = resolve(ROOT, "migrations/0097_opportunity_bank.sql");
export const BANK_SEED_JSON = resolve(ROOT, "scripts/lib/opportunity-bank-rows.json");

/** The export's one sheet, as rows. */
export function readBankSheet(path = BANK_XLSX): SheetRecord[] {
  const book = XLSX.read(readFileSync(path));
  return XLSX.utils.sheet_to_json<SheetRecord>(book.Sheets[book.SheetNames[0]], { defval: null });
}
/** The two files' text from the xlsx. */
export function bankFiles(path = BANK_XLSX): { rows: BankSeedRow[]; migration: string; json: string } {
  const rows = bankRowsFromSheet(readBankSheet(path));
  return { rows, migration: bankMigrationSql(rows), json: `${JSON.stringify(rows, null, 2)}\n` };
}

if (isEntry(import.meta.url)) runMain(async () => {
  const { rows, migration, json } = bankFiles();
  if (process.argv.includes("--check")) {
    const same = readFileSync(BANK_MIGRATION, "utf8") === migration && readFileSync(BANK_SEED_JSON, "utf8") === json;
    console.log(same ? `Up to date: ${rows.length} rows.` : "Out of date: run without --check.");
    return same ? 0 : 1;
  }
  writeFileSync(BANK_MIGRATION, migration);
  writeFileSync(BANK_SEED_JSON, json);
  console.log(`Wrote ${rows.length} rows to migrations/0097_opportunity_bank.sql and scripts/lib/opportunity-bank-rows.json.`);
  return 0;
});
