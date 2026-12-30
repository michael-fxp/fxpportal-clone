import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import {
  FREE_AGENT_CLUB, SHORTLIST_CARD, SHORTLIST_ERRORS, changedFields, fullMatchUrl, formCounts, formStatusLine, parseShortlistAnswers, shortlistDraft, shortlistPrefill, transfermarktUrl, shortlistNoticeHref } from "../src/lib/shortlist-form";
import type { ShortlistAnswers, ShortlistSources, ShortlistView } from "../src/lib/shortlist-form";
import { shortlistCleanupSql } from "../src/lib/shortlist-cleanup";
import { ShortlistFormCard } from "../src/components/shortlist-form-card";
import { ShortlistAdminCard, notShortlistedWhy } from "../src/components/shortlist-admin-card";
import { ShortlistForm, ShortlistFormPage } from "../src/components/shortlist-form";
import { copiedProfile } from "../src/server/ghl-copy";
import { countedDatabase } from "../src/server/d1-query-count";
import { paidHome } from "../src/server/paid-home";
import { postEntries } from "../src/server/payments-ledger";
import { anonymisePlayer, exportPlayerData } from "../src/server/privacy";
import { adminShortlist, contactYoutube, formByPayment, shownVideo } from "../src/server/shortlist";
import { formKeyOf, ownShortlistCard } from "../src/server/shortlist-form";
import { markTooFewClips } from "../src/server/too-few-clips";
import { runEffectRoute } from "../src/server/effect-http";
import { accountForContact } from "../src/server/player-stage";
import {
  CONTACT_QUERY_RESERVE, FORM_RATE_LIMIT, GRANDFATHER_CRON, GRANDFATHER_CURSOR_KEY, GRANDFATHER_DONE_KEY, SHORTLIST_NOTICE_KIND, VIDEO_CHANGED, VIDEO_FIRST, adminShortlistForm,
  adminShortlistFormRoute, playerShortlistRoute, readShortlistForm, runShortlistGrandfather, shortlistFormAccess,
} from "../src/server/shortlist-form";
import type { OwnContact } from "../src/server/own-contact";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { POST as grandfatherRoute } from "../src/app/api/shortlist/grandfather/route";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #702: the Shortlist form in the portal. The parser's rules, the prefill, the player and admin routes (access, 404 while off, D1 only, the event log, the bell notice once),
 * the YouTube link kept in step with #701, the shortlisted rule with the form, the grandfathering job, anonymise and the e2e cleanup, and the cards. Made-up players and links.
 */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-12-22T10:00:00Z"), ZONE = "Europe/London", ORIGIN = "http://localhost:3000";
