import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { LEVEL_TIERS, effectiveRange, levelBlock, levelRange, parseLevelRange, rangeIncludes, rangeLabel, tierOf } from "../src/lib/levels";
import type { LevelTier } from "../src/lib/levels";
import { LEVEL_RANGE_EDIT_KEY, editForm, editProblem, normalizeEdit } from "../src/lib/player-edit";
import { sendEdit } from "../src/lib/player-edit-save";
import { cellText } from "../src/lib/player-export";
import { PLAYING_LEVEL_FIELD_ID, levelLabel, mapPlayer, matchesAdvanced, matchFieldDefs } from "../src/lib/players";
import type { Player } from "../src/lib/players";
import { parsePlayerQuery, rankOf, sortRows } from "../src/lib/player-query";
import { PUT as levelRoute } from "../src/app/api/players/[id]/level/route";
import { ShortlistAdminCard } from "../src/components/shortlist-admin-card";
import type { PlayerLevels } from "../src/lib/player-detail";
import { refreshPlayer } from "../src/server/ghl-copy";
import { clubCard } from "../src/server/player-card";
import { listPartnerPlayers } from "../src/server/partner-portal";
import { createPartner, setPlayerPartners } from "../src/server/partners";
import { getOwnPlayerDetail, getPlayerDetail } from "../src/server/player-detail";
import { playerChanges, savePlayerEdit, savePlayerLevel } from "../src/server/player-edit";
import { runSync } from "../src/server/player-sync";
import { accountTier } from "../src/server/player-tier";
import { anonymisePlayer } from "../src/server/privacy";
import { queryPlayers } from "../src/server/players-store";
import type { AdminShortlist } from "../src/server/shortlist";
import { ACTIVE, FIELDS, configFor, cookieFor, fakeGhl, ghlFetch, importWorld, person, routeRequest, seedPlayers, withBindings } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";

Object.assign(globalThis, { React });

/*
 * Issue #844: a player's level as a range, "From" one tier "to" another. The upper end is the level as stored today (GHL and its D1 copy), the range is the portal's own
 * (`player_level_ranges`), and it counts only while its upper end is still the player's tier.
 */
const range = (from: LevelTier, to: LevelTier) => levelRange(from, to)!;

test("the order rule: From at or below To, College or academy on the step of Entry Semi Pro; From equal to To is one level (decisions 2, 3)", () => {
  assert.deepEqual(levelRange("Entry Semi Pro", "Semi Pro"), { from: "Entry Semi Pro", to: "Semi Pro" });
  assert.equal(levelRange("Semi Pro", "Entry Semi Pro"), null, "a range goes up");
  assert.deepEqual(levelRange("College or academy", "Entry Semi Pro"), { from: "College or academy", to: "Entry Semi Pro" });
  assert.deepEqual(levelRange("Entry Semi Pro", "College or academy"), { from: "Entry Semi Pro", to: "College or academy" });
  assert.equal(levelRange("College or academy", "High Amateur"), null);
  assert.equal(levelRange("Semi Pro", "Not a level"), null);
  assert.equal(rangeLabel(range("Semi Pro", "Semi Pro")), "Semi Pro", "AC 4");
  assert.equal(rangeLabel(range("Entry Semi Pro", "Semi Pro")), "Entry Semi Pro to Semi Pro");
});

test("a GHL text 'X to Y' reads as that range; any other text reads as today (decision 9, AC 10, AC 16)", () => {
  const read = (text: string) => { const found = parseLevelRange(text); return found && rangeLabel(found); };
  assert.equal(read("Low Semi-Pro to Mid Semi-Pro"), "Entry Semi Pro to Semi Pro");
  assert.equal(read("Mid Semi-Pro to High Semi-Pro"), "Semi Pro to High Semi Pro");
  assert.equal(read("High Semi-Pro to Low Pro"), "High Semi Pro to Entry Pro");
  assert.equal(read("Amateur to Low Semi-Pro"), "Amateur to Entry Semi Pro");
  assert.equal(read("Academy to Low Semi-Pro"), "College or academy to Entry Semi Pro", "decision 17: Academy in GHL text reads as today");
  assert.equal(read("Mid Semi-Pro to Low Semi-Pro"), null, "down is not a range");
  assert.equal(read("Semi Pro"), null);
  assert.equal(read("Tokyo to Osaka"), null);
  assert.equal(read("Amateur looking to turn pro"), null, "review: a side must be a whole level name");
  assert.equal(read("semi pro to low pro"), "Semi Pro to Entry Pro", "the names before #815, case, spaces and hyphens ignored");
  assert.equal(tierOf("High Semi-Pro"), "High Semi Pro");
  assert.deepEqual(LEVEL_TIERS.slice(3, 6), ["Semi Pro", "High Semi Pro", "Entry Pro"]);
  const fields = [{ id: PLAYING_LEVEL_FIELD_ID, name: "What level are you currently playing?" }];
  const mapped = (value: string) => mapPlayer({ id: "c", customFields: [{ id: PLAYING_LEVEL_FIELD_ID, value }] } as never, matchFieldDefs(fields));
  assert.deepEqual([mapped("Low Semi-Pro to Mid Semi-Pro").level, mapped("Low Semi-Pro to Mid Semi-Pro").levelFrom], ["Semi Pro", "Entry Semi Pro"], "the upper end is the level");
  assert.deepEqual([mapped("Semi Pro").level, mapped("Semi Pro").levelFrom], ["Semi Pro", undefined], "AC 5: a single level as before");
  assert.deepEqual([mapped("Amateur looking to turn pro").level, mapped("Amateur looking to turn pro").levelFrom], ["Amateur", undefined], "AC 5: GHL prose stays one tier, never a pro range");
});

