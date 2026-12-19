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
import { emptyCvAnswers, generatorDate } from "../src/lib/cv-answers";
import type { CvAnswers } from "../src/lib/cv-answers";
import { GENERATOR_LINK_MAX, GENERATOR_PAGE_URL, LINK_TOO_LONG_NOTE, NO_GHL_PHOTO_NOTE, buildGeneratorLink, legacyProficiency } from "../src/lib/cv-generator-link";
import { ghlPhotoUrl } from "../src/lib/intake-fields";
import { readGeneratorLink } from "../src/server/cv-generator-link";
import { readCvReview } from "../src/server/cv";
import { openPortalDb } from "./portal-db";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/*
 * Issue #675: the ?cv= CV Generator link on CV Review. The builder is pure; the loader it feeds is the Shopify page's own (`live-editor.patched.html`), run here in a `node:vm` context.
 */
const ABOUT = "Box to box midfielder who wins the ball back and plays forward quickly. Strong in duels, comfortable on both feet and calm under pressure. Looking for regular senior minutes at semi pro level in Europe.";
const PHOTO = "https://files.example.test/sam.png";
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
  const link = buildGeneratorLink(answers(), PHOTO);
  assert.ok(link.url.startsWith(`${GENERATOR_PAGE_URL}?cv=`));
  assert.equal(GENERATOR_PAGE_URL, "https://futxperform.com/pages/admin-cv-generator-2026");
  assert.deepEqual(payloadOf(link.url), link.payload, "the URL decodes to the payload");
  assert.equal(new URL(link.url).searchParams.size, 1, "one parameter");
  // Every key path of the issue's example is in the payload with the same type; the one extra is the loader's achievementTitle (the player's own heading).
  const built = new Set(paths(link.payload)), wanted = paths(ISSUE_EXAMPLE);
  for (const path of wanted) assert.ok(built.has(path), `${path} is in the payload`);
  assert.deepEqual([...built].filter(path => !wanted.includes(path)), ["additional.achievementTitle:string"]);
  assert.deepEqual(link.payload, {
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
  assert.equal(buildGeneratorLink({ ...answers(), aboutMe: text }, null).payload.profile.generatedSummary, text);
});

test("a language level is the generator's level number and a word: 5 — Native or Bilingual, and the three others on the same pattern", () => {
  assert.equal(legacyProficiency("Native"), "5 — Native or Bilingual");
  assert.deepEqual((["Basic", "Conversational", "Fluent", "Native"] as const).map(legacyProficiency), ["2 — Basic", "3 — Conversational", "4 — Fluent", "5 — Native or Bilingual"]);
  assert.equal(legacyProficiency(null), "");
});

test("club history is three parallel lists in the same order, one entry per filled row", () => {
  const link = buildGeneratorLink({ ...answers(), clubs: [{ name: "A", country: "X", years: "2020-2021" }, { name: "", country: "", years: "" }, { name: "B", country: "Y", years: "2021-2022" }, { name: "C", country: "Z", years: "2022-2023" }] }, null);
  assert.deepEqual(link.payload.clubHistory, { clubNames: ["A", "B", "C"], countries: ["X", "Y", "Z"], years: ["2020-2021", "2021-2022", "2022-2023"] }, "a blank row is dropped, so the lists stay aligned");
});

test("blank answers are empty strings and empty lists, never undefined or null", () => {
  const link = buildGeneratorLink(emptyCvAnswers(), null), { payload } = link;
  for (const value of Object.values(payload.personal)) assert.equal(value, "");
  assert.deepEqual(payload.contact, { email: "", phone: "" });
  assert.equal(payload.profile.generatedSummary, "");
  assert.deepEqual(payload.clubHistory, { clubNames: [], countries: [], years: [] }, "the form's one empty club row is not a club");
  assert.deepEqual(payload.languages, { names: [], proficiencies: "" });
  assert.deepEqual(payload.additional, { achievementTitle: "", achievements: [], references: [] });
  assert.equal(JSON.stringify(payload).includes("null"), false);
  assert.deepEqual(buildGeneratorLink({ ...answers(), position: "GK" }, null).payload.personal.secondaryPosition, "", "one position: no secondary");
  const many = buildGeneratorLink({ ...answers(), position: "ST, CAM, LW" }, null).payload.personal;
  assert.deepEqual([many.primaryPosition, many.secondaryPosition], ["ST", "CAM, LW"], "primary first, the rest secondary");
});

