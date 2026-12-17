import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { ABOUT_ME_COPY, CV_REQUIRED_MESSAGES, aboutMeCount, compactCvAnswers, cvDraftSchema, cvSubmitErrors, emptyCvAnswers, generatorDate, readCvAnswers, toGeneratorData } from "../src/lib/cv-answers";
import { buildCvPrefill } from "../src/lib/cv-prefill";
import type { CvAnswers } from "../src/lib/cv-answers";
import { GENERATOR_ORIGIN, createHandoff, generatorLaunchUrl } from "../src/lib/cv-generator-handoff";
import { videoUnlocked } from "../src/lib/video-gate";
import { sectionOf } from "../src/components/cv-answers-form";

/* Issue #164 (plan 0112): the pure rules of Create CV with us, the generator handoff and the Shopify theme module. */

/** Issue #365: About me must be 200 to 400 characters to send. */
const ABOUT = "Strong in the air. Left-footed centre back who wins the first ball, steps into midfield with the ball and organises the back line. Comfortable in a back three or four. Looking for regular senior minutes at semi pro level in Europe.";

const fullAnswers = (): CvAnswers => ({
  name: "Ann Lee", position: "CB", aboutMe: ABOUT,
  personal: { dob: "2008-03-14", pob: "Manila", passport: "Philippines", currentClub: "", height: "182 cm", weight: "76 kg", foot: "Right" },
  contact: { phone: "+63 900 000 0000", email: "ann@example.test" },
  clubs: [{ name: "FC One", country: "Philippines", years: "2022 to 2024" }], languages: [{ name: "English", level: "Native" }],
  achievementTitle: "", achievements: [], references: [], photoFileId: "0123456789abcdef0123456789abcdef.jpg",
});

test("the draft schema: anything blank is fine, nothing unknown, nothing over its limit, a real date or none, a photo id of the exact shape", () => {
  assert.equal(cvDraftSchema.safeParse(emptyCvAnswers()).success, true, "a blank form saves");
  assert.equal(cvDraftSchema.safeParse({ ...emptyCvAnswers(), clubs: [], languages: [] }).success, true, "empty lists save");
  assert.equal(cvDraftSchema.safeParse({ ...emptyCvAnswers(), contactId: "other" }).success, false, "nothing unknown");
  assert.equal(cvDraftSchema.safeParse({ ...emptyCvAnswers(), skills: ["x"] }).success, false, "no skills: the generator has no skills section");
  assert.equal(cvDraftSchema.safeParse({ ...emptyCvAnswers(), clubs: Array.from({ length: 11 }, () => ({ name: "", country: "", years: "" })) }).success, false, "up to 10 clubs");
  assert.equal(cvDraftSchema.safeParse({ ...emptyCvAnswers(), languages: Array.from({ length: 4 }, () => ({ name: "", level: null })) }).success, false, "up to 3 languages");
  assert.equal(cvDraftSchema.safeParse({ ...emptyCvAnswers(), achievements: ["a", "b", "c", "d"] }).success, false, "up to 3 achievements");
  assert.equal(cvDraftSchema.safeParse({ ...emptyCvAnswers(), references: Array.from({ length: 4 }, () => ({ name: "", role: "", phone: "", email: "" })) }).success, false, "up to 3 references");
  assert.equal(cvDraftSchema.safeParse({ ...emptyCvAnswers(), name: "x".repeat(121) }).success, false);
  assert.equal(cvDraftSchema.safeParse({ ...emptyCvAnswers(), personal: { ...emptyCvAnswers().personal, dob: "2008-02-30" } }).success, false, "not a real date");
  assert.equal(cvDraftSchema.safeParse({ ...emptyCvAnswers(), personal: { ...emptyCvAnswers().personal, foot: "Middle" } }).success, false);
  assert.equal(cvDraftSchema.safeParse({ ...emptyCvAnswers(), languages: [{ name: "English", level: 6 }] }).success, false);
  assert.equal(cvDraftSchema.safeParse({ ...emptyCvAnswers(), languages: [{ name: "English", level: "Expert" }] }).success, false);
  assert.equal(cvDraftSchema.safeParse({ ...emptyCvAnswers(), photoFileId: "../other/x.jpg" }).success, false);
  assert.equal(cvDraftSchema.safeParse(fullAnswers()).success, true);
  assert.deepEqual(readCvAnswers("not json"), emptyCvAnswers(), "an unreadable row starts blank");
});

