import assert from "node:assert/strict";
import test from "node:test";
import { LEVEL_TIERS, RETIRED_TIER, STORED_TIERS, asTier, levelBlock, levelOptions, levelRank, levelTier, tierOf } from "../src/lib/levels";
import type { LevelTier } from "../src/lib/levels";
import { WINDOW_LEVEL_OPTIONS } from "../src/lib/pathway";
import { PLAYING_LEVEL_FIELD_ID, mapPlayer, matchFieldDefs } from "../src/lib/players";
import { parsePlayerQuery } from "../src/lib/player-query";
import { LEVEL_OPTIONS, leadPrefill } from "../src/lib/registration";
import { compareStrongest } from "../src/lib/results";
import { opportunitiesRoute, opportunityRoute, resultRoute, resultsRoute } from "../src/server/journey-admin";
import { changeMarket } from "../src/server/market";
import { createPartner } from "../src/server/partners";
import { staffPartnerOpportunitiesRoute } from "../src/server/partner-opportunities";
import { openPortalDb } from "./portal-db";

/* Issue #815 (epic #813): the six level tiers, the old names and free text that read as them, and College or academy, which stays stored but is offered nowhere. */
const SIX = ["Amateur", "High Amateur", "Entry Semi Pro", "Semi Pro", "Entry Pro", "Mid-Level Pro"];
const names = (options: readonly { value: string; label: string }[]) => options.map(option => { assert.equal(option.value, option.label); return option.value; });

test("AC 1: every level choice offers the six tiers in order; College or academy shows only on a record that holds it, disabled", () => {
  for (const options of [LEVEL_OPTIONS, WINDOW_LEVEL_OPTIONS, levelOptions(), levelOptions(""), levelOptions("Semi Pro"), levelOptions("none")]) assert.deepEqual(names(options), SIX);
  assert.ok(levelOptions().every(option => !option.disabled));
  assert.deepEqual(levelOptions(RETIRED_TIER).slice(6), [{ value: RETIRED_TIER, label: RETIRED_TIER, disabled: true }]);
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
    "mid-level pro": "Mid-Level Pro", "MID LEVEL PRO": "Mid-Level Pro", "middle pro": "Mid-Level Pro", "semi-pro": "Semi Pro", "High Semi-Pro": "Semi Pro", "Semi pro lower": "Semi Pro", amateur: "Amateur",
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

test("AC 5, 10: College or academy counts as Entry Semi Pro for a minimum; High Amateur is between Amateur and Entry Semi Pro for a minimum, in the Players sort and in the results order", () => {
  for (const minimum of STORED_TIERS) assert.equal(levelBlock(RETIRED_TIER, minimum), levelBlock("Entry Semi Pro", minimum), minimum);
  for (const tier of STORED_TIERS) assert.equal(levelBlock(tier, RETIRED_TIER), levelBlock(tier, "Entry Semi Pro"), tier);
  assert.deepEqual([levelBlock("High Amateur", "Amateur"), levelBlock("High Amateur", "High Amateur"), levelBlock("High Amateur", "Entry Semi Pro"), levelBlock("Amateur", "High Amateur"), levelBlock("Entry Semi Pro", "High Amateur")],
    [null, null, "below_level", "below_level", null]);
  assert.deepEqual([...LEVEL_TIERS].sort((a, b) => levelRank(a)! - levelRank(b)!), SIX);
  const result = (levelTier: LevelTier) => ({ id: levelTier, label: "A", country: "SE", levelTier, outcome: "trial" as const, month: "2026-10", permissionConfirmed: true, permissionConfirmedAt: null, permissionConfirmedBy: null, archived: false });
  assert.deepEqual([...LEVEL_TIERS].map(result).sort(compareStrongest).map(row => row.levelTier), [...SIX].reverse());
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
    for (const old of [RETIRED_TIER, "Low pro", "Semi pro"]) {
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