test("the photo is the GHL photo URL; none is an empty string and the no-photo flag", () => {
  const withPhoto = buildGeneratorLink(answers(), PHOTO), without = buildGeneratorLink(answers(), null), blank = buildGeneratorLink(answers(), "  ");
  assert.deepEqual([withPhoto.payload.personal.photo, withPhoto.photoMissing], [PHOTO, false]);
  assert.deepEqual([without.payload.personal.photo, without.photoMissing], ["", true]);
  assert.deepEqual([blank.payload.personal.photo, blank.photoMissing], ["", true], "blank text is no photo");
  assert.match(NO_GHL_PHOTO_NOTE, /^No GHL photo: use Open CV Generator for the form photo\.$/);
});

test("a link over 8,000 characters is too long; at 8,000 it is not", () => {
  const base = buildGeneratorLink({ ...answers(), aboutMe: "" }, PHOTO).url.length, pad = (extra: number) => buildGeneratorLink({ ...answers(), aboutMe: "a".repeat(extra) }, PHOTO);
  assert.equal(GENERATOR_LINK_MAX, 8000);
  assert.deepEqual([pad(GENERATOR_LINK_MAX - base).url.length, pad(GENERATOR_LINK_MAX - base).tooLong], [8000, false]);
  assert.deepEqual([pad(GENERATOR_LINK_MAX - base + 1).url.length, pad(GENERATOR_LINK_MAX - base + 1).tooLong], [8001, true]);
  assert.equal(buildGeneratorLink(answers(), PHOTO).tooLong, false);
  assert.match(LINK_TOO_LONG_NOTE, /Open CV Generator/);
});

test("a resubmission is a new link: new answers, new URL", () => {
  const first = buildGeneratorLink(answers(), PHOTO), second = buildGeneratorLink({ ...answers(), name: "Sam Resubmitted", achievements: ["Captain"] }, PHOTO);
  assert.notEqual(first.url, second.url);
  assert.equal(payloadOf(second.url).personal.fullName, "Sam Resubmitted");
  assert.deepEqual(payloadOf(second.url).additional.achievements, ["Captain"]);
  assert.equal(buildGeneratorLink(answers(), PHOTO).url, first.url, "the same answers give the same link");
});

/**
 * The generator's own `?cv=` loader, run as it is in the page: the functions from `deepClone` to `clamp` (the loader, `loadInitialData` and `normalizeData`) plus the defaults and
 * the achievement check they call, in a vm context with a fake `window.location.search`. The anchors are asserted, so a change to the page that moves them fails here, not silently.
 */
