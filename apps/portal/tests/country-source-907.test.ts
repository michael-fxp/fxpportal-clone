import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { LeadSession, leadFilled, leadSetup, resetForLead } from "../src/lib/lead-prefill";
import { emptyAnswers } from "../src/lib/onboarding";
import { emptySetup, validateSetup } from "../src/lib/payment-plan";
import { RESIDENCE_FIELD_ID, countryZone, leadPrefill } from "../src/lib/registration";
import type { LeadPrefill } from "../src/lib/registration";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { handleLeadPrefill } from "../src/server/onboarding-contacts";
import type { OnboardingActor } from "../src/server/onboarding";
import { profileFields } from "../src/server/shortlist-form";
import type { ContactProfile } from "../src/server/shortlist-form";
import { openPortalDb } from "./portal-db";

/*
 * Issue #907: Onboard Player takes the Country from the residence answer, else from the phone's country code, else leaves it blank. GHL's standard Country is mostly the
 * location's default (Cyprus), so it never fills the form or the Shortlist form's Residence. Made-up leads only.
 */
const NOW = Date.parse("2026-12-31T02:00:00Z"), TODAY = "2026-12-31";
const FIELDS = (JSON.parse(readFileSync(new URL("./fixtures/ghl-fields.json", import.meta.url), "utf8")) as { key: string; name: string; type: string }[])
  .map(field => ({ id: field.key === "contact.current_country_of_residence" ? RESIDENCE_FIELD_ID : field.key, name: field.name, fieldKey: field.key, dataType: field.type }));

type Case = { name: string; country?: string; residence?: string; phone?: string; whatsapp?: string; expected: [country: string, source: string] };
const contactOf = ({ country, residence, phone, whatsapp }: Case) => ({
  id: "lead-1", firstName: "Ana", lastName: "Verify", email: "ana@example.test", ...(country ? { country } : {}), ...(phone ? { phone } : {}),
  customFields: [...(residence ? [{ id: RESIDENCE_FIELD_ID, value: residence }] : []), ...(whatsapp ? [{ id: "contact.whatsapp_number", value: whatsapp }] : [])],
});
const CASES: Case[] = [
  { name: "AC1: the residence answer, not GHL's CY", country: "CY", residence: "United States", phone: "+12025550147", expected: ["US", "application"] },
  { name: "AC4: the residence answer, not GHL's IE", country: "IE", residence: "United States", expected: ["US", "application"] },
  { name: "the residence answer before the phone", country: "CY", residence: "Germany", phone: "+353871234567", expected: ["DE", "application"] },
  { name: "a player who answers Cyprus lives in Cyprus", country: "CY", residence: "Cyprus", phone: "+12025550147", expected: ["CY", "application"] },
  { name: "AC6: a US phone", country: "CY", phone: "+12025550147", expected: ["US", "phone"] },
  { name: "AC7: an Irish phone", country: "CY", phone: "+353871234567", expected: ["IE", "phone"] },
  { name: "AC8: +44 is its main country", country: "CY", phone: "+447700900123", expected: ["GB", "phone"] },
  { name: "AC9: a Canadian area code", country: "CY", phone: "+14165550147", expected: ["CA", "phone"] },
  { name: "+7 7xx is Kazakhstan", phone: "+77172555010", expected: ["KZ", "phone"] },
  { name: "+7 6xx is Kazakhstan", phone: "+76172555010", expected: ["KZ", "phone"] },
  { name: "+7 is Russia otherwise", phone: "+74955550147", expected: ["RU", "phone"] },
  { name: "+262 639 is Mayotte", phone: "+262639123456", expected: ["YT", "phone"] },
  { name: "+262 is Réunion otherwise", phone: "+262692123456", expected: ["RE", "phone"] },
  { name: "+358 18 is Åland", phone: "+35818123456", expected: ["AX", "phone"] },
  { name: "+358 is Finland otherwise", phone: "+358401234567", expected: ["FI", "phone"] },
  { name: "+599 7 is the Caribbean Netherlands", phone: "+5997171234", expected: ["BQ", "phone"] },
  { name: "+599 9 is Curaçao", phone: "+59995181234", expected: ["CW", "phone"] },
  { name: "AC10: a residence answer that names no country", country: "CY", residence: "N/A", phone: "+353871234567", expected: ["IE", "phone"] },
  { name: "the WhatsApp number the form shows, before the standard phone", country: "CY", whatsapp: "+353871234567", phone: "+12025550147", expected: ["IE", "phone"] },
  { name: "AC11: no answer and no phone", country: "CY", expected: ["", ""] },
  { name: "AC12: a phone with no country code", country: "CY", phone: "07700900123", expected: ["", ""] },
  { name: "AC12: a +1 area code of another country (Jamaica)", country: "CY", phone: "+18765550147", expected: ["", ""] },
  { name: "AC12: a +1 area code of no country (toll-free)", country: "CY", phone: "+18005550147", expected: ["", ""] },
  { name: "a country code with no number after it", country: "CY", phone: "+353", expected: ["", ""] },
];

