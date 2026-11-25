import assert from "node:assert/strict";
import test from "node:test";
import { STRUGGLES, goalsOfRow, savedRegions, toggleKey, validateGoals } from "../src/lib/player-goals";
import { LEGACY_STRUGGLES, mapLegacyStruggles } from "../src/lib/struggles";
import { LEGACY_REGION_TICKS, REGIONS, mapLegacyOverride, mapLegacyRegions, regionMapping, regionOf } from "../src/lib/regions";
import type { GoalAnswers } from "../src/lib/player-goals";
import { leadPrefill, prefillPatches } from "../src/lib/registration";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { activatePlan, paymentScreen, planReview } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { playerTasks } from "../src/server/player-tasks";
import { unpaidHome } from "../src/server/unpaid-home";
import type { Mail } from "../src/lib/approval-notice";
import type { LetterValues } from "../src/lib/letter-fields";
import { applyMigrationFile, openPortalDb } from "./portal-db";
import { LETTER_SETUP, validAnswers, seedTestPriceList } from "./onboarding-fixtures";

/* Issue #198 (Addendum A1): the goal in two parts, the target regions and the struggles. The limits, the prefill from partial GHL data, and no struggle reaching the player.
   Issue #243: the pack's 8 regions and 7 struggles, and the mapping of the Addendum A records. */
const goals = (patch: Partial<GoalAnswers> = {}): GoalAnswers => ({
  goalMove: "step_up", goalMoveOther: "", goalPurposes: "regular_minutes", goalPurposeOther: "", targetRegions: "central_europe", struggles: "", struggleOther: "", ...patch,
});

test("limits: the move is one and required, 1 or 2 purposes, any number of the 7 struggles (optional), each Other needs its own words, unknown and old keys and repeats refused", () => {
  assert.ok(validateGoals(goals()).goals);
  assert.ok(validateGoals(goals({ goalMove: "" })).errors.goalMove);
  assert.ok(validateGoals(goals({ goalMove: "step_up,back_up" })).errors.goalMove, "one move only");
  assert.ok(validateGoals(goals({ goalPurposes: "" })).errors.goalPurposes, "at least one purpose");
  assert.deepEqual(validateGoals(goals({ goalPurposes: "regular_minutes,earn_living" })).goals?.purposes, ["regular_minutes", "earn_living"]);
  assert.equal(validateGoals(goals({ goalPurposes: "regular_minutes,earn_living,get_seen" })).errors.goalPurposes, "Choose up to 2.");
  assert.deepEqual(validateGoals(goals({ struggles: "" })).goals?.struggles, [], "struggles are optional");
  assert.deepEqual(validateGoals(goals({ struggles: "free_agent,no_network" })).goals?.struggles, ["free_agent", "no_network"]);
  assert.deepEqual(validateGoals(goals({ struggles: STRUGGLES.map(item => item.value).join(",") })).goals?.struggles.length, 7, "no limit on ticks");
  assert.equal(validateGoals(goals({ struggles: "age" })).errors.struggles, "Choose from the list.", "an Addendum A key is not offered");
  assert.ok(validateGoals(goals({ struggles: "no_network,no_network" })).errors.struggles, "no repeats");
  assert.ok(validateGoals(goals({ goalPurposes: "fame" })).errors.goalPurposes, "unknown key");
  // "Other, in their words": required text (1 to 200 characters) on each field that picks it; a text without "Other" is not kept.
  assert.ok(validateGoals(goals({ goalMove: "other" })).errors.goalMoveOther);
  assert.ok(validateGoals(goals({ goalPurposes: "other" })).errors.goalPurposeOther);
  assert.ok(validateGoals(goals({ struggles: "other" })).errors.struggleOther);
  assert.ok(validateGoals(goals({ goalMove: "other", goalMoveOther: "x".repeat(201) })).errors.goalMoveOther);
  const other = validateGoals(goals({ goalMove: "other", goalMoveOther: "  Play  in Sweden ", struggles: "other", struggleOther: "Coach left", goalPurposeOther: "ignored" })).goals;
  assert.deepEqual([other?.moveOther, other?.struggleOther, other?.purposeOther], ["Play in Sweden", "Coach left", null]);
});

