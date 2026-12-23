import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createContext, runInContext } from "node:vm";
import * as React from "react";
import { createElement as h } from "react";
import type { ReactElement } from "react";
import { renderToStaticMarkup as renderBare } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { CvReviewDetail } from "../src/components/cv-review-detail";
import { CV_STORED_STATUSES, cvActions } from "../src/lib/cv";
import type { CvReview, CvStoredStatus } from "../src/lib/cv";
import { emptyCvAnswers } from "../src/lib/cv-answers";
import type { CvAnswers } from "../src/lib/cv-answers";
import { GENERATOR_LINK_MAX, GENERATOR_PAGE_URL, LINK_TOO_LONG_NOTE, NO_PHOTO_NOTE, buildGeneratorLink, generatorPhoto, legacyProficiency } from "../src/lib/cv-generator-link";
import type { GeneratorPhotos } from "../src/lib/cv-generator-link";
import { ghlPhotoUrl } from "../src/lib/intake-fields";
import { readGeneratorLink } from "../src/server/cv-generator-link";
import { readCvReview } from "../src/server/cv";
import { openPortalDb } from "./portal-db";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/*
 * Issue #675, changed by issue #695: the ?cv= CV Generator link on CV Review. The builder is pure; the loader it feeds is the Shopify page's own (`live-editor.original.html`, the editor script of the live page), run here in a `node:vm` context.
 * The photo is a URL: the public copy of the form photo first, the GHL contact's photo only when the form has none.
 */
const ABOUT = "Box to box midfielder who wins the ball back and plays forward quickly. Strong in duels, comfortable on both feet and calm under pressure. Looking for regular senior minutes at semi pro level in Europe.";
const PHOTO = "https://files.example.test/sam.png";
const FORM_PHOTO = "https://portal.example.test/cv-photos/0b1f1c4e-6a3c-4a58-9d57-5d6e0f6a1b11.jpg";
/** The photos the portal knows for a player: the GHL one by default (the old tests' shape), or the form's and GHL's. */
const ghl = (url: string | null): GeneratorPhotos => ({ form: null, ghl: url });
const form = (url: string | null, ghlUrl: string | null = null): GeneratorPhotos => ({ form: url, ghl: ghlUrl });
const answers = (): CvAnswers => ({
  name: "Sam Example", position: "CM, CDM", aboutMe: ABOUT,
  personal: { dob: "2008-03-14", pob: "New Zealand", passport: "New Zealand, Samoa", currentClub: "Example City AFC", height: "180 cm", weight: "72 kg", foot: "Right" },
  contact: { phone: "+64 21 000 0000", email: "sam@example.test" },
  clubs: [{ name: "Example FC", country: "New Zealand", years: "2023-2025" }, { name: "Sample United", country: "Australia", years: "2025-2026" }],
  languages: [{ name: "English", level: "Native" }, { name: "Samoan", level: "Conversational" }],
  achievementTitle: "Honours", achievements: ["Senior debut at 15", "League winner 2024"],
  references: [{ name: "Coach Example", role: "Head coach", phone: "+64 21 000 0001", email: "coach@example.test" }],
  photoFileId: null,
});
const payloadOf = (url: string) => JSON.parse(new URL(url).searchParams.get("cv") ?? "null");

/** The example payload of the issue (made-up data), for its key paths. */
const ISSUE_EXAMPLE = JSON.parse(`{"personal":{"fullName":"Sam Example","dateOfBirth":"2008-03-14","placeOfBirth":"New Zealand","currentCountryOfResidence":"New Zealand","passport":"New Zealand","currentClub":"Example City AFC","primaryPosition":"CM (8)","secondaryPosition":"CDM (6)","height":"180","weight":"72","preferredFoot":"Right","education":"Still in high school","photo":""},
 "contact":{"email":"sam@example.test","phone":"+64 21 000 0000"},
 "profile":{"generatedSummary":"<About me text>"},
 "clubHistory":{"clubNames":["Example FC"],"countries":["New Zealand"],"years":["2023-2025"]},
 "languages":{"names":[{"language":"English","proficiency":"5 — Native or Bilingual"}],"proficiencies":"5 — Native or Bilingual"},
 "additional":{"achievements":["Senior debut at 15"],"references":[{"name":"Coach Example","role":"Head coach","phone":"+64 21 000 0001","email":"coach@example.test"}]}}`);
