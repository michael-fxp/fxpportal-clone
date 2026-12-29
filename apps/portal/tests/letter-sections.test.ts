import assert from "node:assert/strict";
import test from "node:test";
import { buildSnapshot } from "../src/lib/letter-fields";
import type { LetterPlanRow } from "../src/lib/letter-fields";
import { AMATEUR_PATHWAY, PASSPORT_LINE, PATHWAY_INTRO, focusParagraphs, pathwaySection } from "../src/lib/letter-sections";
import type { LetterLine } from "../src/lib/letter-sections";
import { letterLines } from "../src/lib/line-library";
import { letterOpening } from "../src/lib/letter-opening";
import type { StruggleLine } from "../src/lib/line-library";
import { STRUGGLES } from "../src/lib/struggles";
import { WINDOW1_WHY, WINDOW2_WHY, targetSentence, whyText } from "../src/lib/pathway";
import type { PathwaySnapshot } from "../src/lib/pathway";

/* Issue #224: the letter's sections 2 to 6 as the portal words them for the welcome-pdf Worker. */
const PATH: PathwaySnapshot = {
  version: "full", commitment: "undecided", provenSpender: false, nowLevel: "College or academy",
  window1: { month: "2027-01", label: "January 2027", level: "Semi Pro", why: "Clubs higher up sign players with men's minutes and stats. This window gets you them." },
  window2: { level: "Entry Pro", why: "A full season of minutes, stats and footage makes you a proven player, not a prospect." },
  oneWindowMinor: 160000, twoWindowMinor: 250000, onboardBy: "2026-11-30",
};
const MENS: LetterLine = { key: "no_mens_minutes", problemLine: "No men's minutes on your CV yet", fixLine: "Fix." }, VIDEO: LetterLine = { key: "weak_video", problemLine: "Your clips do not show your level", fixLine: "Fix." };
/** The section with these library rows, and every ticked key (the rows' own unless given). */
const sectionOf = (path: PathwaySnapshot, lines: LetterLine[] = [], struggles = lines.map(line => line.key)) => pathwaySection(path, "Jordan", lines, struggles);
const NOT_MOVE = /\bmoves?\b/i;

test("issue #224: the Full version, the pack's example prices: both cards, anchor, YOU SAVE and the upgrade line from priceMaths", () => {
  const section = sectionOf(PATH, [MENS])!;
  assert.equal(section.headline, "JORDAN, THIS IS YOUR PATHWAY.");
  assert.deepEqual(section.steps.map(step => [step.label, step.level]), [["Now", "COLLEGE OR ACADEMY"], ["Window 1 · January 2027", "SEMI PRO"], ["Window 2", "TARGET: ENTRY PRO"]]);
  assert.equal(section.steps[0].why, "No men's minutes on your CV yet", "the Now step: the top struggle's What we found line");
  assert.deepEqual(section.coverage, [{ label: "One Window", text: "window 1" }, { label: "Two Window", text: "Windows 1 and 2, with a guaranteed opportunity in each" }]);
  assert.deepEqual(section.cards, [
    { label: "One Window", price: "€1,600", anchor: "", keep: "", note: "Everything you need for window 1, with a guaranteed opportunity." },
    { label: "Two Window", price: "€2,500", anchor: "€3,200", keep: "You save €700", note: "Both windows for €1,250 each. Only €900 more than One Window, when chosen before you pay." },
  ]);
  assert.ok(!NOT_MOVE.test(JSON.stringify(section)), "window, never move");
});

