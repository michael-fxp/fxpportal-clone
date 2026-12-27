import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { emptyCvAnswers, hasProfilePrefill, cvHasAnswers } from "../src/lib/cv-answers";
import { buildCvPrefill, contactApplicationVideo, contactIntakeCv, cvWeight, intakeCvFile, isExplicitFreeAgent } from "../src/lib/cv-prefill";
import type { CvPrefillRecord } from "../src/lib/cv-prefill";
import { applyCvFacts, cvPassportText, intakeAnswerCurrent, intakeAttemptKey, restoreFields, snapshotFields } from "../src/lib/cv-import";
import type { GhlContact, GhlField } from "../src/lib/players";
import { draftHasContent, footageDraft, withApplicationVideo } from "../src/components/player-video-board";
import type { Row } from "../src/components/player-video-board";
import { cvFilledNotice, cvReadingNotice, skipStartChoice } from "../src/components/cv-answers-form";

/* Issue #334 (PR B): the CV form's prefill builder, the pre-call CV file reader, the import's undo and stale-answer rules, and the footage step's application link. Pure. */

const FIELDS: GhlField[] = [
  { id: "pp", name: "Primary Position" }, { id: "sp", name: "Secondary Position" }, { id: "QP5lJfuYXgq35z3dVK4a", name: "Passport Countries" }, { id: "legacy-pass", name: "Passport" },
  { id: "club", name: "Current Club", fieldKey: "contact.current_club" }, { id: "height", name: "Height (cm)" }, { id: "weight", name: "Weight (kg)" }, { id: "foot", name: "Preferred Foot" },
  { id: "icv", name: "Some other name", fieldKey: "contact.intake_cv_upload", dataType: "FILE_UPLOAD" }, { id: "icv-label", name: "Intake CV Upload", dataType: "FILE_UPLOAD" },
  { id: "avl", name: "Application Video Link", fieldKey: "contact.application_video_link" },
];
const contact = (values: Record<string, unknown>, extra: Partial<GhlContact> = {}): GhlContact => ({
  id: "c1", firstName: "Ghl", lastName: "Name", email: "ghl@example.test", phone: "+1 555 0100", dateOfBirth: "2001-01-01T00:00:00.000Z", ...extra,
  customFields: Object.entries(values).map(([id, value]) => ({ id, value })),
});
const record = (answers: Record<string, unknown> | null, profile: Partial<NonNullable<CvPrefillRecord["profile"]>> | null): CvPrefillRecord =>
  ({ answers, profile: profile ? { passports: [], positions: [], dateOfBirth: "", ...profile } : null });

test("criterion 16: the onboarding record first (name, email and WhatsApp from the registration answers, never the payer), then the GHL contact, then blank, field by field", () => {
  const ghl = contact({ pp: ["Goalkeeper"], QP5lJfuYXgq35z3dVK4a: "Spain" });
  const full = buildCvPrefill({ record: record({ firstName: "Ann", lastName: "Lee", playerEmail: "ann@example.test", phoneCountry: "ph", whatsappNational: "9001112222" },
    { positions: ["CB", "Striker"], passports: ["Italy", "Trinidad and Tobago"], dateOfBirth: "2005-06-01" }), contact: ghl, fields: FIELDS });
  assert.equal(full.answers.name, "Ann Lee"); assert.equal(full.answers.contact.email, "ann@example.test"); assert.equal(full.answers.contact.phone, "+639001112222");
  assert.equal(full.answers.personal.dob, "2005-06-01"); assert.equal(full.answers.position, "CB, ST"); assert.equal(full.answers.personal.passport, "Italy, Trinidad and Tobago");
  assert.deepEqual(full.unmapped, { positions: [], passports: [] }, "the record's valid values skip GHL, so no GHL warnings");
  // A Flow 1 record with no plan (no profile) and empty answers: every field falls back to GHL.
  const flow1 = buildCvPrefill({ record: record({}, null), contact: ghl, fields: FIELDS });
  assert.equal(flow1.answers.name, "Ghl Name"); assert.equal(flow1.answers.contact.email, "ghl@example.test"); assert.equal(flow1.answers.contact.phone, "+1 555 0100");
  assert.equal(flow1.answers.personal.dob, "2001-01-01"); assert.equal(flow1.answers.position, "GK"); assert.equal(flow1.answers.personal.passport, "Spain");
  // An impossible date of birth on the record falls back; with neither, blank.
  assert.equal(buildCvPrefill({ record: record(null, { dateOfBirth: "2005-02-31" }), contact: contact({}, { dateOfBirth: null }), fields: [] }).answers.personal.dob, "");
  // The payer's details are not a source at all: the record type has no payer fields, and a registration answer named like one is ignored.
  assert.equal(buildCvPrefill({ record: record({ payerEmail: "parent@example.test" } as Record<string, unknown>, null), contact: contact({}, { email: "" }), fields: [] }).answers.contact.email, "");
});

