import assert from "node:assert/strict";
import test from "node:test";
import { LEVEL_TIERS, RETIRED_TIER, STORED_TIERS, asTier, levelBlock, levelOptions, levelRank, levelTier, playerTier, tierOf } from "../src/lib/levels";
import type { LevelTier } from "../src/lib/levels";
import { describeRow } from "../src/lib/activity-log";
import { WINDOW_LEVEL_OPTIONS, pathwaySnapshot, pathwayView, targetSentence } from "../src/lib/pathway";
import { validateSetup } from "../src/lib/payment-plan";
import { normalizeEdit } from "../src/lib/player-edit";
import { adminWindowBlock } from "../src/lib/player-windows";
import { PLAYING_LEVEL_FIELD_ID, mapPlayer, matchFieldDefs } from "../src/lib/players";
import { parsePlayerQuery } from "../src/lib/player-query";
import { LEVEL_OPTIONS, leadPrefill } from "../src/lib/registration";
import { compareStrongest } from "../src/lib/results";
import { listOpportunities, listResults, opportunitiesRoute, opportunityRoute, previewRoles, resultRoute, resultsRoute } from "../src/server/journey-admin";
import { changeMarket, listMarkets } from "../src/server/market";
import { fitContext, requestOpportunity } from "../src/server/opportunity-requests";
import { createPartner } from "../src/server/partners";
import { partnerSubmissions, staffPartnerOpportunitiesRoute, submitPartnerOpportunity } from "../src/server/partner-opportunities";
import { LETTER_SETUP } from "./onboarding-fixtures";
import { openPortalDb } from "./portal-db";

/* Issue #815 (epic #813): the seven level tiers, the old names and free text that read as them, and College or academy, which stays stored but is offered nowhere. */
const SEVEN = ["Amateur", "High Amateur", "Entry Semi Pro", "Semi Pro", "High Semi Pro", "Entry Pro", "Mid-Level Pro"];
const names = (options: readonly { value: string; label: string }[]) => options.map(option => { assert.equal(option.value, option.label); return option.value; });

test("AC 1: every level choice offers the seven tiers in order; College or academy shows only on a record that holds it, disabled", () => {
  for (const options of [LEVEL_OPTIONS, WINDOW_LEVEL_OPTIONS, levelOptions(), levelOptions(""), levelOptions("Semi Pro"), levelOptions("none")]) assert.deepEqual(names(options), SEVEN);
  assert.ok(levelOptions().every(option => !option.disabled));
  assert.deepEqual(levelOptions(RETIRED_TIER).slice(7), [{ value: RETIRED_TIER, label: RETIRED_TIER, disabled: true }]);
});

test("AC 3: every pair of a player's level and a minimum gives the same answer before and after the rename", () => {
  // The names and steps before issue #815.
  const before = { Amateur: 1, "Low semi pro": 2, "College or academy": 2, "Semi pro": 3, "Low pro": 4, "Mid pro": 5 } as const;
  const after: Record<keyof typeof before, LevelTier> = { Amateur: "Amateur", "Low semi pro": "Entry Semi Pro", "College or academy": "College or academy", "Semi pro": "Semi Pro", "Low pro": "Entry Pro", "Mid pro": "Mid-Level Pro" };
  const all = Object.keys(before) as (keyof typeof before)[];
  for (const player of all) for (const minimum of all) assert.equal(levelBlock(after[player], after[minimum]), before[player] >= before[minimum] ? null : "below_level", `${player} for ${minimum}`);
  for (const minimum of all) assert.equal(levelBlock(null, after[minimum]), "level_missing");
});

