import assert from "node:assert/strict";
import test from "node:test";
import {
  BODY_MEASURES, cmFromFeetInches, entryOf, entryProblem, feetInchesFromCm, firstMeasure, formatMeasure, kgFromPounds, measureNumber, measureProblem, measureRange, poundsFromKg, readHeight, readWeight, settledEntry, valueOfEntry,
} from "../src/lib/body-measures";
import type { MeasureUnit } from "../src/lib/body-measures";

/* Issue #622: the one module for Height and Weight. Ranges, stored text, conversions and the readers of older free text. */

test("the table: height 140 to 220 cm, weight 40 to 130 kg, each with its stored unit and the unit toggle's choices", () => {
  assert.deepEqual([BODY_MEASURES.height.min, BODY_MEASURES.height.max, BODY_MEASURES.height.unit], [140, 220, "cm"]);
  assert.deepEqual([BODY_MEASURES.weight.min, BODY_MEASURES.weight.max, BODY_MEASURES.weight.unit], [40, 130, "kg"]);
  assert.deepEqual(BODY_MEASURES.height.units.map(unit => unit.label), ["cm", "ft / in"]);
  assert.deepEqual(BODY_MEASURES.weight.units.map(unit => unit.label), ["kg", "lbs"]);
  assert.equal(formatMeasure("height", 183), "183 cm"); assert.equal(formatMeasure("weight", 76), "76 kg"); assert.equal(formatMeasure("weight", null), "");
});

test("imperial entries convert to whole metric numbers: 6 ft 0 in is 183 cm, 168 lbs is 76 kg, and back", () => {
  assert.equal(cmFromFeetInches(6, 0), 183); assert.equal(cmFromFeetInches(5, 11), 180); assert.equal(cmFromFeetInches(5, 0), 152);
  assert.equal(kgFromPounds(168), 76); assert.equal(kgFromPounds(172), 78); assert.equal(kgFromPounds(154.3), 70);
  assert.deepEqual(feetInchesFromCm(183), { feet: 6, inches: 0 }); assert.deepEqual(feetInchesFromCm(180), { feet: 5, inches: 11 }); assert.deepEqual(feetInchesFromCm(182), { feet: 6, inches: 0 }, "71.65 in rounds to 72, never 5 ft 12 in");
  assert.equal(poundsFromKg(76), 168);
  for (const cm of [140, 160, 175, 183, 200, 220]) { const { feet, inches } = feetInchesFromCm(cm); assert.ok(Math.abs(cmFromFeetInches(feet, inches) - cm) <= 1, `${cm} cm round trip`); }
});

test("readHeight keeps its rules: cm, m, feet and inches, a bare number; outside 140 to 220 is blank", () => {
  assert.equal(readHeight("182cm"), "182 cm"); assert.equal(readHeight("1,9 m"), "190 cm"); assert.equal(readHeight("6 ft 0 in"), "183 cm"); assert.equal(readHeight("5'11\""), "180 cm");
  assert.equal(readHeight("250 cm"), ""); assert.equal(readHeight("139"), ""); assert.equal(readHeight("140"), "140 cm"); assert.equal(readHeight("220 cm"), "220 cm"); assert.equal(readHeight("tall"), "");
});

test("readWeight: kg, kgs, lb and lbs read as whole kg; a bare number is kg; outside 40 to 130 kg is blank", () => {
  assert.equal(readWeight("78 kg"), "78 kg"); assert.equal(readWeight("78kgs"), "78 kg"); assert.equal(readWeight("Weight: 78 Kg"), "78 kg");
  assert.equal(readWeight("172 lbs"), "78 kg"); assert.equal(readWeight("172lb"), "78 kg"); assert.equal(readWeight("168 lbs"), "76 kg");
  assert.equal(readWeight("76.5 kg"), "77 kg", "rounded to a whole number"); assert.equal(readWeight("76,4"), "76 kg", "a decimal comma, a bare number is kg");
  assert.equal(readWeight("76"), "76 kg");
  assert.equal(readWeight("39 kg"), ""); assert.equal(readWeight("131 kg"), ""); assert.equal(readWeight("40 kg"), "40 kg"); assert.equal(readWeight("130 kg"), "130 kg");
  assert.equal(readWeight("300 lbs"), "", "136 kg is over the range"); assert.equal(readWeight("heavy"), ""); assert.equal(readWeight("78 kg and a half"), "78 kg");
});