test("precedence: the tier is the upper end; a saved range counts while its upper end is the tier, then the GHL text range, else the single tier (decision 8, AC 10, 11)", () => {
  const saved = range("Entry Semi Pro", "Semi Pro"), text = range("Semi Pro", "High Semi Pro");
  assert.equal(effectiveRange(null, saved, text), null);
  assert.deepEqual(effectiveRange("Semi Pro", saved, range("Amateur", "Semi Pro")), saved, "the portal's range first");
  assert.deepEqual(effectiveRange("High Semi Pro", saved, text), text, "the saved range no longer ends at the tier");
  assert.deepEqual(effectiveRange("Entry Pro", saved, text), { from: "Entry Pro", to: "Entry Pro" }, "AC 11: GHL moved up");
  assert.deepEqual(effectiveRange("Amateur", saved, null), { from: "Amateur", to: "Amateur" }, "AC 11: GHL moved down");
});

const row = (level: Player["level"], levelFrom?: LevelTier, index = 0) => {
  const player = { id: `p${index}`, name: `P${index}`, level, ...(levelFrom ? { levelFrom } : {}) } as Player;
  return { player, added: "", firstName: `P${index}`, lastName: "", level: rankOf(player) };
};

test("the Players filter for a level finds every range that includes it, and a single level only when it is that level (decision 6, AC 7)", () => {
  const players = [row("Semi Pro"), row("Semi Pro", "Entry Semi Pro"), row("High Semi Pro", "Semi Pro"), row("Entry Semi Pro"), row("Entry Pro", "Entry Semi Pro"), row("")];
  const found = (level: LevelTier | "none") => players.filter(entry => matchesAdvanced(entry.player, { level })).map(entry => levelLabel(entry.player));
  assert.deepEqual(found("Semi Pro"), ["Semi Pro", "Entry Semi Pro to Semi Pro", "Semi Pro to High Semi Pro", "Entry Semi Pro to Entry Pro"]);
  assert.deepEqual(found("Entry Semi Pro"), ["Entry Semi Pro to Semi Pro", "Entry Semi Pro", "Entry Semi Pro to Entry Pro"]);
  assert.deepEqual(found("none"), [""]);
  assert.equal(rangeIncludes(range("Entry Semi Pro", "Semi Pro"), "College or academy"), false, "College or academy is found only as an end");
  assert.equal(rangeIncludes(range("College or academy", "Entry Semi Pro"), "College or academy"), true);
});

test("the level sort: the lower end, then the upper end; College or academy after the pro scale; no level last (decision 6, AC 8)", () => {
  const rows = [row(""), row("Semi Pro", undefined, 1), row("Semi Pro", "Entry Semi Pro", 2), row("College or academy", undefined, 3), row("Entry Semi Pro", undefined, 4), row("Amateur", undefined, 5)];
  const labels = (sorted: typeof rows) => sorted.map(entry => levelLabel(entry.player) || "none");
  assert.deepEqual(labels(sortRows(rows, "level", "asc")), ["Amateur", "Entry Semi Pro", "Entry Semi Pro to Semi Pro", "Semi Pro", "College or academy", "none"]);
  assert.deepEqual(labels(sortRows(rows, "level", "desc")), ["Semi Pro", "Entry Semi Pro to Semi Pro", "Entry Semi Pro", "Amateur", "College or academy", "none"]);
});

test("Edit player: the level is one From/To field; From above To is a problem; the save sends the contact, then the level, then the partners (decision 10, AC 1, 2)", async () => {
  const spec = { key: `cf.${PLAYING_LEVEL_FIELD_ID}`, label: "Application Playing Level", tab: "overview", group: "Player", kind: "tier", value: "Semi Pro", write: { id: PLAYING_LEVEL_FIELD_ID, dataType: "SINGLE_OPTIONS", clear: [] } } as const;
  const [field] = editForm([spec], undefined, range("Entry Semi Pro", "Semi Pro")).fields;
  assert.deepEqual([field.key, field.kind, field.value], [LEVEL_RANGE_EDIT_KEY, "levelRange", "Entry Semi Pro to Semi Pro"], "a saved range opens with its two ends");
  assert.equal(editForm([spec], undefined, range("Semi Pro", "Semi Pro")).fields[0].value, "Semi Pro", "a single level shows in both");
  assert.equal(editProblem(field, "Semi Pro to Entry Semi Pro"), "The From level must be at or below the To level.");
  assert.equal(editProblem(field, "Amateur to Semi Pro"), "");
  assert.equal(editProblem(field, "College or academy to Semi Pro"), "Pick a From and a To level from the list.", "College or academy only where it is saved");
  assert.equal(normalizeEdit("levelRange", "Semi Pro to Semi Pro"), "Semi Pro");
  const calls: string[] = [];
  const request = (async (url: string, init: RequestInit) => { calls.push(`${init.method} ${url} ${String(init.body)}`); return Response.json({ fields: ["Email"] }); }) as unknown as typeof fetch;
  await sendEdit({ contactId: "c1", contact: { "std.email": "a@example.test" }, level: { key: LEVEL_RANGE_EDIT_KEY, label: "Level", from: "Entry Semi Pro", to: "Semi Pro" }, partners: { key: "partners", label: "Partners", ids: [] } }, request);
  assert.deepEqual(calls.map(call => call.split(" ").slice(0, 2).join(" ")), ["PATCH /api/players/c1", "PUT /api/players/c1/level", "PUT /api/players/c1/partners"]);
  assert.match(calls[1], /"from":"Entry Semi Pro","to":"Semi Pro"/);
});

