import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { OpportunityFormModal } from "../src/components/opportunity-form";
import { PlayerOpportunitiesView } from "../src/components/player-opportunities";
import { playerAdminSlots } from "../src/components/player-admin-slots";
import { blankOpportunityDraft, fitsOpportunity, matchOpportunities, opportunitySchema } from "../src/lib/opportunities";
import type { LiveOpportunity } from "../src/lib/opportunities";
import { LEVEL_TIERS, STORED_TIERS } from "../src/lib/levels";
import type { LevelTier } from "../src/lib/levels";
import { activeFilterCount, clearFilters, parsePlayerQuery, playerQueryString } from "../src/lib/player-query";
import { opportunityRoute } from "../src/server/journey-admin";
import { matchRoute } from "../src/server/opportunity-matches";
import { fitContext, playerOpportunities, playerRequestRoute } from "../src/server/opportunity-requests";
import { alertNewOpportunity } from "../src/server/opportunity-responses";
import { queryPlayers } from "../src/server/players-store";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #764: an opportunity's level is its minimum. A player at that level or above can request it, one below it or with no level is blocked with its own message, the player's
 * own level never reaches the browser, and staff matching and the role alert follow the same rule.
 */
Object.assign(globalThis, { React });

const NOT_QUALIFIED = "You are not qualified for this opportunity. Keep an eye on the opportunities page.";
const STILL_CHECKING = "The team is still checking your level. Keep an eye on the opportunities page.";
const VIEW_ONLY = "View only. This role does not match your profile.";
const NOT_FIT = "This role does not fit your profile, so it cannot be requested.";
const NOW = Date.parse("2026-11-25T10:00:00Z"), ZONE = "Europe/London", ORIGIN = "http://localhost:3000", STATE = "funds_received" as const;
const ADMIN = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
const RECRUITER = { id: "staff-1", role: "staff", status: "active", mustChangePassword: false, hubs: ["recruitment"] };

const quietly = async <T>(work: () => Promise<T>) => { const error = console.error, info = console.log; console.error = () => undefined; console.log = () => undefined; try { return await work(); } finally { console.error = error; console.log = info; } };
const request = (path: string, method: string, body: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify(body) });
const router = (view: React.ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: { refresh: () => undefined } as never }, view));

const row = (levelTier: string, patch: Partial<LiveOpportunity> = {}): LiveOpportunity => ({
  id: "o", country: "SE", levelTier, position: "ST", kind: "trial", opportunityOn: "2026-11-20", passport: "any", archived: false,
  status: "open", division: null, positions: ["ST"], ageMin: null, ageMax: null, timing: null, salary: null, perks: null, requirements: null, ...patch,
});

const qualifying = (minimum: string) => STORED_TIERS.filter(tier => fitsOpportunity(row(minimum), { positions: ["ST"], passport: "Non-EU", tier, age: 21 }));

test("AC 2, 3, 4: the level is a minimum; College or academy counts the same as Entry Semi Pro", () => {
  assert.deepEqual(qualifying("Semi Pro"), ["Semi Pro", "High Semi Pro", "Entry Pro", "Mid-Level Pro"]);
  assert.deepEqual(qualifying("High Semi Pro"), ["High Semi Pro", "Entry Pro", "Mid-Level Pro"]);
  assert.deepEqual(qualifying("Entry Semi Pro"), ["Entry Semi Pro", "Semi Pro", "High Semi Pro", "Entry Pro", "Mid-Level Pro", "College or academy"]);
  assert.deepEqual(qualifying("College or academy"), ["Entry Semi Pro", "Semi Pro", "High Semi Pro", "Entry Pro", "Mid-Level Pro", "College or academy"]);
  assert.deepEqual(qualifying("High Amateur"), STORED_TIERS.filter(tier => tier !== "Amateur"));
  assert.deepEqual(qualifying("Amateur"), [...STORED_TIERS]);
  assert.deepEqual(qualifying("Mid-Level Pro"), ["Mid-Level Pro"]);
  const unpaid = (tier: LevelTier | null) => matchOpportunities([row("Semi Pro")], { positions: ["ST"], passport: "Non-EU", tier }, "2026-11-25").length;
  assert.deepEqual([unpaid("Mid-Level Pro"), unpaid("Entry Semi Pro"), unpaid(null)], [1, 0, 0], "the unpaid Home's cards follow the same rule");
});

