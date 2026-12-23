import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ageOn, countryZone, defaultCurrency, isMinor, leadPrefill, leadSearchUrl, pathwayText, payerContactPatch, phoneQuery, prefillPatches, presetExpiryDate, splitPhone, suggestRoute, tierOf,
} from "../src/lib/registration";
import { emptySetup, validateSetup } from "../src/lib/payment-plan";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { handleLeadPhoneSearch, handleLeadPrefill } from "../src/server/onboarding-contacts";
import { activatePlan } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { PaymentSetupSection } from "../src/components/payment-setup-section";
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, validAnswers, seedTestPriceList } from "./onboarding-fixtures";

// The components are compiled with the classic JSX runtime under tsx.
Object.assign(globalThis, { React });

/* Issue #173: the prefilled registration. Pure rules (zone, presets, age, route, pathway, lead prefill), the setup checks, the lead lookups and the stored GHL contact ID. */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), TODAY = "2026-11-18";
const CLOSER: OnboardingActor = { id: "closer-1", email: "closer@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Cara Closer" };
// Issue #658: the form no longer asks for a nationality; an old open tab may still send one, and it is not stored.
const STALE_NATIONALITY = { nationality: "American" };
const PLAYER = { firstName: "Paul", lastName: "Player", email: "paul@example.test", phoneCountry: "us", whatsappNational: "202 555 0147" };
const setup = (patch: Record<string, string> = {}) => ({
  ...emptySetup(), package: "two_window", windows: "Summer 2027", paymentOption: "full", btPrice: "2500", priceRowId: "pr-test-two", country: "US", expiryPreset: "72h", payerIsPlayer: "yes", ...LETTER_SETUP, ...patch,
});
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

test("the time zone comes from the country; countries with several zones use their earliest (mainland) zone", () => {
  assert.equal(countryZone("gb"), "Europe/London"); assert.equal(countryZone("PH"), "Asia/Manila"); assert.equal(countryZone("es"), "Europe/Madrid");
  assert.deepEqual(["US", "CA", "AU", "BR", "MX", "RU"].map(countryZone), ["America/New_York", "America/St_Johns", "Australia/Sydney", "America/Sao_Paulo", "America/Cancun", "Asia/Kamchatka"]);
  assert.equal(countryZone("ZZ"), "UTC");
});

test("expiry presets: 48 h, 72 h and 7 days from now, as the day in the player's zone; a custom date has none", () => {
  // 02:00 UTC on 18 Nov is still 17 Nov evening in New York.
  assert.equal(presetExpiryDate("48h", NOW, "America/New_York"), "2026-11-19");
  assert.equal(presetExpiryDate("72h", NOW, "Asia/Manila"), "2026-11-21");
  assert.equal(presetExpiryDate("7d", NOW, "Europe/London"), "2026-11-25");
  assert.equal(presetExpiryDate("custom", NOW, "UTC"), undefined);
});

test("age and the under-18 rule; the currency starts from the country", () => {
  assert.equal(ageOn("2008-11-18", TODAY), 18); assert.equal(ageOn("2008-11-19", TODAY), 17); assert.equal(ageOn("nope", TODAY), undefined);
  assert.equal(isMinor("2010-01-01", TODAY), true); assert.equal(isMinor("", TODAY), false);
  assert.deepEqual(["US", "GB", "AU", "CA", "DE", "PH", ""].map(defaultCurrency), ["USD", "GBP", "AUD", "CAD", "EUR", "EUR", "EUR"]);
});

test("route and target country are suggested from the country and the passports", () => {
  assert.deepEqual(suggestRoute("US", "USA, Italy"), { route: "north_america_to_europe", targetCountry: "IT" });
  assert.deepEqual(suggestRoute("CA", "Canada"), { route: "north_america_to_oceania", targetCountry: "AU" });
  assert.deepEqual(suggestRoute("GB", "British, Irish"), { route: "uk_to_europe", targetCountry: "IE" });
  assert.deepEqual(suggestRoute("ES", "Spain"), { route: "europe_to_europe", targetCountry: "" });
  assert.deepEqual(suggestRoute("AU", "Australia"), { route: "other", targetCountry: "" });
  assert.deepEqual(suggestRoute("", ""), { route: "", targetCountry: "" });
});