const DATA: AdminShortlist = {
  accountId: "p-1", shortlisted: false, live: true, paymentState: "clear", newFlow: true, locked: false, checked: false, form: null, submissionId: "s-1",
  agreedOn: null, settleOn: null, playerId: null, number: null, youtubeUrl: "",
};
const card = (level: PlayerLevels | undefined) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: { refresh: () => undefined } as never },
  createElement(ShortlistAdminCard, { contactId: "c-l", data: DATA, manage: true, level })));
const chosen = (html: string) => [...html.matchAll(/fxp-dropdown__summary[^>]*>([^<]*)</g)].map(match => match[1]);

test("the Shortlist card: From and To open with the saved range, a single level in both, Not set without one (AC 1)", () => {
  assert.deepEqual(chosen(card({ set: "Semi Pro", plan: null, range: range("Entry Semi Pro", "Semi Pro") })), ["Entry Semi Pro", "Semi Pro"]);
  assert.deepEqual(chosen(card({ set: "Semi Pro", plan: null, range: range("Semi Pro", "Semi Pro") })), ["Semi Pro", "Semi Pro"]);
  assert.deepEqual(chosen(card({ set: null, plan: "Semi Pro", range: null })), ["Choose a level", "Choose a level"]);
});

const LEVEL_FIELD = { id: PLAYING_LEVEL_FIELD_ID, name: "What level are you currently playing?", fieldKey: "contact.application_playing_level", dataType: "SINGLE_OPTIONS" };
/** GHL's separate free-text "Level" field (#502), read only when the Application Playing Level names no tier. */
const LEVEL_TEXT_FIELD = { id: "lv-text", name: "Level" };
let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

/** c-l in the list with `level` in GHL (and `levelText` in the free-text Level field), owned by account p-1, whose plan says Semi Pro, and assigned to one partner. */
async function world(level = "", levelText = "") {
  const opened = await importWorld(), { database, files } = opened;
  ghl = { ...fakeGhl([{ ...person("c-l", "Lee", "Level", { tags: ACTIVE }), customFields: [{ id: "pp", value: ["ST"] }, ...(level ? [{ id: PLAYING_LEVEL_FIELD_ID, value: level }] : []), ...(levelText ? [{ id: LEVEL_TEXT_FIELD.id, value: levelText }] : [])] }]), fields: [...FIELDS, LEVEL_FIELD, LEVEL_TEXT_FIELD] };
  await seedPlayers(configFor(ghl), database, { id: "admin-1" }, [{ contactId: "c-l", status: "active" }]);
  const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
  await run("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('p-1','Lee Level','c-l@example.test','player','active',1)");
  await run("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('rec-1','Rae Recruiter','rec@example.test','staff','active',1)");
  await run("INSERT INTO user_hub_access(user_id, hub) VALUES ('rec-1', 'recruitment')");
  await run(`INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json,status,submitted_at,flow_version,player_account_id)
    VALUES ('s-1','c-l@example.test','c-l','{}','[]','funds_received','2026-12-01T00:00:00Z',2,'p-1')`);
  await run(`INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, playing_level, created_at, updated_at)
    VALUES ('s-1', 'LEE001', 'REF-s-1', 'one_window', '[]', 'full', 250000, 263000, 13000, '2026-12-31', 'PH', 'EUR', 'Payer', 'p@example.test', '+63900', 'Semi Pro', 't', 't')`);
  const partners = { database }, partner = await createPartner(partners, "admin-1", { name: "Agency A" });
  await setPlayerPartners(partners, "admin-1", "c-l", { partnerIds: [partner.id] });

  const save = async (user: string, body: unknown) => withBindings(database, files, async () => levelRoute(
    routeRequest("/api/players/c-l/level", body, await cookieFor(database, user), "PUT"), { params: Promise.resolve({ id: "c-l" }) }));
  const detail = async () => (await getPlayerDetail(configFor(ghl), database, "c-l", { activity: false, defer: () => undefined }))!;
  const listed = async () => (await queryPlayers(database, parsePlayerQuery("tab=active"))).rows.find(player => player.id === "c-l")!;
  const elsewhere = async () => ({
    club: (await clubCard(database, { contactId: "c-l", audience: "public" })).now.level,
    player: (await clubCard(database, { contactId: "c-l", audience: "player", accountId: "p-1" })).now.level,
    partner: (await listPartnerPlayers({ DB: database, PORTAL_FILES: files }, partner.id))[0]?.level,
  });
  const ghlLevel = () => ghl.contacts[0].customFields.find(field => field.id === PLAYING_LEVEL_FIELD_ID)?.value;
  const savedRow = () => database.prepare("SELECT level_from, level_to, updated_by FROM player_level_ranges WHERE contact_id = 'c-l'").first();
  const levelLog = async () => (await playerChanges(database, "c-l")).filter(change => change.fields.some(field => field.startsWith("Level set to"))).map(change => [change.actorName, change.fields]);
  const syncFromGhl = async (value: string) => { ghl.contacts[0].customFields = [...ghl.contacts[0].customFields.filter(field => field.id !== PLAYING_LEVEL_FIELD_ID), { id: PLAYING_LEVEL_FIELD_ID, value }]; await refreshPlayer(configFor(ghl), database, "c-l"); };
  return { ...opened, save, detail, listed, elsewhere, ghlLevel, savedRow, levelLog, syncFromGhl };
}

