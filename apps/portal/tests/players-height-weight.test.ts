import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GET as listRoute } from "../src/app/api/players/route";
import { POST as exportRoute } from "../src/app/api/players/export/route";
import { cellText, exportColumns, playersCsv } from "../src/lib/player-export";
import { defaultColumns, OPTIONAL_COLUMNS, visibleColumns } from "../src/lib/player-columns";
import { activeFilterCount, clearFilters, filtersOf, moreFilterCount, parsePlayerQuery, playerQueryString, SORT_OPTIONS, sortRows, withChange } from "../src/lib/player-query";
import type { SortableRow } from "../src/lib/player-query";
import { importContact } from "../src/lib/player-import";
import { hasAdvanced, matchFieldDefs, matchesAdvanced } from "../src/lib/players";
import type { GhlContact, GhlField, Player, PlayerTab } from "../src/lib/players";
import { PlayerFilterPanel } from "../src/components/player-filter-panel";
import { playerColumns } from "../src/components/players-page";
import type { PlayerMenuHandlers } from "../src/components/players-page";
import { openPortalDb, sessionCookieFor } from "./portal-db";

/*
 * Issue #622: Height and Weight on the Players table. The query keys, the filter, the sort (blanks last), the columns and the CSV are checked as pure rules; the source
 * priority (submitted CV, draft CV, GHL, also for a snapshot that predates the change) and the whole path through GET /api/players and the export route run on a local D1.
 */