test("AC 4: free text reads as the right tier", () => {
  const cases: Record<string, string> = {
    "entry semi pro": "Entry Semi Pro", "Entry-level semi-pro": "Entry Semi Pro", "high amateur": "High Amateur", "Higher level amateur": "High Amateur", "entry pro": "Entry Pro", "Entry level professional": "Entry Pro",
    "mid-level pro": "Mid-Level Pro", "MID LEVEL PRO": "Mid-Level Pro", "middle pro": "Mid-Level Pro", "semi-pro": "Semi Pro", "high semi pro": "High Semi Pro", "High Semi-Pro": "High Semi Pro", "Higher level semi-professional": "High Semi Pro", "Semi pro lower": "Semi Pro", amateur: "Amateur",
    "Amateur or youth": "Amateur", Professional: "Mid-Level Pro", "College or university": RETIRED_TIER, "Sunday league": "", "college entry program": RETIRED_TIER, "entry program": "",
  };
  for (const [text, tier] of Object.entries(cases)) assert.equal(tierOf(text), tier, text);
  for (const tier of STORED_TIERS) assert.deepEqual([tierOf(tier), levelTier(tier.toUpperCase()), asTier(` ${tier} `)], [tier, tier, tier], "a tier's own name reads as itself");
});

test("AC 9: an old name from GHL, the pre-call form, a stored copy or an old link reads as its new tier", () => {
  const defs = matchFieldDefs([]);
  for (const [old, tier] of [["Low semi pro", "Entry Semi Pro"], ["Semi pro", "Semi Pro"], ["Low pro", "Entry Pro"], ["Mid pro", "Mid-Level Pro"]] as const) {
    const contact = { id: "c-1", customFields: [{ id: PLAYING_LEVEL_FIELD_ID, value: old }] };
    assert.equal(mapPlayer(contact, defs).level, tier, "the Players list");
    assert.equal(leadPrefill(contact, []).level, tier, "the closer form");
    assert.deepEqual([tierOf(old), levelTier(old), parsePlayerQuery(new URLSearchParams({ level: old })).level], [tier, tier, tier]);
  }
});

test("a lead whose application says college or university picks no level; their words fill the detail unless there is a playing history", () => {
  const lead = leadPrefill({ id: "c-1", customFields: [{ id: PLAYING_LEVEL_FIELD_ID, value: "College or university" }] }, []);
  assert.deepEqual([lead.level, lead.levelDetail], ["", "College or university"]);
});

test("AC 5, 10: College or academy counts as Entry Semi Pro for a minimum; High Amateur is between Amateur and Entry Semi Pro, and High Semi Pro between Semi Pro and Entry Pro, for a minimum, in the Players sort and in the results order", () => {
  for (const minimum of STORED_TIERS) assert.equal(levelBlock(RETIRED_TIER, minimum), levelBlock("Entry Semi Pro", minimum), minimum);
  for (const tier of STORED_TIERS) assert.equal(levelBlock(tier, RETIRED_TIER), levelBlock(tier, "Entry Semi Pro"), tier);
  assert.deepEqual([levelBlock("High Amateur", "Amateur"), levelBlock("High Amateur", "High Amateur"), levelBlock("High Amateur", "Entry Semi Pro"), levelBlock("Amateur", "High Amateur"), levelBlock("Entry Semi Pro", "High Amateur")],
    [null, null, "below_level", "below_level", null]);
  assert.deepEqual([levelBlock("High Semi Pro", "Semi Pro"), levelBlock("High Semi Pro", "High Semi Pro"), levelBlock("High Semi Pro", "Entry Pro"), levelBlock("Semi Pro", "High Semi Pro"), levelBlock("Entry Pro", "High Semi Pro")],
    [null, null, "below_level", "below_level", null]);
  assert.deepEqual([...LEVEL_TIERS].sort((a, b) => levelRank(a)! - levelRank(b)!), SEVEN);
  const result = (levelTier: LevelTier) => ({ id: levelTier, label: "A", country: "SE", levelTier, outcome: "trial" as const, month: "2026-10", permissionConfirmed: true, permissionConfirmedAt: null, permissionConfirmedBy: null, archived: false });
  assert.deepEqual([...LEVEL_TIERS].map(result).sort(compareStrongest).map(row => row.levelTier), [...SEVEN].reverse());
});