test("an admin saves Entry Semi Pro to Semi Pro: GHL holds Semi Pro, the row, the summary and the export show the range after a reload, the log names both ends and the admin (AC 3)", async () => {
  const w = await world("Entry Semi Pro");
  try {
    const before = await w.elsewhere();
    const saved = await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" });
    assert.equal(saved.status, 200);
    assert.equal(w.ghlLevel(), "Semi Pro");
    assert.deepEqual(await w.savedRow(), { level_from: "Entry Semi Pro", level_to: "Semi Pro", updated_by: "admin-1" });
    const listed = await w.listed();
    assert.equal(levelLabel(listed), "Entry Semi Pro to Semi Pro", "the Players row");
    assert.equal(cellText(listed, "level"), "Entry Semi Pro to Semi Pro", "the export");
    const detail = await w.detail();
    assert.equal(levelLabel(detail.player), "Entry Semi Pro to Semi Pro", "the player summary");
    assert.deepEqual(detail.levels, { set: "Semi Pro", plan: "Semi Pro", range: { from: "Entry Semi Pro", to: "Semi Pro" } }, "Set level and the Shortlist card open with it");
    assert.equal(detail.edit?.fields.find(field => field.key === LEVEL_RANGE_EDIT_KEY)?.value, "Entry Semi Pro to Semi Pro", "Edit player opens with it");
    assert.deepEqual(await w.levelLog(), [["admin-1 name", ["Level set to Entry Semi Pro to Semi Pro"]]]);
    // AC 6: the upper end counts for a minimum level.
    const tier = await accountTier(w.database, "p-1", null);
    assert.equal(tier, "Semi Pro");
    assert.equal(levelBlock(tier, "Semi Pro"), null);
    assert.equal(levelBlock(tier, "High Semi Pro"), "below_level");
    // AC 14: the club card, the player and the partner see what they saw; the player's own payload has no range.
    assert.deepEqual(await w.elsewhere(), before);
    await w.database.prepare("UPDATE onboarding_submissions SET flow_version = 1, status = 'approved' WHERE id = 's-1'").run();
    const own = await getOwnPlayerDetail(configFor(ghl), w.database, { id: "p-1", email: "c-l@example.test" } as never);
    assert.equal(own.status, "ready");
    assert.ok(!JSON.stringify(own).includes("Entry Semi Pro to Semi Pro") && !JSON.stringify(own).includes("levelFrom"), "staff only");
    // Review 2: saving the same range again succeeds and leaves the same state (the log names who saved it again).
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200);
    assert.equal(w.ghlLevel(), "Semi Pro");
    assert.deepEqual(await w.savedRow(), { level_from: "Entry Semi Pro", level_to: "Semi Pro", updated_by: "admin-1" });
    assert.equal(levelLabel(await w.listed()), "Entry Semi Pro to Semi Pro");
    assert.deepEqual((await w.levelLog()).map(entry => entry[1]), [["Level set to Entry Semi Pro to Semi Pro"], ["Level set to Entry Semi Pro to Semi Pro"]]);
  } finally { await w.proxy.dispose(); }
});

test("From and To the same level show as one name; every save, changing only From too, writes the upper end to GHL and the log (AC 4)", async () => {
  const w = await world("Semi Pro");
  try {
    const ghlWrites = () => ghl.calls.filter(call => call.method === "PUT").map(call => (call.body?.customFields as { id: string; field_value: unknown }[] | undefined)?.find(field => field.id === PLAYING_LEVEL_FIELD_ID)?.field_value);
    assert.equal((await w.save("admin-1", { from: "Semi Pro", to: "Semi Pro" })).status, 200, "review 2: the level in use already is no 400");
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200);
    assert.equal((await w.save("admin-1", { from: "Semi Pro", to: "Semi Pro" })).status, 200);
    assert.deepEqual(ghlWrites(), ["Semi Pro", "Semi Pro", "Semi Pro"], "review 2: GHL is written on every save, never skipped");
    assert.equal(levelLabel(await w.listed()), "Semi Pro");
    assert.deepEqual((await w.levelLog()).map(entry => entry[1]), [["Level set to Semi Pro"], ["Level set to Entry Semi Pro to Semi Pro"], ["Level set to Semi Pro"]]);
  } finally { await w.proxy.dispose(); }
});

test("the server refuses From above To with a message, and staff who are not admins; nothing is written (AC 2, 13)", async () => {
  const w = await world("Semi Pro");
  try {
    const refused = await w.save("admin-1", { from: "Semi Pro", to: "Entry Semi Pro" });
    assert.equal(refused.status, 400);
    assert.equal(((await refused.json()) as { error: string }).error, "The From level must be at or below the To level.");
    assert.equal((await w.save("admin-1", { from: "Semi Pro", to: "Pro-ish" })).status, 400);
    assert.equal((await w.save("rec-1", { from: "Entry Semi Pro", to: "Entry Pro" })).status, 403);
    assert.equal((await w.save("p-1", { from: "Entry Semi Pro", to: "Entry Pro" })).status, 403);
    assert.equal(ghl.calls.filter(call => call.method === "PUT").length, 0);
    assert.equal(await w.savedRow(), null);
    assert.equal(levelLabel(await w.listed()), "Semi Pro");
  } finally { await w.proxy.dispose(); }
});

