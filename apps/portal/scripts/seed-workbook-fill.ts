/**
 * Fills a seed workbook (the .xlsx export of From GHL players, issue #532) whose Sheet1 misses players that the status tabs name, before the admin seeds it on
 * /players/import. The seed takes every contact ID from Sheet1 and reads nothing from GHL, so a player missing from the export is listed as "No match in Sheet1"
 * and is not added. This script looks each such tab row up in GHL (read only: GET and POST /contacts/search), adds the contact to Sheet1 in the export's format,
 * and aligns the tab name with the GHL name so the seed matches it exactly. It never writes to GHL or D1, and it never changes the input file.
 *
 *   pnpm exec dotenvx run -f .env.production -- tsx scripts/seed-workbook-fill.ts --in <workbook.xlsx> --out <filled.xlsx> [--decisions <decisions.json>]
 *
 * A row is filled without a person only when one GHL contact matches its name strongly (src/lib/seed-workbook-fill.ts, `autoPick`). Every other row is
 * listed with its candidates, and the decisions file settles it: `{ "<tab row name>": "<GHL contact ID>" | null }`; null leaves the row out on purpose. A
 * decision also overrides a row the seed already matches (for example a tab name that matches a duplicate contact). When the chosen contact shares its name
 * with other Sheet1 rows, those rows are renamed "<name> (duplicate)" so the tab row resolves to one contact. The output is checked with the same reader and
 * preview as the browser, and the report gives the counts per status and every row still left out with its reason. The workbook holds personal data: keep the
 * input, the output and the decisions file out of the repo.
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as XLSX from "xlsx";
import { readLarkWorkbook } from "../src/lib/lark-sheet";
import type { Grid } from "../src/lib/lark-sheet";
import { buildPreview, larkTabLabels, normalizeName, unappliedLabels } from "../src/lib/player-import";
import type { LarkInput, LarkTab, SheetPerson } from "../src/lib/player-import";
import type { GhlField } from "../src/lib/players";
import { autoPick, contactName, rankCandidates, sameName, sheet1Row } from "../src/lib/seed-workbook-fill";
import type { Candidate, FillContact, ScoredCandidate } from "../src/lib/seed-workbook-fill";
import { headerKey } from "../src/lib/sheet-profile";
import { isEntry, option, runMain } from "./lib/staging-target";

const BASE = "https://services.leadconnectorhq.com", VERSION = "2021-07-28";
const NAME_HEADERS = ["player name", "name", "full name", "player"];
/** The options the browser uses on /players/import (src/components/player-import-page.tsx), so the check here sees what the admin will see. */
const BROWSER_READ = { header: 1, defval: "", raw: false, rawNumbers: true, dateNF: "yyyy-mm-dd", blankrows: false } as const;

type Ghl = { search: (query: string) => Promise<Candidate[]>; contact: (id: string) => Promise<FillContact>; fields: () => Promise<GhlField[]> };