test("issue #622: Send to team needs a height of 140 to 220 cm and a weight of 40 to 130 kg; a draft keeps anything; the sent copy is canonical", () => {
  const withBody = (height: string, weight: string) => ({ ...fullAnswers(), personal: { ...fullAnswers().personal, height, weight } });
  assert.deepEqual(cvSubmitErrors(withBody("", "")), { "personal.height": "Enter your height.", "personal.weight": "Enter your weight." }, "both are required");
  assert.deepEqual(cvSubmitErrors(withBody("139 cm", "131 kg")), { "personal.height": "Height must be from 140 to 220 cm. You entered 139.", "personal.weight": "Weight must be from 40 to 130 kg. You entered 131." });
  assert.deepEqual(cvSubmitErrors(withBody("221 cm", "39 kg")), { "personal.height": "Height must be from 140 to 220 cm. You entered 221.", "personal.weight": "Weight must be from 40 to 130 kg. You entered 39." });
  assert.deepEqual(cvSubmitErrors(withBody("tall", "heavy")), { "personal.height": "Enter your height as a number from 140 to 220 cm.", "personal.weight": "Enter your weight as a number from 40 to 130 kg." }, "a legacy draft needs a number");
  assert.deepEqual(cvSubmitErrors(withBody("140 cm", "40 kg")), {}); assert.deepEqual(cvSubmitErrors(withBody("220 cm", "130 kg")), {}, "both ends are in range");
  assert.equal(cvDraftSchema.safeParse(withBody("tall", "300 kg")).success, true, "a draft save allows incomplete or legacy values");
  const sent = compactCvAnswers(withBody("1.83 m", "168 lbs"));
  assert.deepEqual([sent.personal.height, sent.personal.weight], ["183 cm", "76 kg"], "older readable text is stored as the canonical form");
  assert.deepEqual([compactCvAnswers(withBody("183 cm", "76 kg")).personal.height, compactCvAnswers(withBody("183 cm", "76 kg")).personal.weight], ["183 cm", "76 kg"]);
  assert.ok(Object.keys(cvSubmitErrors(emptyCvAnswers())).includes("personal.weight"), "an empty form lacks the weight, in Personal details");
});

test("the submit rules: each required field has its message under its path; optional fields may stay blank; a part-filled row must be completed", () => {
  assert.deepEqual(cvSubmitErrors(fullAnswers()), {}, "current club, achievements and references are optional");
  const blank = cvSubmitErrors(emptyCvAnswers());
  for (const path of Object.keys(CV_REQUIRED_MESSAGES)) assert.ok(blank[path], `${path} is required`);
  assert.ok(blank.aboutMe, "About me is required (issue #365)");
  const rows = cvSubmitErrors({ ...fullAnswers(), clubs: [{ name: "FC One", country: "", years: "" }], languages: [{ name: "English", level: null }] });
  assert.deepEqual(Object.keys(rows).sort(), ["clubs.0.country", "clubs.0.years", "languages.0.level"]);
  assert.match(cvSubmitErrors({ ...fullAnswers(), contact: { phone: "1", email: "nope" } })["contact.email"], /valid email/);
  assert.equal(sectionOf("clubs.0.years"), "Club history"); assert.equal(sectionOf("photoFileId"), "Player identity"); assert.equal(sectionOf("contact.email"), "Personal details");
});

test("prefill from the GHL contact alone: name, email, phone and date of birth; a contact with no CV fields fills nothing else (issue #334: the one builder)", () => {
  const prefill = (contact: Record<string, unknown>) => buildCvPrefill({ record: null, contact: { id: "c1", ...contact }, fields: [] }).answers;
  const answers = prefill({ firstName: " Ann", lastName: "Lee ", email: "ann@example.test", phone: "+63 900", dateOfBirth: "2008-03-14T00:00:00.000Z" });
  assert.deepEqual([answers.name, answers.contact.email, answers.contact.phone, answers.personal.dob], ["Ann Lee", "ann@example.test", "+63 900", "2008-03-14"]);
  assert.equal(answers.position, ""); assert.equal(answers.photoFileId, null);
  assert.equal(prefill({ dateOfBirth: "not a date" }).personal.dob, "");
  assert.equal(prefill({ contactName: "Player Ann" }).name, "Player Ann", "the contact name when there are no first and last names");
  assert.equal(prefill({}).name, "", "never \"Unnamed player\"");
});

