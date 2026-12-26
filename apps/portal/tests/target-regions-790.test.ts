import assert from "node:assert/strict";
import test from "node:test";
import { validateGoals, goalPrefill, regionNames, savedRegions, toggleKey } from "../src/lib/player-goals";
import type { GoalAnswers } from "../src/lib/player-goals";
import { OLD_REGIONS, REGIONS, allRegionsText, isOldRegion, isRegion, readOverride, readRegions, regionLabel, regionOf } from "../src/lib/regions";
import type { Region } from "../src/lib/regions";
import { LETTER_LIMITS, ROUTES } from "../src/lib/letter-fields";
import type { LetterValues } from "../src/lib/letter-fields";
import { focusParagraphs } from "../src/lib/letter-sections";
import { pathwayText } from "../src/lib/registration";
import { pickPlayersLikeYou, routeRegionOptions, routeText } from "../src/lib/results";
import { regionCountdown } from "../src/lib/window-dates";
import type { WindowRow } from "../src/lib/window-dates";
import { shortlistPrefill } from "../src/lib/shortlist-form";
import { COUNTRY_REGIONS_SQL, countryRegionsCheck } from "../src/lib/release-checks";
import { MANUALS } from "../src/data/manual";
import { handleLeadPrefill } from "../src/server/onboarding-contacts";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { countryRegionRoute, countryRegions, listResults, resultRoute, resultsRoute } from "../src/server/journey-admin";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { activatePlan, planReview } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { clubCard } from "../src/server/player-card";
import { shortlistSources } from "../src/server/shortlist-form";
import { unpaidHome } from "../src/server/unpaid-home";
import { applyMigrationFile, openPortalDb } from "./portal-db";
import { LETTER_SETUP, seedTestPriceList, validAnswers } from "./onboarding-fixtures";

/* Issue #790: Target Regions replace Target Country. The table of the older names and the countries table are written out here from the issue, not read from the code. */
const LABELS = ["Western Europe", "Southern Europe", "Central and Eastern Europe", "Nordics", "Baltics", "North America", "Central America", "Middle East", "Asia", "Australia and New Zealand"];
const ALL = REGIONS.map(region => region.value);
const labels = (regions: readonly string[]) => regions.map(region => REGIONS.find(item => item.value === region)?.label ?? `not a region: ${region}`);
const goals = (targetRegions: string): Partial<GoalAnswers> => ({ goalMove: "step_up", goalPurposes: "regular_minutes", targetRegions });
const OLD_READS: Record<string, string[]> = {
  scandinavia: ["Nordics", "Baltics"], western_europe: ["Western Europe", "Southern Europe"], central_europe: ["Central and Eastern Europe"], eastern_europe: ["Central and Eastern Europe"],
  uk_ireland: ["Western Europe"], north_america: ["North America"], asia: ["Asia", "Middle East"], oceania: ["Australia and New Zealand"],
};

test("AC1, AC2: exactly the ten regions, one or more; none ticked asks for at least one; an unknown key and a repeat are refused", () => {
  assert.deepEqual(REGIONS.map(region => region.label), LABELS);
  assert.deepEqual(validateGoals(goals(ALL.join(","))).goals?.regions, ALL);
  assert.equal(validateGoals(goals("")).errors.targetRegions, "Choose at least one target region.");
  assert.equal(validateGoals(goals("target_asia,mars")).errors.targetRegions, "Choose from the list.");
  assert.equal(validateGoals(goals("target_asia,target_asia")).errors.targetRegions, "Choose each option once.");
  assert.equal(toggleKey(toggleKey("target_nordics", "target_asia", true), "target_nordics", false), "target_asia");
});

