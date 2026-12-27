import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { levelsCount } from "../scripts/levels-count";
import { LEVEL_TIERS, STORED_TIERS } from "../src/lib/levels";
import { applyMigrationFile, openPortalDb } from "./portal-db";

/*
 * Issue #815: the level tiers are renamed in every stored row. `opportunities`, `partner_opportunities` and `results` hold the names in a CHECK, so they are rebuilt while other
 * tables point at `opportunities`. The seed has a row in each of those tables; the test compares every table of the database before and after.
 */
const BEFORE = "0139_cv_player_approvals.sql", MIGRATION = "0140_level_tiers.sql";
const NAMES: Readonly<Record<string, string>> = { "Low semi pro": "Entry Semi Pro", "Semi pro": "Semi Pro", "Low pro": "Entry Pro", "Mid pro": "Mid-Level Pro" };
const OLD = ["Amateur", "Low semi pro", "Semi pro", "Low pro", "Mid pro", "College or academy"];
const renamed = (level: unknown) => (typeof level === "string" ? NAMES[level] ?? level : level);
type Row = Record<string, unknown>;

const tablesOf = async (database: D1Database) => (await database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY name")
  .all<{ name: string }>()).results.map(row => row.name);
/** Every row of every table, in rowid order. */
async function everything(database: D1Database) {
  const out: Record<string, Row[]> = {};
  for (const table of await tablesOf(database)) out[table] = (await database.prepare(`SELECT * FROM "${table}"`).all<Row>()).results;
  return out;
}
const indexes = async (database: D1Database) => (await database.prepare("SELECT name, tbl_name, sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY name").all()).results
  // 0091 wrote IF NOT EXISTS; the index is the same.
  .map(row => JSON.stringify(row).replace("IF NOT EXISTS ", ""));

const at = "2026-12-01T00:00:00.000Z", q = (value: unknown) => (value === null ? "NULL" : typeof value === "number" ? String(value) : `'${String(value).replaceAll("'", "''")}'`);
const insert = (table: string, row: Row) => `INSERT INTO ${table}(${Object.keys(row).join(",")}) VALUES (${Object.values(row).map(q).join(",")})`;
let plans = 0;
const plan = (id: string, level: string | null, more: Row = {}) => [
  insert("onboarding_submissions", { id, player_email: `${id}@example.test`, answers_json: "{}", files_json: "{}", status: "awaiting_payment", flow_version: 2 }),
  insert("payment_plans", {
    submission_id: id, public_code: `P${String(++plans).padStart(5, "0")}`, reference: `REF-${id}`, package: "one_window", windows: "[]", payment_option: "full", bt_price_minor: 1, standard_price_minor: 1, saving_minor: 0,
    offer_expires_on: "2026-12-31", country: "PH", settlement_currency: "EUR", payer_name: "Payer", payer_email: "p@example.test", payer_whatsapp: "+63900", playing_level: level, target_level: "Low pro",
    created_at: at, updated_at: at, ...more,
  }),
];
const pathway = (id: string, one: string, two: string) => insert("plan_pathway", {
  submission_id: id, commitment: "undecided", window1: "2027-01", window1_level: one, window1_why: "w", window2_months: 6, window2_level: two, window2_why: "w", letter_version: "full", created_at: at, updated_at: at,
});
const snapshot = (level: string) => JSON.stringify({ personalised: { playingLevel: level, playingLevelDetail: "Low pro" }, pathway: { nowLevel: level, window1: { level: "Low pro" }, window2: { level: "" } } });

