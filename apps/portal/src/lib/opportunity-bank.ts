import { z } from "zod";
import { phoneCountries } from "@fxp/design-system/phone";
import { POSITIONS } from "./field-lists";
import { REGIONS } from "./regions";
import type { Region } from "./regions";
import { OPPORTUNITY_POSITIONS_MAX, blankOpportunityDraft } from "./opportunities";
import type { OpportunityDraft, OpportunityStatus, PassportRequirement } from "./opportunities";

/**
 * Issue #462: the Opportunity Bank. Recruitment's research on clubs that look for players (country, league, positions, passport rules, pay, perks, requirements, timing),
 * from the Opportunity Bank export (`docs/references/FXP_Opportunity_Bank_Portal_Export.xlsx`). Staff only (`opportunities.manage`): the bank holds pay, so no player,
 * partner or Home code reads it (tests/opportunity-bank-guard.test.ts). It is not the Opportunities log (`lib/opportunities.ts`), which players read.
 * Pure: shared by the page, the API, the migration generator (`scripts/opportunity-bank-sql.ts`) and the tests.
 */

export const BANK_PASSPORT_GROUPS = [
  { value: "open_non_eu", label: "Open to non-EU" },
  { value: "eu_required", label: "EU required" },
  { value: "locals_only", label: "Locals only" },
  { value: "asian_ofc_slot", label: "Asian/OFC slot" },
  { value: "not_stated", label: "Not stated" },
] as const;
export type BankPassportGroup = typeof BANK_PASSPORT_GROUPS[number]["value"];
export const passportGroupLabel = (value: string) => BANK_PASSPORT_GROUPS.find(group => group.value === value)?.label ?? value;

/** The length caps (decision 4); the migration's CHECKs use the same numbers. */
export const BANK_CAPS = { league: 60, passportRule: 120, pay: 80, perks: 120, requirements: 200, timing: 80 } as const;

/**
 * Issue #482: the Opportunities log row a bank row was last published to (`opportunities.bank_id`), or null. `live`: open and not archived, which blocks a second publish
 * (decision 11) and makes the archive dialog warn (decision 12).
 */
export type BankPublished = { opportunityId: string; status: OpportunityStatus; archived: boolean; live: boolean };
/** One bank row as the page shows it. `positions` empty means Any position. `region` is derived from the country (never stored). */
export type BankRow = {
  id: string; country: string; region: Region | null; league: string; positions: string[]; passportRule: string; passportGroup: BankPassportGroup; pay: string;
  perks: string | null; requirements: string | null; timing: string | null; archived: boolean;
  /** Issue #482. Optional so the seed rows and older callers need not set it; the page reads null as not published. */ published?: BankPublished | null;
};

export const regionLabel = (region: Region | null) => REGIONS.find(item => item.value === region)?.label ?? "No region";
/** "Any" for an empty list, else the codes: "ST, CB". */
export const bankPositionsText = (positions: readonly string[]) => positions.length ? positions.join(", ") : "Any";

/** Words that mark a club name in the League field. A warning only: the bank is staff-only, but the League should name the league (as on the Opportunities log). */
export { looksLikeClub } from "./opportunities";
export const CLUB_NAME_WARNING = "This looks like a club name. Enter the league or tier.";

const required = (what: string, max: number) => z.string({ message: `Enter the ${what}.` }).trim().min(1, `Enter the ${what}.`).max(max, `Keep the ${what} to ${max} characters.`);
const optional = (what: string, max: number) => z.string().trim().max(max, `Keep the ${what} to ${max} characters.`).nullish().transform(value => value || null);
const COUNTRY_CODES = new Set(phoneCountries.map(country => country.iso.toUpperCase()));

/** The add and edit body. Archive and restore are their own PATCH `{ archived }`. */
export const bankSchema = z.strictObject({
  country: z.string({ message: "Choose the country." }).trim().transform(value => value.toUpperCase()).refine(value => COUNTRY_CODES.has(value), "Choose the country."),
  league: required("league or tier", BANK_CAPS.league),
  positions: z.array(z.enum(POSITIONS, { message: "Choose a listed position." }), { message: "Choose the positions, or none for Any." }).transform(values => [...new Set(values)]),
  passportRule: required("passport rule", BANK_CAPS.passportRule),
  passportGroup: z.enum(BANK_PASSPORT_GROUPS.map(group => group.value) as [BankPassportGroup, ...BankPassportGroup[]], { message: "Choose the passport group." }),
  pay: required("pay", BANK_CAPS.pay),
  perks: optional("perks", BANK_CAPS.perks),
  requirements: optional("requirements", BANK_CAPS.requirements),
  timing: optional("timing", BANK_CAPS.timing),
});
export type BankInput = z.infer<typeof bankSchema>;