test("'Why this pathway' is written from the program and the route", () => {
  assert.match(pathwayText("two_window", "north_america_to_europe", "IT"), /^Your goal is two steps, not one\..* Your route is North America to Europe, starting with Italy\.$/);
  assert.match(pathwayText("one_window", "other", ""), /^One focused push/);
  assert.equal(pathwayText("", "other", ""), "");
});

test("lead search: a WhatsApp number goes to GHL, anything else to the search engine", () => {
  assert.equal(phoneQuery("+1 202-555-0147"), "+12025550147"); assert.equal(phoneQuery("Paul"), undefined); assert.equal(phoneQuery("123"), undefined);
  assert.equal(leadSearchUrl("+1 202 555 0147", q => `/name?q=${q}`), "/api/onboarding/contacts/phone?q=%2B12025550147");
  assert.equal(leadSearchUrl("Paul Pl", q => `/name?q=${q}`), "/name?q=Paul Pl");
});

test("lead prefill: names, email, WhatsApp, country, passports, up to 3 positions, the level tier, the old goal as Other and the date of birth", () => {
  const fields = [
    { id: "f-nat", fieldKey: "contact.nationality", name: "Nationality", dataType: "TEXT" }, { id: "f-pass", fieldKey: "contact.passport", name: "Passport Countries", dataType: "TEXT" },
    { id: "f-p1", fieldKey: "contact.primary", name: "Primary Position", dataType: "TEXT" }, { id: "f-p2", fieldKey: "contact.secondary", name: "Secondary Position", dataType: "TEXT" },
    { id: "f-lvl", fieldKey: "contact.level", name: "Application Playing Level", dataType: "TEXT" }, { id: "f-goal", fieldKey: "contact.application_motivation", name: "Application Motivation", dataType: "SINGLE_OPTIONS" },
  ];
  const lead = leadPrefill({
    id: "lead-1", firstName: " Paul ", lastName: "Player", email: "Paul@Example.test", phone: "+12025550147", country: "US", dateOfBirth: "2004-05-06T00:00:00.000Z",
    customFields: [{ id: "f-nat", value: "American" }, { id: "f-pass", value: ["USA", "Italy"] }, { id: "f-p1", value: "Striker" }, { id: "f-p2", value: "Winger, Attacking midfielder, Full back" },
      { id: "f-lvl", value: "Semi-pro (lower league)" }, { id: "f-goal", value: "Play abroad in Europe" }],
  }, fields);
  assert.deepEqual(lead, {
    id: "lead-1", firstName: "Paul", lastName: "Player", email: "paul@example.test", phoneCountry: "us", whatsappNational: "2025550147", country: "US",
    // Issue #277: known answers become list codes (passports ISO, positions in GHL order). Owner decision 15 Dec 2026: "Winger" fills LW and RW (one slot together),
    // "Full back" LB and RB; the slots are full after CAM, so the fullbacks are left out.
    passports: "US, IT", positions: "ST, LW, RW, CAM", level: "Semi pro", levelDetail: "", dateOfBirth: "2004-05-06",
    // Issue #198: Application Motivation only fills the move as "Other" with its words (no "Goal Move" field on this location). Issue #658: the lead has no nationality at all.
    goals: { goalMove: "other", goalMoveOther: "Play abroad in Europe", goalPurposes: "", goalPurposeOther: "", targetRegions: "", struggles: "", struggleOther: "" },
    unmapped: { positions: [], passports: [], purposes: [], regions: [], parentEmail: [], parentPhone: [] },
    // Issue #455 PR 2: no Parent fields on this location, so the parent payer is empty.
    parent: { payerName: "", payerEmail: "", payerPhoneCountry: "", payerWhatsappNational: "" },
    // Issue #334: the pre-call answers, empty on a location without those fields.
    strategyCallOn: "", countriesTried: "", callQuestion: "", storyPicked: "",
    // Issue #686: no address on this contact, so no Billing details hint.
    billingHint: "",
  });
  // A location without the pre-call fields: only what GHL holds, the rest stays for the closer.
  const bare = leadPrefill({ id: "lead-2", firstName: "Ana", email: "ana@example.test" }, []);
  assert.deepEqual(prefillPatches(bare), { answers: { firstName: "Ana", playerEmail: "ana@example.test" }, setup: { leadContactId: "lead-2" } });
  assert.deepEqual(splitPhone("+447700900123"), { phoneCountry: "gb", whatsappNational: "7700900123" });
  assert.equal(tierOf("NCAA Division II"), "College or academy"); assert.equal(tierOf("Amateur"), "Amateur"); assert.equal(tierOf("Sunday league"), "");
});

