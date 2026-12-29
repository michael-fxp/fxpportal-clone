import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { POST as refreshRoute } from "../src/app/api/players/[id]/refresh/route";
import { PUT as levelRoute } from "../src/app/api/players/[id]/level/route";
import { PlayerDetailView } from "../src/components/player-detail";
import { matchGaps, migratedFit } from "../src/lib/migrated-fit";
import { MIGRATED_LOCKS } from "../src/lib/migrated-access";
import { parsePlayerQuery } from "../src/lib/player-query";
import { PLAYING_LEVEL_FIELD_ID, levelLabel, mapPlayer, matchFieldDefs } from "../src/lib/players";
import { resetFieldCache } from "../src/server/ghl";
import { playerCopyFirst, refreshPlayer, resetCopyRefreshes } from "../src/server/ghl-copy";
import { requestPreview, requesterFacts } from "../src/server/opportunity-request-queue";
import { adminPlayerRequests, fitContext, playerOpportunities, playerRequestRoute } from "../src/server/opportunity-requests";
import { paidHome } from "../src/server/paid-home";
import { getPlayerDetail } from "../src/server/player-detail";
import { applyEmailImport } from "../src/server/player-import-email";
import { anonymisePlayer } from "../src/server/privacy";
import { requestAdminHref } from "../src/lib/opportunities";
import { cvLinkOutcomeOf } from "../src/server/cv-link-switch";
import { EditError, saveCvLink, savePlayerEdit, savePlayerLevel } from "../src/server/player-edit";
import { playerIsLive } from "../src/server/player-stage";
import { runSync } from "../src/server/player-sync";
import { queryPlayers } from "../src/server/players-store";
import { ACTIVE, configFor, cookieFor, count, fakeGhl, ghlFetch, importWorld, person, routeRequest, seedPlayers, withBindings } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";
import { CLEAN } from "../../../.agent/skills/verify/scripts/ghl-player-matching-rows.mjs";

Object.assign(globalThis, { React });

/*
 * Issue #876: opportunity matching and Apply for active players migrated from GHL. The players are seeded through the real import write from a fake GHL (made-up people, `@example.test`),
 * then read by the functions behind the player's Home, Opportunities, the request API, the staff request page and Player Detail.
 */
const NOW = Date.parse("2026-12-29T10:00:00Z"), ZONE = "Europe/London", APP = "http://localhost:3000";
const custom = (id: string, name: string, key: string) => ({ id, name, fieldKey: `contact.${key}`, dataType: "TEXT" });
const FIELDS = [custom("ps", "Program Status", "program_status"), custom("pp", "Primary Position", "primary_position"), custom("sp", "Secondary Position", "secondary_position"), custom("po", "Position/s", "positions"),
  custom("ph", "Passports Held", "passports_held"), custom("pc", "Countries Preferred", "countries_preferred"), custom("cv", "Approved CV Link", "approved_cv_link"), custom("vh", "Video Highlights Link", "video_highlights_link"),
  custom("tp", "FXP Total Price", "fxp_total_price"), custom("ap", "Total Amount Paid", "total_amount_paid"), custom("cc", "Current Club", "current_club"),
  custom(PLAYING_LEVEL_FIELD_ID, "What level are you currently playing?", "application_playing_level"), custom("lt", "Level", "level")];
type Values = Record<string, unknown>;
/** Everything a player needs to fit "de" and to apply, all of it from GHL. */
const COMPLETE: Values = { pp: "ST", ph: "Germany", cv: "https://files.example.test/cv.pdf", vh: "https://youtu.be/abc", [PLAYING_LEVEL_FIELD_ID]: "Semi Pro" };
const BORN = "2005-03-01";

let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

const contact = (id: string, values: Values, dateOfBirth?: string) => ({ ...person(id, "Gil", "Migrated", { tags: ACTIVE }), ...(dateOfBirth ? { dateOfBirth } : {}),
  customFields: Object.entries(values).map(([field, value]) => ({ id: field, value })) });