const paths = (value: unknown, prefix = ""): string[] => (Array.isArray(value) ? (value.length ? paths(value[0], `${prefix}[]`) : [prefix]) : value && typeof value === "object" ? Object.entries(value).flatMap(([key, item]) => paths(item, prefix ? `${prefix}.${key}` : key)) : [`${prefix}:${typeof value}`]);

test("the link is the generator page with the payload URL-encoded in ?cv=, with the issue's field names, and nothing else", () => {
  const link = buildGeneratorLink(answers(), ghl(PHOTO));
  assert.ok(link.url.startsWith(`${GENERATOR_PAGE_URL}?cv=`));
  assert.equal(GENERATOR_PAGE_URL, "https://futxperform.com/pages/admin-cv-generator-2026");
  assert.deepEqual(payloadOf(link.url), payloadOf(link.url), "the URL decodes to the payload");
  assert.equal(new URL(link.url).searchParams.size, 1, "one parameter");
  // Every key path of the issue's example is in the payload with the same type; the one extra is the loader's achievementTitle (the player's own heading).
  const built = new Set(paths(payloadOf(link.url))), wanted = paths(ISSUE_EXAMPLE);
  for (const path of wanted) assert.ok(built.has(path), `${path} is in the payload`);
  assert.deepEqual([...built].filter(path => !wanted.includes(path)), ["additional.achievementTitle:string"]);
  assert.deepEqual(payloadOf(link.url), {
    personal: { fullName: "Sam Example", dateOfBirth: "2008-03-14", placeOfBirth: "New Zealand", currentCountryOfResidence: "", passport: "New Zealand, Samoa", currentClub: "Example City AFC", primaryPosition: "CM", secondaryPosition: "CDM", height: "180 cm", weight: "72 kg", preferredFoot: "Right", education: "", photo: PHOTO },
    contact: { email: "sam@example.test", phone: "+64 21 000 0000" },
    profile: { generatedSummary: ABOUT },
    clubHistory: { clubNames: ["Example FC", "Sample United"], countries: ["New Zealand", "Australia"], years: ["2023-2025", "2025-2026"] },
    languages: { names: [{ language: "English", proficiency: "5 — Native or Bilingual" }, { language: "Samoan", proficiency: "3 — Conversational" }], proficiencies: "5 — Native or Bilingual | 3 — Conversational" },
    additional: { achievementTitle: "Honours", achievements: ["Senior debut at 15", "League winner 2024"], references: [{ name: "Coach Example", role: "Head coach", phone: "+64 21 000 0001", email: "coach@example.test" }] },
  });
});

test("About me goes in as written (the summary), with no rewriting", () => {
  const text = "  Line one.\nLine two with “quotes”, & ampersands, 100% effort, a + b.  ";
  assert.equal(payloadOf(buildGeneratorLink({ ...answers(), aboutMe: text }, ghl(null)).url).profile.generatedSummary, text);
});

test("a language level is the generator's level number and a word: 5 — Native or Bilingual, and the three others on the same pattern", () => {
  assert.equal(legacyProficiency("Native"), "5 — Native or Bilingual");
  assert.deepEqual((["Basic", "Conversational", "Fluent", "Native"] as const).map(legacyProficiency), ["2 — Basic", "3 — Conversational", "4 — Fluent", "5 — Native or Bilingual"]);
  assert.equal(legacyProficiency(null), "");
});

test("club history is three parallel lists in the same order, one entry per filled row", () => {
  const link = buildGeneratorLink({ ...answers(), clubs: [{ name: "A", country: "X", years: "2020-2021" }, { name: "", country: "", years: "" }, { name: "B", country: "Y", years: "2021-2022" }, { name: "C", country: "Z", years: "2022-2023" }] }, ghl(null));
  assert.deepEqual(payloadOf(link.url).clubHistory, { clubNames: ["A", "B", "C"], countries: ["X", "Y", "Z"], years: ["2020-2021", "2021-2022", "2022-2023"] }, "a blank row is dropped, so the lists stay aligned");
});