const SEED = [
  insert("account", { id: "admin-a", name: "Ada", email: "ada@example.test", role: "admin", status: "active" }),
  insert("account", { id: "player-a", name: "Pia", email: "pia@example.test", role: "player", status: "active" }),
  insert("account", { id: "player-b", name: "Bo", email: "bo@example.test", role: "player", status: "active" }),
  insert("account", { id: "partner-a", name: "Pat", email: "pat@example.test", role: "partner", status: "active" }),
  insert("partners", { id: "pa-1", name: "Agency", account_id: "partner-a", created_at: at, created_by: "admin-a", updated_at: at, updated_by: "admin-a" }),
  // Inserted in reverse id order, so a rebuild that sorted by id would show.
  ...OLD.flatMap((level, index) => {
    const n = 9 - index;
    return [
      insert("opportunities", {
        id: `op-${n}`, country: "SE", level_tier: level, position: "ST", kind: "trial", opportunity_on: `2026-12-0${n}`, passport: "non_eu", archived_at: index === 5 ? at : null, created_at: at, created_by: "admin-a",
        updated_at: at, updated_by: "admin-a", status: "open", division: `Division ${n}`, positions_json: '["ST","LW"]', age_min: 10 + n, age_max: 20 + n, timing: `Timing ${n}`, salary: `EUR ${n}`, perks: `Perk ${n}`,
        requirements: "Good semi pro / low pro", bank_id: "bank-008",
      }),
      insert("opportunity_requests", { id: `or-${n}`, opportunity_id: `op-${n}`, account_id: "player-a", status: "sent_to_club", created_at: at, status_at: `s${n}`, status_by: "admin-a" }),
      insert("opportunity_requests", { id: `or-b-${n}`, opportunity_id: `op-${n}`, account_id: "player-b", status: "requested", created_at: at, status_at: `b${n}` }),
      insert("opportunity_responses", { request_id: `or-${n}`, responded_at: at, responded_by: "admin-a", deadline_at: `d${n}`, answer: "interested" }),
      insert("opportunity_alerts", { opportunity_id: `op-${n}`, account_id: "player-a", created_at: at, emailed_at: `e${n}` }),
      insert("partner_opportunities", {
        id: `po-${n}`, partner_id: "pa-1", submitted_by: "partner-a", country: "SE", team: `Team ${n}`, positions_json: '["ST"]', passport: "any", kind: "signing", level_tier: level, offer: `Offer ${n}`, notes: `Note ${n}`,
        status: "published", opportunity_id: `op-${n}`, decided_by: "admin-a", decided_at: at, created_at: at,
      }),
      insert("results", {
        id: `re-${n}`, label: `R${n}`, country: "SE", level_tier: level, outcome: "trial", result_month: "2026-11", permission_confirmed: 1, permission_confirmed_at: at, permission_confirmed_by: "admin-a", created_at: at,
        created_by: "admin-a", updated_at: at, updated_by: "admin-a", video_url: `https://example.test/${n}`, route_from: "asia", route_to: "oceania", level_tag: index === 0 ? null : OLD[OLD.length - 1 - index]!,
        target_from: "target_asia", target_to: "target_baltics",
      }),
      insert("player_markets", { id: `pm-${n}`, account_id: "player-a", country: "SE", level_tier: level, sort: n, created_at: at, updated_at: at }),
      insert("player_contacts", { contact_id: `c-${n}`, status: "active", list_json: JSON.stringify({ name: `N${n}`, level, note: "Low pro" }), contact_json: JSON.stringify({ customFields: [{ value: level }] }), added_by: "import", created_at: at, updated_at: at }),
      ...plan(`sub-${n}`, level), pathway(`sub-${n}`, level === "College or academy" ? "Amateur" : level, index % 2 ? "" : "Mid pro"),
    ];
  }),
  insert("partner_opportunities", { id: "po-new", partner_id: "pa-1", submitted_by: "partner-a", country: "SE", team: "T", positions_json: '["GK"]', passport: "eu", kind: "trial", level_tier: "Low pro", created_at: at }),
  insert("player_contacts", { contact_id: "c-none", status: "active", list_json: "{}", added_by: "import", created_at: at, updated_at: at }),
  insert("player_contacts", { contact_id: "c-broken", status: "active", list_json: "not json", added_by: "import", created_at: at, updated_at: at }),
  // Free text from before the tiers, a letter not sent yet, a sent one (either mark) and one with a plan version.
  ...plan("sub-case", " semi PRO "), ...plan("sub-text", "Semi pro lower"), ...plan("sub-null", null),
  ...plan("sub-unsent", "Semi pro", { letter_snapshot_json: snapshot("Semi pro") }), ...plan("sub-sent", "Semi pro", { letter_snapshot_json: snapshot("Semi pro"), letter_sent_at: at }),
  ...plan("sub-step", "Semi pro", { letter_snapshot_json: snapshot("Semi pro") }), insert("scheduled_sends", { key: "activation:letter:sub-step", sent_at: at, completed_at: at }),
  ...plan("sub-version", "Semi pro", { letter_snapshot_json: snapshot("Semi pro") }), insert("plan_versions", { submission_id: "sub-version", version: 1, values_json: "{}", changed_by: "admin-a", changed_at: at }),
  insert("player_views", { id: "pv-1", account_id: "admin-a", name: "Low", query: "tab=active&level=Low+semi+pro&sort=level", created_at: at, updated_at: at }),
  insert("player_views", { id: "pv-2", account_id: "admin-a", name: "Mid", query: "level=Mid+pro", created_at: at, updated_at: at }),
  insert("player_views", { id: "pv-3", account_id: "admin-a", name: "Text", query: "q=Low+pro", created_at: at, updated_at: at }),
  insert("plan_events", { id: "pe-1", submission_id: "sub-9", at, kind: "market_added", detail_json: JSON.stringify({ country: "SE", levelTier: "Low pro" }) }),
  insert("plan_events", { id: "pe-2", submission_id: "sub-9", at, kind: "market_updated", detail_json: JSON.stringify({ from: { levelTier: "Semi pro" }, to: { levelTier: "Mid pro" } }) }),
  insert("plan_events", { id: "pe-3", submission_id: "sub-9", at, kind: "task_completed", detail_json: JSON.stringify({ task: "Low pro" }) }),
];