/** The positions of a stored row: the JSON list of known codes; anything else is Any (empty). */
export function storedBankPositions(json: string | null | undefined): string[] {
  try {
    const value = JSON.parse(json ?? "[]") as unknown;
    return Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && (POSITIONS as readonly string[]).includes(item)))] : [];
  } catch { return []; }
}

/* ---------- The table's search, filters and sorting (the browser filters all rows: 141 at launch) ---------- */

/** What the search matches: the text columns, the country name and the region label. */
export const bankSearchText = (row: BankRow) =>
  [countryLabel(row.country), row.country, regionLabel(row.region), row.league, bankPositionsText(row.positions), row.passportRule, passportGroupLabel(row.passportGroup), row.pay, row.perks, row.requirements, row.timing]
    .filter(Boolean).join(" ");

export const BANK_STATUS_FILTERS = [{ value: "active", label: "Active" }, { value: "archived", label: "Archived" }, { value: "all", label: "All" }] as const;
/** Each filter: "" passes every row. Position: a row for Any position passes every position. Status: Active is the default. */
export const BANK_FILTERS = {
  region: (row: BankRow, value: string) => row.region === value,
  passportGroup: (row: BankRow, value: string) => row.passportGroup === value,
  position: (row: BankRow, value: string) => !row.positions.length || row.positions.includes(value),
  country: (row: BankRow, value: string) => row.country === value,
  status: (row: BankRow, value: string) => value === "all" || (value === "archived" ? row.archived : !row.archived),
} satisfies Record<string, (row: BankRow, value: string) => boolean>;
export const BANK_DEFAULT_FILTERS = { region: "", passportGroup: "", position: "", country: "", status: "active" };

const text = (a: string | null, b: string | null) => (a ?? "").localeCompare(b ?? "", "en", { sensitivity: "base", numeric: true });
/** The sortable columns. Ties keep the id order (the export's order). */
export const BANK_SORTS = {
  country: (a: BankRow, b: BankRow) => text(countryLabel(a.country), countryLabel(b.country)),
  region: (a: BankRow, b: BankRow) => text(regionLabel(a.region), regionLabel(b.region)),
  league: (a: BankRow, b: BankRow) => text(a.league, b.league),
  passportGroup: (a: BankRow, b: BankRow) => text(passportGroupLabel(a.passportGroup), passportGroupLabel(b.passportGroup)),
  pay: (a: BankRow, b: BankRow) => text(a.pay, b.pay),
  timing: (a: BankRow, b: BankRow) => text(a.timing, b.timing),
} satisfies Record<string, (a: BankRow, b: BankRow) => number>;

/** The country's name as the Dropdown lists it ("Czech Republic" for CZ). */
export const countryLabel = (code: string) => phoneCountries.find(country => country.iso.toUpperCase() === code.toUpperCase())?.name ?? code;

/* ---------- Issue #482: Publish to players ---------- */

/** Decision 9: EU required is EU only; every other group (open to non-EU, locals only, Asian/OFC slot, not stated) is Any passport. Staff can change it in the form. */
export const bankPassport = (group: BankPassportGroup): PassportRequirement => (group === "eu_required" ? "eu" : "any");
/**
 * The Opportunities log form's draft for "Publish to players": country, league as the division, the first 4 positions (owner decision 5 of 8 Dec 2026: the cap of 4 stays;
 * an Any position row opens with none ticked, so staff pick), the passport (decision 9), timing, perks and requirements, dated today. Minimum level, age range, trial or signing
 * and salary are left for staff. Pay is never copied (decision 2): the draft has no field for it.
 */
