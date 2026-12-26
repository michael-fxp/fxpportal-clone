import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { leadApplication } from "../src/lib/lead-application";
import type { GhlContact } from "../src/lib/players";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { LEAD_RATE_LIMIT, handleLeadPrefill } from "../src/server/onboarding-contacts";
import type { OnboardingActor } from "../src/server/onboarding";
import { openPortalDb } from "./portal-db";

/* Issue #792: what the server sends a closer about the picked lead. The whole response is compared, so a field that is new in GHL is absent until it is on the list. */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-12-26T02:00:00Z");
const CLOSER: OnboardingActor = { id: "closer-1", email: "closer@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Cara Closer" };
type Fixture = { key: string; name: string; type: string };
/** Every custom field of the location (names, keys and types only), and two that somebody adds later. */
const LOCATION: Fixture[] = [...JSON.parse(readFileSync(new URL("./fixtures/ghl-fields.json", import.meta.url), "utf8")) as Fixture[],
  { key: "contact.new_staff_note", name: "New Staff Note", type: "TEXT" }, { key: "contact.old_form_current_club", name: "Old form > Current Club", type: "TEXT" }];
const FIELDS = LOCATION.map(field => ({ id: `id:${field.key}`, name: field.name, fieldKey: field.key, dataType: field.type }));
/** A value that names its field, so a leak shows which one. */
const mark = (key: string) => `<${key.replace("contact.", "")}>`;
const EVERYTHING = {
  id: "lead-1", type: "player", firstName: "Ana", lastName: "Player", email: "ana@example.test", phone: "+447700900123", country: "GB", dateOfBirth: "2001-04-05", tags: ["<tag>"], source: "<source>", assignedTo: "<assigned>",
  attributionSource: { url: "<attribution>" }, notes: "<notes>", companyName: "<company>", customFields: LOCATION.map(({ key }) => ({ id: `id:${key}`, value: mark(key) })),
};

