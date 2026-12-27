import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LEAD_RESET_PATCH, PASSPORT_COUNTRIES_FIELD_ID, RESIDENCE_FIELD_ID, callDayDate, countryCode as upperCode, leadPrefill, prefillPatches } from "../src/lib/registration";
import { countryCode, normalizePassport } from "../src/lib/field-lists";
import { tierOf } from "../src/lib/levels";
import { PLAYING_LEVEL_FIELD_ID, mapPlayer, matchFieldDefs } from "../src/lib/players";
import { goalPrefill, preferredRegions } from "../src/lib/player-goals";
import { regionMapping } from "../src/lib/regions";
import type { Region } from "../src/lib/regions";
import { LeadSession, leadAnswers, leadFilled, leadSetup, nextSetup, resetForLead } from "../src/lib/lead-prefill";
import { emptySetup, validateSetup } from "../src/lib/payment-plan";
import type { SetupAnswers } from "../src/lib/payment-plan";
import { emptyAnswers, parseDraft } from "../src/lib/onboarding";
import { LETTER_ANSWER_LIMITS, buildSnapshot, storyPreselect, validateLetterSetup } from "../src/lib/letter-fields";
import { sectionOf } from "../src/lib/onboarding-sections";
import { LetterSetupSection, countHelp } from "../src/components/letter-setup-section";
import { RegistrationPlayerSection } from "../src/components/registration-player-section";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { handleLeadPrefill } from "../src/server/onboarding-contacts";
import { loadPlan } from "../src/server/payment-flow";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, seedTestPriceList, validAnswers } from "./onboarding-fixtures";

Object.assign(globalThis, { React });
// Issue #705: the letter fields are in the Edit acceptance letter & route modal; an open modal renders its fields in place.
const LETTER_OPEN = { editing: "letter" as const, onEdit: () => undefined, onSave: () => undefined, onCancel: () => undefined };

/* Issue #334, PR A: the Closer onboarding form prefill from the Application and Pre-Call GHL fields, the lead reset and race guards, and the two new letter fields. */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), TODAY = "2026-11-18";
const CLOSER: OnboardingActor = { id: "closer-1", email: "closer@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Cara Closer" };
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const contactOf = (values: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ id: "lead-1", customFields: Object.entries(values).map(([id, value]) => ({ id, value })), ...extra });

const FIELDS = [
  { id: "f-legacy-level", fieldKey: "contact.current_level", name: "What level are you currently playing?", dataType: "TEXT" },
  { id: PLAYING_LEVEL_FIELD_ID, fieldKey: "contact.application_playing_level", name: "What level are you currently playing?", dataType: "SINGLE_OPTIONS" },
  { id: "f-legacy-pass", fieldKey: "contact.passport", name: "Passport Country", dataType: "TEXT" },
  { id: PASSPORT_COUNTRIES_FIELD_ID, fieldKey: "contact.passport_countries", name: "Passport Countries", dataType: "TEXT" },
  { id: RESIDENCE_FIELD_ID, fieldKey: "contact.current_country_of_residence", name: "Current Country of Residence", dataType: "TEXT" },
  { id: "f-purpose", fieldKey: "contact.goal_purpose", name: "Goal Purpose", dataType: "TEXT" },
  { id: "f-next", fieldKey: "contact.next_move_purpose", name: "Next Move Purpose", dataType: "RADIO" },
  { id: "f-regions", fieldKey: "contact.target_regions", name: "Target Regions", dataType: "CHECKBOX" },
  { id: "f-pref", fieldKey: "contact.countries_preferred", name: "Countries Preferred", dataType: "LARGE_TEXT" },
  { id: "f-day", fieldKey: "contact.call_day", name: "Call Day", dataType: "TEXT" },
  { id: "f-info", fieldKey: "contact.playing_level_information", name: "Playing Level Information", dataType: "LARGE_TEXT" },
  { id: "f-tried", fieldKey: "contact.countries_already_tried", name: "Countries Already Tried", dataType: "LARGE_TEXT" },
  { id: "f-question", fieldKey: "contact.call_question", name: "Call Question", dataType: "LARGE_TEXT" },
  { id: "f-story", fieldKey: "contact.story_picked", name: "Story Picked", dataType: "TEXT" },
];