test("toGeneratorData: the generator's shape, always complete, dates as DD/MM/YYYY, blank optional fields stay blank, the blank summary and a missing level are listed", () => {
  const { data, aboutMe, missing } = toGeneratorData(compactCvAnswers(fullAnswers()));
  assert.equal(data.personal.dob, "14/03/2008"); assert.equal(generatorDate("bad"), "bad");
  assert.equal(data.summary, ""); assert.equal(data.photo, null); assert.equal(aboutMe, ABOUT);
  assert.equal(data.personal.currentClub, "", "a blank optional field stays blank: no sample default"); assert.equal(data.personal.weight, "76 kg");
  assert.deepEqual(data.achievements, []); assert.deepEqual(data.references, []);
  assert.deepEqual(missing, ["summary"], "only the summary, which the admin writes");
  const sparse = toGeneratorData({ ...emptyCvAnswers(), clubs: [], languages: [{ name: "English", level: null }] });
  assert.deepEqual(sparse.data.clubs, [{ name: "", country: "", years: "" }], "one blank row for an empty required list");
  assert.ok(sparse.missing.includes("languages.0.level") && sparse.missing.includes("clubs.0.name") && sparse.missing.includes("photo") && sparse.missing.includes("personal.dob"));
  assert.equal(sparse.data.languages[0].level, null, "level null is allowed in this payload");
  assert.deepEqual(Object.keys(data).sort(), ["achievementTitle", "achievements", "clubs", "contact", "languages", "name", "personal", "photo", "position", "references", "summary"]);
});

test("the handoff: the token goes to the generator tab once, after both the token and cv-ready are in, in either order; only cv-ready from that tab and futxperform.com counts", () => {
  for (const order of ["token first", "ready first"] as const) {
    const posted: { message: unknown; origin: string }[] = [], tab = { postMessage: (message: unknown, origin: string) => posted.push({ message, origin }) };
    const handoff = createHandoff(tab, "staging"), ready = { source: tab, origin: GENERATOR_ORIGIN, data: { type: "cv-ready" } };
    if (order === "token first") { assert.equal(handoff.setToken("t".repeat(43)), false); assert.equal(handoff.receive(ready), true); }
    else { assert.equal(handoff.receive(ready), false); assert.equal(handoff.setToken("t".repeat(43)), true); }
    assert.deepEqual(posted, [{ message: { type: "cv-token", token: "t".repeat(43), env: "staging" }, origin: "https://futxperform.com" }], order);
    handoff.receive(ready); handoff.setToken("x".repeat(43));
    assert.equal(posted.length, 1, `${order}: sent once`);
  }
  const posted: unknown[] = [], tab = { postMessage: (message: unknown) => posted.push(message) }, handoff = createHandoff(tab, "production");
  handoff.setToken("t".repeat(43));
  assert.equal(handoff.receive({ source: {}, origin: GENERATOR_ORIGIN, data: { type: "cv-ready" } }), false, "another window");
  assert.equal(handoff.receive({ source: tab, origin: "https://evil.test", data: { type: "cv-ready" } }), false, "another origin");
  assert.equal(handoff.receive({ source: tab, origin: GENERATOR_ORIGIN, data: { type: "other" } }), false);
  assert.deepEqual(posted, []);
  assert.equal(generatorLaunchUrl("https://futxperform.com/pages/admin-cv-generator-2026#x"), "https://futxperform.com/pages/admin-cv-generator-2026#portal-launch", "no token in the URL, only the marker");
});

test("the video gate (issue #182): footage upload opens alongside the CV form without waiting for an approved CV", () => {
  const none = { videoUrl: "", cvUrl: "" };
  assert.equal(videoUnlocked(none, null, null), "form");
  assert.equal(videoUnlocked(none, { status: "ready_for_player" }, null), "form");
  assert.equal(videoUnlocked(none, { status: "approved" }, null), "form");
  assert.equal(videoUnlocked({ videoUrl: "", cvUrl: "https://example.test/cv.pdf" }, null, null), "form");
  assert.equal(videoUnlocked({ videoUrl: "https://example.test/v.mp4", cvUrl: "" }, null, null), "complete", "a GHL video link, as today");
  assert.equal(videoUnlocked(none, null, { id: "v1" }), "video", "a started video is never blocked");
});

type Launch = {
  HASH: string; PORTALS: Record<string, string>; MESSAGES: Record<string, string>;
  isLaunch: (win: unknown) => boolean; blankData: (defaults: unknown) => Record<string, unknown>; buildEditorData: (defaults: unknown, payload: unknown) => Record<string, unknown> & { personal: Record<string, string>; languages: { level: number | null }[] };
  missingPaths: (data: unknown) => string[]; selectorOf: (path: string) => string; start: (hooks: unknown) => void;
};
const launch = createRequire(import.meta.url)("../../shopify-theme/cv-generator/portal-launch.js") as Launch;