test("measureNumber and firstMeasure: the number in a value; the first source in range wins, so a bad answer falls through to the next source", () => {
  assert.equal(measureNumber("height", "182 cm"), 182); assert.equal(measureNumber("height", 178), 178); assert.equal(measureNumber("weight", "172 lbs"), 78);
  assert.equal(measureNumber("height", "tall"), null); assert.equal(measureNumber("height", null), null); assert.equal(measureNumber("height", ""), null); assert.equal(measureNumber("height", "300 cm"), null);
  assert.equal(firstMeasure("height", ["182 cm", "180 cm", 178]), 182);
  assert.equal(firstMeasure("height", ["", "180 cm", 178]), 180);
  assert.equal(firstMeasure("height", ["tall", undefined, 178]), 178, "an unreadable answer is skipped");
  assert.equal(firstMeasure("weight", [null, "", ""]), null);
});

test("measureProblem: blank, unreadable and out of range each have a message under the field; readable older text passes", () => {
  assert.equal(measureProblem("height", ""), "Enter your height."); assert.equal(measureProblem("weight", "  "), "Enter your weight.");
  assert.equal(measureProblem("height", "tall"), "Enter your height as a number from 140 to 220 cm.");
  assert.equal(measureProblem("height", "139 cm"), "Height must be from 140 to 220 cm. You entered 139.");
  assert.equal(measureProblem("weight", "131 kg"), "Weight must be from 40 to 130 kg. You entered 131.");
  assert.equal(measureProblem("weight", "39 kg"), "Weight must be from 40 to 130 kg. You entered 39.");
  for (const ok of ["140 cm", "220 cm", "1.82 m", `5'11"`]) assert.equal(measureProblem("height", ok), "", ok);
  for (const ok of ["40 kg", "130 kg", "168 lbs"]) assert.equal(measureProblem("weight", ok), "", ok);
});

test("the form's inputs: metric and imperial entries store canonical text; switching units converts what is shown; a legacy value shows blank inputs", () => {
  assert.equal(valueOfEntry({ unit: "cm", main: "182", inches: "" }), "182 cm");
  assert.equal(valueOfEntry({ unit: "ftin", main: "6", inches: "0" }), "183 cm"); assert.equal(valueOfEntry({ unit: "ftin", main: "6", inches: "" }), "183 cm"); assert.equal(valueOfEntry({ unit: "ftin", main: "", inches: "11" }), "28 cm", "out of range is kept so Send to team can say so");
  assert.equal(valueOfEntry({ unit: "kg", main: "76", inches: "" }), "76 kg"); assert.equal(valueOfEntry({ unit: "lbs", main: "168", inches: "" }), "76 kg"); assert.equal(valueOfEntry({ unit: "kg", main: "76.6", inches: "" }), "77 kg");
  assert.equal(valueOfEntry({ unit: "cm", main: "", inches: "" }), "", "blank stays blank"); assert.equal(valueOfEntry({ unit: "ftin", main: "", inches: "" }), "");
  assert.deepEqual(entryOf("height", "183 cm", "cm"), { unit: "cm", main: "183", inches: "" });
  assert.deepEqual(entryOf("height", "183 cm", "ftin"), { unit: "ftin", main: "6", inches: "0" });
  assert.deepEqual(entryOf("weight", "76 kg", "lbs"), { unit: "lbs", main: "168", inches: "" });
  assert.deepEqual(entryOf("height", "1.82 m", "cm"), { unit: "cm", main: "182", inches: "" }, "older readable text prefills cleanly");
  assert.deepEqual(entryOf("height", "300 cm", "cm"), { unit: "cm", main: "300", inches: "" }, "the form's own out of range text comes back as typed");
  assert.deepEqual(entryOf("height", "tall", "cm"), { unit: "cm", main: "", inches: "" }, "legacy text: the input starts blank");
  assert.deepEqual(entryOf("weight", "", "kg"), { unit: "kg", main: "", inches: "" });
});

