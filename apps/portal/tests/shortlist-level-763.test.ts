import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { playerAdminSlots } from "../src/components/player-admin-slots";
import { ShortlistAdminCard } from "../src/components/shortlist-admin-card";
import { LEVEL_EDIT_KEY, LEVEL_RANGE_EDIT_KEY } from "../src/lib/player-edit";
import { PLAYING_LEVEL_FIELD_ID } from "../src/lib/players";
import { parsePlayerQuery } from "../src/lib/player-query";
import { PATCH as editRoute } from "../src/app/api/players/[id]/route";
import { clubCard } from "../src/server/player-card";
import { listPartnerPlayers } from "../src/server/partner-portal";
import { createPartner, setPlayerPartners } from "../src/server/partners";
import { getOwnPlayerDetail, getPlayerDetail } from "../src/server/player-detail";
import { playerChanges } from "../src/server/player-edit";
import { queryPlayers } from "../src/server/players-store";
import type { AdminShortlist } from "../src/server/shortlist";
import { ACTIVE, FIELDS, configFor, cookieFor, fakeGhl, ghlFetch, importWorld, person, routeRequest, seedPlayers, withBindings } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";

Object.assign(globalThis, { React });

/*
 * Issue #763: the Level dropdown on the Shortlist card. The card shows the admin's level (the GHL tier) and never stores the closer's plan level by itself; its Save is the
 * Edit player save (GHL, then the D1 copy and a `player.edited` row). The club card and the partner's view keep the plan's level.
 */
const LEVEL_FIELD = { id: PLAYING_LEVEL_FIELD_ID, name: "What level are you currently playing?", fieldKey: "contact.application_playing_level", dataType: "SINGLE_OPTIONS" };
const NO_LEVEL = "Not set. Set a level so opportunities can match this player.";
const PLAN_ONLY = "Not set. Matching uses the plan&#x27;s level: Semi Pro. Pick a level to confirm or change it.";

let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

const DATA: AdminShortlist = {
  accountId: "p-1", shortlisted: false, live: true, paymentState: "clear", newFlow: true, locked: false, checked: false, form: null, submissionId: "s-1",
  agreedOn: null, settleOn: null, playerId: null, number: null, youtubeUrl: "",
};
const card = (props: Partial<Parameters<typeof ShortlistAdminCard>[0]>) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: { refresh: () => undefined } as never },
  createElement(ShortlistAdminCard, { contactId: "c-l", data: DATA, manage: true, ...props })));
const chosen = (html: string) => /fxp-dropdown__summary[^>]*>([^<]*)</.exec(html)?.[1];
const saveButton = (html: string) => /<button[^>]*>(?:(?!<\/button>).)*?Save level/.exec(html)?.[0];

test("the card: the dropdown shows the admin's level or Not set, with the hint for each case (AC 2, 6), and Save is off until a pick (AC 4)", () => {
  const set = card({ level: { set: "Entry Pro", plan: "Semi Pro", range: { from: "Entry Pro", to: "Entry Pro" } } });
  assert.equal(chosen(set), "Entry Pro");
  assert.ok(!set.includes("Not set."), "a set level needs no hint");
  const planOnly = card({ level: { set: null, plan: "Semi Pro", range: null } });
  assert.equal(chosen(planOnly), "Choose a level", "the closer's level is not selected for the admin");
  assert.ok(planOnly.includes(PLAN_ONLY), planOnly);
  const none = card({ level: { set: null, plan: null, range: null } });
  assert.equal(chosen(none), "Choose a level");
  assert.ok(none.includes(NO_LEVEL), none);
  for (const html of [set, planOnly, none]) assert.match(saveButton(html) ?? "", / disabled=""/, "nothing picked");
});

test("the card: staff without the manage right get no dropdown (AC 7)", () => {
  const html = card({ manage: false, level: { set: "Entry Pro", plan: null, range: { from: "Entry Pro", to: "Entry Pro" } } });
  assert.equal(chosen(html), undefined);
  assert.equal(saveButton(html), undefined);
});

test("the page: only an admin's browser receives the levels; Recruitment and Creatives staff get the card without them (AC 7)", () => {
  const level = { set: "Entry Pro", plan: "Semi Pro", range: { from: "Entry Pro", to: "Entry Pro" } } as const;
  const sent = (user: Parameters<typeof playerAdminSlots>[0]["user"]) => (playerAdminSlots({
    user, contactId: "c-l", playerName: "Lee Level", today: "2026-12-24", stage: { stage: { stage: 1 } } as never, market: null, requests: null, shortlist: DATA, checkins: null, windows: [], managed: null, level,
  }).slots.shortlist as React.ReactElement<Parameters<typeof ShortlistAdminCard>[0]>).props;
  assert.deepEqual(sent({ role: "admin" } as never).level, level);
  for (const hub of ["recruitment", "creatives"]) {
    const props = sent({ role: "staff", hubs: [hub] } as never);
    assert.equal(props.data, DATA, `${hub}: still gets the card`);
    assert.equal(props.level, undefined, `${hub}: no level in the payload`);
  }
});