test("Shopify module: portal mode only with #portal-launch and an opener; data from the payload alone (no sample defaults); a missing level stays null; the blank summary is listed", () => {
  assert.equal(launch.isLaunch({ location: { hash: "" }, opener: {} }), false, "no hash: the page behaves as today");
  assert.equal(launch.isLaunch({ location: { hash: "#portal-launch" }, opener: null }), false, "no opener");
  assert.equal(launch.isLaunch({ location: { hash: "#portal-launch" }, opener: {} }), true);
  const defaults = { name: "PLAYER NAME", summary: "Enter the AI-optimized professional player profile.", brand: { website: "futxperform.com", email: "support@futxperform.com" }, languages: [{ name: "English", level: 5 }] };
  const blank = launch.blankData(defaults);
  assert.equal(blank.name, ""); assert.deepEqual(blank.languages, []); assert.equal(blank.photoZoom, 1);
  // Issue #365: the generator still takes 1 to 5; each name goes as one number.
  const named = launch.buildEditorData(defaults, toGeneratorData({ ...fullAnswers(), languages: [{ name: "English", level: "Native" }, { name: "Spanish", level: "Basic" }, { name: "French", level: "Conversational" }] }));
  assert.deepEqual(named.languages.map(language => language.level), [5, 2, 3]);
  const { data } = toGeneratorData({ ...fullAnswers(), languages: [{ name: "Tagalog", level: null }] });
  const editor = launch.buildEditorData(defaults, { data });
  assert.equal(editor.summary, "", "no sample summary"); assert.equal(editor.name, "Ann Lee"); assert.equal(editor.personal.dob, "14/03/2008");
  assert.equal(editor.personal.currentClub, "Free Agent", "a blank current club shows Free Agent");
  assert.equal(editor.personal.weight, "76 kg");
  assert.equal(editor.languages[0].level, null);
  const missing = launch.missingPaths({ ...editor, photo: "data:image/jpeg;base64,x" });
  assert.deepEqual(missing, ["summary", "languages.0.level"]);
  assert.equal(launch.selectorOf("languages.0.level"), '[data-language-field="level"][data-index="0"]');
  assert.equal(launch.selectorOf("personal.dob"), '[data-bind="personal.dob"]');
  assert.deepEqual(Object.keys(launch.PORTALS).sort(), ["production", "staging"]);
});

test("Shopify module: start posts cv-ready to the portal origins only, ignores a token from another window or origin, and clears the editor with the timeout message when nothing comes", async () => {
  const posted: string[] = [], listeners: ((event: unknown) => void)[] = [], timers: (() => void)[] = [], fetched: string[] = [];
  const opener = { postMessage: (_message: unknown, origin: string) => posted.push(origin) };
  const element = { setAttribute: () => undefined, style: {} as Record<string, string>, textContent: "", appendChild: () => undefined };
  const root = { insertBefore: () => undefined, firstChild: null, querySelectorAll: () => [], querySelector: () => null, addEventListener: () => undefined };
  const win = {
    opener, location: { hash: "#portal-launch" }, console: { warn: () => undefined }, document: { createElement: () => element },
    addEventListener: (_type: string, listener: (event: unknown) => void) => listeners.push(listener), removeEventListener: () => undefined,
    setTimeout: (run: () => void) => { timers.push(run); return 1; }, clearTimeout: () => undefined, fetch: (url: string) => { fetched.push(url); return Promise.reject(new Error("off")); },
  };
  const set: unknown[] = [];
  launch.start({ win, root, defaults: {}, setData: (data: unknown) => set.push(data), getData: () => set.at(-1) });
  assert.deepEqual(posted.sort(), Object.values(launch.PORTALS).sort(), "cv-ready goes only to the known portal origins");
  assert.equal(set.length, 1, "the editor is cleared first, so no earlier draft shows");
  listeners[0]({ source: {}, origin: launch.PORTALS.staging, data: { type: "cv-token", token: "t", env: "staging" } });
  listeners[0]({ source: opener, origin: "https://evil.test", data: { type: "cv-token", token: "t", env: "staging" } });
  listeners[0]({ source: opener, origin: launch.PORTALS.production, data: { type: "cv-token", token: "t", env: "staging" } });
  assert.deepEqual(fetched, [], "no token accepted from another window or origin");
  timers[0]();
  assert.equal(element.textContent, launch.MESSAGES.timeout);
  assert.equal(set.length, 2, "cleared again");
});

