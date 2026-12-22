import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import {
  FREE_AGENT_CLUB, SHORTLIST_CARD, SHORTLIST_ERRORS, changedFields, formCounts, formStatusLine, parseShortlistAnswers, shortlistDraft, shortlistPrefill, transfermarktUrl,
} from "../src/lib/shortlist-form";
import type { ShortlistAnswers, ShortlistSources } from "../src/lib/shortlist-form";
import { shortlistCleanupSql } from "../src/lib/shortlist-cleanup";
import { ShortlistFormCard } from "../src/components/shortlist-form-card";
import { ShortlistAdminCard, notShortlistedWhy } from "../src/components/shortlist-admin-card";
import { copiedProfile } from "../src/server/ghl-copy";
import { anonymisePlayer } from "../src/server/privacy";
import { adminShortlist, contactYoutube, youtubeNext } from "../src/server/shortlist";
import {
  FORM_RATE_LIMIT, GRANDFATHER_CURSOR_KEY, GRANDFATHER_DONE_KEY, SHORTLIST_NOTICE_KIND, adminShortlistForm, adminShortlistFormRoute, playerShortlistRoute, readShortlistForm,
  runShortlistGrandfather, shortlistNoticeHref,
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

/* ---------- A paid, live new-flow player with a GHL copy ---------- */

const STATE: SeedState = "funds_received", ACCOUNT = `seed-pay-${STATE}`, CONTACT = seedContactId(STATE), SUBMISSION = seedSubmissionId(STATE);
const FIELDS = [
  ["f-club", "contact.current_club", "Current Club", "TEXT"], ["f-tm", "contact.transfermarkt_link", "Transfermarkt Link", "TEXT"], ["f-contract", "contact.contract_expiry_date", "Contract Expiry Date", "DATE"],
  ["f-visas", "contact.visas_held", "Visas Held", "TEXT"], ["f-avail", "contact.available_date", "Available Date", "DATE"], ["f-pass", "contact.passports_held", "Passports Held", "TEXT"],
  ["f-pref", "contact.preferred_countries", "Preferred Countries", "TEXT"], ["S9fh7lrzRjSccpj0lcie", "contact.current_country_of_residence", "Current Country of Residence", "TEXT"],
];

async function world(input: { flag?: boolean; paid?: boolean; live?: boolean } = {}) {
  const opened = await openPortalDb(), { database } = opened;
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(seedPlayerSql(STATE, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-12-27" }));
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('admin-1','Admin One','a1@example.test','admin','active',1,0), ('admin-2','Admin Two','a2@example.test','admin','active',1,0), ('admin-off','Admin Off','a3@example.test','admin','disabled',1,0), ('staff-1','Staff','s1@example.test','staff','active',1,0)").run();
  if (input.paid !== false) await database.prepare(`INSERT INTO payment_plan_extras(submission_id, club_outreach_started_at, profile_live_at) VALUES (?, ?, ?)
    ON CONFLICT(submission_id) DO UPDATE SET club_outreach_started_at = excluded.club_outreach_started_at, profile_live_at = excluded.profile_live_at`).bind(SUBMISSION, "2026-12-01T10:00:00Z", input.live === false ? null : "2026-12-02T10:00:00Z").run();
  const at = new Date(NOW).toISOString();
  for (const [id, key, name, type] of FIELDS) await database.prepare("INSERT INTO ghl_fields(id, field_key, name, data_type, updated_at) VALUES (?, ?, ?, ?, ?)").bind(id, key, name, type, at).run();
  const copy = {
    id: CONTACT, firstName: "Made", lastName: "Up", email: "pay-funds-received@example.test", phone: "+39 333 000 0000", dateOfBirth: "2004-03-14", country: "IT",
    custom: { "contact.current_club": "FC Madeup", "contact.contract_expiry_date": Date.parse("2027-06-30T00:00:00Z"), "contact.visas_held": "Schengen", "contact.available_date": "2027-01-15",
      "contact.passports_held": "Italy", "contact.preferred_countries": "Spain", "contact.current_country_of_residence": "Italy", "contact.transfermarkt_link": "https://www.transfermarkt.com/made-up" },
  };
  await database.prepare("UPDATE player_contacts SET contact_json = ?, contact_copied_at = ? WHERE contact_id = ?").bind(JSON.stringify(copy), at, CONTACT).run();
  await database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v1', ?, 'Made Up', 'done', ?, ?)").bind(CONTACT, at, at).run();
  if (input.flag !== false) await database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1', 'on', ?) ON CONFLICT(key) DO UPDATE SET value = 'on'").bind(at).run();
  const profile = await copiedProfile(database, CONTACT);
  assert.ok(profile, "the copy reads back");
  const own: OwnContact = { status: "ready", contactId: CONTACT, copiedAt: at, ...profile };
  let clock = NOW;
  const deps = { database, zone: ZONE, now: () => clock, own: async () => own };
  const player = { id: ACCOUNT, role: "player", status: "active" };
  const route = (method: string, body?: unknown, user: Parameters<typeof playerShortlistRoute>[2] = player, origin = ORIGIN) => playerShortlistRoute(request("/api/player/shortlist", method, body, origin), deps, user);
  const admin = (body: unknown, user: Parameters<typeof adminShortlistFormRoute>[2] = ADMIN, contactId = CONTACT, origin = ORIGIN) => adminShortlistFormRoute(request(`/api/players/${contactId}/shortlist`, "PUT", body, origin), deps, user, contactId);
  return { ...opened, deps, player, route, admin, tick: (ms: number) => { clock += ms; } };
}

/** Fails the test on any network call: every save path is D1 only (no GHL write). */
async function noNetwork<T>(work: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: unknown) => { throw new Error(`unexpected network call: ${String(input)}`); }) as typeof fetch;
  try { return await work(); } finally { globalThis.fetch = original; }
}

test("routes: 404 while shortlist_v1 is off; the player route needs player.self and, to write, the same origin", async () => {
  const off = await world({ flag: false });
  try {
    assert.equal((await off.route("GET")).status, 404);
    assert.equal((await off.route("PUT", VALID)).status, 404);
    assert.equal((await off.admin(VALID)).status, 404);
    assert.equal(await youtubeNext(off.deps, ACCOUNT).then(next => next?.kind), "shortlist", "the form's state is read only behind the setting's routes; payment is unchanged");
  } finally { await off.proxy.dispose(); }
  const s = await world();
  try {
    assert.equal((await s.route("GET", undefined, null)).status, 401);
    assert.equal((await s.route("GET", undefined, ADMIN)).status, 403, "not a player");
    assert.equal((await s.route("PUT", VALID, s.player, "https://evil.example")).status, 403, "cross origin");
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_forms"), 0);
  } finally { await s.proxy.dispose(); }
});

test("player GET: the prefilled form while paid in full; a balance keeps it closed (the settle date; 409 on PUT)", async () => {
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
    const body = await (await unpaid.route("GET")).json() as { open: boolean; next: { kind: string } | null };
    assert.deepEqual([body.open, body.next?.kind], [false, "settle"], "funds in but not paid in full: the settle date, not the form");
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
    const stored = await readShortlistForm(s.database, CONTACT);
    assert.equal(stored?.submittedAt, new Date(NOW).toISOString());
    assert.equal(stored?.answers.videoHighlight, LINK);
    assert.deepEqual((await s.database.prepare("SELECT kind, actor_user_id, detail_json FROM shortlist_form_events").all()).results, [{ kind: "submitted", actor_user_id: ACCOUNT, detail_json: JSON.stringify({ fields: ["currentClub", "contractExpiry", "passports", "visasHeld", "visaExpiry", "positions", "availableDate", "countryPreferences", "videoHighlight", "fullMatch", "transfermarkt"] }) }]);
    const notices = (await s.database.prepare("SELECT account_id, kind, href, title FROM notifications ORDER BY account_id").all<{ account_id: string; kind: string; href: string; title: string }>()).results;
    assert.deepEqual(notices.map(row => row.account_id), ["admin-1", "admin-2"], "every active admin, once; not the disabled one");
    assert.ok(notices.every(row => row.kind === SHORTLIST_NOTICE_KIND && row.href === shortlistNoticeHref(CONTACT) && row.title.endsWith("submitted the Shortlist form")));

    s.tick(60_000);
    const edit = await noNetwork(() => s.route("PUT", { ...VALID, availableDate: "2027-02-01" }));
    assert.equal(((await edit.json()) as { kind: string }).kind, "edited");
    assert.equal((await readShortlistForm(s.database, CONTACT))?.submittedAt, new Date(NOW).toISOString(), "the first submit's date is kept");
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
    assert.ok((await readShortlistForm(s.database, CONTACT))?.submittedAt, "a complete form saved by an admin counts as submitted");
    await s.route("PUT", VALID);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM notifications"), 0, "the player's later save is an edit: still no notice");
  } finally { await s.proxy.dispose(); }
});

