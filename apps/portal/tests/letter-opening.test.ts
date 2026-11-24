import assert from "node:assert/strict";
import test from "node:test";
import { GOAL_MOVES, GOAL_PURPOSES } from "../src/lib/player-goals";
import { STRUGGLES } from "../src/lib/struggles";
import { letterOpening } from "../src/lib/letter-opening";
import type { StruggleLine } from "../src/lib/line-library";
import { buildSnapshot } from "../src/lib/letter-fields";
import { loadPlan } from "../src/server/payment-flow";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import type { FlowDeps } from "../src/server/payment-flow";
import { listLines } from "../src/server/line-library";
import type { LetterValues } from "../src/lib/letter-fields";
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, seedTestPriceList, validAnswers } from "./onboarding-fixtures";

/* Issue #200 (Addendum A3, A5): the letter opening. Grammar for every move, 1 and 2 purposes and 0 to 2 struggles; the fix order; the A5 example; the saved text is the letter's. */

const A5 = "You want to play senior men's football for the first time, so you can get regular men's minutes and build the stats and CV for your next move. You've been training more than playing, and you don't have a video yet that shows what you can do. Both are fixable, and they're where we start: we build your highlight video and FXP CV first, then we target clubs where you'd realistically get minutes.";
// The seed rows of migration 0056 (Addendum A4), as the library reads them.
const SEED: [string, string, string, 1 | 2 | 3][] = [
  ["no_cv_video", "you don't have a video yet that shows what you can do", "we build your highlight video and FXP CV first", 1],
  ["no_game_time", "you've been training more than playing", "we target clubs where you'd realistically get minutes", 2],
  ["unsure_leagues", "you're not sure which leagues fit your level", "we match your shortlist to your level, passport and goal", 2],
  ["passport_visa", "your passport has narrowed where you can play", "we only go after routes your passport actually allows", 2],
  ["without_club", "you're without a club right now", "we work to the window dates for the regions you've picked", 2],
  ["injury_break", "you're coming back from time out of the game", "we build your profile around where you are now, not where you were", 2],
  ["age", "you've started to feel the clock", "we focus on markets that still sign players at your age", 2],
  ["clubs_no_reply", "you've messaged clubs that never came back to you", "we go through people who already know those clubs, not cold emails", 3],
  ["let_down", "you've been let down before by someone who promised doors and didn't open them", "you'll see where your profile stands at every stage in your portal", 3],
];
const LINES: StruggleLine[] = SEED.map(([key, problemLine, fixLine, fixGroup], index) => ({
  key, label: STRUGGLES.find(item => item.value === key)!.label, problemLine, fixLine, fixGroup, sortOrder: index + 1, active: true, updatedAt: "", updatedBy: null,
}));
const goals = (move: string, purposes: string[], struggles: string[] = [], other: { moveOther?: string; purposeOther?: string } = {}) =>
  ({ move, moveOther: other.moveOther ?? null, purposes, purposeOther: other.purposeOther ?? null, struggles });
const LABELS = STRUGGLES.map(item => item.label);

test("the A5 example, word for word", () => {
  assert.equal(letterOpening(goals("first_senior", ["regular_minutes", "stats_cv"], ["no_game_time", "no_cv_video"]), LINES), A5);
});

test("grammar: 0, 1 and 2 struggles x every move x 1 and 2 purposes; each sentence starts with a capital, no struggle label prints", () => {
  const keys = (list: readonly { value: string }[]) => list.map(item => item.value).filter(value => value !== "other");
  const purposes = keys(GOAL_PURPOSES), struggleSets = [[], ["age"], ["clubs_no_reply", "no_cv_video"]];
  const other = { moveOther: "Sign for a club in Spain.", purposeOther: "Make their family proud" };
  for (const move of [...keys(GOAL_MOVES), "other"]) for (const picked of [[purposes[0]], [purposes[4], purposes[5]], ["other"]]) for (const struggles of struggleSets) {
    const text = letterOpening(goals(move, picked, struggles, other), LINES);
    assert.match(text, /^You want to [a-z].*, so you can [a-z][^.]*\.( |$)/, text);
    assert.ok(!/\bmy\b|\bI can\b|so you can a |\.\./.test(text), text);
    for (const sentence of text.split(/(?<=\.) /)) assert.match(sentence, /^[A-Z]/, sentence);
    if (picked.length === 2) assert.ok(text.includes(" and "), text);
    if (!struggles.length) assert.equal(text.split(". ").length, 1, text);
    if (struggles.length === 1) assert.ok(text.endsWith("That's where we start: we focus on markets that still sign players at your age."), text);
    if (struggles.length === 2) assert.ok(text.includes("You've messaged clubs that never came back to you, and you don't have a video yet") && text.includes("Both are fixable, and they're where we start: "), text);
    for (const label of LABELS) assert.ok(!text.includes(label), `${label}: ${text}`);
  }
  // "Other" words: first letter lower case, no final full stop; a word in capitals stays.
  assert.ok(letterOpening(goals("other", ["other"], [], { moveOther: "MLS Next Pro.", purposeOther: "Earn a contract." }), LINES).startsWith("You want to MLS Next Pro, so you can earn a contract."));
  assert.equal(letterOpening(goals("other", ["other"], [], other), LINES), "You want to sign for a club in Spain, so you can make their family proud.");
});