type Setup = { values?: Values; dob?: string; status?: "active" | "paused" | "completed"; answers?: { sent?: object; draft?: object } };
/** One migrated player (account p-1, contact c-1) and four open Semi Pro striker roles: `de` (EU passport, age 18 to 24), `th` (no age), `old` (age 30 up), and `gk` for goalkeepers. */
async function world({ values = COMPLETE, dob = BORN, status = "active", answers }: Setup = {}) {
  const opened = await importWorld(), { database, files } = opened;
  resetFieldCache(); resetCopyRefreshes();
  ghl = { ...fakeGhl([contact("c-1", values, dob || undefined)]), fields: FIELDS };
  await seedPlayers(configFor(ghl), database, { id: "admin-1" }, [{ contactId: "c-1", status }]);
  const run = (sql: string, ...bind: unknown[]) => database.prepare(sql).bind(...bind).run();
  await run("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('p-1','Gil Migrated','c-1@example.test','player','active',1)");
  await run("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('p-1','c-1','admin-1')");
  if (answers) await run("INSERT INTO player_cv_answers(contact_id, answers, submitted_answers, updated_at) VALUES ('c-1', ?, ?, 't')", JSON.stringify(answers.draft ?? {}), answers.sent ? JSON.stringify(answers.sent) : null);
  for (const [id, country, on, passport, min, max, position] of [["de", "DE", "2026-12-20", "eu", 18, 24, "ST"], ["th", "TH", "2026-12-28", "any", null, null, "ST"], ["old", "SE", "2026-12-21", "any", 30, null, "ST"], ["gk", "SE", "2026-12-22", "any", null, null, "GK"]] as const)
    await run(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, age_min, age_max, created_at, updated_at, division, positions_json, status)
      VALUES (?,?,'Semi Pro',?,'trial',?,?,?,?,'t','t','Division 2',?,'open')`, id, country, position, on, passport, min, max, JSON.stringify([position]));
  const deps = { database, zone: ZONE, now: () => NOW };
  /** What the player's pages would pass as the profile; a migrated player's match must not need it. */
  const context = (profile = { positions: [] as string[], passports: [] as string[] }) => fitContext(database, "p-1", profile, ZONE, NOW);
  const page = async () => playerOpportunities(database, "p-1", await context(), deps);
  const fits = async () => (await page()).fits.map(card => card.id);
  const home = () => paidHome(deps, { id: "p-1", name: "Gil Migrated" }, { positions: [], passports: [] }, undefined);
  const staff = async () => (await requesterFacts(deps, ["p-1"])).get("p-1")!;
  const ask = async (opportunityId: string) => {
    const request = new Request(`${APP}/api/player/opportunities/requests`, { method: "POST", headers: { origin: APP, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ opportunityId, confirmed: true }) });
    const response = await playerRequestRoute(request, deps, { id: "p-1", role: "player", status: "active" }, () => playerIsLive(database, "p-1", []), () => context());
    return { status: response.status, body: await response.json() as { error?: string; reasons?: { reason: string }[] } };
  };
  const requests = async () => (await database.prepare("SELECT opportunity_id, account_id, status FROM opportunity_requests").all()).results;
  /** The player as Home, Fits me and the staff page read it. They must be the same, so the tests assert on one. */
  const player = async () => {
    const mine = (await context()).player;
    assert.deepEqual((await staff()).player, mine, "the staff request page agrees with Fits me");
    assert.equal((await home()).opportunities, (await fits()).length, "Home's count agrees with Fits me");
    return mine;
  };
  const listed = async () => (await queryPlayers(database, parsePlayerQuery("tab=all"))).rows.find(row => row.id === "c-1")!;
  const detail = async () => (await getPlayerDetail(configFor(ghl), database, "c-1", { activity: false, defer: () => undefined }))!;
  const copies = async () => { const row = (await database.prepare("SELECT list_json, contact_json FROM player_contacts WHERE contact_id = 'c-1'").first<{ list_json: string; contact_json: string }>())!;
    return { list: JSON.parse(row.list_json) as Values, contact: JSON.parse(row.contact_json) as { custom: Values } & Values }; };
  const set = (changes: Values) => { ghl.contacts[0].customFields = Object.entries({ ...Object.fromEntries(ghl.contacts[0].customFields.map(field => [field.id, field.value])), ...changes }).map(([id, value]) => ({ id, value })); };
  const saveRange = async (from: string, to: string) => {
    const response = await withBindings(database, files, async () => levelRoute(routeRequest("/api/players/c-1/level", { from, to }, await cookieFor(database, "admin-1"), "PUT"), { params: Promise.resolve({ id: "c-1" }) }));
    assert.equal(response.status, 200);
  };
  /** The three ways GHL reaches the copies: the regular sync, the refresh when a player opens their pages, and a staff refresh. */
  const refreshes = {
    sync: async () => { const done = await runSync(database, "cron", async () => configFor(ghl)); assert.equal(done.status, "done"); return done; },
    background: async () => {
      const work: Promise<unknown>[] = [];
      resetCopyRefreshes();
      assert.equal((await playerCopyFirst(configFor(ghl), database, "c-1", started => { work.push(started); }, Date.now() + 3_600_000)).status, "copy");
      assert.equal(work.length, 1, "a stale copy starts one refresh");
      await Promise.all(work);
    },
    staff: async () => { const response = await withBindings(database, files, async () => refreshRoute(routeRequest("/api/players/c-1/refresh", {}, await cookieFor(database, "admin-1")), { params: Promise.resolve({ id: "c-1" }) })); assert.equal(response.status, 200); },
  };
  return { ...opened, run, deps, context, page, fits, home, staff, ask, requests, player, listed, detail, copies, set, saveRange, refreshes };
}
type World = Awaited<ReturnType<typeof world>>;
const withWorld = (name: string, setup: Setup, work: (w: World) => Promise<void>) => test(name, async () => { const w = await world(setup); try { await work(w); } finally { await w.proxy.dispose(); } });
const without = (...keys: string[]) => Object.fromEntries(Object.entries(COMPLETE).filter(([key]) => !keys.includes(key)));

/* ---------- The four checks (AC 1, 2, 3, 7, 10) ---------- */

withWorld("AC 1, 10: the date of birth on the contact copy gives the age: in range fits, out of range does not; Home, Fits me and the staff page agree", {}, async w => {
  assert.deepEqual(await w.player(), { positions: ["ST"], passport: "EU", tier: "Semi Pro", age: 21 });
  assert.deepEqual((await w.fits()).sort(), ["de", "th"], "18 to 24 fits, 30 and up does not");
});

const POSITIONS: [string, Setup][] = [
  ["Primary Position", { values: COMPLETE }],
  ["Secondary Position", { values: { ...without("pp"), sp: "Striker" } }],
  ["Position/s as text", { values: { ...without("pp"), po: "Striker, Winger" } }],
  ["Position/s as a list", { values: { ...without("pp"), po: ["ST", "CB (3/4)"] } }],
  ["the CV answers the player sent", { values: without("pp"), answers: { sent: { position: "ST, RW" }, draft: { position: "GK" } } }],
  ["Position/s when Primary Position names no position", { values: { ...COMPLETE, pp: "Unsure", po: "ST" } }],
];
for (const [name, setup] of POSITIONS) withWorld(`AC 2, 10: positions from ${name} fit a striker role`, setup, async w => {
  assert.ok((await w.player()).positions.includes("ST"));
  assert.ok((await w.fits()).includes("de"));
  assert.ok(!(await w.fits()).includes("gk"));
});
withWorld("AC 2: only the CV answers the player sent name a position, and only a known one: text from a draft or an unknown word never reaches staff",
  { values: without("pp"), answers: { sent: { position: "DOB 2005-07-03, Winger" }, draft: { position: "ST, DOB 2005-07-03" } } }, async w => {
    assert.deepEqual((await w.player()).positions, ["LW", "RW"]);
    await w.run("UPDATE player_cv_answers SET submitted_answers = NULL");
    assert.deepEqual([(await w.player()).positions, await w.fits()], [[], []], "a draft is not an answer");
    await w.run("INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at) VALUES ('r-1','de','p-1','requested','2026-12-20T00:00:00Z','2026-12-20T00:00:00Z')");
    const preview = await requestPreview({ ...w.deps, hostedCv: async () => false }, "r-1");
    assert.deepEqual(preview?.positions, []);
    assert.doesNotMatch(JSON.stringify(preview), /2005-07-03/);
  });
withWorld("AC 2: with no position anywhere nothing fits", { values: without("pp") }, async w => { assert.deepEqual([(await w.player()).positions, await w.fits()], [[], []]); });

const AGES: [string, Setup, number | null][] = [
  ["the sent CV answers", { dob: "", answers: { sent: { personal: { dob: "2004-06-01" } }, draft: { personal: { dob: "1990-01-01" } } } }, 22],
  ["the draft CV answers", { dob: "", answers: { draft: { personal: { dob: "2004-06-01" } } } }, 22],
  ["the contact before the CV answers", { answers: { sent: { personal: { dob: "1990-01-01" } } } }, 21],
  ["the CV answers when the contact's date is not possible", { dob: "2090-01-01", answers: { sent: { personal: { dob: "2004-06-01" } } } }, 22],
  ["nowhere", { dob: "" }, null],
  ["nowhere, with a broken answer", { dob: "", answers: { sent: { personal: { dob: "1 June" } } } }, null],
];
for (const [name, setup, age] of AGES) withWorld(`AC 7, 10: the age comes from ${name}`, setup, async w => {
  assert.equal((await w.player()).age, age);
  assert.deepEqual((await w.fits()).sort(), age === null ? ["th"] : ["de", "th"], "with no age, only a role with no age range fits");
});

withWorld("AC 3: preferred countries rank the matching roles by region and mark a Strong Fit; without them the newest leads and none is strong", { values: { ...COMPLETE, pc: "Germany" } }, async w => {
  assert.ok((await w.context()).regions.length);
  assert.deepEqual((await w.page()).fits.map(card => [card.id, card.strong]), [["de", true], ["th", false]]);
  w.set({ pc: "" });
  await w.refreshes.staff();
  assert.deepEqual((await w.page()).fits.map(card => [card.id, card.strong]), [["th", false], ["de", false]]);
});

withWorld("AC 10: a passport and a level that do not fit keep a role out on every surface", { values: { ...COMPLETE, ph: "Brazil", [PLAYING_LEVEL_FIELD_ID]: "Amateur" } }, async w => {
  assert.deepEqual(await w.player(), { positions: ["ST"], passport: "Non-EU", tier: "Amateur", age: 21 });
  assert.deepEqual(await w.fits(), []);
  assert.equal((await w.ask("de")).status, 409);
});

/* ---------- Apply (AC 4, 8, 9) ---------- */

withWorld("AC 4: a complete migrated player with only GHL data requests a role: 200, one row; a role that does not fit is refused", {}, async w => {
  assert.equal((await w.ask("old")).status, 409);
  assert.deepEqual(await w.requests(), []);
  assert.equal((await w.ask("de")).status, 200);
  assert.deepEqual(await w.requests(), [{ opportunity_id: "de", account_id: "p-1", status: "requested" }]);
});

/** Whether "Approved CV" is locked on Home, on Opportunities, in the request API and in both staff views. */
async function cvLocks(w: World) {
  const page = await w.page(), answer = await w.ask("de"), admin = await adminPlayerRequests(w.database, "c-1", w.deps);
  return {
    home: (await w.home()).unlock?.some(item => item.title === MIGRATED_LOCKS.cv_missing.title) ?? false,
    opportunities: page.lock.locked && page.lock.reasons.some(item => item.reason === "cv_missing"),
    api: answer.status === 409 && !!answer.body.reasons?.some(item => item.reason === "cv_missing"),
    queue: (await w.staff()).locked.includes(MIGRATED_LOCKS.cv_missing.staff), record: !!admin?.lockReasons.some(item => item.reason === "cv_missing"),
  };
}
const all = (locked: boolean) => ({ home: locked, opportunities: locked, api: locked, queue: locked, record: locked });
const LINKS: [string, unknown, boolean][] = [
  ["https://drive.google.com/file/d/abc/view", "https://drive.google.com/file/d/abc/view", false], ["a note around an https link", "My CV: https://files.example.test/cv.pdf (new)", false], ["HTTPS in capitals", "HTTPS://files.example.test/cv.pdf", false],
  ["no link", "", true], ["http://", "http://files.example.test/cv.pdf", true], ["a bare domain", "drive.google.com/file/d/abc/view", true], ["words", "on its way", true], ["javascript:", "javascript:alert(1)", true],
];
for (const [name, link, locked] of LINKS) withWorld(`AC 8: a GHL CV link that is ${name} ${locked ? "keeps" : "lifts"} the Approved CV lock in all places`, { values: { ...COMPLETE, cv: link } }, async w => { assert.deepEqual(await cvLocks(w), all(locked)); });
const OTHER_FIELD = "https://drive.google.com/file/d/abc/view";
for (const [name, values, locked] of [
  ["a bare CV Link with the same link as https:// in another field", { cv: "drive.google.com/file/d/abc/view", cc: OTHER_FIELD }, true], ["no CV Link, with an https:// link in another field", { cv: "", cc: OTHER_FIELD, vh: OTHER_FIELD }, true],
  ["a bare CV Link beside an https:// link that is not the CV", { cv: "drive.google.com/file/d/abc/view and https://example.test/blog" }, true], ["an https:// CV Link with the bare link in another field", { cv: OTHER_FIELD, cc: "drive.google.com/file/d/abc/view" }, false],
] as [string, Values, boolean][]) withWorld(`AC 8: only the CV Link field counts: ${name} ${locked ? "keeps" : "lifts"} the lock`, { values: { ...COMPLETE, ...values } }, async w => { assert.deepEqual(await cvLocks(w), all(locked)); });
withWorld("AC 8: an approved portal CV still lifts the lock with no link; one in review does not", { values: without("cv") }, async w => {
  await w.run("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,created_at,updated_at) VALUES ('c-1','p-1','Gil','own','for_review','t','t')");
  assert.deepEqual(await cvLocks(w), all(true));
  await w.run("UPDATE player_cvs SET status = 'approved'");
  assert.deepEqual(await cvLocks(w), all(false));
});

const BLOCKED: [string, Setup, string][] = [
  ["Paused", { status: "paused" }, "membership_paused"], ["Completed", { status: "completed" }, "membership_completed"],
  ["owing a balance", { values: { ...COMPLETE, tp: "2500", ap: "1000" } }, "balance_outstanding"],
  ["without a level", { values: without(PLAYING_LEVEL_FIELD_ID) }, "level_missing"], ["without a video", { values: without("vh") }, "video_missing"],
];
for (const [name, setup, reason] of BLOCKED) withWorld(`AC 9: with an https CV link, a player ${name} is refused with that reason alone and nothing is written`, setup, async w => {
  const answer = await w.ask("de");
  assert.deepEqual([answer.status, answer.body.reasons?.map(item => item.reason)], [409, [reason]]);
  assert.ok(answer.body.error);
  assert.deepEqual(await w.requests(), []);
});

/* ---------- Whose data (AC 5, 14) ---------- */

withWorld("AC 14: a sibling's contact on the account's newest registration, and a profile read from it, supply nothing", { values: { [PLAYING_LEVEL_FIELD_ID]: "Semi Pro" }, dob: "" }, async w => {
  ghl.contacts.push(contact("c-sib", { ...COMPLETE, pc: "Germany", [PLAYING_LEVEL_FIELD_ID]: "Mid-Level Pro" }, BORN));
  const sibling = configFor(ghl);
  await w.run("DELETE FROM player_seed");
  await seedPlayers(sibling, w.database, { id: "admin-1" }, [{ contactId: "c-sib", status: "active" }]);
  await w.run("INSERT INTO player_cv_answers(contact_id, answers, updated_at) VALUES ('c-sib', ?, 't')", JSON.stringify({ position: "ST", personal: { dob: BORN } }));
  // An old-flow registration matched by the guardian's email: its contact is the sibling's.
  await w.run(`INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json,status,submitted_at,flow_version,player_account_id) VALUES ('s-1','guardian@example.test','c-sib','{}','[]','approved','2026-12-20T00:00:00Z',1,'p-1')`);
  const context = await w.context({ positions: ["ST"], passports: ["Germany"] });
  assert.deepEqual([context.player, context.regions], [{ positions: [], passport: "", tier: "Semi Pro", age: null }, []]);
  assert.deepEqual((await w.staff()).player, context.player);
  assert.deepEqual((await cvLocks(w)), all(true), "nor the CV link");
});

withWorld("AC 5: a flow-2 player is matched by their plan as before: GHL's Position/s, contact date of birth, preferred countries and CV link change nothing", { values: { ...without("pp"), po: "GK", pc: "Thailand" }, dob: "1990-01-01", answers: { sent: { position: "GK", personal: { dob: "1980-01-01" } } } }, async w => {
  await w.run(`INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json,status,submitted_at,flow_version,player_account_id) VALUES ('s-2','c-1@example.test','c-1','{}','[]','funds_received','2026-12-01T00:00:00Z',2,'p-1')`);
  await w.run(`INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, playing_level, profile_json, created_at, updated_at)
    VALUES ('s-2', 'GIL001', 'REF-s-2', 'one_window', '[]', 'full', 250000, 263000, 13000, '2026-12-31', 'PH', 'EUR', 'Payer', 'p@example.test', '+63900', 'Entry Pro', ?, 't', 't')`, JSON.stringify({ dateOfBirth: BORN, passports: "Germany", positions: ["ST"] }));
  const context = await w.context({ positions: [], passports: ["Germany"] });
  assert.deepEqual([context.player, context.regions], [{ positions: ["ST"], passport: "EU", tier: "Semi Pro", age: 21 }, []], "GHL's level still leads (#635)");
  assert.deepEqual((await w.staff()).player, context.player);
  assert.deepEqual((await playerOpportunities(w.database, "p-1", context, w.deps)).fits.map(card => card.id).sort(), ["de", "th"]);
  assert.equal((await paidHome(w.deps, { id: "p-1", name: "Gil" }, { positions: [], passports: ["Germany"] }, undefined)).opportunities, 2);
  assert.equal((await w.detail()).matchGaps, undefined, "and no missing-field alert");
});

test("Position/s stays apart from the main positions, so a plan's positions are not replaced; it is read by key, not by the last part of its name", () => {
  const defs = matchFieldDefs([...FIELDS, custom("pr", "Passport/s", "passport_list")]);
  assert.deepEqual(defs.positions.map(field => field.id), ["po"]);
  const read = (values: Values) => { const { positions, listedPositions } = mapPlayer(contact("c", values) as never, defs); return { positions, listedPositions }; };
  assert.deepEqual(read({ po: "Striker, Unsure" }), { positions: [], listedPositions: ["ST", "Unsure"] });
  assert.deepEqual(read({ pp: "CB", po: "Striker" }), { positions: ["CB"], listedPositions: undefined });
});

/* ---------- Fresh from GHL (AC 11, 15, 16) ---------- */

withWorld("AC 11: the regular sync brings a changed level and Position/s to the Players list and to matching, and no other profile field", { values: { ...without("pp"), po: "CB", [PLAYING_LEVEL_FIELD_ID]: "Amateur" } }, async w => {
  assert.deepEqual(await w.fits(), []);
  const before = await w.copies();
  w.set({ po: "ST, LW", [PLAYING_LEVEL_FIELD_ID]: "Entry Pro", ph: "Brazil", cc: "New FC", cv: "", vh: "", pc: "Thailand", tp: "9000" });
  Object.assign(ghl.contacts[0], { dateOfBirth: "1990-01-01", phone: "+630000" });
  assert.equal((await w.refreshes.sync()).refreshed, 1);
  const listed = await w.listed(), after = await w.copies();
  assert.deepEqual([listed.positions, listed.level], [["ST", "LW"], "Entry Pro"]);
  assert.deepEqual(await w.player(), { positions: ["ST", "LW"], passport: "EU", tier: "Entry Pro", age: 21 });
  assert.deepEqual((await w.fits()).sort(), ["de", "th"]);
  assert.deepEqual(after.list, { ...before.list, listedPositions: ["ST", "LW"], level: "Entry Pro" });
  assert.deepEqual(after.contact, { ...before.contact, custom: { ...before.contact.custom, "contact.positions": "ST, LW", "contact.application_playing_level": "Entry Pro" } });
  assert.equal((await w.refreshes.sync()).refreshed, 0, "nothing changed: nothing written");
  // GHL gets a Primary Position: it takes over from Position/s.
  w.set({ pp: "GK" });
  await w.refreshes.sync();
  assert.deepEqual([(await w.listed()).positions, (await w.player()).positions], [["GK"], ["GK"]]);
});
withWorld("AC 11: a GHL text range is read by the sync; a level and positions GHL does not have never clear the portal's", {}, async w => {
  w.set({ [PLAYING_LEVEL_FIELD_ID]: "Low Semi-Pro to Mid Semi-Pro" });
  await w.refreshes.sync();
  assert.equal(levelLabel(await w.listed()), "Entry Semi Pro to Semi Pro");
  w.set({ [PLAYING_LEVEL_FIELD_ID]: "Entry Pro" });
  await w.refreshes.sync();
  assert.equal(levelLabel(await w.listed()), "Entry Pro", "one level again: no lower end is left");
  w.set({ [PLAYING_LEVEL_FIELD_ID]: "", pp: "" });
  await w.refreshes.sync();
  assert.deepEqual(await w.player(), { positions: ["ST"], passport: "EU", tier: "Entry Pro", age: 21 });
});
withWorld("a copy written after the sync began to read GHL is newer: the sync leaves its level and positions; a broken copy does not stop the others", {}, async w => {
  w.set({ pp: "GK", [PLAYING_LEVEL_FIELD_ID]: "Amateur" });
  await w.run("UPDATE player_contacts SET contact_copied_at = '2999-01-01T00:00:00.000Z'");
  await w.refreshes.sync();
  assert.deepEqual([(await w.listed()).positions, (await w.listed()).level], [["ST"], "Semi Pro"]);
  await w.run("UPDATE player_contacts SET contact_copied_at = NULL, contact_json = '{}'");
  await w.run("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,list_json,contact_json) VALUES ('c-2','Bad','Copy','c-2@example.test','active','import','t','t','{broken','{broken')");
  ghl.contacts.push(contact("c-2", COMPLETE));
  await w.refreshes.sync();
  assert.deepEqual([(await w.listed()).positions, (await w.listed()).level, (await w.copies()).contact], [["GK"], "Amateur", {}], "no copy: only the list columns");
});

for (const how of ["sync", "background", "staff"] as const) {
  withWorld(`AC 15, 16 (${how}): a level range set in the portal stays, with its upper end in both copies, also after a later save of another field`, {}, async w => {
    await w.saveRange("Entry Semi Pro", "High Semi Pro");
    const saved = () => w.database.prepare("SELECT * FROM player_level_ranges").first();
    const range = await saved();
    w.set({ [PLAYING_LEVEL_FIELD_ID]: "Amateur", lt: "Amateur to Entry Pro", pp: "RW" });
    const check = async (when: string) => {
      const { list, contact: copy } = await w.copies();
      assert.deepEqual([list.level, list.levelFrom, copy.custom["contact.application_playing_level"]], ["High Semi Pro", undefined, "High Semi Pro"], when);
      assert.deepEqual([levelLabel(await w.listed()), levelLabel((await w.detail()).player)], Array(2).fill("Entry Semi Pro to High Semi Pro"), when);
      assert.deepEqual([(await w.listed()).positions, (await w.player()).positions, (await w.player()).tier], [["RW"], ["RW"], "High Semi Pro"], when);
      assert.deepEqual(await saved(), range, when);
    };
    await w.refreshes[how]();
    await check("after the refresh");
    await savePlayerEdit(configFor(ghl), w.database, { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" });
    await check("after an unrelated save in Edit player");
    await w.refreshes[how]();
    await check("after the next refresh");
    await w.saveRange("Entry Pro", "Entry Pro");
    await w.refreshes[how]();
    assert.equal(levelLabel(await w.listed()), "Entry Pro", "staff change it in the portal");
  });
  withWorld(`AC 15, 16 (${how}): without a range the new GHL level and positions show, also after a later save of another field`, { values: { ...without("pp"), po: "CB" } }, async w => {
    w.set({ [PLAYING_LEVEL_FIELD_ID]: "Entry Pro", po: "ST" });
    await w.refreshes[how]();
    const check = async (when: string) => assert.deepEqual([levelLabel(await w.listed()), (await w.listed()).positions, await w.player()], ["Entry Pro", ["ST"], { positions: ["ST"], passport: "EU", tier: "Entry Pro", age: 21 }], when);
    await check("after the refresh");
    await savePlayerEdit(configFor(ghl), w.database, { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" });
    await check("after an unrelated save in Edit player");
  });
}

/* ---------- The sync's limits (review of PR #881) ---------- */

/** Makes the player a paid, live new-flow player with a plan. */
async function onPlan(w: World, level: string) {
  await w.run(`INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json,status,submitted_at,flow_version,player_account_id) VALUES ('s-2','c-1@example.test','c-1','{}','[]','funds_received','2026-12-01T00:00:00Z',2,'p-1')`);
  await w.run(`INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, playing_level, profile_json, created_at, updated_at)
    VALUES ('s-2', 'GIL001', 'REF-s-2', 'one_window', '[]', 'full', 250000, 263000, 13000, '2026-12-31', 'PH', 'EUR', 'Payer', 'p@example.test', '+63900', ?, ?, 't', 't')`, level, JSON.stringify({ dateOfBirth: BORN, passports: "Germany", positions: ["ST"] }));
}
withWorld("AC 5: the regular sync changes only the names and email of a flow-2 player: the level and positions they match on stay", {}, async w => {
  await onPlan(w, "Semi Pro");
  const read = async () => { const context = await w.context(); return { context: context.player, staff: (await w.staff()).player, fits: (await playerOpportunities(w.database, "p-1", context, w.deps)).fits.map(card => card.id).sort(), copies: await w.copies() }; };
  const before = await read();
  assert.deepEqual(before.fits, ["de", "th"]);
  w.set({ [PLAYING_LEVEL_FIELD_ID]: "Amateur", pp: "GK", po: "GK" });
  ghl.contacts[0].lastName = "Renamed";
  assert.equal((await w.refreshes.sync()).refreshed, 1);
  assert.deepEqual(await read(), before);
  assert.equal((await w.database.prepare("SELECT last_name FROM player_contacts").first<{ last_name: string }>())?.last_name, "Renamed");
});
withWorld("a flow-2 player's own Primary Position text still leads in the staff facts, as before, when Position/s names a position", { values: { ...COMPLETE, pp: "Unsure", po: "ST" } }, async w => {
  await onPlan(w, "Semi Pro");
  assert.deepEqual((await w.staff()).player.positions, ["Unsure"]);
});

withWorld("Players and matching read positions the same way with no contact copy: Position/s from the sync, and Position/s behind a Primary Position that names none", { values: without("pp") }, async w => {
  await w.run("UPDATE player_contacts SET contact_json = '{}'");
  w.set({ po: "ST" });
  await w.refreshes.sync();
  assert.deepEqual([(await w.listed()).positions, (await w.player()).positions, (await w.fits()).sort()], [["ST"], ["ST"], ["de", "th"]]);
  w.set({ pp: "Unsure", po: "RW" });
  await w.refreshes.sync();
  assert.deepEqual([(await w.listed()).positions, (await w.player()).positions], [["RW"], ["RW"]]);
});

const GONE: [string, Values, Values, { positions: string[]; level: string }][] = [
  ["Secondary Position", { sp: "RW" }, { pp: "ST" }, { positions: ["ST", "RW"], level: "Semi Pro" }],
  ["Primary Position, with a new Secondary Position", {}, { sp: "RW" }, { positions: ["ST", "RW"], level: "Semi Pro" }],
  ["both positions, with a new Position/s", {}, { po: "GK" }, { positions: ["ST"], level: "Semi Pro" }],
  ["the Application Playing Level, with a new Level text", {}, { lt: "Amateur" }, { positions: ["ST"], level: "Amateur" }],
];
for (const [name, seeded, now, kept] of GONE) for (const gone of ["omits", "has a blank"] as const) for (const copy of ["with", "without"] as const) {
  // Without a contact copy nothing says which level field the level came from, so GHL's text is the level.
  if (copy === "without" && "lt" in now) continue;
  withWorld(`the sync never clears a value of the portal's copies: GHL ${gone} ${name} (${copy} a contact copy)`, { values: { ...COMPLETE, ...seeded } }, async w => {
    if (copy === "without") await w.run("UPDATE player_contacts SET contact_json = '{}'");
    const before = await w.copies(), blank = Object.fromEntries(["pp", "sp", "po", "lt", PLAYING_LEVEL_FIELD_ID].map(key => [key, ""]));
    ghl.contacts[0].customFields = Object.entries({ ...(gone === "omits" ? {} : blank), ...now }).map(([id, value]) => ({ id, value }));
    await w.refreshes.sync();
    const listed = await w.listed(), player = await w.player();
    assert.deepEqual([listed.positions, player.positions, listed.level, player.tier], [kept.positions, kept.positions, kept.level, kept.level]);
    const after = await w.copies();
    // GHL's new level is the level, so the old Application Playing Level is gone from the copy; every other value stays.
    const replaced = "lt" in now ? Object.keys(before.contact.custom).filter(key => before.contact.custom[key] === COMPLETE[PLAYING_LEVEL_FIELD_ID]) : [];
    if ("lt" in now) assert.equal(replaced.length, 1);
    for (const [key, value] of Object.entries(before.contact.custom ?? {})) if (value) assert.deepEqual(after.contact.custom[key] || undefined, replaced.includes(key) ? undefined : value, key);
  });
}