test("criterion 17: positions through the one rule set (at most 3), passports as country names (at most 5, within 120 characters); GHL values that do not map come back as unmapped", () => {
  const ghl = buildCvPrefill({ record: null, contact: contact({ pp: ["Goalkeeper", "Wizard"], sp: "Centre back", QP5lJfuYXgq35z3dVK4a: ["Spain", "Atlantis"], "legacy-pass": "Germany" }), fields: FIELDS });
  assert.equal(ghl.answers.position, "GK, CB");
  assert.equal(ghl.answers.personal.passport, "Spain, Germany", "the confirmed passport field first, then the label matches");
  assert.deepEqual(ghl.unmapped, { positions: ["Wizard"], passports: ["Atlantis"] });
  const many = buildCvPrefill({ record: record(null, { positions: ["ST", "CAM", "CM", "CDM"], passports: ["Bosnia and Herzegovina", "Trinidad and Tobago", "Saint Vincent and the Grenadines", "Central African Republic", "Papua New Guinea", "Italy"] }), contact: contact({}), fields: FIELDS }).answers;
  assert.equal(many.position.split(", ").length, 3);
  // Issue #453 (R2 §6.3): the cut is by slots, not codes. LW and RW together use one slot.
  const wings = (positions: string[]) => buildCvPrefill({ record: record(null, { positions }), contact: contact({}), fields: FIELDS }).answers.position;
  assert.equal(wings(["ST", "LW", "RW", "CAM"]), "ST, LW, RW, CAM", "primary ST plus LW and RW plus CAM: 4 codes in 3 slots, all kept");
  assert.equal(wings(["ST", "LW", "RW", "CAM", "CM"]), "ST, LW, RW, CAM", "more than 3 slots: the first 3 slots are kept");
  assert.equal(wings(["ST", "CAM", "LW", "RW"]), "ST, CAM, LW, RW", "the wing pair fills the third slot together");
  const ghlWings = buildCvPrefill({ record: null, contact: contact({ pp: "ST", sp: ["LF", "RF", "CAM", "CM"] }), fields: FIELDS });
  assert.equal(ghlWings.answers.position, "ST, LW, RW, CAM", "GHL: LF and RF read as LW and RW, cut by slots");
  assert.deepEqual(ghlWings.unmapped.positions, []);
  assert.ok(many.personal.passport.length <= 120 && !many.personal.passport.endsWith(","), many.personal.passport);
  assert.equal(many.personal.passport.split(", ").length <= 5, true);
  assert.equal(cvPassportText(["IT", "BR"]), "Italy, Brazil");
  // A record with no valid passport code: GHL is read.
  assert.equal(buildCvPrefill({ record: record(null, { passports: ["EU"] }), contact: contact({ QP5lJfuYXgq35z3dVK4a: "Ghana" }), fields: FIELDS }).answers.personal.passport, "Ghana");
});

