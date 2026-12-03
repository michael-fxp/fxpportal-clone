import assert from "node:assert/strict";
import test from "node:test";
import { buildSnapshot } from "../src/lib/letter-fields";
import type { LetterPlanRow } from "../src/lib/letter-fields";
import { PASSPORT_LINE, focusParagraphs, pathwaySection } from "../src/lib/letter-sections";
import { letterLines } from "../src/lib/line-library";
import { letterOpening } from "../src/lib/letter-opening";
import type { StruggleLine } from "../src/lib/line-library";
import { STRUGGLES } from "../src/lib/struggles";
import type { PathwaySnapshot } from "../src/lib/pathway";

/* Issue #224: the letter's sections 2 to 6 as the portal words them for the welcome-pdf Worker. */
const PATH: PathwaySnapshot = {
  version: "full", commitment: "undecided", provenSpender: false, nowLevel: "College or academy",
  window1: { month: "2027-01", label: "January 2027", level: "Semi pro", why: "Clubs higher up sign players with men's minutes and stats. This window gets you them." },
  window2: { months: 12, month: "2028-01", label: "January 2028", level: "Low pro", why: "A full season of minutes, stats and footage makes you a proven player, not a prospect." },
  oneWindowMinor: 160000, twoWindowMinor: 250000, onboardBy: "2026-11-30",
};
const NOT_MOVE = /\bmoves?\b/i;

test("issue #224: the Full version, the pack's example prices: both cards, anchor, YOU KEEP and the upgrade line from priceMaths", () => {
  const section = pathwaySection(PATH, "Jordan", "No men's minutes on your CV yet")!;
  assert.equal(section.headline, "JORDAN, THIS IS YOUR PATHWAY.");
  assert.deepEqual(section.steps.map(step => [step.label, step.level]), [["Now", "COLLEGE OR ACADEMY"], ["Window 1 · January 2027", "SEMI PRO"], ["Window 2 · 12 months later", "LOW PRO"]]);
  assert.equal(section.steps[0].why, "No men's minutes on your CV yet", "the Now step: the top struggle's What we found line");
  assert.deepEqual(section.coverage.map(line => line.label), ["One Window", "Two Window"]);
  assert.deepEqual(section.cards, [
    { label: "One Window", price: "€1,600", anchor: "", keep: "", note: "Everything you need for window 1, with a guaranteed opportunity." },
    { label: "Two Window", price: "€2,500", anchor: "€3,200", keep: "You keep €700", note: "Both windows for €1,250 each. Only €900 more than One Window, when chosen before you pay." },
  ]);
  assert.ok(!NOT_MOVE.test(JSON.stringify(section)), "window, never move");
});

test("issue #224: the 15% rule on the letter text: a saving under 15% of the anchor hides the tag and the anchor; exactly 15% shows them; no One Window price hides the maths", () => {
  const under = pathwaySection({ ...PATH, twoWindowMinor: 300000 }, "Jordan", "")!.cards[1];
  assert.deepEqual([under.anchor, under.keep], ["", ""]);
  assert.equal(under.note, "Both windows for €1,500 each. Only €1,400 more than One Window, when chosen before you pay.");
  const exact = pathwaySection({ ...PATH, oneWindowMinor: 100000, twoWindowMinor: 170000 }, "Jordan", "")!.cards[1];
  assert.deepEqual([exact.anchor, exact.keep], ["€2,000", "You keep €300"]);
  const none = pathwaySection({ ...PATH, oneWindowMinor: null }, "Jordan", "")!;
  assert.deepEqual(none.cards, [{ label: "Two Window", price: "€2,500", anchor: "", keep: "", note: "Both windows for €1,250 each." }]);
  assert.equal(pathwaySection({ ...PATH, twoWindowMinor: null }, "Jordan", ""), null);
  assert.ok(pathwaySection({ ...PATH, twoWindowMinor: 249999 }, "Jordan", "")!.cards[1].note.startsWith("Both windows for €1,249.99 each."), "per window rounds down to the cent");
});