for (const [name, second] of [["a newer change", { pp: "RW", [PLAYING_LEVEL_FIELD_ID]: "Entry Pro" }], ["the values the portal already has", {}]] as [string, Values][])
  withWorld(`a sync that read GHL earlier never writes over a later one that found ${name}`, {}, async w => {
    // The first run reads GHL (GK, Amateur), then waits before its first write.
    let release = () => undefined as void, reached = () => undefined as void;
    const held = new Promise<void>(resolve => { release = resolve; }), read = new Promise<void>(resolve => { reached = resolve; });
    const slow = new Proxy(w.database, { get: (target, key) => {
      if (key === "batch") return async (statements: D1PreparedStatement[]) => { reached(); await held; return target.batch(statements); };
      const value = Reflect.get(target, key) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    } });
    w.set({ pp: "GK", [PLAYING_LEVEL_FIELD_ID]: "Amateur" });
    const first = runSync(slow, "cron", async () => configFor(ghl));
    await read;
    await new Promise(resolve => setTimeout(resolve, 5));
    w.set({ ...COMPLETE, ...second });
    await w.refreshes.sync();
    const newer = await w.copies();
    release();
    assert.equal((await first).status, "done");
    assert.deepEqual(await w.copies(), newer);
    // The guard holds back only the older read: the next run writes as usual.
    w.set({ pp: "CB" });
    await new Promise(resolve => setTimeout(resolve, 5));
    await w.refreshes.sync();
    assert.deepEqual((await w.player()).positions, ["CB"]);
  });

