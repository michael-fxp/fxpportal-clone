import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EagerPlayerDetailView as PlayerDetailView } from "./player-detail-eager-parts";
import { INTAKE_MAP, intakeSections, unresolvedIntake } from "../src/lib/intake-fields";
import type { IntakeCollection } from "../src/lib/intake-fields";
import type { PlayerDetail } from "../src/lib/player-detail";
import type { GhlContact, GhlField } from "../src/lib/players";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { getOwnPlayerDetail, getPlayerDetail } from "../src/server/player-detail";
import { openPortalDb } from "./portal-db";

/* Plan 0086: the football intake field map on Player Detail, its resolution and values, the Intake tab, and the player-audience filter on the server. */
Object.assign(globalThis, { React });

// A slice of the location's field list (docs/prd/0084 field list), with the confirmed ids where the repo has them.
const FIELDS: GhlField[] = [
  { id: "rLlV5qRoMkRVYgch85zQ", name: "Instagram Handle", fieldKey: "contact.instagram_handle", dataType: "TEXT" },
  { id: "QP5lJfuYXgq35z3dVK4a", name: "Passport Countries", fieldKey: "contact.passport_countries", dataType: "TEXT" },
  { id: "45b5SrT1woOeZdNCA7Tv", name: "Career Investment Band", fieldKey: "contact.career_investment_band", dataType: "SINGLE_OPTIONS" },
  { id: "KaYXhdzOrAGvX6SZ7y6X", name: "Closer Brief", fieldKey: "contact.closer_brief", dataType: "TEXT" },
  { id: "crqGQEDZEh0m2jVRzJ14", name: "Assigned Closer", fieldKey: "contact.assigned_closer", dataType: "TEXT" },
  { id: "pp", name: "Primary Position", fieldKey: "contact.primary_position", dataType: "MULTIPLE_OPTIONS" },
  { id: "pass", name: "Passport", fieldKey: "contact.passport", dataType: "TEXT" },
  { id: "held", name: "Passports Held", fieldKey: "contact.passports_held", dataType: "TEXT" },
  { id: "tm", name: "Transfermarkt Link", fieldKey: "contact.transfermarkt_link", dataType: "TEXT" },
  { id: "ced", name: "Contract Expiry Date", fieldKey: "contact.contract_expiry_date", dataType: "DATE" },
  { id: "cvimg", name: "CV Image Upload", fieldKey: "contact.cv_image_upload", dataType: "FILE_UPLOAD" },
  { id: "style", name: "Playing Style", fieldKey: "contact.how_would_you_describe_your_playing_style", dataType: "TEXT" },
  { id: "fund", name: "Pathway Investment", fieldKey: "contact.application_funding", dataType: "SINGLE_OPTIONS" },
  { id: "cp", name: "Countries Preferred", fieldKey: "contact.countries_preferred", dataType: "LARGE_TEXT" },
  { id: "cpref", name: "Country Preferences", fieldKey: "contact.country_preferences", dataType: "MULTIPLE_OPTIONS" },
];
const SECRET = { brief: "Hot lead, push the premium package", closer: "Closer Carla", band: "3,500 or more" };
const CONTACT: GhlContact & Record<string, unknown> = {
  id: "c1", firstName: "Ann", lastName: "Able", email: "ann@example.test", phone: "+15550001111", dateOfBirth: "2001-03-04", country: "PH", type: "customer",
  customFields: [
    { id: "rLlV5qRoMkRVYgch85zQ", value: "@ann" }, { id: "QP5lJfuYXgq35z3dVK4a", value: ["Philippines", "Spain"] }, { id: "45b5SrT1woOeZdNCA7Tv", value: SECRET.band },
    { id: "KaYXhdzOrAGvX6SZ7y6X", value: SECRET.brief }, { id: "crqGQEDZEh0m2jVRzJ14", value: SECRET.closer }, { id: "pp", value: ["ST"] }, { id: "pass", value: "Philippines" },
    { id: "held", value: "Philippines, Spain" }, { id: "tm", value: "https://www.transfermarkt.com/ann" }, { id: "ced", value: 1782864000000 },
    { id: "cvimg", value: { "u-1": { meta: { originalname: "ann-cv.png" }, url: "https://files.example.test/ann-cv.png" } } },
    { id: "style", value: "Box-to-box" }, { id: "fund", value: "Family" }, { id: "cp", value: "Spain" }, { id: "cpref", value: ["Portugal"] },
  ],
};
const value = (collections: IntakeCollection[], key: string, label: string) => collections.find(c => c.key === key)?.sections.flatMap(s => s.rows).find(r => r.label === label)?.value;

