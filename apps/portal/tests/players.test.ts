import assert from "node:assert/strict";
import test from "node:test";
import { facetsOf, mapPlayer, matchFieldDefs, planFromGhl, playerList, safeUrl, toList } from "../src/lib/players";

const fields = [
  { id: "ps", name: "Program Status", fieldKey: "contact.program_status" },
  { id: "pc", name: "Passport Countries", fieldKey: "contact.passport_countries" },
  { id: "pp", name: "Primary Position", fieldKey: "contact.primary_position" },
  { id: "sp", name: "Secondary Position", fieldKey: "contact.secondary_position" },
  { id: "cv", name: "Approved CV Link", fieldKey: "contact.approved_cv_link" },
  { id: "cv2", name: "CV Link", fieldKey: "contact.cv_link" },
  { id: "vd", name: "Video Highlight", fieldKey: "contact.video_highlight" },
  { id: "tm", name: "Transfermarkt Link", fieldKey: "contact.transfermarkt_link" },
  { id: "pa", name: "Partner Access", fieldKey: "contact.partner_access" },
  { id: "x", name: "Unrelated", fieldKey: "contact.unrelated" },
];
const defs = matchFieldDefs(fields);

test("fields match by label with the best alias first", () => {
  assert.equal(defs.programStatus[0].id, "ps");
  assert.equal(defs.passportCountry[0].id, "pc");
  assert.deepEqual(defs.cvUrl.map(f => f.id), ["cv", "cv2"]);
  assert.equal(matchFieldDefs([{ id: "q", name: "Additional Info > Transfermarkt Link" }]).tmUrl[0].id, "q");
});

test("the GHL rule (plan 0083: it only proposes the status of a player an import adds) uses Program Status and tags", () => {
  assert.equal(playerList(["pro_pathway"], "Pause"), "paused");
  assert.equal(playerList(["program_completed"], ""), "completed");
  assert.equal(playerList(["pro_pathway"], ""), "onboarding");
  assert.equal(playerList(["pro_pathway", "shortlist_completed"], ""), "active");
  assert.equal(playerList(["pro_pathway"], "Extended"), null);
  assert.equal(playerList([], ""), null);
});

test("facets: distinct values across players, most common first, then by name", () => {
  const facets = facetsOf([{ passportCountry: ["Italian", "USA"], partners: ["Club B"], preferredCountries: ["Spain"] }, { passportCountry: ["USA"], partners: ["Club A", "Club B"], preferredCountries: [] }]);
  assert.deepEqual(facets, { countries: ["USA", "Italian"], partners: ["Club B", "Club A"], preferred: ["Spain"] });
});


test("contacts map to rows; only http(s) links are kept", () => {
  const player = mapPlayer({ id: "1", contactName: "andrea magaton", customFields: [
    { id: "pc", value: ["Italian"] }, { id: "pp", value: "CDM (6)" }, { id: "sp", value: "LB (5), CDM (6)" },
    { id: "cv", value: "https://example.test/cv" }, { id: "vd", value: "javascript:alert(1)" }, { id: "pa", value: "Club A; Club B" },
  ] }, defs);
  assert.equal(player.name, "Andrea Magaton"); assert.equal(player.passportRegion, "EU"); assert.deepEqual(player.passportCountry, ["Italian"]);
  assert.deepEqual(player.positions, ["CDM", "LB"]); assert.deepEqual(player.partners, ["Club A", "Club B"]);
  assert.equal(player.cvUrl, "https://example.test/cv"); assert.equal(player.videoUrl, ""); assert.equal(player.tmUrl, "");
  assert.equal(mapPlayer({ id: "2", firstName: "A", lastName: "B" }, defs).name, "A B");
  assert.equal(mapPlayer({ id: "3", contactName: "Jean-Luc O'neil McDonald" }, defs).name, "Jean-Luc O'neil McDonald", "mixed-case names are kept");
  assert.equal(mapPlayer({ id: "4", customFields: [{ id: "pc", value: "South Africa" }] }, defs).passportRegion, "Non-EU");
  assert.equal(mapPlayer({ id: "5", customFields: [{ id: "pc", value: "Italian, USA" }] }, defs).passportRegion, "EU");
  assert.equal(mapPlayer({ id: "6" }, defs).passportRegion, "");
  assert.equal(safeUrl("ftp://x"), ""); assert.deepEqual(toList(""), []);
});