const ORIGIN = "https://portal.test", AT = "2026-11-27T10:00:00Z", admin = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
const send = (path: string, method: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method, headers: { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin" }, body: JSON.stringify(body) });

test("AC 1, 5: the server takes College or academy only where the record already holds it: opportunities, results, a partner's submission and markets", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const deps = { database, now: () => Date.parse(AT) }, run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
    const level = (table: string, id: string) => database.prepare(`SELECT level_tier FROM ${table} WHERE id = ?`).bind(id).first<string>("level_tier");
    await run("INSERT INTO account(id,name,email,emailVerified,role,status) VALUES ('admin-1','Ada','ada@example.test',1,'admin','active'),('p-1','Pia','pia@example.test',1,'player','active')");
    const role = (levelTier: string, patch = {}) => ({ country: "SE", levelTier, positions: ["ST"], kind: "trial", opportunityOn: "2026-12-01", passport: "any", ...patch });
    const result = (levelTier: string, levelTag: string, patch = {}) => ({ label: "A.", country: "SE", levelTier, outcome: "trial", month: "2026-10", permissionConfirmed: false, levelTag, ...patch });
    for (const old of [RETIRED_TIER, "Pro", "constructor"]) {
      assert.equal((await opportunitiesRoute(send("/api/opportunities", "POST", role(old)), deps, admin)).status, 400, old);
      assert.equal((await resultsRoute(send("/api/results", "POST", result(old, "")), deps, admin)).status, 400, old);
      assert.equal((await resultsRoute(send("/api/results", "POST", result("Semi Pro", old)), deps, admin)).status, 400, old);
    }
    assert.equal((await opportunitiesRoute(send("/api/opportunities", "POST", role("High Amateur")), deps, admin)).status, 201);

    await run("INSERT INTO opportunities(id,country,level_tier,position,kind,opportunity_on,passport,created_at,updated_at) VALUES ('kept','SE',?,'ST','trial','2026-12-01','any','t','t'),('semi','SE','Semi Pro','ST','trial','2026-12-01','any','t','t')", RETIRED_TIER);
    const editRole = (id: string, body: unknown) => opportunityRoute(send(`/api/opportunities/${id}`, "PATCH", body), deps, admin, id);
    assert.equal((await editRole("kept", role(RETIRED_TIER, { country: "NO" }))).status, 200, "another field changes, the level stays");
    assert.equal(await level("opportunities", "kept"), RETIRED_TIER);
    assert.equal((await editRole("semi", role(RETIRED_TIER))).status, 400);
    assert.equal((await editRole("gone", role("Semi Pro"))).status, 404);
    assert.equal((await editRole("kept", role("Entry Semi Pro"))).status, 200);
    assert.equal((await editRole("kept", role(RETIRED_TIER))).status, 400, "once changed, it cannot come back");

    await run("INSERT INTO results(id,label,country,level_tier,outcome,result_month,created_at,updated_at,level_tag) VALUES ('kept','A.','SE',?,'trial','2026-10','t','t',NULL)", RETIRED_TIER);
    const editResult = (body: unknown) => resultRoute(send("/api/results/kept", "PATCH", body), deps, admin, "kept");
    assert.equal((await editResult(result(RETIRED_TIER, "", { country: "NO" }))).status, 200);
    assert.equal((await editResult(result(RETIRED_TIER, RETIRED_TIER))).status, 400, "the tag is a level of its own");

    const partner = await createPartner(deps, "admin-1", { name: "Agency" });
    for (const [id, tier] of [[crypto.randomUUID(), RETIRED_TIER], [crypto.randomUUID(), "Semi Pro"]]) {
      await run("INSERT INTO partner_opportunities(id,partner_id,submitted_by,country,team,positions_json,passport,kind,level_tier,created_at) VALUES (?,?,'p-1','SE','T','[\"ST\"]','any','trial',?,'t')", id, partner.id, tier);
      const answer = await staffPartnerOpportunitiesRoute(send(`/api/partner-opportunities/${id}`, "PATCH", { action: "publish", opportunity: role(RETIRED_TIER) }), deps, admin, id);
      assert.equal(answer.status, tier === RETIRED_TIER ? 200 : 400, tier);
    }

    await run("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('p-1','c-1','admin-1')");
    const market = (body: unknown) => changeMarket(deps, admin, "c-1", body);
    assert.equal((await market({ op: "add_market", country: "SE", levelTier: RETIRED_TIER })).ok, false);
    await run("INSERT INTO player_markets(id,account_id,country,level_tier,created_at,updated_at) VALUES ('m-old','p-1','SE',?,'t','t'),('m-new','p-1','SE','Semi Pro','t','t')", RETIRED_TIER);
    assert.deepEqual(await market({ op: "edit_market", id: "m-old", country: "NO", levelTier: RETIRED_TIER }), { ok: true, id: "m-old" });
    assert.deepEqual(await market({ op: "edit_market", id: "m-new", country: "NO", levelTier: RETIRED_TIER }), { ok: false, status: 400, error: "Choose the level tier." });
  } finally { await proxy.dispose(); }
});