test("the map: 49, 29 and 12 fields in the field map's groups and order", () => {
  const counts = INTAKE_MAP.map(collection => collection.groups.reduce((sum, group) => sum + group.fields.length, 0));
  assert.deepEqual(counts, [49, 29, 12]);
  assert.deepEqual(INTAKE_MAP.map(collection => collection.title), ["Application form", "CV + highlights", "Shortlist"]);
  assert.deepEqual(INTAKE_MAP[0].groups.map(group => group.title), ["Identity and contact", "Player profile and motivation", "WhatsApp and commitments", "Mobility and timing", "Investment and funding", "Sales handoff", "Attribution and technical context"]);
  assert.deepEqual(INTAKE_MAP[1].groups.map(group => group.title), ["Identity and eligibility", "Player profile", "Playing evaluation", "Evidence and background"]);
  assert.deepEqual(INTAKE_MAP[2].groups.map(group => group.title), ["Contact", "Current football situation", "Mobility and fit"]);
  assert.ok(!JSON.stringify(INTAKE_MAP).includes("Referral"), "issue #795: the old typed referral name is not in the map, so no page or edit form reads it");
  assert.deepEqual(INTAKE_MAP[2].groups[0].fields.map(field => field.label), ["First Name", "Last Name", "Email", "Phone"]);
});

test("values: ids first, names next (also by field key), lists joined, dates formatted, links and files as links, shared keys in every collection", () => {
  const all = intakeSections(CONTACT, FIELDS, "admin");
  assert.deepEqual(value(all, "application", "Passport Countries"), { text: "Philippines, Spain" });
  assert.deepEqual(value(all, "application", "Career Investment Band"), { text: SECRET.band });
  assert.deepEqual(value(all, "application", "Application Funding"), { text: "Family" }, "matched by field key when the name differs");
  assert.deepEqual(value(all, "cv", "Primary Position"), { text: "ST" });
  assert.deepEqual(value(all, "cv", "Passport"), { text: "Philippines" }, "exact name beats the longer Passport Countries");
  assert.deepEqual(value(all, "shortlist", "Passports Held"), { text: "Philippines, Spain" });
  assert.deepEqual(value(all, "cv", "How would you describe your playing style?"), { text: "Box-to-box" });
  assert.deepEqual(value(all, "cv", "Date of birth"), { text: "Mar 04, 2001" });
  assert.deepEqual(value(all, "shortlist", "Contract Expiry Date"), { text: "Jul 01, 2026" });
  assert.deepEqual(value(all, "shortlist", "Transfermarkt Link"), { text: "https://www.transfermarkt.com/ann" }, "issue #542: a link field is its text; LinkText finds the links in it");
  assert.deepEqual(value(all, "cv", "CV Image Upload"), { text: "ann-cv.png", href: "https://files.example.test/ann-cv.png" });
  assert.deepEqual(value(all, "shortlist", "Preferred Countries"), { text: "Spain, Portugal" }, "both GHL fields merged, as on Player Detail");
  for (const key of ["application", "cv", "shortlist"]) assert.deepEqual(value(all, key, "Email"), { text: "ann@example.test" });
  assert.deepEqual(value(all, "cv", "Country"), { text: "PH" });
  assert.equal(value(all, "cv", "Media Link"), null, "no such GHL field: Not recorded");
  assert.equal(value(all, "application", "Transfer Timeline"), null, "empty: Not recorded");
});

test("an unknown contact shows every field as Not recorded; unsafe links are not links", () => {
  const empty = intakeSections({ id: "x" }, FIELDS, "admin");
  assert.ok(empty.flatMap(c => c.sections.flatMap(s => s.rows)).every(row => row.value === null));
  const bad = intakeSections({ id: "x", customFields: [{ id: "tm", value: "javascript:alert(1)" }] }, FIELDS, "admin");
  assert.deepEqual(value(bad, "shortlist", "Transfermarkt Link"), { text: "javascript:alert(1)" });
  assert.ok(unresolvedIntake(FIELDS).includes("Media Link"));
  assert.ok(!unresolvedIntake(FIELDS).includes("Passport"));
});

test("the player audience gets CV + highlights and Shortlist only: no Application form label or value is built", () => {
  const mine = intakeSections(CONTACT, FIELDS, "player");
  assert.deepEqual(mine.map(c => c.key), ["cv", "shortlist"]);
  const json = JSON.stringify(mine);
  for (const leak of ["Application form", "Closer Brief", "Assigned Closer", "Career Investment Band", SECRET.brief, SECRET.closer, SECRET.band]) assert.ok(!json.includes(leak), leak);
});