test("setup: player is paying copies the payer; under 18 a parent pays with a parent email; the VAT question is required; the deadline is 23:59 in the player's country", () => {
  const ok = validateSetup(setup(), TODAY, NOW, PLAYER);
  assert.ok(ok.ok, JSON.stringify(!ok.ok && ok.errors));
  assert.deepEqual(ok.setup.payer, { name: "Paul Player", email: "paul@example.test", whatsapp: "+12025550147" });
  assert.equal(ok.setup.payerKind, "player");
  // 72 h from 02:00 UTC on 18 Nov is 20 Nov in New York; the offer ends at 23:59 there, whatever the browser sent.
  assert.deepEqual([ok.setup.offerExpiresOn, ok.setup.letter.offerExpiresTime, ok.setup.letter.offerZone, new Date(ok.setup.letter.deadlineMs).toISOString()], ["2026-11-20", "23:59", "America/New_York", "2026-11-21T04:59:00.000Z"]);
  const forced = validateSetup(setup({ offerZone: "Asia/Tokyo", offerExpiresTime: "08:00" }), TODAY, NOW, PLAYER);
  assert.ok(forced.ok); assert.equal(forced.setup.letter.offerZone, "America/New_York"); assert.equal(forced.setup.letter.offerExpiresTime, "23:59");
  assert.equal(ok.setup.settlementCurrency, "USD", "the currency defaults from the country");
  const changed = validateSetup(setup({ currency: "EUR" }), TODAY, NOW, PLAYER);
  assert.ok(changed.ok); assert.equal(changed.setup.settlementCurrency, "EUR", "the closer can change it");
  assert.ok(!validateSetup(setup({ currency: "JPY" }), TODAY, NOW, PLAYER).ok);

  const noVat = validateSetup(setup({ euHome: "" }), TODAY, NOW, PLAYER);
  assert.ok(!noVat.ok && noVat.errors.euHome);
  const minor = validateSetup(setup({ dateOfBirth: "2010-03-04" }), TODAY, NOW, PLAYER);
  assert.ok(!minor.ok && minor.errors.payerIsPlayer, "under 18 the player cannot be the payer");
  const parentNoEmail = validateSetup(setup({ dateOfBirth: "2010-03-04", payerIsPlayer: "no", payerKind: "parent", payerName: "Pat Parent", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148" }), TODAY, NOW, PLAYER);
  assert.ok(!parentNoEmail.ok && /parent's email/.test(parentNoEmail.errors.payerEmail), "a parent email is required");
  const parent = validateSetup(setup({ dateOfBirth: "2010-03-04", payerIsPlayer: "no", payerKind: "parent", payerName: "Pat Parent", payerEmail: "pat@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148" }), TODAY, NOW, PLAYER);
  assert.ok(parent.ok); assert.equal(parent.setup.payerKind, "parent"); assert.deepEqual(parent.setup.profile, { dateOfBirth: "2010-03-04", passports: "", positions: [] });
  assert.deepEqual(payerContactPatch({ payerIsPlayer: "no", payerKind: "parent", payerName: "Pat Parent", payerEmail: "pat@example.test" }), { respondentRole: "guardian", parentName: "Pat Parent", guardianEmail: "pat@example.test" });
  assert.ok(!validateSetup(setup({ positions: "A, B, C, D" }), TODAY, NOW, PLAYER).ok, "up to 3 positions");
  assert.ok(!validateSetup(setup({ leadContactId: "bad id!" }), TODAY, NOW, PLAYER).ok);
});

test("the payment setup hides the payer fields while the player pays and shows them unticked; there is no time zone field", () => {
  // Issue #705: the payer's fields are in the Edit payer modal; the page shows their summary while a payer other than the player pays.
  const html = (patch: Record<string, string>, minor = false, editing: "payer" | null = null) => renderToStaticMarkup(createElement(PaymentSetupSection, { setup: setup(patch), errors: {}, onChange: () => undefined, minor,
    modal: { editing, onEdit: () => undefined, onSave: () => undefined, onCancel: () => undefined } }));
  const ticked = html({});
  assert.doesNotMatch(ticked, /name="payerName"/); assert.match(ticked, /Player is paying/); assert.doesNotMatch(ticked, /time zone<\/label>|name="offerZone"/);
  assert.doesNotMatch(ticked, /aria-label="Payer details"/, "no payer summary while the player pays");
  assert.match(ticked, /48 hours/); assert.match(ticked, /Is the player&#x27;s permanent home address in the EU\?/);
  const parent = html({ payerIsPlayer: "no", payerKind: "parent" }, true);
  assert.match(parent, /aria-label="Payer details"/); assert.match(parent, /Parent&#x27;s email/); assert.doesNotMatch(parent, /name="payerName"/, "the fields wait in the modal");
  const editing = html({ payerIsPlayer: "no", payerKind: "parent" }, true, "payer");
  assert.match(editing, /name="payerName"/); assert.match(editing, /Parent&#x27;s email/);
});

/* ---------- Server ---------- */

async function onboard(deps: Parameters<typeof handleOnboarding>[1], answers: Record<string, unknown>, setupPatch: Record<string, string>) {
  const form = new FormData();
  form.set("answers", JSON.stringify(validAnswers({ program: "", ...answers })));
  form.set("setup", JSON.stringify(setup(setupPatch)));
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), deps);
}

test("editing the prefilled email keeps the stored GHL contact ID: the offer stores the picked lead and the player's contact is that lead, never a search by the new email", async () => {
  const calls: { method: string; path: string; body: string; query: URLSearchParams }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input)), method = (init?.method ?? "GET").toUpperCase();
    calls.push({ method, path: url.pathname, body: String(init?.body ?? ""), query: url.searchParams });
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: [] });
    if (url.pathname === "/contacts/search/duplicate") return Response.json({ contact: { id: "someone-else" } });
    return Response.json({});
  }) as typeof fetch;
  const live: GhlConfig = { token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" };
  resetFieldCache();
  const { proxy, database, files } = await openPortalDb();
  await seedTestPriceList(database);
  try {
    const flow: FlowDeps = { database, files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "Asia/Manila", now: () => NOW, ghl: async () => live };
    const deps = { database, session: async () => CLOSER, newFlow: true, zone: "Asia/Manila", now: () => NOW };
    // The lead was prefilled as paul@old.example; the closer corrected the email before saving.
    const saved = await quietly(() => onboard(deps, { playerEmail: "paul.new@example.test" }, { leadContactId: "lead-77", dateOfBirth: "2004-05-06", positions: "ST, RW", ...STALE_NATIONALITY }));
    assert.equal(saved.status, 200, await saved.clone().text());
    const { id } = await saved.json() as { id: string };
    const plan = await database.prepare("SELECT lead_contact_id, payer_kind, payer_email, eu_home, expiry_preset, target_country, goal_key, profile_json, settlement_currency, offer_zone, offer_expires_time FROM payment_plans WHERE submission_id = ?")
      .bind(id).first<Record<string, string>>();
    assert.deepEqual({ ...plan, profile_json: JSON.parse(plan!.profile_json) }, {
      lead_contact_id: "lead-77", payer_kind: "player", payer_email: "paul.new@example.test", eu_home: "no", expiry_preset: "72h", target_country: "SE", goal_key: "first_abroad",
      profile_json: { dateOfBirth: "2004-05-06", passports: "", positions: ["ST", "RW"] }, settlement_currency: "USD", offer_zone: "America/New_York", offer_expires_time: "23:59",
    });
    await quietly(() => activatePlan(flow, id));
    const contact = await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?").bind(id).first<{ ghl_contact_id: string }>();
    assert.equal(contact?.ghl_contact_id, "lead-77");
    const duplicateLookups = calls.filter(call => call.path === "/contacts/search/duplicate");
    assert.ok(!duplicateLookups.some(call => call.query.has("email")), "no lookup by the edited email");
    // Issue #355: the one duplicate lookup is the read-only check of the WhatsApp number before the write.
    assert.deepEqual(duplicateLookups.map(call => [...call.query.keys()].filter(key => key !== "locationId")), [["number"]]);
    const update = calls.find(call => call.method === "PUT" && call.path === "/contacts/lead-77");
    assert.ok(update, calls.map(call => `${call.method} ${call.path}`).join());
    assert.equal((JSON.parse(update!.body) as { email?: string }).email, "paul.new@example.test", "the lead gets the corrected email");
  } finally { await proxy.dispose(); }
});