/** The renames, and the rows a test needs around them. */
const RENAMES = [["Low semi pro", "Entry Semi Pro"], ["Semi pro", "Semi Pro"], ["Low pro", "Entry Pro"], ["Mid pro", "Mid-Level Pro"]] as const;
const ROLE = { country: "SE", positions: ["ST"], kind: "trial", opportunityOn: "2026-12-01", passport: "any" };
const RESULT = { label: "A.", country: "SE", outcome: "trial", month: "2026-10", permissionConfirmed: false };
async function seeded() {
  const { proxy, database } = await openPortalDb(), deps = { database, now: () => Date.parse(AT) };
  const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
  await run("INSERT INTO account(id,name,email,emailVerified,role,status) VALUES ('admin-1','Ada','ada@example.test',1,'admin','active'),('p-1','Pia','pia@example.test',1,'player','active')");
  await run("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('p-1','c-1','admin-1')");
  return { proxy, database, deps, run, partner: await createPartner(deps, "admin-1", { name: "Agency" }) };
}

test("review 3: an old name the old Worker writes after the migration is saved, and every read shows and uses its new tier", async () => {
  const { proxy, database, deps, run, partner } = await seeded();
  try {
    for (const [index, [old]] of RENAMES.entries()) {
      await run("INSERT INTO opportunities(id,country,level_tier,position,kind,opportunity_on,passport,status,created_at,updated_at) VALUES (?,'SE',?,'ST','trial','2026-12-01','any','open',?,?)", `late-${index}`, old, AT, AT);
      await run("INSERT INTO partner_opportunities(id,partner_id,submitted_by,country,team,positions_json,passport,kind,level_tier,created_at) VALUES (?,?,'p-1','SE','T','[\"ST\"]','any','trial',?,?)", `late-${index}`, partner.id, old, AT);
      await run("INSERT INTO results(id,label,country,level_tier,level_tag,outcome,result_month,created_at,updated_at) VALUES (?,'A.','SE',?,?,'trial','2026-10','t','t')", `late-${index}`, old, old);
      await run("INSERT INTO player_markets(id,account_id,country,level_tier,sort,created_at,updated_at) VALUES (?,'p-1','SE',?,?,'t','t')", `late-${index}`, old, index);
    }
    const byId = <T extends { id: string }>(rows: T[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id)), renamed = RENAMES.map(([, tier]) => tier);
    assert.deepEqual(byId(await listOpportunities(database)).map(row => row.levelTier), renamed, "the Opportunities log");
    assert.deepEqual((await previewRoles(database, Date.parse(AT))).map(row => row.levelTier).sort(), [...renamed].sort(), "the completed player's preview");
    assert.deepEqual(byId(await partnerSubmissions(database, partner.id)).map(row => row.levelTier), renamed, "the partner's submissions");
    assert.deepEqual(byId(await listResults(database)).map(row => [row.levelTier, row.levelTag]), renamed.map(tier => [tier, tier]), "Results");
    assert.deepEqual((await listResults(database)).sort(compareStrongest).map(row => row.levelTier), [...renamed].reverse(), "and their order");
    assert.deepEqual((await listMarkets(database, "p-1")).map(row => row.levelTier), renamed, "the markets");

    // A plan, its pathway and the market events.
    const path = { commitment: "undecided", proven_spender: 0, window1: "2027-01", window1_level: "Low pro", window1_why: "mens_minutes", window2_level: "Mid pro", window2_why: "full_season", letter_version: "full", one_window_minor: 1, two_window_minor: 2 };
    const snapshot = pathwaySnapshot(path, "Semi pro", "2026-12-31"), view = pathwayView(path);
    assert.deepEqual([snapshot.nowLevel, snapshot.window1.level, snapshot.window2.level], ["Semi Pro", "Entry Pro", "Mid-Level Pro"], "the letter and the unpaid Home");
    assert.match(view.window1, /, Entry Pro\. /); assert.match(view.window2, /^Ideal level: Mid-Level Pro\. /);
    assert.match(targetSentence("Low pro"), /Entry Pro/);
    assert.equal(adminWindowBlock({ submissionId: "s", name: "Pia", row: null, activatedAt: null, window2Level: "Mid pro" }).window2Level, "Mid-Level Pro");
    const event = { id: "e", at: AT, source: "plan" as const, kind: "market_added", type: "journey" as never, contactId: null, playerName: null, submissionId: "s", refId: null, actorId: null, actorName: null, actorRole: null, detail: { country: "SE", levelTier: "Low pro" } };
    assert.match(describeRow(event).title, /Entry Pro$/);

    // A player whose stored level is an old name asks for a role whose minimum is one: judged as the new tiers, and the row is written.
    await run("INSERT INTO player_contacts(contact_id,status,list_json,added_by,created_at,updated_at) VALUES ('c-1','active',?,'import','t','t')", JSON.stringify({ level: "Low pro" }));
    const context = await fitContext(database, "p-1", { positions: ["ST"], passports: ["Sweden"] }, "Asia/Manila", Date.parse(AT));
    assert.equal(context.player.tier, "Entry Pro");
    const ask = (id: string) => requestOpportunity(deps, "p-1", context, { opportunityId: id, confirmed: true });
    assert.equal((await ask("late-2")).ok, true, "Low pro for Low pro");
    assert.deepEqual(await ask("late-3").then(result => [result.ok, "status" in result && result.status]), [false, 409], "Mid pro is above");
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM opportunity_requests WHERE account_id = 'p-1'").first<number>("n"), 1);
  } finally { await proxy.dispose(); }
});