test("AC3: the countdown uses the earliest window across the ticked regions", () => {
  const winter = (country: string, closesOn: string): WindowRow => ({ id: country, country, window: "Winter", opensOn: "2027-01-01", closesOn, status: "confirmed" });
  const rows = [winter("FR", "2027-02-02"), winter("GR", "2027-01-20"), winter("LT", "2027-01-10"), winter("SA", "2027-01-05")];
  const at = (...regions: Region[]) => regionCountdown({ today: "2026-12-26", rows, regions, mapping: country => regionOf(country), targetCountry: null }).text;
  assert.equal(at("target_western_europe"), "38 days until the January window closes in France.");
  assert.equal(at("target_western_europe", "target_southern_europe"), "25 days until the January window closes in Greece.");
  assert.equal(at("target_western_europe", "target_southern_europe", "target_baltics"), "15 days until the January window closes in Lithuania.");
});

test("AC7, AC8: an old choice reads by the issue's table; a new tick is never read as an old one", () => {
  assert.deepEqual(Object.fromEntries(OLD_REGIONS.map(old => [old.value, labels(savedRegions(JSON.stringify([old.value])))])), OLD_READS);
  for (const region of ALL) {
    assert.deepEqual(savedRegions(JSON.stringify([region])), [region], "a new tick reads back as itself only");
    assert.ok(isRegion(region) && !isOldRegion(region), "no key is in both lists");
  }
  // An old plan opened and saved with one region unticked keeps the rest as today's regions, so the old wide meaning does not come back.
  const reopened = readRegions(["western_europe", "asia"]);
  assert.deepEqual(labels(reopened), ["Western Europe", "Southern Europe", "Asia", "Middle East"]);
  const saved = validateGoals(goals(reopened.filter(region => region === "target_western_europe" || region === "target_asia").join(","))).goals!.regions;
  assert.deepEqual(labels(savedRegions(JSON.stringify(saved))), ["Western Europe", "Asia"]);
  // Repeats collapse in the order given; an unknown key is dropped.
  assert.deepEqual(labels(readRegions(["uk_ireland", "western_europe", "mars", "central_europe", "eastern_europe"])), ["Western Europe", "Southern Europe", "Central and Eastern Europe"]);
});

test("AC9: each country is in one region by the issue's table, the small territories included; a country in none has no region", () => {
  const expected: Record<string, string> = {
    Nordics: "DK FI IS NO SE FO AX", Baltics: "EE LV LT", "Western Europe": "GB IE FR BE NL LU IM JE GG MC", "Southern Europe": "ES PT IT GR MT CY AD SM VA GI",
    "Central and Eastern Europe": "DE AT CH TR GE AM AZ LI PL CZ SK HU SI HR BA RS ME MK AL XK BG RO MD UA BY RU", "North America": "US CA MX PR",
    "Central America": "BZ CR SV GT HN NI PA CU DO HT JM TT BB BS AG DM GD KN LC VC", "Middle East": "SA AE QA KW BH OM IL JO LB IQ IR SY PS YE",
    Asia: "JP KR CN HK TW TH VN MY SG ID PH IN PK BD KZ UZ", "Australia and New Zealand": "AU NZ",
  };
  for (const [label, codes] of Object.entries(expected)) for (const code of codes.split(" ")) assert.deepEqual(labels([regionOf(code.toLowerCase())!]), [label], code);
  for (const code of ["BR", "AR", "ZA", "NG", "EG", "FJ", "GL", "", "ZZ"]) assert.equal(regionOf(code), null, code);
});

test("AC4: the letter's texts name every ticked region; the longest \"Why this pathway\" is within the field, with no name cut", () => {
  const joined = "Western Europe, Southern Europe, Central and Eastern Europe, Nordics, Baltics, North America, Central America, Middle East, Asia and Australia and New Zealand";
  assert.equal(allRegionsText([...ALL].reverse()), joined, "in list order, whatever the tick order");
  assert.ok(focusParagraphs(ALL, ["Brazil"])[0]!.includes(`we will start with ${joined}.`));
  for (const pkg of ["one_window", "two_window"]) for (const { value } of ROUTES) for (const higher of [false, true]) {
    const text = pathwayText(pkg, value, ALL, higher);
    assert.ok(text.endsWith(`${joined}.`) && text.length <= LETTER_LIMITS.pathway, `${pkg} ${value}: ${text.length}`);
  }
  assert.ok(!pathwayText("two_window", "uk_to_europe", []).includes("starting with"), "no region yet: no empty gap");
});