/* ---------- 1 to 7: the lead lookup ---------- */

test("1. GHL fields by ID first: a legacy field of the same name with Professional never outranks the Application's Semi Pro; the passport countries field by ID wins too", () => {
  const lead = leadPrefill(contactOf({ "f-legacy-level": "Professional", [PLAYING_LEVEL_FIELD_ID]: "Semi Pro", "f-legacy-pass": "Narnia", [PASSPORT_COUNTRIES_FIELD_ID]: "Italy" }), FIELDS);
  assert.equal(lead.level, "Semi Pro");
  assert.equal(lead.passports, "IT");
  assert.deepEqual(lead.unmapped.passports, ["Narnia"], "the label match still reads, after the ID");
  // Without the ID field the labels still fill.
  assert.equal(leadPrefill(contactOf({ "f-legacy-level": "Professional" }), FIELDS).level, "Mid-Level Pro");
});

test("2. country: the contact's own country, else Current Country of Residence (blank or unreadable)", () => {
  assert.equal(leadPrefill(contactOf({ [RESIDENCE_FIELD_ID]: "Germany" }, { country: "CA" }), FIELDS).country, "CA");
  assert.equal(leadPrefill(contactOf({ [RESIDENCE_FIELD_ID]: "Germany" }), FIELDS).country, "DE");
  assert.equal(leadPrefill(contactOf({ [RESIDENCE_FIELD_ID]: "United Kingdom" }, { country: "Atlantis" }), FIELDS).country, "GB");
  assert.equal(leadPrefill(contactOf({}), FIELDS).country, "");
});

test("3. tierOf reads the live Application options whole first: Amateur or youth is Amateur; Professional stays Mid-Level Pro (decision 8); the Players table level follows", () => {
  assert.deepEqual(["Amateur or youth", "College or university", "International academy programme", "Semi Pro", "Professional", "Semi-pro (lower league)", "NCAA Division II", "youth academy"].map(tierOf),
    ["Amateur", "College or academy", "College or academy", "Semi Pro", "Mid-Level Pro", "Semi Pro", "College or academy", "College or academy"]);
  const player = mapPlayer({ id: "c-1", firstName: "A", lastName: "B", customFields: [{ id: PLAYING_LEVEL_FIELD_ID, value: "Amateur or youth" }] }, matchFieldDefs([]));
  assert.equal(player.level, "Amateur");
});

test("4. one country parser: qualified passport answers read; hyphenated, accented and ampersand names stay whole; EU alone is no country; the closer form's codes are upper case", () => {
  for (const [text, code] of [["German Passport (EU Passport)", "de"], ["Germany (EU)", "de"], ["Italy passport", "it"], ["DE (EU)", "de"], ["UK citizenship", "gb"], ["Timor-Leste", "tl"],
    ["Côte d'Ivoire", "ci"], ["Trinidad & Tobago", "tt"], ["Maltese", "mt"], ["Luxembourgish", "lu"], ["usa", "us"]] as const) {
    assert.equal(countryCode(text), code, text);
    assert.equal(upperCode(text), code.toUpperCase(), text);
  }
  for (const text of ["EU", "EU passport", "", "Narnia"]) { assert.equal(countryCode(text), "", text); assert.equal(normalizePassport(text), null, text); assert.equal(upperCode(text), "", text); }
});

test("5. Next Move Purpose fills what it's for; an answer off the list stays blank, never Other; Goal Purpose is not read (#455: no such field)", () => {
  const goals = (values: Record<string, unknown>) => leadPrefill(contactOf(values), FIELDS).goals;
  assert.equal(goals({ "f-next": "Earn a living from football" }).goalPurposes, "earn_living");
  assert.deepEqual([goals({ "f-next": "Become famous" }).goalPurposes, goals({ "f-next": "Become famous" }).goalPurposeOther], ["", ""], "decision 9");
  assert.equal(goals({ "f-purpose": "Get regular men's minutes", "f-next": "Earn a living from football" }).goalPurposes, "earn_living", "Goal Purpose is not read");
  assert.deepEqual([goals({ "f-purpose": "Play with my brother" }).goalPurposes, goals({ "f-purpose": "Play with my brother" }).goalPurposeOther], ["", ""]);
  // The transform still takes a Goal Purpose value first, for a later source.
  assert.equal(goalPrefill({ goalPurpose: "Get regular men's minutes", nextMovePurpose: "Earn a living from football", legacyGoal: "" }).goalPurposes, "regular_minutes");
});