test("review 4: a form opened before the deploy still sends an old name; every input that carries a level takes it and stores the new one", async () => {
  const { proxy, database, deps, run, partner } = await seeded();
  try {
    const level = (table: string, id: string, column = "level_tier") => database.prepare(`SELECT ${column} FROM ${table} WHERE id = ?`).bind(id).first<string>(column);
    await run("INSERT INTO opportunities(id,country,level_tier,position,kind,opportunity_on,passport,created_at,updated_at) VALUES ('op','SE','Entry Pro','ST','trial','2026-12-01','any','t','t')");
    await run("INSERT INTO results(id,label,country,level_tier,outcome,result_month,created_at,updated_at) VALUES ('re','A.','SE','Entry Pro','trial','2026-10','t','t')");
    for (const [old, tier] of RENAMES) {
      const created = await opportunitiesRoute(send("/api/opportunities", "POST", { ...ROLE, levelTier: old }), deps, admin);
      assert.equal(created.status, 201, old);
      assert.equal(await level("opportunities", (await created.json() as { id: string }).id), tier);
      assert.equal((await opportunityRoute(send("/api/opportunities/op", "PATCH", { ...ROLE, levelTier: old, requirements: "New" }), deps, admin, "op")).status, 200, old);
      assert.equal(await level("opportunities", "op"), tier);
      assert.equal((await resultRoute(send("/api/results/re", "PATCH", { ...RESULT, levelTier: old, levelTag: old }), deps, admin, "re")).status, 200, old);
      assert.deepEqual([await level("results", "re"), await level("results", "re", "level_tag")], [tier, tier]);
      const market = await changeMarket(deps, admin, "c-1", { op: "add_market", country: "SE", levelTier: old });
      assert.ok(market.ok); assert.equal(await level("player_markets", market.id!), tier);
      assert.equal((await changeMarket(deps, admin, "c-1", { op: "edit_market", id: market.id, country: "NO", levelTier: old })).ok, true);
      assert.equal(await level("player_markets", market.id!), tier);
      const sent = await submitPartnerOpportunity(deps, { partnerId: partner.id, accountId: "p-1" }, { country: "SE", team: old, positions: ["ST"], passport: "any", kind: "trial", levelTier: old });
      assert.equal(sent.status, 201, old);
      const submission = (await database.prepare("SELECT id, level_tier FROM partner_opportunities WHERE team = ?").bind(old).first<{ id: string; level_tier: string }>())!;
      assert.equal(submission.level_tier, tier);
      const published = await staffPartnerOpportunitiesRoute(send(`/api/partner-opportunities/${submission.id}`, "PATCH", { action: "publish", opportunity: { ...ROLE, levelTier: old } }), deps, admin, submission.id);
      assert.equal(published.status, 200, old);
      assert.equal(await level("opportunities", (await published.json() as { opportunityId: string }).opportunityId), tier);
      assert.equal(normalizeEdit("tier", old), tier, "Edit player and Set level");
    }
    // The closer form: the current level and both window levels.
    const checked = validateSetup({
      package: "one_window", windows: "Winter 2027", paymentOption: "full", btPrice: "2500", offerExpiresOn: "2026-11-30", country: "DE", payerName: "Pat Payer", payerEmail: "payer@example.test",
      payerPhoneCountry: "us", payerWhatsappNational: "202 555 0147", ...LETTER_SETUP, playingLevel: "Low semi pro", playingLevelDetail: "Low semi pro", window1Level: "Low pro", window2Level: "Mid pro",
    }, "2026-11-18", Date.parse("2026-11-18T02:00:00Z"));
    assert.ok(checked.ok, JSON.stringify(checked));
    const { letter, planPathway: pathway } = checked.setup;
    assert.deepEqual([letter.playingLevel, letter.playingLevelDetail, pathway.window1Level, pathway.window2Level], ["Entry Semi Pro", "Low semi pro", "Entry Pro", "Mid-Level Pro"], "the closer's own words stay");
  } finally { await proxy.dispose(); }
});