test("AC10: the older GHL region names prefill the matching regions, today's names too; the wider old meaning is used where a name is in both lists", () => {
  const prefilled = (value: unknown) => labels(regionNames(value).regions);
  for (const old of OLD_REGIONS) assert.deepEqual(prefilled([old.label]), OLD_READS[old.value], old.label);
  for (const label of LABELS.filter(name => !["Western Europe", "Asia"].includes(name))) assert.deepEqual(prefilled(label), [label], label);
  assert.deepEqual(prefilled("Australia and NZ"), ["Australia and New Zealand"]);
  assert.equal(goalPrefill({ legacyGoal: "", preferredRegion: ["Scandinavia", "Oceania"], countriesPreferred: "Greece" }).targetRegions, "target_nordics,target_baltics,target_australia_new_zealand,target_southern_europe");
});

test("AC9: Players like you matches an old route by the regions it reads as; the admin list keeps an old route until another region is picked", () => {
  const result = (id: string, routeFrom: "north_america" | "target_north_america", routeTo: "scandinavia" | "target_baltics" | "target_asia") => ({
    id, label: id, country: "EE", levelTier: "Semi Pro" as const, outcome: "signed" as const, month: "2026-10", permissionConfirmed: true, permissionConfirmedAt: null, permissionConfirmedBy: null, archived: false, routeFrom, routeTo });
  const rows = [result("old", "north_america", "scandinavia"), result("new", "target_north_america", "target_baltics"), result("elsewhere", "target_north_america", "target_asia")];
  const picked = (to: Region) => pickPlayersLikeYou(rows, { from: "target_north_america", to: [to], tier: null }).map(row => row.id).sort();
  assert.deepEqual(picked("target_baltics"), ["new", "old"]);
  assert.deepEqual(picked("target_nordics"), [], "one match only: hidden");
  assert.equal(routeText("north_america", "scandinavia"), "North America to Nordics and Baltics");
  assert.deepEqual(routeRegionOptions("").map(option => option.label), LABELS);
  assert.deepEqual(routeRegionOptions("oceania").map(option => option.label), LABELS, "no name twice");
  assert.equal(routeRegionOptions("oceania").at(-1)!.value, "oceania", "an unchanged save keeps the stored key");
  assert.deepEqual(routeRegionOptions("asia").map(option => option.label), ["Asia and Middle East", ...LABELS]);
});

test("Risk review, finding 1: Players like you reads an older to region with the result's own country, so a match is never in a region the player did not tick", () => {
  const row = (id: string, country: string, routeTo: string) => ({ id, label: id, country, levelTier: "Semi Pro", outcome: "signed", month: "2026-09", permissionConfirmed: true, permissionConfirmedAt: null,
    permissionConfirmedBy: null, archived: false, videoUrl: null, routeFrom: "north_america", routeTo, levelTag: "Mid-Level Pro" }) as Parameters<typeof pickPlayersLikeYou>[0][number];
  const matches = (rows: Parameters<typeof pickPlayersLikeYou>[0], ...to: Region[]) => pickPlayersLikeYou(rows, { from: "target_north_america", to, tier: "Amateur" }).map(item => item.id);
  const greeceCyprus = [row("a", "GR", "eastern_europe"), row("b", "CY", "eastern_europe")];
  assert.deepEqual(matches(greeceCyprus, "target_central_eastern_europe"), []);
  assert.deepEqual(matches(greeceCyprus, "target_southern_europe"), ["a", "b"]);
  const spain = [row("a", "ES", "western_europe"), row("b", "ES", "western_europe")];
  assert.deepEqual([matches(spain, "target_western_europe"), matches(spain, "target_southern_europe")], [[], ["a", "b"]]);
  const sweden = [row("a", "SE", "scandinavia"), row("b", "SE", "scandinavia")];
  assert.deepEqual([matches(sweden, "target_baltics"), matches(sweden, "target_nordics")], [[], ["a", "b"]]);
  // A country in no region (South Africa), or one the older region never covered (Japan): every region of the older key, as before.
  const other = [row("a", "ZA", "scandinavia"), row("b", "JP", "scandinavia")];
  assert.deepEqual([matches(other, "target_nordics"), matches(other, "target_baltics"), matches(other, "target_asia")], [["a", "b"], ["a", "b"], []]);
  assert.equal(routeText("north_america", "western_europe"), "North America to Western Europe and Southern Europe", "the route text stays");
});