/** The rows the migration must leave behind, worked out from the rows before it. */
function expected(before: Record<string, Row[]>): Record<string, Row[]> {
  const map = (table: string, change: (row: Row) => Row) => before[table]!.map(row => ({ ...row, ...change(row) }));
  const letter = (text: unknown) => {
    const { personalised, pathway: path } = JSON.parse(String(text)) as { personalised: Row; pathway: { nowLevel: string; window1: Row; window2: Row } };
    return JSON.stringify({ personalised: { ...personalised, playingLevel: renamed(personalised.playingLevel) }, pathway: { nowLevel: renamed(path.nowLevel), window1: { level: renamed(path.window1.level) }, window2: path.window2 } });
  };
  const json = (text: unknown) => (typeof text === "string" ? Object.entries(NAMES).reduce((out, [old, name]) => out.replaceAll(`"${old}"`, `"${name}"`), text) : text);
  return {
    ...before,
    opportunities: map("opportunities", row => ({ level_tier: renamed(row.level_tier) })),
    partner_opportunities: map("partner_opportunities", row => ({ level_tier: renamed(row.level_tier) })),
    results: map("results", row => ({ level_tier: renamed(row.level_tier), level_tag: renamed(row.level_tag) })),
    player_markets: map("player_markets", row => ({ level_tier: renamed(row.level_tier) })),
    plan_pathway: map("plan_pathway", row => ({ window1_level: renamed(row.window1_level), window2_level: renamed(row.window2_level) })),
    payment_plans: map("payment_plans", row => ({ playing_level: row.submission_id === "sub-case" ? "Semi Pro" : renamed(row.playing_level), ...(row.submission_id === "sub-unsent" ? { letter_snapshot_json: letter(row.letter_snapshot_json) } : {}) })),
    player_contacts: map("player_contacts", row => {
      if (row.contact_id === "c-none" || row.contact_id === "c-broken") return {};
      const list = JSON.parse(String(row.list_json)) as Row;
      return { list_json: JSON.stringify({ ...list, level: renamed(list.level) }) };
    }),
    player_views: map("player_views", row => ({ query: { "pv-1": "tab=active&level=Entry+Semi+Pro&sort=level", "pv-2": "level=Mid-Level+Pro", "pv-3": "q=Low+pro" }[String(row.id)] })),
    plan_events: map("plan_events", row => (row.id === "pe-3" ? {} : { detail_json: json(row.detail_json) })),
  };
}