function ghlClient(token: string, locationId: string): Ghl {
  const call = async (path: string, init: RequestInit = {}) => {
    const method = (init.method ?? "GET").toUpperCase();
    if (method !== "GET" && !(method === "POST" && path === "/contacts/search")) throw new Error(`Refused ${method} ${path}: this script only reads GHL.`);
    const response = await fetch(`${BASE}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, Version: VERSION, Accept: "application/json", "Content-Type": "application/json" }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`GHL ${method} ${path.split("?")[0]} answered ${response.status}.`);
    await new Promise(done => setTimeout(done, 120)); // stays well under GHL's burst limit
    return response.json() as Promise<Record<string, unknown>>;
  };
  return {
    search: async query => ((await call("/contacts/search", { method: "POST", body: JSON.stringify({ locationId, page: 1, pageLimit: 20, query }) })).contacts as FillContact[] ?? [])
      .map(contact => ({ id: contact.id, name: contactName(contact), type: contact.type ?? "", tags: contact.tags?.length ?? 0 })),
    contact: async id => (await call(`/contacts/${encodeURIComponent(id)}`)).contact as FillContact,
    fields: async () => (await call(`/locations/${encodeURIComponent(locationId)}/customFields`)).customFields as GhlField[] ?? [],
  };
}

/** The workbook as the browser reads it, and the seed input from it. */
function browserView(path: string): LarkInput {
  const book = XLSX.read(readFileSync(path), { type: "buffer", dense: true, cellDates: true });
  const sheets: Record<string, Grid> = Object.fromEntries(book.SheetNames.map(name => [name, XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], BROWSER_READ)]));
  const read = readLarkWorkbook(sheets);
  if ("missing" in read) throw new Error(`The seed refuses ${path}:\n- ${read.missing.join("\n- ")}`);
  return read.lark;
}
const peopleOf = (lark: LarkInput) => new Map<string, SheetPerson>(lark.sheet1.map(contact => [contact.contactId, { contactId: contact.contactId, name: `${contact.firstName} ${contact.lastName}`.trim(), email: contact.values.Email ?? "" }]));

const sheetName = (book: XLSX.WorkBook, label: string) => book.SheetNames.find(name => headerKey(name) === headerKey(label));
const setText = (sheet: XLSX.WorkSheet, row: number, column: number, value: string) => { sheet[XLSX.utils.encode_cell({ r: row, c: column })] = { t: "s", v: value }; };

/** The 0-based row and column of each Sheet1 contact, and the name columns. */
function sheet1Index(sheet: XLSX.WorkSheet) {
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: true, blankrows: true });
  const headerAt = grid.findIndex(line => line.map(headerKey).includes("contact id"));
  const headers = (grid[headerAt] ?? []).map(value => String(value ?? "").trim()), keys = headers.map(headerKey);
  const at = { id: keys.indexOf("contact id"), first: keys.indexOf("first name"), last: keys.indexOf("last name") };
  const rows = new Map<string, number>();
  grid.forEach((line, index) => { const id = String(line[at.id] ?? "").trim(); if (index > headerAt && id) rows.set(id, index); });
  return { headers, at, rows, lastRow: Math.max(headerAt, ...rows.values()) };
}

/** Renames the one row of a status tab that carries `from`; answers false when the tab has no such row or several. */
function renameTabRow(sheet: XLSX.WorkSheet, from: string, to: string): boolean {
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: true, blankrows: true });
  const headerAt = grid.slice(0, 10).findIndex(line => line.map(headerKey).some(key => NAME_HEADERS.includes(key)));
  if (headerAt < 0) return false;
  const column = grid[headerAt].map(headerKey).findIndex(key => NAME_HEADERS.includes(key));
  const hits = grid.flatMap((line, index) => index > headerAt && sameName(String(line[column] ?? ""), from) ? [index] : []);
  if (hits.length !== 1) return false;
  setText(sheet, hits[0], column, to);
  return true;
}

const describe = (candidate: ScoredCandidate) => `${candidate.name} (${candidate.type || "no type"}, ${candidate.id}, ${candidate.tags} tags, match ${candidate.score})`;

export async function main(args = process.argv.slice(2)): Promise<number> {
  const input = option(args, "--in"), output = option(args, "--out"), decisionsPath = option(args, "--decisions");
  if (!input || !output) throw new Error("Usage: seed-workbook-fill --in <workbook.xlsx> --out <filled.xlsx> [--decisions <decisions.json>]");
  if (input === output) throw new Error("--out must differ from --in: the input file is never changed.");
  const token = process.env.GHL_PRIVATE_TOKEN, locationId = process.env.GHL_LOCATION_ID;
  if (!token || !locationId) throw new Error("GHL_PRIVATE_TOKEN and GHL_LOCATION_ID are needed: run it under `dotenvx run -f .env.production`.");
  const decisions: Record<string, string | null> = decisionsPath ? JSON.parse(readFileSync(decisionsPath, "utf8")) : {};
  const ghl = ghlClient(token, locationId);

  const lark = browserView(input), before = buildPreview(lark, peopleOf(lark), new Map());
  const decided = new Map(Object.entries(decisions).map(([name, id]) => [normalizeName(name), id]));
  // The rows to settle: every row the seed cannot match, and every row the decisions file names.
  const todo = [
    ...before.unapplied.filter(row => row.reason === "none" || row.reason === "ambiguous").map(row => ({ name: row.name, tab: row.tab })),
    ...before.rows.filter(row => decided.has(normalizeName(row.lark.name))).map(row => ({ name: row.lark.name, tab: row.lark.tab })),
  ];

  const book = XLSX.read(readFileSync(input), { type: "buffer", cellDates: true, cellNF: true, cellStyles: true });
  const sheet1Name = sheetName(book, "Sheet1")!, sheet1 = book.Sheets[sheet1Name], index = sheet1Index(sheet1);
  const fields = await ghl.fields();
  const report: string[] = [], open: string[] = [], added: (string | number)[][] = [];

  for (const row of todo) {
    let id = decided.get(normalizeName(row.name));
    if (id === null) { report.push(`LEFT OUT  ${row.name}: the decisions file leaves it out`); continue; }
    if (id === undefined) {
      const words = normalizeName(row.name).split(" ");
      const queries = [...new Set([row.name, words.at(-1)!, `${words[0]} ${words.at(-1)}`])];
      const ranked = rankCandidates(row.name, (await Promise.all(queries.map(query => ghl.search(query)))).flat());
      const pick = autoPick(ranked);
      if (!pick) { open.push(`DECIDE    ${row.name} (${larkTabLabels[row.tab as LarkTab]}): ${ranked.length ? ranked.slice(0, 4).map(describe).join("; ") : "no GHL contact matches this name"}`); continue; }
      id = pick.id;
    }
    const contact = await ghl.contact(id), name = contactName(contact);
    const existing = index.rows.get(id);
    if (existing !== undefined) {
      setText(sheet1, existing, index.at.first, (contact.firstName ?? "").trim());
      setText(sheet1, existing, index.at.last, (contact.lastName ?? "").trim());
      report.push(`IN SHEET1 ${row.name} -> ${name} (${id})`);
    } else {
      added.push(sheet1Row(index.headers, contact, fields));
      index.rows.set(id, -1);
      report.push(`ADDED     ${row.name} -> ${name} (${id}, GHL ${contact.type ?? "no type"})`);
    }
    // Other Sheet1 contacts with the same name would make the tab row ambiguous again.
    for (const other of lark.sheet1.filter(entry => entry.contactId !== id && sameName(`${entry.firstName} ${entry.lastName}`, name))) {
      setText(sheet1, index.rows.get(other.contactId)!, index.at.last, `${other.lastName} (duplicate)`);
      report.push(`RENAMED   Sheet1 ${other.firstName} ${other.lastName} (${other.contactId}) -> "${other.lastName} (duplicate)": same name as the chosen contact`);
    }
    if (!sameName(row.name, name)) {
      const tab = book.Sheets[sheetName(book, larkTabLabels[row.tab as LarkTab])!];
      report.push(renameTabRow(tab, row.name, name) ? `TAB NAME  ${row.name} -> ${name}` : `!! TAB NAME ${row.name}: not exactly one row with this name, left as it is`);
    }
  }
  if (added.length) XLSX.utils.sheet_add_aoa(sheet1, added, { origin: { r: index.lastRow + 1, c: 0 } });
  writeFileSync(output, XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer);

  const filled = browserView(output), after = buildPreview(filled, peopleOf(filled), new Map());
  const counts: Record<string, number> = {};
  for (const row of after.rows) { const key = row.vslOnly ? "VSL only" : row.status; counts[key] = (counts[key] ?? 0) + 1; }
  console.log([
    ...report, ...open, "",
    `Wrote ${output}: ${added.length} contacts added to Sheet1.`,
    `Seed preview: ${after.rows.length} players (${Object.entries(counts).map(([key, value]) => `${key} ${value}`).join(", ")}); ${after.rows.filter(row => !row.selected).length} unticked.`,
    ...after.unapplied.map(row => `Not imported: ${row.name} (${larkTabLabels[row.tab]}): ${unappliedLabels[row.reason]}`),
  ].join("\n"));
  return open.length ? 2 : 0;
}

if (isEntry(import.meta.url)) runMain(main);