test("blank answers are empty strings and empty lists, never undefined or null", () => {
  const payload = payloadOf(buildGeneratorLink(emptyCvAnswers(), ghl(null)).url);
  for (const value of Object.values(payload.personal)) assert.equal(value, "");
  assert.deepEqual(payload.contact, { email: "", phone: "" });
  assert.equal(payload.profile.generatedSummary, "");
  assert.deepEqual(payload.clubHistory, { clubNames: [], countries: [], years: [] }, "the form's one empty club row is not a club");
  assert.deepEqual(payload.languages, { names: [], proficiencies: "" });
  assert.deepEqual(payload.additional, { achievementTitle: "", achievements: [], references: [] });
  assert.equal(JSON.stringify(payload).includes("null"), false);
  assert.deepEqual(payloadOf(buildGeneratorLink({ ...answers(), position: "GK" }, ghl(null)).url).personal.secondaryPosition, "", "one position: no secondary");
  const many = payloadOf(buildGeneratorLink({ ...answers(), position: "ST, CAM, LW" }, ghl(null)).url).personal;
  assert.deepEqual([many.primaryPosition, many.secondaryPosition], ["ST", "CAM, LW"], "primary first, the rest secondary");
});

test("the photo is the form photo's public URL first, the GHL photo only when the form has none, and none is an empty string with the no-photo flag", () => {
  const both = buildGeneratorLink(answers(), form(FORM_PHOTO, PHOTO)), ghlOnly = buildGeneratorLink(answers(), ghl(PHOTO)), none = buildGeneratorLink(answers(), ghl(null));
  assert.deepEqual([payloadOf(both.url).personal.photo, both.photo], [FORM_PHOTO, "form"], "AC: the form photo wins when there is also a GHL photo");
  assert.deepEqual([payloadOf(ghlOnly.url).personal.photo, ghlOnly.photo], [PHOTO, "ghl"], "AC: an older submission with a GHL photo only uses it");
  assert.deepEqual([payloadOf(none.url).personal.photo, none.photo], ["", "none"], "AC: with neither, the note shows");
  assert.deepEqual(generatorPhoto({ form: "  ", ghl: "  " }), { url: "", source: "none" }, "blank text is no photo");
  assert.deepEqual(generatorPhoto({ form: " ", ghl: PHOTO }), { url: PHOTO, source: "ghl" }, "a blank form URL falls back to GHL");
  assert.equal(NO_PHOTO_NOTE, "No photo on the CV form or in GHL. Ask the player for one.");
  assert.doesNotMatch(NO_PHOTO_NOTE, /Open CV Generator/, "the note no longer points at the removed button");
});

test("a link over 8,000 characters is too long; at 8,000 it is not", () => {
  const base = buildGeneratorLink({ ...answers(), aboutMe: "" }, ghl(PHOTO)).url.length, pad = (extra: number) => buildGeneratorLink({ ...answers(), aboutMe: "a".repeat(extra) }, ghl(PHOTO));
  assert.equal(GENERATOR_LINK_MAX, 8000);
  assert.deepEqual([pad(GENERATOR_LINK_MAX - base).url.length, pad(GENERATOR_LINK_MAX - base).tooLong], [8000, false]);
  assert.deepEqual([pad(GENERATOR_LINK_MAX - base + 1).url.length, pad(GENERATOR_LINK_MAX - base + 1).tooLong], [8001, true]);
  assert.equal(buildGeneratorLink(answers(), ghl(PHOTO)).tooLong, false);
  assert.doesNotMatch(LINK_TOO_LONG_NOTE, /Open CV Generator/, "the note no longer points at the removed button");
  // AC: with a photo URL in place of image data, a full form stays far under the limit (issue #695 decision 4).
  const full = { ...answers(), aboutMe: "a".repeat(400), clubs: Array.from({ length: 10 }, (_, index) => ({ name: `Club number ${index}`, country: "Country name", years: "2020-2021" })), achievements: ["x".repeat(200), "y".repeat(200), "z".repeat(200)], references: Array.from({ length: 3 }, () => ({ name: "n".repeat(120), role: "r".repeat(120), phone: "p".repeat(40), email: "e".repeat(240) })) };
  assert.ok(buildGeneratorLink(full, form(FORM_PHOTO)).url.length < 7000, "a form at every limit stays under 8,000 characters");
});

test("a resubmission is a new link: new answers, new URL", () => {
  const first = buildGeneratorLink(answers(), ghl(PHOTO)), second = buildGeneratorLink({ ...answers(), name: "Sam Resubmitted", achievements: ["Captain"] }, ghl(PHOTO));
  assert.notEqual(first.url, second.url);
  assert.equal(payloadOf(second.url).personal.fullName, "Sam Resubmitted");
  assert.deepEqual(payloadOf(second.url).additional.achievements, ["Captain"]);
  assert.equal(buildGeneratorLink(answers(), ghl(PHOTO)).url, first.url, "the same answers give the same link");
});

