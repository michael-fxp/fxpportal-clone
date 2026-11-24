import assert from "node:assert/strict";
import test from "node:test";
import { STRUGGLES, toggleRegion, validateGoals } from "../src/lib/player-goals";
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
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, validAnswers, seedTestPriceList } from "./onboarding-fixtures";

/* Issue #198 (Addendum A1): the goal in two parts, the target regions and the struggles. The limits, the "Open to anywhere" rule, the prefill from partial GHL data, and no struggle reaching the player. */
const goals = (patch: Partial<GoalAnswers> = {}): GoalAnswers => ({
  goalMove: "step_up", goalMoveOther: "", goalPurposes: "regular_minutes", goalPurposeOther: "", targetRegions: "europe", struggles: "", struggleOther: "", ...patch,
});

test("limits: the move is one and required, 1 or 2 purposes, up to 2 struggles (optional), each Other needs its own words, unknown keys and repeats refused", () => {
  assert.ok(validateGoals(goals()).goals);
  assert.ok(validateGoals(goals({ goalMove: "" })).errors.goalMove);
  assert.ok(validateGoals(goals({ goalMove: "step_up,back_up" })).errors.goalMove, "one move only");
  assert.ok(validateGoals(goals({ goalPurposes: "" })).errors.goalPurposes, "at least one purpose");
  assert.deepEqual(validateGoals(goals({ goalPurposes: "regular_minutes,earn_living" })).goals?.purposes, ["regular_minutes", "earn_living"]);
  assert.equal(validateGoals(goals({ goalPurposes: "regular_minutes,earn_living,get_seen" })).errors.goalPurposes, "Choose up to 2.");
  assert.deepEqual(validateGoals(goals({ struggles: "" })).goals?.struggles, [], "struggles are optional");
  assert.deepEqual(validateGoals(goals({ struggles: "age,let_down" })).goals?.struggles, ["age", "let_down"]);
  assert.equal(validateGoals(goals({ struggles: "age,let_down,no_game_time" })).errors.struggles, "Choose up to 2.");
  assert.ok(validateGoals(goals({ struggles: "age,age" })).errors.struggles, "no repeats");
  assert.ok(validateGoals(goals({ goalPurposes: "fame" })).errors.goalPurposes, "unknown key");
  // "Other, in their words": required text (1 to 200 characters) on each field that picks it; a text without "Other" is not kept.
  assert.ok(validateGoals(goals({ goalMove: "other" })).errors.goalMoveOther);
  assert.ok(validateGoals(goals({ goalPurposes: "other" })).errors.goalPurposeOther);
  assert.ok(validateGoals(goals({ struggles: "other" })).errors.struggleOther);
  assert.ok(validateGoals(goals({ goalMove: "other", goalMoveOther: "x".repeat(201) })).errors.goalMoveOther);
  const other = validateGoals(goals({ goalMove: "other", goalMoveOther: "  Play  in Sweden ", struggles: "other", struggleOther: "Coach left", goalPurposeOther: "ignored" })).goals;
  assert.deepEqual([other?.moveOther, other?.struggleOther, other?.purposeOther], ["Play in Sweden", "Coach left", null]);
});

test("Open to anywhere: only alone, and ticking it clears the other regions and keeps them off until it is unticked", () => {
  assert.deepEqual(validateGoals(goals({ targetRegions: "anywhere" })).goals?.regions, ["anywhere"]);
  assert.deepEqual(validateGoals(goals({ targetRegions: "europe,asia,north_america" })).goals?.regions, ["europe", "asia", "north_america"]);
  assert.equal(validateGoals(goals({ targetRegions: "anywhere,europe" })).errors.targetRegions, "Open to anywhere goes alone. Untick it to choose regions.");
  assert.ok(validateGoals(goals({ targetRegions: "" })).errors.targetRegions, "at least one");
  assert.equal(toggleRegion("europe,asia", "anywhere", true), "anywhere");
  assert.equal(toggleRegion("anywhere", "europe", true), "anywhere", "a region cannot be ticked while Open to anywhere is");
  assert.equal(toggleRegion("anywhere", "anywhere", false), "");
  assert.equal(toggleRegion("europe", "asia", true), "europe,asia");
  assert.equal(toggleRegion("europe,asia", "europe", false), "asia");
});