test("6. Countries Preferred fills the target regions (Target Regions is not read, #455): region names, countries through the admin overrides, then the code map; others dropped", () => {
  const overrides = regionMapping(new Map<string, Region | null>([["DE", "target_western_europe"], ["SE", null]]));
  assert.deepEqual(preferredRegions("Spain, Germany; Asia, Sweden, Brazil", overrides), ["target_asia", "target_middle_east", "target_southern_europe", "target_western_europe"], "GHL's Asia is the older, wider one; ES by the table, DE by override; SE set to no region; Brazil in none");
  assert.deepEqual(preferredRegions(["Japan", "UK"]), ["target_asia", "target_western_europe"]);
  const lead = leadPrefill(contactOf({ "f-pref": "Norway, Australia" }), FIELDS, undefined, { regions: overrides });
  assert.equal(lead.goals.targetRegions, "target_nordics,target_australia_new_zealand");
  assert.equal(leadPrefill(contactOf({ "f-regions": "Asia", "f-pref": "Norway" }), FIELDS).goals.targetRegions, "target_nordics", "Target Regions is not read");
  assert.equal(goalPrefill({ targetRegions: "Asia", countriesPreferred: "Norway", legacyGoal: "" }).targetRegions, "target_asia,target_middle_east", "the transform still puts Target Regions first");
  assert.equal(goalPrefill({ goalMove: "", goalPurpose: "", targetRegions: "", struggles: "", legacyGoal: "", countriesPreferred: "Mars" }).targetRegions, "");
});

test("7 and 8: the lead route loads the contact, the Line library and the country regions in parallel, and returns the pre-call answers (call question for display only)", async () => {
  let inFlight = 0, peak = 0;
  const slow = async <T>(value: T) => { inFlight++; peak = Math.max(peak, inFlight); await new Promise(done => setTimeout(done, 30)); inFlight--; return value; };
  const fields = [{ id: "f-day", name: "Call Day", fieldKey: "contact.call_day", dataType: "TEXT" }, { id: "f-question", name: "Call Question", fieldKey: "contact.call_question", dataType: "LARGE_TEXT" },
    { id: "f-pref", name: "Countries Preferred", fieldKey: "contact.countries_preferred", dataType: "LARGE_TEXT" }];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: fields });
    if (url.pathname === "/contacts/lead-1") return slow(Response.json({ contact: { id: "lead-1", firstName: "Paul", customFields: [{ id: "f-day", value: "Tuesday 17 November 2026" }, { id: "f-question", value: "Can I  still\nstudy?" }, { id: "f-pref", value: "Germany" }] } }));
    return new Response("missing", { status: 404 });
  }) as typeof fetch;
  const config: GhlConfig = { token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" };
  resetFieldCache();
  const { proxy, database } = await openPortalDb();
  try {
    await database.prepare("INSERT INTO country_regions(country, region, updated_at, updated_by) VALUES ('DE', 'western_europe', 'x', 'admin')").run();
    const prepare = database.prepare.bind(database);
    // The two D1 reads are slow too: run one after the other, the peak stays 1.
    const db = new Proxy(database, { get: (target, key) => (key === "prepare" ? (sql: string) => {
      const statement = prepare(sql);
      return new Proxy(statement, { get: (s, k) => (k === "all" ? () => slow(null).then(() => s.all()) : typeof (s as never)[k] === "function" ? ((s as never)[k] as (...a: unknown[]) => unknown).bind(s) : (s as never)[k]) });
    } : (target as never)[key]) }) as D1Database;
    const get = new Request(`${ORIGIN}/api/onboarding/contacts/lead?id=lead-1&regions=target`, { headers: { host: "portal.test", "sec-fetch-site": "same-origin" } });
    const body = await (await quietly(() => handleLeadPrefill(get, { database: db, session: async () => CLOSER, ghl: async () => config, now: () => NOW, zone: "Asia/Manila" }))).json() as { lead: Record<string, unknown> };
    assert.ok(peak >= 2, `parallel loads (peak ${peak})`);
    assert.equal(body.lead.strategyCallOn, "2026-11-17");
    assert.equal(body.lead.callQuestion, "Can I still study?");
    assert.equal((body.lead.goals as Record<string, string>).targetRegions, "target_western_europe", "the D1 override maps Germany");
  } finally { await proxy.dispose(); }
});