test("GHL refuses the save: an error, and neither end changes (AC 12)", async () => {
  const w = await world("Semi Pro");
  try {
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200);
    ghl.failWrite = 422;
    const refused = await w.save("admin-1", { from: "High Amateur", to: "Entry Pro" });
    assert.equal(refused.status, 503);
    assert.equal(((await refused.json()) as { error: string }).error, "GHL could not be updated, so nothing was saved. Try again.");
    ghl.failWrite = undefined;
    ghl.fail = 500;
    assert.equal((await w.save("admin-1", { from: "High Amateur", to: "Entry Pro" })).status, 503, "GHL answers nothing: nothing is saved either");
    ghl.fail = undefined;
    assert.deepEqual(await w.savedRow(), { level_from: "Entry Semi Pro", level_to: "Semi Pro", updated_by: "admin-1" });
    assert.equal(w.ghlLevel(), "Semi Pro");
    assert.equal(levelLabel(await w.listed()), "Entry Semi Pro to Semi Pro");
    assert.equal((await w.levelLog()).length, 1);
  } finally { await w.proxy.dispose(); }
});

// Issue #876 (owner decision, 29 Dec 2026) replaced AC 11, "a level changed in GHL later wins over the saved range": only staff change the level of a player with a saved range.
test("a level changed in GHL never moves a saved range; without one, GHL's new level shows; a GHL text range reads as a range (AC 10; #876 AC 16)", async () => {
  const w = await world("Semi Pro");
  try {
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200);
    for (const level of ["Entry Pro", "Amateur", "Semi Pro"]) {
      await w.syncFromGhl(level);
      assert.equal(levelLabel(await w.listed()), "Entry Semi Pro to Semi Pro", `GHL says ${level}`);
      assert.equal(levelLabel((await w.detail()).player), "Entry Semi Pro to Semi Pro");
      assert.equal(await accountTier(w.database, "p-1", null), "Semi Pro");
    }
    await w.database.prepare("DELETE FROM player_level_ranges").run();
    await w.syncFromGhl("Entry Pro");
    assert.equal(levelLabel(await w.listed()), "Entry Pro");
    await w.syncFromGhl("Low Semi-Pro to Mid Semi-Pro");
    assert.equal(levelLabel(await w.listed()), "Entry Semi Pro to Semi Pro", "AC 10");
    assert.equal(await accountTier(w.database, "p-1", null), "Semi Pro", "matching reads the upper end");
  } finally { await w.proxy.dispose(); }
});

test("a player with no level: saving a range clears Level not set (AC 9); a single level reads as before (AC 5)", async () => {
  const w = await world();
  try {
    await w.database.prepare("DELETE FROM payment_plans").run();
    assert.ok((await w.listed()).issues?.issues.some(issue => issue.code === "level_missing"));
    assert.equal(await accountTier(w.database, "p-1", null), null);
    assert.equal((await w.save("admin-1", { from: "Amateur", to: "Entry Semi Pro" })).status, 200);
    const listed = await w.listed();
    assert.equal(levelLabel(listed), "Amateur to Entry Semi Pro");
    assert.ok(!listed.issues?.issues.some(issue => issue.code === "level_missing"), "no Level not set");
    assert.equal(await accountTier(w.database, "p-1", null), "Entry Semi Pro", "no level lock");
  } finally { await w.proxy.dispose(); }
  const single = await world("Entry Pro");
  try {
    const listed = await single.listed(), detail = await single.detail();
    assert.deepEqual([listed.level, listed.levelFrom, levelLabel(detail.player)], ["Entry Pro", undefined, "Entry Pro"]);
    assert.deepEqual(detail.levels, { set: "Entry Pro", plan: "Semi Pro", range: { from: "Entry Pro", to: "Entry Pro" } });
    assert.equal(await single.savedRow(), null, "reading writes nothing");
  } finally { await single.proxy.dispose(); }
});

test("review: a stale D1 copy never skips the GHL write (AC 3, 12)", async () => {
  const w = await world("Semi Pro");
  try {
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200);
    // GHL moves to Entry Pro; the D1 copy still says Semi Pro until the next sync.
    ghl.contacts[0].customFields = [...ghl.contacts[0].customFields.filter(field => field.id !== PLAYING_LEVEL_FIELD_ID), { id: PLAYING_LEVEL_FIELD_ID, value: "Entry Pro" }];
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200, "not 'nothing changed'");
    assert.equal(w.ghlLevel(), "Semi Pro", "GHL took the upper end");
    await refreshPlayer(configFor(ghl), w.database, "c-l");
    assert.equal(levelLabel(await w.listed()), "Entry Semi Pro to Semi Pro", "the next sync keeps the range");
    ghl.contacts[0].customFields = [...ghl.contacts[0].customFields.filter(field => field.id !== PLAYING_LEVEL_FIELD_ID), { id: PLAYING_LEVEL_FIELD_ID, value: "Entry Pro" }];
    ghl.failWrite = 422;
    assert.equal((await w.save("admin-1", { from: "Amateur", to: "Semi Pro" })).status, 503, "GHL refuses");
    ghl.failWrite = undefined;
    assert.deepEqual(await w.savedRow(), { level_from: "Entry Semi Pro", level_to: "Semi Pro", updated_by: "admin-1" }, "AC 12: nothing written");
  } finally { await w.proxy.dispose(); }
});