/**
 * The generator's own `?cv=` loader, run as it is in the page: the functions from `deepClone` to `clamp` (the loader, `loadInitialData` and `normalizeData`) plus the defaults and
 * the achievement check they call, in a vm context with a fake `window.location.search`. The anchors are asserted, so a change to the page that moves them fails here, not silently.
 */
const GENERATOR_HTML = readFileSync(resolve("../shopify-theme/cv-generator/live-editor.original.html"), "utf8");
const slice = (from: string, to: string) => {
  const start = GENERATOR_HTML.indexOf(from), end = GENERATOR_HTML.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `the generator page has ${JSON.stringify(from)} before ${JSON.stringify(to)}`);
  return GENERATOR_HTML.slice(start, end);
};
const LOADER = [
  "const STORAGE_KEY = 'x'; let initialLoadSource = 'default';",
  slice("const LIMITS = {", "let initialLoadSource"),
  slice("function deepClone(value)", "function getByPath("),
  slice("function isMissingAchievementValue(", "function getVisibleAchievements"),
].join("\n");
type EditorData = { name: string; position: string; summary: string; personal: Record<string, string>; contact: Record<string, string>; achievementTitle: string; languages: { name: string; level: number }[]; clubs: { name: string; country: string; years: string }[]; achievements: string[]; references: { name: string; role: string; phone: string; email: string }[]; photo: string };
/** What the generator page shows for this URL: `loadInitialData()` of the page's script. */
function loadEditor(url: string): EditorData {
  const warnings: unknown[] = [];
  const context = createContext({ window: { location: { search: new URL(url).search } }, URLSearchParams, console: { warn: (...args: unknown[]) => warnings.push(args), log() {}, error() {} } });
  const data = JSON.parse(JSON.stringify(runInContext(`${LOADER}\nloadInitialData()`, context)));
  assert.deepEqual(warnings, [], "the loader found the cv parameter and read it as JSON");
  return data;
}