/* ---------- PRD section 3: call day, playing history, countries tried, call question, story ---------- */

test("3.1 call day: a real date today or earlier fills the strategy call date; a future date, a weekday alone or blank keeps today (decision 11)", () => {
  assert.equal(callDayDate("2026-11-17", TODAY), "2026-11-17");
  assert.equal(callDayDate("Tuesday 17 November 2026", TODAY), "2026-11-17");
  assert.equal(callDayDate("2 Nov 2026", TODAY), "2026-11-02");
  assert.equal(callDayDate("November 2, 2026", TODAY), "2026-11-02");
  assert.equal(callDayDate("17th Nov", TODAY), "2026-11-17", "no year: this year when that is today or earlier");
  assert.equal(callDayDate("20 Dec", TODAY), "2025-12-20", "no year: last year when this year's is still to come");
  assert.equal(callDayDate(TODAY, TODAY), TODAY);
  for (const keep of ["2026-11-19", "Tuesday", "", "31 Feb 2026", "2026-02-31", "soon"]) assert.equal(callDayDate(keep, TODAY), "", keep);
  const lead = leadPrefill(contactOf({ "f-day": "Tuesday 17 November 2026" }), FIELDS, undefined, { today: TODAY });
  assert.equal(prefillPatches(lead).setup.strategyCallOn, "2026-11-17");
  assert.equal(prefillPatches(leadPrefill(contactOf({ "f-day": "Friday" }), FIELDS, undefined, { today: TODAY })).setup.strategyCallOn, undefined, "a weekday keeps today");
});

test("3.2 playing history fills the level detail in full; the form shows the count and the save waits until it is 200 or fewer", () => {
  const history = `${"Played four seasons in the US college system, ".repeat(7)}then a year of semi pro.`.trim();
  assert.ok(history.length > 300);
  const lead = leadPrefill(contactOf({ "f-info": `  ${history.replace(/ /g, "  ")} `, [PLAYING_LEVEL_FIELD_ID]: "Semi Pro" }), FIELDS);
  assert.equal(lead.levelDetail, history, "in full, spaces collapsed");
  assert.equal(leadPrefill(contactOf({ [PLAYING_LEVEL_FIELD_ID]: "Sunday league" }), FIELDS).levelDetail, "Sunday league", "no history: the level text fallback stays");
  const setup = { ...emptySetup(), ...LETTER_SETUP, playingLevelDetail: history };
  const html = renderToStaticMarkup(createElement(LetterSetupSection, { setup, errors: {}, onChange: () => undefined, today: TODAY, modal: LETTER_OPEN }));
  const input = html.match(/<input[^>]*name="playingLevelDetail"[^>]*>/)?.[0] ?? "";
  assert.ok(input && !/maxLength/i.test(input), "no maxLength: the whole prefill shows");
  assert.ok(html.includes(`${history.length} of 200 characters. Shorten it to 200 or fewer before you save.`));
  assert.equal(countHelp("Short", 200, "Optional."), "Optional. 5 of 200 characters.");
  const checked = validateLetterSetup({ ...setup, offerExpiresTime: "23:59", offerZone: "UTC", expiresOn: "2026-11-25" }, TODAY, NOW);
  assert.equal(checked.errors.playingLevelDetail, "Keep this under 200 characters.");
});