test("AC 1: the server saves each of the seven tiers on an opportunity, a result and its tag, a partner's submission and a market", async () => {
  const { proxy, database, deps, partner } = await seeded();
  try {
    for (const tier of SEVEN) {
      assert.equal((await opportunitiesRoute(send("/api/opportunities", "POST", { ...ROLE, levelTier: tier }), deps, admin)).status, 201, tier);
      assert.equal((await resultsRoute(send("/api/results", "POST", { ...RESULT, levelTier: tier, levelTag: tier }), deps, admin)).status, 201, tier);
      assert.equal((await submitPartnerOpportunity(deps, { partnerId: partner.id, accountId: "p-1" }, { country: "SE", team: tier, positions: ["ST"], passport: "any", kind: "trial", levelTier: tier })).status, 201, tier);
      assert.equal((await changeMarket(deps, admin, "c-1", { op: "add_market", country: "SE", levelTier: tier })).ok, true, tier);
    }
    for (const [table, column] of [["opportunities", "level_tier"], ["results", "level_tier"], ["results", "level_tag"], ["partner_opportunities", "level_tier"], ["player_markets", "level_tier"]]) {
      const { results } = await database.prepare(`SELECT ${column} AS level FROM ${table}`).all<{ level: string }>();
      assert.deepEqual(results.map(row => row.level).sort(), [...SEVEN].sort(), `${table}.${column}`);
    }
  } finally { await proxy.dispose(); }
});

test("review 5: a level text that is also a property of every object names no tier, so the plan's tier decides", () => {
  for (const text of ["constructor", "toString", "valueOf", "__proto__", "hasOwnProperty"]) {
    assert.equal(levelTier(text), null, text);
    assert.equal(playerTier(text, "Low pro"), "Entry Pro", text);
    assert.equal(playerTier(null, text), null, `${text}: the plan's level is not known either`);
  }
  assert.equal(levelBlock(playerTier("constructor", "Low pro"), "Amateur"), null);
});