test("AC 1: the minimum level is required, labelled so, and its help says higher levels qualify", () => {
  const body = { country: "SE", positions: ["ST"], kind: "trial", opportunityOn: "2026-11-20", passport: "any" };
  assert.equal(opportunitySchema.safeParse(body).error?.issues[0]?.message, "Choose the minimum level.");
  const noop = () => undefined;
  const html = router(createElement(OpportunityFormModal, { title: "Add", draft: blankOpportunityDraft(), onChange: noop, onCancel: noop, onSave: noop, busy: false, error: "" }));
  assert.match(html, /Minimum level/);
  assert.match(html, /Players at this level or higher qualify\./);
  assert.ok(!html.includes("Level tier"));
});

async function seeded() {
  const opened = await openPortalDb(), { database } = opened, at = "2026-11-18T02:00:00Z", sent: Mail[] = [];
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(seedPlayerSql(STATE, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-27" }));
  const submission = seedSubmissionId(STATE), accountId = `seed-pay-${STATE}`, contactId = seedContactId(STATE);
  await database.prepare("UPDATE payment_plans SET offer_zone = ?, profile_json = ? WHERE submission_id = ?")
    .bind(ZONE, JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: ["ST"] }), submission).run();
  await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at, club_outreach_started_at) VALUES (?, ?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at, club_outreach_started_at = excluded.club_outreach_started_at").bind(submission, at, at).run();
  /** The closer's plan level, and the admin's level (the GHL tier in the contact copy); null: none. */
  const levels = async (plan: string | null, admin: string | null) => {
    await database.prepare("UPDATE payment_plans SET playing_level = ? WHERE submission_id = ?").bind(plan, submission).run();
    await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,list_json) VALUES (?,'Test','Player','t@example.test','active','seed',?,?,?) ON CONFLICT(contact_id) DO UPDATE SET list_json = excluded.list_json")
      .bind(contactId, at, at, JSON.stringify({ level: admin ?? "" })).run();
  };
  const role = (id: string, minimum: string, values: { positions?: string[]; status?: "open" | "closed"; passport?: string; ageMin?: number } = {}) => database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport,
    created_at, updated_at, positions_json, status, age_min) VALUES (?,'SE',?,?,'trial','2026-11-24',?,?,?,?,?,?)`)
    .bind(id, minimum, (values.positions ?? ["ST"])[0], values.passport ?? "any", at, at, JSON.stringify(values.positions ?? ["ST"]), values.status ?? "open", values.ageMin ?? null).run();
  const context = () => fitContext(database, accountId, { positions: [], passports: [] }, ZONE, NOW);
  const ask = async (opportunityId: string) => {
    const response = await quietly(async () => playerRequestRoute(request("/api/player/opportunities/requests", "POST", { opportunityId, confirmed: true }), { database, zone: ZONE, now: () => NOW },
      { id: accountId, role: "player", status: "active" }, async () => true, context));
    return { status: response.status, body: await response.json() as { id?: string; error?: string } };
  };
  const page = async () => playerOpportunities(database, accountId, await context(), { zone: ZONE, now: () => NOW });
  let counter = 0;
  const flow: FlowDeps = { database, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: ZONE, now: () => NOW, newId: () => `id-${++counter}` };
  const count = (table: string) => database.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>("n");
  return { ...opened, database, sent, flow, accountId, contactId, levels, role, context, ask, page, count };
}

test("AC 3, 6, 7: below the minimum is blocked on the card and by the server; at or above, another failure keeps today's message; the player's own level never leaves the server", async () => {
  const s = await seeded();
  try {
    await s.levels("Mid-Level Pro", "Entry Semi Pro");
    await s.role("semi", "Semi Pro");
    await s.role("semi-gk", "Semi Pro", { positions: ["GK"] });
    await s.role("low-gk", "Entry Semi Pro", { positions: ["GK"] });
    await s.role("low-eu", "Entry Semi Pro", { passport: "eu" });
    await s.role("low-age", "Amateur", { ageMin: 30 });
    assert.deepEqual(await s.ask("semi"), { status: 409, body: { error: NOT_QUALIFIED } });
    for (const id of ["semi-gk", "low-gk", "low-eu", "low-age"]) assert.deepEqual(await s.ask(id), { status: 409, body: { error: NOT_FIT } }, id);
    assert.equal(await s.count("opportunity_requests"), 0);

    const page = await s.page();
    const view = (id: string) => router(createElement(PlayerOpportunitiesView, { data: { ...page, all: page.all.filter(card => card.id === id) }, initialTab: "all" }));
    assert.ok(view("semi").includes(NOT_QUALIFIED));
    assert.ok(!view("semi").includes(VIEW_ONLY));
    for (const id of ["semi-gk", "low-gk", "low-eu", "low-age"]) { assert.ok(view(id).includes(VIEW_ONLY), id); assert.ok(!view(id).includes(NOT_QUALIFIED), id); }
    assert.ok(page.all.find(card => card.id === "semi")!.chips.includes("Minimum level: Semi Pro"));
    const sentToBrowser = JSON.stringify([page.fits, page.all.filter(card => card.id !== "low-gk" && card.id !== "low-eu"), page.requested]);
    assert.ok(!sentToBrowser.includes("Entry Semi Pro") && !sentToBrowser.includes("Mid-Level Pro"), "neither the admin's level nor the plan's: " + sentToBrowser);
  } finally { await s.proxy.dispose(); }
});

test("AC 7: a role that fails on position, passport or age carries no level hint, whatever its minimum, so those roles tell nothing about the level", async () => {
  const s = await seeded();
  try {
    const failing = LEVEL_TIERS.map((minimum, index) => ({ id: `gk-${index}`, minimum, values: { positions: ["GK"] } }) as const);
    for (const item of failing) await s.role(item.id, item.minimum, { positions: ["GK"] });
    await s.role("eu", "Mid-Level Pro", { passport: "eu" });
    await s.role("age", "Mid-Level Pro", { ageMin: 30 });
    await s.role("fits-but-level", "Mid-Level Pro");
    const ids = [...failing.map(item => item.id), "eu", "age"];
    for (const [level, block, line] of [["Semi Pro", "below_level", NOT_QUALIFIED], [null, "level_missing", STILL_CHECKING]] as const) {
      await s.levels(null, level);
      const page = await s.page();
      assert.deepEqual(page.all.filter(card => card.id !== "fits-but-level").map(card => card.levelBlock), ids.map(() => null), String(level));
      for (const id of ids) assert.deepEqual(await s.ask(id), { status: 409, body: { error: NOT_FIT } }, `${level} ${id}`);
      assert.equal(page.all.find(card => card.id === "fits-but-level")!.levelBlock, block, "the level is the only thing left");
      assert.deepEqual(await s.ask("fits-but-level"), { status: 409, body: { error: line } });
    }
  } finally { await s.proxy.dispose(); }
});

test("AC 5, 9, 10: no level says the team is still checking; a raised level requests at once; a sent request stays", async () => {
  const s = await seeded();
  try {
    await s.levels(null, null);
    await s.role("semi", "Semi Pro");
    await s.role("amateur", "Amateur", { positions: ["GK"] });
    assert.deepEqual(await s.ask("semi"), { status: 409, body: { error: STILL_CHECKING } });
    assert.deepEqual(await s.ask("amateur"), { status: 409, body: { error: NOT_FIT } }, "the position fails too");
    const first = await s.page();
    const view = (id: string) => router(createElement(PlayerOpportunitiesView, { data: { ...first, all: first.all.filter(card => card.id === id) }, initialTab: "all" }));
    assert.ok(view("semi").includes(STILL_CHECKING));
    assert.ok(!view("semi").includes("not qualified"));
    assert.ok(view("amateur").includes(VIEW_ONLY));

    await s.levels(null, "Amateur");
    assert.deepEqual(await s.ask("semi"), { status: 409, body: { error: NOT_QUALIFIED } });
    await s.levels(null, "Entry Pro");
    assert.equal((await s.ask("semi")).status, 200, "raised: requested at once");

    await s.levels(null, "Amateur");
    const after = await s.page();
    assert.deepEqual(after.requested.map(item => [item.opportunityId, item.status]), [["semi", "requested"]]);
    assert.equal(after.all.find(card => card.id === "semi")!.request, "requested");
    assert.equal(await s.count("opportunity_requests"), 1);
  } finally { await s.proxy.dispose(); }
});

test("AC 8: Match to player is refused below the minimum and with no level, with the reason, and nothing is sent", async () => {
  const s = await seeded();
  try {
    await s.role("semi", "Semi Pro");
    await s.role("low-gk", "Entry Semi Pro", { positions: ["GK"] });
    const match = async (user: typeof ADMIN | typeof RECRUITER, opportunityId: string) => {
      const response = await quietly(() => matchRoute(request(`/api/players/${s.contactId}/opportunity-match`, "POST", { opportunityId }), s.flow, user, s.contactId));
      return { status: response.status, body: await response.json() as { error?: string; levelBlock?: string } };
    };
    await s.levels("Mid-Level Pro", "Amateur");
    assert.deepEqual(await match(ADMIN, "semi"), { status: 409, body: { error: "This player is below the minimum level for this opportunity.", levelBlock: "below_level" } });
    assert.deepEqual(await match(RECRUITER, "semi"), { status: 409, body: { error: "This player is below the minimum level for this opportunity. Ask an admin to check the level.", levelBlock: "below_level" } });
    await s.levels(null, null);
    assert.deepEqual(await match(ADMIN, "semi"), { status: 409, body: { error: "This player has no playing level yet.", levelBlock: "level_missing" } });
    assert.deepEqual(await match(RECRUITER, "semi"), { status: 409, body: { error: "This player has no playing level yet. Ask an admin to check the level.", levelBlock: "level_missing" } });
    for (const table of ["opportunity_requests", "opportunity_responses", "opportunity_presentations", "notifications"]) assert.equal(await s.count(table), 0, table);
    assert.equal(s.sent.length, 0);

    await s.levels(null, "Entry Semi Pro");
    assert.equal((await match(RECRUITER, "low-gk")).status, 200, "position stays the team's judgement");
  } finally { await s.proxy.dispose(); }
});

test("AC 4, 8: a role raised, closed or archived while a match or a request is being saved writes nothing and asks to try again", async () => {
  const s = await seeded();
  try {
    await s.levels(null, "Semi Pro");
    await s.database.prepare("INSERT INTO account(id, email, name, status, role) VALUES ('admin-2','admin2@example.test','Test Admin','active','admin')").run();
    const written = async () => Promise.all(["opportunity_requests", "opportunity_responses", "opportunity_presentations", "notifications", "plan_events"].map(s.count));
    const before = await written();
    /** The staff change lands after the role is judged and before the batch that writes. */
    const racing = (change: string) => ({ prepare: (sql: string) => s.database.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => { await s.database.prepare(change).run(); return s.database.batch(statements); } }) as unknown as D1Database;
    const changes = { raised: "level_tier = 'Mid-Level Pro'", closed: "status = 'closed'", archived: "archived_at = '2026-11-25T10:00:00Z'" };
    for (const [name, change] of Object.entries(changes)) {
      for (const path of ["match", "request"]) {
        const id = `${name}-${path}`, database = racing(`UPDATE opportunities SET ${change} WHERE id = '${id}'`);
        await s.role(id, "Semi Pro");
        const response = await quietly(async () => path === "match"
          ? matchRoute(request(`/api/players/${s.contactId}/opportunity-match`, "POST", { opportunityId: id }), { ...s.flow, database }, ADMIN, s.contactId)
          : playerRequestRoute(request("/api/player/opportunities/requests", "POST", { opportunityId: id, confirmed: true }), { database, zone: ZONE, now: () => NOW },
            { id: s.accountId, role: "player", status: "active" }, async () => true, s.context));
        assert.deepEqual([response.status, await response.json()], [409, { error: "This opportunity changed while it was being saved. Try again." }], id);
        assert.deepEqual(await written(), before, id);
      }
    }
    assert.equal(s.sent.length, 0);
  } finally { await s.proxy.dispose(); }
});

test("AC 8: admins get a link to the player's level; Recruitment staff get none", () => {
  const href = (user: typeof ADMIN | typeof RECRUITER, shortlist: boolean, portalOnly = false) => {
    const { slots } = playerAdminSlots({ user, contactId: "c-1", playerName: "Test Player", today: "2026-11-25", stage: { accountId: "a1", stage: { stage: 1, at: null }, blocked: null },
      market: null, requests: { requests: [], pause: { paused: false }, mismatches: 0, locked: null, lockReason: null } as never, shortlist: shortlist ? {} as never : null,
      checkins: null, windows: [], managed: null, level: portalOnly ? undefined : { set: null, plan: null } });
    return (slots.requests as React.ReactElement<{ levelHref?: string }>).props.levelHref;
  };
  assert.equal(href(ADMIN, true), "/players/c-1?open=shortlist#shortlist", "the Shortlist card's Level dropdown");
  assert.equal(href(ADMIN, false), "/players/c-1?edit=1", "no Shortlist card: Edit player");
  assert.equal(href(RECRUITER, true), undefined);
  assert.equal(href(ADMIN, true, true), undefined, "a portal-only player has no level to set");
});

test("AC 11: a new role alerts every live player who qualifies, once, however often it is saved and reopened", async () => {
  const s = await seeded();
  try {
    await s.levels(null, "Mid-Level Pro");
    await s.role("semi", "Semi Pro", { status: "closed" });
    const alerts: number[] = [];
    const patch = (body: unknown) => quietly(() => opportunityRoute(request("/api/opportunities/semi", "PATCH", body), { database: s.database, now: () => NOW,
      onOpened: async id => { alerts.push((await alertNewOpportunity(s.flow, id)).alerts); } }, ADMIN, "semi"));
    assert.equal((await patch({ status: "open" })).status, 200);
    assert.equal((await patch({ country: "SE", levelTier: "Entry Semi Pro", positions: ["ST"], kind: "trial", opportunityOn: "2026-11-24", passport: "any" })).status, 200);
    await patch({ status: "closed" });
    await patch({ status: "open" });
    assert.deepEqual(alerts, [1, 0]);
    assert.equal(s.sent.length, 1);

    await s.role("pro", "Mid-Level Pro");
    await s.levels(null, "Semi Pro");
    assert.equal((await quietly(() => alertNewOpportunity(s.flow, "pro"))).alerts, 0, "below the minimum: no alert");
  } finally { await s.proxy.dispose(); }
});

test("AC 11: Open on a role that is open already alerts nobody; reopening a closed one alerts a player who qualifies now and was never alerted, once", async () => {
  const s = await seeded();
  try {
    await s.levels(null, "Mid-Level Pro");
    await s.role("semi", "Semi Pro"); // open already, and this player was never alerted
    const alerts: number[] = [];
    const patch = async (status: "open" | "closed", id = "semi") => {
      const response = await quietly(() => opportunityRoute(request(`/api/opportunities/${id}`, "PATCH", { status }), { database: s.database, now: () => NOW,
        onOpened: async opened => { alerts.push((await alertNewOpportunity(s.flow, opened)).alerts); } }, ADMIN, id));
      return { status: response.status, body: await response.json() as unknown };
    };
    assert.deepEqual(await patch("open"), { status: 200, body: { ok: true } });
    assert.deepEqual([alerts, s.sent.length], [[], 0]);
    assert.equal((await patch("open", "missing")).status, 404);

    assert.deepEqual(await patch("closed"), { status: 200, body: { ok: true } });
    assert.deepEqual(await patch("open"), { status: 200, body: { ok: true } });
    await patch("open");
    await patch("closed");
    await patch("open");
    assert.deepEqual([alerts, s.sent.length], [[1, 0], 1], "one alert check for each real reopening, one email for each player");
  } finally { await s.proxy.dispose(); }
});

test("the Players list has a No level filter: URL, count, Clear and the rows", async () => {
  const s = await seeded();
  try {
    await s.levels(null, null);
    await s.database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,list_json) VALUES ('c-ranked','Ranked','Player','r@example.test','active','seed','2026-11-01','2026-11-01',?)")
      .bind(JSON.stringify({ level: "Semi Pro" })).run();
    const query = parsePlayerQuery("level=none");
    assert.equal(query.level, "none");
    assert.equal(playerQueryString(query), "level=none");
    assert.equal(activeFilterCount(query), 1);
    assert.equal(clearFilters(query).level, "");
    const names = async (search: string) => (await quietly(() => queryPlayers(s.database, parsePlayerQuery(search), { nowMs: NOW }))).rows.map(player => player.id).sort();
    assert.ok((await names("")).includes("c-ranked"));
    assert.ok((await names("level=none")).includes(s.contactId));
    assert.ok(!(await names("level=none")).includes("c-ranked"));
    assert.deepEqual(await names("level=Semi%20pro"), ["c-ranked"]);
  } finally { await s.proxy.dispose(); }
});
