import assert from "node:assert/strict";
import test from "node:test";
import { GOAL_MOVES, GOAL_PURPOSES } from "../src/lib/player-goals";
import { STRUGGLES } from "../src/lib/struggles";
import { letterOpening, struggleParagraph } from "../src/lib/letter-opening";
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

/* Issue #200 (Addendum A3, A5): the letter opening. Grammar for every move, 1 and 2 purposes and 0 to 3 struggles; the fix order; the saved text is the letter's.
   Issue #243: the pack's 7 rows (ch. 5 §4), at most 3 struggles (the first 3 in library sort order), and the 3-struggle sentence. */

const NMM = "we target clubs that give young players first team minutes, so your next season builds real numbers";
const VIDEO = "we rebuild your highlight video around your best actions, edited and labelled the way scouts watch them";
const NETWORK = "your profile goes to clubs and scouts across our network, with curated shortlists for your level";
const EXAMPLE = `You want to play senior men's football for the first time, so you can get regular men's minutes and build the stats and CV for your next move. No men's minutes on your CV yet, and your current clips do not show your full level. Both are fixable, and they're where we start: ${VIDEO}, then ${NMM}.`;
// The pack rows of migration 0059, as the library reads them (key, "What we found", "What we do about it", group), in pack order.
const SEED: [string, string, string, 1 | 2 | 3][] = [
  ["no_mens_minutes", "No men's minutes on your CV yet", "We target clubs that give young players first team minutes, so your next season builds real numbers.", 2],
  ["weak_video", "Your current clips do not show your full level", "We rebuild your highlight video around your best actions, edited and labelled the way scouts watch them.", 1],
  ["no_network", "No direct contacts with clubs abroad", "Your profile goes to clubs and scouts across our network, with curated shortlists for your level.", 3],
  ["passport_limits", "Your passport limits some leagues", "We focus on leagues and clubs where your passport works for you, not against you.", 2],
  ["unsure_level", "You are not sure where your level fits", "We place you against the right tier and adjust from real club feedback.", 2],
  ["bad_experience", "Past agents or trials did not deliver", "You see every step in your portal: your status, your opportunities and club feedback.", 3],
  ["free_agent", "You are without a club right now", "We move fast on clubs that need players this window.", 2],
];
const LINES: StruggleLine[] = SEED.map(([key, problemLine, fixLine, fixGroup], index) => ({
  key, label: STRUGGLES.find(item => item.value === key)!.label, problemLine, fixLine, fixGroup, sortOrder: index + 1, active: true, updatedAt: "", updatedBy: null,
}));
const goals = (move: string, purposes: string[], struggles: string[] = [], other: { moveOther?: string; purposeOther?: string } = {}) =>
  ({ move, moveOther: other.moveOther ?? null, purposes, purposeOther: other.purposeOther ?? null, struggles });
// A label the pack's own approved line contains ("No men's minutes on your CV yet") is the approved wording, not a leak.
const LABELS = STRUGGLES.map(item => item.label).filter(label => !SEED.some(([, problem]) => problem.includes(label)));

test("the 2-struggle example from the pack rows, word for word", () => {
  assert.equal(letterOpening(goals("first_senior", ["regular_minutes", "stats_cv"], ["no_mens_minutes", "weak_video"]), LINES), EXAMPLE);
});

test("3 struggles, issue #243: the pack's example rows in one sentence each for problems and fixes; a 4th tick is left out (the first 3 in library order are used)", () => {
  const three = `No men's minutes on your CV yet, your current clips do not show your full level, and no direct contacts with clubs abroad. All are fixable, and they're where we start: ${VIDEO}, ${NMM}, then ${NETWORK}.`;
  assert.equal(struggleParagraph(["no_mens_minutes", "weak_video", "no_network"], LINES), three);
  // Ticked later in the list but earlier in the library: free_agent (7th) is the one left out; problems keep the tick order of the 3 used.
  assert.equal(struggleParagraph(["free_agent", "no_network", "weak_video", "no_mens_minutes"], LINES),
    `No direct contacts with clubs abroad, your current clips do not show your full level, and no men's minutes on your CV yet. All are fixable, and they're where we start: ${VIDEO}, ${NMM}, then ${NETWORK}.`);
});