test("prefill with partial GHL data: each field from its own GHL field by name; a missing field stays empty; an unmatched value goes to Other (regions: dropped)", () => {
  const fields = [
    { id: "f-move", fieldKey: "contact.goal_move", name: "Goal Move", dataType: "TEXT" }, { id: "f-why", fieldKey: "contact.goal_purpose", name: "Goal Purpose", dataType: "TEXT" },
    { id: "f-reg", fieldKey: "contact.target_regions", name: "Target Regions", dataType: "CHECKBOX" }, { id: "f-str", fieldKey: "contact.struggles", name: "Struggles", dataType: "TEXT" },
    { id: "f-old", fieldKey: "contact.goal", name: "Goal", dataType: "TEXT" },
  ];
  const lead = (values: Record<string, unknown>) => leadPrefill({ id: "lead-1", customFields: Object.entries(values).map(([id, value]) => ({ id, value })) }, fields).goals;
  // Move by label (case and spaces ignored), one purpose matched plus one in the player's words, an unknown region dropped, no struggles field filled, the old Goal ignored.
  assert.deepEqual(lead({ "f-move": "  step UP a   level ", "f-why": "Earn a living from football; play with my brother", "f-reg": ["Asia", "Mars", "Scandinavia and the Baltics"], "f-old": "Old words" }), {
    goalMove: "step_up", goalMoveOther: "", goalPurposes: "earn_living,other", goalPurposeOther: "play with my brother", targetRegions: "asia,nordic_baltic", struggles: "", struggleOther: "",
  });
  // Several struggles in one text (by label or key), the third dropped (up to 2); "Open to anywhere" wins over any region; a move nobody listed is Other with its words.
  assert.deepEqual(lead({ "f-move": "Become a coach", "f-str": "Age, Clubs don't reply, no_game_time", "f-reg": "Europe, Open to anywhere" }), {
    goalMove: "other", goalMoveOther: "Become a coach", goalPurposes: "", goalPurposeOther: "", targetRegions: "anywhere", struggles: "age,clubs_no_reply", struggleOther: "",
  });
  // No Goal Move value: the old "Goal" field fills the move as Other with its words. Nothing else filled.
  assert.deepEqual(lead({ "f-old": "Play abroad in Europe" }), { goalMove: "other", goalMoveOther: "Play abroad in Europe", goalPurposes: "", goalPurposeOther: "", targetRegions: "", struggles: "", struggleOther: "" });
  // A word inside another word is not a match ("Age" in "Manager").
  assert.deepEqual(lead({ "f-str": "Manager problems" }).struggles, "other");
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
      goalMove: "back_up", goalPurposes: "get_seen,other", goalPurposeOther: "Make my family proud", targetRegions: "anywhere", struggles: "no_cv_video,other", struggleOther: SECRET,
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
    assert.deepEqual(row, { move_key: "back_up", move_other: null, purposes_json: '["get_seen","other"]', purpose_other: "Make my family proud", regions_json: '["anywhere"]', struggles_json: '["no_cv_video","other"]', struggle_other: SECRET });
    // The letter headline keeps the move until the letter sentence (#200).
    const plan = await database.prepare("SELECT goal_key, letter_goal, profile_json FROM payment_plans WHERE submission_id = ?").bind(id).first<{ goal_key: string; letter_goal: string; profile_json: string }>();
    assert.deepEqual([plan?.goal_key, plan?.letter_goal], ["back_up", "Get back to a higher level"]);
    // Staff (admins and the owning closer) see the labels.
    const staff = await planReview(database, id, { id: "closer-1", reviewer: false, owner: "closer-1" });
    assert.deepEqual(staff?.goals, { move: "Get back to a higher level", purposes: ["Get seen by clubs at a higher level", "Other: Make my family proud"], regions: ["Open to anywhere"], struggles: ["No CV or video", `Other: ${SECRET}`],
      // Issue #200: the saved letter opening, the closer's lines and the review flag.
      opening: "You want to get back to a higher level, so you can get seen by clubs at a higher level and make my family proud. You don't have a video yet that shows what you can do, and agents have not replied to you. Both are fixable, and they're where we start: we build your highlight video and FXP CV first, then we go to clubs directly.",
      otherLines: { problemLine: "agents have not replied to you", fixLine: "we go to clubs directly", fixGroup: 2 }, needsReview: true });

    // The save sends the letter; a second run has nothing left to do.
    assert.ok(["activated", "done"].includes(await quietly(() => activatePlan(flow, id))));
    const account = (await database.prepare("SELECT player_account_id FROM onboarding_submissions WHERE id = ?").bind(id).first<{ player_account_id: string }>())!.player_account_id;
    const player = { id: account, role: "player", status: "active" };
    const stored = await database.prepare("SELECT s.answers_json, p.profile_json, p.letter_snapshot_json FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ?").bind(id).first();
    const events = await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind != 'setup_saved'").bind(id).all();
    // Issue #201: the unpaid Home reads the ticked regions ("Open to anywhere"): the soonest window of every country in Window Dates, not the target country (GB).
    await database.prepare("INSERT INTO window_dates(id, country, window_name, opens_on, closes_on, status, created_at, updated_at, updated_by) VALUES ('gb', 'GB', 'Winter', '2027-01-01', '2027-02-01', 'confirmed', 'x', 'x', 'test'), ('jp', 'JP', 'Winter', '2027-01-01', '2027-01-15', 'confirmed', 'x', 'x', 'test')").run();
    const home = await unpaidHome({ database, zone: "Asia/Manila", now: () => NOW }, { id: account, name: "Gia" }, { positions: [], passports: [], passportRegion: "" });
    assert.equal(home.countdown.text, "58 days until the January window closes in Japan.");
    const seen = JSON.stringify({
      screen: await paymentScreen(flow, player), tasks: await playerTasks(database, account), stored, events: events.results, rendered,
      home,
      mail: sent.map(mail => [mail.subject, mail.text, mail.html]),
    });
    assert.ok(sent.length > 0 && rendered.length > 0, "the letter and its email went out");
    for (const struggle of STRUGGLES.filter(item => item.value !== "other")) {
      assert.ok(!new RegExp(`\\b${struggle.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(seen), struggle.label);
      // A key would show as a JSON string value (escaped inside stored JSON): "age", not the "age" in "page".
      assert.ok(!new RegExp(`\\\\?"${struggle.value}\\\\?"`).test(seen), struggle.value);
    }
    assert.ok(!seen.includes("SECRET-WORDS"), "the struggle in the player's words");
  } finally { await opened.proxy.dispose(); }
});
