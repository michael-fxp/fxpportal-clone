import assert from "node:assert/strict";
import test from "node:test";
import { AUTO_PAUSE_REASON, fitsOpportunity, matchOpportunities, strongFit } from "../src/lib/opportunities";
import type { FitPlayer, LiveOpportunity } from "../src/lib/opportunities";
import { listOpportunities, recentOpportunities } from "../src/server/journey-admin";
import { paidHome } from "../src/server/paid-home";
import {
  REQUEST_MESSAGES, fitContext, playerOpportunities, playerRequestRoute, requestPauseRoute, requestStatusRoute,
} from "../src/server/opportunity-requests";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #231: live opportunities. The fit and strong fit rules (age unknown included), a request saved once, status changes that notify the player, the automatic pause at 3
 * "Not a fit" and the manual unpause, requests refused while paused, the Home tile count, and the migration's existing rows closed with the unpaid "recent" rule unchanged.
 */
const live = (id: string, patch: Partial<LiveOpportunity> = {}): LiveOpportunity => ({
  id, country: "SE", levelTier: "Semi Pro", position: "ST", kind: "trial", opportunityOn: "2026-11-20", passport: "any", archived: false,
  status: "open", division: "Division 2", positions: ["ST"], ageMin: null, ageMax: null, timing: null, salary: null, ...patch,
});
const player = (patch: Partial<FitPlayer> = {}): FitPlayer => ({ positions: ["Striker"], passport: "Non-EU", tier: "Semi Pro", age: 21, ...patch });

test("fits: position, passport, age and level all match; an unknown age fits only without a range; strong fit adds a target-region country", () => {
  assert.equal(fitsOpportunity(live("a"), player()), true);
  assert.equal(fitsOpportunity(live("b", { positions: ["LW", "ST"] }), player()), true, "one of several positions");
  assert.equal(fitsOpportunity(live("c", { positions: ["CM"] }), player()), false, "position");
  assert.equal(fitsOpportunity(live("d", { levelTier: "Mid-Level Pro" }), player()), false, "level");
  assert.equal(fitsOpportunity(live("e"), player({ tier: null })), false, "no tier");
  assert.equal(fitsOpportunity(live("f", { passport: "eu" }), player()), false, "EU only, non-EU player");
  assert.equal(fitsOpportunity(live("g", { passport: "eu" }), player({ passport: "EU" })), true);
  assert.equal(fitsOpportunity(live("h", { passport: "non_eu" }), player({ passport: "EU" })), true, "Non EU ok takes an EU player too");
  assert.equal(fitsOpportunity(live("i", { passport: "non_eu" }), player({ passport: "" })), false, "unknown passport: only Any passport");
  assert.equal(fitsOpportunity(live("j", { ageMin: 19, ageMax: 24 }), player()), true);
  assert.equal(fitsOpportunity(live("k", { ageMin: 22, ageMax: 24 }), player()), false, "too young");
  assert.equal(fitsOpportunity(live("l", { ageMax: 20 }), player()), false, "too old");
  assert.equal(fitsOpportunity(live("m", { ageMin: 19 }), player({ age: null })), false, "age unknown, with a range");
  assert.equal(fitsOpportunity(live("n"), player({ age: null })), true, "age unknown, no range");

  assert.equal(strongFit(live("se"), player(), ["target_nordics"]), true);
  assert.equal(strongFit(live("pl", { country: "PL" }), player(), ["target_nordics"]), false, "outside the regions");
  assert.equal(strongFit(live("se-cm", { positions: ["CM"] }), player(), ["target_nordics"]), false, "a strong fit must fit");
  assert.equal(strongFit(live("se"), player(), []), false, "no regions");
});