test("Shopify patch: the original editor script is kept for rollback, and every change in the patched copy sits behind portalLaunch", () => {
  const original = readFileSync(resolve("../shopify-theme/cv-generator/live-editor.original.html"), "utf8");
  const patched = readFileSync(resolve("../shopify-theme/cv-generator/live-editor.patched.html"), "utf8");
  const module = readFileSync(resolve("../shopify-theme/cv-generator/portal-launch.js"), "utf8");
  assert.ok(patched.startsWith(`<script>\n${module}</script>\n`), "the module first, as it is in the repo");
  const editor = patched.slice(`<script>\n${module}</script>\n`.length);
  const before = original.split("\n"), after = editor.split("\n");
  const added = after.filter(line => !before.includes(line));
  assert.ok(added.length > 0 && added.length < 40, "a small patch");
  for (const line of ["localStorage.setItem(STORAGE_KEY, JSON.stringify(data));", "const workflowPayload = readWorkflowPayloadFromUrl();", " const stored = localStorage.getItem(STORAGE_KEY);"]) assert.ok(editor.includes(line), `unchanged: ${line.trim()}`);
  assert.ok(editor.includes(" if (!portalLaunch) localStorage.removeItem(STORAGE_KEY);"));
  assert.ok(editor.includes(" if (portalLaunch) { saveStatus.textContent = 'Portal mode: not saved in this browser'; return; }"));
  assert.deepEqual(before.filter(line => !after.includes(line)).map(line => line.trim()), ["localStorage.removeItem(STORAGE_KEY);"]);
});

test("issue #365: language levels by name; an old 1 to 5 is read as its name (1 and 2 Basic, 3 Conversational, 4 Fluent, 5 Native) and the stored text is left as it is", () => {
  const stored = JSON.stringify({ ...fullAnswers(), languages: [1, 2, 3, 4, 5].map(level => ({ name: `L${level}`, level })).slice(0, 3) });
  assert.deepEqual(readCvAnswers(stored).languages.map(language => language.level), ["Basic", "Basic", "Conversational"]);
  const rest = JSON.stringify({ ...fullAnswers(), languages: [{ name: "A", level: 4 }, { name: "B", level: 5 }, { name: "C", level: null }] });
  assert.deepEqual(readCvAnswers(rest).languages.map(language => language.level), ["Fluent", "Native", null]);
  assert.equal(JSON.parse(stored).languages[0].level, 1, "reading never rewrites the stored row");
  assert.deepEqual(toGeneratorData(readCvAnswers(rest)).data.languages.map(language => language.level), [4, 5, null], "the Shopify generator gets its 1 to 5");
});

test("issue #365: About me is required, 200 to 400 characters after trimming, on Send to team only; a draft keeps a longer answer unchanged", () => {
  const sized = (length: number) => ({ ...fullAnswers(), aboutMe: "x".repeat(length) });
  assert.match(cvSubmitErrors(sized(199)).aboutMe, /at least 200 characters\. You have 199\./);
  assert.equal(cvSubmitErrors(sized(200)).aboutMe, undefined);
  assert.equal(cvSubmitErrors(sized(400)).aboutMe, undefined);
  assert.match(cvSubmitErrors(sized(401)).aboutMe, /Keep this to 400 characters\. You have 401\./);
  assert.match(cvSubmitErrors({ ...fullAnswers(), aboutMe: `   ${"x".repeat(199)}   ` }).aboutMe, /You have 199/, "counted after trimming");
  assert.equal(cvSubmitErrors({ ...fullAnswers(), aboutMe: "" }).aboutMe, "Write a few lines about you as a player.");
  // An older answer over 400 characters loads unchanged, autosave still takes it, and Send to team asks for it shorter.
  const long = "y".repeat(1200), loaded = readCvAnswers(JSON.stringify({ ...fullAnswers(), aboutMe: long }));
  assert.equal(loaded.aboutMe, long);
  assert.equal(cvDraftSchema.safeParse({ ...fullAnswers(), aboutMe: "z".repeat(3000) }).success, true, "autosave takes up to the stored limit");
  assert.equal(cvDraftSchema.safeParse({ ...fullAnswers(), aboutMe: "z".repeat(3001) }).success, false);
  assert.match(cvSubmitErrors(loaded).aboutMe, /You have 1200/);
  assert.equal(sectionOf("aboutMe"), "About me", "Send to team opens the About me section");
  assert.equal(aboutMeCount("  abc "), "3 / 400");
  assert.deepEqual(ABOUT_ME_COPY, {
    prompt: "How you play, your main strength, and the level you're aiming for.",
    hint: "Keep it about football. No family background or how you started playing.",
    placeholder: "Box to box midfielder who wins the ball back and plays forward quickly. Strong in duels and comfortable on both feet. Looking for regular men's minutes at semi pro level in Europe.",
  });
});