test("3.3 and 3.4: countries tried and the closer's answer are checked, saved with the plan in plan_letter_answers, re-read for the letter snapshot; the question is never stored", async () => {
  const lead = leadPrefill(contactOf({ "f-tried": " Spain,\nPortugal ", "f-question": "Will I need an agent?", "f-story": "Robert" }), FIELDS);
  assert.deepEqual([lead.countriesTried, lead.callQuestion, lead.storyPicked], ["Spain, Portugal", "Will I need an agent?", "Robert"]);
  assert.deepEqual(prefillPatches(lead).setup, { leadContactId: "lead-1", countriesTried: "Spain, Portugal" }, "the question and story never go into the setup");
  assert.equal(sectionOf("countriesTried"), "letter"); assert.equal(sectionOf("callAnswer"), "letter");
  assert.deepEqual(LETTER_ANSWER_LIMITS, { countriesTried: 200, callAnswer: 300 });
  const tooLong = validateLetterSetup({ ...emptySetup(), ...LETTER_SETUP, countriesTried: "x".repeat(201), callAnswer: "y".repeat(301), offerExpiresTime: "23:59", offerZone: "UTC", expiresOn: "2026-11-25" }, TODAY, NOW);
  assert.deepEqual([tooLong.errors.countriesTried, tooLong.errors.callAnswer], ["Keep this under 200 characters.", "Keep this under 300 characters."]);

  const { proxy, database } = await openPortalDb();
  await seedTestPriceList(database);
  try {
    const save = async (setupPatch: Record<string, string>, email: string) => {
      const form = new FormData();
      form.set("answers", JSON.stringify(validAnswers({ program: "", playerEmail: email })));
      form.set("setup", JSON.stringify({ ...emptySetup(), package: "two_window", windows: "Summer 2027", paymentOption: "full", btPrice: "2500", priceRowId: "pr-test-two", country: "US", expiryPreset: "72h", payerIsPlayer: "yes", ...LETTER_SETUP, ...setupPatch }));
      const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
      const response = await quietly(() => handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }),
        { database, session: async () => CLOSER, newFlow: true, zone: "Asia/Manila", now: () => NOW }));
      assert.equal(response.status, 200, await response.clone().text());
      return ((await response.json()) as { id: string }).id;
    };
    const id = await save({ countriesTried: "  Spain,  Portugal ", callAnswer: "Not at first:\nwe go to the clubs directly." }, "ana@example.test");
    assert.deepEqual(await database.prepare("SELECT countries_tried, call_answer FROM plan_letter_answers WHERE submission_id = ?").bind(id).first(),
      { countries_tried: "Spain, Portugal", call_answer: "Not at first: we go to the clubs directly." });
    const plan = await loadPlan(database, id);
    const values = buildSnapshot(plan!, { firstName: "Ana", issuedOn: TODAY, businessZone: "Asia/Manila", priceLine: "", baseUrl: ORIGIN }).personalised!;
    assert.deepEqual([values.countriesTried, values.callAnswer], ["Spain, Portugal", "Not at first: we go to the clubs directly."]);
    assert.ok(!JSON.stringify(values).includes("agent?"), "the question is not in the snapshot");
    // Issue #791: a form opened before the release still sends the removed route tick: accepted and ignored.
    await save({ routeConfirmed: "yes" }, "old.form@example.test");
    // Blank fields: the row is NULL and the letter prints neither line. A plan with no row (an older plan, and its resends) is unchanged.
    const blank = await save({}, "ben@example.test");
    assert.deepEqual(await database.prepare("SELECT countries_tried, call_answer FROM plan_letter_answers WHERE submission_id = ?").bind(blank).first(), { countries_tried: null, call_answer: null });
    await database.prepare("DELETE FROM plan_letter_answers WHERE submission_id = ?").bind(blank).run();
    const older = buildSnapshot((await loadPlan(database, blank))!, { firstName: "Ben", issuedOn: TODAY, businessZone: "Asia/Manila", priceLine: "", baseUrl: ORIGIN }).personalised!;
    assert.ok(!("countriesTried" in older) && !("callAnswer" in older));
    // Re-saving the plan writes the row again (the upsert), and the CHECK keeps the limits in D1 too.
    await assert.rejects(database.prepare("INSERT INTO plan_letter_answers(submission_id, countries_tried, call_answer, created_at, updated_at) VALUES (?, ?, NULL, 'x', 'x')").bind(blank, "x".repeat(201)).run());
  } finally { await proxy.dispose(); }
});