test("issue #224: the 15% rule on the letter text: a saving under 15% of the anchor hides the tag and the anchor; exactly 15% shows them; no One Window price hides the maths", () => {
  const under = sectionOf({ ...PATH, twoWindowMinor: 300000 })!.cards[1];
  assert.deepEqual([under.anchor, under.keep], ["", ""]);
  assert.equal(under.note, "Both windows for €1,500 each. Only €1,400 more than One Window, when chosen before you pay.");
  const exact = sectionOf({ ...PATH, oneWindowMinor: 100000, twoWindowMinor: 170000 })!.cards[1];
  assert.deepEqual([exact.anchor, exact.keep], ["€2,000", "You save €300"]);
  const none = sectionOf({ ...PATH, oneWindowMinor: null })!;
  assert.deepEqual(none.cards, [{ label: "Two Window", price: "€2,500", anchor: "", keep: "", note: "Both windows for €1,250 each." }]);
  assert.equal(sectionOf({ ...PATH, twoWindowMinor: null }), null);
  assert.ok(sectionOf({ ...PATH, twoWindowMinor: 249999 })!.cards[1].note.startsWith("Both windows for €1,249.99 each."), "per window rounds down to the cent");
});

test("issue #224: Two Window only: all-gold headline, one investment card with the saving as confirmation, the extras, no One Window card or line", () => {
  const section = sectionOf({ ...PATH, version: "two_only" })!;
  assert.equal(section.headline, "JORDAN, BOTH WINDOWS ARE LOCKED IN.");
  assert.deepEqual(section.cards, [{ label: "Your investment", price: "€2,500", anchor: "€3,200", keep: "You save €700", note: "€1,250 a window" }]);
  assert.deepEqual(section.coverage, [{ label: "Your Two Window pathway", text: "a guaranteed opportunity in each window" }]);
  assert.equal(section.extras.length, 3);
  assert.ok(!JSON.stringify(section).includes("One Window") && !NOT_MOVE.test(JSON.stringify(section)));
});

/* Issue #816: Now and Window 1 both Amateur read as a change; every other player keeps the words. */
const AMATEUR: PathwaySnapshot = {
  ...PATH, nowLevel: "Amateur", window1: { ...PATH.window1, level: "Amateur", why: whyText(WINDOW1_WHY, "mens_minutes") }, window2: { level: "Entry Semi Pro", why: whyText(WINDOW2_WHY, "half_season") },
};
const stepsOf = (path: PathwaySnapshot, lines?: LetterLine[], struggles?: string[]) => { const section = sectionOf(path, lines, struggles)!; return { intro: section.intro, steps: section.steps.map(step => [step.level, step.why]) }; };

test("issue #816: an Amateur with window 1 Amateur, no men's minutes and a higher window 2 reads what window 1 changes, on both letter versions", () => {
  for (const version of ["full", "two_only"] as const) {
    assert.deepEqual(stepsOf({ ...AMATEUR, version }, [MENS, VIDEO]), {
      intro: "Window 1 gets you men's football. Window 2 uses it to move you up.",
      steps: [
        ["AMATEUR, NO MEN'S MINUTES", "Clubs have no senior football to judge you on yet."],
        ["AMATEUR MEN'S FOOTBALL", "The goal is a men's team where you can build minutes, stats and footage."],
        ["TARGET: ENTRY SEMI PRO", "With half a season of minutes and new footage, we take you to clubs at the next level."],
      ],
    });
  }
  assert.equal(sectionOf(AMATEUR, [MENS])!.steps[2].target, targetSentence("Entry Semi Pro"), "the target sentence stays");
});

test("issue #816: each new line replaces only the line it stands for; NO MEN'S MINUTES needs the struggle, ticked but not printed first counts for the box only", () => {
  const without = stepsOf(AMATEUR, [VIDEO]);
  assert.deepEqual(without.steps[0], ["AMATEUR", VIDEO.problemLine]);
  assert.deepEqual(stepsOf(AMATEUR).steps[0], ["AMATEUR", ""]);
  assert.deepEqual(stepsOf(AMATEUR, [VIDEO], ["weak_video", "no_mens_minutes"]).steps[0], ["AMATEUR, NO MEN'S MINUTES", VIDEO.problemLine]);
  for (const { value, label } of WINDOW1_WHY) {
    const [level, why] = stepsOf({ ...AMATEUR, window1: { ...AMATEUR.window1, why: label } }, [MENS]).steps[1];
    assert.deepEqual([level, why], ["AMATEUR MEN'S FOOTBALL", value === "mens_minutes" ? AMATEUR_PATHWAY.window1Why : label]);
  }
  for (const { value, label } of WINDOW2_WHY) assert.equal(stepsOf({ ...AMATEUR, window2: { ...AMATEUR.window2, why: label } }, [MENS]).steps[2][1], value === "half_season" ? AMATEUR_PATHWAY.window2Why : label);
});