test("issue #709: the generator page has no #portal-launch token handoff; only the ?cv= loader feeds it", () => {
  assert.doesNotMatch(GENERATOR_HTML, /portal-launch|FXPCvPortalLaunch|portalLaunch|cv-token|cv-ready|\/api\/cv-generator\//);
  assert.match(GENERATOR_HTML, /function readWorkflowPayloadFromUrl\(/, "the ?cv= loader is there");
});

test("the generator's own loader reads the link: name, positions, date of birth, clubs, languages with levels, achievements, references, About me as the summary, photo", () => {
  const editor = loadEditor(buildGeneratorLink(answers(), ghl(PHOTO)).url);
  assert.equal(editor.name, "Sam Example");
  assert.equal(editor.position, "CM, CDM");
  assert.equal(editor.summary, ABOUT, "About me is the summary");
  assert.equal(editor.personal.dob, "14/03/2008", "the generator's own date format");
  assert.deepEqual([editor.personal.pob, editor.personal.passport, editor.personal.currentClub, editor.personal.height, editor.personal.weight, editor.personal.foot], ["New Zealand", "New Zealand, Samoa", "Example City AFC", "180 cm", "72 kg", "Right"]);
  assert.deepEqual(editor.contact, { phone: "+64 21 000 0000", email: "sam@example.test" });
  assert.deepEqual(editor.clubs, [{ name: "Example FC", country: "New Zealand", years: "2023-2025" }, { name: "Sample United", country: "Australia", years: "2025-2026" }]);
  assert.deepEqual(editor.languages, [{ name: "English", level: 5 }, { name: "Samoan", level: 3 }], "the level number the generator draws");
  assert.equal(editor.achievementTitle, "Honours");
  assert.deepEqual(editor.achievements, ["Senior debut at 15", "League winner 2024"]);
  assert.deepEqual(editor.references, [{ name: "Coach Example", role: "Head coach", phone: "+64 21 000 0001", email: "coach@example.test" }]);
  assert.equal(editor.photo, PHOTO);
  assert.equal(loadEditor(buildGeneratorLink(answers(), form(FORM_PHOTO, PHOTO)).url).photo, FORM_PHOTO, "the form photo's URL reaches the editor");
});

test("the loader gets the generator's level number for every language level, and no photo when there is none", () => {
  const rows = (["Basic", "Conversational", "Fluent"] as const).map((level, index) => ({ name: ["Basque", "Czech", "Danish"][index]!, level }));
  assert.deepEqual(loadEditor(buildGeneratorLink({ ...answers(), languages: rows }, ghl(null)).url).languages, [{ name: "Basque", level: 2 }, { name: "Czech", level: 3 }, { name: "Danish", level: 4 }]);
  assert.deepEqual(loadEditor(buildGeneratorLink({ ...answers(), languages: [{ name: "English", level: "Native" }] }, ghl(null)).url).languages, [{ name: "English", level: 5 }], "one language");
  assert.equal(loadEditor(buildGeneratorLink(answers(), ghl(null)).url).photo, "");
});

test("the loader reads text that URLs and JSON make awkward: accents, quotes, ampersands, percent, plus, hash, slashes, emoji, new lines", () => {
  const awkward = "Zoë “O’Neil” & Sons 100% + #1 / 2 ⚽ \"quoted\"\\back";
  const editor = loadEditor(buildGeneratorLink({ ...answers(), name: awkward, aboutMe: `${ABOUT}\nSecond line & more.`, clubs: [{ name: awkward, country: "Côte d'Ivoire", years: "2020–2021" }], references: [{ name: awkward, role: "R&D", phone: "+1 (555) 000-0000", email: "a+b@example.test" }] }, ghl(PHOTO)).url);
  assert.equal(editor.name, awkward);
  assert.equal(editor.summary, `${ABOUT}\nSecond line & more.`);
  assert.deepEqual(editor.clubs, [{ name: awkward, country: "Côte d'Ivoire", years: "2020–2021" }]);
  assert.deepEqual(editor.references, [{ name: awkward, role: "R&D", phone: "+1 (555) 000-0000", email: "a+b@example.test" }]);
});

test("blank optional answers load as blank, and a player with no extras still loads the rest", () => {
  const editor = loadEditor(buildGeneratorLink({ ...answers(), personal: { ...answers().personal, currentClub: "" }, achievementTitle: "", achievements: [], references: [] }, ghl(null)).url);
  assert.equal(editor.personal.currentClub, "");
  assert.equal(editor.name, "Sam Example");
  assert.deepEqual(editor.achievements, [""], "the editor keeps one blank achievement row");
  assert.deepEqual(editor.references, [{ name: "", role: "", phone: "", email: "" }]);
});

test("a resubmission loads the new answers in the generator", () => {
  const editor = loadEditor(buildGeneratorLink({ ...answers(), name: "Sam Resubmitted", aboutMe: `${ABOUT} Updated.` }, ghl(PHOTO)).url);
  assert.equal(editor.name, "Sam Resubmitted");
  assert.equal(editor.summary, `${ABOUT} Updated.`);
});

/* ---------- the photo on the GHL contact (the fallback for older submissions) ---------- */

const FIELDS = [{ id: "f-img", fieldKey: "contact.cv_image_upload", name: "CV Image Upload", dataType: "FILE_UPLOAD" }, { id: "f-other", fieldKey: "contact.current_club", name: "Current Club", dataType: "TEXT" }];
const contactWith = (value: unknown) => ({ id: "c1", customFields: [{ id: "f-img", value }, { id: "f-other", value: "Example City AFC" }] });

test("the GHL photo is the first safe link of the CV Image Upload file field, whatever shape GHL gives the upload", () => {
  assert.equal(ghlPhotoUrl(contactWith({ "uuid-1": { url: PHOTO, meta: { originalname: "sam.png" } } }), FIELDS), PHOTO, "a file object keyed by id");
  assert.equal(ghlPhotoUrl(contactWith([{ url: "javascript:alert(1)" }, { url: PHOTO }]), FIELDS), PHOTO, "a list: the first safe link");
  assert.equal(ghlPhotoUrl(contactWith(PHOTO), FIELDS), PHOTO, "a bare URL");
  assert.equal(ghlPhotoUrl(contactWith("https://photos.example.test/a%zz.png"), FIELDS), "https://photos.example.test/a%zz.png", "a bare URL with a broken % escape is still the photo");
  assert.equal(ghlPhotoUrl(contactWith({}), FIELDS), null, "an empty upload");
  assert.equal(ghlPhotoUrl(contactWith("not a url"), FIELDS), null);
  assert.equal(ghlPhotoUrl(contactWith({ a: { url: "javascript:alert(1)" } }), FIELDS), null, "an unsafe link is no photo");
  assert.equal(ghlPhotoUrl({ id: "c1", customFields: [] }, FIELDS), null, "no value");
  assert.equal(ghlPhotoUrl(contactWith({ a: { url: PHOTO } }), FIELDS.slice(1)), null, "the location has no such field");
});

/* ---------- who sees it, and when ---------- */

const NOW = "2026-12-19T10:00:00.000Z";
// The portal's own address (APP_URL) is where the form photo's public URL points: the link builder reads it from the Worker context.
const CONTEXT = Symbol.for("__cloudflare-context__"), LOCAL_ORIGIN = "http://localhost:3000", scope = globalThis as unknown as Record<symbol, unknown>;
let previousContext: unknown;
test.before(() => { previousContext = scope[CONTEXT]; scope[CONTEXT] = { env: { APP_URL: LOCAL_ORIGIN }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } }; });
test.after(() => { scope[CONTEXT] = previousContext; });
const COPY = (url: string) => JSON.stringify({ id: "c-x", custom: { "contact.cv_image_upload": { "uuid-1": { url, meta: { originalname: "sam.png" } } } } });

const USERS = {
  admin: { role: "admin" }, adminAllSettings: { role: "admin", isPlayerApprover: true, fundsReviewer: true, vatReviewer: true, fundsApprover: true },
  staffCreatives: { role: "staff", hubs: ["creatives"] }, staffAllHubs: { role: "staff", hubs: ["administration", "recruitment", "creatives", "highlight_editors"] },
  closer: { role: "closer", hubs: ["closers"] }, player: { role: "player", hubs: [] }, parent: { role: "parent", hubs: [] }, partner: { role: "partner", hubs: [] },
} as const;
const ADMINS: (keyof typeof USERS)[] = ["admin", "adminAllSettings"];

async function seed(database: D1Database) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('ann','Ann Example','ann@example.test','player','active',1,0,0)").run();
  const one = async (contact: string, status: string, portal: 0 | 1, submitted: CvAnswers | null, photo?: string, publicKey?: string) => {
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,created_at,updated_at) VALUES (?,?,?,'generated',?,?,?)").bind(contact, "ann", "Sam Example", status, NOW, NOW).run();
    await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,revision,submitted_answers,submitted_revision,submission_id,portal_flow,submitted_at,public_photo_key,updated_at) VALUES (?,?,1,?,1,?,?,?,?,?)")
      .bind(contact, JSON.stringify(answers()), submitted ? JSON.stringify(submitted) : null, submitted ? `sub-${contact}` : null, portal, NOW, publicKey ?? null, NOW).run();
    if (photo) await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,contact_json,contact_copied_at,added_by,created_at,updated_at) VALUES (?,?,?,?,'active','{}',?,?,'test',?,?)")
      .bind(contact, "Sam", "Example", "sam@example.test", COPY(photo), NOW, NOW, NOW).run();
  };
  await database.prepare("INSERT INTO ghl_fields(id,field_key,name,data_type,updated_at) VALUES ('f-img','contact.cv_image_upload','CV Image Upload','FILE_UPLOAD',?)").bind(NOW).run();
  for (const status of CV_STORED_STATUSES) await one(`p-${status}`, status, 1, answers(), PHOTO);
  await one("legacy", "for_review", 0, null, PHOTO);
  await one("no-answers", "for_review", 1, null);
  await one("no-photo", "for_review", 1, answers());
  // Issue #695: a CV with a public copy of the form photo, with and without a GHL photo.
  await one("form-photo", "for_review", 1, answers(), PHOTO, FORM_KEY);
  await one("form-photo-only", "for_review", 1, answers(), undefined, FORM_KEY);
}
const FORM_KEY = "cv-photos/0b1f1c4e-6a3c-4a58-9d57-5d6e0f6a1b11.jpg";
const reviewOf = async (database: D1Database, contact: string) => { const review = await readCvReview(database, contact); assert.ok(review, contact); return review as CvReview; };