/** c-l in the list with `level` in GHL, owned by account p-1, whose plan says Semi Pro, and assigned to one partner. */
async function world(level = "") {
  const opened = await importWorld(), { database, files } = opened;
  ghl = { ...fakeGhl([{ ...person("c-l", "Lee", "Level", { tags: ACTIVE }), customFields: [{ id: "pp", value: ["ST"] }, ...(level ? [{ id: PLAYING_LEVEL_FIELD_ID, value: level }] : [])] }]), fields: [...FIELDS, LEVEL_FIELD] };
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

  const save = async (user: string, value: string) => withBindings(database, files, async () => editRoute(
    routeRequest("/api/players/c-l", { changes: { [LEVEL_EDIT_KEY]: value } }, await cookieFor(database, user), "PATCH"), { params: Promise.resolve({ id: "c-l" }) }));
  const detail = async () => (await getPlayerDetail(configFor(ghl), database, "c-l", { activity: false, defer: () => undefined }))!;
  const own = async () => {
    // An old-flow registration: no invoice details screen in the way of the player's pages.
    await run("UPDATE onboarding_submissions SET flow_version = 1, status = 'approved' WHERE id = 's-1'");
    const result = await getOwnPlayerDetail(configFor(ghl), database, { id: "p-1", email: "c-l@example.test" } as never);
    assert.equal(result.status, "ready");
    return result;
  };
  const listed = async () => (await queryPlayers(database, parsePlayerQuery("tab=active"))).rows.find(player => player.id === "c-l")?.level;
  const elsewhere = async () => ({
    club: (await clubCard(database, { contactId: "c-l", audience: "public" })).now.level,
    player: (await clubCard(database, { contactId: "c-l", audience: "player", accountId: "p-1" })).now.level,
    partner: (await listPartnerPlayers({ DB: database, PORTAL_FILES: files }, partner.id))[0]?.level,
  });
  const writes = () => ghl.calls.filter(call => call.method === "PUT");
  // The log entries that name the level (the partner assignment above writes its own `player.edited` row).
  const levelLog = async () => (await playerChanges(database, "c-l")).filter(change => change.fields.includes("Application Playing Level")).map(change => [change.actorName, change.fields]);
  return { ...opened, save, detail, own, listed, elsewhere, writes, levelLog };
}

test("only the closer's level: it is told apart from an admin's, and reading the page saves nothing (AC 6)", async () => {
  const w = await world();
  try {
    assert.deepEqual((await w.detail()).levels, { set: null, plan: "Semi Pro", range: null });
    assert.equal(w.writes().length, 0, "no GHL write");
    assert.deepEqual(await w.levelLog(), [], "no log entry");
  } finally { await w.proxy.dispose(); }
});

test("an admin's save shows after a new read on the card, the Players list and Edit player, and the log names the admin (AC 3); the club card and the partner keep the closer's level (AC 8)", async () => {
  const w = await world();
  try {
    const before = await w.elsewhere();
    assert.deepEqual(before, { club: "Semi Pro", player: "Semi Pro", partner: "Semi Pro" });
    assert.equal((await w.save("admin-1", "Entry Pro")).status, 200);
    const detail = await w.detail();
    assert.deepEqual(detail.levels, { set: "Entry Pro", plan: "Semi Pro", range: { from: "Entry Pro", to: "Entry Pro" } }, "the card");
    assert.equal(await w.listed(), "Entry Pro", "the Players list");
    assert.equal(detail.edit?.fields.find(field => field.key === LEVEL_RANGE_EDIT_KEY)?.value, "Entry Pro", "Edit player");
    assert.deepEqual(await w.levelLog(), [["admin-1 name", ["Application Playing Level"]]]);
    assert.deepEqual(await w.elsewhere(), before, "clubs, the player and partners see what they saw");
    const own = await w.own();
    assert.ok(!JSON.stringify(own).includes("Entry Pro"), "the admin's level is not in the player's own payload");
  } finally { await w.proxy.dispose(); }
});

test("GHL refuses the save: the error says nothing was saved, and the old level stays with no log entry (AC 5)", async () => {
  const w = await world("Semi Pro");
  try {
    ghl.fail = 422;
    const refused = await w.save("admin-1", "Entry Pro");
    assert.equal(refused.status, 503);
    assert.equal(((await refused.json()) as { error: string }).error, "GHL could not be updated, so nothing was saved. Try again.");
    ghl.fail = undefined;
    assert.equal((await w.detail()).levels?.set, "Semi Pro");
    assert.equal(await w.listed(), "Semi Pro");
    assert.deepEqual(await w.levelLog(), []);
  } finally { await w.proxy.dispose(); }
});

test("the server refuses a level from staff who are not admins (AC 7)", async () => {
  const w = await world();
  try {
    assert.equal((await w.save("rec-1", "Entry Pro")).status, 403);
    assert.equal((await w.save("p-1", "Entry Pro")).status, 403);
    assert.equal(w.writes().length, 0);
    assert.equal((await w.detail()).levels?.set, null);
  } finally { await w.proxy.dispose(); }
});