test("review: with no GHL level the plan's tier is the upper end everywhere; a saved range that ends there opens Edit player and the Shortlist card (decision 8, 10)", async () => {
  const w = await world();
  try {
    const plain = await w.detail();
    assert.deepEqual(plain.levels, { set: null, plan: "Semi Pro", range: null }, "#763 decision 5: the plan's level alone is a hint, not picked");
    await w.database.prepare("INSERT INTO player_level_ranges (contact_id, level_from, level_to, updated_at, updated_by) VALUES ('c-l', 'Entry Semi Pro', 'Semi Pro', 't', 'admin-1')").run();
    const detail = await w.detail();
    assert.equal(levelLabel(detail.player), "Entry Semi Pro to Semi Pro", "the summary");
    assert.equal(levelLabel(await w.listed()), "Entry Semi Pro to Semi Pro", "the Players row");
    assert.deepEqual(detail.levels?.range, { from: "Entry Semi Pro", to: "Semi Pro" });
    assert.equal(detail.edit?.fields.find(field => field.key === LEVEL_RANGE_EDIT_KEY)?.value, "Entry Semi Pro to Semi Pro", "Edit player opens with it");
    assert.deepEqual(chosen(card(detail.levels)), ["Entry Semi Pro", "Semi Pro"], "the Shortlist card opens with it");
    // GHL holds no level yet: saving the same range writes GHL.
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200);
    assert.equal(w.ghlLevel(), "Semi Pro");
  } finally { await w.proxy.dispose(); }
  const academy = await world();
  try {
    await academy.database.prepare("UPDATE payment_plans SET playing_level = 'College or academy'").run();
    assert.equal((await academy.save("admin-1", { from: "College or academy", to: "Entry Semi Pro" })).status, 200, "the plan's College or academy is an end of the range in use");
  } finally { await academy.proxy.dispose(); }
});

const setGhlLevel = (value: string) => { ghl.contacts[0].customFields = [...ghl.contacts[0].customFields.filter(field => field.id !== PLAYING_LEVEL_FIELD_ID), { id: PLAYING_LEVEL_FIELD_ID, value }]; };

test("review 2: the save writes To to the Application Playing Level when the level shown comes from the free-text Level field (AC 3)", async () => {
  const fromText = await world("", "Semi Pro");
  try {
    assert.equal(levelLabel(await fromText.listed()), "Semi Pro", "the level shown comes from the free-text Level field");
    assert.equal((await fromText.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200);
    assert.equal(fromText.ghlLevel(), "Semi Pro", "the Application Playing Level holds To, not blank");
  } finally { await fromText.proxy.dispose(); }
});

test("review 2: the save writes To to the Application Playing Level when that field holds a text range (AC 3)", async () => {
  const textRange = await world("Low Semi-Pro to Mid Semi-Pro");
  try {
    assert.equal(levelLabel(await textRange.listed()), "Entry Semi Pro to Semi Pro", "the level shown is the GHL text range");
    assert.equal((await textRange.save("admin-1", { from: "Semi Pro", to: "Semi Pro" })).status, 200);
    assert.equal(textRange.ghlLevel(), "Semi Pro", "the Application Playing Level holds To, not the range text");
    assert.equal(levelLabel(await textRange.listed()), "Semi Pro");
  } finally { await textRange.proxy.dispose(); }
});

test("review 2: Amateur in D1 and Semi Pro already in GHL: saving Semi Pro to Semi Pro succeeds and the Players list shows Semi Pro", async () => {
  const w = await world("Amateur");
  try {
    setGhlLevel("Semi Pro");
    assert.equal(levelLabel(await w.listed()), "Amateur", "the D1 copy is older than GHL");
    assert.equal((await w.save("admin-1", { from: "Semi Pro", to: "Semi Pro" })).status, 200, "no 'nothing changed'");
    assert.equal(w.ghlLevel(), "Semi Pro");
    assert.equal(levelLabel(await w.listed()), "Semi Pro");
    assert.deepEqual(await w.levelLog(), [["admin-1 name", ["Level set to Semi Pro"]]]);
  } finally { await w.proxy.dispose(); }
});

test("review 2: read-only GHL (staging): a first name saved to D1, then a range: the first name stays and the range shows", async () => {
  const w = await world("Semi Pro");
  try {
    const readOnly = { ...configFor(ghl), readOnly: true };
    await savePlayerEdit(readOnly, w.database, { id: "admin-1" }, "c-l", { "std.firstName": "Leeroy" });
    assert.deepEqual(await savePlayerLevel(readOnly, w.database, { id: "admin-1" }, "c-l", { from: "Entry Semi Pro", to: "Semi Pro" }), { level: "Entry Semi Pro to Semi Pro" });
    assert.equal(ghl.calls.filter(call => call.method === "PUT").length, 0, "GHL is never written in read-only mode");
    const listed = await w.listed();
    assert.equal(listed.name, "Leeroy Level", "the earlier D1 edit survives");
    assert.equal(levelLabel(listed), "Entry Semi Pro to Semi Pro");
    assert.deepEqual(await w.savedRow(), { level_from: "Entry Semi Pro", level_to: "Semi Pro", updated_by: "admin-1" });
  } finally { await w.proxy.dispose(); }
});

test("review 3: Sync now and a profile edit land in D1 while the level save waits on GHL: both stay, and only the level changes", async () => {
  const w = await world("Semi Pro"), passThrough = globalThis.fetch;
  try {
    let landed = false;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      if (init?.method === "PUT" && !landed) {
        landed = true;
        ghl.contacts[0].firstName = "Leeroy";
        await refreshPlayer(configFor(ghl), w.database, "c-l");
        await savePlayerEdit({ ...configFor(ghl), readOnly: true }, w.database, { id: "admin-1" }, "c-l", { "std.lastName": "Lever" });
      }
      return passThrough(input as string, init);
    }) as typeof fetch;
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200);
    assert.ok(landed, "the D1 writes ran between the save's read and its batch");
    const listed = await w.listed(), detail = await w.detail();
    assert.equal(listed.name, "Leeroy Lever", "the Players row keeps both D1 changes");
    assert.equal(detail.player.name, "Leeroy Lever", "the D1 copy keeps both D1 changes");
    assert.deepEqual(await w.database.prepare("SELECT first_name, last_name FROM player_contacts WHERE contact_id = 'c-l'").first(), { first_name: "Leeroy", last_name: "Lever" });
    assert.equal(levelLabel(listed), "Entry Semi Pro to Semi Pro");
    assert.equal(levelLabel(detail.player), "Entry Semi Pro to Semi Pro");
    assert.equal(detail.levels?.set, "Semi Pro", "the copy's Application Playing Level is To");
  } finally { globalThis.fetch = passThrough; await w.proxy.dispose(); }
});