async function seeded() {
  const opened = await openPortalDb(), { database } = opened, state = "funds_received" as const;
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(seedPlayerSql(state, { passwordHash: "hash", now: "2026-11-18T02:00:00Z", offerExpiresOn: "2026-11-27" }));
  const submission = seedSubmissionId(state), at = "2026-11-18T02:00:00Z";
  await database.prepare("UPDATE payment_plans SET playing_level = 'Semi Pro', profile_json = ? WHERE submission_id = ?")
    .bind(JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: ["ST"] }), submission).run();
  await database.prepare("INSERT INTO player_goals(submission_id, move_key, purposes_json, regions_json, struggles_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?)")
    .bind(submission, "abroad", "[]", JSON.stringify(["scandinavia"]), "[]", at, at).run();
  await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at").bind(submission, at).run();
  // Rows as an admin stores them; `status` left out reads the migration's default.
  const row = (id: string, values: { country?: string; positions?: string[]; ageMin?: number | null; status?: "open" | "closed"; on?: string } = {}) => database.prepare(
    `INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, age_min ${values.status ? ", status" : ""})
     VALUES (?,?,?,?,?,?,?,?,?,?,?,? ${values.status ? ",?" : ""})`).bind(id, values.country ?? "SE", "Semi Pro", (values.positions ?? ["ST"])[0], "trial", values.on ?? "2026-11-20", "any", at, at,
    "Division 2", JSON.stringify(values.positions ?? ["ST"]), values.ageMin ?? null, ...(values.status ? [values.status] : [])).run();
  return { ...opened, database, submission, row, accountId: `seed-pay-${state}`, contactId: seedContactId(state) };
}

const ORIGIN = "http://localhost:3000";
const request = (path: string, method: string, body: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify(body) });
const admin = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
const NOW = Date.parse("2026-11-25T10:00:00Z"), deps = (database: D1Database) => ({ database, now: () => NOW });

test("existing rows start closed; the unpaid recent rule still lists them; only open rows reach the live player", async () => {
  const { proxy, database, row, accountId } = await seeded();
  try {
    await row("old");
    assert.equal((await listOpportunities(database))[0].status, "closed");
    const recent = await recentOpportunities(database, "2026-09-26");
    assert.deepEqual(matchOpportunities(recent, { positions: ["ST"], passport: "Non-EU", tier: "Semi Pro" }, "2026-11-25").map(item => item.id), ["old"], "the 60-day rule ignores status");
    const context = await fitContext(database, accountId, { positions: [], passports: [] }, "Europe/London", NOW);
    assert.deepEqual([context.player.age, context.player.tier, context.player.passport], [21, "Semi Pro", "Non-EU"], "age from the registration date of birth");
    assert.deepEqual((await playerOpportunities(database, accountId, context)).all, []);
  } finally { await proxy.dispose(); }
});