test("the link is built for a portal CV in For Review or For Revision, for admins only, from the submitted answers and the photo", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seed(database);
    // AC1 and AC2: the statuses are the ones the table gives the admin the generator in, which are For Review and For Revision.
    assert.deepEqual(CV_STORED_STATUSES.filter(status => cvActions("admin", status, "portal").includes("generator_link")), ["for_review", "revision_requested"]);
    for (const status of CV_STORED_STATUSES) {
      const link = await readGeneratorLink(database, USERS.admin, await reviewOf(database, `p-${status}`));
      assert.equal(link !== null, status === "for_review" || status === "revision_requested", `portal CV in ${status}`);
    }
    const link = await readGeneratorLink(database, USERS.admin, await reviewOf(database, "p-for_review"));
    assert.ok(link);
    assert.deepEqual([link.tooLong, link.photo], [false, "ghl"]);
    const payload = payloadOf(link.url);
    assert.equal(payload.personal.fullName, "Sam Example");
    assert.equal(payload.personal.photo, PHOTO, "AC: a submission with no form photo copy uses the photo on the GHL contact");
    assert.equal(payload.profile.generatedSummary, ABOUT);
    assert.equal(link.url, buildGeneratorLink(answers(), ghl(PHOTO)).url);
    // AC: the form photo's public copy comes first, even when the GHL contact has a photo too; its URL is on this portal's origin (APP_URL) and needs no cookie.
    const formLink = await readGeneratorLink(database, USERS.admin, await reviewOf(database, "form-photo"));
    assert.ok(formLink);
    assert.deepEqual([formLink.photo, payloadOf(formLink.url).personal.photo], ["form", `${LOCAL_ORIGIN}/${FORM_KEY}`]);
    const formOnly = await readGeneratorLink(database, USERS.admin, await reviewOf(database, "form-photo-only"));
    assert.deepEqual([formOnly?.photo, payloadOf(formOnly!.url).personal.photo], ["form", `${LOCAL_ORIGIN}/${FORM_KEY}`], "no GHL contact copy is needed");
    // AC: neither photo means no photo, the note's flag, and an empty photo.
    const bare = await readGeneratorLink(database, USERS.admin, await reviewOf(database, "no-photo"));
    assert.ok(bare);
    assert.deepEqual([bare.photo, payloadOf(bare.url).personal.photo], ["none", ""]);
    // AC2: an older GHL-form CV and a portal CV with no submitted answers get none.
    assert.equal(await readGeneratorLink(database, USERS.admin, await reviewOf(database, "legacy")), null, "an older GHL-form CV");
    assert.equal(await readGeneratorLink(database, USERS.admin, await reviewOf(database, "no-answers")), null, "no submitted answers");
  } finally { await proxy.dispose(); }
});