async function withLead(contact: unknown, run: (call: (options?: { id?: string; actor?: OnboardingActor | null; headers?: Record<string, string>; status?: number }) => Promise<Response>, lines: string[], ghlCalls: string[]) => Promise<void>) {
  resetFieldCache();
  const { proxy, database } = await openPortalDb(), log = console.log, error = console.error, lines: string[] = [], ghlCalls: string[] = [];
  console.log = console.error = (...args: unknown[]) => { lines.push(args.join(" ")); };
  try {
    await run(async ({ id = "lead-1", actor = CLOSER, headers = {}, status } = {}) => {
      const fetchImpl = (async (input: string | URL | Request) => {
        const { pathname } = new URL(String(input));
        ghlCalls.push(pathname);
        if (status) return new Response("<upstream>", { status });
        if (pathname.endsWith("/customFields")) return Response.json({ customFields: FIELDS });
        return pathname === "/contacts/lead-1" ? Response.json({ contact }) : new Response("missing", { status: 404 });
      }) as typeof fetch;
      const config: GhlConfig = { token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" };
      return handleLeadPrefill(new Request(`${ORIGIN}/api/onboarding/contacts/lead?id=${id}&regions=target`, { headers: { host: "portal.test", "sec-fetch-site": "same-origin", ...headers } }),
        { database, session: async () => actor, ghl: async () => config, now: () => NOW });
    }, lines, ghlCalls);
  } finally { console.log = log; console.error = error; resetFieldCache(); await proxy.dispose(); }
}

test("AC3, AC4, AC5: with every GHL field filled in, the whole response holds the allowed fields only", async () => {
  await withLead(EVERYTHING, async (call, lines) => {
    const response = await call(), body = await response.json() as { lead: Record<string, unknown>; application: unknown };
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(Object.keys(body), ["lead", "application"]);
    const row = (label: string, key: string) => ({ label, text: mark(key) });
    assert.deepEqual(body.application, [
      { title: "Contact", rows: [
        { label: "Name", text: "Ana Player" }, { label: "Email", text: "ana@example.test" }, { label: "Phone", text: "+447700900123" },
        row("WhatsApp number", "whatsapp_number"), row("Other WhatsApp number", "alternative_whats_app_number"), row("Instagram", "instagram_handle"),
        { label: "Country", text: "United Kingdom" }, row("Lives in", "current_country_of_residence"), { label: "Date of birth", text: "5 Apr 2001" },
      ] },
      { title: "Football background", rows: [
        row("Current club", "current_club"), row("Contract ends", "contract_expiry_date"), row("Current level", "application_playing_level"),
        row("Primary position", "primary_position"), row("Secondary position", "secondary_position"), row("Positions", "positions"),
        row("Preferred foot", "preferred_foot"), row("Height (cm)", "height_cm"), row("Weight (kg)", "weight_kg"),
        row("Previous club", "previous_club_name"), row("Previous club's country", "previous_country_club"), row("Years there", "inclusive_years"),
        row("Video link", "application_video_link"), row("Highlights or match footage", "highlight_video_or_match_footage_link_optional"), row("Highlights video status", "highlights_video_status"),
        row("Transfermarkt", "transfermarkt_link"), row("Playing history", "playing_level_information"), row("Top 3 achievements", "achievements"),
        row("Playing style", "how_would_you_describe_your_playing_style"), row("Strongest quality", "what_are_your_strongest_football_qualities"),
        row("Role in the team", "what_role_do_you_normally_perform_for_your_team"), row("How a coach or teammate describes them", "how_would_a_coach_or_teammate_describe_you"),
      ] },
      { title: "Useful on the call", rows: [
        row("Age band", "application_age_band"), row("Passports", "passport_countries"), row("EU passport through family", "eu_passport_eligibility"), row("Visas", "visas_held"),
        row("Ready to move", "transfer_timeline"), row("Available from", "available_date"),
        row("Preferred countries", "countries_preferred"), row("Preferred region", "preferred_region"), row("Countries already tried", "countries_already_tried"),
        row("Why they apply now", "application_motivation"), row("What holds their career back", "career_bottleneck"), row("Purpose of the next move", "next_move_purpose"),
        row("Languages", "languages_spoken"), row("Education", "education"), row("Their question for the call", "call_question"),
      ] },
    ]);
    // The prefill part (#334, #455) has its own table of sources. With both parts, these are all the marks the browser gets; the parent's details and the story fill the form.
    const sent = new Set([...JSON.stringify(body).matchAll(/<([a-z_0-9]+)>/g)].map(match => match[1])), shown = new Set([...JSON.stringify(body.application).matchAll(/<([a-z_0-9]+)>/g)].map(match => match[1]));
    assert.deepEqual([...sent].filter(key => !shown.has(key)).sort(), ["list_of_passports", "parent_email", "parent_name", "parent_phone_number", "passport", "passports_held", "story_picked"]);
    for (const line of lines) assert.doesNotMatch(line, /Ana|example\.test|7700|<|lead-1/, "no name, answer or id in the logs");
  });
});

test("AC5: the names the owner keeps from closers are not on the list, whatever GHL holds", () => {
  const text = JSON.stringify(leadApplication(EVERYTHING as unknown as GhlContact, FIELDS));
  const secret = LOCATION.map(({ key }) => key.replace("contact.", "")).filter(key => /invest|fund|payment|paid|budget|income|currency|commitment|college|referral|utm|attribution|assigned|closer|route|tags|gate|brief|note|sponsor|setter|webinar|portal|program|partner|review|consent|timezone|ip_based/.test(key));
  assert.ok(secret.length > 60, `the location has such fields (${secret.length})`);
  assert.deepEqual(secret.filter(key => text.includes(`<${key}>`)), []);
});

test("AC3: empty answers are left out; dates and lists read as text; only an http(s) address becomes a link; nothing at all gives no sections", () => {
  const read = (values: Record<string, unknown>, contact: Record<string, unknown> = {}) =>
    leadApplication({ id: "lead-1", customFields: Object.entries(values).map(([key, value]) => ({ id: `id:contact.${key}`, value })), ...contact } as GhlContact, FIELDS).flatMap(section => section.rows);
  assert.deepEqual(leadApplication({ id: "lead-1" }, FIELDS), []);
  assert.deepEqual(leadApplication({ id: "lead-1", customFields: [{ id: "id:contact.current_club", value: "FC Test" }] }, []), [], "a location without the field list");
  assert.deepEqual(read({ current_club: "  ", education: "", primary_position: [], height_cm: 181, primary: "x" }), [{ label: "Height (cm)", text: "181" }]);
  assert.deepEqual(read({ primary_position: ["CM (8)", "CDM"], contract_expiry_date: Date.UTC(2027, 5, 30), available_date: "2027-01-02" }),
    [{ label: "Contract ends", text: "30 Jun 2027" }, { label: "Primary position", text: "CM (8), CDM" }, { label: "Available from", text: "2 Jan 2027" }]);
  assert.deepEqual(read({ contract_expiry_date: "next summer" }), [{ label: "Contract ends", text: "next summer" }]);
  assert.deepEqual(read({ education: { url: "https://files.example.test/a.pdf" } }), [], "a file upload has no text");
  assert.deepEqual(read({ passports_held: "Italy" }), [{ label: "Passports", text: "Italy" }], "the next source when the first is empty");
  assert.deepEqual(read({ application_video_link: "https://video.example.test/ana" }), [{ label: "Video link", text: "https://video.example.test/ana", href: "https://video.example.test/ana" }]);
  for (const text of ["javascript:alert(1)", "data:text/html,x", "ftp://example.test/a", "I will send it later", "video.example.test/ana"]) assert.deepEqual(read({ application_video_link: text }), [{ label: "Video link", text }]);
  assert.deepEqual(read({ current_club: "https://club.example.test" }), [{ label: "Current club", text: "https://club.example.test" }], "an address in another answer stays text");
});

test("AC9: a caller who may not use the form gets no field and GHL is not asked; the lead read keeps every check it had", async () => {
  await withLead(EVERYTHING, async (call, lines, ghlCalls) => {
    const refused = async (options: Parameters<typeof call>[0], status: number) => {
      const response = await call(options), text = await response.text();
      assert.equal(response.status, status, text);
      assert.deepEqual(Object.keys(JSON.parse(text) as object), ["error"]);
      assert.doesNotMatch(text, /Ana|example\.test|</);
      assert.equal(response.headers.get("cache-control"), "no-store");
    };
    await refused({ actor: null }, 401);
    await refused({ actor: { ...CLOSER, status: "suspended" } }, 401);
    for (const role of ["player", "guardian", "staff"] as const) await refused({ actor: { ...CLOSER, role } }, 403);
    await refused({ actor: { ...CLOSER, mustChangePassword: true } }, 403);
    await refused({ headers: { "sec-fetch-site": "cross-site" } }, 403);
    await refused({ headers: { origin: "https://evil.test" } }, 403);
    await refused({ id: "../users" }, 400);
    assert.deepEqual(ghlCalls, []);
    await refused({ id: "lead-2" }, 404);
    await refused({ status: 403 }, 502);
    for (const line of lines) assert.doesNotMatch(line, /Ana|example\.test|<|lead-/);
  });
});

test("AC9: the lead read stays limited to its hourly count per account", async () => {
  await withLead({ id: "lead-1", firstName: "Ana" }, async call => {
    for (let count = 0; count < LEAD_RATE_LIMIT; count++) assert.equal((await call({ id: "lead-2" })).status, 404);
    assert.equal((await call()).status, 429);
  });
});

test("the reason for applying is shown with each of the form's four answers; the CV form's free text and Transfer Delay Reason are never sent", () => {
  const field = (key: string) => ({ id: key, name: key, fieldKey: `contact.${key}`, dataType: "TEXT" });
  const read = (values: Record<string, string>) => leadApplication({ id: "lead-1", customFields: Object.entries(values).map(([id, value]) => ({ id, value })) } as GhlContact, Object.keys(values).map(field));
  for (const answer of ["I've been told to keep performing and the move will come, it hasn't", "I've messaged clubs myself and heard nothing back", "I've paid an agent or an academy before and got nothing out of it", "My season or programme is ending and I've got no next step lined up"]) {
    assert.deepEqual(read({ application_motivation: answer }), [{ title: "Useful on the call", rows: [{ label: "Why they apply now", text: answer }] }]);
  }
  assert.deepEqual(read({ is_there_anything_else_that_should_be_highlighted: "Six months out after surgery", transfer_delay_reason: "Saving up" }), []);
});