test("issue #816: an Amateur with window 2 at the same level or without one keeps the subheading and the half-season line", () => {
  for (const [level, box] of [["Amateur", "TARGET: AMATEUR"], ["", ""]]) {
    const { intro, steps } = stepsOf({ ...AMATEUR, window2: { ...AMATEUR.window2, level } }, [MENS]);
    assert.equal(intro, PATHWAY_INTRO);
    assert.deepEqual(steps[2], [box, AMATEUR.window2.why]);
  }
});

test("issue #816: any other pair of levels keeps the words, apart from TARGET", () => {
  for (const [now, one, two] of [["Semi Pro", "Semi Pro", "Entry Pro"], ["Amateur", "High Amateur", "Entry Semi Pro"], ["High Amateur", "Amateur", "Entry Semi Pro"], ["High Amateur", "High Amateur", "High Semi Pro"], ["Entry Pro", "Entry Pro", "Mid-Level Pro"]]) {
    assert.deepEqual(stepsOf({ ...AMATEUR, nowLevel: now, window1: { ...AMATEUR.window1, level: one }, window2: { ...AMATEUR.window2, level: two } }, [MENS]), {
      intro: PATHWAY_INTRO, steps: [[now.toUpperCase(), MENS.problemLine], [one.toUpperCase(), AMATEUR.window1.why], [`TARGET: ${two.toUpperCase()}`, AMATEUR.window2.why]],
    });
  }
});

test("issue #224: section 4: the regions in pack order as a natural list; the passport line only for a non EU passport", () => {
  assert.deepEqual(focusParagraphs(["target_central_eastern_europe", "target_nordics"], ["Brazil"]), [
    "Based on your level, position and passport, we will start with Central and Eastern Europe and Nordics. These are the markets where we believe your profile fits best right now. We adjust the targets with you as feedback comes back from clubs, so where you end up is driven by real interest, not a fixed list.",
    PASSPORT_LINE,
  ]);
  assert.equal(PASSPORT_LINE, "As a non EU passport holder, some leagues limit foreign players. We focus on leagues and clubs where that works for you, not against you.");
  assert.ok(focusParagraphs(["target_asia", "target_nordics", "target_australia_new_zealand"], ["Brazil", "Portugal"])[0].includes("Nordics, Asia and Australia and New Zealand."));
  assert.equal(focusParagraphs(["target_asia"], ["Brazil", "Portugal"]).length, 1, "an EU passport: no passport line");
  assert.equal(focusParagraphs(["target_asia"], []).length, 1, "no passport on record: no passport line");
  assert.deepEqual(focusParagraphs([], ["Brazil"]), [], "no regions: no section");
});

const LIBRARY: StruggleLine[] = STRUGGLES.map((item, index) => ({
  key: item.value, label: item.label, problemLine: `Found ${index + 1}`, fixLine: `Fix ${index + 1}`, fixGroup: 2, sortOrder: (STRUGGLES.length - index) * 10, active: true, updatedAt: "", updatedBy: null,
}));
const ROW: LetterPlanRow = {
  reference: "FXP-867JRS", package: "two_window", windows: "January 2027", payment_option: "full", bt_price_minor: 250000, split_first_minor: null, split_second_minor: null, split_due_date: null,
  first_funds_on: null, offer_expires_on: "2026-11-30", offer_deadline_at: "2026-11-30T23:59:00.000Z", offer_zone: "UTC", strategy_call_on: "2026-11-20", letter_goal: "Goal.", playing_level: "College or academy",
  playing_level_detail: null, target_level: "Portugal", first_move: null, pathway_text: "Why.", case_study_choice: "none", case_study_name: null, case_study_text: null, case_study_url: null, case_study_match: null,
  pw_commitment: "undecided", pw_proven_spender: 0, pw_window1: "2027-01", pw_window1_level: "Semi Pro", pw_window1_why: "mens_minutes", pw_window2_level: "Entry Pro",
  pw_window2_why: "full_season", pw_letter_version: "full", pw_one_window_minor: 160000, pw_two_window_minor: 250000,
};
const build = (row: LetterPlanRow, keys: string[]) => buildSnapshot(row, {
  firstName: "Jordan", issuedOn: "2026-11-20", businessZone: "UTC", priceLine: "", baseUrl: "https://portal.example", lines: letterLines(LIBRARY, keys), regions: ["target_nordics"], passports: ["Brazil"],
});