test("AC7: only an admin is given the link: Creatives staff, every other staff, closers, players, parents and partners get null, in every status", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seed(database);
    for (const [name, user] of Object.entries(USERS)) for (const status of ["for_review", "revision_requested"] as const) {
      const link = await readGeneratorLink(database, user, await reviewOf(database, `p-${status}`));
      assert.equal(link !== null, ADMINS.includes(name as keyof typeof USERS), `${name} in ${status}`);
    }
    assert.equal(await readGeneratorLink(database, null as never, await reviewOf(database, "p-for_review")), null, "no user");
  } finally { await proxy.dispose(); }
});

test("AC5: a resubmission shows the new answers in the link with no step in between; a photo read that fails only drops the photo", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seed(database);
    const before = await readGeneratorLink(database, USERS.admin, await reviewOf(database, "p-for_review"));
    const next = { ...answers(), name: "Sam Resubmitted", achievements: ["Captain"] };
    await database.prepare("UPDATE player_cv_answers SET submitted_answers = ?, submission_id = 'sub-2', submitted_revision = 2 WHERE contact_id = 'p-for_review'").bind(JSON.stringify(next)).run();
    const after = await readGeneratorLink(database, USERS.admin, await reviewOf(database, "p-for_review"));
    assert.ok(before && after);
    assert.notEqual(after.url, before.url);
    assert.equal(payloadOf(after.url).personal.fullName, "Sam Resubmitted");
    assert.deepEqual(payloadOf(after.url).additional.achievements, ["Captain"]);
    assert.equal(after.url, buildGeneratorLink(next, ghl(PHOTO)).url);
    // Nothing is stored for the link: no new column or table, the answers row is all there is.
    const columns = (await database.prepare("PRAGMA table_info(player_cv_answers)").all<{ name: string }>()).results.map(column => column.name);
    assert.ok(!columns.some(name => /link|url|cv_param/i.test(name)), "no link column");
    // A contact copy that cannot be read is no photo, not a failed page.
    await database.prepare("UPDATE player_contacts SET contact_json = 'not json' WHERE contact_id = 'p-for_review'").run();
    const broken = await readGeneratorLink(database, USERS.admin, await reviewOf(database, "p-for_review"));
    assert.ok(broken);
    assert.equal(broken.photo, "none");
  } finally { await proxy.dispose(); }
});