// The tab's markup.
const NOW = Date.parse("2026-09-14T12:00:00.000Z");
const detail = (intake: IntakeCollection[]): PlayerDetail => ({
  player: { id: "c1", name: "Ann Able", window: "Single", passportRegion: "", passportCountry: [], positions: [], partners: [], cvUrl: "", videoUrl: "", tmUrl: "", age: null, preferredCountries: [], club: "", paymentPlan: "", dateOfBirth: null, email: "", phone: "", programStatus: "", list: null },
  submission: null, closer: null, payment: null, pause: null, guardian: null, cv: null, activity: [], nextAction: { kind: "none", title: "No pending action", description: "" }, intake,
});
const html = (d: PlayerDetail, audience: "admin" | "player") => renderToStaticMarkup(createElement(PlayerDetailView, { detail: d, now: NOW, tab: "ghl", onTabChange: () => undefined, audience }));

const collections = (markup: string) => [...markup.matchAll(/class="ds-field-sheet__collection-title">([^<]+)</g)].map(match => match[1]);

test("Intake tab: a field sheet for an admin, three collections, shared contact once, Application form shown first", () => {
  const markup = html(detail(intakeSections(CONTACT, FIELDS, "admin")), "admin");
  assert.deepEqual(collections(markup), ["Application form", "CV + highlights", "Shortlist"]);
  assert.match(markup, /of 45 recorded/); assert.match(markup, /of 24 recorded/); assert.match(markup, /of 8 recorded/);
  assert.equal(markup.match(/class="ds-field-row( is-empty)?"/g)?.length, 45, "Application form minus the 5 shared keys");
  assert.equal(markup.match(/<dt>First Name<\/dt>/g)?.length, 1, "shared keys once");
  assert.match(markup, /qualification, routing and commercial context/);
  assert.match(markup, /aria-labelledby="player-tabs-tab-ghl"/);
});

test("the player's intake sheet (no longer shown: My profile has no Intake tab since 18 Nov) is still CV + highlights and Shortlist only if built; and a player's ?tab=intake opens Overview", () => {
  assert.doesNotMatch(html(detail(intakeSections(CONTACT, FIELDS, "player")), "player"), /player-tabs-tab-intake|ds-field-sheet/, "no Intake tab or sheet for a player");
  const markup = html(detail(intakeSections(CONTACT, FIELDS, "player")), "admin");
  assert.deepEqual(collections(markup), ["CV + highlights", "Shortlist"]);
  assert.equal(markup.match(/class="ds-field-row( is-empty)?"/g)?.length, 24);
  assert.match(markup, /<a class="player-link" href="https:\/\/files\.example\.test\/ann-cv\.png" target="_blank" rel="noopener noreferrer">/);
  assert.match(markup, /<dt>Media Link<\/dt><dd class="is-empty">Not recorded<\/dd>/);
  for (const leak of ["Application form", "Closer Brief", "Assigned Closer", "Career Investment Band", SECRET.brief, SECRET.closer, SECRET.band]) assert.ok(!markup.includes(leak), leak);
});

// The server: the player's own record (what the Home page passes to the client) never carries the Application form; the admin's does. GHL is only read.
function ghl() {
  const calls: string[] = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${input}`);
    if (String(input).includes("/locations/")) return Response.json({ customFields: FIELDS });
    return String(input).endsWith("/contacts/c1") ? Response.json({ contact: CONTACT }) : new Response("no", { status: 400 });
  }) as unknown as typeof fetch;
  return { calls, config: { token: "t", locationId: "l", contactType: "customer", fetchImpl } as GhlConfig };
}

test("server: the player's own detail has no Application form label or value in its payload; the admin's has all three collections; no GHL write", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    resetFieldCache();
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('a','Ann','ann@example.test','player','active',1,0)").run();
    await database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_email,player_account_id)
      VALUES ('s1','2026-09-01T10:00:00.000Z','2026-09-01T10:00:00.000Z','2026-09-01T10:00:00.000Z','ann@example.test','c1','{}','[]','approved','x@example.test','a')`).run();
    const stub = ghl();
    const own = await getOwnPlayerDetail(stub.config, database, { id: "a", email: "ann@example.test", name: "Ann" });
    assert.ok(own.status === "ready");
    assert.equal(own.detail.intake, undefined, "owner, 18 Nov: no Intake tab, so no intake in the player's payload");
    const payload = JSON.stringify(own);
    for (const leak of ["Application form", "Closer Brief", "Assigned Closer", "Career Investment Band", SECRET.brief, SECRET.closer, SECRET.band]) assert.ok(!payload.includes(leak), leak);
    const admin = await getPlayerDetail(stub.config, database, "c1");
    assert.deepEqual(admin?.intake?.map(c => c.key), ["application", "cv", "shortlist"]);
    assert.ok(JSON.stringify(admin).includes(SECRET.brief));
    assert.ok(stub.calls.every(call => call.startsWith("GET ")), "no GHL write");
  } finally { await proxy.dispose(); }
});