test("issue #224: the snapshot freezes sections 2 to 6: at most 3 struggle rows in library order, only the rows' text (never a label); an old plan has none of the new keys", () => {
  const keys = STRUGGLES.slice(0, 5).map(item => item.value), v = build(ROW, keys).personalised!;
  // The library sorts the last struggles first (sort order descends with the index), so the rows are struggles 5, 4 and 3.
  assert.deepEqual(v.struggleRows, [{ found: "Found 5", fix: "Fix 5" }, { found: "Found 4", fix: "Fix 4" }, { found: "Found 3", fix: "Fix 3" }]);
  assert.equal(v.pathwaySection?.steps[0].why, "Found 5");
  assert.equal(v.pathwaySection?.version, "full");
  assert.equal(v.focus?.length, 2);
  assert.deepEqual(v.guaranteeSection?.rows.map(row => row.label), ["One Window", "Two Window"]);
  const json = JSON.stringify(v);
  for (const item of STRUGGLES) assert.ok(!json.includes(item.label), item.label);
  const none = build(ROW, []).personalised!;
  assert.equal(none.struggleRows, undefined);
  assert.equal(none.pathwaySection?.steps[0].why, "");
  const old = buildSnapshot({ ...ROW, pw_commitment: null }, { firstName: "Jordan", issuedOn: "2026-11-20", businessZone: "UTC", priceLine: "", baseUrl: "https://portal.example" }).personalised!;
  assert.equal(old.pathwaySection, undefined);
  assert.equal(old.focus, undefined);
  assert.equal(old.pathway, "Why.", "the closer's text stays for the Worker's fallback");
});

/* Issue #361 (R2 §3): letter section 1 has the goal and the player's problems only; the fixes print once, in the section 2 table. */
test("issue #361: on the 4 letter types (One Window, Two Window, Two Window only, split) with 1, 2 and 3 problems, each fix prints once (section 2) and section 1 has none", () => {
  const types: [string, LetterPlanRow][] = [
    ["One Window", { ...ROW, package: "one_window", bt_price_minor: 160000 }],
    ["Two Window", ROW],
    ["Two Window only", { ...ROW, pw_commitment: "committed_two", pw_letter_version: "two_only" }],
    ["split", { ...ROW, payment_option: "split", split_first_minor: 125000, split_second_minor: 125000, split_due_date: "2027-01-15" }],
  ];
  const fixes = (text: string) => text.match(/Fix \d+\b/g) ?? [];
  for (const [name, row] of types) for (const count of [1, 2, 3]) {
    const keys = STRUGGLES.filter(item => item.value !== "other").slice(0, count).map(item => item.value);
    const opening = letterOpening({ move: "first_senior", moveOther: null, purposes: ["regular_minutes"], purposeOther: null, struggles: keys }, LIBRARY);
    const v = build({ ...row, letter_opening: opening }, keys).personalised!;
    assert.equal(v.opening, opening, name);
    assert.deepEqual(fixes(v.opening ?? ""), [], `${name}, ${count}: no fix in section 1`);
    for (const problem of v.struggleRows!.map(item => item.found)) assert.ok(v.opening!.includes(problem.toLowerCase()) || v.opening!.includes(problem), `${name}, ${count}: the problem in section 1`);
    assert.equal(v.struggleRows?.length, count, name);
    const all = fixes(JSON.stringify(v));
    assert.deepEqual([...all].sort(), v.struggleRows!.map(item => item.fix).sort(), `${name}, ${count}: each fix once, in the section 2 table`);
  }
});