test("problems print in tick order, fixes in group order (1, 2, 3), ties by library sort order; an Other struggle uses the closer's lines and group", () => {
  const fixesOf = (text: string) => text.split("where we start: ")[1];
  const a = letterOpening(goals("step_up", ["get_seen"], ["let_down", "no_cv_video"]), LINES), b = letterOpening(goals("step_up", ["get_seen"], ["no_cv_video", "let_down"]), LINES);
  assert.ok(a.includes("You've been let down before") && b.includes("You don't have a video yet"), "tick order");
  assert.equal(fixesOf(a), fixesOf(b));
  assert.ok(fixesOf(a).startsWith("we build your highlight video"), "group 1 first");
  assert.ok(fixesOf(letterOpening(goals("step_up", ["get_seen"], ["age", "unsure_leagues"]), LINES)).startsWith("we match your shortlist"), "same group: library sort order");
  const other = letterOpening(goals("step_up", ["get_seen"], ["other", "clubs_no_reply"]), LINES, { problemLine: "Agents never answered.", fixLine: "We call them for you", fixGroup: 1 });
  assert.ok(other.includes("Agents never answered, and you've messaged clubs") && fixesOf(other).startsWith("we call them for you, then we go through"), other);
  const defaultGroup = letterOpening(goals("step_up", ["get_seen"], ["other", "no_cv_video"]), LINES, { problemLine: "x happened", fixLine: "we fix x", fixGroup: 2 });
  assert.ok(fixesOf(defaultGroup).startsWith("we build your highlight video"), defaultGroup);
});

const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const CLOSER: OnboardingActor = { id: "closer-1", email: "closer@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Cara Closer" };

test("the saved opening is the letter's: the server writes it when blank, a Line library edit after the save does not change it, an Other struggle flags the plan for review", async () => {
  const opened = await openPortalDb(), { database } = opened, rendered: LetterValues[] = [];
  try {
    await seedTestPriceList(database);
    await database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('bank:EUR', ?, 'x', 'test')")
      .bind(JSON.stringify({ accountName: "Example Payee Ltd", bankName: "Example Bank", accountNumber: "XX00 TEST 0000", routing: "TESTXX00", address: "" })).run();
    const flow: FlowDeps = { database, files: opened.files, environment: "local", testRecipients: [], baseUrl: ORIGIN, zone: "Asia/Manila", now: () => NOW,
      mailer: async () => undefined, letterPdf: async values => { rendered.push(values); return new TextEncoder().encode("%PDF-1.7"); } };
    const deps = { database, session: async () => CLOSER, newFlow: true, flowDeps: async () => flow, zone: "Asia/Manila", now: () => NOW };
    const onboard = async (email: string, patch: Record<string, string>) => {
      const form = new FormData();
      form.set("answers", JSON.stringify(validAnswers({ playerEmail: email, firstName: "Daniel", program: "" })));
      form.set("setup", JSON.stringify({ package: "two_window", windows: "Summer 2027", paymentOption: "full", priceRowId: "pr-test-two", offerExpiresOn: "2026-11-30", country: "GB",
        payerName: "Pat Parent", payerEmail: "parent@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148", ...LETTER_SETUP, ...patch }));
      const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
      const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined;
      try {
        const response = await handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), deps);
        assert.equal(response.status, 200, await response.clone().text());
        return (await response.json() as { id: string }).id;
      } finally { console.log = log; console.error = error; }
    };
    const id = await onboard("ana@example.test", { goalMove: "first_senior", goalPurposes: "regular_minutes,stats_cv", struggles: "no_game_time,no_cv_video", letterOpening: "" });
    const row = await database.prepare("SELECT letter_opening, needs_review FROM player_goals WHERE submission_id = ?").bind(id).first<{ letter_opening: string; needs_review: number }>();
    assert.deepEqual(row, { letter_opening: A5, needs_review: 0 });
    assert.equal(rendered[0]?.opening, A5, "the letter prints the saved opening");
    await database.prepare("UPDATE struggle_lines SET problem_line = 'changed problem', fix_line = 'changed fix' WHERE key IN ('no_game_time', 'no_cv_video')").run();
    assert.notEqual(letterOpening(goals("first_senior", ["regular_minutes", "stats_cv"], ["no_game_time", "no_cv_video"]), await listLines(database)), A5);
    const plan = (await loadPlan(database, id))!;
    assert.equal(buildSnapshot(plan, { firstName: "Daniel", issuedOn: "2026-11-18", businessZone: "Asia/Manila", priceLine: "", baseUrl: ORIGIN }).personalised?.opening, A5);
    const edited = await onboard("bo@example.test", { struggles: "other", struggleOther: "No agent", struggleProblemLine: "", struggleFixLine: "we fix it" }).catch(error => error as Error);
    assert.ok(edited instanceof Error, "an Other struggle needs its problem line");
    const flagged = await onboard("cy@example.test", { struggles: "other", struggleOther: "No agent", struggleProblemLine: "No agent has replied.", struggleFixLine: "we go to clubs directly", letterOpening: "My own opening.\n\nTwo lines." });
    assert.deepEqual(await database.prepare("SELECT letter_opening, other_problem_line, other_fix_line, other_fix_group, needs_review FROM player_goals WHERE submission_id = ?").bind(flagged).first(),
      { letter_opening: "My own opening. Two lines.", other_problem_line: "no agent has replied", other_fix_line: "we go to clubs directly", other_fix_group: 2, needs_review: 1 });
  } finally { await opened.proxy.dispose(); }
});