test("regions, issue #243: the pack's 8 in pack order, at least one; Open to anywhere and the Addendum A keys are gone; ticks keep their order", () => {
  assert.deepEqual(REGIONS.map(item => item.label), ["Scandinavia", "Central Europe", "Eastern Europe", "Western Europe", "UK and Ireland", "North America", "Asia", "Oceania"]);
  assert.deepEqual(validateGoals(goals({ targetRegions: REGIONS.map(item => item.value).join(",") })).goals?.regions.length, 8);
  assert.deepEqual(validateGoals(goals({ targetRegions: "uk_ireland,asia" })).goals?.regions, ["uk_ireland", "asia"]);
  for (const old of ["anywhere", "europe", "nordic_baltic"]) assert.equal(validateGoals(goals({ targetRegions: old })).errors.targetRegions, "Choose from the list.", old);
  assert.ok(validateGoals(goals({ targetRegions: "" })).errors.targetRegions, "at least one");
  assert.equal(toggleKey("scandinavia", "asia", true), "scandinavia,asia");
  assert.equal(toggleKey("scandinavia,asia", "asia", true), "scandinavia,asia", "each once");
  assert.equal(toggleKey("scandinavia,asia", "scandinavia", false), "asia");
});

test("the 8-region resolver: every country in one region (Baltics in Scandinavia, the TW split of Europe); an admin override wins, also to no region", () => {
  const expect: Record<string, string | null> = {
    SE: "scandinavia", NO: "scandinavia", EE: "scandinavia", LV: "scandinavia", LT: "scandinavia", GB: "uk_ireland", IE: "uk_ireland", JE: "uk_ireland", FR: "western_europe",
    ES: "western_europe", PT: "western_europe", IT: "western_europe", NL: "western_europe", DE: "central_europe", PL: "central_europe", CH: "central_europe", HU: "central_europe",
    HR: "eastern_europe", GR: "eastern_europe", RO: "eastern_europe", TR: "eastern_europe", UA: "eastern_europe", US: "north_america", MX: "north_america", AU: "oceania",
    NZ: "oceania", JP: "asia", SA: "asia", BR: null, ZA: null,
  };
  for (const [country, region] of Object.entries(expect)) assert.equal(regionOf(country.toLowerCase()), region, country);
  const mapping = regionMapping(new Map([["DE", null], ["BR", "western_europe"], ["EE", "eastern_europe"]]));
  assert.deepEqual(["DE", "BR", "EE", "FR"].map(mapping), [null, "western_europe", "eastern_europe", "western_europe"]);
});

test("mapping of old records, issue #243: every Addendum A struggle and region has a defined result; order kept, repeats removed, unknown keys dropped", () => {
  // Struggles: the issue table; Injury or a break and Age dropped; Other kept (old plans keep their words and lines).
  assert.deepEqual(Object.fromEntries(LEGACY_STRUGGLES.map(item => [item.value, mapLegacyStruggles([item.value])])), {
    no_cv_video: ["weak_video"], no_game_time: ["no_mens_minutes"], unsure_leagues: ["unsure_level"], passport_visa: ["passport_limits"], without_club: ["free_agent"],
    injury_break: [], age: [], clubs_no_reply: ["no_network"], let_down: ["bad_experience"],
  });
  assert.deepEqual(mapLegacyStruggles(["let_down", "age", "other", "no_cv_video", "weak_video", "nope"]), ["bad_experience", "other", "weak_video"]);
  for (const item of STRUGGLES) assert.deepEqual(mapLegacyStruggles([item.value]), [item.value], "a pack key stays");
  // Regions: Europe → the 4 European regions, Scandinavia and the Baltics → Scandinavia, Australia and NZ (oceania) → Oceania, anywhere → all 8.
  assert.deepEqual(Object.fromEntries(Object.keys(LEGACY_REGION_TICKS).map(key => [key, mapLegacyRegions([key])])), {
    nordic_baltic: ["scandinavia"], europe: ["central_europe", "eastern_europe", "western_europe", "uk_ireland"], north_america: ["north_america"], oceania: ["oceania"],
    asia: ["asia"], anywhere: REGIONS.map(item => item.value),
  });
  assert.deepEqual(mapLegacyRegions(["asia", "europe", "nordic_baltic", "central_europe", "mars"]), ["asia", "central_europe", "eastern_europe", "western_europe", "uk_ireland", "scandinavia"]);
  // Reading a stored row maps an Addendum A key that is still there.
  assert.deepEqual(savedRegions('["anywhere"]').length, 8);
  assert.deepEqual(goalsOfRow({ move_key: "step_up", move_other: null, purposes_json: '["get_seen"]', purpose_other: null, regions_json: '["nordic_baltic"]', struggles_json: '["age","let_down"]', struggle_other: null }).struggles, ["bad_experience"]);
  // Admin overrides: Europe → the country's own European region, else Central Europe; NULL stays NULL.
  assert.deepEqual([["FR", "europe"], ["GB", "europe"], ["RO", "europe"], ["DE", "europe"], ["SE", "europe"], ["BR", "europe"], ["EE", "nordic_baltic"], ["BR", "asia"], ["DE", null]]
    .map(([country, region]) => mapLegacyOverride(country!, region)), ["western_europe", "uk_ireland", "eastern_europe", "central_europe", "central_europe", "central_europe", "scandinavia", "asia", null]);
});