test("grammar: 0 to 3 struggles x every move x 1 and 2 purposes; each sentence starts with a capital, no struggle label prints", () => {
  const keys = (list: readonly { value: string }[]) => list.map(item => item.value).filter(value => value !== "other");
  const purposes = keys(GOAL_PURPOSES), struggleSets = [[], ["free_agent"], ["no_network", "weak_video"], ["bad_experience", "passport_limits", "unsure_level"]];
  const other = { moveOther: "Sign for a club in Spain.", purposeOther: "Make their family proud" };
  for (const move of [...keys(GOAL_MOVES), "other"]) for (const picked of [[purposes[0]], [purposes[4], purposes[5]], ["other"]]) for (const struggles of struggleSets) {
    const text = letterOpening(goals(move, picked, struggles, other), LINES);
    assert.match(text, /^You want to [a-z].*, so you can [a-z][^.]*\.( |$)/, text);
    assert.ok(!/\bmy\b|\bI can\b|so you can a |\.\./.test(text), text);
    for (const sentence of text.split(/(?<=\.) /)) assert.match(sentence, /^[A-Z]/, sentence);
    if (picked.length === 2) assert.ok(text.includes(" and "), text);
    if (!struggles.length) assert.equal(text.split(". ").length, 1, text);
    if (struggles.length === 1) assert.ok(text.endsWith("That's where we start: we move fast on clubs that need players this window."), text);
    if (struggles.length === 2) assert.ok(text.includes("No direct contacts with clubs abroad, and your current clips do not show") && text.includes("Both are fixable, and they're where we start: "), text);
    if (struggles.length === 3) assert.ok(text.includes("Past agents or trials did not deliver, your passport limits some leagues, and you are not sure") && text.includes("All are fixable, and they're where we start: "), text);
    for (const label of LABELS) assert.ok(!text.includes(label), `${label}: ${text}`);
  }
  // "Other" words: first letter lower case, no final full stop; a word in capitals stays.
  assert.ok(letterOpening(goals("other", ["other"], [], { moveOther: "MLS Next Pro.", purposeOther: "Earn a contract." }), LINES).startsWith("You want to MLS Next Pro, so you can earn a contract."));
  assert.equal(letterOpening(goals("other", ["other"], [], other), LINES), "You want to sign for a club in Spain, so you can make their family proud.");
});

test("problems print in tick order, fixes in group order (1, 2, 3), ties by library sort order; an old plan's Other struggle uses the closer's lines and group", () => {
  const fixesOf = (text: string) => text.split("where we start: ")[1];
  const a = letterOpening(goals("step_up", ["get_seen"], ["bad_experience", "weak_video"]), LINES), b = letterOpening(goals("step_up", ["get_seen"], ["weak_video", "bad_experience"]), LINES);
  assert.ok(a.includes("Past agents or trials did not deliver, and your current") && b.includes("Your current clips do not show your full level, and past agents"), "tick order");
  assert.equal(fixesOf(a), fixesOf(b));
  assert.ok(fixesOf(a).startsWith("we rebuild your highlight video"), "group 1 first");
  assert.ok(fixesOf(letterOpening(goals("step_up", ["get_seen"], ["free_agent", "unsure_level"]), LINES)).startsWith("we place you against the right tier"), "same group: library sort order");
  const other = letterOpening(goals("step_up", ["get_seen"], ["other", "no_network"]), LINES, { problemLine: "Agents never answered.", fixLine: "We call them for you", fixGroup: 1 });
  assert.ok(other.includes("Agents never answered, and no direct contacts") && fixesOf(other).startsWith("we call them for you, then your profile goes"), other);
  const defaultGroup = letterOpening(goals("step_up", ["get_seen"], ["other", "weak_video"]), LINES, { problemLine: "x happened", fixLine: "we fix x", fixGroup: 2 });
  assert.ok(fixesOf(defaultGroup).startsWith("we rebuild your highlight video"), defaultGroup);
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
    const id = await onboard("ana@example.test", { goalMove: "first_senior", goalPurposes: "regular_minutes,stats_cv", struggles: "no_mens_minutes,weak_video", letterOpening: "" });
    const row = await database.prepare("SELECT letter_opening, needs_review FROM player_goals WHERE submission_id = ?").bind(id).first<{ letter_opening: string; needs_review: number }>();
    assert.deepEqual(row, { letter_opening: EXAMPLE, needs_review: 0 });
    assert.equal(rendered[0]?.opening, EXAMPLE, "the letter prints the saved opening");
    await database.prepare("UPDATE struggle_lines SET problem_line = 'changed problem', fix_line = 'changed fix' WHERE key IN ('no_mens_minutes', 'weak_video')").run();
    assert.notEqual(letterOpening(goals("first_senior", ["regular_minutes", "stats_cv"], ["no_mens_minutes", "weak_video"]), await listLines(database)), EXAMPLE);
    const plan = (await loadPlan(database, id))!;
    assert.equal(buildSnapshot(plan, { firstName: "Daniel", issuedOn: "2026-11-18", businessZone: "Asia/Manila", priceLine: "", baseUrl: ORIGIN }).personalised?.opening, EXAMPLE);
    const edited = await onboard("bo@example.test", { struggles: "other", struggleOther: "No agent", struggleProblemLine: "", struggleFixLine: "we fix it" }).catch(error => error as Error);
    assert.ok(edited instanceof Error, "an Other struggle needs its problem line");
    const flagged = await onboard("cy@example.test", { struggles: "other", struggleOther: "No agent", struggleProblemLine: "No agent has replied.", struggleFixLine: "we go to clubs directly", letterOpening: "My own opening.\n\nTwo lines." });
    assert.deepEqual(await database.prepare("SELECT letter_opening, other_problem_line, other_fix_line, other_fix_group, needs_review FROM player_goals WHERE submission_id = ?").bind(flagged).first(),
      { letter_opening: "My own opening. Two lines.", other_problem_line: "no agent has replied", other_fix_line: "we go to clubs directly", other_fix_group: 2, needs_review: 1 });
  } finally { await opened.proxy.dispose(); }
});