Object.assign(globalThis, { React }); // the design system's components use the classic JSX runtime
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000";
const CONTEXT = Symbol.for("__cloudflare-context__");
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = (async () => { throw new Error("Network is off: Players reads D1 only."); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

const player = (id: string, heightCm: number | null | undefined, weightKg: number | null | undefined, extra: Partial<Player> = {}): Player => ({
  id, name: `Player ${id}`, window: "Single", passportRegion: "", passportCountry: [], positions: [], partners: [], cvUrl: "", videoUrl: "", tmUrl: "", age: 20, preferredCountries: [], club: "", paymentPlan: "",
  status: "active", ...(heightCm === undefined ? {} : { heightCm }), ...(weightKg === undefined ? {} : { weightKg }), ...extra,
});
const row = (p: Player): SortableRow => ({ player: p, added: "t", firstName: "Player", lastName: p.id });

test("query: heightMin, heightMax, weightMin and weightMax parse as whole numbers, a min above its max swaps, bad values are dropped, and the normalised URL round trips", () => {
  const query = parsePlayerQuery("heightMin=175&heightMax=190&weightMin=70&weightMax=85");
  assert.deepEqual([query.heightMin, query.heightMax, query.weightMin, query.weightMax], [175, 190, 70, 85]);
  assert.equal(playerQueryString(query), "heightMin=175&heightMax=190&weightMin=70&weightMax=85");
  assert.deepEqual(parsePlayerQuery(playerQueryString(query)), query, "reload, Back, a saved view and Copy all give the same view");
  const swapped = parsePlayerQuery("heightMin=190&heightMax=175");
  assert.deepEqual([swapped.heightMin, swapped.heightMax], [175, 190]);
  const open = parsePlayerQuery("heightMin=180&weightMax=90");
  assert.deepEqual([open.heightMin, open.heightMax, open.weightMin, open.weightMax], [180, null, null, 90], "one limit is enough");
  const bad = parsePlayerQuery("heightMin=tall&heightMax=-5&weightMin=0&weightMax=1e3");
  assert.deepEqual([bad.heightMin, bad.heightMax, bad.weightMin, bad.weightMax], [null, null, null, null]);
  assert.equal(playerQueryString(bad), "", "nothing set, nothing in the URL");
  assert.deepEqual(filtersOf(query), { heightMin: 175, heightMax: 190, weightMin: 70, weightMax: 85 });
  assert.equal(hasAdvanced(filtersOf(parsePlayerQuery("weightMax=90"))), true);
});

test("query: Height and Weight each count as one filter group in the badge and Clear; Clear resets them and keeps the tab, sort and columns", () => {
  assert.deepEqual([activeFilterCount(parsePlayerQuery("")), moreFilterCount(parsePlayerQuery(""))], [0, 0]);
  const height = parsePlayerQuery("heightMin=175");
  assert.deepEqual([activeFilterCount(height), moreFilterCount(height)], [1, 1]);
  const both = parsePlayerQuery("heightMin=175&heightMax=190&weightMin=70&weightMax=85&tm=1");
  assert.deepEqual([activeFilterCount(both), moreFilterCount(both)], [3, 3], "height, weight and the Transfermarkt link");
  const cleared = clearFilters({ ...both, tab: "active", sort: "height", dir: "asc", cols: ["name", "height", "actions"] });
  assert.deepEqual([cleared.heightMin, cleared.heightMax, cleared.weightMin, cleared.weightMax, cleared.tm], [null, null, null, null, ""]);
  assert.deepEqual([cleared.tab, cleared.sort, cleared.dir, cleared.cols], ["active", "height", "asc", ["name", "height", "actions"]]);
  assert.equal(withChange(parsePlayerQuery("page=3"), { heightMin: 180 }).page, 1, "a filter change goes back to page 1");
});

test("filter: inclusive ranges; a player or a saved registration with no value is left out while the filter is on", () => {
  const filters = { heightMin: 175, heightMax: 190 };
  assert.equal(matchesAdvanced(player("a", 175, 70), filters), true, "min is inclusive"); assert.equal(matchesAdvanced(player("a", 190, 70), filters), true, "max is inclusive");
  assert.equal(matchesAdvanced(player("a", 174, 70), filters), false); assert.equal(matchesAdvanced(player("a", 191, 70), filters), false);
  assert.equal(matchesAdvanced(player("a", null, 70), filters), false, "no height"); assert.equal(matchesAdvanced(player("a", undefined, undefined, { registration: { status: "pending_review", submittedAt: "t" } }), filters), false, "a saved registration");
  assert.equal(matchesAdvanced(player("a", null, null), {}), true, "no filter, no exclusion");
  assert.equal(matchesAdvanced(player("a", 180, 70), { weightMin: 70, weightMax: 85 }), true); assert.equal(matchesAdvanced(player("a", 180, 86), { weightMin: 70, weightMax: 85 }), false);
  assert.equal(matchesAdvanced(player("a", 180, 70), { heightMin: 175, weightMin: 71 }), false, "both must match");
  assert.equal(matchesAdvanced(player("a", 200, 70), { heightMin: 195 }), true, "a minimum alone"); assert.equal(matchesAdvanced(player("a", 200, 70), { weightMax: 69 }), false, "a maximum alone");
});

test("sort: tallest or shortest and heaviest or lightest first, with blank values and registrations always last, in both directions", () => {
  const rows = [row(player("p180", 180, 80)), row(player("blank", null, null)), row(player("p170", 170, 60)), row(player("reg", undefined, undefined)), row(player("p190", 190, 90)), row(player("p180b", 180, 75))];
  const ids = (sort: "height" | "weight", dir: "asc" | "desc") => sortRows(rows, sort, dir).map(entry => entry.player.id);
  assert.deepEqual(ids("height", "desc"), ["p190", "p180", "p180b", "p170", "blank", "reg"], "tallest first; ties by name; blanks last");
  assert.deepEqual(ids("height", "asc"), ["p170", "p180", "p180b", "p190", "blank", "reg"], "shortest first; blanks still last");
  assert.deepEqual(ids("weight", "desc"), ["p190", "p180", "p180b", "p170", "blank", "reg"], "heaviest first");
  assert.deepEqual(ids("weight", "asc"), ["p170", "p180b", "p180", "p190", "blank", "reg"], "lightest first; blanks still last");
  assert.equal(parsePlayerQuery("sort=height").dir, "desc", "tallest first by default"); assert.equal(parsePlayerQuery("sort=weight&dir=asc").dir, "asc");
  assert.deepEqual(SORT_OPTIONS.filter(option => /^(height|weight):/.test(option.value)).map(option => [option.value, option.label]),
    [["height:desc", "Height, tallest first"], ["height:asc", "Height, shortest first"], ["weight:desc", "Weight, heaviest first"], ["weight:asc", "Weight, lightest first"]]);
  assert.equal(playerQueryString(parsePlayerQuery("sort=height&dir=asc")), "sort=height&dir=asc"); assert.equal(playerQueryString(parsePlayerQuery("sort=height&dir=desc")), "sort=height");
});

test("columns and CSV: Height and Weight are in the picker, hidden by default, and write '<cm> cm', '<kg> kg' or nothing when shown", () => {
  assert.ok(OPTIONAL_COLUMNS.includes("height") && OPTIONAL_COLUMNS.includes("weight"));
  for (const tab of ["all", "active", "paused", "onboarding", "completed"] as const) assert.ok(!defaultColumns(tab).includes("height") && !defaultColumns(tab).includes("weight"), `hidden by default on ${tab}`);
  assert.deepEqual(exportColumns(parsePlayerQuery("")), exportColumns({ tab: "all", cols: null }), "the default CSV has neither");
  assert.ok(!exportColumns(parsePlayerQuery("")).includes("height"));
  const picked = parsePlayerQuery("cols=height,weight");
  assert.deepEqual(visibleColumns(picked.tab, picked.cols), ["name", "height", "weight", "actions"]);
  assert.deepEqual(exportColumns(picked), ["name", "height", "weight"]);
  assert.equal(cellText(player("a", 182, 76), "height"), "182 cm"); assert.equal(cellText(player("a", 182, 76), "weight"), "76 kg");
  assert.equal(cellText(player("a", null, null), "height"), ""); assert.equal(cellText(player("a", undefined, undefined), "weight"), "");
  const csv = playersCsv([player("a", 182, 76), player("b", null, null)], exportColumns(picked)).slice(1).trimEnd().split("\r\n");
  assert.deepEqual(csv, ['"Player","Club","Height","Weight"', '"Player a","","182 cm","76 kg"', '"Player b","","",""']);
});

test("the snapshot: GHL's Height (cm) and Weight (kg) are kept as whole numbers; an unreadable or out of range value is none", () => {
  const fields: GhlField[] = [{ id: "h", name: "Height (cm)", fieldKey: "contact.height_cm" }, { id: "w", name: "Weight (kg)", fieldKey: "contact.weight_kg" }];
  const snapshot = (custom: Record<string, unknown>) => JSON.parse(importContact({ id: "c1", firstName: "A", lastName: "B", customFields: Object.entries(custom).map(([id, value]) => ({ id, value })) } as GhlContact, matchFieldDefs(fields), fields).listJson) as Player;
  assert.deepEqual([snapshot({ h: 178, w: "76" }).heightCm, snapshot({ h: 178, w: "76" }).weightKg], [178, 76]);
  assert.deepEqual([snapshot({ h: "tall", w: 300 }).heightCm, snapshot({ h: "tall", w: 300 }).weightKg], [null, null]);
  assert.deepEqual([snapshot({}).heightCm, snapshot({}).weightKg], [null, null]);
  assert.deepEqual(importContact({ id: "c1", customFields: [{ id: "h", value: 178 }] } as GhlContact, matchFieldDefs(fields), fields).copy.custom, { "contact.height_cm": 178 }, "contact_json keeps the field by key");
});

// ---------- the table and the filter panel ----------

const handlers: PlayerMenuHandlers = { view: () => undefined, open: () => undefined, copy: () => undefined, workflow: () => undefined };
const cell = (key: "height" | "weight", row: Player) => renderToStaticMarkup(React.createElement(React.Fragment, null, playerColumns("all", handlers, [key]).find(column => column.key === key)!.render(row)));

test("table cells: '182 cm' and '76 kg', or a dash when the player has no value (a registration too)", () => {
  assert.match(cell("height", player("a", 182, 76)), /^182 cm$/); assert.match(cell("weight", player("a", 182, 76)), /^76 kg$/);
  assert.match(cell("height", player("a", null, null)), /^<span class="muted">—<\/span>$/); assert.match(cell("weight", player("a", undefined, undefined)), /^<span class="muted">—<\/span>$/);
});

test("filter panel: Min and Max boxes for Height (cm) and Weight (kg) under More filters, filled from the URL query, and the hint names height and weight", () => {
  const panel = (query: string) => renderToStaticMarkup(React.createElement(PlayerFilterPanel, { query: parsePlayerQuery(query), search: "", onSearch: () => undefined, onChange: () => undefined, onClear: () => undefined }));
  const html = panel("heightMin=175&heightMax=190&weightMin=70");
  assert.match(html, /Height \(cm\)/); assert.match(html, /Weight \(kg\)/);
  for (const name of ["Minimum height in cm", "Maximum height in cm", "Minimum weight in kg", "Maximum weight in kg"]) assert.match(html, new RegExp(`aria-label="${name}"`), name);
  assert.match(html, /aria-label="Minimum height in cm"[^>]*value="175"/); assert.match(html, /aria-label="Maximum height in cm"[^>]*value="190"/);
  assert.match(html, /aria-label="Minimum weight in kg"[^>]*value="70"/); assert.match(html, /aria-label="Maximum weight in kg"[^>]*value=""/);
  assert.match(html, /More filters<span[^>]*>2<\/span>/, "the badge counts the two groups in use");
  assert.match(html, /Saved registrations have no passport, positions, age, height, weight, club or Transfermarkt link yet/);
  assert.doesNotMatch(panel(""), /More filters<span/, "no badge without a filter");
});

// ---------- the list, through the route ----------

async function withBindings<T>(env: Record<string, unknown>, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}
async function account(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,0,0)").bind(id, id, `${id}@example.test`, role).run();
  return sessionCookieFor(database, id, LOCAL);
}
type Seed = { id: string; status?: PlayerTab; snapshot?: { heightCm?: number | null; weightKg?: number | null }; ghl?: Record<string, unknown>; draft?: { height?: string; weight?: string }; submitted?: { height?: string; weight?: string }; badAnswers?: boolean };
async function seed(database: D1Database, players: Seed[]) {
  await database.prepare("INSERT OR IGNORE INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'apply-1','admin','t')").run();
  for (const entry of players) {
    const snapshot = { id: entry.id, name: `Player ${entry.id}`, window: "Single", passportRegion: "", passportCountry: [], positions: ["ST"], partners: [], paymentPlan: "", preferredCountries: [], club: "", cvUrl: "", videoUrl: "", tmUrl: "", dateOfBirth: null, ...entry.snapshot };
    const copy = { id: entry.id, custom: entry.ghl ?? {} };
    await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,contact_json,added_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,'apply-1','t','t')")
      .bind(entry.id, "Player", entry.id, `${entry.id}@example.test`, entry.status ?? "active", JSON.stringify(snapshot), JSON.stringify(copy)).run();
    if (entry.draft || entry.submitted || entry.badAnswers) {
      const answers = (personal?: { height?: string; weight?: string }) => personal ? JSON.stringify({ personal: { height: "", weight: "", ...personal } }) : null;
      await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,revision,submitted_answers,portal_flow,updated_at) VALUES (?,?,1,?,1,'t')")
        .bind(entry.id, entry.badAnswers ? "{not json" : answers(entry.draft) ?? "{}", entry.badAnswers ? "also {broken" : answers(entry.submitted)).run();
    }
  }
}
const asking = (cookie: string, query: string) => listRoute(new Request(`${ORIGIN}/api/players?${query}`, { headers: { host: "portal.test", cookie } }));
type ListedRow = { id: string; heightCm?: number | null; weightKg?: number | null; registration?: unknown };
async function listed(cookie: string, query: string) {
  const response = await asking(cookie, query);
  assert.equal(response.status, 200, query);
  return (await response.json() as { rows: ListedRow[]; total: number });
}
const PLAYERS: Seed[] = [
  // Submitted CV beats the draft and GHL.
  { id: "p-sub", snapshot: { heightCm: 178, weightKg: 70 }, ghl: { "contact.height_cm": 178, "contact.weight_kg": 70 }, draft: { height: "180 cm", weight: "72 kg" }, submitted: { height: "182 cm", weight: "76 kg" } },
  // No submitted CV: the draft beats GHL (older readable text is read: 1.90 m, 190 lbs is 86 kg).
  { id: "p-draft", snapshot: { heightCm: 178, weightKg: 70 }, draft: { height: "1.90 m", weight: "190 lbs" } },
  // GHL only, in the snapshot.
  { id: "p-ghl", snapshot: { heightCm: 178, weightKg: 70 } },
  // A snapshot written before this change (no heightCm key at all): the contact's own copy in contact_json.
  { id: "p-old", ghl: { "contact.height_cm": "176", "contact.weight_kg": 71 } },
  // Nothing anywhere.
  { id: "p-none" },
  // A legacy draft ("tall") falls through to GHL; a submitted answer out of range too.
  { id: "p-legacy", snapshot: { heightCm: 169, weightKg: 64 }, draft: { height: "tall", weight: "heavy" }, submitted: { height: "300 cm", weight: "5 kg" } },
  // Answers that are not JSON never break the list.
  { id: "p-broken", snapshot: { heightCm: 185, weightKg: 88 }, badAnswers: true },
];