test("AC9: an old admin override reads as today's region of the country, else the first region of the old one", () => {
  const cases: [string, string | null, string][] = [["IT", "western_europe", "Southern Europe"], ["EE", "scandinavia", "Baltics"], ["SA", "asia", "Middle East"], ["BR", "western_europe", "Western Europe"], ["DE", "scandinavia", "Nordics"],
    ["GR", "eastern_europe", "Southern Europe"], ["IL", "eastern_europe", "Middle East"], ["GR", "central_europe", "Central and Eastern Europe"], ["DE", null, ""]];
  for (const [country, stored, label] of cases) assert.equal(regionLabel(readOverride(country, stored)), label, `${country} ${stored}`);
});

test("AC12: the manual has no Target country field and says ten regions", () => {
  const manual = JSON.stringify(MANUALS);
  assert.doesNotMatch(manual, /target countr/i);
  assert.match(manual, /Target Regions: tick one or more of the 10 regions/);
});

/* ---------- On the database ---------- */

const ORIGIN = "https://portal.test", NOW = Date.parse("2026-12-26T02:00:00Z"), ADMIN = { id: "lore", role: "admin", status: "active" };
const CLOSER: OnboardingActor = { id: "closer-1", email: "closer@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Cara Closer" };
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const send = (method: string, path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method, body: JSON.stringify(body), headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" } });

test("AC11, AC7: migration 0136 only adds; stored overrides and routes are untouched by it, by reads and by new saves, and the release check still passes", async () => {
  const { proxy, database } = await openPortalDb("0133_shortlist_drafts.sql");
  try {
    const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
    await run("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('lore','Lore','lore@example.test','admin','active',1)");
    for (const [country, before, after] of [["GR", "europe", "eastern_europe"], ["EE", "nordic_baltic", "scandinavia"], ["DE", null, null], ["BR", "asia", "asia"]]) {
      await run("INSERT INTO country_regions_addendum_backup(country, region, updated_at, updated_by, backed_up_at) VALUES (?,?,'x','lore','x')", country, before);
      await run("INSERT INTO country_regions(country, region, updated_at, updated_by) VALUES (?,?,'x','lore')", country, after);
    }
    await run(`INSERT INTO results(id, label, country, level_tier, outcome, result_month, permission_confirmed, created_at, updated_at, route_from, route_to) VALUES ('old', 'O.L.', 'SE', 'Low pro', 'signed', '2026-09', 1, 'x', 'x', 'north_america', 'western_europe')`);
    const tables = async () => (await database.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT IN ('results', 'country_target_regions') ORDER BY name").all()).results;
    const overrides = async () => (await database.prepare("SELECT * FROM country_regions ORDER BY country").all()).results;
    const route = async (id: string) => database.prepare("SELECT route_from, route_to, target_from, target_to FROM results WHERE id = ?").bind(id).first();
    const tablesBefore = await tables(), overridesBefore = await overrides(), resultBefore = await database.prepare("SELECT * FROM results WHERE id = 'old'").first();
    await applyMigrationFile(database, "0136_target_regions.sql");
    assert.deepEqual(await tables(), tablesBefore, "no other table changes");
    assert.deepEqual(await database.prepare("SELECT * FROM results WHERE id = 'old'").first(), { ...resultBefore, target_from: null, target_to: null });

    const deps = { database, now: () => NOW, newId: () => "new" };
    const mapping = await countryRegions(database);
    assert.deepEqual(["GR", "EE", "DE", "BR", "FR"].map(mapping).map(region => regionLabel(region)), ["Southern Europe", "Baltics", "", "Asia", "Western Europe"]);
    // The admin's change goes to the new table and wins; "No region" too. A Window Dates page opened before the release is asked to reload.
    assert.equal((await countryRegionRoute(send("PUT", "/api/country-regions", { country: "BR", region: "target_central_america" }), deps, ADMIN)).status, 200);
    assert.equal((await countryRegionRoute(send("PUT", "/api/country-regions", { country: "GR", region: "none" }), deps, ADMIN)).status, 200);
    assert.equal((await countryRegionRoute(send("PUT", "/api/country-regions", { country: "FR", region: "western_europe" }), deps, ADMIN)).status, 409);
    const edited = await countryRegions(database);
    assert.deepEqual(["GR", "BR", "FR"].map(edited).map(region => regionLabel(region)), ["", "Central America", "Western Europe"]);
    assert.deepEqual(await overrides(), overridesBefore, "the older rows are never written");
    assert.equal(countryRegionsCheck(await database.prepare(COUNTRY_REGIONS_SQL).first<{ current: number; backup: number; mismatched: number }>()).status, "pass");

    // Results: a new route goes to the new columns; an edit that leaves an old route alone keeps its keys; another region replaces the old one.
    // Amateur: a level name that this older schema (before the rename of issue #815) also takes.
    const body = { label: "N.W.", country: "ES", levelTier: "Amateur", outcome: "signed", month: "2026-10", permissionConfirmed: true };
    assert.equal((await resultsRoute(send("POST", "/api/results", { ...body, routeFrom: "target_north_america", routeTo: "target_western_europe" }), deps, ADMIN)).status, 201);
    assert.deepEqual(await route("new"), { route_from: null, route_to: null, target_from: "target_north_america", target_to: "target_western_europe" });
    const shown = async () => Object.fromEntries((await listResults(database)).map(row => [row.id, routeText(row.routeFrom, row.routeTo)]));
    assert.deepEqual(await shown(), { new: "North America to Western Europe", old: "North America to Western Europe and Southern Europe" });
    assert.equal((await resultRoute(send("PATCH", "/api/results/old", { ...body, label: "O.L.", routeFrom: "north_america", routeTo: "western_europe" }), deps, ADMIN, "old")).status, 200);
    assert.deepEqual(await route("old"), { route_from: "north_america", route_to: "western_europe", target_from: null, target_to: null });
    assert.equal((await resultRoute(send("PATCH", "/api/results/old", { ...body, routeFrom: "north_america", routeTo: "target_western_europe" }), deps, ADMIN, "old")).status, 200);
    assert.equal((await shown()).old, "North America to Western Europe");
    assert.equal((await resultRoute(send("PATCH", "/api/results/old", { ...body, routeFrom: "", routeTo: "" }), deps, ADMIN, "old")).status, 200);
    assert.deepEqual(await shown(), { new: "North America to Western Europe", old: null }, "a cleared route does not fall back to the old one");
  } finally { await proxy.dispose(); }
});

test("Risk review, finding 3: a lead picked in a form opened before the release gets no region keys and no unrecognised note; today's form asks for them and gets them", async () => {
  const fields = [{ id: "f-region", name: "Preferred Region", fieldKey: "contact.preferred_region", dataType: "TEXT" }];
  const fetchImpl = (async (input: string | URL | Request) => (new URL(String(input)).pathname.endsWith("/customFields") ? Response.json({ customFields: fields })
    : Response.json({ contact: { id: "lead-1", firstName: "Paul", customFields: [{ id: "f-region", value: "Scandinavia" }] } }))) as typeof fetch;
  const config: GhlConfig = { token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" };
  resetFieldCache();
  const { proxy, database } = await openPortalDb();
  try {
    const lead = async (query: string) => {
      const request = new Request(`${ORIGIN}/api/onboarding/contacts/lead?id=lead-1${query}`, { headers: { host: "portal.test", "sec-fetch-site": "same-origin" } });
      const response = await quietly(() => handleLeadPrefill(request, { database, session: async () => CLOSER, ghl: async () => config, now: () => NOW }));
      assert.equal(response.status, 200);
      return (await response.json() as { lead: { firstName: string; goals: Record<string, string>; unmapped: { regions: string[] } } }).lead;
    };
    const old = await lead(""), today = await lead("&regions=target");
    assert.equal(old.firstName, "Paul");
    assert.ok(!("targetRegions" in old.goals));
    assert.deepEqual(old.unmapped.regions, []);
    assert.equal(today.goals.targetRegions, "target_nordics,target_baltics");
    assert.deepEqual({ ...today, goals: { ...today.goals, targetRegions: undefined } }, { ...old, goals: { ...old.goals, targetRegions: undefined } }, "nothing else differs");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("AC2, AC4 to AC8: a new submission saves only its ticks and no target country, its letter names them, and an old plan still reads its own", async () => {
  const opened = await openPortalDb(), { database } = opened, rendered: LetterValues[] = [];
  try {
    await seedTestPriceList(database);
    await database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('bank:EUR', ?, 'x', 'test')").bind(JSON.stringify({ accountName: "Example Payee Ltd", bankName: "Example Bank", accountNumber: "XX00 TEST 0000", routing: "TESTXX00", address: "" })).run();
    const flow: FlowDeps = { database, files: opened.files, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "Asia/Manila", now: () => NOW,
      mailer: async () => undefined, letterPdf: async values => { rendered.push(values); return new TextEncoder().encode("%PDF-1.7"); } };
    const save = async (email: string, patch: Record<string, unknown>) => {
      const form = new FormData();
      form.set("answers", JSON.stringify(validAnswers({ playerEmail: email, program: "" })));
      form.set("setup", JSON.stringify({ package: "two_window", windows: "", paymentOption: "full", priceRowId: "pr-test-two", offerExpiresOn: "2027-01-10", country: "US", payerIsPlayer: "yes", ...LETTER_SETUP, window1: "2027-07", ...patch }));
      const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
      return quietly(() => handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }),
        { database, session: async () => CLOSER, newFlow: true, flowDeps: async () => flow, zone: "Asia/Manila", now: () => NOW }));
    };
    const saved = async (email: string, patch: Record<string, unknown>) => {
      const response = await save(email, patch);
      assert.equal(response.status, 200, await response.clone().text());
      const { id } = await response.json() as { id: string };
      const row = (await database.prepare("SELECT g.regions_json, p.target_country, p.target_level, s.player_account_id FROM player_goals g JOIN payment_plans p USING (submission_id) JOIN onboarding_submissions s ON s.id = p.submission_id WHERE p.submission_id = ?")
        .bind(id).first<{ regions_json: string; target_country: string | null; target_level: string; player_account_id: string }>())!;
      return { id, ...row };
    };
    const none = await save("none@example.test", { targetRegions: "" });
    assert.equal(none.status, 400);
    assert.equal((await none.json() as { fields: Record<string, string> }).fields.targetRegions, "Choose at least one target region.");

    for (const [index, region] of (["target_western_europe", "target_asia"] as const).entries()) {
      const plan = await saved(`one${index}@example.test`, { targetRegions: region });
      assert.deepEqual([plan.regions_json, plan.target_country, plan.target_level], [JSON.stringify([region]), null, regionLabel(region)]);
      const review = await planReview(database, plan.id, { id: "closer-1", reviewer: false, owner: "closer-1", approver: false }, { zone: "UTC", nowMs: NOW });
      assert.deepEqual(review?.goals?.regions, [regionLabel(region)]);
    }
    // All ten: the personalised letter names each of them, with no country and no gap.
    const why = pathwayText("two_window", "north_america_to_europe", ALL, true);
    const plan = await saved("all@example.test", { targetRegions: ALL.join(","), pathway: why });
    await quietly(() => activatePlan(flow, plan.id));
    const letter = rendered.at(-1)!;
    assert.equal(letter.pathway, why);
    for (const label of LABELS) assert.ok(letter.focus![0]!.includes(label) && letter.pathway.includes(label), label);
    assert.doesNotMatch(JSON.stringify(letter), /target country|undefined|starting with \.|starting with"/i);

    // The club card and the shortlist prefill of a new plan, then of the same player with an older plan (old keys and a target country).
    const card = async () => (await clubCard(database, { contactId: "c1", audience: "player", accountId: plan.player_account_id, now: NOW })).target.regions;
    await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = 'c1' WHERE id = ?").bind(plan.id).run();
    const profile = { player: { preferredCountries: ["Japan"], positions: [], passportCountry: [] }, contact: {}, fields: [] } as unknown as Parameters<typeof shortlistSources>[3];
    const countries = async () => shortlistPrefill(await shortlistSources(database, "c1", plan.player_account_id, profile, "")).countryPreferences;
    assert.deepEqual(await card(), LABELS);
    assert.deepEqual(await countries(), ["JP"], "only what GHL holds");
    const store = (regions: string | null) => database.batch([
      database.prepare("UPDATE payment_plans SET target_country = 'GR' WHERE submission_id = ?").bind(plan.id),
      regions === null ? database.prepare("DELETE FROM player_goals WHERE submission_id = ?").bind(plan.id) : database.prepare("UPDATE player_goals SET regions_json = ? WHERE submission_id = ?").bind(regions, plan.id),
    ]);
    const home = () => unpaidHome({ database, zone: "UTC", now: () => NOW }, { id: plan.player_account_id, name: "All" }, { positions: [], passports: [], passportRegion: "" });
    await store('["scandinavia","asia"]');
    assert.deepEqual(await card(), ["Nordics", "Baltics", "Asia", "Middle East"]);
    assert.deepEqual(await countries(), ["GR", "JP"], "an older plan keeps its target country");
    assert.equal((await home()).marketLine, "Your market: Nordics, Baltics, Asia and 1 more");
    assert.equal((await database.prepare("SELECT regions_json FROM player_goals WHERE submission_id = ?").bind(plan.id).first<{ regions_json: string }>())!.regions_json, '["scandinavia","asia"]', "reading never rewrites");
    await store(null);
    assert.deepEqual(await card(), ["Southern Europe"], "no saved regions: the target country's region");
    assert.equal((await home()).marketLine, "Your market: Southern Europe");

    // A form opened before the release: its older ticks are saved as today's regions, its target country is ignored.
    const stale = await saved("stale@example.test", { targetRegions: "western_europe,oceania", targetCountry: "SE" });
    assert.deepEqual([labels(JSON.parse(stale.regions_json)), stale.target_country, stale.target_level], [["Western Europe", "Southern Europe", "Australia and New Zealand"], null, "Western Europe, Southern Europe and Australia and New Zealand"]);

    // Risk review, finding 2: the generated ending of that form names its target country; the ticked regions take its place.
    const base = "Your goal is two steps, not one.", text = async (patch: Record<string, string>) => {
      const { id } = await saved(`text${++texts}@example.test`, patch);
      return (await database.prepare("SELECT pathway_text FROM payment_plans WHERE submission_id = ?").bind(id).first<{ pathway_text: string }>())!.pathway_text;
    };
    let texts = 0;
    const sweden = { targetRegions: "scandinavia", targetCountry: "SE" };
    assert.equal(await text({ ...sweden, pathway: `${base} Your route is North America to Europe, starting with Sweden.` }), `${base} Your route is North America to Europe, starting with Nordics and Baltics.`);
    assert.equal(await text({ ...sweden, pathway: `${base} We start with Sweden.` }), `${base} We start with Nordics and Baltics.`);
    assert.equal(await text({ ...sweden, pathway: "Sweden suits you. My own words." }), "Sweden suits you. My own words.", "an edited text stays");
    assert.equal(await text({ targetRegions: "target_nordics", pathway: `${base} We start with Sweden.` }), `${base} We start with Sweden.`, "no target country sent: not touched");
    const longest = await text({ targetRegions: ALL.join(","), targetCountry: "SE", pathway: why.replace(allRegionsText(ALL), "Sweden") });
    assert.equal(longest, why); assert.ok(longest.length <= LETTER_LIMITS.pathway, `all ten: ${longest.length}`);
  } finally { await opened.proxy.dispose(); }
});