/* ---------- the page ---------- */

const renderPage = (node: ReactElement) => renderBare(h(AppRouterContext.Provider, { value: {} as never }, node));
const review = (status: CvStoredStatus): CvReview => ({ contactId: "c1", playerName: "Sam Example", source: "generated", status, hasFile: false, reviewUrl: null, updatedAt: NOW, fileName: null, approvedAt: null, history: [], portalFlow: true, answers: answers(), submissionId: "sub-1" });
const page = (status: CvStoredStatus, generatorLink: Parameters<typeof CvReviewDetail>[0]["generatorLink"]) => renderPage(h(CvReviewDetail, { review: review(status), now: Date.parse(NOW), generatorLink }));

test("AC: CV Review shows the link with Copy and Open only: read-only, Open in a new tab, left of Upload PDF; Open CV Generator and Download photo are gone", () => {
  const view = buildGeneratorLink(answers(), form(FORM_PHOTO));
  for (const status of ["for_review", "revision_requested"] as const) {
    const html = page(status, view);
    const link = html.indexOf("CV Generator link"), copy = html.indexOf(">Copy<"), open = html.indexOf(">Open<"), upload = html.indexOf("Upload generated PDF");
    assert.ok(link > 0 && link < copy && copy < open && open < upload, `${status}: the link, then Copy and Open, then the upload`);
    assert.match(html, /<input readOnly="" [^>]*value="https:\/\/futxperform\.com\/pages\/admin-cv-generator-2026\?cv=/, "the link is shown read-only");
    assert.match(html, /<a class="ds-button-group__item"[^>]*href="https:\/\/futxperform\.com\/pages\/admin-cv-generator-2026\?cv=[^"]*"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>.*Open<\/a>/, "Open: a new tab, noopener noreferrer");
    assert.match(html, /Generate &amp; Upload CV/);
    assert.doesNotMatch(html, /Open CV Generator|Download photo|Regenerate|Generate FXP CV|More CV actions/, `${status}: the removed controls are gone`);
    assert.doesNotMatch(html, new RegExp(NO_PHOTO_NOTE), "a photo: no note");
    assert.doesNotMatch(html, new RegExp(LINK_TOO_LONG_NOTE.slice(0, 30)), "a short link: no warning");
    assert.equal((html.match(/class="ds-button-group__item"/g) ?? []).length >= 2, true);
    const without = page(status, null);
    assert.doesNotMatch(without, /cv-review__link|\?cv=/, `${status}: no link block with no link`);
    assert.match(without, /The CV Generator link is for admins\./, "a reviewer who is not given the link is told why");
    assert.match(without, /Upload PDF/, "the upload stays");
  }
});

test("a portal CV in For Review has Request changes beside Upload PDF in the card, and no copy of it in the check buttons", () => {
  const html = page("for_review", buildGeneratorLink(answers(), form(FORM_PHOTO)));
  assert.equal((html.match(/Request changes/g) ?? []).length, 1, "one Request changes");
  assert.ok(html.indexOf("Request changes") < html.indexOf("Upload PDF"), "Request changes, then Upload PDF");
  assert.match(html, /Needs PDF upload/);
  assert.match(page("revision_requested", buildGeneratorLink(answers(), form(FORM_PHOTO))), /Needs revised PDF/);
  assert.doesNotMatch(page("revision_requested", null), /Request changes/, "In For Revision a change request is already open");
});

test("no photo shows the note; a link over 8,000 characters shows the warning; neither shows with a photo and a short link", () => {
  const link = buildGeneratorLink(answers(), ghl(null));
  const html = page("for_review", { url: link.url, tooLong: false, photo: "none" });
  assert.match(html, /No photo on the CV form or in GHL\. Ask the player for one\./);
  const long = page("for_review", { url: link.url, tooLong: true, photo: "form" });
  assert.match(long, /longer than 8,000 characters/); assert.doesNotMatch(long, /Open CV Generator/);
  assert.doesNotMatch(long, /No photo on the CV form/);
  assert.doesNotMatch(page("for_review", { url: link.url, tooLong: false, photo: "ghl" }), /No photo on the CV form/, "a GHL photo counts as a photo");
});