test("issue #542 (QA F2): the list's CV, video and Transfermarkt links are picked by host from the text as typed", () => {
  const links = (cv: string, video: string, tm: string) => {
    const player = mapPlayer({ id: "1", contactName: "Ann One", customFields: [{ id: "cv", value: cv }, { id: "vd", value: video }, { id: "tm", value: tm }] }, defs);
    return [player.cvUrl, player.videoUrl, player.tmUrl];
  };
  assert.deepEqual(links("x", "x", "Club site qafc.com then www.transfermarkt.com/p"), ["", "", "https://www.transfermarkt.com/p"], "TM prefers a Transfermarkt host");
  assert.deepEqual(links("", "", "Club site qafc.com"), ["", "", ""], "no Transfermarkt link: none, never another site");
  assert.deepEqual(links("", "", "https://qafc.com/p"), ["", "", ""], "a whole-value link to another site is not a TM link either");
  assert.deepEqual(links("", "", "Link:www.transfermarkt.co.uk/p"), ["", "", "https://www.transfermarkt.co.uk/p"]);
  assert.deepEqual(links("", "", "transfermarkt.evil.com/p"), ["", "", ""], "a look-alike is not Transfermarkt");
  assert.deepEqual(links("", "Club qafc.com/news, Half 1 youtu.be/a", ""), ["", "https://youtu.be/a", ""], "video prefers YouTube");
  assert.deepEqual(links("", "qafc.com/x and vimeo.com/9", ""), ["", "https://vimeo.com/9", ""], "and Vimeo");
  assert.deepEqual(links("", "Video:https://qafc.com/v", ""), ["", "https://qafc.com/v", ""], "no preferred host: the first link");
  assert.deepEqual(links("youtu.be/abc ; www.veo.co/x", "", ""), ["https://youtu.be/abc", "", ""], "CV: no document link, the first link");
  assert.deepEqual(links("youtu.be/abc ; drive.google.com/file/d/1", "", ""), ["https://drive.google.com/file/d/1", "", ""], "CV prefers Google Drive");
  assert.deepEqual(links("see qafc.com and https://files.example.test/cv.pdf", "", ""), ["https://files.example.test/cv.pdf", "", ""], "or a document file");
});

test("issue #542 (QA G1, G2): a value that starts with a link is not read as one URL; the TM filter follows the picked link", () => {
  const player = (cv: string, video: string, tm: string) => mapPlayer({ id: "1", contactName: "Ann One", customFields: [{ id: "cv", value: cv }, { id: "vd", value: video }, { id: "tm", value: tm }] }, defs);
  const withTm = player("", "https://qafc.com/v then youtu.be/a", "https://www.transfermarkt.com/p club qafc.com");
  assert.equal(withTm.tmUrl, "https://www.transfermarkt.com/p", "words after the first link are not part of it");
  assert.equal(withTm.videoUrl, "https://youtu.be/a", "the YouTube link after a club link");
  const later = player("", "https://youtu.be/b club site", "https://qafc.com/ then www.transfermarkt.com/p");
  assert.equal(later.tmUrl, "https://www.transfermarkt.com/p", "a Transfermarkt link after another site's link");
  assert.equal(later.videoUrl, "https://youtu.be/b");
  const none = player("", "", "https://qafc.com/ club site");
  assert.equal(none.tmUrl, "");
  assert.deepEqual([matchesAdvanced(later, { tm: true }), matchesAdvanced(later, { tm: false }), matchesAdvanced(none, { tm: true }), matchesAdvanced(none, { tm: false })], [true, false, false, true], "tm=1 and tm=0");
  assert.equal(player("", "", "https://qafc.com,https://www.transfermarkt.de/p").tmUrl, "https://www.transfermarkt.de/p", "G2: links joined by a comma are apart");
});

import { ageFrom, isFreeAgent, hasAdvanced, matchesAdvanced } from "../src/lib/players";
import type { Player } from "../src/lib/players";

const base: Player = { paymentPlan: "", id: "1", name: "A", window: "Single", passportRegion: "EU", passportCountry: ["Italian", "USA"], positions: ["CB", "LB"], partners: ["Club A"], cvUrl: "", videoUrl: "", tmUrl: "https://t.test", age: 20, preferredCountries: ["Spain", "Germany"], club: "" };

test("age is whole years and ignores bad dates", () => {
  const now = new Date("2026-10-21T00:00:00Z");
  assert.equal(ageFrom("2006-10-21", now), 20); assert.equal(ageFrom("2006-10-22", now), 19); assert.equal(ageFrom("2006-10-21T12:00:00.000Z", now), 20);
  assert.equal(ageFrom(Date.UTC(2006, 9, 21), now), 20, "epoch milliseconds"); assert.equal(ageFrom(Date.UTC(2006, 9, 22), now), 19);
  assert.equal(ageFrom("", now), null); assert.equal(ageFrom(null, now), null); assert.equal(ageFrom("nope", now), null); assert.equal(ageFrom("2030-01-01", now), null);
});