/* ---------- One write path, one read path (review 2 of PR #881) ---------- */

/** A gate: `wait` tells that it was reached and holds the caller until `open`. */
function gate() {
  let open = () => undefined as void, arrive = () => undefined as void;
  const opened = new Promise<void>(resolve => { open = resolve; }), reached = new Promise<void>(resolve => { arrive = resolve; });
  return { reached, open, wait: async () => { arrive(); await opened; } };
}
/** A GHL config that waits at `hold` after GHL answered the first request whose path starts with `path`, before the portal has the answer. */
function heldAnswer(path: string, hold: ReturnType<typeof gate>) {
  const config = configFor(ghl), real = config.fetchImpl!;
  let held = false;
  return { ...config, fetchImpl: (async (input: unknown, init?: RequestInit) => {
    const response = await real(input as string, init);
    if (!held && new URL(String(input)).pathname.includes(path)) { held = true; const body = await response.text(); await hold.wait(); return new Response(body, response); }
    return response;
  }) as typeof fetch };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const ENTRY_PRO: Values = { ...COMPLETE, [PLAYING_LEVEL_FIELD_ID]: "Entry Pro" };

for (const how of ["sync", "background", "staff"] as const) withWorld(`free text in Position/s is no position anywhere, whoever wrote the copy (${how})`, {}, async w => {
  assert.equal((await w.ask("de")).status, 200);
  const { id } = (await w.database.prepare("SELECT id FROM opportunity_requests").first<{ id: string }>())!;
  await w.run("UPDATE player_contacts SET list_json = json_set(list_json, '$.positions', json('[]'), '$.primaryPositions', json('[]')), contact_json = json_remove(contact_json, '$.custom.\"contact.primary_position\"')");
  w.set({ pp: "", po: "DOB 2005-07-03" });
  await w.refreshes[how]();
  const shown = { preview: (await requestPreview({ ...w.deps, hostedCv: async () => false }, id))?.positions, matching: (await w.player()).positions, players: await w.listed(), detail: (await w.detail()).player };
  assert.deepEqual([shown.preview, shown.matching, shown.players.positions, shown.detail.positions], [[], [], [], []]);
  assert.ok(![shown, (await w.copies()).list].some(value => JSON.stringify(value).includes("2005-07-03")), "nor as text beside the positions");
  // Beside a position, only the position counts.
  w.set({ po: "Striker, DOB 2005-07-03" });
  await w.refreshes[how]();
  assert.deepEqual([(await requestPreview({ ...w.deps, hostedCv: async () => false }, id))?.positions, (await w.listed()).positions, (await w.detail()).player.positions], [["ST"], ["ST"], ["ST"]]);
});

for (const how of ["sync", "background", "staff"] as const) for (const [name, blank] of [["a list of blanks", [" "]], ["an empty list", []], ["a blank text", " "], ["null", null]] as const)
  withWorld(`${name} never replaces a saved position in either copy: Player Detail and Players agree (${how})`, { values: { ...COMPLETE, sp: "RW" } }, async w => {
    w.set({ sp: blank });
    await w.refreshes[how]();
    const listed = await w.listed(), detail = await w.detail(), form = Object.fromEntries((detail.edit?.fields ?? []).map(entry => [entry.key, entry.value]));
    assert.deepEqual([listed.positions, detail.player.positions, (await w.player()).positions], [["ST", "RW"], ["ST", "RW"], ["ST", "RW"]]);
    assert.deepEqual([form["cf.pp"], form["cf.sp"], (await w.copies()).contact.custom["contact.secondary_position"]], ["ST", "RW", "RW"]);
  });

withWorld("two runs of the sync: the one whose GHL read is the later one wins, whichever run started first", {}, async w => {
  // The cron run starts and waits before it reads the contacts; a manual run starts later, reads and finishes.
  const hold = gate(), cron = runSync(w.database, "cron", async () => { await hold.wait(); return configFor(ghl); });
  await hold.reached;
  await tick();
  w.set(ENTRY_PRO);
  assert.equal((await runSync(w.database, "manual", async () => configFor(ghl))).status, "done");
  assert.equal((await w.listed()).level, "Entry Pro");
  await tick();
  w.set({ pp: "RW", [PLAYING_LEVEL_FIELD_ID]: "Amateur" });
  hold.open();
  assert.equal((await cron).status, "done");
  assert.deepEqual([(await w.listed()).positions, (await w.listed()).level, (await w.player()).positions, (await w.player()).tier], [["RW"], "Amateur", ["RW"], "Amateur"]);
  // The other way round: a run whose answer is held while a later run reads newer values and finishes.
  const slow = gate(), older = runSync(w.database, "cron", async () => heldAnswer("/contacts/search", slow));
  await slow.reached;
  await tick();
  w.set({ pp: "GK", [PLAYING_LEVEL_FIELD_ID]: "Semi Pro" });
  await w.refreshes.sync();
  slow.open();
  assert.equal((await older).status, "done");
  assert.deepEqual([(await w.listed()).positions, (await w.listed()).level, (await w.player()).positions, (await w.player()).tier], [["GK"], "Semi Pro", ["GK"], "Semi Pro"]);
});
withWorld("equal read times: the first write wins, and the next run brings the newer values", {}, async w => {
  const realNow = Date.now, RealDate = Date, at = Date.now() + 60_000;
  const frozen = class extends RealDate { constructor(...args: [] | [string | number | Date]) { if (args.length) super(args[0]); else super(at); } static now() { return at; } } as DateConstructor;
  try {
    globalThis.Date = frozen;
    w.set(ENTRY_PRO);
    await w.refreshes.sync();
    w.set({ pp: "RW", [PLAYING_LEVEL_FIELD_ID]: "Amateur" });
    await w.refreshes.sync();
  } finally { globalThis.Date = RealDate; Date.now = realNow; }
  assert.deepEqual([(await w.listed()).positions, (await w.listed()).level], [["ST"], "Entry Pro"]);
  await w.run("UPDATE player_contacts SET ghl_read_at = '2026-01-01T00:00:00.000Z'");
  await w.refreshes.sync();
  assert.deepEqual([(await w.listed()).positions, (await w.listed()).level], [["RW"], "Amateur"]);
});

for (const how of ["one player", "staff"] as const) withWorld(`a refresh (${how}) that read GHL before a sync never brings the old level and positions back: the request is refused`, {}, async w => {
  await w.run(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status)
    VALUES ('pro','DE','Entry Pro','ST','trial','2026-12-20','any','t','t','Division 1','["ST"]','open')`);
  w.set(ENTRY_PRO);
  const hold = gate(), refresh = refreshPlayer(heldAnswer("/contacts/c-1", hold), w.database, "c-1", how === "staff" ? { id: "admin-1" } : undefined);
  await hold.reached;
  await tick();
  w.set({ pp: "RW", [PLAYING_LEVEL_FIELD_ID]: "Amateur", cc: "New FC" });
  await w.refreshes.sync();
  await tick();
  hold.open();
  assert.notEqual(await refresh, "missing");
  assert.deepEqual([(await w.listed()).positions, (await w.listed()).level], [["RW"], "Amateur"]);
  assert.deepEqual([(await w.ask("pro")).status, await w.requests()], [409, []]);
  assert.equal((await w.listed()).club, "New FC", "it read GHL again, so what it answers as refreshed is refreshed");
  assert.equal(Number((await w.database.prepare("SELECT count(*) AS n FROM audit_events WHERE action = 'player.synced'").first<{ n: number }>())!.n), how === "staff" ? 1 : 0, "one entry in the history");
});

for (const how of ["background", "staff"] as const) withWorld(`a portal range stays in both copies when GHL's field list omits the Application Playing Level (${how}), also after a phone-only save`, {}, async w => {
  await w.saveRange("Entry Semi Pro", "High Semi Pro");
  ghl.fields = FIELDS.filter(entry => entry.id !== PLAYING_LEVEL_FIELD_ID);
  ghl.contacts[0].customFields = ghl.contacts[0].customFields.filter(entry => entry.id !== PLAYING_LEVEL_FIELD_ID);
  w.set({ lt: "Amateur" });
  resetFieldCache();
  const check = async (when: string) => {
    const detail = await w.detail();
    assert.deepEqual([levelLabel(await w.listed()), levelLabel(detail.player), detail.levels?.range, (await w.player()).tier, (await w.fits()).sort()],
      ["Entry Semi Pro to High Semi Pro", "Entry Semi Pro to High Semi Pro", { from: "Entry Semi Pro", to: "High Semi Pro" }, "High Semi Pro", ["de", "th"]], when);
  };
  await w.refreshes[how]();
  await check("after the refresh");
  await savePlayerEdit(configFor(ghl), w.database, { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" });
  await check("after a phone-only save");
  // GHL lists the field again: the range is still there, and is the one value of the field.
  ghl.fields = FIELDS; resetFieldCache();
  w.set({ [PLAYING_LEVEL_FIELD_ID]: "Amateur" });
  await w.refreshes.sync();
  await check("after the next sync");
});
withWorld("a phone-only save keeps the positions when GHL's field list omits a position field", { values: { ...COMPLETE, sp: "RW" } }, async w => {
  ghl.fields = FIELDS.filter(entry => entry.id !== "sp" && entry.id !== "pp");
  resetFieldCache();
  for (const step of [() => w.refreshes.staff(), () => savePlayerEdit(configFor(ghl), w.database, { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" })]) {
    await step();
    assert.deepEqual([(await w.listed()).positions, (await w.detail()).player.positions, (await w.player()).positions], [["ST", "RW"], ["ST", "RW"], ["ST", "RW"]]);
  }
});
withWorld("a phone-only save that waits for GHL while a sync lands keeps the sync's level and positions", {}, async w => {
  const hold = gate(), save = savePlayerEdit(heldAnswer("/contacts/c-1", hold), w.database, { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" });
  await hold.reached;
  w.set({ pp: "RW", [PLAYING_LEVEL_FIELD_ID]: "Amateur" });
  await w.refreshes.sync();
  hold.open();
  await save;
  assert.deepEqual([(await w.listed()).positions, (await w.listed()).level, (await w.copies()).contact.phone], [["RW"], "Amateur", "+639170000000"]);
});
withWorld("staff clear a position in Edit player: it is gone from both copies, and a sync of a GHL that has none leaves it so", { values: { ...COMPLETE, sp: "RW" } }, async w => {
  await savePlayerEdit(configFor(ghl), w.database, { id: "admin-1" }, "c-1", { "cf.sp": "" });
  await w.refreshes.sync();
  assert.deepEqual([(await w.listed()).positions, (await w.detail()).player.positions, (await w.player()).positions], [["ST"], ["ST"], ["ST"]]);
});

withWorld("a player with no GHL read on record takes the first one, and every write records its read; a full copy's time is not the sync's to change", {}, async w => {
  const times = async () => (await w.database.prepare("SELECT ghl_read_at, contact_copied_at FROM player_contacts").first<{ ghl_read_at: string | null; contact_copied_at: string }>())!;
  const seeded = await times();
  assert.equal(seeded.ghl_read_at, null);
  await tick();
  w.set(ENTRY_PRO);
  const started = new Date().toISOString();
  await w.refreshes.sync();
  const synced = await times();
  assert.equal((await w.listed()).level, "Entry Pro");
  assert.ok(synced.ghl_read_at! >= started && synced.ghl_read_at! <= new Date().toISOString());
  assert.equal(synced.contact_copied_at, seeded.contact_copied_at);
  await tick();
  assert.equal((await w.refreshes.sync()).refreshed, 0);
  assert.ok((await times()).ghl_read_at! > synced.ghl_read_at!, "a read that found nothing new is on record too");
  await w.refreshes.staff();
  assert.ok((await times()).contact_copied_at > seeded.contact_copied_at);
});
for (const save of ["a level save", "a position save in Edit player"] as const) withWorld(`a sync that read GHL before ${save} never writes over it`, {}, async w => {
  const hold = gate(), run = runSync(w.database, "cron", async () => heldAnswer("/contacts/search", hold));
  await hold.reached;
  await tick();
  if (save === "a level save") await w.saveRange("Entry Pro", "Entry Pro"); else await savePlayerEdit(configFor(ghl), w.database, { id: "admin-1" }, "c-1", { "cf.pp": "RW" });
  const saved = await w.copies();
  hold.open();
  assert.equal((await run).status, "done");
  assert.deepEqual(await w.copies(), saved);
});
withWorld("the page-open refresh brings the other fields once the full copy is 15 minutes old, also right after a sync", {}, async w => {
  const opened = async (at: number) => { const work: Promise<unknown>[] = []; resetCopyRefreshes(); await playerCopyFirst(configFor(ghl), w.database, "c-1", started => { work.push(started); }, at); await Promise.all(work); return work.length; };
  const copied = Date.parse((await w.database.prepare("SELECT contact_copied_at FROM player_contacts").first<string>("contact_copied_at"))!), age = 15 * 60 * 1000;
  w.set({ cc: "New FC", pp: "RW" });
  await tick();
  await w.refreshes.sync();
  assert.equal(await opened(copied + age), 0, "15 minutes: not yet, and the sync did not make it older");
  assert.notEqual((await w.listed()).club, "New FC", "the sync brings the level and positions only");
  await tick();
  assert.equal(await opened(copied + age + 1), 1, "nor newer");
  assert.equal((await w.listed()).club, "New FC");
});

/* ---------- Every write is a compare-and-set (review 3 of PR #881) ---------- */

const AMATEUR_RW: Values = { pp: "RW", [PLAYING_LEVEL_FIELD_ID]: "Amateur" };
/** A database that runs `before` ahead of every batch that writes a player's row, once the row was read for it. */
function beforeWrite(database: D1Database, before: () => Promise<unknown>): D1Database {
  let writes = false;
  return new Proxy(database, { get: (target, key) => {
    if (key === "prepare") return (sql: string) => { if (/UPDATE player_contacts SET/.test(sql)) writes = true; return target.prepare(sql); };
    if (key === "batch") return async (statements: D1PreparedStatement[]) => { if (writes) { writes = false; await before(); } return target.batch(statements); };
    const value = Reflect.get(target, key) as unknown;
    return typeof value === "function" ? value.bind(target) : value;
  } });
}
/** The same, only ahead of the first such batch. */
const heldWrite = (database: D1Database, hold: ReturnType<typeof gate>) => { let first = true; return beforeWrite(database, async () => { if (first) { first = false; await hold.wait(); } }); };
const seen = async (w: World) => { const listed = await w.listed(), player = await w.player(), { player: detail } = await w.detail(); return [listed.positions, listed.level, player.positions, player.tier, detail.positions, detail.level]; };
const RW_AMATEUR = [["RW"], "Amateur", ["RW"], "Amateur", ["RW"], "Amateur"];

withWorld("a read that GHL first refused with 429 has the time of the try that succeeded: a sync between the two tries does not make it older", {}, async w => {
  const config = configFor(ghl), real = config.fetchImpl!;
  let refused = false;
  const cron = await runSync(w.database, "cron", async () => ({ ...config, fetchImpl: (async (input: unknown, init?: RequestInit) => {
    if (refused || !String(input).includes("/contacts/search")) return real(input as string, init);
    refused = true;
    await tick();
    w.set(ENTRY_PRO);
    assert.equal((await runSync(w.database, "manual", async () => configFor(ghl))).status, "done");
    assert.equal((await w.listed()).level, "Entry Pro");
    await tick();
    w.set(AMATEUR_RW);
    return new Response("slow down", { status: 429 });
  }) as typeof fetch }));
  assert.deepEqual([refused, cron.status, await seen(w)], [true, "done", RW_AMATEUR]);
});

for (const last of ["the later read", "the earlier read"] as const) withWorld(`two syncs that read the same row and write one after the other: the later read of GHL stands when ${last} is written last`, {}, async w => {
  const holds = [gate(), gate()], runs: Promise<{ status: string }>[] = [];
  for (const [index, values] of [ENTRY_PRO, AMATEUR_RW].entries()) {
    w.set(values);
    runs.push(runSync(heldWrite(w.database, holds[index]), index ? "manual" : "cron", async () => configFor(ghl)));
    await holds[index].reached;
    await tick();
  }
  for (const index of last === "the later read" ? [0, 1] : [1, 0]) { holds[index].open(); assert.equal((await runs[index]).status, "done"); }
  assert.deepEqual(await seen(w), RW_AMATEUR);
});

for (const row of ["from the seed", "that a sync has read"] as const) withWorld(`a phone-only save while a sync's write waits: both land, for a player ${row}`, { values: ENTRY_PRO }, async w => {
  if (row === "that a sync has read") { await tick(); await w.refreshes.sync(); await tick(); }
  const version = () => w.database.prepare("SELECT coalesce(ghl_read_at, contact_copied_at) AS version FROM player_contacts").first<string>("version"), before = await version();
  const save = gate(), saving = savePlayerEdit(heldAnswer("/contacts/c-1", save), w.database, { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" });
  await save.reached;
  await tick();
  w.set(AMATEUR_RW);
  const write = gate(), sync = runSync(heldWrite(w.database, write), "cron", async () => configFor(ghl));
  await write.reached;
  await tick();
  save.open();
  await saving;
  assert.equal(await version(), before, "a save of another field says nothing about the level and positions");
  write.open();
  assert.equal((await sync).status, "done");
  assert.deepEqual([await seen(w), (await w.copies()).contact.phone], [RW_AMATEUR, "+639170000000"]);
  assert.deepEqual(await w.fits(), []);
});
withWorld("a name and email saved in the portal while a sync's write waits stay, and the sync's level lands", {}, async w => {
  await tick();
  w.set(AMATEUR_RW);
  const write = gate(), sync = runSync(heldWrite(w.database, write), "cron", async () => configFor(ghl));
  await write.reached;
  await tick();
  await savePlayerEdit(configFor(ghl), w.database, { id: "admin-1" }, "c-1", { "std.firstName": "Newname", "std.email": "newname@example.test" });
  write.open();
  assert.equal((await sync).status, "done");
  const row = await w.database.prepare("SELECT first_name, email FROM player_contacts").first<{ first_name: string; email: string }>();
  assert.deepEqual([row, await seen(w)], [{ first_name: "Newname", email: "newname@example.test" }, RW_AMATEUR]);
});
withWorld("two saves of different fields at once, neither a level or position: both stay in the copy", {}, async w => {
  // A sync has read the player, so neither save changes `ghl_read_at`.
  await tick();
  await w.refreshes.sync();
  const hold = gate(), first = savePlayerEdit(configFor(ghl), heldWrite(w.database, hold), { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" });
  await hold.reached;
  await tick();
  await savePlayerEdit(configFor(ghl), w.database, { id: "admin-1" }, "c-1", { "std.firstName": "Newname" });
  hold.open();
  await first;
  const { contact } = await w.copies();
  assert.deepEqual([contact.phone, contact.firstName, await count(w.database, "audit_events WHERE action = 'player.edited'")], ["+639170000000", "Newname", 2]);
});
withWorld("an import by email whose write waits while a phone save lands reads GHL again: the new phone stays, with one entry in the history", {}, async w => {
  await tick();
  w.set(AMATEUR_RW);
  const hold = gate(), importing = applyEmailImport(configFor(ghl), heldWrite(w.database, hold), { id: "admin-1" }, { contactId: "c-1" });
  await hold.reached;
  await tick();
  await savePlayerEdit(configFor(ghl), w.database, { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" });
  await tick();
  hold.open();
  assert.equal((await importing).outcome, "refreshed");
  assert.deepEqual([await seen(w), (await w.copies()).contact.phone, await count(w.database, "audit_events WHERE action = 'players.import_email'")], [RW_AMATEUR, "+639170000000", 1]);
});
withWorld("a phone-only save whose write waits while a sync lands keeps the sync's level and positions, with one entry in the history", {}, async w => {
  const hold = gate(), saving = savePlayerEdit(configFor(ghl), heldWrite(w.database, hold), { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" });
  await hold.reached;
  await tick();
  w.set(AMATEUR_RW);
  await w.refreshes.sync();
  hold.open();
  assert.deepEqual((await saving).fields, ["Phone"]);
  assert.deepEqual([await seen(w), (await w.copies()).contact.phone, await count(w.database, "audit_events WHERE action = 'player.edited'")], [RW_AMATEUR, "+639170000000", 1]);
});
withWorld("a full refresh that read GHL before a phone save landed reads again: the new phone stays in the copy", {}, async w => {
  const hold = gate(), refresh = refreshPlayer(heldAnswer("/contacts/c-1", hold), w.database, "c-1");
  await hold.reached;
  await tick();
  await savePlayerEdit(configFor(ghl), w.database, { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" });
  await tick();
  hold.open();
  assert.notEqual(await refresh, "missing");
  assert.equal((await w.copies()).contact.phone, "+639170000000");
});
withWorld("a write that never lands is never reported as done: the sync fails, a refresh and a save say to try again, and nothing is on record", {}, async w => {
  let at = Date.now() + 3_600_000;
  const busy = () => beforeWrite(w.database, () => w.run("UPDATE player_contacts SET ghl_read_at = ?", new Date(at++).toISOString()));
  const free = () => w.run("UPDATE player_contacts SET ghl_read_at = NULL"), before = await w.copies();
  w.set(AMATEUR_RW);
  // Each try finds the row changed. The sync skips it once it is newer than its read, so its own test keeps the version old.
  let old = 0;
  const run = await runSync(beforeWrite(w.database, () => w.run("UPDATE player_contacts SET ghl_read_at = ?", `2000-01-01T00:00:00.00${old++}Z`)), "cron", async () => configFor(ghl));
  assert.deepEqual([run.status, run.error, run.refreshed], ["failed", "write_failed", 0]);
  await free();
  await assert.rejects(refreshPlayer(configFor(ghl), busy(), "c-1", { id: "admin-1" }), (error: { status?: number }) => error.status === 503);
  await free();
  await assert.rejects(savePlayerEdit(configFor(ghl), busy(), { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" }), (error: { status?: number; code?: string }) => error.status === 503 && error.code === "unfinished");
  await free();
  await assert.rejects(savePlayerLevel(configFor(ghl), busy(), { id: "admin-1" }, "c-1", { from: "Entry Pro", to: "Entry Pro" }), (error: { status?: number; code?: string }) => error.status === 503 && error.code === "unfinished");
  assert.deepEqual([await w.copies(), await count(w.database, "audit_events WHERE action IN ('player.synced', 'player.edited')"), await count(w.database, "player_level_ranges")], [before, 0, 0]);
});

/* ---------- What a write depends on is checked again when it is written (review 4 of PR #881) ---------- */

const anonymise = async (w: World) => {
  await w.run("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('del-1', 'p-1', 'open', '2026-12-29T00:00:00Z')");
  await anonymisePlayer({ database: w.database, files: w.files }, "del-1", { id: "admin-1" });
};
const linkNewFlow = (w: World) => w.run(`INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json,status,submitted_at,flow_version,player_account_id)
  VALUES ('s-2','c-1@example.test','c-1','{}','[]','approved','2026-12-29T00:00:00Z',2,'p-1')`);
const storedRow = (w: World) => w.database.prepare("SELECT first_name, last_name, email, list_json, contact_json, contact_copied_at, ghl_read_at, updated_at FROM player_contacts WHERE contact_id = 'c-1'").first();
const history = (w: World) => count(w.database, "audit_events WHERE action IN ('player.synced', 'player.edited', 'players.import_email')");
/** Every writer of an existing player's copies. */
const WRITERS: Record<string, (w: World, database: D1Database) => Promise<unknown>> = {
  "the sync": (_, database) => runSync(database, "cron", async () => configFor(ghl)),
  "a refresh": (_, database) => refreshPlayer(configFor(ghl), database, "c-1", { id: "admin-1" }),
  "an import by email": (_, database) => applyEmailImport(configFor(ghl), database, { id: "admin-1" }, { contactId: "c-1" }),
  "a phone save": (_, database) => savePlayerEdit(configFor(ghl), database, { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" }),
  "a CV link save": (_, database) => saveCvLink(configFor(ghl), database, { id: "admin-1" }, "c-1", "https://files.example.test/new.pdf", { record: async () => undefined, forget: async () => undefined }),
  "a level save": (_, database) => savePlayerLevel(configFor(ghl), database, { id: "admin-1" }, "c-1", { from: "Entry Pro", to: "Entry Pro" }),
};
const settled = (work: Promise<unknown>) => work.then(value => ({ value }), (error: unknown) => ({ error }));

for (const [name, write] of Object.entries(WRITERS)) for (const copy of ["a copy", "no copy"] as const) withWorld(`a player anonymised while the write of ${name} waits stays anonymised (${copy})`, {}, async w => {
  if (copy === "no copy") await w.run("UPDATE player_contacts SET contact_json = '{}', contact_copied_at = NULL");
  await tick();
  w.set(AMATEUR_RW);
  const hold = gate(), writing = settled(write(w, heldWrite(w.database, hold)));
  await hold.reached;
  await anonymise(w);
  const row = await storedRow(w), entries = await history(w);
  hold.open();
  const done = await writing;
  assert.deepEqual([await storedRow(w), await history(w), await count(w.database, "player_level_ranges")], [row, entries, 0]);
  if (name !== "the sync") assert.equal((done as { error?: { status?: number } }).error?.status, 409, "and it is not reported as done");
});
for (const [name, write] of Object.entries(WRITERS)) withWorld(`${name} of an anonymised player writes nothing in the portal or in GHL`, { values: ENTRY_PRO }, async w => {
  await anonymise(w);
  await tick();
  w.set(AMATEUR_RW);
  const row = await storedRow(w), entries = await history(w), before = structuredClone(ghl.contacts[0]);
  await settled(write(w, w.database));
  assert.deepEqual([await storedRow(w), await history(w), ghl.contacts[0]], [row, entries, before]);
});

test("the bulk CV link switch skips an anonymised player and goes on with the others", () => {
  assert.deepEqual(cvLinkOutcomeOf(new EditError("This player was anonymised, so their details cannot be changed.", 409, "anonymised")), { kind: "skipped", reason: "rejected" });
});

withWorld("a phone save of a player with no copy records when it read GHL: a sync that read GHL before it never puts the old level and positions back", { values: ENTRY_PRO }, async w => {
  await w.run("UPDATE player_contacts SET contact_json = '{}', contact_copied_at = NULL, ghl_read_at = NULL, list_json = json_remove(list_json, '$.level', '$.positions', '$.primaryPositions', '$.secondaryPositions')");
  const hold = gate(), sync = runSync(heldWrite(w.database, hold), "cron", async () => configFor(ghl));
  await hold.reached;
  await tick();
  w.set(AMATEUR_RW);
  const asked = new Date().toISOString();
  await savePlayerEdit(configFor(ghl), w.database, { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" });
  assert.deepEqual(await seen(w), RW_AMATEUR);
  const version = (await w.database.prepare("SELECT ghl_read_at FROM player_contacts").first<string>("ghl_read_at"))!;
  assert.ok(version >= asked && version <= new Date().toISOString(), version);
  hold.open();
  assert.equal((await sync).status, "done");
  assert.deepEqual([await seen(w), await w.fits(), (await w.copies()).contact.phone], [RW_AMATEUR, [], "+639170000000"]);
});
withWorld("a phone save of a player with no copy takes GHL's level and positions, as new as its read of GHL", {}, async w => {
  await w.run("UPDATE player_contacts SET contact_json = '{}'");
  await tick();
  w.set(AMATEUR_RW);
  await savePlayerEdit(configFor(ghl), w.database, { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" });
  assert.deepEqual([await seen(w), (await w.copies()).contact.phone], [RW_AMATEUR, "+639170000000"]);
});

/** A sync that read GHL's field list before `before` and writes after it. */
const withOlderList = async (w: World, older: typeof FIELDS, before: () => Promise<unknown>) => {
  ghl.fields = older; resetFieldCache();
  const hold = gate(), cron = runSync(w.database, "cron", async () => heldAnswer("/contacts/search", hold));
  await hold.reached;
  await tick();
  ghl.fields = FIELDS; resetFieldCache();
  await before();
  hold.open();
  return cron;
};
const storedFields = async (w: World) => (await w.database.prepare("SELECT id, field_key, name FROM ghl_fields ORDER BY id").all()).results;
withWorld("a sync with an older field list keeps the newer one: the CV Link field stays, and Apply stays open", {}, async w => {
  const NO_CV = FIELDS.filter(entry => entry.id !== "cv");
  ghl.fields = NO_CV; resetFieldCache();
  await w.refreshes.staff();
  assert.equal((await w.copies()).contact.custom.cv, COMPLETE.cv, "stored under its id");
  let fields: unknown;
  const cron = await withOlderList(w, NO_CV, async () => { await w.refreshes.sync(); fields = await storedFields(w); assert.deepEqual((await w.home()).unlock ?? [], []); });
  assert.equal(cron.status, "done");
  assert.deepEqual([await storedFields(w), (await w.home()).unlock ?? [], (await w.ask("de")).status], [fields, [], 200]);
});
withWorld("a refresh with an older field list keeps the newer one, and writes the copy with it", {}, async w => {
  const RENAMED = FIELDS.filter(entry => entry.id !== "sp").map(entry => (entry.id === "pp" ? { ...entry, name: "Old name", fieldKey: "contact.old_position" } : entry));
  ghl.fields = RENAMED; resetFieldCache();
  const hold = gate(), refresh = refreshPlayer(heldAnswer("/contacts/c-1", hold), w.database, "c-1");
  await hold.reached;
  await tick();
  ghl.fields = FIELDS; resetFieldCache();
  await w.refreshes.sync();
  const fields = await storedFields(w);
  await tick();
  w.set({ ...AMATEUR_RW, sp: "ST" });
  hold.open();
  await refresh;
  const { custom: values } = (await w.copies()).contact;
  assert.deepEqual([await storedFields(w), values["contact.primary_position"], values["contact.secondary_position"], values["contact.old_position"], values.sp], [fields, "RW", "ST", undefined, undefined]);
});
for (const how of ["sync", "background", "staff"] as const) withWorld(`an empty field list from GHL changes nothing: the copies are written with the stored one (${how})`, {}, async w => {
  await tick();
  w.set(AMATEUR_RW);
  const fields = await storedFields(w);
  ghl.fields = []; resetFieldCache();
  await w.refreshes[how]();
  const { custom: values } = (await w.copies()).contact;
  assert.deepEqual([await storedFields(w), await seen(w), values["contact.application_playing_level"], values[PLAYING_LEVEL_FIELD_ID], values.pp], [fields, RW_AMATEUR, "Amateur", undefined, undefined]);
});
withWorld("a sync whose older field list is replaced while its write waits stores the level and positions under the new keys", {}, async w => {
  ghl.fields = FIELDS.filter(entry => entry.id !== "sp"); resetFieldCache();
  await tick();
  w.set({ ...AMATEUR_RW, sp: "ST" });
  const hold = gate(), sync = runSync(heldWrite(w.database, hold), "cron", async () => configFor(ghl));
  await hold.reached;
  await tick();
  ghl.fields = FIELDS; resetFieldCache();
  await runSync(w.database, "manual", async () => ({ ...configFor(ghl), fetchImpl: (async (input: unknown, init?: RequestInit) => {
    const answer = await configFor(ghl).fetchImpl!(input as string, init);
    return String(input).includes("/contacts/search") ? Response.json({ contacts: [], total: 0 }) : answer;
  }) as typeof fetch }));
  hold.open();
  assert.equal((await sync).status, "done");
  const { custom: values } = (await w.copies()).contact;
  assert.deepEqual([values["contact.secondary_position"], values.sp, (await w.listed()).positions], ["ST", undefined, ["RW", "ST"]]);
});

withWorld("a sync that read a migrated player leaves the copies alone once a new-flow registration is linked to the contact", { values: ENTRY_PRO }, async w => {
  await tick();
  w.set({ pp: "GK", [PLAYING_LEVEL_FIELD_ID]: "Amateur" });
  const hold = gate(), sync = runSync(heldWrite(w.database, hold), "cron", async () => configFor(ghl)), before = await w.copies();
  await hold.reached;
  await linkNewFlow(w);
  hold.open();
  assert.equal((await sync).status, "done");
  assert.deepEqual(await w.copies(), before);
});
withWorld("a refresh that read a migrated player writes GHL's values as they are once a new-flow registration is linked", {}, async w => {
  await tick();
  w.set({ pp: "", [PLAYING_LEVEL_FIELD_ID]: "" });
  const hold = gate(), refresh = refreshPlayer(configFor(ghl), heldWrite(w.database, hold), "c-1");
  await hold.reached;
  await linkNewFlow(w);
  hold.open();
  await refresh;
  assert.deepEqual([(await w.listed()).positions, (await w.listed()).level], [[], ""], "a flow-2 player's blanks are GHL's");
});
for (const name of ["the sync", "a refresh", "an import by email"]) withWorld(`a level range set while the write of ${name} waits is the level in both copies`, {}, async w => {
  await tick();
  w.set(AMATEUR_RW);
  const hold = gate(), writing = WRITERS[name](w, heldWrite(w.database, hold));
  await hold.reached;
  await w.run("INSERT INTO player_level_ranges(contact_id, level_from, level_to, updated_at, updated_by) VALUES ('c-1', 'Entry Pro', 'Mid-Level Pro', 't', 'admin-1')");
  hold.open();
  await writing;
  const { list, contact } = await w.copies();
  assert.deepEqual([list.level, contact.custom["contact.application_playing_level"], list.positions], ["Mid-Level Pro", "Mid-Level Pro", ["RW"]]);
});
withWorld("a phone save that fills a level field in the copy while a sync's write waits leaves no old level behind", {}, async w => {
  // The snapshot has the level, the copy has not: the save writes it into the copy's Application Playing Level.
  await w.run(`UPDATE player_contacts SET contact_json = json_remove(contact_json, '$.custom."contact.application_playing_level"')`);
  await tick();
  await w.refreshes.sync();
  await w.run(`UPDATE player_contacts SET contact_json = json_remove(contact_json, '$.custom."contact.application_playing_level"')`);
  await tick();
  w.set({ lt: "Amateur" });
  ghl.contacts[0].customFields = ghl.contacts[0].customFields.filter(entry => entry.id !== PLAYING_LEVEL_FIELD_ID);
  const hold = gate(), sync = runSync(heldWrite(w.database, hold), "cron", async () => configFor(ghl));
  await hold.reached;
  await tick();
  await savePlayerEdit(configFor(ghl), w.database, { id: "admin-1" }, "c-1", { "std.phone": "+639170000000" });
  hold.open();
  await sync;
  const { list, contact } = await w.copies();
  assert.deepEqual([list.level, JSON.stringify(contact).includes("Semi Pro"), contact.phone], ["Amateur", false, "+639170000000"]);
});

/** Runs `work` with the log lines it writes. */
const loggedErrors = async <T>(work: () => Promise<T>) => { const lines: string[] = [], error = console.error; console.error = (line: string) => { lines.push(line); }; try { return { result: await work(), lines }; } finally { console.error = error; } };
withWorld("the sync changes the level of a player whose stored snapshot is near the size limit, and only that", {}, async w => {
  await w.run("UPDATE player_contacts SET list_json = json_set(list_json, '$.details', ?)", "x".repeat(1_850_000));
  const before = await w.copies();
  await tick();
  w.set({ [PLAYING_LEVEL_FIELD_ID]: "Amateur" });
  const run = await w.refreshes.sync();
  assert.deepEqual([run.refreshed, run.skipped], [1, 0]);
  assert.deepEqual((await w.copies()).list, { ...before.list, level: "Amateur" });
});
withWorld("a player whose write is too large ends the sync as failed, with a log line; the others are written", {}, async w => {
  await w.run("INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, added_by, created_at, updated_at, list_json) VALUES ('c-2', 'Old', 'Name', 'c-2@example.test', 'active', 'test', 't', 't', '{}')");
  ghl.contacts.push(contact("c-2", ENTRY_PRO));
  await tick();
  w.set({ pp: `RW${" ".repeat(1_900_000)}` });
  const before = await w.copies(), { result: run, lines } = await loggedErrors(() => runSync(w.database, "cron", async () => configFor(ghl)));
  assert.deepEqual([run.status, run.error, run.seen, run.refreshed, run.skipped], ["failed", "write_failed", 2, 1, 0]);
  assert.ok(lines.some(line => line.includes("player_copy_too_large") && line.includes('"count":1')), lines.join());
  assert.deepEqual([await w.copies(), await count(w.database, "player_contacts WHERE contact_id = 'c-2' AND first_name = 'Gil'")], [before, 1]);
});

withWorld("the verify walk's cleanup removes only its own rows", {}, async w => {
  const at = "2026-12-29T00:00:00Z";
  for (const [id, account, opportunity] of [["req-walk", "verify876-full", "verify876-de"], ["req-ivo", "ivo", "de"]]) {
    await w.run("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?, ?, ?, 'player','active',1)", account, account, `${account}@example.test`);
    if (opportunity.startsWith("verify876")) await w.run("INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at) SELECT ?, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at FROM opportunities WHERE id = 'de'", opportunity);
    await w.run("INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at) VALUES (?, ?, ?, 'requested', ?, ?)", id, opportunity, account, at, at);
    await w.run("INSERT INTO notifications(id, account_id, kind, title, href, created_at) VALUES (?, 'admin-1', 'opportunity_request_new', 'New request', ?, ?)", `note-${id}`, requestAdminHref(id), at);
  }
  for (const statement of CLEAN) await w.run(statement);
  const left = async (table: string) => (await w.database.prepare(`SELECT id FROM ${table} WHERE id LIKE '%ivo' OR id LIKE '%walk' OR id LIKE 'verify876%' ORDER BY id`).all<{ id: string }>()).results.map(row => row.id);
  assert.deepEqual([await left("notifications"), await left("opportunity_requests"), await left("account"), await left("opportunities")], [["note-req-ivo"], ["req-ivo"], ["ivo"], []]);
});

/* ---------- GHL's level as a whole, unsplit positions, the CV field (review 3 of PR #881) ---------- */

for (const how of ["sync", "background", "staff"] as const) {
  for (const gone of ["", null, [" "]]) withWorld(`GHL's level is the one it maps to now: Application Playing Level cleared (${JSON.stringify(gone)}) and Level set to Amateur is Amateur in both copies (${how})`, {}, async w => {
    w.set({ [PLAYING_LEVEL_FIELD_ID]: gone, lt: "Amateur" });
    await w.refreshes[how]();
    assert.deepEqual([(await w.listed()).level, (await w.player()).tier, (await w.detail()).player.level, (await w.copies()).list.level], Array(4).fill("Amateur"));
    assert.equal(JSON.stringify((await w.copies()).contact).includes("Semi Pro"), false);
    assert.equal((await w.ask("de")).status, 409);
    // GHL maps to no level: the saved one stays.
    w.set({ lt: "to be checked" });
    await tick();
    await w.refreshes[how]();
    assert.deepEqual([(await w.listed()).level, (await w.player()).tier, (await w.detail()).player.level], Array(3).fill("Amateur"));
  });
  withWorld(`a snapshot with no split gives no secondary position: Primary ST becomes RW (${how})`, {}, async w => {
    await w.run("UPDATE player_contacts SET list_json = json_remove(list_json, '$.primaryPositions', '$.secondaryPositions')");
    w.set({ pp: "RW", sp: "" });
    await w.refreshes[how]();
    const { list, contact: copy } = await w.copies();
    assert.deepEqual([list.positions, list.primaryPositions, list.secondaryPositions, copy.custom["contact.primary_position"], copy.custom["contact.secondary_position"] || ""], [["RW"], ["RW"], [], "RW", ""]);
    assert.deepEqual([(await w.player()).positions, (await w.detail()).player.positions, await w.fits()], [["RW"], ["RW"], []]);
    assert.equal((await w.ask("de")).status, 409);
  });
  withWorld(`a snapshot with no split keeps the secondary position that was saved as one (${how})`, { values: { ...COMPLETE, sp: "LW" } }, async w => {
    await w.run("UPDATE player_contacts SET list_json = json_remove(list_json, '$.primaryPositions', '$.secondaryPositions')");
    w.set({ pp: "RW", sp: "" });
    await w.refreshes[how]();
    assert.deepEqual([(await w.listed()).positions, (await w.player()).positions, (await w.detail()).player.positions], Array(3).fill(["RW", "LW"]));
  });
}
withWorld("a snapshot with no split and nothing named in GHL stays as it is", { values: without("pp") }, async w => {
  await w.run("UPDATE player_contacts SET list_json = json_set(json_remove(list_json, '$.primaryPositions', '$.secondaryPositions'), '$.positions', json('[\"ST\",\"LW\"]'))");
  await tick();
  await w.refreshes.sync();
  const { list } = await w.copies();
  assert.deepEqual([list.positions, list.primaryPositions, list.secondaryPositions, (await w.player()).positions], [["ST", "LW"], undefined, undefined, ["ST", "LW"]]);
});

withWorld("the CV lock finds the CV Link as Player Detail does: stored under its field id while GHL's field list had no such field, read once the list has it again", {}, async w => {
  ghl.fields = FIELDS.filter(entry => entry.id !== "cv");
  resetFieldCache();
  await w.refreshes.staff();
  assert.equal((await w.copies()).contact.custom.cv, COMPLETE.cv, "stored under its id");
  ghl.fields = FIELDS; resetFieldCache();
  await tick();
  await w.refreshes.sync();
  assert.equal((await w.detail()).player.cvUrl, COMPLETE.cv);
  assert.deepEqual([(await w.staff()).locked, (await w.home()).unlock ?? []], [[], []]);
  assert.equal((await w.ask("de")).status, 200);
});
withWorld("matching finds Position/s as Player Detail does, also stored under its field id, for a snapshot that has none", { values: { ...without("pp"), po: "ST" } }, async w => {
  await w.run("UPDATE player_contacts SET list_json = json_remove(list_json, '$.listedPositions'), contact_json = json_set(json_remove(contact_json, '$.custom.\"contact.positions\"'), '$.custom.po', 'ST')");
  assert.deepEqual([(await w.detail()).player.positions, (await w.player()).positions, (await w.fits()).sort()], [["ST"], ["ST"], ["de", "th"]]);
});

/* ---------- Player Detail (AC 13) ---------- */

const GAPS: [string, Setup, string[]][] = [
  ["everything", { values: {}, dob: "" }, ["Passport not recorded", "No positions", "Date of birth missing", "Level not set"]],
  ["the position", { values: without("pp") }, ["No positions"]], ["the passport", { values: without("ph") }, ["Passport not recorded"]],
  ["the date of birth", { dob: "" }, ["Date of birth missing"]], ["the level", { values: without(PLAYING_LEVEL_FIELD_ID) }, ["Level not set"]],
  ["nothing", {}, []], ["nothing: the CV answers and Position/s fill in", { values: { ...without("pp"), po: "ST" }, dob: "", answers: { sent: { personal: { dob: BORN } } } }, []],
];
for (const [name, setup, labels] of GAPS) withWorld(`AC 13: Player Detail of a migrated player missing ${name}`, setup, async w => {
  const detail = await w.detail();
  assert.deepEqual((detail.matchGaps ?? []).map(gap => [gap.label, gap.href]), labels.map(label => [label, "/players/c-1?edit=1"]));
  const html = renderToStaticMarkup(createElement(PlayerDetailView, { detail, now: "2026-12-29T10:00:00Z", tab: "overview", onTabChange: () => undefined } as never));
  assert.equal(html.includes("Missing for opportunity matching"), labels.length > 0);
  for (const label of labels) assert.ok(html.includes(`<a class="link" href="/players/c-1?edit=1">${label}</a>`), label);
});
withWorld("AC 13: a Completed player is matched to nothing, so nothing is asked for; Position/s shows as the position", { values: { po: "ST" }, dob: "", status: "completed" }, async w => {
  const detail = await w.detail();
  assert.deepEqual([detail.matchGaps, detail.player.positions], [undefined, ["ST"]]);
});
test("text that names no position is a missing position, and staff still see it", () => {
  const fit = migratedFit({ list_json: JSON.stringify({ positions: ["Unsure"], passportCountry: ["Germany"], level: "Semi Pro" }), fit_json: JSON.stringify({ dateOfBirth: BORN }) }, "2026-12-29");
  assert.deepEqual([fit.player.positions, matchGaps("c", fit).map(gap => gap.code)], [["Unsure"], ["position_missing"]]);
  assert.deepEqual(migratedFit({ list_json: "{broken", fit_json: null }, "2026-12-29").player, { positions: [], passport: "", tier: null, age: null });
});