const typed = (unit: MeasureUnit, main: string, inches = "") => ({ unit, main, inches });

test("issue #818: a value typed with its own unit is stored in metric, whichever unit is chosen", () => {
  for (const text of [`5'11"`, "5'11", "5’11”", "5′ 11″", "5' 11''", "5ft 11in", "5 ft 11", "5 feet 11 inches", "5FT11IN", "5'11.0\"", "180 cm", "180cm", "1.80 m", "1,8m"]) {
    for (const unit of ["cm", "ftin"] as const) assert.equal(valueOfEntry(typed(unit, text)), "180 cm", `${text} in ${unit}`);
  }
  assert.equal(valueOfEntry(typed("cm", "6'")), "183 cm"); assert.equal(valueOfEntry(typed("cm", "5'05\"")), "165 cm");
  for (const text of ["170 lbs", "170lb", "170 pounds", "77 kg", "77kgs"]) for (const unit of ["kg", "lbs"] as const) assert.equal(valueOfEntry(typed(unit, text)), "77 kg", `${text} in ${unit}`);
  for (const text of ["11 st 4", "11st4", "11 st 4 lbs", "11 stone 4", "11 stone 4 pounds"]) for (const unit of ["kg", "lbs"] as const) assert.equal(valueOfEntry(typed(unit, text)), "72 kg", `${text} in ${unit}`);
  assert.equal(valueOfEntry(typed("kg", "11 st")), "70 kg"); assert.equal(valueOfEntry(typed("kg", "11.5 stone")), "73 kg");
});

test("issue #818: a plain number still means the chosen unit", () => {
  assert.equal(valueOfEntry(typed("cm", "180")), "180 cm"); assert.equal(valueOfEntry(typed("ftin", "5", "11")), "180 cm"); assert.equal(valueOfEntry(typed("cm", "511")), "511 cm"); assert.equal(valueOfEntry(typed("cm", "5.11")), "5 cm");
  assert.equal(valueOfEntry(typed("kg", "100")), "100 kg"); assert.equal(valueOfEntry(typed("lbs", "100")), "45 kg");
  assert.equal(valueOfEntry(typed("ftin", "5'", '11"')), "180 cm", "each box may carry its own mark"); assert.equal(valueOfEntry(typed("ftin", `5'11"`, "0")), "180 cm", "a whole height in the feet box wins over the inches box");
});

test("issue #818: text that is not wholly a height or weight is refused, never read in part", () => {
  for (const text of ["5'110", "5'12", "tall", "18x2", "-180", "1e3", "0x10", "5 11", "170 lbs", "12345", "11 st 4"]) { assert.equal(valueOfEntry(typed("cm", text)), "", text); assert.equal(entryProblem(typed("cm", text)), `"${text}" could not be read. Enter your height from 140 to 220 cm.`); }
  for (const text of ["11 st 14", "11 st 4 5", "11 4", "5'11", "heavy"]) { assert.equal(valueOfEntry(typed("kg", text)), "", text); assert.match(entryProblem(typed("kg", text)), /could not be read\. Enter your weight from 40 to 130 kg\./); }
  assert.ok(valueOfEntry(typed("ftin", "9999", "9999")).length <= 20, "a stored answer fits the draft's 20 characters, or no answer in the form would save");
});