test("AC 2, 7: the migration renames every stored level and changes nothing else in any table: rows, order, links, indexes and foreign keys", async () => {
  const { proxy, database } = await openPortalDb(BEFORE);
  const count = (name: string) => levelsCount(async sql => (await database.prepare(sql).all<Row>()).results, name);
  try {
    for (const sql of SEED) await database.prepare(sql).run();
    const before = await everything(database), indexesBefore = await indexes(database);
    assert.equal(before.opportunity_requests!.length, 12); assert.equal(before.opportunity_responses!.length, 6); assert.equal(before.opportunity_alerts!.length, 6);

    // AC 8: the count script names every place and changes nothing.
    const counted = (await count("before"))!, line = (place: string) => counted.find(item => item.startsWith(`| ${place} |`));
    assert.equal(line("opportunities.level_tier"), "| opportunities.level_tier | 6 | 1 | 1 | 1 | 1 | 4 |");
    assert.equal(line("partner_opportunities.level_tier"), "| partner_opportunities.level_tier | 7 | 1 | 1 | 2 | 1 | 5 |");
    assert.equal(line("results.level_tag"), "| results.level_tag | 6 | 1 | 1 | 1 | 1 | 4 |");
    assert.equal(line("payment_plans.playing_level"), "| payment_plans.playing_level | 13 | 1 | 6 | 1 | 1 | 9 |", "' semi PRO ' counts, 'Semi pro lower' does not");
    assert.equal(line("plan_pathway.window2_level"), "| plan_pathway.window2_level | 6 | 0 | 0 | 0 | 3 | 3 |");
    assert.equal(line("player_contacts.list_json.level"), "| player_contacts.list_json.level | 8 | 1 | 1 | 1 | 1 | 4 |");
    assert.equal(line("player_views.query"), "| player_views.query | 3 | 1 | 0 | 0 | 1 | 2 |");
    assert.equal(line("plan_events.detail_json"), "| plan_events.detail_json | 2 | 0 | 1 | 1 | 1 | 3 |");
    assert.equal(line("payment_plans.letter_snapshot_json"), "| payment_plans.letter_snapshot_json | 10 | 0 | 1 | 1 | 0 | 2 |", "sent letters are left out");
    assert.deepEqual(await everything(database), before, "the count writes nothing");

    await applyMigrationFile(database, MIGRATION);

    const after = await everything(database);
    assert.deepEqual(Object.keys(after), Object.keys(before), "no table is left behind or lost");
    assert.deepEqual(after, expected(before));
    assert.deepEqual(await indexes(database), indexesBefore, "every index is back");
    assert.deepEqual((await database.prepare("PRAGMA foreign_key_check").all()).results, [], "every link still points at its row");
    for (const item of (await count("after"))!.filter(item => /^\| \w+\./.test(item))) assert.match(item, /\| 0 \| 0 \| 0 \| 0 \| 0 \|$/, item);
  } finally { await proxy.dispose(); }
});

test("AC 2, review 3: after the migration the level checks take the stored tiers and the old names the old Worker still writes, no other text, and the foreign keys still act", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    for (const sql of SEED.slice(0, 5)) await database.prepare(sql).run();
    const role = (id: string, level: string) => database.prepare(insert("opportunities", { id, country: "SE", level_tier: level, position: "ST", kind: "trial", opportunity_on: "2026-12-01", passport: "any", created_at: at, updated_at: at })).run();
    for (const [index, level] of STORED_TIERS.entries()) await role(`o-${index}`, level);
    for (const [index, old] of Object.keys(NAMES).entries()) await role(`late-${index}`, old);
    for (const other of ["low pro", "Pro", ""]) await assert.rejects(role("bad", other), /CHECK|constraint/i, other);
    for (const table of ["opportunities", "partner_opportunities", "results"]) {
      const sql = (await database.prepare("SELECT sql FROM sqlite_master WHERE name = ?").bind(table).first<string>("sql"))!;
      assert.ok(sql.replace(/\s+/g, " ").includes(`(${[...LEVEL_TIERS, "College or academy", ...Object.keys(NAMES)].map(q).join(", ")})`), table);
    }
    const request = (id: string, opportunity: string) => database.prepare(insert("opportunity_requests", { id, opportunity_id: opportunity, account_id: "player-a", created_at: at, status_at: at })).run();
    await request("r-1", "o-1");
    await assert.rejects(request("r-2", "no-such-role"), /FOREIGN KEY|constraint/i);
    await assert.rejects(database.prepare("DELETE FROM opportunities WHERE id = 'o-1'").run(), /FOREIGN KEY|constraint/i, "a requested role cannot be deleted");
  } finally { await proxy.dispose(); }
});