export function draftFromBank(row: BankRow, today: string): OpportunityDraft {
  return {
    ...blankOpportunityDraft(), kind: "", country: row.country, division: row.league, positions: row.positions.slice(0, OPPORTUNITY_POSITIONS_MAX), passport: bankPassport(row.passportGroup),
    timing: row.timing ?? "", perks: row.perks ?? "", requirements: row.requirements ?? "", opportunityOn: today,
  };
}
/** The publish form's line about the positions: how many the bank lists and how many are ticked. */
export function bankPositionsNote(row: BankRow): string {
  if (!row.positions.length) return `The bank lists any position. Tick up to ${OPPORTUNITY_POSITIONS_MAX} positions before you publish.`;
  if (row.positions.length > OPPORTUNITY_POSITIONS_MAX) return `The bank lists ${row.positions.length} positions (${row.positions.join(", ")}). The first ${OPPORTUNITY_POSITIONS_MAX} are ticked: change them if needed.`;
  return "";
}
/** The 409s of the publish API. */
export const BANK_ALREADY_PUBLISHED = "This row is already published and open. Close or archive that opportunity to publish it again.";
export const BANK_ARCHIVED = "Restore this row before you publish it.";
/** Decision 12: the archive dialog's warning when the published opportunity is still open. */
export const BANK_ARCHIVE_WARNING = "The opportunity published from this row stays open for players. Archiving the bank row does not close it or change its requests. Close it on the Opportunities log if it should stop.";
/** "Published · Open", "Published · Closed", "Published · Archived". */
export const bankPublishedLabel = (published: BankPublished) => `Published · ${published.archived ? "Archived" : published.status === "open" ? "Open" : "Closed"}`;

/* ---------- The seed: the Opportunity Bank export to rows (decision 6), used once by the generator and by the tests ---------- */

/** One row of the export's single sheet, as SheetJS reads it (blank cells null). The Region column is dropped: the region is derived. */
export type SheetRecord = Record<string, string | number | null>;
/** A seed row: what migration 0097 inserts. */
export type BankSeedRow = Omit<BankRow, "region" | "archived" | "published">;

/** The export's names that differ from the portal's country list. */
export const SHEET_COUNTRY_ALIASES: Readonly<Record<string, string>> = { USA: "US", Czechia: "CZ", "Hong Kong": "HK", Macau: "MO" };
/** The ISO-2 code of a country name from the export: an alias, else the portal list's name. Throws on an unknown name, so the generator never guesses. */
export function sheetCountry(name: string): string {
  const trimmed = name.trim();
  if (SHEET_COUNTRY_ALIASES[trimmed]) return SHEET_COUNTRY_ALIASES[trimmed];
  const match = phoneCountries.find(country => country.name.toLowerCase() === trimmed.toLowerCase());
  if (!match) throw new Error(`Unknown country in the export: ${trimmed}`);
  return match.iso.toUpperCase();
}

const SHEET_POSITIONS: Readonly<Record<string, readonly string[]>> = { FB: ["RB", "LB"], W: ["RW", "LW"], AM: ["CAM"] };
/** "ST; FB" to ["ST", "RB", "LB"]: FB is RB and LB, W is RW and LW, AM is CAM, the rest as they are; "Any" and "All positions" are Any (empty). No 4-position limit. */
export function sheetPositions(text: string): string[] {
  const trimmed = text.trim();
  if (/^(any|all positions)$/i.test(trimmed)) return [];
  const codes = trimmed.split(/[;,]/).map(part => part.trim().toUpperCase()).filter(Boolean).flatMap(part => {
    const mapped = SHEET_POSITIONS[part] ?? ((POSITIONS as readonly string[]).includes(part) ? [part] : null);
    if (!mapped) throw new Error(`Unknown position in the export: ${part}`);
    return mapped;
  });
  return [...new Set(codes)];
}

/** "Open to non-EU" to "open_non_eu". Throws on an unknown group. */
export function sheetPassportGroup(text: string): BankPassportGroup {
  const match = BANK_PASSPORT_GROUPS.find(group => group.label.toLowerCase() === text.trim().toLowerCase());
  if (!match) throw new Error(`Unknown passport group in the export: ${text}`);
  return match.value;
}

const cell = (record: SheetRecord, column: string): string | null => {
  const value = record[column];
  if (value === null || value === undefined) return null;
  const text = String(value).replace(/\s+/g, " ").trim();
  return text || null;
};
const must = (record: SheetRecord, column: string, index: number) => {
  const value = cell(record, column);
  if (!value) throw new Error(`Row ${index + 2}: ${column} is blank`);
  return value;
};
/** The export's rows in sheet order, ids `bank-001` on. Blank Perks, Requirements and Timing stay null. */
export function bankRowsFromSheet(records: readonly SheetRecord[]): BankSeedRow[] {
  return records.map((record, index) => {
    const row: BankSeedRow = {
      id: `bank-${String(index + 1).padStart(3, "0")}`,
      country: sheetCountry(must(record, "Country", index)),
      league: must(record, "League / tier", index),
      positions: sheetPositions(must(record, "Positions", index)),
      passportRule: must(record, "Passport rule", index),
      passportGroup: sheetPassportGroup(must(record, "Passport group", index)),
      pay: must(record, "Pay", index),
      perks: cell(record, "Perks"), requirements: cell(record, "Requirements"), timing: cell(record, "Timing / signing"),
    };
    const parsed = bankSchema.safeParse(Object.fromEntries(Object.entries(row).filter(([key]) => key !== "id")));
    if (!parsed.success) throw new Error(`Row ${index + 2}: ${parsed.error.issues[0]?.message}`);
    return row;
  });
}