test("issue #224: Two Window only: all-gold headline, one investment card with the saving as confirmation, the extras, no One Window card or line", () => {
  const section = pathwaySection({ ...PATH, version: "two_only" }, "Jordan", "")!;
  assert.equal(section.headline, "JORDAN, BOTH WINDOWS ARE LOCKED IN.");
  assert.deepEqual(section.cards, [{ label: "Your investment", price: "€2,500", anchor: "€3,200", keep: "You keep €700", note: "€1,250 a window" }]);
  assert.deepEqual(section.coverage, [{ label: "Your Two Window pathway", text: "a guaranteed opportunity in each window" }]);
  assert.equal(section.extras.length, 3);
  assert.ok(!JSON.stringify(section).includes("One Window") && !NOT_MOVE.test(JSON.stringify(section)));
});

test("issue #224: section 4: the regions in pack order as a natural list; the passport line only for a non EU passport", () => {
  assert.deepEqual(focusParagraphs(["central_europe", "scandinavia"], ["Brazil"]), [
    "Based on your level, position and passport, we will start with Scandinavia and Central Europe. These are the markets where we believe your profile fits best right now. We adjust the targets with you as feedback comes back from clubs, so where you end up is driven by real interest, not a fixed list.",
    PASSPORT_LINE,
  ]);
  assert.equal(PASSPORT_LINE, "As a non EU passport holder, some leagues limit foreign players. We focus on leagues and clubs where that works for you, not against you.");
  assert.ok(focusParagraphs(["asia", "scandinavia", "oceania"], ["Brazil", "Portugal"])[0].includes("Scandinavia, Asia and Oceania."));
  assert.equal(focusParagraphs(["asia"], ["Brazil", "Portugal"]).length, 1, "an EU passport: no passport line");
  assert.equal(focusParagraphs(["asia"], []).length, 1, "no passport on record: no passport line");
  assert.deepEqual(focusParagraphs([], ["Brazil"]), [], "no regions: no section");
});

const LIBRARY: StruggleLine[] = STRUGGLES.map((item, index) => ({
  key: item.value, label: item.label, problemLine: `Found ${index + 1}`, fixLine: `Fix ${index + 1}`, fixGroup: 2, sortOrder: (STRUGGLES.length - index) * 10, active: true, updatedAt: "", updatedBy: null,
}));
const ROW: LetterPlanRow = {
  reference: "FXP-867JRS", package: "two_window", windows: "January 2027", payment_option: "full", bt_price_minor: 250000, split_first_minor: null, split_second_minor: null, split_due_date: null,
  first_funds_on: null, offer_expires_on: "2026-11-30", offer_deadline_at: "2026-11-30T23:59:00.000Z", offer_zone: "UTC", strategy_call_on: "2026-11-20", letter_goal: "Goal.", playing_level: "College or academy",
  playing_level_detail: null, target_level: "Portugal", first_move: null, pathway_text: "Why.", case_study_choice: "none", case_study_name: null, case_study_text: null, case_study_url: null, case_study_match: null,
  pw_commitment: "undecided", pw_proven_spender: 0, pw_window1: "2027-01", pw_window1_level: "Semi pro", pw_window1_why: "mens_minutes", pw_window2_months: 12, pw_window2_level: "Low pro",
  pw_window2_why: "full_season", pw_letter_version: "full", pw_one_window_minor: 160000, pw_two_window_minor: 250000,
};
const build = (row: LetterPlanRow, keys: string[]) => buildSnapshot(row, {
  firstName: "Jordan", issuedOn: "2026-11-20", businessZone: "UTC", priceLine: "", baseUrl: "https://portal.example", lines: letterLines(LIBRARY, keys), regions: ["scandinavia"], passports: ["Brazil"],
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