test("criterion 18: the fields only GHL has, current club (free agent is blank), height, weight and foot", () => {
  const read = (values: Record<string, unknown>) => buildCvPrefill({ record: null, contact: contact(values), fields: FIELDS }).answers.personal;
  for (const club of ["Free agent", "N/A", "None"]) assert.equal(read({ club }).currentClub, "", club);
  assert.equal(read({ club: "  FC   Real " }).currentClub, "FC Real");
  assert.equal(read({ height: 182 }).height, "182 cm"); assert.equal(read({ height: "1.80 m" }).height, "180 cm");
  assert.equal(read({ weight: 76 }).weight, "76 kg"); assert.equal(cvWeight("150"), "150"); assert.equal(cvWeight("39"), "39"); assert.equal(cvWeight("80kg"), "80 kg");
  assert.equal(read({ foot: ["Left", "Right"] }).foot, "Both"); assert.equal(read({ foot: "Left" }).foot, "Left"); assert.equal(read({ foot: "Unknown" }).foot, "");
  assert.equal(isExplicitFreeAgent("Free agent"), true); assert.equal(isExplicitFreeAgent(""), false); assert.equal(isExplicitFreeAgent("Old FC"), false);
});

test("criterion 19: the pre-call CV is the first PDF of the field matched by key, then by label; its name comes from the upload or the link's path, never the query", () => {
  const url = "https://services.leadconnectorhq.com/documents/download/abc";
  assert.deepEqual(intakeCvFile({ url, meta: { originalname: "Ann CV.pdf" } }), { fileName: "Ann CV.pdf", url });
  assert.deepEqual(intakeCvFile({ "u-1": { url: `${url}?x=1`, meta: { originalname: "photo.png" } }, "u-2": { url, meta: { originalname: "cv.pdf" } } }), { fileName: "cv.pdf", url });
  assert.deepEqual(intakeCvFile([`https://storage.googleapis.com/msgsndr/loc/media/My%20CV.pdf?token=secret`]), { fileName: "My CV.pdf", url: "https://storage.googleapis.com/msgsndr/loc/media/My%20CV.pdf?token=secret" });
  assert.equal(intakeCvFile("https://storage.googleapis.com/msgsndr/a/cv.docx"), null, "not a PDF");
  assert.equal(intakeCvFile("http://storage.googleapis.com/msgsndr/a/cv.pdf"), null, "https only");
  assert.equal(intakeCvFile("https://example.test/%E0%A4%A.pdf")?.fileName, "%E0%A4%A.pdf", "a name that cannot be decoded is kept as it is");
  // By key first (`icv`), the label only without a key match.
  assert.equal(contactIntakeCv(contact({ icv: { url, meta: { originalname: "by-key.pdf" } }, "icv-label": { url, meta: { originalname: "by-label.pdf" } } }), FIELDS)?.fileName, "by-key.pdf");
  assert.equal(contactIntakeCv(contact({ "icv-label": { url, meta: { originalname: "by-label.pdf" } } }), FIELDS.filter(field => field.id !== "icv"))?.fileName, "by-label.pdf");
  assert.equal(contactIntakeCv(contact({}), FIELDS), null);
  assert.equal(contactApplicationVideo(contact({ avl: " https://youtu.be/abc " }), FIELDS), "https://youtu.be/abc");
});

test("criteria 23 to 25: the start choice is skipped for a profile prefill or a pre-call CV; a late import answer is stale after a reload, the upload screen, a send or an unmount", () => {
  const identity = { ...emptyCvAnswers(), name: "Ann", contact: { phone: "+63", email: "a@example.test" } };
  assert.equal(skipStartChoice({ answers: identity, revision: 0 }), false, "identity fields alone keep the choice");
  assert.equal(hasProfilePrefill({ ...identity, position: "CB" }), true);
  assert.equal(skipStartChoice({ answers: identity, revision: 0, intakeCv: { fileName: "cv.pdf", key: "0123456789abcdef" } }), true);
  assert.equal(skipStartChoice({ answers: identity, revision: 2 }), true);
  assert.equal(cvHasAnswers(emptyCvAnswers()), false); assert.equal(cvHasAnswers(identity), true);
  const base = { gen: 1, currentGen: 1, mode: "form", sending: false, mounted: true, aborted: false };
  assert.equal(intakeAnswerCurrent(base), true);
  assert.equal(intakeAnswerCurrent({ ...base, currentGen: 2 }), false, "a 409 reload made it stale");
  assert.equal(intakeAnswerCurrent({ ...base, mode: "upload" }), false, "the player switched to the upload");
  assert.equal(intakeAnswerCurrent({ ...base, sending: true }), false, "Send to team started");
  assert.equal(intakeAnswerCurrent({ ...base, mounted: false }), false, "the form is gone");
  assert.equal(intakeAnswerCurrent({ ...base, aborted: true }), false);
  assert.equal(intakeAttemptKey("0123456789abcdef"), "fxp-cv-intake-attempted:0123456789abcdef");
  assert.equal(cvReadingNotice("Ann CV.pdf"), "Reading details from Ann CV.pdf…");
  assert.equal(cvFilledNotice(["passport", "clubs"]), "We filled passports, club history from the CV you sent before your call. Check each one.");
});