const sql = (value: string | null) => value === null ? "NULL" : `'${value.replaceAll("'", "''")}'`;
/** The time the seed rows carry. Fixed, so the generator's output never changes. */
export const BANK_SEED_AT = "2026-12-07T00:00:00.000Z";
export const BANK_COLUMNS = "id, country, league, positions_json, passport_rule, passport_group, pay, perks, requirements, timing, archived_at, created_at, created_by, updated_at, updated_by";
/** One seed row's values, in `BANK_COLUMNS` order. */
export const bankSeedValues = (row: BankSeedRow) =>
  `(${[row.id, row.country, row.league, JSON.stringify(row.positions), row.passportRule, row.passportGroup, row.pay, row.perks, row.requirements, row.timing].map(sql).join(", ")}, NULL, ${sql(BANK_SEED_AT)}, NULL, ${sql(BANK_SEED_AT)}, NULL)`;
/** One INSERT per row. `orIgnore`: the staging seed, safe to repeat over the migration's rows. */
export const bankSeedStatements = (rows: readonly BankSeedRow[], orIgnore = false) =>
  rows.map(row => `INSERT ${orIgnore ? "OR IGNORE " : ""}INTO opportunity_bank (${BANK_COLUMNS}) VALUES ${bankSeedValues(row)};`);

const passportGroups = BANK_PASSPORT_GROUPS.map(group => `'${group.value}'`).join(", ");
/** Migration 0097: the table with its CHECKs, then the export's rows. Deterministic: the same rows give the same text. */
export function bankMigrationSql(rows: readonly BankSeedRow[]): string {
  return [
    "-- Issue #462: the Opportunity Bank, Recruitment's research on clubs that look for players. Staff only (opportunities.manage): it holds pay, so no player, partner or Home code reads it.",
    "-- Additive: a new table and the 141 rows of docs/references/FXP_Opportunity_Bank_Portal_Export.xlsx. Generated by scripts/opportunity-bank-sql.ts; do not edit by hand.",
    "-- Region is not stored (derived from country with the country_regions overrides). positions_json empty means Any position. Rows are archived (archived_at), never deleted.",
    "CREATE TABLE opportunity_bank (",
    "  id TEXT PRIMARY KEY,",
    "  country TEXT NOT NULL CHECK (length(country) = 2 AND country = upper(country)),",
    `  league TEXT NOT NULL CHECK (length(trim(league)) > 0 AND length(league) <= ${BANK_CAPS.league}),`,
    "  positions_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(positions_json) AND json_type(positions_json) = 'array'),",
    `  passport_rule TEXT NOT NULL CHECK (length(trim(passport_rule)) > 0 AND length(passport_rule) <= ${BANK_CAPS.passportRule}),`,
    `  passport_group TEXT NOT NULL CHECK (passport_group IN (${passportGroups})),`,
    `  pay TEXT NOT NULL CHECK (length(trim(pay)) > 0 AND length(pay) <= ${BANK_CAPS.pay}),`,
    `  perks TEXT CHECK (perks IS NULL OR length(perks) <= ${BANK_CAPS.perks}),`,
    `  requirements TEXT CHECK (requirements IS NULL OR length(requirements) <= ${BANK_CAPS.requirements}),`,
    `  timing TEXT CHECK (timing IS NULL OR length(timing) <= ${BANK_CAPS.timing}),`,
    "  archived_at TEXT,",
    "  created_at TEXT NOT NULL,",
    "  created_by TEXT,",
    "  updated_at TEXT NOT NULL,",
    "  updated_by TEXT",
    ");",
    "CREATE INDEX opportunity_bank_active ON opportunity_bank(country) WHERE archived_at IS NULL;",
    ...bankSeedStatements(rows),
    "",
  ].join("\n");
}