test("the country and its source: the residence answer, else the phone, else blank; GHL's Country is never used", () => {
  for (const item of CASES) {
    const lead = leadPrefill(contactOf(item), FIELDS);
    assert.deepEqual([lead.country, lead.countrySource], item.expected, item.name);
    assert.equal(leadFilled(lead, new LeadSession()).includes("country"), !!item.expected[0], `${item.name}: tagged only when filled`);
  }
});

test("AC2, AC3: the currency and the deadline's time zone follow the residence answer; a blank country leaves the currency to the closer", () => {
  const setupOf = (item: Case) => {
    const start = resetForLead({ answers: emptyAnswers(), setup: { ...emptySetup(), expiryPreset: "48h", payerIsPlayer: "yes" } }, TODAY, "lead-1").setup;
    return leadSetup(start, leadPrefill(contactOf(item), FIELDS), new LeadSession(), { nowMs: NOW, today: TODAY });
  };
  const us = setupOf(CASES[0]), blank = setupOf({ name: "blank", country: "CY", expected: ["", ""] });
  assert.deepEqual([us.country, us.currency, countryZone(us.country)], ["US", "USD", "America/New_York"]);
  assert.deepEqual([blank.country, blank.currency], ["", ""]);
  const checked = validateSetup(blank, TODAY, NOW);
  assert.equal(checked.ok ? "" : checked.errors.country, "Choose the player's country.", "AC13");
});

test("AC16, AC17: the lead endpoint answers the same country and source, and only reads from GHL", async () => {
  const actor: OnboardingActor = { id: "closer-1", email: "closer@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Cara Closer" };
  const methods: string[] = [], log = console.log;
  const { proxy, database } = await openPortalDb();
  console.log = () => undefined;
  try {
    for (const item of CASES) {
      resetFieldCache();
      const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
        methods.push(init?.method ?? "GET");
        return Response.json(String(input).includes("/customFields") ? { customFields: FIELDS } : { contact: contactOf(item) });
      }) as typeof fetch;
      const config: GhlConfig = { token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" };
      const request = new Request("https://portal.test/api/onboarding/contacts/lead?id=lead-1&regions=target", { headers: { host: "portal.test", "sec-fetch-site": "same-origin" } });
      const body = await (await handleLeadPrefill(request, { database, session: async () => actor, ghl: async () => config, now: () => NOW })).json() as { lead: LeadPrefill };
      assert.deepEqual([body.lead.country, body.lead.countrySource], item.expected, item.name);
    }
    assert.deepEqual([...new Set(methods)], ["GET"]);
  } finally { console.log = log; resetFieldCache(); await proxy.dispose(); }
});

test("AC15: the Shortlist form's Residence is the player's answer, or blank; never GHL's Country", () => {
  const profile = (item: Case) => ({ player: { email: "ana@example.test", phone: "" }, contact: contactOf(item), fields: FIELDS }) as unknown as ContactProfile;
  assert.equal(profileFields(profile({ name: "answered", country: "CY", residence: "Italy", expected: ["", ""] }), "").residence, "Italy");
  assert.equal(profileFields(profile({ name: "no answer", country: "CY", expected: ["", ""] }), "").residence, "");
});