test("review 3: read-only GHL (staging) and no D1 row: the save is refused and writes nothing; with GHL writable it saves as before", async () => {
  const w = await world("Semi Pro");
  try {
    await w.database.prepare("DELETE FROM player_contacts WHERE contact_id = 'c-l'").run();
    await assert.rejects(savePlayerLevel({ ...configFor(ghl), readOnly: true }, w.database, { id: "admin-1" }, "c-l", { from: "Entry Semi Pro", to: "Semi Pro" }),
      (error: Error & { status?: number; code?: string }) => error.status === 409 && error.code === "read_only" && /read-only/.test(error.message) && /Import by email/.test(error.message));
    assert.equal(await w.savedRow(), null, "no range row");
    assert.deepEqual(await w.levelLog(), [], "no history row");
    assert.equal(ghl.calls.filter(call => call.method === "PUT").length, 0);
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200, "GHL writable: no D1 row is no refusal");
    assert.equal(w.ghlLevel(), "Semi Pro");
    assert.deepEqual(await w.savedRow(), { level_from: "Entry Semi Pro", level_to: "Semi Pro", updated_by: "admin-1" });
    assert.equal((await w.levelLog()).length, 1);
  } finally { await w.proxy.dispose(); }
});

/** Review 4: rewrites c-l's D1 row (`contact_json` and `list_json`) as an older or broken record has it, leaving `contact_copied_at` set. */
const setRow = (database: D1Database, column: "contact_json" | "list_json", value: string) => database.prepare(`UPDATE player_contacts SET ${column} = ? WHERE contact_id = 'c-l'`).bind(value).run();
const storedCopy = async (database: D1Database) => JSON.parse((await database.prepare("SELECT contact_json FROM player_contacts WHERE contact_id = 'c-l'").first<{ contact_json: string }>())!.contact_json) as { id?: string; custom: Record<string, unknown> };

test("review 4: a copy that keys the Application Playing Level by its older field ID: Player Detail and the Players list show the new range", async () => {
  const w = await world("Amateur");
  try {
    const { [LEVEL_FIELD.fieldKey]: level, ...custom } = (await storedCopy(w.database)).custom;
    await setRow(w.database, "contact_json", JSON.stringify({ ...(await storedCopy(w.database)), custom: { ...custom, [PLAYING_LEVEL_FIELD_ID]: level } }));
    assert.equal(levelLabel((await w.detail()).player), "Amateur", "the older key reads as the level");
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200);
    const detail = await w.detail();
    assert.equal(levelLabel(detail.player), "Entry Semi Pro to Semi Pro", "Player Detail");
    assert.equal(detail.levels?.set, "Semi Pro");
    assert.equal(levelLabel(await w.listed()), "Entry Semi Pro to Semi Pro", "the Players list");
  } finally { await w.proxy.dispose(); }
});

test("review 4: a malformed list_json on a row the Players list still shows: the save succeeds and the row is repaired", async () => {
  const w = await world("Semi Pro");
  try {
    await setRow(w.database, "list_json", "{broken");
    assert.equal((await w.listed()).name, "Lee Level", "listed by name");
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200);
    assert.deepEqual(await w.database.prepare("SELECT json_valid(list_json) AS valid, json_extract(list_json, '$.level') AS level FROM player_contacts WHERE contact_id = 'c-l'").first(), { valid: 1, level: "Semi Pro" });
    assert.equal(levelLabel(await w.listed()), "Entry Semi Pro to Semi Pro");
    assert.equal(levelLabel((await w.detail()).player), "Entry Semi Pro to Semi Pro");
  } finally { await w.proxy.dispose(); }
});

test("review 4: a malformed copied contact_json: the save succeeds after GHL accepts, and the copy is repaired from GHL", async () => {
  const w = await world("Amateur");
  try {
    await setRow(w.database, "contact_json", "{broken");
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200, "no 500 after GHL changed");
    assert.equal(w.ghlLevel(), "Semi Pro");
    const copy = await storedCopy(w.database);
    assert.equal(copy.id, "c-l", "the copy is whole again");
    assert.equal(copy.custom[LEVEL_FIELD.fieldKey], "Semi Pro");
    assert.equal(levelLabel((await w.detail()).player), "Entry Semi Pro to Semi Pro", "Player Detail");
    assert.equal(levelLabel(await w.listed()), "Entry Semi Pro to Semi Pro", "the Players list");
  } finally { await w.proxy.dispose(); }
});