test("a request: tick required, saved once, refused when it does not fit; statuses notify; 3 Not a fit pause; refused while paused; manual unpause; the Home tile count", async () => {
  const { proxy, database, row, submission, accountId, contactId } = await seeded();
  try {
    await row("se", { status: "open" });
    await row("pl", { country: "PL", status: "open", on: "2026-11-22" });
    await row("cz", { country: "CZ", status: "open", on: "2026-11-21" });
    await row("dk", { country: "DK", status: "open", on: "2026-11-19" });
    await row("cm", { positions: ["CM"], status: "open" });
    await row("old", { ageMin: 25, status: "open" });
    const context = await fitContext(database, accountId, { positions: [], passports: [] }, "Europe/London", NOW);
    const home = async () => (await paidHome({ database, zone: "Europe/London", now: () => NOW }, { id: accountId, name: "Pay Funds" }, { positions: [], passports: [] }, undefined)).opportunities;
    assert.equal(await home(), 4, "open, fitting, not requested: se, pl, cz, dk");

    const page = await playerOpportunities(database, accountId, context);
    assert.deepEqual(page.fits.map(card => [card.id, card.strong]), [["se", true], ["dk", true], ["pl", false], ["cz", false]], "regions first, then newest");
    assert.deepEqual(page.all.map(card => card.id).sort(), ["cm", "cz", "dk", "old", "pl", "se"]);
    assert.deepEqual(page.fits[0].chips, ["Any passport", "Minimum level: Semi Pro"]);

    const ask = async (body: unknown, user: { id: string; role: string; status: string } = { id: accountId, role: "player", status: "active" }) => {
      const response = await playerRequestRoute(request("/api/player/opportunities/requests", "POST", body), deps(database), user, async () => true, async () => context);
      return { status: response.status, body: await response.json() as { id?: string; error?: string } };
    };
    assert.equal((await ask({ opportunityId: "se" }, { id: "admin-1", role: "admin", status: "active" })).status, 403, "players only");
    assert.deepEqual(await ask({ opportunityId: "se" }), { status: 400, body: { error: REQUEST_MESSAGES.confirm } });
    assert.deepEqual(await ask({ opportunityId: "cm", confirmed: true }), { status: 409, body: { error: REQUEST_MESSAGES.notFit } });
    assert.deepEqual(await ask({ opportunityId: "nope", confirmed: true }), { status: 404, body: { error: REQUEST_MESSAGES.missing } });
    const ids: Record<string, string> = {};
    for (const id of ["se", "pl", "cz"]) { const answer = await ask({ opportunityId: id, confirmed: true }); assert.equal(answer.status, 200); ids[id] = answer.body.id!; }
    assert.deepEqual(await ask({ opportunityId: "se", confirmed: true }), { status: 409, body: { error: REQUEST_MESSAGES.duplicate } });
    assert.equal(await home(), 1, "requested rows leave the tile");

    const set = async (id: string, status: string, user: typeof admin = admin) => (await requestStatusRoute(request(`/api/opportunity-requests/${id}`, "PATCH", { status }), deps(database), user, id)).status;
    assert.equal(await set(ids.se, "sent_to_club", { ...admin, role: "staff" }), 403);
    assert.equal(await set(ids.se, "requested"), 400);
    assert.equal(await set(ids.se, "sent_to_club"), 200);
    assert.equal(await set(ids.pl, "not_a_fit"), 200);
    assert.equal(await set(ids.cz, "not_a_fit"), 200);
    let notices = await database.prepare("SELECT title, href FROM notifications WHERE account_id = ? AND kind = 'opportunity_request' ORDER BY rowid").bind(accountId).all<{ title: string; href: string }>();
    assert.deepEqual(notices.results.map(item => item.title), ["Your opportunity request was sent to the club", "Your opportunity request was not a fit", "Your opportunity request was not a fit"]);
    assert.ok(notices.results.every(item => item.href === "/player/opportunities?tab=requested"));
    assert.equal((await playerOpportunities(database, accountId, context)).pause.paused, false, "2 Not a fit: still open");

    // The third "Not a fit" (a closed one changed) pauses by itself.
    assert.equal(await set(ids.se, "not_a_fit"), 200);
    let state = await playerOpportunities(database, accountId, context);
    assert.deepEqual([state.pause.paused, state.pause.automatic, state.pause.reason], [true, true, AUTO_PAUSE_REASON]);
    assert.deepEqual(state.requested.map(item => [item.id, item.statusLabel]).sort(), [[ids.cz, "Not a fit"], [ids.pl, "Not a fit"], [ids.se, "Not a fit"]].sort());
    assert.deepEqual(await ask({ opportunityId: "dk", confirmed: true }), { status: 409, body: { error: REQUEST_MESSAGES.paused } }, "refused while paused");
    notices = await database.prepare("SELECT title, body FROM notifications WHERE account_id = ? AND kind = 'opportunity_request' ORDER BY rowid DESC LIMIT 1").bind(accountId).all<{ title: string; body: string }>();
    assert.deepEqual(notices.results[0], { title: "Your opportunity requests are paused", body: AUTO_PAUSE_REASON });

    const pause = async (body: unknown) => (await requestPauseRoute(request(`/api/players/${contactId}/opportunity-pause`, "POST", body), deps(database), admin, contactId)).status;
    assert.equal(await pause({ paused: false }), 400, "a reason is required");
    assert.equal(await pause({ paused: false, reason: "Talked it through on WhatsApp." }), 200);
    state = await playerOpportunities(database, accountId, context);
    assert.equal(state.pause.paused, false);
    assert.equal((await ask({ opportunityId: "dk", confirmed: true })).status, 200, "unpaused: requests again; the old Not a fit no longer count");
    assert.equal(await pause({ paused: true, reason: "Requested roles far above level." }), 200);
    state = await playerOpportunities(database, accountId, context);
    assert.deepEqual([state.pause.paused, state.pause.automatic, state.pause.reason], [true, false, "Requested roles far above level."]);

    const events = await database.prepare("SELECT kind FROM plan_events WHERE submission_id = ? AND kind LIKE 'opportunity%' ORDER BY rowid").bind(submission).all<{ kind: string }>();
    assert.deepEqual(events.results.map(item => item.kind), [
      "opportunity_requested", "opportunity_requested", "opportunity_requested", "opportunity_request_status", "opportunity_request_status", "opportunity_request_status",
      "opportunity_request_status", "opportunity_requests_paused", "opportunity_requests_unpaused", "opportunity_requested", "opportunity_requests_paused",
    ]);
  } finally { await proxy.dispose(); }
});