test("issue #818: out of range is refused with what was typed and what it converts to; the limits themselves pass", () => {
  assert.equal(entryProblem(typed("cm", "139")), "Height must be from 140 to 220 cm. You entered 139 cm."); assert.equal(entryProblem(typed("cm", "4'6\"")), "Height must be from 140 to 220 cm. You entered 4'6\", which is 137 cm.");
  assert.equal(entryProblem(typed("ftin", "4", "6")), "Height must be from 140 to 220 cm. You entered 4 ft 6 in, which is 137 cm."); assert.equal(entryProblem(typed("ftin", "4'6\"", "0")), "Height must be from 140 to 220 cm. You entered 4'6\", which is 137 cm.");
  assert.equal(entryProblem(typed("kg", "300 lbs")), "Weight must be from 40 to 130 kg. You entered 300 lbs, which is 136 kg."); assert.equal(entryProblem(typed("lbs", "300")), "Weight must be from 40 to 130 kg. You entered 300 lbs, which is 136 kg.");
  assert.equal(entryProblem(typed("kg", "5 st")), "Weight must be from 40 to 130 kg. You entered 5 st, which is 32 kg.");
  for (const entry of [typed("cm", "140"), typed("cm", "220"), typed("kg", "40"), typed("kg", "130"), typed("cm", `5'11"`), typed("cm", ""), typed("ftin", "", "")]) assert.equal(entryProblem(entry), "", JSON.stringify(entry));
});

test("issue #818: leaving the inputs shows a typed unit in the chosen unit; plain numbers, and text that is refused, stay as typed", () => {
  assert.deepEqual(settledEntry(typed("cm", `5'11"`)), typed("cm", "180")); assert.deepEqual(settledEntry(typed("ftin", "180 cm")), typed("ftin", "5", "11")); assert.deepEqual(settledEntry(typed("ftin", `5'11"`, "0")), typed("ftin", "5", "11"));
  assert.deepEqual(settledEntry(typed("kg", "11 st 4")), typed("kg", "72")); assert.deepEqual(settledEntry(typed("lbs", "11 st 4")), typed("lbs", "158"), "from the exact weight, not from 72 kg (159 lbs)"); assert.deepEqual(settledEntry(typed("lbs", "171 lbs")), typed("lbs", "171"));
  for (const entry of [typed("lbs", "171"), typed("cm", "180.4"), typed("ftin", "5", ""), typed("kg", "300 lbs"), typed("cm", "5'110"), typed("cm", "")]) assert.deepEqual(settledEntry(entry), entry);
});

test("issue #833: the shown range in each unit; both ends are accepted when typed, and the next whole number outside each end is refused", () => {
  assert.deepEqual([measureRange("height"), measureRange("height", "cm"), measureRange("weight"), measureRange("weight", "kg")], ["140 to 220 cm", "140 to 220 cm", "40 to 130 kg", "40 to 130 kg"]);
  assert.equal(measureRange("height", "ftin"), "4 ft 7 in to 7 ft 2 in"); assert.equal(measureRange("weight", "lbs"), "88 to 287 lbs");
  const ends = [
    { shown: [typed("cm", "140"), typed("cm", "220")], outside: [typed("cm", "139"), typed("cm", "221")] },
    { shown: [typed("ftin", "4", "7"), typed("ftin", "7", "2")], outside: [typed("ftin", "4", "6"), typed("ftin", "7", "3")] },
    { shown: [typed("kg", "40"), typed("kg", "130")], outside: [typed("kg", "39"), typed("kg", "131")] },
    { shown: [typed("lbs", "88"), typed("lbs", "287")], outside: [typed("lbs", "87"), typed("lbs", "288")] },
  ];
  for (const { shown, outside } of ends) {
    for (const entry of shown) assert.equal(entryProblem(entry), "", JSON.stringify(entry));
    for (const entry of outside) assert.match(entryProblem(entry), /must be from/, JSON.stringify(entry));
  }
  assert.deepEqual(ends.flatMap(({ shown }) => shown.map(valueOfEntry)), ["140 cm", "220 cm", "140 cm", "218 cm", "40 kg", "130 kg", "40 kg", "130 kg"]);
});