test("migration 0059 maps saved records the same way, keeps every old value in the backup tables, deactivates the 9 old rows and rebuilds country_regions for the 8 values", async () => {
  const { proxy, database } = await openPortalDb("0058_country_regions.sql");
  try {
    const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
    const goalsRow = async (id: string, regions: string, struggles: string) => {
      await run("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status) VALUES (?,'x','x','x',?,'{}','[]','pending_review')", id, `${id}@example.test`);
      await run(`INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country,
        settlement_currency, payer_name, payer_email, payer_whatsapp, created_at, updated_at) VALUES (?, ?, ?, 'one_window', '[]', 'full', 1, 1, 0, '2026-12-31', 'PH', 'EUR', 'Payer', 'p@example.test', '+63900', 'x', 'x')`,
        id, `CODE${id.toUpperCase()}X`, `REF-${id}`);
      return run("INSERT INTO player_goals(submission_id, move_key, purposes_json, regions_json, struggles_json, struggle_other, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)",
      id, "step_up", '["get_seen"]', regions, struggles, struggles.includes("other") ? "Coach left" : null, "x", "x");
    };
    await goalsRow("a", '["europe","asia"]', '["no_game_time","no_cv_video"]');
    await goalsRow("b", '["anywhere"]', '["age","let_down"]');
    await goalsRow("c", '["nordic_baltic","oceania"]', '["other","injury_break"]');
    await goalsRow("d", '["north_america"]', "[]");
    for (const [country, region] of [["FR", "europe"], ["GB", "europe"], ["SE", "europe"], ["EE", "nordic_baltic"], ["BR", "asia"], ["DE", null]] as const)
      await run("INSERT INTO country_regions(country, region, updated_at, updated_by) VALUES (?,?,?,?)", country, region, "2026-11-24T01:00:00.000Z", "admin-1");
    const before = (await database.prepare("SELECT submission_id, regions_json, struggles_json FROM player_goals ORDER BY 1").all()).results;
    await applyMigrationFile(database, "0059_pack_struggles_regions.sql");
    const after = (await database.prepare("SELECT submission_id, regions_json, struggles_json, struggle_other FROM player_goals ORDER BY 1").all()).results;
    assert.deepEqual(after, [
      { submission_id: "a", regions_json: '["central_europe","eastern_europe","western_europe","uk_ireland","asia"]', struggles_json: '["no_mens_minutes","weak_video"]', struggle_other: null },
      { submission_id: "b", regions_json: JSON.stringify(REGIONS.map(item => item.value)), struggles_json: '["bad_experience"]', struggle_other: null },
      { submission_id: "c", regions_json: '["scandinavia","oceania"]', struggles_json: '["other"]', struggle_other: "Coach left" },
      { submission_id: "d", regions_json: '["north_america"]', struggles_json: "[]", struggle_other: null },
    ]);
    // The SQL and the pure mapping agree.
    for (const row of before as { regions_json: string; struggles_json: string }[]) {
      const mapped = after.find(item => (item as { submission_id: string }).submission_id === (row as unknown as { submission_id: string }).submission_id) as { regions_json: string; struggles_json: string };
      assert.deepEqual(JSON.parse(mapped.regions_json), mapLegacyRegions(JSON.parse(row.regions_json)));
      assert.deepEqual(JSON.parse(mapped.struggles_json), mapLegacyStruggles(JSON.parse(row.struggles_json)));
    }
    assert.deepEqual((await database.prepare("SELECT submission_id, regions_json, struggles_json FROM player_goals_addendum_backup ORDER BY 1").all()).results, before, "every old value backed up");
    assert.deepEqual((await database.prepare("SELECT country, region, updated_by FROM country_regions ORDER BY 1").all()).results, [
      { country: "BR", region: "asia", updated_by: "admin-1" }, { country: "DE", region: null, updated_by: "admin-1" }, { country: "EE", region: "scandinavia", updated_by: "admin-1" },
      { country: "FR", region: "western_europe", updated_by: "admin-1" }, { country: "GB", region: "uk_ireland", updated_by: "admin-1" }, { country: "SE", region: "central_europe", updated_by: "admin-1" },
    ]);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM country_regions_addendum_backup WHERE region = 'europe'").first<{ n: number }>())?.n, 3);
    await assert.rejects(run("INSERT INTO country_regions(country, region, updated_at) VALUES ('IT', 'europe', 'x')"), "the new CHECK refuses an old value");
    const lines = (await database.prepare("SELECT key, active FROM struggle_lines ORDER BY sort_order").all<{ key: string; active: number }>()).results;
    assert.deepEqual(lines.filter(line => line.active).map(line => line.key), STRUGGLES.map(item => item.value), "the 7 pack rows, active, in pack order");
    assert.equal(lines.filter(line => !line.active).length, 9, "the 9 old rows kept, inactive");
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM struggle_lines_addendum_backup WHERE active = 1").first<{ n: number }>())?.n, 9);
    const leftovers = (await database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE 'migration_0059%' OR name LIKE '%\\_new' ESCAPE '\\')").all()).results;
    assert.deepEqual(leftovers, [], "no helper table left");
  } finally { await proxy.dispose(); }
});