test("3.4 the call question shows read only above the closer's answer; without a question only the answer field shows", () => {
  const setup = { ...emptySetup(), ...LETTER_SETUP };
  const html = renderToStaticMarkup(createElement(LetterSetupSection, { setup, errors: {}, onChange: () => undefined, today: TODAY, callQuestion: "Will I need an agent?", modal: LETTER_OPEN }));
  const question = html.indexOf("The player asked"), answer = html.indexOf('name="callAnswer"');
  assert.ok(question > 0 && answer > question, "the question, then the answer field");
  assert.ok(html.includes("Will I need an agent?"));
  assert.ok(!/<(input|textarea)[^>]*Will I need an agent/.test(html), "the question is not a form value");
  const none = renderToStaticMarkup(createElement(LetterSetupSection, { setup, errors: {}, onChange: () => undefined, today: TODAY, modal: LETTER_OPEN }));
  assert.ok(!none.includes("The player asked") && none.includes('name="callAnswer"'));
});

test("3.5 the player's story preselects the case study of that name (trimmed, any case); otherwise the server's preselect stays", () => {
  const choices = [{ id: "s-1", name: "Robert" }, { id: "s-2", name: "Maya " }];
  assert.equal(storyPreselect(choices, "", " maya"), "s-2");
  assert.equal(storyPreselect(choices, "s-1", "Jordan"), "s-1");
  assert.equal(storyPreselect(choices, "none", ""), "none");
  assert.equal(storyPreselect([], "none", "Robert"), "none");
});

/* ---------- 10 to 12: the lead reset, race safety and edits during loading ---------- */

test("10. the lead reset clears every prefillable answer and setup key, the derived letter fields, currency, VAT, expiry and the payer; phone countries go back to us", () => {
  for (const key of ["country", "dateOfBirth", "passports", "positions", "playingLevel", "playingLevelDetail", "countriesTried", "callAnswer", "goalMove", "goalMoveOther",
    "goalPurposes", "goalPurposeOther", "targetRegions", "struggles", "struggleOther", "route", "caseStudy", "pathway", "letterOpening",
    "struggleProblemLine", "struggleFixLine", "struggleFixGroup", "currency", "euHome", "offerExpiresOn", "payerKind", "payerName", "payerEmail", "payerWhatsappNational"]) {
    assert.equal((LEAD_RESET_PATCH.setup as Record<string, string>)[key], "", key);
  }
  assert.deepEqual([LEAD_RESET_PATCH.setup.payerIsPlayer, LEAD_RESET_PATCH.setup.payerPhoneCountry, LEAD_RESET_PATCH.answers.phoneCountry], ["yes", "us", "us"]);
  // Every reset key is a real form key.
  assert.deepEqual(Object.keys(LEAD_RESET_PATCH.setup).filter(key => !(key in emptySetup())), []);
  assert.deepEqual(Object.keys(LEAD_RESET_PATCH.answers).filter(key => !(key in emptyAnswers())), []);
});

test("10. a restored draft of lead A, then a pick of lead B with blank fields: nothing of lead A stays", () => {
  // The device draft holds lead A's answers; the setup starts empty but the closer had picked lead A and it filled.
  const draft = parseDraft(JSON.stringify({ version: 1, answers: { ...emptyAnswers(), firstName: "Alice", lastName: "Alpha", playerEmail: "alice@example.test", phoneCountry: "gb", whatsappNational: "7700900123" } }));
  const session = new LeadSession();
  const leadA = leadPrefill(contactOf({ "f-tried": "Spain", [PLAYING_LEVEL_FIELD_ID]: "Semi Pro", [RESIDENCE_FIELD_ID]: "United Kingdom" }, { id: "lead-a", firstName: "Alice" }), FIELDS, undefined, { today: TODAY });
  let state = { answers: draft?.answers ?? emptyAnswers(), setup: { ...emptySetup(), strategyCallOn: TODAY, payerIsPlayer: "yes", expiryPreset: "48h", currency: "EUR", route: "uk_to_europe", caseStudy: "s-1" } as SetupAnswers };
  state = { answers: leadAnswers(state.answers, leadA, session), setup: leadSetup(state.setup, leadA, session, { nowMs: NOW, today: TODAY }) };
  assert.deepEqual([state.setup.countriesTried, state.setup.playingLevel, state.setup.country], ["Spain", "Semi Pro", "GB"]);
  // Lead B: the pick resets first (also with no lead ID on the form), then B's blank answer fills nothing.
  const turn = session.pick();
  state = resetForLead(state, TODAY, "lead-b");
  const leadB = leadPrefill({ id: "lead-b", firstName: "Bob" }, FIELDS, undefined, { today: TODAY });
  assert.ok(session.finish(turn));
  state = { answers: leadAnswers(state.answers, leadB, session), setup: leadSetup(state.setup, leadB, session, { nowMs: NOW, today: TODAY }) };
  assert.deepEqual([state.answers.firstName, state.answers.lastName, state.answers.playerEmail, state.answers.phoneCountry, state.answers.whatsappNational], ["Bob", "", "", "us", ""]);
  assert.deepEqual([state.setup.countriesTried, state.setup.playingLevel, state.setup.country, state.setup.currency, state.setup.route, state.setup.caseStudy, state.setup.leadContactId],
    ["", "", "", "", "", "", "lead-b"]);
  assert.equal(state.setup.strategyCallOn, TODAY);
  assert.deepEqual(leadFilled(leadB, session), ["firstName"], "only what lead B filled carries the tag");
});

