import assert from "node:assert/strict";
import test from "node:test";
import { applicationNotes, buildCvPrefill, cvClubRow, splitAchievements, splitLanguages } from "../src/lib/cv-prefill";
import { invalidSlots, prefillLogLines } from "../src/lib/prefill-sources";
import type { GhlField } from "../src/lib/players";

/* Issue #455 PR 3: the CV form's club row, languages, achievements and About me notes (decisions 10 and 12). Pure; made-up data only. */
const keyed = (key: string, name: string): GhlField => ({ id: `f-${key}`, name, fieldKey: `contact.${key}`, dataType: "TEXT" });
const FIELDS = [keyed("previous_club_name", "Previous Club Name"), keyed("previous_country_club", "Previous Country Club"), keyed("inclusive_years", "Inclusive Years"),
  keyed("languages_spoken", "Languages Spoken"), keyed("achievements", "Top 3 Football Achievements"), keyed("how_would_you_describe_your_playing_style", "Playing Style"),
  keyed("what_are_your_strongest_football_qualities", "Strongest Quality"), keyed("what_role_do_you_normally_perform_for_your_team", "Role Played")];
const contactOf = (values: Record<string, unknown>) => ({ id: "c-1", firstName: "Sam", lastName: "Stub", customFields: Object.entries(values).map(([key, value]) => ({ id: `f-${key}`, value })) });

test("club row: one row from the three fields, each within its limit; blank fields give no row; a cut value is a hint", () => {
  assert.deepEqual(cvClubRow(" FC  Stub ", "Spain, Tercera", "2021 to 2023"), { row: { name: "FC Stub", country: "Spain, Tercera", years: "2021 to 2023" }, raw: [] });
  assert.deepEqual(cvClubRow("FC Stub", "", ""), { row: { name: "FC Stub", country: "", years: "" }, raw: [] });
  assert.deepEqual(cvClubRow("", " ", undefined), { row: null, raw: [] });
  const long = "From the summer of 2019 to the end of 2023";
  assert.deepEqual(cvClubRow("FC Stub", "Spain", long), { row: { name: "FC Stub", country: "Spain", years: long.slice(0, 30) }, raw: [long] });
});

test("languages: split on commas, 'and' and '/'; at most 3, each within 24, level left empty; a single word stays; too long or over 3 is a hint", () => {
  assert.deepEqual(splitLanguages("English, Spanish and Tagalog"), { names: ["English", "Spanish", "Tagalog"], raw: [] });
  assert.deepEqual(splitLanguages("English/Spanish"), { names: ["English", "Spanish"], raw: [] });
  assert.deepEqual(splitLanguages("English"), { names: ["English"], raw: [] });
  assert.deepEqual(splitLanguages(["English", "French"]), { names: ["English", "French"], raw: [] }, "a multiple options value");
  assert.deepEqual(splitLanguages("English, Spanish, French, German"), { names: ["English", "Spanish", "French"], raw: ["English, Spanish, French, German"] });
  const unsplit = "I speak fluent English and a bit of Spanish";
  assert.deepEqual(splitLanguages(unsplit).names, ["I speak fluent English", "a bit of Spanish"]);
  const one = "Fluent in conversational Portuguese";
  assert.deepEqual(splitLanguages(one), { names: [one.slice(0, 24)], raw: [one] }, "no split: row 1 as it is, cut to 24, with the hint");
  assert.deepEqual(splitLanguages(""), { names: [], raw: [] });
});

test("achievements: split on new lines or numbering ('1.', '1)', '-', '•'); at most 3, each within 200; unsplittable text stays in row 1", () => {
  assert.deepEqual(splitAchievements("League winner 2023\nTop scorer\nCaptain").items, ["League winner 2023", "Top scorer", "Captain"]);
  assert.deepEqual(splitAchievements("1. League winner 2. Top scorer 3) Captain").items, ["League winner", "Top scorer", "Captain"], "inline numbering");
  assert.deepEqual(splitAchievements("- Cup final 2022-23\n• Player of the year").items, ["Cup final 2022-23", "Player of the year"], "a hyphen inside a season stays");
  assert.deepEqual(splitAchievements("Won the regional cup with my U-19 team"), { items: ["Won the regional cup with my U-19 team"], raw: [] });
  const four = splitAchievements("1. A\n2. B\n3. C\n4. D");
  assert.deepEqual(four, { items: ["A", "B", "C"], raw: ["1. A 2. B 3. C 4. D"] });
  const long = "x".repeat(250);
  assert.deepEqual(splitAchievements(long), { items: ["x".repeat(200)], raw: [long] });
  assert.deepEqual(splitAchievements(""), { items: [], raw: [] });
});

test("buildCvPrefill: the new lists fill on a fresh CV with their filled paths; hints become prefill_invalid by slot name only; nothing when GHL has nothing", () => {
  const full = buildCvPrefill({ record: null, contact: contactOf({ previous_club_name: "FC Stub", languages_spoken: "English, Spanish, French, German", achievements: "x".repeat(250) }), fields: FIELDS });
  assert.deepEqual(full.answers.clubs, [{ name: "FC Stub", country: "", years: "" }]);
  assert.deepEqual(full.answers.languages, [{ name: "English", level: null }, { name: "Spanish", level: null }, { name: "French", level: null }]);
  assert.deepEqual(full.filled, ["clubs.0.name", "languages.0.name", "languages.1.name", "languages.2.name", "achievements.0"]);
  assert.deepEqual(invalidSlots(full.unmapped), ["languagesSpoken", "achievements"]);
  const line = prefillLogLines("cv", [], invalidSlots(full.unmapped))[0];
  assert.deepEqual(JSON.parse(line) as unknown, { event: "prefill_invalid", form: "cv", slots: ["languagesSpoken", "achievements"] });
  assert.ok(!line.includes("English") && !line.includes("xxx"));
  const bare = buildCvPrefill({ record: null, contact: contactOf({}), fields: FIELDS });
  assert.deepEqual([bare.answers.clubs, bare.answers.languages, bare.answers.achievements, bare.filled], [[{ name: "", country: "", years: "" }], [{ name: "", level: null }], [], []]);
});

test("About me notes: Playing Style, Strongest Quality and Role Played in that order, only those answered; never in the answers", () => {
  const contact = contactOf({ how_would_you_describe_your_playing_style: "  Press high,\n quick passes ", what_role_do_you_normally_perform_for_your_team: "Ball-winning midfielder" });
  assert.deepEqual(applicationNotes(contact, FIELDS), [{ label: "Playing style", text: "Press high, quick passes" }, { label: "Role played", text: "Ball-winning midfielder" }]);
  assert.deepEqual(applicationNotes(contact, []), [], "a location without the fields: no notes");
  const prefill = buildCvPrefill({ record: null, contact, fields: FIELDS });
  assert.equal(prefill.answers.aboutMe, "");
  assert.ok(!JSON.stringify(prefill).includes("Press high"), "the notes are not in the prefill answers, so never saved");
});