test("review 1: in an unsent letter the migration renames the tier fields only; the closer's own words stay as typed", async () => {
  const { proxy, database } = await openPortalDb(BEFORE);
  try {
    for (const sql of plan("sub-own", "Low pro", { playing_level_detail: "Low pro", letter_snapshot_json: snapshot("Low pro") })) await database.prepare(sql).run();
    await applyMigrationFile(database, MIGRATION);
    const row = (await database.prepare("SELECT playing_level, playing_level_detail, letter_snapshot_json AS letter FROM payment_plans WHERE submission_id = 'sub-own'").first<{ playing_level: string; playing_level_detail: string; letter: string }>())!;
    assert.deepEqual([row.playing_level, row.playing_level_detail], ["Entry Pro", "Low pro"]);
    assert.deepEqual(JSON.parse(row.letter), { personalised: { playingLevel: "Entry Pro", playingLevelDetail: "Low pro" }, pathway: { nowLevel: "Entry Pro", window1: { level: "Entry Pro" }, window2: { level: "" } } });
  } finally { await proxy.dispose(); }
});

test("review 2: a saved view is renamed whenever the new query fits 2000 characters; a longer one stays and is still counted", async () => {
  const { proxy, database } = await openPortalDb(BEFORE);
  try {
    await database.prepare(SEED[0]!).run();
    const view = (length: number, level: string) => `level=${level}&q=`.padEnd(length, "x");
    const cases = [["near", view(1993, "Low+pro"), view(1993, "Low+pro").replace("Low+pro", "Entry+Pro")], ["full", view(1994, "Mid+pro"), view(1994, "Mid+pro").replace("Mid+pro", "Mid-Level+Pro")],
      ["over", view(1995, "Mid+pro"), view(1995, "Mid+pro")], ["same", view(2000, "Semi+pro"), view(2000, "Semi+pro").replace("Semi+pro", "Semi+Pro")]] as const;
    for (const [id, query] of cases) await database.prepare(insert("player_views", { id, account_id: "admin-a", name: id, query, created_at: at, updated_at: at })).run();
    await applyMigrationFile(database, MIGRATION);
    for (const [id, , query] of cases) assert.equal(await database.prepare("SELECT query FROM player_views WHERE id = ?").bind(id).first<string>("query"), query, id);
    const counted = (await levelsCount(async sql => (await database.prepare(sql).all<Row>()).results, "after"))!;
    assert.ok(counted.includes("| player_views.query | 4 | 0 | 0 | 0 | 1 | 1 |"));
  } finally { await proxy.dispose(); }
});

test("the migration sets aside every table that can lose rows when `opportunities` is dropped, read from the foreign keys", async () => {
  const { proxy, database } = await openPortalDb(BEFORE);
  try {
    const edges: { child: string; parent: string }[] = [];
    for (const child of await tablesOf(database)) for (const key of (await database.prepare("SELECT \"table\" AS parent FROM pragma_foreign_key_list(?)").bind(child).all<{ parent: string }>()).results) edges.push({ child, parent: key.parent });
    const linked = new Set(["opportunities", "partner_opportunities", "results"]);
    for (let size = 0; size !== linked.size;) { size = linked.size; for (const edge of edges) if (linked.has(edge.parent)) linked.add(edge.child); }
    linked.delete("opportunities"); linked.delete("results");
    const sql = await readFile(resolve("migrations", MIGRATION), "utf8");
    assert.deepEqual([...sql.matchAll(/^CREATE TABLE _stash_(\w+) AS/gm)].map(match => match[1]).sort(), [...linked].sort());
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type IN ('trigger','view')").first<{ n: number }>())?.n, 0, "no trigger or view needs recreating");
  } finally { await proxy.dispose(); }
});
