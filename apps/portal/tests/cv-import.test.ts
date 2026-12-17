import assert from "node:assert/strict";
import test from "node:test";
import { readPdfText } from "@fxp/cv-info-redact/text";
import { emptyCvAnswers } from "../src/lib/cv-answers";
import { CV_IMPORT_FIELDS, applyCvFacts, cvStillNeeded, factFields, readBirthDate, readClubRow, readCvFacts, readFoot, readPassports } from "../src/lib/cv-import";
import { readHeight, readWeight } from "../src/lib/body-measures";
import { SAMPLE_CV_ROWS, imagePdf, textPdf } from "./cv-import-pdfs";

/* Issue #235: the field rules that turn a CV's text rows into the form's facts. No AI and no paid parser: plain rules, so every case here is exact. */
const TODAY = new Date("2026-11-25T00:00:00Z");

test("layout 1: one column of 'Label: value' rows with a career section", () => {
  assert.deepEqual(readCvFacts(SAMPLE_CV_ROWS, TODAY), {
    dob: "2005-03-14", passport: "Brazil, Portugal", height: "182 cm", foot: "Right",
    clubs: [{ name: "SC Exemplo", country: "Portugal", years: "2024 to present" }, { name: "FC Example", country: "Portugal", years: "2022 to 2024" }],
    currentClub: "SC Exemplo",
  });
});

test("layout 2: labels in one column and values in the next, a table of clubs, US date and feet and inches", () => {
  const rows = [
    ["PERSONAL DETAILS"], ["Date of Birth", "March 3rd, 2004"], ["Passports", "Spanish / Argentine"], ["Current club", "CD Ejemplo"], ["Height", "6'1\""], ["Foot", "both"],
    ["Club History"], ["Club", "Country", "Years"], ["CD Ejemplo", "Spain - Tercera", "2023 - 2025"], ["Atletico Muestra B", "Spain", "2021 - 2023"],
    ["REFERENCES"], ["Coach Example 2020 - 2021"],
  ];
  assert.deepEqual(readCvFacts(rows, TODAY), {
    dob: "2004-03-03", passport: "Spain, Argentina", currentClub: "CD Ejemplo", height: "185 cm", foot: "Both",
    clubs: [{ name: "CD Ejemplo", country: "Spain - Tercera", years: "2023 to 2025" }, { name: "Atletico Muestra B", country: "Spain", years: "2021 to 2023" }],
  });
});

test("layout 3: each label above its value, a season list, and stacked labels with no values are not read as values", () => {
  const rows = [
    ["Born"], ["14 July 2006 in Lagos"], ["Nationality"], ["Nigerian and British"], ["Preferred foot"], ["Left footed"], ["Height"], ["Weight"],
    ["Playing career"], ["2025/26 Example Town FC, England"], ["2024/25"], ["Sample Rovers Academy (England)"],
  ];
  assert.deepEqual(readCvFacts(rows, TODAY), {
    dob: "2006-07-14", passport: "Nigeria, United Kingdom", foot: "Left",
    clubs: [{ name: "Example Town FC", country: "England", years: "2025/26" }, { name: "Sample Rovers Academy", country: "England", years: "2024/25" }],
  });
});

test("values that do not pass their rule are left out, so the player fills them in", () => {
  const rows = [["Date of birth: 31/02/2005"], ["Height: tall"], ["Foot: strong"], ["Nationality: 123456789"], ["Club: "], ["DOB: 01/01/2024"]];
  assert.deepEqual(readCvFacts(rows, TODAY), {}, "no 31 February, no height in words, no foot, no passport number, no blank club, no toddler");
  assert.equal(readBirthDate("2005-03-14", TODAY), "2005-03-14");
  assert.equal(readBirthDate("03/25/2005", TODAY), "2005-03-25", "month first when the second number cannot be a month");
  assert.equal(readBirthDate("05.06.2005", TODAY), "2005-06-05", "day first otherwise");
  assert.equal(readHeight("182cm"), "182 cm"); assert.equal(readHeight("1,9 m"), "190 cm"); assert.equal(readHeight("6 ft 0 in"), "183 cm"); assert.equal(readHeight("250 cm"), ""); assert.equal(readHeight("178"), "178 cm");
  assert.equal(readFoot("Right"), "Right"); assert.equal(readFoot("right and left"), "Both"); assert.equal(readFoot("two-footed"), "Both"); assert.equal(readFoot("strong"), "");
  // Issue #334: passports come back as the form's country names; "EU" alone is no country, and "&" or "and" inside a name keep it whole.
  assert.equal(readPassports("EU passport (Portuguese), Brazilian"), "Portugal, Brazil");
  assert.equal(readPassports("Trinidad & Tobago, Bosnia and Herzegovina"), "Trinidad and Tobago, Bosnia and Herzegovina");
  assert.equal(readPassports("Italy/Spain"), "Italy, Spain");
  assert.equal(readPassports("Passport no. P1234567"), "", "a passport number is never kept");
  assert.equal(readClubRow(["no years here"]), null);
});

test("a heading ends the career section, and words like 'Clubs visited' or 'Footwork' are not labels", () => {
  const rows = [["Career"], ["2022 - 2024 FC Example (Portugal)"], ["Education"], ["2019 - 2021 Sample College (England)"], ["Footwork drills daily"], ["Clubs visited: many"]];
  const facts = readCvFacts(rows, TODAY);
  assert.deepEqual(facts.clubs, [{ name: "FC Example", country: "Portugal", years: "2022 to 2024" }]);
  assert.equal(facts.foot, undefined); assert.equal(facts.currentClub, undefined);
});