test("shortlisted: live, paid and the form; the admin card says form not submitted until then; staff see the answers", async () => {
  const s = await world();
  try {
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
    assert.deepEqual(await runShortlistGrandfather(s.deps), { shortlistGrandfatherChecked: 0, shortlistGrandfathered: 0, shortlistGrandfatherDone: false }, "off: nothing");
    await db.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1', 'on', '2026-12-22')").run();
    const runs = [];
    for (let index = 0; index < 3; index++) runs.push(await noNetwork(() => runShortlistGrandfather({ ...s.deps, batch: 1 })));
    assert.deepEqual(runs.map(run => [run.shortlistGrandfatherChecked, run.shortlistGrandfathered, run.shortlistGrandfatherDone]), [[1, 1, false], [1, 0, false], [0, 0, true]], "one contact per run, then the end");
    const row = await readShortlistForm(db, CONTACT);
    assert.ok(row?.grandfatheredAt && !row.submittedAt);
    assert.deepEqual([row.answers.currentClub, row.answers.contractExpiry, row.answers.visasHeld, row.answers.availableDate, row.answers.countryPreferences], ["FC Madeup", "2027-06-30", "Schengen", "2027-01-15", ["ES"]]);
    assert.equal(await readShortlistForm(db, "zz-contact"), null);
    assert.equal((await adminShortlist(s.deps, CONTACT))?.shortlisted, true, "grandfathered: shortlisted without a submit");
    assert.equal(await count(db, "SELECT COUNT(*) n FROM shortlist_form_events WHERE kind = 'grandfathered'"), 1);
    assert.ok(await db.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(GRANDFATHER_DONE_KEY).first());

    assert.deepEqual(await runShortlistGrandfather(s.deps), { shortlistGrandfatherChecked: 0, shortlistGrandfathered: 0, shortlistGrandfatherDone: true }, "done: returns at once");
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

test("the card: Fill in your Shortlist form with its button; grandfathered: Check; submitted: Submitted with View / Edit", () => {
  const open = render(createElement(ShortlistFormCard, { form: null }));
  assert.ok(open.includes(SHORTLIST_CARD.title) && open.includes('href="/player/shortlist"') && open.includes(SHORTLIST_CARD.action));
  const review = render(createElement(ShortlistFormCard, { form: { submittedAt: null, grandfatheredAt: "2026-12-22T10:00:00Z" } }));
  assert.ok(review.includes(SHORTLIST_CARD.reviewTitle) && !review.includes(SHORTLIST_CARD.title));
  const done = render(createElement(ShortlistFormCard, { form: { submittedAt: "2026-12-22T10:00:00Z", grandfatheredAt: null } }));
  assert.ok(done.includes(SHORTLIST_CARD.submitted) && done.includes(SHORTLIST_CARD.edit) && done.includes('href="/player/shortlist"') && !done.includes(SHORTLIST_CARD.title));
});

test("the grandfathering route refuses a call without the cron secret", async () => {
  const call = (headers: Record<string, string>) => grandfatherRoute(new Request("https://portal.internal/api/shortlist/grandfather", { method: "POST", headers }));
  assert.equal((await call({})).status, 401);
  const error = console.error;
  console.error = () => undefined;
  try { assert.equal((await call({ "x-fxp-cron": "wrong" })).status, 401); } finally { console.error = error; }
});