test("a parent payer makes the parent the registration's guardian; an under-18 player paying is refused", async () => {
  const { proxy, database } = await openPortalDb();
  await seedTestPriceList(database);
  try {
    const deps = { database, session: async () => CLOSER, newFlow: true, zone: "Asia/Manila", now: () => NOW };
    const refused = await quietly(() => onboard(deps, { playerEmail: "kid@example.test" }, { dateOfBirth: "2010-03-04" }));
    assert.equal(refused.status, 400); assert.ok(((await refused.json()) as { fields: Record<string, string> }).fields.payerIsPlayer);
    const saved = await quietly(() => onboard(deps, { playerEmail: "kid@example.test" }, {
      dateOfBirth: "2010-03-04", payerIsPlayer: "no", payerKind: "parent", payerName: "Pat Parent", payerEmail: "Pat@Example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148",
    }));
    assert.equal(saved.status, 200, await saved.clone().text());
    const { id } = await saved.json() as { id: string };
    const row = await database.prepare("SELECT s.guardian_email, s.answers_json, p.payer_kind FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ?").bind(id)
      .first<{ guardian_email: string; answers_json: string; payer_kind: string }>();
    const answers = JSON.parse(row!.answers_json) as Record<string, string>;
    assert.deepEqual([row?.guardian_email, answers.respondentRole, answers.parentName, row?.payer_kind], ["pat@example.test", "guardian", "Pat Parent", "parent"]);
  } finally { await proxy.dispose(); }
});