test("review 4: read-only GHL (staging) and a copied '{}' contact_json: the copy is rebuilt from GHL with the new level, so Player Detail is not stale", async () => {
  const w = await world("Amateur");
  try {
    await setRow(w.database, "contact_json", "{}");
    assert.deepEqual(await savePlayerLevel({ ...configFor(ghl), readOnly: true }, w.database, { id: "admin-1" }, "c-l", { from: "Entry Semi Pro", to: "Semi Pro" }), { level: "Entry Semi Pro to Semi Pro" });
    assert.equal(ghl.calls.filter(call => call.method === "PUT").length, 0, "GHL is never written in read-only mode");
    assert.equal(w.ghlLevel(), "Amateur");
    assert.equal(levelLabel((await w.detail()).player), "Entry Semi Pro to Semi Pro", "Player Detail");
    assert.equal(levelLabel(await w.listed()), "Entry Semi Pro to Semi Pro", "the Players list");
    const copy = await storedCopy(w.database);
    assert.equal(copy.id, "c-l");
    assert.equal(copy.custom[LEVEL_FIELD.fieldKey], "Semi Pro");
  } finally { await w.proxy.dispose(); }
});

/** Review 5: c-l's D1 row as one read: names, email, copy, list columns, the range row and the level history. */
const d1State = async (database: D1Database) => ({
  row: await database.prepare("SELECT first_name, last_name, email, contact_json, list_json, contact_copied_at, updated_at FROM player_contacts WHERE contact_id = 'c-l'").first(),
  range: await database.prepare("SELECT level_from, level_to, updated_by, updated_at FROM player_level_ranges WHERE contact_id = 'c-l'").first(),
  history: (await playerChanges(database, "c-l")).map(change => change.id),
});

test("review 5: an anonymised player: the level save is a 409 under Save, GHL is not written, and D1 keeps the anonymised identity, copy, range and history", async () => {
  const w = await world("Semi Pro");
  try {
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200);
    await w.database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('req-p-1', 'p-1', 'open', '2026-12-02T00:00:00Z')").run();
    await anonymisePlayer({ database: w.database, files: w.files, now: () => Date.parse("2026-12-03T00:00:00Z") }, "req-p-1", { id: "admin-1" });
    const before = await d1State(w.database), writes = ghl.calls.filter(call => call.method === "PUT").length;
    assert.deepEqual([before.row?.first_name, before.row?.email, before.row?.contact_json], ["", "", "{}"], "the real anonymise cleared the portal identity and copy");
    const refused = await w.save("admin-1", { from: "High Amateur", to: "Entry Pro" });
    assert.equal(refused.status, 409);
    assert.equal(((await refused.json()) as { error: string }).error, "This player was anonymised, so their level cannot be changed.");
    assert.equal(ghl.calls.filter(call => call.method === "PUT").length, writes, "no GHL write");
    assert.deepEqual(await d1State(w.database), before, "D1 unchanged");
  } finally { await w.proxy.dispose(); }
});

test("review 5: Sync now changed the name and email while the D1 copy still has the old ones: a level save keeps Sync now's name and email, and the range shows", async () => {
  const w = await world("Semi Pro");
  try {
    Object.assign(ghl.contacts[0], { firstName: "Leeroy", lastName: "Lever", email: "leeroy@example.test" });
    assert.equal((await runSync(w.database, "manual", async () => configFor(ghl))).status, "done");
    const identity = () => w.database.prepare("SELECT first_name, last_name, email FROM player_contacts WHERE contact_id = 'c-l'").first();
    assert.deepEqual(await identity(), { first_name: "Leeroy", last_name: "Lever", email: "leeroy@example.test" }, "Sync now wrote the columns, not the copy");
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200);
    assert.deepEqual(await identity(), { first_name: "Leeroy", last_name: "Lever", email: "leeroy@example.test" }, "the level save does not roll them back");
    assert.equal(levelLabel(await w.listed()), "Entry Semi Pro to Semi Pro");
    assert.equal(levelLabel((await w.detail()).player), "Entry Semi Pro to Semi Pro");
  } finally { await w.proxy.dispose(); }
});

test("review 5: GHL took the level but the read after it failed: an error that says so and asks to press Save again, D1 unchanged; Save again with GHL healthy succeeds", async () => {
  const w = await world("Amateur"), passThrough = globalThis.fetch;
  try {
    // A copy the save cannot use, so the read after the GHL write goes to GHL live.
    await setRow(w.database, "contact_json", "{broken");
    const before = await d1State(w.database);
    let written = false;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      if (written && (init?.method ?? "GET") === "GET") return new Response("upstream down", { status: 500 });
      const answer = await passThrough(input as string, init);
      if (init?.method === "PUT") written = true;
      return answer;
    }) as typeof fetch;
    const failed = await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" });
    assert.ok(written, "GHL took the PUT");
    assert.equal(w.ghlLevel(), "Semi Pro");
    assert.ok(failed.status >= 400, "not a success");
    assert.equal(((await failed.json()) as { error: string }).error, "GHL took the new level, but the portal did not finish saving it. Press Save again.");
    assert.deepEqual(await d1State(w.database), before, "D1 unchanged");
    globalThis.fetch = passThrough;
    assert.equal((await w.save("admin-1", { from: "Entry Semi Pro", to: "Semi Pro" })).status, 200, "Save again");
    assert.equal(levelLabel(await w.listed()), "Entry Semi Pro to Semi Pro");
    assert.deepEqual(await w.savedRow(), { level_from: "Entry Semi Pro", level_to: "Semi Pro", updated_by: "admin-1" });
    assert.equal((await w.levelLog()).length, 1);
  } finally { globalThis.fetch = passThrough; await w.proxy.dispose(); }
});