test("facts only: whatever the CV holds, only the six fact fields come back, never a summary or other free text", () => {
  const rows = [["Summary: I am a hard-working left back"], ["About me: Born leader"], ["Profile"], ["Hard-working left back with a strong right foot"], ["Name: Sample Player"], ["Position: LB"], ["Languages: English"], ["Phone: +44 7700 900000"], ["Email: player@example.test"], ["Date of birth 2004-05-06"]];
  const facts = readCvFacts(rows, TODAY);
  for (const key of Object.keys(facts)) assert.ok((CV_IMPORT_FIELDS as readonly string[]).includes(key), key);
  assert.deepEqual(facts, { dob: "2004-05-06" });
  const answers = emptyCvAnswers(), merged = applyCvFacts(answers, { ...facts, ...({ aboutMe: "Injected", name: "Injected" } as object) });
  assert.equal(merged.answers.aboutMe, "", "About me is never filled"); assert.equal(merged.answers.name, ""); assert.equal(merged.answers.position, "");
  assert.deepEqual({ ...merged.answers, personal: answers.personal }, answers, "nothing outside the facts changes");
});

test("only the gaps are filled: typed values stay, and clubs only when every club row is blank", () => {
  const answers = emptyCvAnswers();
  answers.personal.height = "180 cm"; answers.personal.dob = "2005-01-01";
  const facts = readCvFacts(SAMPLE_CV_ROWS, TODAY), { answers: merged, filled } = applyCvFacts(answers, facts);
  assert.deepEqual(filled, ["passport", "currentClub", "foot", "clubs"]);
  assert.equal(merged.personal.height, "180 cm"); assert.equal(merged.personal.dob, "2005-01-01");
  assert.equal(merged.clubs.length, 2);
  const typed = emptyCvAnswers(); typed.clubs = [{ name: "My Club", country: "", years: "" }];
  assert.deepEqual(applyCvFacts(typed, facts).answers.clubs, typed.clubs, "a started club list is the player's");
  assert.deepEqual(factFields(facts), ["dob", "passport", "currentClub", "height", "foot", "clubs"]);
  assert.ok(cvStillNeeded(merged).includes("Photo")); assert.ok(!cvStillNeeded(merged).includes("Club history"));
});

test("the PDF text layer is read through the redact Worker's reader, and a scan or a near-empty page is refused as no text layer", async () => {
  const read = await readPdfText(await textPdf(SAMPLE_CV_ROWS));
  assert.ok(read.ok);
  assert.deepEqual(read.rows.find(row => row[0] === "2024 - Present"), ["2024 - Present", "SC Exemplo", "Portugal"], "columns stay apart");
  assert.deepEqual(readCvFacts(read.rows, TODAY), readCvFacts(SAMPLE_CV_ROWS, TODAY), "the PDF reads as its rows");
  assert.deepEqual(await readPdfText(await imagePdf()), { ok: false, reason: "no_text_layer" });
  assert.deepEqual(await readPdfText(await textPdf([["CV"]])), { ok: false, reason: "no_text_layer" }, "a title alone is not usable text");
  assert.deepEqual(await readPdfText(new TextEncoder().encode("%PDF-1.7 not really")), { ok: false, reason: "invalid_pdf" });
});

test("issue #622: Weight is read like Height, in kg or lbs, into the form as '<kg> kg' within 40 to 130 kg", async () => {
  assert.deepEqual(readCvFacts([["Height: 182 cm"], ["Weight: 78 kg"]], TODAY), { height: "182 cm", weight: "78 kg" });
  assert.deepEqual(readCvFacts([["Weight", "172 lbs"]], TODAY), { weight: "78 kg" }, "pounds are converted and rounded; the value in the next column");
  assert.deepEqual(readCvFacts([["Weight"], ["76kgs"]], TODAY), { weight: "76 kg" }, "the value on the next row");
  assert.deepEqual(readCvFacts([["Height"], ["Weight"]], TODAY), {}, "stacked labels with no values read nothing");
  assert.deepEqual(readCvFacts([["Weight: 25 kg"], ["Weight: 400 lbs"]], TODAY), {}, "outside 40 to 130 kg is left out, so the player fills it in");
  assert.deepEqual(readCvFacts([["Weightlifting: 3 times a week"]], TODAY), {}, "a longer word is not the label");
  const pdf = await readPdfText(await textPdf([["Sample Player"], ["PROFILE"], ["Height: 1.82 m"], ["Weight: 172 lbs"], ["Preferred foot: Right"]]));
  assert.ok(pdf.ok); assert.deepEqual(readCvFacts(pdf.rows, TODAY), { height: "182 cm", weight: "78 kg", foot: "Right" }, "from an uploaded PDF's text layer");
  assert.equal(readWeight("78 kg"), "78 kg");
  const facts = readCvFacts([["Height: 182 cm"], ["Weight: 172 lbs"]], TODAY), { answers, filled } = applyCvFacts(emptyCvAnswers(), facts);
  assert.deepEqual([answers.personal.height, answers.personal.weight, filled], ["182 cm", "78 kg", ["height", "weight"]], "Weight prefills alongside Height");
  const typed = emptyCvAnswers(); typed.personal.weight = "80 kg";
  assert.equal(applyCvFacts(typed, facts).answers.personal.weight, "80 kg", "what the player typed is never replaced");
  assert.deepEqual(factFields(facts), ["height", "weight"]);
  assert.ok(!cvStillNeeded({ ...answers, personal: { ...answers.personal } }).includes("Weight"));
  assert.ok(cvStillNeeded(emptyCvAnswers()).includes("Weight"), "the form still needs a weight");
});