const ADMIN = { id: "admin-1", role: "admin", status: "active" }, ADMIN_2 = { id: "admin-2", role: "admin", status: "active" };
const RECRUITER = { id: "staff-1", role: "staff", status: "active", hubs: ["recruitment"] };
const LINK = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const render = (element: React.ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: { refresh: () => undefined } as never }, element));
const request = (path: string, method: string, body?: unknown, origin = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin, host: "localhost:3000", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
/** Issue #769: a save carries its page's key (account, contact, shown video), as the browser sends it; a body with its own `formKey` is sent as it is. */
const keyed = async (database: D1Database, body: unknown, accountId: string, contactId: string) => (body && typeof body === "object" && !("formKey" in body)
  ? { ...body, formKey: await formKeyOf(accountId, contactId, await shownVideo(database, contactId)) } : body);
/** An admin's save carries the key and version of the Edit window, opened just before it. */
const adminKeyed = async (database: D1Database, body: unknown, contactId: string) => {
  const accountId = await accountForContact(database, contactId);
  if (!accountId || !body || typeof body !== "object" || "formKey" in body) return body;
  const { edit } = await adminShortlistForm(database, contactId, accountId);
  return { ...body, formKey: edit.formKey, version: edit.version };
};
const count = async (database: D1Database, sql: string, ...values: unknown[]) => (await database.prepare(sql).bind(...values).first<{ n: number }>())?.n ?? 0;

/** A complete, valid set of answers. */
const VALID = {
  freeAgent: false, currentClub: "FC Madeup", contractExpiry: "2027-06-30", passports: ["IT", "US"], noVisa: false, visasHeld: "US F-1 student visa", visaExpiry: "2027-05-01",
  positions: ["ST", "RW"], availableDate: "2027-01-15", countryPreferences: ["ES", "PT"], videoHighlight: "https://youtu.be/dQw4w9WgXcQ", fullMatch: "https://www.dropbox.com/s/abc/match.mp4",
  transfermarkt: "https://www.transfermarkt.com/made-up/profil/spieler/1",
};

/* ---------- The rules (one parser for the browser and the server) ---------- */

test("parser: a complete form passes; the video link is stored in the #701 form", () => {
  const parsed = parseShortlistAnswers(VALID);
  assert.ok(parsed.ok);
  assert.equal(parsed.answers.videoHighlight, LINK);
  assert.deepEqual(parsed.answers.positions, ["ST", "RW"]);
});

test("parser: Free Agent makes Current Club and Contract Expiry optional, drops them, and saves the club as Free agent", () => {
  const missing = parseShortlistAnswers({ ...VALID, currentClub: "", contractExpiry: "" });
  assert.ok(!missing.ok);
  assert.deepEqual([missing.errors.currentClub, missing.errors.contractExpiry], [SHORTLIST_ERRORS.currentClub, SHORTLIST_ERRORS.contractExpiry]);
  const placeholder = parseShortlistAnswers({ ...VALID, currentClub: "N/A" });
  assert.ok(!placeholder.ok && placeholder.errors.currentClub === SHORTLIST_ERRORS.clubPlaceholder, "a placeholder club asks for Free agent");
  const free = parseShortlistAnswers({ ...VALID, freeAgent: true, currentClub: "Old club", contractExpiry: "nonsense" });
  assert.ok(free.ok);
  assert.deepEqual([free.answers.currentClub, free.answers.contractExpiry], [FREE_AGENT_CLUB, ""]);
});

test("parser: I don't hold a visa makes Visas Held and Visa Expiry optional and drops them", () => {
  const missing = parseShortlistAnswers({ ...VALID, visasHeld: "", visaExpiry: "2027-02-30" });
  assert.ok(!missing.ok);
  assert.deepEqual([missing.errors.visasHeld, missing.errors.visaExpiry], [SHORTLIST_ERRORS.visasHeld, SHORTLIST_ERRORS.visaExpiry], "30 Feb is not a day");
  const none = parseShortlistAnswers({ ...VALID, noVisa: true, visasHeld: "Something", visaExpiry: "2027-01-01" });
  assert.ok(none.ok);
  assert.deepEqual([none.answers.visasHeld, none.answers.visaExpiry], ["", ""]);
});

test("parser: passports 1 to 5 from the list; positions with the onboarding rules; available date and countries required", () => {
  const errors = (patch: Record<string, unknown>) => { const parsed = parseShortlistAnswers({ ...VALID, ...patch }); return parsed.ok ? {} : parsed.errors; };
  assert.equal(errors({ passports: [] }).passports, SHORTLIST_ERRORS.passports);
  assert.equal(errors({ passports: ["IT", "US", "ES", "PT", "FR", "DE"] }).passports, SHORTLIST_ERRORS.passports, "six is too many");
  assert.equal(errors({ passports: ["XX"] }).passports, SHORTLIST_ERRORS.passports, "not a country");
  assert.equal(errors({ positions: [] }).positions, SHORTLIST_ERRORS.positions, "primary required");
  assert.match(String(errors({ positions: ["GK", "ST"] }).positions), /GK and ST cannot go together/);
  assert.match(String(errors({ positions: ["ST", "CB", "CM", "LB"] }).positions), /Pick up to 3 positions/);
  assert.equal(errors({ positions: ["ST", "Striker"] }).positions, "Pick the positions from the list.");
  assert.deepEqual(errors({ positions: ["ST"] }), {}, "secondary is optional");
  assert.deepEqual(errors({ positions: ["CB", "RW", "LW"] }), {}, "LW and RW share a slot");
  assert.equal(errors({ availableDate: "" }).availableDate, SHORTLIST_ERRORS.availableDate);
  assert.equal(errors({ countryPreferences: [] }).countryPreferences, SHORTLIST_ERRORS.countryPreferences);
  assert.equal(errors({ countryPreferences: ["ES", "ZZ"] }).countryPreferences, SHORTLIST_ERRORS.countryPreferences);
});

test("parser: the video highlight is YouTube only; Full Match is any https link; Transfermarkt must be a transfermarkt site; both optional", () => {
  const errors = (patch: Record<string, unknown>) => { const parsed = parseShortlistAnswers({ ...VALID, ...patch }); return parsed.ok ? {} : parsed.errors; };
  for (const video of ["", "https://vimeo.com/1", "http://youtu.be/dQw4w9WgXcQ", "https://www.youtube.com/channel/UCabcdefghijklmnopqrstu"]) assert.equal(errors({ videoHighlight: video }).videoHighlight, SHORTLIST_ERRORS.videoHighlight, video);
  assert.deepEqual(errors({ fullMatch: "", transfermarkt: "" }), {}, "both optional");
  for (const link of ["http://www.dropbox.com/x", "dropbox.com/x", "javascript:alert(1)", "https://user:pass@example.com/x"]) assert.equal(errors({ fullMatch: link }).fullMatch, SHORTLIST_ERRORS.fullMatch, link);
  for (const link of ["https://www.transfermarkt.de/x", "https://transfermarkt.co.uk/x", "https://www.transfermarkt.com.tr/x"]) assert.ok(transfermarktUrl(link), link);
  for (const link of ["https://transfermarkt.fake.com/x", "https://nottransfermarkt.com/x", "http://www.transfermarkt.com/x", "https://www.transfermarkt.com.evil.io/x"]) assert.equal(errors({ transfermarkt: link }).transfermarkt, SHORTLIST_ERRORS.transfermarkt, link);
});

test("draft and log: stored JSON is read leniently; the log names the changed fields only", () => {
  assert.deepEqual(shortlistDraft({ passports: ["it", 4, "", "IT"], freeAgent: "yes", positions: ["st", "XX"] }).passports, ["IT"]);
  assert.equal(shortlistDraft({ freeAgent: "yes" }).freeAgent, false, "only a real true ticks");
  assert.deepEqual(shortlistDraft({ positions: ["st", "XX"] }).positions, ["ST"]);
  const answers = (parseShortlistAnswers(VALID) as { answers: ShortlistAnswers }).answers;
  assert.deepEqual(changedFields(answers, { ...answers, availableDate: "2027-02-01", passports: ["IT"] }), ["passports", "availableDate"]);
});

test("prefill: onboarding first, then the contact; Free Agent pre-ticked for a blank or placeholder club; GHL dates read; bad links left out", () => {
  const sources: ShortlistSources = {
    club: "FC Madeup", tmUrl: "https://www.transfermarkt.com/made-up", youtube: "https://youtu.be/dQw4w9WgXcQ",
    onboarding: { positions: ["CB", "CDM"], passports: ["IT"], targetCountry: "es" },
    ghl: { positions: ["Striker"], passports: "Brazil", preferredCountries: "Portugal, Narnia", contractExpiry: Date.parse("2027-06-30T00:00:00Z"), visasHeld: ["Schengen"], availableDate: "2027-01-15" },
  };
  const filled = shortlistPrefill(sources);
  assert.deepEqual([filled.freeAgent, filled.currentClub, filled.positions, filled.passports, filled.countryPreferences], [false, "FC Madeup", ["CB", "CDM"], ["IT"], ["ES", "PT"]]);
  assert.deepEqual([filled.contractExpiry, filled.visasHeld, filled.availableDate, filled.videoHighlight, filled.transfermarkt], ["2027-06-30", "Schengen", "2027-01-15", LINK, "https://www.transfermarkt.com/made-up"]);
  const fallback = shortlistPrefill({ ...sources, club: "none", tmUrl: "https://example.com/me", onboarding: { positions: [], passports: [], targetCountry: null } });
  assert.deepEqual([fallback.freeAgent, fallback.currentClub, fallback.contractExpiry, fallback.positions, fallback.passports, fallback.transfermarkt], [true, "", "", ["ST"], ["BR"], ""]);
  assert.equal(shortlistPrefill({ ...sources, club: "" }).freeAgent, true, "a blank club");
});

/* ---------- The player's page: the saved answers and the form ---------- */

const answersOf = (patch: Record<string, unknown> = {}) => { const parsed = parseShortlistAnswers({ ...VALID, ...patch }); assert.ok(parsed.ok); return parsed.answers; };
const viewOf = (patch: Partial<ShortlistView> = {}): ShortlistView => ({
  profile: { firstName: "Made", lastName: "Up", email: "made-up@example.test", dateOfBirth: "2004-03-14", whatsapp: "+12025550100", residence: "Italy", cvUrl: "" },
  answers: answersOf(), saved: true, submittedAt: "2026-12-22T10:00:00Z", grandfatheredAt: null, updatedAt: null, ...patch,
});
const plain = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|").replaceAll("&amp;", "&").replaceAll("&#x27;", "'");

test("submitted view: three cards, the date, the primary position first, the visa with its end date, and only the links that were given", () => {
  const html = render(createElement(ShortlistFormPage, { view: viewOf() })), shown = plain(html);
  for (const part of ["|Submitted on 22 Dec 2026|", "|Edit|", "|Edit answers|", "|Club & availability|Active|", "|Current club|FC Madeup|", "|Contract expiry|30 Jun 2027|", "|Available date|15 Jan 2027|", "|Preferences|Spain, Portugal|",
    "|1|ST · Primary|2|RW|", "|Passports held|Italy, United States|", "|Visas held|US F-1 student visa, expires 1 May 2027|", "|Video highlight|youtube.com/watch?v=dQw4w9WgXcQ|", "|Full match link|", "|Transfermarkt link|"]) assert.ok(shown.includes(part), part);
  assert.equal(html.match(/<h1/g)?.length, 1);
  assert.ok(!html.includes("<form"), "read only until Edit");
  const free = plain(render(createElement(ShortlistFormPage, { view: viewOf({ answers: answersOf({ freeAgent: true, noVisa: true, fullMatch: "", transfermarkt: "", positions: ["LW", "RW", "ST"] }) }) })));
  for (const part of ["|Club & availability|Free agent|", "|Contract expiry|\u2014|", "|Visas held|None|", "|1|LW · Primary|1|RW|2|ST|"]) assert.ok(free.includes(part), part);
  assert.ok(!free.includes("Full match link") && !free.includes("Transfermarkt link"));
});

test("first submit: the form with Submit, no Back or Cancel; a grandfathered player gets the notice", () => {
  const first = plain(render(createElement(ShortlistFormPage, { view: viewOf({ submittedAt: null }) })));
  assert.ok(first.includes("|Shortlist form|") && first.includes("|Submit|"));
  for (const part of ["|Back|", "|Cancel|", "Submitted on", "We copied your earlier answers"]) assert.ok(!first.includes(part), part);
  assert.ok(plain(render(createElement(ShortlistFormPage, { view: viewOf({ submittedAt: null, grandfatheredAt: "2026-12-20T10:00:00Z" }) }))).includes("|We copied your earlier answers|"));
});

test("the form: the profile summary with the rest in a disclosure, the counters, the CV pill, and the staff version with no profile link", () => {
  const form = (patch: Partial<ShortlistView>, audience: "player" | "admin" = "player") => render(createElement(ShortlistForm, { view: viewOf(patch), endpoint: "/x", audience, submitLabel: "Save changes", onCancel: () => undefined }));
  const html = form({}), shown = plain(html);
  for (const part of ["|Name|Made Up|WhatsApp|+12025550100|Email|made-up@example.test|", "|More profile fields (DOB, Residence)|", "|Date of birth|14 Mar 2004|Country of residence|Italy|", "2 / 5 max", "2 / 3 slots", "2 / 10 max", "|CV: Not approved yet|", "|Save changes|", "|Cancel|"]) assert.ok(shown.replace(/<!-- -->/g, "").includes(part), part);
  assert.match(html, /<details class="form-disclosure"><summary/);
  assert.ok(html.includes('href="/player/profile"'));
  assert.match(form({ profile: { ...viewOf().profile, cvUrl: "/api/player/cv/file" } }), /<a [^>]*href="\/api\/player\/cv\/file" target="_blank" rel="noopener noreferrer">CV: Approved/);
  const staff = form({}, "admin");
  assert.ok(plain(staff).includes("|Player details|") && !staff.includes('href="/player/profile"'));
  assert.ok(!plain(form({ answers: answersOf({ freeAgent: true, noVisa: true }) })).includes("Contract expiry date"), "a free agent has no club fields");
});

/* ---------- A paid, live new-flow player with a GHL copy ---------- */

const STATE: SeedState = "funds_received", ACCOUNT = `seed-pay-${STATE}`, CONTACT = seedContactId(STATE), SUBMISSION = seedSubmissionId(STATE);
const FIELDS = [
  ["f-club", "contact.current_club", "Current Club", "TEXT"], ["f-tm", "contact.transfermarkt_link", "Transfermarkt Link", "TEXT"], ["f-contract", "contact.contract_expiry_date", "Contract Expiry Date", "DATE"],
  ["f-visas", "contact.visas_held", "Visas Held", "TEXT"], ["f-avail", "contact.available_date", "Available Date", "DATE"], ["f-pass", "contact.passports_held", "Passports Held", "TEXT"],
  ["f-pref", "contact.preferred_countries", "Preferred Countries", "TEXT"], ["S9fh7lrzRjSccpj0lcie", "contact.current_country_of_residence", "Current Country of Residence", "TEXT"],
  ["f-video", "contact.video_highlight", "Video Highlight", "TEXT"], ["f-full", "contact.full_match_link", "Full Match Link", "TEXT"],
];
/** The #701 link a world starts with; a form save that sends `LINK` changes it. */
const STEP_LINK = "https://www.youtube.com/watch?v=ccccccccccc";

/** `paid: false`: a Split plan with its second half to pay. `youtube`: the #701 link saved on the video step (null: none yet). `ghl`: more GHL custom values on the D1 copy. */
async function world(input: { flag?: boolean; paid?: boolean; live?: boolean; youtube?: string | null; ghl?: Record<string, unknown> } = {}) {
  const opened = await openPortalDb(), { database } = opened;
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(seedPlayerSql(STATE, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-12-27" }));
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('admin-1','Admin One','a1@example.test','admin','active',1,0), ('admin-2','Admin Two','a2@example.test','admin','active',1,0), ('admin-off','Admin Off','a3@example.test','admin','disabled',1,0), ('staff-1','Staff','s1@example.test','staff','active',1,0)").run();
  if (input.paid !== false) await database.prepare(`INSERT INTO payment_plan_extras(submission_id, club_outreach_started_at, profile_live_at) VALUES (?, ?, ?)
    ON CONFLICT(submission_id) DO UPDATE SET club_outreach_started_at = excluded.club_outreach_started_at, profile_live_at = excluded.profile_live_at`).bind(SUBMISSION, "2026-12-01T10:00:00Z", input.live === false ? null : "2026-12-02T10:00:00Z").run();
  else await database.prepare("UPDATE payment_plans SET payment_option = 'split', split_second_minor = 125000 WHERE submission_id = ?").bind(SUBMISSION).run();
  const at = new Date(NOW).toISOString();
  for (const [id, key, name, type] of FIELDS) await database.prepare("INSERT INTO ghl_fields(id, field_key, name, data_type, updated_at) VALUES (?, ?, ?, ?, ?)").bind(id, key, name, type, at).run();
  const copy = {
    id: CONTACT, firstName: "Made", lastName: "Up", email: "pay-funds-received@example.test", phone: "+39 333 000 0000", dateOfBirth: "2004-03-14", country: "IT",
    custom: { "contact.current_club": "FC Madeup", "contact.contract_expiry_date": Date.parse("2027-06-30T00:00:00Z"), "contact.visas_held": "Schengen", "contact.available_date": "2027-01-15",
      "contact.passports_held": "Italy", "contact.preferred_countries": "Spain", "contact.current_country_of_residence": "Italy", "contact.transfermarkt_link": "https://www.transfermarkt.com/made-up",
      ...input.ghl },
  };
  await database.prepare("UPDATE player_contacts SET contact_json = ?, contact_copied_at = ? WHERE contact_id = ?").bind(JSON.stringify(copy), at, CONTACT).run();
  await database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v1', ?, 'Made Up', 'done', ?, ?)").bind(CONTACT, at, at).run();
  const youtube = input.youtube === undefined ? STEP_LINK : input.youtube;
  if (youtube) await database.prepare("INSERT INTO player_video_youtube(video_id, url, set_at, set_by) VALUES ('v1', ?, ?, ?)").bind(youtube, at, ACCOUNT).run();
  if (input.flag !== false) await database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1', 'on', ?) ON CONFLICT(key) DO UPDATE SET value = 'on'").bind(at).run();
  const profile = await copiedProfile(database, CONTACT);
  assert.ok(profile, "the copy reads back");
  const own: OwnContact = { status: "ready", contactId: CONTACT, copiedAt: at, ...profile };
  let clock = NOW;
  const deps = { database, zone: ZONE, now: () => clock, own: async () => own };
  const player = { id: ACCOUNT, role: "player", status: "active" };
  const route = async (method: string, body?: unknown, user: Parameters<typeof playerShortlistRoute>[2] = player, origin = ORIGIN) =>
    playerShortlistRoute(request("/api/player/shortlist", method, method === "PUT" ? await keyed(database, body, user?.id ?? "", CONTACT) : body, origin), deps, user);
  const admin = async (body: unknown, user: Parameters<typeof adminShortlistFormRoute>[2] = ADMIN, contactId = CONTACT, origin = ORIGIN) =>
    adminShortlistFormRoute(request(`/api/players/${contactId}/shortlist`, "PUT", await adminKeyed(database, body, contactId), origin), deps, user, contactId);
  return { ...opened, deps, player, route, admin, tick: (ms: number) => { clock += ms; } };
}

/** Fails the test on any network call: every save path is D1 only (no GHL write). */
async function noNetwork<T>(work: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: unknown) => { throw new Error(`unexpected network call: ${String(input)}`); }) as typeof fetch;
  try { return await work(); } finally { globalThis.fetch = original; }
}

/** The grandfathering's done marker, as the job writes it at the end: from then on the Shortlist needs the form. */
const markGrandfatherDone = (database: D1Database) =>
  database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES (?, ?, ?)").bind(GRANDFATHER_DONE_KEY, new Date(NOW).toISOString(), new Date(NOW).toISOString()).run();

test("routes: 404 while shortlist_v1 is off; the player route needs player.self and, to write, the same origin", async () => {
  const off = await world({ flag: false });
  try {
    assert.equal((await off.route("GET")).status, 404);
    assert.equal((await off.route("PUT", VALID)).status, 404);
    assert.equal((await off.admin(VALID)).status, 404);
    assert.equal(await formByPayment(off.deps, ACCOUNT).then(next => next?.kind), "shortlist", "the form's state is read only behind the setting's routes; payment is unchanged");
  } finally { await off.proxy.dispose(); }
  const s = await world();
  try {
    assert.equal((await s.route("GET", undefined, null)).status, 401);
    assert.equal((await s.route("GET", undefined, ADMIN)).status, 403, "not a player");
    assert.equal((await s.route("PUT", VALID, s.player, "https://evil.example")).status, 403, "cross origin");
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_forms"), 0);
  } finally { await s.proxy.dispose(); }
});

test("player GET: the prefilled form once paid in full; before that GET says it is not open and PUT stores nothing (issue #897)", async () => {
  const s = await world();
  try {
    const body = await (await s.route("GET")).json() as { open: boolean; view: { answers: ShortlistAnswers; saved: boolean; profile: { firstName: string; residence: string; cvUrl: string } } };
    assert.equal(body.open, true);
    assert.equal(body.view.saved, false);
    assert.deepEqual([body.view.profile.firstName, body.view.profile.residence], ["Made", "Italy"], "profile fields read live");
    assert.deepEqual([body.view.answers.currentClub, body.view.answers.contractExpiry, body.view.answers.transfermarkt, body.view.answers.visasHeld], ["FC Madeup", "2027-06-30", "https://www.transfermarkt.com/made-up", "Schengen"]);
  } finally { await s.proxy.dispose(); }
  const unpaid = await world({ paid: false });
  try {
    assert.equal(((await (await unpaid.route("GET")).json()) as { open: boolean }).open, false, "funds in but not paid in full");
    assert.equal((await unpaid.route("PUT", VALID)).status, 409);
    assert.equal(await count(unpaid.database, "SELECT COUNT(*) n FROM shortlist_forms"), 0);
  } finally { await unpaid.proxy.dispose(); }
});

test("player PUT: 400 names every bad field and writes nothing; a valid submit saves to D1 only, logs one event and sends one bell notice to each active admin", async () => {
  const s = await world();
  try {
    const bad = await noNetwork(() => s.route("PUT", { ...VALID, availableDate: "", transfermarkt: "https://example.com" }));
    assert.equal(bad.status, 400);
    assert.deepEqual(Object.keys(((await bad.json()) as { errors: object }).errors).sort(), ["availableDate", "transfermarkt"]);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_forms"), 0);

    const first = await noNetwork(() => s.route("PUT", VALID));
    assert.equal(first.status, 200);
    assert.equal(((await first.json()) as { kind: string }).kind, "submitted");
    const stored = await readShortlistForm(s.database, CONTACT, ACCOUNT);
    assert.equal(stored?.submittedAt, new Date(NOW).toISOString());
    assert.equal(stored?.answers.videoHighlight, LINK);
    assert.deepEqual((await s.database.prepare("SELECT kind, actor_user_id, detail_json FROM shortlist_form_events").all()).results, [{ kind: "submitted", actor_user_id: ACCOUNT, detail_json: JSON.stringify({ fields: ["currentClub", "contractExpiry", "passports", "visasHeld", "visaExpiry", "positions", "availableDate", "countryPreferences", "videoHighlight", "fullMatch", "transfermarkt"] }) }]);
    const notices = (await s.database.prepare("SELECT account_id, kind, href, title FROM notifications ORDER BY account_id").all<{ account_id: string; kind: string; href: string; title: string }>()).results;
    assert.deepEqual(notices.map(row => row.account_id), ["admin-1", "admin-2"], "every active admin, once; not the disabled one");
    assert.ok(notices.every(row => row.kind === SHORTLIST_NOTICE_KIND && row.href === shortlistNoticeHref(CONTACT) && row.title.endsWith("submitted the Shortlist form")));

    s.tick(60_000);
    const edit = await noNetwork(() => s.route("PUT", { ...VALID, availableDate: "2027-02-01" }));
    assert.equal(((await edit.json()) as { kind: string }).kind, "edited");
    assert.equal((await readShortlistForm(s.database, CONTACT, ACCOUNT))?.submittedAt, new Date(NOW).toISOString(), "the first submit's date is kept");
    assert.deepEqual((await s.database.prepare("SELECT kind, detail_json FROM shortlist_form_events ORDER BY at DESC LIMIT 1").first()), { kind: "edited", detail_json: JSON.stringify({ fields: ["availableDate"] }) });
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM notifications"), 2, "an edit sends no notice");
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_form_events"), 2, "one event per save");
  } finally { await s.proxy.dispose(); }
});

test("player PUT: the video highlight updates the #701 link in the same save; an unchanged link writes nothing to it", async () => {
  const s = await world();
  try {
    await s.route("PUT", VALID);
    assert.equal(await contactYoutube(s.database, CONTACT), LINK);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM plan_events WHERE kind = 'youtube_link_set'"), 1);
    await s.route("PUT", { ...VALID, availableDate: "2027-03-01" });
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM plan_events WHERE kind = 'youtube_link_set'"), 1, "unchanged: no second write");
    await s.route("PUT", { ...VALID, videoHighlight: "https://www.youtube.com/shorts/aaaaaaaaaaa" });
    assert.equal(await contactYoutube(s.database, CONTACT), "https://www.youtube.com/watch?v=aaaaaaaaaaa");
    // A later change on the video step wins in the form.
    await s.database.prepare("UPDATE player_video_youtube SET url = ? WHERE video_id = 'v1'").bind("https://www.youtube.com/watch?v=bbbbbbbbbbb").run();
    const view = await (await s.route("GET")).json() as { view: { answers: ShortlistAnswers } };
    assert.equal(view.view.answers.videoHighlight, "https://www.youtube.com/watch?v=bbbbbbbbbbb");
  } finally { await s.proxy.dispose(); }
});

test("player PUT: at most 30 an hour", async () => {
  const s = await world();
  try {
    for (let index = 0; index < FORM_RATE_LIMIT; index++) assert.equal((await s.route("PUT", { ...VALID, availableDate: "" })).status, 400);
    assert.equal((await s.route("PUT", VALID)).status, 429);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_forms"), 0);
  } finally { await s.proxy.dispose(); }
});

test("admin edit: players.detail with the manage right and the same origin; logged as admin_edited, no bell notice, D1 only", async () => {
  const s = await world();
  try {
    assert.equal((await s.admin(VALID, null)).status, 401);
    assert.equal((await s.admin(VALID, RECRUITER)).status, 403, "players.detail without the manage right");
    assert.equal((await s.admin(VALID, s.player)).status, 403);
    assert.equal((await s.admin(VALID, ADMIN, CONTACT, "https://evil.example")).status, 403);
    assert.equal((await s.admin(VALID, ADMIN, "c-nobody")).status, 404, "no portal account");
    assert.equal((await s.admin({ ...VALID, passports: [] })).status, 400);
    const saved = await noNetwork(() => s.admin(VALID, ADMIN_2));
    assert.equal(saved.status, 200);
    assert.equal(((await saved.json()) as { kind: string }).kind, "admin_edited");
    assert.deepEqual(await s.database.prepare("SELECT kind, actor_user_id FROM shortlist_form_events").first(), { kind: "admin_edited", actor_user_id: "admin-2" });
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM notifications"), 0, "an admin edit sends no notice");
    assert.ok((await readShortlistForm(s.database, CONTACT, ACCOUNT))?.submittedAt, "a complete form saved by an admin counts as submitted");
    await s.route("PUT", VALID);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM notifications"), 0, "the player's later save is an edit: still no notice");
  } finally { await s.proxy.dispose(); }
});

test("shortlisted: live, paid and the form; the admin card says form not submitted until then; staff see the answers", async () => {
  const s = await world();
  try {
    await markGrandfatherDone(s.database);
    const before = await adminShortlist(s.deps, CONTACT);
    assert.ok(before);
    assert.deepEqual([before.live, before.paymentState, before.shortlisted, before.form], [true, "clear", false, null]);
    assert.equal(notShortlistedWhy(before), "form not submitted");
    const form = await adminShortlistForm(s.database, CONTACT, ACCOUNT);
    const html = render(createElement(ShortlistAdminCard, { contactId: CONTACT, data: before, manage: true, form }));
    assert.ok(html.includes("Not shortlisted: form not submitted") && html.includes("Not submitted"));
    assert.ok(html.includes("No portal answers yet. From GHL:") && html.includes("Schengen"), "GHL's Shortlist answers as the fallback");
    assert.ok(html.includes("Edit answers") && html.includes('id="shortlist"'));
    await s.route("PUT", VALID);
    const after = await adminShortlist(s.deps, CONTACT);
    assert.equal(after?.shortlisted, true);
    const shown = render(createElement(ShortlistAdminCard, { contactId: CONTACT, data: after!, manage: false, form: await adminShortlistForm(s.database, CONTACT, ACCOUNT) }));
    assert.ok(shown.includes("Shortlisted") && shown.includes("Submitted on 22 Dec 2026") && shown.includes("FC Madeup") && !shown.includes("From GHL"));
    assert.ok(!shown.includes("Edit answers"), "staff without the manage right do not edit");
  } finally { await s.proxy.dispose(); }
  const notLive = await world({ live: false });
  try {
    await markGrandfatherDone(notLive.database);
    await notLive.route("PUT", VALID);
    const card = await adminShortlist(notLive.deps, CONTACT);
    assert.deepEqual([card?.shortlisted, notShortlistedWhy(card!)], [false, "profile not live yet"], "the form alone is not enough");
  } finally { await notLive.proxy.dispose(); }
  assert.equal(formCounts(null), false);
  assert.equal(formCounts({ submittedAt: null, grandfatheredAt: "2026-12-22T10:00:00Z" }), true);
  assert.equal(formStatusLine({ submittedAt: "2026-12-22T10:00:00.000Z", grandfatheredAt: null }), "Submitted on 22 Dec 2026");
});

/* ---------- Grandfathering ---------- */

test("grandfathering: only while on; bounded per run; prefilled from GHL; idempotent; the done marker stops it for good", async () => {
  const s = await world({ flag: false });
  try {
    const db = s.database;
    // A second account that is not live and paid: checked, never grandfathered.
    await db.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('p-zz','Other','zz@example.test','player','active',1,0)").run();
    await db.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES ('p-zz', 'zz-contact', 'test')").run();
    assert.deepEqual(await runShortlistGrandfather(s.deps), { shortlistGrandfatherChecked: 0, shortlistGrandfathered: 0, shortlistGrandfatherDone: false, shortlistGrandfatherBatches: 0 }, "off: nothing");
    await db.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1', 'on', '2026-12-22')").run();
    const runs = [];
    for (let index = 0; index < 3; index++) runs.push(await noNetwork(() => runShortlistGrandfather({ ...s.deps, batch: 1, maxBatches: 1 })));
    assert.deepEqual(runs.map(run => [run.shortlistGrandfatherChecked, run.shortlistGrandfathered, run.shortlistGrandfatherDone]), [[1, 1, false], [1, 0, false], [0, 0, true]], "one contact per run, then the end");
    const row = await readShortlistForm(db, CONTACT, ACCOUNT);
    assert.ok(row?.grandfatheredAt && !row.submittedAt);
    assert.deepEqual([row.answers.currentClub, row.answers.contractExpiry, row.answers.visasHeld, row.answers.availableDate, row.answers.countryPreferences], ["FC Madeup", "2027-06-30", "Schengen", "2027-01-15", ["ES"]]);
    assert.equal(await readShortlistForm(db, "zz-contact", "p-zz"), null);
    assert.equal((await adminShortlist(s.deps, CONTACT))?.shortlisted, true, "grandfathered: shortlisted without a submit");
    assert.equal(await count(db, "SELECT COUNT(*) n FROM shortlist_form_events WHERE kind = 'grandfathered'"), 1);
    assert.ok(await db.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(GRANDFATHER_DONE_KEY).first());

    assert.deepEqual(await runShortlistGrandfather(s.deps), { shortlistGrandfatherChecked: 0, shortlistGrandfathered: 0, shortlistGrandfatherDone: true, shortlistGrandfatherBatches: 0 }, "done: returns at once");
    // Run it again from the start (marker and cursor cleared): the existing row stops a second one, and the event is not repeated.
    await db.prepare("DELETE FROM portal_settings WHERE key IN (?, ?)").bind(GRANDFATHER_DONE_KEY, GRANDFATHER_CURSOR_KEY).run();
    const again = await runShortlistGrandfather(s.deps);
    assert.deepEqual([again.shortlistGrandfathered, again.shortlistGrandfatherDone], [0, true]);
    assert.equal(await count(db, "SELECT COUNT(*) n FROM shortlist_forms"), 1);
    assert.equal(await count(db, "SELECT COUNT(*) n FROM shortlist_form_events"), 1);

    // The player can still submit; the first submit is a real submit (notice once).
    await s.route("PUT", VALID);
    assert.equal(await count(db, "SELECT COUNT(*) n FROM notifications WHERE kind = ?", SHORTLIST_NOTICE_KIND), 2);
  } finally { await s.proxy.dispose(); }
});

/* ---------- Privacy and the e2e cleanup ---------- */

test("anonymise removes the Shortlist form, its log and the admins' notices about it", async () => {
  const s = await world();
  try {
    await s.route("PUT", VALID);
    await s.database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('del-1', ?, 'open', '2026-12-22T09:00:00Z')").bind(ACCOUNT).run();
    await anonymisePlayer({ database: s.database, files: s.files, now: () => NOW }, "del-1", ADMIN);
    for (const table of ["shortlist_forms", "shortlist_form_events"]) assert.equal(await count(s.database, `SELECT COUNT(*) n FROM ${table}`), 0, table);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM notifications WHERE kind = ?", SHORTLIST_NOTICE_KIND), 0);
  } finally { await s.proxy.dispose(); }
});

test("e2e cleanup removes the Shortlist rows of the PWTest registrations only", async () => {
  const s = await world();
  try {
    await s.route("PUT", VALID);
    await s.database.prepare("INSERT INTO shortlist_forms(contact_id, account_id, answers_json, updated_at, updated_by) VALUES ('keep', 'other', '{}', 'x', 'x')").run();
    await s.database.prepare("INSERT INTO shortlist_form_events(id, contact_id, at, actor_user_id, kind) VALUES ('keep-e', 'keep', 'x', 'x', 'edited')").run();
    for (const sql of shortlistCleanupSql(`'${SUBMISSION}'`)) await s.database.prepare(sql).run();
    assert.deepEqual((await s.database.prepare("SELECT contact_id FROM shortlist_forms").all()).results, [{ contact_id: "keep" }]);
    assert.deepEqual((await s.database.prepare("SELECT contact_id FROM shortlist_form_events").all()).results, [{ contact_id: "keep" }]);
  } finally { await s.proxy.dispose(); }
});

/* ---------- The card ---------- */

test("the card: the form with its button; grandfathered: check the copied answers; submitted: Submitted with View Shortlist form", () => {
  const open = render(createElement(ShortlistFormCard, { form: null }));
  assert.ok(open.includes('href="/player/shortlist"') && open.includes(SHORTLIST_CARD.action));
  const review = render(createElement(ShortlistFormCard, { form: { submittedAt: null, grandfatheredAt: "2026-12-22T10:00:00Z" } }));
  assert.ok(review.includes(SHORTLIST_CARD.reviewLine) && review.includes(SHORTLIST_CARD.edit) && !review.includes(SHORTLIST_CARD.action));
  const done = render(createElement(ShortlistFormCard, { form: { submittedAt: "2026-12-22T10:00:00Z", grandfatheredAt: null } }));
  assert.ok(done.includes(SHORTLIST_CARD.submitted) && done.includes(SHORTLIST_CARD.view) && done.includes('href="/player/shortlist"') && !done.includes(SHORTLIST_CARD.action));
});

test("the grandfathering route refuses a call without the cron secret", async () => {
  const call = (headers: Record<string, string>) => grandfatherRoute(new Request("https://portal.internal/api/shortlist/grandfather", { method: "POST", headers }));
  assert.equal((await call({})).status, 401);
  const error = console.error;
  console.error = () => undefined;
  try { assert.equal((await call({ "x-fxp-cron": "wrong" })).status, 401); } finally { console.error = error; }
});

/* ---------- Fix round 1 (review of PR #721) ---------- */

test("validation: a date is checked whole (no cut to 10 characters) and must be a real day; Full Match takes an https link with an explicit port", () => {
  const errors = (patch: Record<string, unknown>) => { const parsed = parseShortlistAnswers({ ...VALID, ...patch }); return parsed.ok ? {} : parsed.errors; };
  for (const bad of ["2026-12-31garbage", "2026-12-31T10:00:00Z", "2027-02-29", "2026-13-01", "2026-04-31", " 2026-12-31 x"]) {
    assert.equal(errors({ availableDate: bad }).availableDate, SHORTLIST_ERRORS.availableDate, bad);
    assert.equal(errors({ contractExpiry: bad }).contractExpiry, SHORTLIST_ERRORS.contractExpiry, bad);
    assert.equal(errors({ visaExpiry: bad }).visaExpiry, SHORTLIST_ERRORS.visaExpiry, bad);
  }
  assert.deepEqual(errors({ availableDate: " 2028-02-29 " }), {}, "a leap day, spaces trimmed");
  for (const link of ["https://files.example.com:8443/match.mp4", "https://www.dropbox.com:443/s/abc/match.mp4"]) {
    assert.deepEqual(errors({ fullMatch: link }), {}, link);
    assert.equal(fullMatchUrl(link), link);
  }
  assert.equal(errors({ transfermarkt: "https://www.transfermarkt.com:8443/x" }).transfermarkt, SHORTLIST_ERRORS.transfermarkt, "Transfermarkt keeps refusing a port");
});

test("shortlisted before the grandfathering's done marker: live and paid with no form row stays shortlisted; after the marker the form is required", async () => {
  const s = await world();
  try {
    const before = await adminShortlist(s.deps, CONTACT);
    assert.deepEqual([before?.form, before?.shortlisted], [null, true], "no form row, no marker: today's rule");
    const html = render(createElement(ShortlistAdminCard, { contactId: CONTACT, data: before!, manage: true, form: await adminShortlistForm(s.database, CONTACT, ACCOUNT) }));
    assert.ok(html.includes("Shortlisted") && !html.includes("Not shortlisted: form not submitted"));
    await markGrandfatherDone(s.database);
    const after = await adminShortlist(s.deps, CONTACT);
    assert.equal(after?.shortlisted, false, "the marker is written: the form is required");
    assert.ok(render(createElement(ShortlistAdminCard, { contactId: CONTACT, data: after!, manage: true })).includes("Not shortlisted: form not submitted"));
  } finally { await s.proxy.dispose(); }
});

test("grandfathering, cron bounds: one call runs several batches, stays inside its query budget, and later calls finish with the done marker", async () => {
  const s = await world();
  try {
    const db = s.database;
    // 70 more players with a login and no payment: each is checked and skipped.
    const ids = Array.from({ length: 70 }, (_, index) => String(index).padStart(3, "0"));
    await db.batch(ids.flatMap(id => [
      db.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES (?, 'Other', ?, 'player', 'active', 1, 0)").bind(`p-${id}`, `p${id}@example.test`),
      db.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES (?, ?, 'test')").bind(`p-${id}`, `zz-${id}`),
    ]));
    const calls = [];
    for (let index = 0; index < 10 && !calls.at(-1)?.run.shortlistGrandfatherDone; index++) {
      const counted = countedDatabase(db);
      calls.push({ run: await noNetwork(() => runShortlistGrandfather({ ...s.deps, database: counted.database })), queries: counted.used() });
    }
    const [first] = calls;
    assert.ok(first.run.shortlistGrandfatherBatches >= 2 && first.run.shortlistGrandfatherChecked > 25, `several batches in one call: ${JSON.stringify(first)}`);
    assert.ok(calls.every(call => call.queries <= GRANDFATHER_CRON.queryBudget), `inside the budget: ${calls.map(call => call.queries).join(", ")}`);
    assert.equal(calls.at(-1)?.run.shortlistGrandfatherDone, true);
    assert.equal(calls.reduce((sum, call) => sum + call.run.shortlistGrandfatherChecked, 0), 71, "every contact checked once");
    assert.equal(await count(db, "SELECT COUNT(*) n FROM shortlist_forms"), 1, "only the live, paid player");
    assert.ok(await db.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(GRANDFATHER_DONE_KEY).first());

    // One contact's check and its writes fit in the reserve kept before each contact.
    await db.prepare("DELETE FROM portal_settings WHERE key IN (?, ?)").bind(GRANDFATHER_DONE_KEY, GRANDFATHER_CURSOR_KEY).run();
    await db.prepare("DELETE FROM shortlist_forms").run();
    const one = countedDatabase(db);
    const single = await runShortlistGrandfather({ ...s.deps, database: one.database, batch: 1, maxBatches: 1 });
    assert.equal(single.shortlistGrandfathered, 1);
    assert.ok(one.used() <= CONTACT_QUERY_RESERVE, `a grandfathered contact took ${one.used()} queries`);
  } finally { await s.proxy.dispose(); }
});

test("grandfathering prefill: a GHL-only record (no #701 link) brings its GHL video link and Full Match link", async () => {
  const s = await world({ youtube: null, ghl: { "contact.video_highlight": "https://youtu.be/ddddddddddd", "contact.full_match_link": "https://www.dropbox.com/s/full/match.mp4" } });
  try {
    await runShortlistGrandfather(s.deps);
    const row = await readShortlistForm(s.database, CONTACT, ACCOUNT);
    assert.deepEqual([row?.answers.videoHighlight, row?.answers.fullMatch], ["https://www.youtube.com/watch?v=ddddddddddd", "https://www.dropbox.com/s/full/match.mp4"]);
  } finally { await s.proxy.dispose(); }
  const bad = await world({ youtube: null, ghl: { "contact.video_highlight": "https://vimeo.com/1", "contact.full_match_link": "http://insecure.example.com/x" } });
  try {
    await runShortlistGrandfather(bad.deps);
    const row = await readShortlistForm(bad.database, CONTACT, ACCOUNT);
    assert.deepEqual([row?.answers.videoHighlight, row?.answers.fullMatch], ["", ""], "not a YouTube link, not https: left out");
  } finally { await bad.proxy.dispose(); }
});

test("access (issue #819): with no footage sent the API (404) and the page's check refuse; the footage alone opens the form, with no YouTube link", async () => {
  const s = await world({ youtube: null });
  try {
    await s.database.prepare("UPDATE player_videos SET ghl_contact_id = 'c-away' WHERE id = 'v1'").run();
    assert.equal((await s.route("GET")).status, 404);
    const put = await s.route("PUT", VALID);
    assert.deepEqual([put.status, ((await put.json()) as { error: string }).error], [404, VIDEO_FIRST]);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_forms"), 0);
    assert.deepEqual(await shortlistFormAccess(s.deps, ACCOUNT, CONTACT), { open: false, reason: "video" });
    assert.equal((await paidHome(s.deps, { id: ACCOUNT, name: "Made Up" }, { positions: [], passports: [] }, undefined)).shortlist, undefined, "no Home card either");
    await s.database.prepare("UPDATE player_videos SET ghl_contact_id = ?, status = 'admin_review' WHERE id = 'v1'").bind(CONTACT).run();
    assert.deepEqual(await shortlistFormAccess(s.deps, ACCOUNT, CONTACT), { open: true, reason: "open", form: null, video: { id: "v1", status: "admin_review", url: "" } });
  } finally { await s.proxy.dispose(); }
});

test("Home: the Shortlist card through every state: none while off, fill in, submitted, and review for a grandfathered row", async () => {
  const off = await world({ flag: false });
  const home = (s: { deps: { database: D1Database; zone: string; now: () => number } }) => paidHome(s.deps, { id: ACCOUNT, name: "Made Up" }, { positions: [], passports: [] }, undefined);
  try { assert.equal((await home(off)).shortlist, undefined); } finally { await off.proxy.dispose(); }
  const s = await world();
  try {
    assert.deepEqual((await home(s)).shortlist, { form: null }, "fill in");
    await s.route("PUT", VALID);
    assert.equal((await home(s)).shortlist?.form?.submittedAt, new Date(NOW).toISOString(), "submitted: the card stays, with View Shortlist form");
  } finally { await s.proxy.dispose(); }
  const grand = await world();
  try {
    await runShortlistGrandfather(grand.deps);
    const form = (await home(grand)).shortlist?.form;
    assert.ok(form?.grandfatheredAt && !form.submittedAt, "grandfathered and not submitted: the review card");
    const html = render(createElement(ShortlistFormCard, { form }));
    assert.ok(html.includes(SHORTLIST_CARD.reviewLine) && html.includes(SHORTLIST_CARD.edit) && html.includes('href="/player/shortlist"'));
  } finally { await grand.proxy.dispose(); }
  const unpaid = await world({ paid: false });
  try { const card = (await home(unpaid)).shortlist; assert.deepEqual([card?.form, card?.locked], [null, true], "a balance: the card is locked"); } finally { await unpaid.proxy.dispose(); }
});

/** An old-flow player (account p-old, contact c-old) with a ledger price, paid in full when `paid`; no portal video. The GHL copy holds a video link and a full match link. */
async function oldFlowWorld(paid: boolean) {
  const opened = await openPortalDb(), { database } = opened, at = new Date(NOW).toISOString();
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('closer-1','Closer','closer@example.test','closer','active',1,0), ('p-old','Old Player','old@example.test','player','active',1,0), ('admin-1','Admin One','a1@example.test','admin','active',1,0)").run();
  await database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_user_id,submitted_by_email,player_account_id)
    VALUES ('s-old','2026-09-01T10:00:00.000Z','2026-09-01T10:00:00.000Z','2026-09-01T10:00:00.000Z','old@example.test','c-old','{}','[]','approved','closer-1','closer@example.test','p-old')`).run();
  const common = { submissionId: "s-old", currency: "USD", actorUserId: "closer-1", ghlContactId: "c-old" };
  await postEntries(database, [
    { ...common, entryId: "price", type: "price" as const, amountMinor: 120000, at: "2026-09-01T10:00:00.000Z" },
    { ...common, entryId: "pay1", type: "payment_reported" as const, amountMinor: paid ? 120000 : 40000, paidOn: "2026-09-02", at: "2026-09-02T10:00:00.000Z" },
    { ...common, entryId: "ver1", type: "payment_verified" as const, relatedEntryId: "pay1", amountMinor: paid ? 120000 : 40000, paidOn: "2026-09-02", at: "2026-09-04T10:00:00.000Z" },
  ]);
  for (const [id, key, name, type] of FIELDS) await database.prepare("INSERT INTO ghl_fields(id, field_key, name, data_type, updated_at) VALUES (?, ?, ?, ?, ?)").bind(id, key, name, type, at).run();
  const copy = { id: "c-old", firstName: "Old", lastName: "Player", email: "old@example.test", custom: { "contact.current_club": "FC Older", "contact.video_highlight": "https://www.youtube.com/watch?v=eeeeeeeeeee", "contact.full_match_link": "https://www.dropbox.com/s/old/full.mp4" } };
  await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,contact_json,contact_copied_at) VALUES ('c-old','Old','Player','old@example.test','active','apply-1',?,?,?,?)")
    .bind(at, at, JSON.stringify(copy), at).run();
  await database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1', 'on', ?)").bind(at).run();
  const profile = await copiedProfile(database, "c-old");
  assert.ok(profile);
  const own: OwnContact = { status: "ready", contactId: "c-old", copiedAt: at, ...profile };
  const deps = { database, zone: ZONE, now: () => NOW, own: async () => own };
  const route = async (method: string, body?: unknown) =>
    playerShortlistRoute(request("/api/player/shortlist", method, method === "PUT" ? await keyed(database, body, "p-old", "c-old") : body), deps, { id: "p-old", role: "player", status: "active" });
  return { ...opened, deps, route };
}

test("old flow with no portal video: open once paid; the GHL video link is the prefill; a save keeps it in the answers and claims no #701 sync", async () => {
  const s = await oldFlowWorld(true);
  try {
    assert.deepEqual(await shortlistFormAccess(s.deps, "p-old", "c-old"), { open: true, reason: "open", form: null, video: null });
    const got = await (await s.route("GET")).json() as { open: boolean; view: { answers: ShortlistAnswers } };
    assert.deepEqual([got.open, got.view.answers.videoHighlight, got.view.answers.fullMatch],
      [true, "https://www.youtube.com/watch?v=eeeeeeeeeee", "https://www.dropbox.com/s/old/full.mp4"]);
    const saved = await noNetwork(() => s.route("PUT", VALID));
    assert.deepEqual(await saved.json(), { submittedAt: new Date(NOW).toISOString(), kind: "submitted", youtubeSynced: false, teamSees: "all" });
    assert.equal((await readShortlistForm(s.database, "c-old", "p-old"))?.answers.videoHighlight, LINK, "the link is kept in the answers");
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM player_video_youtube"), 0, "no #701 link without a portal video");
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM plan_events WHERE kind = 'youtube_link_set'"), 0);
    const view = await (await s.route("GET")).json() as { view: { answers: ShortlistAnswers } };
    assert.equal(view.view.answers.videoHighlight, LINK, "the saved answer is shown back");
  } finally { await s.proxy.dispose(); }
  const owing = await oldFlowWorld(false);
  try {
    assert.equal((await shortlistFormAccess(owing.deps, "p-old", "c-old")).reason, "settle", "a balance: the settle date, not the form");
    assert.equal((await owing.route("PUT", VALID)).status, 409);
  } finally { await owing.proxy.dispose(); }
});

test("#822, #880: an older player who owes: a too-few-clips mark never opens the form, with or without a highlight link from GHL; the settle date is asked all the same", async () => {
  const s = await oldFlowWorld(false);
  try {
    const setLink = (link: string) => s.database.prepare(`UPDATE player_contacts SET contact_json = json_set(contact_json, '$.custom."contact.video_highlight"', ?) WHERE contact_id = 'c-old'`).bind(link).run();
    const access = () => shortlistFormAccess(s.deps, "p-old", "c-old"), unmarked = await access();
    assert.equal(unmarked.reason, "settle");
    await setLink("");
    const marked = await runEffectRoute(markTooFewClips(s.deps, { contactId: "c-old", videoUrl: "" }, { kind: "player", id: "p-old" }, { tooFewClips: true }), { event: "test" });
    assert.equal(marked.status, 200);
    for (const link of ["", "https://www.youtube.com/watch?v=eeeeeeeeeee"]) {
      await setLink(link);
      const locked = await access();
      assert.ok(locked.reason === "payment" && locked.balance?.kind === "other" && locked.balance.settle?.card.canSet, link || "no video by any route");
      assert.equal((await ownShortlistCard(s.deps, "p-old"))?.locked, true);
      assert.equal((await s.route("PUT", VALID)).status, 409);
    }
  } finally { await s.proxy.dispose(); }
});

test("#822: a paid, live, imported member who sends the form with no video is not shortlisted, for want of a video; the link, a portal video or a GHL link makes them so; a grandfathered member stays shortlisted", async () => {
  const s = await oldFlowWorld(true);
  try {
    const db = s.database;
    await db.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES ('p-old', 'c-old', 'import')").run();
    await db.prepare(`UPDATE player_contacts SET migrated_live_at = '2026-11-01T00:00:00.000Z', contact_json = json_set(contact_json, '$.custom."contact.video_highlight"', '') WHERE contact_id = 'c-old'`).run();
    await markGrandfatherDone(db);
    const card = async (ghlVideo = "") => { const data = (await adminShortlist(s.deps, "c-old", ghlVideo))!; return [data.live, data.shortlisted, notShortlistedWhy(data)]; };
    assert.deepEqual(await card(), [true, false, "form not submitted"]);
    const marked = await runEffectRoute(markTooFewClips(s.deps, { contactId: "c-old", videoUrl: "" }, { kind: "player", id: "p-old" }, { tooFewClips: true }), { event: "test" });
    assert.equal(marked.status, 200);
    assert.equal((await s.route("PUT", { ...VALID, videoHighlight: "" })).status, 200);
    assert.deepEqual(await card(), [true, false, "no highlights video yet"]);
    const html = render(createElement(ShortlistAdminCard, { contactId: "c-old", data: (await adminShortlist(s.deps, "c-old"))!, manage: false }));
    assert.ok(html.includes("Not shortlisted: no highlights video yet"));
    assert.equal((await card("https://www.youtube.com/watch?v=eeeeeeeeeee"))[1], true, "a highlight link in GHL");
    await db.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v-old', 'c-old', 'Old', 'admin_review', 'x', 'x')").run();
    assert.equal((await card())[1], true, "a portal video");
    await db.prepare("DELETE FROM player_videos").run();
    assert.equal((await card())[1], false);
    assert.equal((await s.route("PUT", VALID)).status, 200);
    assert.equal((await card())[1], true, "the link in the form");
    await db.prepare("UPDATE shortlist_forms SET grandfathered_at = '2026-12-01', submitted_at = NULL, answers_json = json_set(answers_json, '$.videoHighlight', '')").run();
    assert.equal((await card())[1], true, "grandfathered, with no video at all");
  } finally { await s.proxy.dispose(); }
});

test("concurrent first saves: one bell notice per admin and one submitted event; both answers carry the stored first-submit time", async () => {
  const s = await world();
  try {
    const responses = await Promise.all([s.route("PUT", VALID), s.route("PUT", { ...VALID, availableDate: "2027-02-01" })]);
    assert.deepEqual(responses.map(response => response.status), [200, 200]);
    const bodies = await Promise.all(responses.map(response => response.json() as Promise<{ kind: string; submittedAt: string }>));
    assert.deepEqual(bodies.map(body => body.kind).sort(), ["edited", "submitted"]);
    const stored = (await readShortlistForm(s.database, CONTACT, ACCOUNT))?.submittedAt;
    assert.ok(bodies.every(body => body.submittedAt === stored));
    assert.deepEqual((await s.database.prepare("SELECT account_id, COUNT(*) n FROM notifications WHERE kind = ? GROUP BY account_id ORDER BY account_id").bind(SHORTLIST_NOTICE_KIND).all()).results,
      [{ account_id: "admin-1", n: 1 }, { account_id: "admin-2", n: 1 }]);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_form_events WHERE kind = 'submitted'"), 1);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_form_events"), 2, "one event per save");
  } finally { await s.proxy.dispose(); }
});

test("privacy export: the player's own Shortlist answers and dates, never another player's row", async () => {
  const s = await world();
  try {
    await s.route("PUT", VALID);
    await s.database.prepare("INSERT INTO shortlist_forms(contact_id, account_id, answers_json, submitted_at, updated_at, updated_by) VALUES ('other-contact', 'other-account', ?, 'x', 'x', 'x')")
      .bind(JSON.stringify({ currentClub: "Someone Else FC" })).run();
    const exported = await exportPlayerData(s.database, ACCOUNT, NOW);
    const forms = exported?.shortlistForm as { answers: ShortlistAnswers; submittedAt: string; grandfatheredAt: string | null; updatedAt: string }[];
    assert.equal(forms.length, 1);
    assert.deepEqual([forms[0].answers.currentClub, forms[0].submittedAt, forms[0].grandfatheredAt, forms[0].updatedAt], ["FC Madeup", new Date(NOW).toISOString(), null, new Date(NOW).toISOString()]);
    assert.ok(!JSON.stringify(exported).includes("Someone Else FC"));
  } finally { await s.proxy.dispose(); }
});

/* ---------- Fix round 2 (re-review of PR #721) ---------- */

test("privacy export, shared contact: each account exports only its own row; a row of another account on its own contact is never exported", async () => {
  const s = await world();
  try {
    const db = s.database, OTHER: SeedState = "terms", OTHER_ACCOUNT = `seed-pay-${OTHER}`, OTHER_CONTACT = seedContactId(OTHER);
    await db.batch(seedPlayerSql(OTHER, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-12-27" }).split(";\n").map(sql => sql.trim()).filter(Boolean).map(sql => db.prepare(sql)));
    // The second account's login link is its own contact; its old registration points at the first account's contact (a guardian match).
    await db.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES (?, ?, 'test')").bind(OTHER_ACCOUNT, OTHER_CONTACT).run();
    await db.prepare("UPDATE onboarding_submissions SET ghl_contact_id = ? WHERE id = ?").bind(CONTACT, seedSubmissionId(OTHER)).run();
    const row = (contactId: string, accountId: string, club: string) => db.prepare("INSERT INTO shortlist_forms(contact_id, account_id, answers_json, updated_at, updated_by) VALUES (?, ?, ?, 'x', 'x')")
      .bind(contactId, accountId, JSON.stringify({ currentClub: club })).run();
    await row(CONTACT, ACCOUNT, "First FC");
    await row(OTHER_CONTACT, OTHER_ACCOUNT, "Second FC");
    const clubs = async (accountId: string) => ((await exportPlayerData(db, accountId, NOW))?.shortlistForm as { answers: { currentClub: string } }[]).map(form => form.answers.currentClub);
    assert.deepEqual(await clubs(ACCOUNT), ["First FC"]);
    assert.deepEqual(await clubs(OTHER_ACCOUNT), ["Second FC"], "the shared contact's row is the first account's");
    await db.prepare("UPDATE shortlist_forms SET account_id = 'someone-else' WHERE contact_id = ?").bind(CONTACT).run();
    assert.deepEqual(await clubs(ACCOUNT), [], "a row whose account is not the export's, on the export's own contact");
  } finally { await s.proxy.dispose(); }
});

test("ownership: another account's row on the player's contact is never read or overwritten; a contact another account owns answers 404", async () => {
  const s = await world();
  try {
    const db = s.database;
    await db.prepare("INSERT INTO shortlist_forms(contact_id, account_id, answers_json, submitted_at, updated_at, updated_by) VALUES (?, 'someone-else', ?, 'x', 'x', 'x')")
      .bind(CONTACT, JSON.stringify({ ...VALID, currentClub: "Someone Else FC" })).run();
    const got = await (await s.route("GET")).json() as { view: { saved: boolean; answers: ShortlistAnswers } };
    assert.deepEqual([got.view.saved, got.view.answers.currentClub], [false, "FC Madeup"], "the other account's answers are not shown");
    assert.equal((await s.route("PUT", VALID)).status, 404);
    assert.equal((await s.admin(VALID)).status, 404, "nor through the admin's edit");
    assert.deepEqual(await db.prepare("SELECT account_id, json_extract(answers_json, '$.currentClub') AS club FROM shortlist_forms WHERE contact_id = ?").bind(CONTACT).first(),
      { account_id: "someone-else", club: "Someone Else FC" }, "the row is untouched");
    assert.equal(await count(db, "SELECT COUNT(*) n FROM shortlist_form_events"), 0);
    assert.equal(await count(db, "SELECT COUNT(*) n FROM notifications WHERE kind = ?", SHORTLIST_NOTICE_KIND), 0);
    assert.equal(await contactYoutube(db, CONTACT), STEP_LINK, "nor the #701 link");
    await db.prepare("DELETE FROM shortlist_forms").run();
    await db.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('p-owner','Owner','owner@example.test','player','active',1,0)").run();
    await db.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES ('p-owner', ?, 'test')").bind(CONTACT).run();
    assert.deepEqual(await shortlistFormAccess(s.deps, ACCOUNT, CONTACT), { open: false, reason: "owner" }, "the page's check: the contact is another account's");
    assert.deepEqual([(await s.route("GET")).status, (await s.route("PUT", VALID)).status], [404, 404]);
    assert.equal(await count(db, "SELECT COUNT(*) n FROM shortlist_forms"), 0);
  } finally { await s.proxy.dispose(); }
});

test("ownership: a form sent with footage, then the contact moves to another player: her own save answers 404, with no too-few-clips mark involved", async () => {
  const s = await world();
  try {
    const db = s.database, bea = { id: "bea", role: "player", status: "active" };
    assert.equal((await s.route("PUT", VALID)).status, 200);
    await db.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('bea','Bea','bea@example.test','player','active',1,0)").run();
    await db.prepare("UPDATE onboarding_submissions SET player_account_id = 'bea' WHERE id = ?").bind(SUBMISSION).run();
    await db.prepare("UPDATE player_account_contacts SET account_id = 'bea' WHERE contact_id = ?").bind(CONTACT).run();
    const got = await (await s.route("GET", undefined, bea)).json() as { view: { saved: boolean } };
    assert.equal(got.view.saved, false, "his answers are not shown");
    assert.equal((await s.route("PUT", VALID, bea)).status, 404);
    assert.deepEqual([await count(db, "SELECT COUNT(*) n FROM player_few_clips"), await count(db, "SELECT COUNT(*) n FROM shortlist_forms WHERE account_id = ?", ACCOUNT)], [0, 1]);
  } finally { await s.proxy.dispose(); }
});

test("anonymise, then grandfathering: no row comes back, and no admin edit recreates it", async () => {
  const s = await world();
  try {
    await s.database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('del-1', ?, 'open', '2026-12-22T09:00:00Z')").bind(ACCOUNT).run();
    await anonymisePlayer({ database: s.database, files: s.files, now: () => NOW }, "del-1", ADMIN);
    const run = await noNetwork(() => runShortlistGrandfather(s.deps));
    assert.deepEqual([run.shortlistGrandfatherChecked, run.shortlistGrandfathered, run.shortlistGrandfatherDone], [1, 0, true], "checked, not written");
    assert.equal((await s.admin(VALID)).status, 404);
    for (const table of ["shortlist_forms", "shortlist_form_events"]) assert.equal(await count(s.database, `SELECT COUNT(*) n FROM ${table}`), 0, table);
  } finally { await s.proxy.dispose(); }
});

test("an approved replacement video keeps the form open: the player's highlight is empty and marked, staff keep the old link until the new one is saved", async () => {
  const s = await world();
  try {
    await s.route("PUT", VALID);
    const at = new Date(NOW + 60_000).toISOString();
    await s.database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v2', ?, 'Made Up', 'done', ?, ?)").bind(CONTACT, at, at).run();
    const got = await (await s.route("GET")).json() as { open: boolean; view: ShortlistView };
    assert.deepEqual([got.open, got.view.answers.videoHighlight, got.view.answers.currentClub, got.view.newVideo], [true, "", "FC Madeup", { previousLink: LINK }]);
    assert.equal((await paidHome(s.deps, { id: ACCOUNT, name: "Made Up" }, { positions: [], passports: [] }, undefined)).shortlist?.newVideo, true, "Home asks for it");
    const staff = await adminShortlistForm(s.database, CONTACT, ACCOUNT);
    assert.equal(staff.answers?.videoHighlight, LINK, "staff still read the old link");
    assert.equal((await adminShortlist(s.deps, CONTACT))?.youtubeUrl, LINK);
    assert.equal((await adminShortlist(s.deps, CONTACT))?.shortlisted, true, "and the player stays shortlisted");
    // An admin who saves another answer while the old link is shown does not copy it onto the new video.
    assert.equal((await s.admin({ ...staff.edit.answers, videoHighlight: LINK, availableDate: "2027-03-01" })).status, 200);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM player_video_youtube WHERE video_id = 'v2'"), 0);
    assert.equal((await s.route("PUT", { ...VALID, videoHighlight: STEP_LINK })).status, 200);
    assert.deepEqual([await readYoutubeOf(s.database, "v1"), await readYoutubeOf(s.database, "v2")], [LINK, STEP_LINK], "the player's save links the replacement");
    const after = await (await s.route("GET")).json() as { view: ShortlistView };
    assert.deepEqual([after.view.answers.videoHighlight, after.view.newVideo], [STEP_LINK, undefined]);
  } finally { await s.proxy.dispose(); }
});
const readYoutubeOf = async (database: D1Database, videoId: string) => (await database.prepare("SELECT url FROM player_video_youtube WHERE video_id = ?").bind(videoId).first<{ url: string }>())?.url ?? "";

test("overlapping saves with different links end with the form and #701 holding the same link; the log names a link change only when it happened", async () => {
  const s = await world();
  try {
    const db = s.database;
    const { promise: atBatch, resolve: signal } = Promise.withResolvers<void>();
    const { promise: afterFirst, resolve: release } = Promise.withResolvers<void>();
    const held = { prepare: db.prepare.bind(db), batch: async (statements: D1PreparedStatement[]) => { signal(); await afterFirst; return db.batch(statements); } } as unknown as D1Database;
    const who = { contactId: CONTACT, accountId: ACCOUNT, actorId: ACCOUNT, playerName: "Made Up", admin: false };
    const { saveShortlistForm } = await import("../src/server/shortlist-form");
    const video = await shownVideo(db, CONTACT);
    // The held save read the #701 link (the step's) before the other save changed it.
    const second = saveShortlistForm({ ...s.deps, database: held }, who, video, { ...VALID, videoHighlight: STEP_LINK });
    await atBatch;
    try { assert.ok((await saveShortlistForm(s.deps, who, await shownVideo(db, CONTACT), VALID)).ok); } finally { release(); }
    const late = await second;
    assert.ok(late.ok && late.youtubeSynced, "the held save changed the link back");
    assert.deepEqual([(await readShortlistForm(db, CONTACT, ACCOUNT))?.answers.videoHighlight, await contactYoutube(db, CONTACT)], [STEP_LINK, STEP_LINK]);
    const logged = async () => (await db.prepare("SELECT detail_json FROM shortlist_form_events ORDER BY rowid").all<{ detail_json: string }>()).results.map(row => (JSON.parse(row.detail_json) as { fields: string[] }).fields.includes("videoHighlight"));
    assert.deepEqual(await logged(), [true, true], "both saves changed the link");
    assert.equal(await count(db, "SELECT COUNT(*) n FROM plan_events WHERE kind = 'youtube_link_set'"), 2);
    const same = await saveShortlistForm(s.deps, who, await shownVideo(db, CONTACT), { ...VALID, videoHighlight: STEP_LINK, availableDate: "2027-03-01" });
    assert.ok(same.ok && !same.youtubeSynced);
    assert.deepEqual(await logged(), [true, true, false], "the same link: no link change logged");
    assert.equal(await count(db, "SELECT COUNT(*) n FROM plan_events WHERE kind = 'youtube_link_set'"), 2, "and no #701 event");
  } finally { await s.proxy.dispose(); }
});

test("staff status at the grandfathering's cutover: the row and the done marker are read in one statement, so the last batch cannot show a false Not shortlisted", async () => {
  const s = await world();
  try {
    const db = s.database;
    let cutover: Promise<GrandfatherCountsOf> | undefined;
    // The last grandfathering batch (the row and the done marker) runs right after the first statement that reads a form row; a separate read of the marker runs after it.
    const lastBatch = () => (cutover ??= runShortlistGrandfather(s.deps));
    const wrap = (sql: string, statement: D1PreparedStatement, values: unknown[] = []): D1PreparedStatement => ({
      bind: (...next: unknown[]) => wrap(sql, statement.bind(...next), next),
      first: async (column?: string) => {
        const read = () => (column === undefined ? statement.first() : statement.first(column));
        if (sql.includes("shortlist_forms")) { const row = await read(); await lastBatch(); return row; }
        if (values.includes(GRANDFATHER_DONE_KEY)) await lastBatch();
        return read();
      },
      all: () => statement.all(), run: () => statement.run(), raw: (options?: { columnNames: true }) => statement.raw(options as { columnNames: true }),
    }) as unknown as D1PreparedStatement;
    const interleaved = { prepare: (sql: string) => wrap(sql, db.prepare(sql)), batch: db.batch.bind(db) } as unknown as D1Database;
    const view = await adminShortlist({ ...s.deps, database: interleaved }, CONTACT);
    const run = await cutover;
    assert.deepEqual([run?.shortlistGrandfathered, run?.shortlistGrandfatherDone], [1, true], "the last batch ran during the read");
    assert.equal(view?.shortlisted, true, "never Not shortlisted while the last batch completes");
    assert.ok((await adminShortlist(s.deps, CONTACT))?.form?.grandfatheredAt, "and grandfathered after it");
  } finally { await s.proxy.dispose(); }
});
type GrandfatherCountsOf = Awaited<ReturnType<typeof runShortlistGrandfather>>;

/* ---------- Fix round 3 (final re-review of PR #721) ---------- */

test("anonymise: an old guardian match to another account's contact never deletes that account's form, log or notices; the anonymised account's own form goes", async () => {
  const s = await world();
  try {
    const db = s.database, OTHER: SeedState = "terms", OTHER_ACCOUNT = `seed-pay-${OTHER}`, OTHER_CONTACT = seedContactId(OTHER);
    await db.batch(seedPlayerSql(OTHER, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-12-27" }).split(";\n").map(sql => sql.trim()).filter(Boolean).map(sql => db.prepare(sql)));
    // B (ACCOUNT) owns CONTACT and submits; A (OTHER_ACCOUNT) has its own contact and form, and an old registration on CONTACT (a guardian match).
    await db.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES (?, ?, 'test'), (?, ?, 'test')").bind(ACCOUNT, CONTACT, OTHER_ACCOUNT, OTHER_CONTACT).run();
    assert.equal((await s.route("PUT", VALID)).status, 200);
    await db.prepare("UPDATE onboarding_submissions SET ghl_contact_id = ? WHERE id = ?").bind(CONTACT, seedSubmissionId(OTHER)).run();
    await db.prepare("INSERT INTO shortlist_forms(contact_id, account_id, answers_json, submitted_at, updated_at, updated_by) VALUES (?, ?, '{}', 'x', 'x', 'x')").bind(OTHER_CONTACT, OTHER_ACCOUNT).run();
    await db.prepare("INSERT INTO shortlist_form_events(id, contact_id, at, actor_user_id, kind, detail_json) VALUES ('e-a', ?, 'x', ?, 'submitted', '{}')").bind(OTHER_CONTACT, OTHER_ACCOUNT).run();
    await db.prepare("INSERT INTO notifications(id, account_id, kind, title, body, href, created_at) VALUES ('n-a', 'admin-1', ?, 't', 'b', ?, 'x')").bind(SHORTLIST_NOTICE_KIND, shortlistNoticeHref(OTHER_CONTACT)).run();
    const of = async (contactId: string) => [
      await count(db, "SELECT COUNT(*) n FROM shortlist_forms WHERE contact_id = ?", contactId), await count(db, "SELECT COUNT(*) n FROM shortlist_form_events WHERE contact_id = ?", contactId),
      await count(db, "SELECT COUNT(*) n FROM notifications WHERE kind = ? AND href = ?", SHORTLIST_NOTICE_KIND, shortlistNoticeHref(contactId)),
    ];
    assert.deepEqual(await of(CONTACT), [1, 1, 2], "B's form, its submitted event and one notice per active admin");
    await db.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('del-a', ?, 'open', '2026-12-22T09:00:00Z')").bind(OTHER_ACCOUNT).run();
    await anonymisePlayer({ database: db, files: s.files, now: () => NOW }, "del-a", ADMIN);
    assert.deepEqual(await of(CONTACT), [1, 1, 2], "B's form, log and notices stay");
    assert.deepEqual(await of(OTHER_CONTACT), [0, 0, 0], "A's own form, log and notice are gone");
  } finally { await s.proxy.dispose(); }
});

/**
 * A database whose next `batch` after the save (or grandfather) builds its form insert first runs `change`: a statement-level fake of a write landing between the save's reads
 * and its batch.
 */
function changeBeforeBatch(database: D1Database, change: () => Promise<unknown>): D1Database {
  let armed = false, fired = false;
  return {
    prepare: (sql: string) => { if (sql.includes("INSERT INTO shortlist_forms")) armed = true; return database.prepare(sql); },
    batch: async (statements: D1PreparedStatement[]) => { if (armed && !fired) { fired = true; await change(); } return database.batch(statements); },
  } as unknown as D1Database;
}
const changedRows = async (db: D1Database) => [
  await count(db, "SELECT COUNT(*) n FROM shortlist_forms"), await count(db, "SELECT COUNT(*) n FROM shortlist_form_events"),
  await count(db, "SELECT COUNT(*) n FROM notifications WHERE kind = ?", SHORTLIST_NOTICE_KIND), await count(db, "SELECT COUNT(*) n FROM plan_events WHERE kind = 'youtube_link_set'"),
  await count(db, "SELECT COUNT(*) n FROM player_video_youtube"),
];

test("save: a replacement video that arrives between the save's read and its batch gives 409 (Reload) and changes nothing", async () => {
  const s = await world();
  try {
    const db = s.database, at = new Date(NOW + 60_000).toISOString();
    const replace = () => db.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v2', ?, 'Made Up', 'done', ?, ?)").bind(CONTACT, at, at).run();
    const response = await playerShortlistRoute(request("/api/player/shortlist", "PUT", await keyed(db, VALID, ACCOUNT, CONTACT)), { ...s.deps, database: changeBeforeBatch(db, replace) }, s.player);
    assert.deepEqual([response.status, (await response.json() as { error: string }).error], [409, VIDEO_CHANGED]);
    assert.deepEqual(await changedRows(db), [0, 0, 0, 0, 1], "no form, event, notice or #701 event; only v1's link");
    assert.equal(await readYoutubeOf(db, "v1"), STEP_LINK, "the old video's link is unchanged");
    assert.equal(await count(db, "SELECT COUNT(*) n FROM player_video_youtube WHERE video_id = 'v2'"), 0);
    const admin = await adminShortlistFormRoute(request(`/api/players/${CONTACT}/shortlist`, "PUT", await adminKeyed(db, VALID, CONTACT)), { ...s.deps, database: changeBeforeBatch(db, () => db.prepare("UPDATE player_videos SET created_at = ? WHERE id = 'v1'").bind(new Date(NOW + 120_000).toISOString()).run()) }, ADMIN, CONTACT);
    assert.equal(admin.status, 409, "the admin's edit too, when the shown video changes under it");
    assert.deepEqual(await changedRows(db), [0, 0, 0, 0, 1]);
  } finally { await s.proxy.dispose(); }
});

test("ownership inside the write: a contact moved to another account between the read and the batch never gets a row under its old owner (save and grandfathering)", async () => {
  const s = await world();
  try {
    const db = s.database;
    const move = () => db.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES ('p-owner', ?, 'test')").bind(CONTACT).run();
    await db.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('p-owner','Owner','owner@example.test','player','active',1,0)").run();
    const response = await playerShortlistRoute(request("/api/player/shortlist", "PUT", await keyed(db, VALID, ACCOUNT, CONTACT)), { ...s.deps, database: changeBeforeBatch(db, move) }, s.player);
    assert.equal(response.status, 404);
    assert.deepEqual(await changedRows(db), [0, 0, 0, 0, 1], "nothing written");
    assert.equal(await readYoutubeOf(db, "v1"), STEP_LINK);
    await db.prepare("DELETE FROM player_account_contacts WHERE account_id = 'p-owner'").run();
    const run = await noNetwork(() => runShortlistGrandfather({ ...s.deps, database: changeBeforeBatch(db, move) }));
    assert.deepEqual([run.shortlistGrandfatherChecked, run.shortlistGrandfathered, run.shortlistGrandfatherDone], [0, 0, false], "not written under the old owner; left for a recheck (#723)");
    assert.deepEqual(await changedRows(db), [0, 0, 0, 0, 1]);
  } finally { await s.proxy.dispose(); }
});

/* ---------- Issue #723: two races found by the verification review of PR #721 ---------- */

/**
 * A database that runs `change` once, right after the first read of the video the player sees (`shownVideo`) returns: a statement-level fake of a replacement video arriving
 * between the access check and the save. Only that read is wrapped; every other statement (and every batched one) is the real one.
 */
function changeAfterFirstVideoRead(database: D1Database, change: () => Promise<unknown>): D1Database {
  let fired = false;
  return {
    prepare: (sql: string) => {
      const statement = database.prepare(sql);
      if (!sql.includes("COALESCE(y.url, '') AS url")) return statement;
      return { bind: (...values: unknown[]) => {
        const bound = statement.bind(...values);
        return { first: async () => { const row = await bound.first(); if (!fired) { fired = true; await change(); } return row; } };
      } };
    },
    batch: (statements: D1PreparedStatement[]) => database.batch(statements),
  } as unknown as D1Database;
}
const cursorOf = async (database: D1Database) => (await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(GRANDFATHER_CURSOR_KEY).first<{ value: string }>())?.value ?? null;

const replacement = (db: D1Database) => () => db.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v2', ?, 'Made Up', 'done', ?, ?)")
  .bind(CONTACT, new Date(NOW + 60_000).toISOString(), new Date(NOW + 60_000).toISOString()).run();

test("#723 save: a replacement video picked between the access check and the save never takes the old video's link; the save refuses with 409", async () => {
  const s = await world();
  try {
    const db = s.database;
    const response = await playerShortlistRoute(request("/api/player/shortlist", "PUT", await keyed(db, VALID, ACCOUNT, CONTACT)), { ...s.deps, database: changeAfterFirstVideoRead(db, replacement(db)) }, s.player);
    assert.deepEqual([response.status, (await response.json() as { error: string }).error], [409, VIDEO_CHANGED]);
    assert.equal(await count(db, "SELECT COUNT(*) n FROM player_videos WHERE id = 'v2'"), 1, "the replacement arrived during the request");
    assert.equal(await readYoutubeOf(db, "v2"), "", "the replacement keeps no link: the form asks for its own");
    assert.equal(await readYoutubeOf(db, "v1"), STEP_LINK, "the old video's link is unchanged");
    assert.deepEqual(await changedRows(db), [0, 0, 0, 0, 1], "no form, event, notice or #701 event");
  } finally { await s.proxy.dispose(); }
});

test("#723 GET: a replacement video picked between the access check and the view leaves the prefill on the checked video's link", async () => {
  const s = await world();
  try {
    const viewed = await playerShortlistRoute(request("/api/player/shortlist", "GET"), { ...s.deps, database: changeAfterFirstVideoRead(s.database, replacement(s.database)) }, s.player);
    const got = await viewed.json() as { open: boolean; view: { answers: ShortlistAnswers } };
    assert.deepEqual([got.open, got.view.answers.videoHighlight], [true, STEP_LINK]);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM player_videos WHERE id = 'v2'"), 1, "the replacement arrived during the request");
  } finally { await s.proxy.dispose(); }
});

test("#723 grandfathering: an owner change mid-batch keeps the cursor before the contact, and a later run grandfathers the new owner", async () => {
  const s = await world();
  try {
    const db = s.database;
    await db.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('p-new','New Owner','new@example.test','player','active',1,0)").run();
    // The registration (with its payment and live state) moves to p-new: the contact's new owner is live and paid too.
    const move = () => db.prepare("UPDATE onboarding_submissions SET player_account_id = 'p-new' WHERE id = ?").bind(SUBMISSION).run();
    const first = await noNetwork(() => runShortlistGrandfather({ ...s.deps, database: changeBeforeBatch(db, move) }));
    assert.deepEqual([first.shortlistGrandfatherChecked, first.shortlistGrandfathered, first.shortlistGrandfatherDone], [0, 0, false], "the write lost to the owner change: not checked, not done");
    assert.equal(await cursorOf(db), null, "the cursor did not move past the contact");
    assert.equal(await count(db, "SELECT COUNT(*) n FROM shortlist_forms"), 0);
    const later = await noNetwork(() => runShortlistGrandfather(s.deps));
    assert.deepEqual([later.shortlistGrandfatherChecked, later.shortlistGrandfathered, later.shortlistGrandfatherDone], [1, 1, true]);
    assert.ok((await readShortlistForm(db, CONTACT, "p-new"))?.grandfatheredAt, "grandfathered under the new owner");
    assert.equal(await readShortlistForm(db, CONTACT, ACCOUNT), null);
  } finally { await s.proxy.dispose(); }
});

test("#723 grandfathering: a contact whose owner changes again on its recheck counts as checked, so it cannot stall the job", async () => {
  const s = await world();
  try {
    const db = s.database;
    await db.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('p-new','New Owner','new@example.test','player','active',1,0)").run();
    const moveTo = (accountId: string) => () => db.prepare("UPDATE onboarding_submissions SET player_account_id = ? WHERE id = ?").bind(accountId, SUBMISSION).run();
    const first = await noNetwork(() => runShortlistGrandfather({ ...s.deps, database: changeBeforeBatch(db, moveTo("p-new")) }));
    assert.deepEqual([first.shortlistGrandfatherChecked, first.shortlistGrandfatherDone], [0, false]);
    const recheck = await noNetwork(() => runShortlistGrandfather({ ...s.deps, database: changeBeforeBatch(db, moveTo(ACCOUNT)) }));
    assert.deepEqual([recheck.shortlistGrandfatherChecked, recheck.shortlistGrandfathered, recheck.shortlistGrandfatherDone], [1, 0, true], "the recheck lost too: a confirmed skip");
    assert.equal(await cursorOf(db), CONTACT, "the cursor moved past the contact");
    assert.equal(await count(db, "SELECT COUNT(*) n FROM shortlist_forms"), 0);
  } finally { await s.proxy.dispose(); }
});