test("prefill with partial GHL data: each field from its own GHL field by name; a missing field stays empty; an unmatched value goes to Other (regions: dropped)", () => {
  const fields = [
    { id: "f-move", fieldKey: "contact.goal_move", name: "Goal Move", dataType: "TEXT" }, { id: "f-why", fieldKey: "contact.goal_purpose", name: "Goal Purpose", dataType: "TEXT" },
    { id: "f-reg", fieldKey: "contact.target_regions", name: "Target Regions", dataType: "CHECKBOX" }, { id: "f-str", fieldKey: "contact.struggles", name: "Struggles", dataType: "TEXT" },
    { id: "f-old", fieldKey: "contact.goal", name: "Goal", dataType: "TEXT" },
  ];
  const lead = (values: Record<string, unknown>) => leadPrefill({ id: "lead-1", customFields: Object.entries(values).map(([id, value]) => ({ id, value })) }, fields).goals;
  // Move by label (case and spaces ignored), one purpose matched plus one in the player's words, an unknown region dropped, an old region label mapped (#243), no struggles
  // field filled, the old Goal ignored.
  assert.deepEqual(lead({ "f-move": "  step UP a   level ", "f-why": "Earn a living from football; play with my brother", "f-reg": ["Asia", "Mars", "Scandinavia and the Baltics", "UK and Ireland"], "f-old": "Old words" }), {
    goalMove: "step_up", goalMoveOther: "", goalPurposes: "earn_living,other", goalPurposeOther: "play with my brother", targetRegions: "asia,scandinavia,uk_ireland", struggles: "", struggleOther: "",
  });
  // Several struggles in one text (by new label, old label or key), no limit; an old label maps (#243) and Age is dropped; Open to anywhere is all 8; a move nobody listed is
  // Other with its words.
  assert.deepEqual(lead({ "f-move": "Become a coach", "f-str": "Age, Clubs don't reply; no_mens_minutes; Free agent or released, Weak or no video", "f-reg": "Europe, Open to anywhere" }), {
    goalMove: "other", goalMoveOther: "Become a coach", goalPurposes: "", goalPurposeOther: "", struggleOther: "",
    targetRegions: "central_europe,eastern_europe,western_europe,uk_ireland,scandinavia,north_america,asia,oceania", struggles: "no_network,no_mens_minutes,free_agent,weak_video",
  });
  // No Goal Move value: the old "Goal" field fills the move as Other with its words. Nothing else filled.
  assert.deepEqual(lead({ "f-old": "Play abroad in Europe" }), { goalMove: "other", goalMoveOther: "Play abroad in Europe", goalPurposes: "", goalPurposeOther: "", targetRegions: "", struggles: "", struggleOther: "" });
  // A word inside another word is not a match ("Age" in "Manager"); struggles have no Other now, so the words are dropped.
  assert.deepEqual(lead({ "f-str": "Manager problems" }).struggles, "");
  // A location without these fields: nothing filled, no error; the closer's typed values stay (only filled values patch the form).
  const bare = leadPrefill({ id: "lead-2", firstName: "Ana" }, []);
  assert.deepEqual(prefillPatches(bare).setup, { leadContactId: "lead-2" });
  assert.deepEqual(prefillPatches({ ...bare, goals: lead({ "f-move": "Step up a level" }) }).setup, { leadContactId: "lead-2", goalMove: "step_up" });
});