test("11. race safety: a slow answer for lead A after the closer picks lead B, or clears the lead, is stale and changes nothing", () => {
  const session = new LeadSession();
  const a = session.pick(), b = session.pick();
  assert.equal(session.current(a), false); assert.equal(session.finish(a), false, "lead A's answer is dropped");
  assert.equal(session.loading, true, "lead B still loads");
  assert.equal(session.finish(b), true); assert.equal(session.loading, false);
  const c = session.pick();
  session.clear();
  assert.equal(session.current(c), false, "after Not this lead, the answer is stale");
  assert.equal(session.loading, false);
});

test("12. edits while the lead loads are kept: EUR chosen while loading stays when the lead says GB; the hard rules still apply", () => {
  const session = new LeadSession();
  const turn = session.pick();
  let setup = resetForLead({ answers: emptyAnswers(), setup: { ...emptySetup(), expiryPreset: "48h", payerIsPlayer: "yes" } }, TODAY, "lead-1").setup;
  // The closer picks EUR and types an adult date of birth while the lead loads.
  session.userEdit(["currency"]); setup = nextSetup(setup, { currency: "EUR" }, { nowMs: NOW, today: TODAY });
  session.userEdit(["dateOfBirth"]); setup = nextSetup(setup, { dateOfBirth: "2000-01-01" }, { nowMs: NOW, today: TODAY });
  const lead = leadPrefill(contactOf({ [RESIDENCE_FIELD_ID]: "United Kingdom" }, { country: "GB", dateOfBirth: "2010-05-05" }), FIELDS, undefined, { today: TODAY });
  assert.ok(session.finish(turn));
  setup = leadSetup(setup, lead, session, { nowMs: NOW, today: TODAY });
  assert.deepEqual([setup.country, setup.currency, setup.dateOfBirth, setup.payerIsPlayer], ["GB", "EUR", "2000-01-01", "yes"], "EUR stays; the closer's adult date of birth stands");
  assert.ok(setup.offerExpiresOn, "the expiry follows the country");
  // Without the edit, the currency follows the lead's country.
  const fresh = new LeadSession(), t2 = fresh.pick();
  const base = resetForLead({ answers: emptyAnswers(), setup: { ...emptySetup(), expiryPreset: "48h", payerIsPlayer: "yes" } }, TODAY, "lead-1").setup;
  fresh.finish(t2);
  const followed = leadSetup(base, lead, fresh, { nowMs: NOW, today: TODAY });
  assert.deepEqual([followed.currency, followed.dateOfBirth, followed.payerIsPlayer, followed.payerKind], ["GBP", "2010-05-05", "no", "parent"], "a minor date of birth makes a parent the payer (hard rule)");
  // After loading, a closer's edit frees the key and what derives from it.
  session.userEdit(["country"]);
  assert.ok(!session.edited.has("currency"), "country frees the currency");
  assert.ok(session.edited.has("dateOfBirth"), "an unrelated edit stays protected");
  assert.deepEqual(session.keep({ dateOfBirth: "x", route: "y" }), { route: "y" });
  // A country cleared clears the currency (the reset never leaves lead A's currency behind).
  assert.equal(nextSetup({ ...emptySetup(), country: "GB", currency: "GBP" }, { country: "" }, { nowMs: NOW, today: TODAY }).currency, "");
});