test("GET /api/players: each player's Height and Weight come from the submitted CV, else the draft CV, else GHL (also from contact_json for an older snapshot), with no GHL call", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files, APP_URL: LOCAL }, async () => {
      const admin = await account(database, "admin-a", "admin");
      await seed(database, PLAYERS);
      const { rows } = await listed(admin, "tab=active&pageSize=100");
      const by = Object.fromEntries(rows.map(entry => [entry.id, [entry.heightCm, entry.weightKg]]));
      assert.deepEqual(by["p-sub"], [182, 76], "submitted CV: 182 cm over draft 180 and GHL 178");
      assert.deepEqual(by["p-draft"], [190, 86], "no submitted CV: the draft");
      assert.deepEqual(by["p-ghl"], [178, 70], "no CV: GHL 178");
      assert.deepEqual(by["p-old"], [176, 71], "a snapshot that predates the change: contact_json");
      assert.deepEqual(by["p-none"], [null, null]);
      assert.deepEqual(by["p-legacy"], [169, 64], "unreadable and out of range answers are skipped");
      assert.deepEqual(by["p-broken"], [185, 88], "unreadable answers rows fall back to GHL");
    });
  } finally { await proxy.dispose(); }
});

test("GET /api/players: Height and Weight filters are inclusive and leave out players without a value and saved registrations; sort puts blanks last; the URL keys are the API's too", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files, APP_URL: LOCAL }, async () => {
      const admin = await account(database, "admin-a", "admin");
      await seed(database, PLAYERS.map(entry => ({ ...entry, status: "onboarding" as const })));
      await database.prepare("INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json,status,submitted_at) VALUES ('r1','r1@example.test',NULL,?,'[]','awaiting_payment','2026-03-03T00:00:00.000Z')")
        .bind(JSON.stringify({ firstName: "Reg", lastName: "Istration", program: "Single Window", paymentPlan: "full" })).run();
      const ids = async (query: string) => (await listed(admin, `tab=onboarding&pageSize=100&${query}`)).rows.map(entry => entry.id);

      const everyone = await ids("");
      assert.equal(everyone.length, PLAYERS.length + 1, "seven contacts and the registration");
      assert.deepEqual(await ids("heightMin=175&heightMax=190&sort=height&dir=asc"), ["p-old", "p-ghl", "p-sub", "p-broken", "p-draft"], "175 to 190 cm, shortest first: 176, 178, 182, 185, 190; no blank, no registration");
      assert.deepEqual(await ids("heightMin=182&heightMax=182"), ["p-sub"], "inclusive on both ends");
      assert.deepEqual(await ids("heightMin=190"), ["p-draft"], "a minimum alone");
      assert.deepEqual(await ids("weightMin=70&weightMax=85&sort=weight&dir=desc"), ["p-sub", "p-old", "p-ghl"], "70 to 85 kg, heaviest first: 76, 71, 70");
      assert.deepEqual(await ids("heightMin=175&weightMin=80"), ["p-broken", "p-draft"], "both filters must match");
      assert.deepEqual(await ids("heightMin=300"), [], "nothing that tall");

      // Sort: blanks (no value anywhere, and the saved registration) are last in both directions.
      const tall = await ids("sort=height&dir=desc"), short = await ids("sort=height&dir=asc"), heavy = await ids("sort=weight&dir=desc"), light = await ids("sort=weight&dir=asc");
      assert.deepEqual(tall.slice(0, 6), ["p-draft", "p-broken", "p-sub", "p-ghl", "p-old", "p-legacy"]);
      assert.deepEqual(short.slice(0, 6), ["p-legacy", "p-old", "p-ghl", "p-sub", "p-broken", "p-draft"]);
      assert.deepEqual(heavy.slice(0, 6), ["p-broken", "p-draft", "p-sub", "p-old", "p-ghl", "p-legacy"]);
      assert.deepEqual(light.slice(0, 6), ["p-legacy", "p-ghl", "p-old", "p-sub", "p-draft", "p-broken"]);
      for (const order of [tall, short, heavy, light]) assert.deepEqual(order.slice(6).sort(), ["p-none", "r1"], "the two blanks are last");

      // Export: the Height and Weight columns when shown, the filtered and sorted set, nothing for a blank.
      const post = (body: unknown) => exportRoute(new Request(`${ORIGIN}/api/players/export`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json", cookie: admin }, body: JSON.stringify(body) }));
      const csv = async (response: Response) => { assert.equal(response.status, 200); return new TextDecoder("utf-8", { ignoreBOM: true }).decode(await response.arrayBuffer()).slice(1).trimEnd().split("\r\n"); };
      const shown = await csv(await post({ query: "tab=onboarding&cols=height,weight&sort=height&dir=desc" }));
      assert.equal(shown[0], '"Player","Club","Height","Weight"');
      assert.deepEqual(shown.slice(1, 7), ['"Player p-draft","","190 cm","86 kg"', '"Player p-broken","","185 cm","88 kg"', '"Player p-sub","","182 cm","76 kg"', '"Player p-ghl","","178 cm","70 kg"', '"Player p-old","","176 cm","71 kg"', '"Player p-legacy","","169 cm","64 kg"']);
      assert.deepEqual(shown.slice(7).map(line => line.endsWith('"","",""') ? "blank" : line), ["blank", "blank"], "no value: empty cells");
      const filtered = await csv(await post({ query: "tab=onboarding&cols=height,weight&heightMin=175&weightMax=76&sort=weight&dir=asc" }));
      assert.deepEqual(filtered.slice(1), ['"Player p-ghl","","178 cm","70 kg"', '"Player p-old","","176 cm","71 kg"', '"Player p-sub","","182 cm","76 kg"'], "the export honours the filters");
      assert.equal((await csv(await post({ query: "tab=onboarding" })))[0], '"Player","Club","Status","Age","Passport","Positions","Level","Payment","Issues","Video"', "hidden by default: not in the default file");
    });
  } finally { await proxy.dispose(); }
});