/* ---------- Saved with the plan; staff see it, the player never sees a struggle ---------- */

const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const CLOSER: OnboardingActor = { id: "closer-1", email: "closer@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Cara Closer" };
const SECRET = "Coach SECRET-WORDS dropped me";
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

test("the goals are saved in player_goals and shown to staff; no struggle label, key or words reach the player's pages, APIs, emails or letter", async () => {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [], rendered: LetterValues[] = [];
  try {
    await seedTestPriceList(database);
    await database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('bank:EUR', ?, 'x', 'test')")
      .bind(JSON.stringify({ accountName: "Example Payee Ltd", bankName: "Example Bank", accountNumber: "XX00 TEST 0000", routing: "TESTXX00", address: "" })).run();
    const flow: FlowDeps = { database, files: opened.files, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "Asia/Manila", now: () => NOW,
      mailer: async mail => { sent.push(mail); }, letterPdf: async values => { rendered.push(values); return new TextEncoder().encode("%PDF-1.7"); } };
    const form = new FormData();
    form.set("answers", JSON.stringify(validAnswers({ playerEmail: "gia@example.test", firstName: "Gia", program: "" })));
    form.set("setup", JSON.stringify({
      package: "two_window", windows: "Summer 2027", paymentOption: "full", priceRowId: "pr-test-two", offerExpiresOn: "2026-11-30", country: "GB", payerIsPlayer: "yes", ...LETTER_SETUP,
      goalMove: "back_up", goalPurposes: "get_seen,other", goalPurposeOther: "Make my family proud", targetRegions: "scandinavia,central_europe,eastern_europe,western_europe,uk_ireland,north_america,asia,oceania", struggles: "weak_video,other", struggleOther: SECRET,
      // Issue #200: an "Other" struggle needs the closer's problem and fix lines (approved wording, never the player's words).
      struggleProblemLine: "agents have not replied to you", struggleFixLine: "we go to clubs directly",
    }));
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const saved = await quietly(() => handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body,
      headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }),
      { database, session: async () => CLOSER, newFlow: true, flowDeps: async () => flow, zone: "Asia/Manila", now: () => NOW }));
    assert.equal(saved.status, 200, await saved.clone().text());
    const { id } = await saved.json() as { id: string };
    const row = await database.prepare("SELECT move_key, move_other, purposes_json, purpose_other, regions_json, struggles_json, struggle_other FROM player_goals WHERE submission_id = ?").bind(id).first();
    assert.deepEqual(row, { move_key: "back_up", move_other: null, purposes_json: '["get_seen","other"]', purpose_other: "Make my family proud", regions_json: '["scandinavia","central_europe","eastern_europe","western_europe","uk_ireland","north_america","asia","oceania"]', struggles_json: '["weak_video","other"]', struggle_other: SECRET });
    // The letter headline keeps the move until the letter sentence (#200).
    const plan = await database.prepare("SELECT goal_key, letter_goal, profile_json FROM payment_plans WHERE submission_id = ?").bind(id).first<{ goal_key: string; letter_goal: string; profile_json: string }>();
    assert.deepEqual([plan?.goal_key, plan?.letter_goal], ["back_up", "Get back to a higher level"]);
    // Staff (admins and the owning closer) see the labels.
    const staff = await planReview(database, id, { id: "closer-1", reviewer: false, owner: "closer-1" });
    assert.deepEqual(staff?.goals, { move: "Get back to a higher level", purposes: ["Get seen by clubs at a higher level", "Other: Make my family proud"], regions: REGIONS.map(item => item.label), struggles: ["Weak or no video", `Other: ${SECRET}`],
      // Issue #200: the saved letter opening, the closer's lines and the review flag.
      opening: "You want to get back to a higher level, so you can get seen by clubs at a higher level and make my family proud. Your current clips do not show your full level, and agents have not replied to you. Both are fixable, and they're where we start: we rebuild your highlight video around your best actions, edited and labelled the way scouts watch them, then we go to clubs directly.",
      otherLines: { problemLine: "agents have not replied to you", fixLine: "we go to clubs directly", fixGroup: 2 }, needsReview: true });

    // The save sends the letter; a second run has nothing left to do.
    assert.ok(["activated", "done"].includes(await quietly(() => activatePlan(flow, id))));
    const account = (await database.prepare("SELECT player_account_id FROM onboarding_submissions WHERE id = ?").bind(id).first<{ player_account_id: string }>())!.player_account_id;
    const player = { id: account, role: "player", status: "active" };
    const stored = await database.prepare("SELECT s.answers_json, p.profile_json, p.letter_snapshot_json FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ?").bind(id).first();
    const events = await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind != 'setup_saved'").bind(id).all();
    // Issue #201: the unpaid Home reads the ticked regions (all 8): the soonest window of every country in Window Dates, not the target country (GB).
    await database.prepare("INSERT INTO window_dates(id, country, window_name, opens_on, closes_on, status, created_at, updated_at, updated_by) VALUES ('gb', 'GB', 'Winter', '2027-01-01', '2027-02-01', 'confirmed', 'x', 'x', 'test'), ('jp', 'JP', 'Winter', '2027-01-01', '2027-01-15', 'confirmed', 'x', 'x', 'test')").run();
    const home = await unpaidHome({ database, zone: "Asia/Manila", now: () => NOW }, { id: account, name: "Gia" }, { positions: [], passports: [], passportRegion: "" });
    assert.equal(home.countdown.text, "58 days until the January window closes in Japan.");
    // Issue #234: the market line names the saved regions (all 8: three then "and 5 more"), the days to that window; no offer passed: no spot held, no program.
    assert.equal(home.marketLine, "Your market: Scandinavia, Central Europe, Eastern Europe and 5 more");
    assert.deepEqual(home.daysToWindow, { days: 58, label: "Days until the January window closes" });
    assert.equal(home.spotHeld, null);
    assert.equal(home.program, null);
    const seen = JSON.stringify({
      screen: await paymentScreen(flow, player), tasks: await playerTasks(database, account), stored, events: events.results, rendered,
      home,
      mail: sent.map(mail => [mail.subject, mail.text, mail.html]),
    });
    assert.ok(sent.length > 0 && rendered.length > 0, "the letter and its email went out");
    for (const struggle of [...STRUGGLES, ...LEGACY_STRUGGLES]) {
      assert.ok(!new RegExp(`\\b${struggle.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(seen), struggle.label);
      // A key would show as a JSON string value (escaped inside stored JSON): "age", not the "age" in "page".
      assert.ok(!new RegExp(`\\\\?"${struggle.value}\\\\?"`).test(seen), struggle.value);
    }
    assert.ok(!seen.includes("SECRET-WORDS"), "the struggle in the player's words");
  } finally { await opened.proxy.dispose(); }
});