test("13. R2 §2.1: each field filled from the lead shows a small \"from application\" tag; fields it did not fill have none", () => {
  const setup = { ...emptySetup(), country: "GB", passports: "IT", positions: "ST", dateOfBirth: "2000-01-01" };
  const answers = { ...emptyAnswers(), firstName: "Paul", lastName: "", playerEmail: "paul@example.test" };
  const html = renderToStaticMarkup(createElement(RegistrationPlayerSection, { answers, setup, errors: {}, onAnswers: () => undefined, onSetup: () => undefined, today: TODAY,
    filled: new Set(["firstName", "country", "passports", "positions", "whatsappNational"]) }));
  const tag = '<span class="ds-tone-chip ds-tone-chip--info ds-source-tag">from application</span>';
  assert.equal(html.split(tag).length - 1, 5);
  // Issue #705: the page shows the fields as a summary (no required mark in a summary label); the tag follows the label.
  for (const label of ["First name", "Country", "Passports", "Positions", "WhatsApp number"]) assert.ok(html.includes(`${label}${tag}`), label);
  assert.ok(!html.includes(`Last name${tag}`) && !html.includes(`Date of birth${tag}`));
  // The same fields in the Edit player details modal carry the tag after their labels too.
  const modal = renderToStaticMarkup(createElement(RegistrationPlayerSection, { answers, setup, errors: {}, onAnswers: () => undefined, onSetup: () => undefined, today: TODAY,
    filled: new Set(["firstName", "country", "whatsappNational"]), modal: { editing: "player", onEdit: () => undefined, onSave: () => undefined, onCancel: () => undefined } }));
  for (const label of ["First name *", "Country *", "WhatsApp number *"]) assert.ok(modal.includes(`${label}${tag}`), `modal: ${label}`);
  const letter = renderToStaticMarkup(createElement(LetterSetupSection, { setup: { ...emptySetup(), ...LETTER_SETUP, countriesTried: "Spain" }, errors: {}, onChange: () => undefined, today: TODAY,
    filled: new Set(["strategyCallOn", "countriesTried", "targetRegions", "goalPurposes", "playingLevel", "goalMove"]) }));
  assert.equal(letter.split(tag).length - 1, 6);
  assert.ok(letter.includes(`Countries already tried${tag}`) && letter.includes(`Target Regions (required)${tag}`));
  // Issue #705: Current level and The move are tiles now (a choice group); the tag still follows their labels.
  assert.ok(letter.includes(`Current level (required)${tag}`), "Current level carries the tag");
  assert.ok(letter.includes(`The move (required)${tag}`), "The move carries the tag");
  const untagged = renderToStaticMarkup(createElement(LetterSetupSection, { setup: { ...emptySetup(), ...LETTER_SETUP }, errors: {}, onChange: () => undefined, today: TODAY, filled: new Set(["goalPurposes"]) }));
  assert.ok(!untagged.includes(`Current level (required)${tag}`) && !untagged.includes(`The move (required)${tag}`), "a field the lead did not fill has no tag");
});

test("the server saves the setup with the new fields; unknown keys stay refused", () => {
  const base = { ...emptySetup(), package: "two_window", windows: "Summer 2027", paymentOption: "full", btPrice: "2500", country: "US", expiryPreset: "72h", payerIsPlayer: "yes", ...LETTER_SETUP };
  const ok = validateSetup({ ...base, countriesTried: "Spain", callAnswer: "Yes." }, TODAY, NOW, { firstName: "A", lastName: "B", email: "a@example.test", phoneCountry: "us", whatsappNational: "2025550147" });
  assert.ok(ok.ok, JSON.stringify(!ok.ok && ok.errors));
  assert.deepEqual([ok.setup.letter.countriesTried, ok.setup.letter.callAnswer], ["Spain", "Yes."]);
  const question = validateSetup({ ...base, callQuestion: "Never stored" }, TODAY, NOW);
  assert.ok(!question.ok && question.errors.setup, "the call question is not a setup key");
});