test("lead lookups: search by WhatsApp number, prefill by contact ID, only the prefill fields leave the server, the usual checks apply", async () => {
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: [{ id: "f-lvl", name: "Application Playing Level", fieldKey: "contact.level", dataType: "TEXT" }] });
    if (url.pathname === "/contacts/search") return Response.json({ contacts: [
      { id: "lead-1", firstName: "Paul", lastName: "Player", email: "paul@example.test", phone: "+12025550147", tags: ["secret"] },
      { id: "lead-2", firstName: "Other", lastName: "One", email: "o@example.test", phone: "+19995550000" },
    ], total: 2 });
    if (url.pathname === "/contacts/lead-1") return Response.json({ contact: { id: "lead-1", firstName: "Paul", lastName: "Player", email: "paul@example.test", phone: "+12025550147", country: "US", notes: "private", customFields: [{ id: "f-lvl", value: "Mid pro" }] } });
    return new Response("missing", { status: 404 });
  }) as typeof fetch;
  const config: GhlConfig = { token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" };
  resetFieldCache();
  const { proxy, database } = await openPortalDb();
  await seedTestPriceList(database);
  try {
    const deps = (actor: OnboardingActor | null = CLOSER) => ({ database, session: async () => actor, ghl: async () => config, now: () => NOW });
    const get = (path: string) => new Request(`${ORIGIN}${path}`, { headers: { host: "portal.test", "sec-fetch-site": "same-origin" } });
    const phone = await quietly(() => handleLeadPhoneSearch(get("/api/onboarding/contacts/phone?q=%2B1%20202%20555%200147"), deps()));
    assert.deepEqual(await phone.json(), { matches: [{ id: "lead-1", email: "paul@example.test", firstName: "Paul", lastName: "Player" }] });
    assert.equal((await quietly(() => handleLeadPhoneSearch(get("/api/onboarding/contacts/phone?q=Paul"), deps()))).status, 400);
    const lead = await (await quietly(() => handleLeadPrefill(get("/api/onboarding/contacts/lead?id=lead-1"), deps()))).json() as { lead: Record<string, string> };
    assert.equal(lead.lead.level, "Mid pro"); assert.equal(lead.lead.country, "US"); assert.ok(!JSON.stringify(lead).includes("private"));
    assert.equal((await quietly(() => handleLeadPrefill(get("/api/onboarding/contacts/lead?id=nope"), deps()))).status, 404);
    assert.equal((await quietly(() => handleLeadPrefill(get("/api/onboarding/contacts/lead?id=bad%20id"), deps()))).status, 400);
    assert.equal((await quietly(() => handleLeadPrefill(get("/api/onboarding/contacts/lead?id=lead-1"), deps(null)))).status, 401);
    assert.equal((await quietly(() => handleLeadPrefill(get("/api/onboarding/contacts/lead?id=lead-1"), deps({ ...CLOSER, role: "player" })))).status, 403);
    assert.equal((await quietly(() => handleLeadPrefill(new Request(`${ORIGIN}/api/onboarding/contacts/lead?id=lead-1`, { headers: { "sec-fetch-site": "cross-site" } }), deps()))).status, 403);
  } finally { await proxy.dispose(); }
});