const GENERATOR_HTML = readFileSync(resolve("../shopify-theme/cv-generator/live-editor.patched.html"), "utf8");
const slice = (from: string, to: string) => {
  const start = GENERATOR_HTML.indexOf(from), end = GENERATOR_HTML.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `the generator page has ${JSON.stringify(from)} before ${JSON.stringify(to)}`);
  return GENERATOR_HTML.slice(start, end);
};
const LOADER = [
  "const STORAGE_KEY = 'x'; const portalLaunch = false; let initialLoadSource = 'default';",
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

test("the generator's own loader reads the link: name, positions, date of birth, clubs, languages with levels, achievements, references, About me as the summary, photo", () => {
  const editor = loadEditor(buildGeneratorLink(answers(), PHOTO).url);
  assert.equal(editor.name, "Sam Example");
  assert.equal(editor.position, "CM, CDM");
  assert.equal(editor.summary, ABOUT, "About me is the summary");
  assert.equal(editor.personal.dob, generatorDate("2008-03-14"), "14/03/2008, as the token path gives it");
  assert.deepEqual([editor.personal.pob, editor.personal.passport, editor.personal.currentClub, editor.personal.height, editor.personal.weight, editor.personal.foot], ["New Zealand", "New Zealand, Samoa", "Example City AFC", "180 cm", "72 kg", "Right"]);
  assert.deepEqual(editor.contact, { phone: "+64 21 000 0000", email: "sam@example.test" });
  assert.deepEqual(editor.clubs, [{ name: "Example FC", country: "New Zealand", years: "2023-2025" }, { name: "Sample United", country: "Australia", years: "2025-2026" }]);
  assert.deepEqual(editor.languages, [{ name: "English", level: 5 }, { name: "Samoan", level: 3 }], "the level number the generator draws");
  assert.equal(editor.achievementTitle, "Honours");
  assert.deepEqual(editor.achievements, ["Senior debut at 15", "League winner 2024"]);
  assert.deepEqual(editor.references, [{ name: "Coach Example", role: "Head coach", phone: "+64 21 000 0001", email: "coach@example.test" }]);
  assert.equal(editor.photo, PHOTO);
});

test("the loader gets the same level number the portal's token path gives for every language level, and no photo when there is none", () => {
  const rows = (["Basic", "Conversational", "Fluent"] as const).map((level, index) => ({ name: ["Basque", "Czech", "Danish"][index]!, level }));
  assert.deepEqual(loadEditor(buildGeneratorLink({ ...answers(), languages: rows }, null).url).languages, [{ name: "Basque", level: 2 }, { name: "Czech", level: 3 }, { name: "Danish", level: 4 }]);
  assert.deepEqual(loadEditor(buildGeneratorLink({ ...answers(), languages: [{ name: "English", level: "Native" }] }, null).url).languages, [{ name: "English", level: 5 }], "one language");
  assert.equal(loadEditor(buildGeneratorLink(answers(), null).url).photo, "");
});

test("the loader reads text that URLs and JSON make awkward: accents, quotes, ampersands, percent, plus, hash, slashes, emoji, new lines", () => {
  const awkward = "Zoë “O’Neil” & Sons 100% + #1 / 2 ⚽ \"quoted\"\\back";
  const editor = loadEditor(buildGeneratorLink({ ...answers(), name: awkward, aboutMe: `${ABOUT}\nSecond line & more.`, clubs: [{ name: awkward, country: "Côte d'Ivoire", years: "2020–2021" }], references: [{ name: awkward, role: "R&D", phone: "+1 (555) 000-0000", email: "a+b@example.test" }] }, PHOTO).url);
  assert.equal(editor.name, awkward);
  assert.equal(editor.summary, `${ABOUT}\nSecond line & more.`);
  assert.deepEqual(editor.clubs, [{ name: awkward, country: "Côte d'Ivoire", years: "2020–2021" }]);
  assert.deepEqual(editor.references, [{ name: awkward, role: "R&D", phone: "+1 (555) 000-0000", email: "a+b@example.test" }]);
});

test("blank optional answers load as blank, and a player with no extras still loads the rest", () => {
  const editor = loadEditor(buildGeneratorLink({ ...answers(), personal: { ...answers().personal, currentClub: "" }, achievementTitle: "", achievements: [], references: [] }, null).url);
  assert.equal(editor.personal.currentClub, "");
  assert.equal(editor.name, "Sam Example");
  assert.deepEqual(editor.achievements, [""], "the editor keeps one blank achievement row");
  assert.deepEqual(editor.references, [{ name: "", role: "", phone: "", email: "" }]);
});

test("a resubmission loads the new answers in the generator", () => {
  const editor = loadEditor(buildGeneratorLink({ ...answers(), name: "Sam Resubmitted", aboutMe: `${ABOUT} Updated.` }, PHOTO).url);
  assert.equal(editor.name, "Sam Resubmitted");
  assert.equal(editor.summary, `${ABOUT} Updated.`);
});

/* ---------- the photo on the GHL contact ---------- */

const FIELDS = [{ id: "f-img", fieldKey: "contact.cv_image_upload", name: "CV Image Upload", dataType: "FILE_UPLOAD" }, { id: "f-other", fieldKey: "contact.current_club", name: "Current Club", dataType: "TEXT" }];
const contactWith = (value: unknown) => ({ id: "c1", customFields: [{ id: "f-img", value }, { id: "f-other", value: "Example City AFC" }] });

test("the GHL photo is the first safe link of the CV Image Upload file field, whatever shape GHL gives the upload", () => {
  assert.equal(ghlPhotoUrl(contactWith({ "uuid-1": { url: PHOTO, meta: { originalname: "sam.png" } } }), FIELDS), PHOTO, "a file object keyed by id");
  assert.equal(ghlPhotoUrl(contactWith([{ url: "javascript:alert(1)" }, { url: PHOTO }]), FIELDS), PHOTO, "a list: the first safe link");
  assert.equal(ghlPhotoUrl(contactWith(PHOTO), FIELDS), PHOTO, "a bare URL");
  assert.equal(ghlPhotoUrl(contactWith({}), FIELDS), null, "an empty upload");
  assert.equal(ghlPhotoUrl(contactWith("not a url"), FIELDS), null);
  assert.equal(ghlPhotoUrl(contactWith({ a: { url: "javascript:alert(1)" } }), FIELDS), null, "an unsafe link is no photo");
  assert.equal(ghlPhotoUrl({ id: "c1", customFields: [] }, FIELDS), null, "no value");
  assert.equal(ghlPhotoUrl(contactWith({ a: { url: PHOTO } }), FIELDS.slice(1)), null, "the location has no such field");
});

/* ---------- who sees it, and when ---------- */

const NOW = "2026-12-19T10:00:00.000Z";
const COPY = (url: string) => JSON.stringify({ id: "c-x", custom: { "contact.cv_image_upload": { "uuid-1": { url, meta: { originalname: "sam.png" } } } } });

const USERS = {
  admin: { role: "admin" }, adminAllSettings: { role: "admin", isPlayerApprover: true, fundsReviewer: true, vatReviewer: true, fundsApprover: true },
  staffCreatives: { role: "staff", hubs: ["creatives"] }, staffAllHubs: { role: "staff", hubs: ["administration", "recruitment", "creatives", "highlight_editors"] },
  closer: { role: "closer", hubs: ["closers"] }, player: { role: "player", hubs: [] }, parent: { role: "parent", hubs: [] }, partner: { role: "partner", hubs: [] },
} as const;
const ADMINS: (keyof typeof USERS)[] = ["admin", "adminAllSettings"];

async function seed(database: D1Database) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('ann','Ann Example','ann@example.test','player','active',1,0,0)").run();
  const one = async (contact: string, status: string, portal: 0 | 1, submitted: CvAnswers | null, photo?: string) => {
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,created_at,updated_at) VALUES (?,?,?,'generated',?,?,?)").bind(contact, "ann", "Sam Example", status, NOW, NOW).run();
    await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,revision,submitted_answers,submitted_revision,submission_id,portal_flow,submitted_at,updated_at) VALUES (?,?,1,?,1,?,?,?,?)")
      .bind(contact, JSON.stringify(answers()), submitted ? JSON.stringify(submitted) : null, submitted ? `sub-${contact}` : null, portal, NOW, NOW).run();
    if (photo) await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,contact_json,contact_copied_at,added_by,created_at,updated_at) VALUES (?,?,?,?,'active','{}',?,?,'test',?,?)")
      .bind(contact, "Sam", "Example", "sam@example.test", COPY(photo), NOW, NOW, NOW).run();
  };
  await database.prepare("INSERT INTO ghl_fields(id,field_key,name,data_type,updated_at) VALUES ('f-img','contact.cv_image_upload','CV Image Upload','FILE_UPLOAD',?)").bind(NOW).run();
  for (const status of CV_STORED_STATUSES) await one(`p-${status}`, status, 1, answers(), PHOTO);
  await one("legacy", "for_review", 0, null, PHOTO);
  await one("no-answers", "for_review", 1, null);
  await one("no-photo", "for_review", 1, answers());
}
const reviewOf = async (database: D1Database, contact: string) => { const review = await readCvReview(database, contact); assert.ok(review, contact); return review as CvReview; };