test("advanced filters: each group, any-match lists, and nothing set matches all", () => {
  assert.equal(hasAdvanced({}), false); assert.equal(matchesAdvanced(base, {}), true);
  assert.equal(matchesAdvanced(base, { countries: ["italy", "France"] }), false, "Italy is not Italian");
  assert.equal(matchesAdvanced(base, { countries: ["Italian"] }), true); assert.equal(matchesAdvanced(base, { countries: ["usa", "x"] }), true);
  assert.equal(matchesAdvanced(base, { partners: ["club a"] }), true); assert.equal(matchesAdvanced(base, { partners: ["Club"] }), false, "partners match exactly");
  assert.equal(matchesAdvanced(base, { preferred: ["spain"] }), true); assert.equal(matchesAdvanced(base, { positions: ["GK", "LB"] }), true); assert.equal(matchesAdvanced(base, { positions: ["GK"] }), false);
  assert.equal(matchesAdvanced(base, { ageMin: 18, ageMax: 23 }), true); assert.equal(matchesAdvanced(base, { ageMin: 21 }), false); assert.equal(matchesAdvanced({ ...base, age: null }, { ageMin: 18 }), false);
  assert.equal(matchesAdvanced(base, { tm: true }), true); assert.equal(matchesAdvanced(base, { tm: false }), false);
  assert.equal(matchesAdvanced(base, { club: "free_agent" }), true); assert.equal(matchesAdvanced(base, { club: "signed" }), false); assert.equal(matchesAdvanced({ ...base, club: "FC" }, { club: "signed" }), true);
  assert.equal(matchesAdvanced(base, { status: "EU" }), true); assert.equal(matchesAdvanced(base, { status: "Non-EU" }), false);
  assert.equal(matchesAdvanced(base, { status: "EU", positions: ["GK"] }), false, "all groups must match");
});

test("club text: blanks and placeholders are free agents", () => {
  for (const text of ["", " ", "N/A", "n/a", "Free Agent", "free agent", "No club", "No one", "None", "Currently unattached", "-"]) assert.equal(isFreeAgent(text), true, text);
  for (const text of ["RIASA", "FC Porto", "Newcastle Jets U21", "Nova Scotia FC"]) assert.equal(isFreeAgent(text), false, text);
});

// The query string of the Players page and API (it replaced the filters modal and its draft, issue #153) is covered in player-query.test.ts.

import { profileText } from "../src/lib/players";
test("profile text lists name, CV, video and TM, with n/a for missing links", () => {
  assert.equal(profileText({ name: "Andrea Magaton", cvUrl: "https://drive.test/cv", videoUrl: "https://youtu.be/x", tmUrl: "" }),
    "Andrea Magaton\n- CV - https://drive.test/cv\n- Video - https://youtu.be/x\n- TM - n/a");
  assert.equal(profileText({ name: "B", cvUrl: "", videoUrl: "", tmUrl: "" }), "B\n- CV - n/a\n- Video - n/a\n- TM - n/a");
});

test("planFromGhl reads the list or text form in any case; both options give split; anything else is empty (plan 0071)", () => {
  assert.equal(planFromGhl("Full"), "full"); assert.equal(planFromGhl("split"), "split"); assert.equal(planFromGhl(["FULL"]), "full"); assert.equal(planFromGhl(["Split"]), "split");
  assert.equal(planFromGhl(["Full", "Split"]), "split"); assert.equal(planFromGhl("Full, Split"), "split");
  for (const value of ["", [], null, undefined, "Custom", "Paid in Full", ["Monthly"], 3]) assert.equal(planFromGhl(value), "", String(value));
});

test("mapPlayer reads the Payment Plan field; a contact without it has no plan (plan 0071)", () => {
  const defs = matchFieldDefs([{ id: "ps", name: "Program Status" }, { id: "plan", name: "Payment Plan", fieldKey: "contact.payment_plan" }, { id: "other", name: "FXP Payment Type" }, { id: "status", name: "Payment Status" }]);
  assert.deepEqual(defs.paymentPlan.map(field => field.id), ["plan"], "only the Payment Plan field matches");
  assert.equal(mapPlayer({ id: "a", customFields: [{ id: "plan", value: ["Split"] }] }, defs).paymentPlan, "split");
  assert.equal(mapPlayer({ id: "a", customFields: [{ id: "status", value: "Paid in Full" }] }, defs).paymentPlan, "");
  assert.equal(mapPlayer({ id: "a" }, defs).paymentPlan, "");
});