test("criterion 25: Clear puts back exactly the values from before the import, only in the filled fields (the blank club row too), and keeps every other edit", () => {
  const before = { ...emptyCvAnswers(), name: "Ann", personal: { ...emptyCvAnswers().personal, height: "180 cm" } };
  const merged = applyCvFacts(before, { dob: "2005-03-14", height: "182 cm", currentClub: "Old FC", clubs: [{ name: "Old FC", country: "Spain", years: "2024 to present" }] });
  assert.deepEqual(merged.filled, ["dob", "currentClub", "clubs"], "a typed height is never replaced");
  const previous = snapshotFields(before, merged.filled);
  const edited = { ...merged.answers, aboutMe: "typed after the import" };
  const cleared = restoreFields(edited, previous);
  assert.equal(cleared.personal.dob, ""); assert.equal(cleared.personal.currentClub, ""); assert.deepEqual(cleared.clubs, [{ name: "", country: "", years: "" }]);
  assert.equal(cleared.personal.height, "180 cm"); assert.equal(cleared.aboutMe, "typed after the import"); assert.equal(cleared.name, "Ann");
});

test("criteria 23, 25 and 26 in the form: the import is a POST with no link, Clear never reloads, an edit releases the hold, and Send saves an unedited prefilled form first", async () => {
  const form = await readFile("src/components/cv-answers-form.tsx", "utf8");
  assert.match(form, /fetch\(INTAKE_PATH, \{ method: "POST", signal: controller\.signal \}\)/, "no body: the server takes the link from the contact");
  assert.match(form, /onClick=\{clearImported\}>Clear the filled details/);
  assert.doesNotMatch(form, /onClick=\{\(\) => void load\(\)\}>Clear the filled details/);
  assert.match(form, /if \(revision\.current === 0\) dirty\.current = true;\n\s*if \(!\(await save\(\)\)\) return;/, "an unedited prefilled form saves before it is sent");
  assert.match(form, /window\.sessionStorage\.setItem\(mark, intakeMark\(offer\)\)/, "the session mark is written once the answer is in");
  assert.match(form, /Upload a CV PDF/); assert.match(form, /"Back to form" : "Start blank instead"/);
});

const row = (source: Row["source"], url = ""): Row => ({ key: `k-${source}-${url}`, source, url, title: "", timestamps: "", durationSeconds: null });
test("criterion 28: the application video link is clip 1 only when it is a good clip link and every clip row is empty; an empty draft is no draft", () => {
  const filled = withApplicationVideo([row("empty")], " https://youtu.be/abc ");
  assert.equal(filled.length, 1); assert.equal(filled[0].source, "link"); assert.equal(filled[0].url, "https://youtu.be/abc");
  assert.equal(filled[0].title, "", "it still needs a title (#367)"); assert.equal(filled[0].timestamps, "", "and counts 0:00 until it has times");
  assert.equal(withApplicationVideo([row("empty")], "not a link")[0].source, "empty", "a bad link fills nothing");
  assert.equal(withApplicationVideo([row("empty")], "")[0].source, "empty");
  assert.equal(withApplicationVideo([row("link", "https://vimeo.com/1")], "https://youtu.be/abc")[0].url, "https://vimeo.com/1", "a clip already there stays");
  assert.equal(draftHasContent(null), false);
  assert.equal(draftHasContent(footageDraft([row("empty")], [row("empty")], "", "")), false, "an empty draft is no draft");
  assert.equal(draftHasContent(footageDraft([row("empty")], [row("link", "https://vimeo.com/1")], "", "")), true);
  assert.equal(draftHasContent(footageDraft([row("empty")], [row("empty")], "", "A note")), true);
});