test("the link is built for a portal CV in For Review or For Revision, for admins only, from the submitted answers and the GHL photo copy", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seed(database);
    // AC1 and AC2: the statuses are the ones the table gives the admin the generator in, which are For Review and For Revision.
    assert.deepEqual(CV_STORED_STATUSES.filter(status => cvActions("admin", status, "portal").includes("open_generator")), ["for_review", "revision_requested"]);
    for (const status of CV_STORED_STATUSES) {
      const link = await readGeneratorLink(database, USERS.admin, await reviewOf(database, `p-${status}`));
      assert.equal(link !== null, status === "for_review" || status === "revision_requested", `portal CV in ${status}`);
    }
    const link = await readGeneratorLink(database, USERS.admin, await reviewOf(database, "p-for_review"));
    assert.ok(link);
    assert.deepEqual([link.tooLong, link.photoMissing], [false, false]);
    const payload = payloadOf(link.url);
    assert.equal(payload.personal.fullName, "Sam Example");
    assert.equal(payload.personal.photo, PHOTO, "AC4: the photo URL on the GHL contact");
    assert.equal(payload.profile.generatedSummary, ABOUT);
    assert.equal(link.url, buildGeneratorLink(answers(), PHOTO).url);
    // AC4: no GHL contact copy means no photo, the note's flag, and an empty photo.
    const bare = await readGeneratorLink(database, USERS.admin, await reviewOf(database, "no-photo"));
    assert.ok(bare);
    assert.deepEqual([bare.photoMissing, payloadOf(bare.url).personal.photo], [true, ""]);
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
    assert.equal(after.url, buildGeneratorLink(next, PHOTO).url);
    // Nothing is stored for the link: no new column or table, the answers row is all there is.
    const columns = (await database.prepare("PRAGMA table_info(player_cv_answers)").all<{ name: string }>()).results.map(column => column.name);
    assert.ok(!columns.some(name => /link|url|cv_param/i.test(name)), "no link column");
    // A contact copy that cannot be read is no photo, not a failed page.
    await database.prepare("UPDATE player_contacts SET contact_json = 'not json' WHERE contact_id = 'p-for_review'").run();
    const broken = await readGeneratorLink(database, USERS.admin, await reviewOf(database, "p-for_review"));
    assert.ok(broken);
    assert.equal(broken.photoMissing, true);
  } finally { await proxy.dispose(); }
});

/* ---------- the page ---------- */

const renderPage = (node: ReactElement) => renderBare(h(AppRouterContext.Provider, { value: {} as never }, node));
const review = (status: CvStoredStatus): CvReview => ({ contactId: "c1", playerName: "Sam Example", source: "generated", status, hasFile: false, reviewUrl: null, updatedAt: NOW, fileName: null, approvedAt: null, history: [], portalFlow: true, answers: answers(), submissionId: "sub-1" });
const page = (status: CvStoredStatus, generatorLink: Parameters<typeof CvReviewDetail>[0]["generatorLink"]) => renderPage(h(CvReviewDetail, { review: review(status), now: Date.parse(NOW), generatorUrl: "https://generator.example.test/", generatorLink }));

test("CV Review shows Copy link and Open next to Open CV Generator, read-only, Open in a new tab; the token button is unchanged", () => {
  const link = buildGeneratorLink(answers(), PHOTO), view = { url: link.url, tooLong: link.tooLong, photoMissing: link.photoMissing };
  for (const status of ["for_review", "revision_requested"] as const) {
    const html = page(status, view), without = page(status, null);
    const token = html.indexOf("Open CV Generator"), copy = html.indexOf("Copy link"), open = html.indexOf(">Open<"), upload = html.indexOf("Upload the generated PDF");
    assert.ok(token > 0 && token < copy && copy < open && open < upload, `${status}: Open CV Generator, then Copy link and Open, then step 2`);
    assert.match(html, /<input readOnly="" [^>]*value="https:\/\/futxperform\.com\/pages\/admin-cv-generator-2026\?cv=/, "the link is shown read-only");
    assert.match(html, /<a class="ds-button-group__item"[^>]*href="https:\/\/futxperform\.com\/pages\/admin-cv-generator-2026\?cv=[^"]*"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>.*Open<\/a>/, "Open: a new tab, noopener noreferrer");
    assert.doesNotMatch(html, new RegExp(NO_GHL_PHOTO_NOTE), "a photo: no note");
    assert.doesNotMatch(html, new RegExp(LINK_TOO_LONG_NOTE.slice(0, 30)), "a short link: no warning");
    assert.match(without, /Open CV Generator<\/button>/);
    assert.doesNotMatch(without, /Copy link|cv-review__link|\?cv=/, `${status}: no link block with no link`);
    assert.ok(html.includes(without.slice(without.indexOf("Open CV Generator"), without.indexOf("Open CV Generator") + 200)), "the token button's markup is the same");
  }
});

test("no GHL photo shows the note; a link over 8,000 characters shows the warning; neither shows with a photo and a short link", () => {
  const link = buildGeneratorLink(answers(), null);
  const html = page("for_review", { url: link.url, tooLong: false, photoMissing: true });
  assert.match(html, /No GHL photo: use Open CV Generator for the form photo\./);
  const long = page("for_review", { url: link.url, tooLong: true, photoMissing: false });
  assert.match(long, /longer than 8,000 characters/); assert.match(long, /Use Open CV Generator instead/);
  assert.doesNotMatch(long, /No GHL photo/);
});

test("CV Review loads the link on the server for admins only, and passes it to the page as a prop", () => {
  const source = readFileSync(resolve("src/app/(app)/cv-review/[id]/page.tsx"), "utf8");
  assert.match(source, /const generatorLink = await readGeneratorLink\(await db\(\), user, review\);/);
  assert.match(source, /generatorLink=\{generatorLink\}/);
  assert.ok(source.indexOf('await staffPage("cv.review")') < source.indexOf("readGeneratorLink("), "the page check runs first");
  const server = readFileSync(resolve("src/server/cv-generator-link.ts"), "utf8");
  assert.match(server, /can\(user, "cv\.generatorLink"\)/);
  assert.doesNotMatch(server, /ghl\.ts|getPlayerContact|getLeadContact|fetch\(/, "D1 only: no live GHL read");
});
