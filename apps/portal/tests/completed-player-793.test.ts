import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { CompletedCv } from "../src/components/completed-files";
import { CompletedOpportunitiesView } from "../src/components/completed-opportunities";
import { LiveSelfService } from "../src/components/live-self-service";
import { CompletedVideo } from "../src/components/player-video-board";
import { PaidHomeView } from "../src/components/paid-home";
import { PlayerMarketView } from "../src/components/player-market";
import type { Mail } from "../src/lib/approval-notice";
import { MIGRATED_LOCKS } from "../src/lib/migrated-access";
import { playerNav } from "../src/lib/player-stage";
import { rolePreview } from "../src/lib/role-preview";
import type { PreviewRole } from "../src/lib/role-preview";
import { accountCompleted, readOnlyAccount } from "../src/server/migrated-access";
import { playerMarket } from "../src/server/market";
import { matchOpportunity } from "../src/server/opportunity-matches";
import { REQUEST_COMPLETED_REFUSAL } from "../src/lib/opportunities";
import { changeRequestStatus, completedOpportunities, fitContext, playerRequestRoute, requestLock, requestOpportunity } from "../src/server/opportunity-requests";
import { alertNewOpportunity, markClubResponded, runOpportunityJobs } from "../src/server/opportunity-responses";
import { paidHome } from "../src/server/paid-home";
import type { FlowDeps } from "../src/server/payment-flow";
import { recordPortalPresentations } from "../src/server/opportunity-record";
import { runOnboardByJobs } from "../src/server/payment-flow-jobs";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { runPlayerWorkflow } from "../src/server/player-workflow";
import { seedTestPriceList } from "./onboarding-fixtures";
import { openPortalDb } from "./portal-db";

/*
 * Issue #793 (epic #787): a player marked completed keeps a read-only portal however they were onboarded. Here: the locked roles preview and what leaves the server, the request
 * lock, the alerts and reminders, the past requests, Home and Market, and the renewal. The write routes are in read-only-guard.test.ts.
 */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-12-26T10:00:00Z"), HOUR = 3_600_000, DAY = 24 * HOUR, ZONE = "Europe/London", ORIGIN = "http://localhost:3000";
const ADMIN = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
const SECRETS = ["Allsvenskan", "9,999", "Free housing", "Two caps", "secret-role"];
const quietly = async <T>(work: () => Promise<T>) => { const { error, log } = console; console.error = console.log = () => undefined; try { return await work(); } finally { Object.assign(console, { error, log }); } };

/** A new-flow winger (semi pro, Brazil passport), live unless `live: false`, whose contact has the given status. */
async function winger(status: "active" | "paused" | "completed", { live = true } = {}) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [], state = "funds_received", id = `seed-pay-${state}`, contactId = seedContactId(state), submission = seedSubmissionId(state);
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,'admin','active',1)").bind(ADMIN.id, "Lore", "lore@example.test").run();
  await run(seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2027-01-27" }));
  await database.prepare("UPDATE payment_plans SET playing_level = 'Semi Pro', offer_zone = ?, profile_json = ? WHERE submission_id = ?")
    .bind(ZONE, JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: ["RW", "LW"] }), submission).run();
  if (live) await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?1, ?2) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at").bind(submission, "2026-11-01T00:00:00Z").run();
  await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES (?1,'Wim','Winger','wim@example.test',?2,'portal','t','t') ON CONFLICT(contact_id) DO UPDATE SET status = excluded.status")
    .bind(contactId, status).run();
  let clock = NOW;
  const flow: FlowDeps = { database, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: ZONE, now: () => clock };
  /** One open role that fits, added `days` ago, with every fact the preview must not show. */
  const role = (roleId: string, { country = "SE", level = "Semi Pro", position = "RW", passport = "any", days = 1, open = true, archived = false } = {}) => database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind,
    opportunity_on, passport, created_at, updated_at, division, positions_json, status, archived_at, salary, perks, requirements) VALUES (?,?,?,?,'trial','2026-12-20',?,?,?,'Allsvenskan',?,?,?,'€9,999 / month','Free housing','Two caps')`)
    .bind(roleId, country, level, position, passport, new Date(NOW - days * DAY).toISOString(), "t", JSON.stringify([position]), open ? "open" : "closed", archived ? "t" : null).run();
  /** `count` more roles, each a copy of one, as `<id>-1` and on. */
  const copies = async (roleId: string, count: number) => {
    const columns = (await database.prepare("SELECT name FROM pragma_table_info('opportunities')").all<{ name: string }>()).results.map(row => row.name);
    await database.prepare(`INSERT INTO opportunities(${columns.join(",")}) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
      SELECT ${columns.map(name => (name === "id" ? "o.id || '-' || n.i" : `o.${name}`)).join(",")} FROM opportunities o, n WHERE o.id = ?`).bind(roleId).run();
  };
  const setStatus = (value: string) => database.prepare("UPDATE player_contacts SET status = ? WHERE contact_id = ?").bind(value, contactId).run();
  const context = () => fitContext(database, id, { positions: [], passports: [] }, ZONE, NOW);
  const notices = async () => (await database.prepare("SELECT title FROM notifications WHERE account_id = ? ORDER BY created_at, rowid").bind(id).all<{ title: string }>()).results.map(row => row.title);
  const ask = async (opportunityId: string) => {
    const request = new Request(`${ORIGIN}/api/player/opportunities/requests`, { method: "POST", headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ opportunityId, confirmed: true }) });
    const response = await playerRequestRoute(request, { database, zone: ZONE, now: () => NOW }, { id, role: "player", status: "active" }, async () => live, context);
    return { status: response.status, body: await response.json() as { error?: string } };
  };
  return { ...opened, id, contactId, flow, sent, role, copies, setStatus, context, notices, ask, setClock: (ms: number) => { clock = ms; },
    preview: async () => completedOpportunities(database, id, (await context()).player, NOW),
    home: () => paidHome({ database, zone: ZONE, now: () => NOW }, { id, name: "Wim Winger" }, { positions: [], passports: [] }, undefined) };
}

test("preview words: the count line names the player's position, one role is singular, no role has no line", () => {
  const roles = (count: number): PreviewRole[] => Array.from({ length: count }, () => ({ country: "SE", levelTier: "Semi Pro", positions: ["RW"], passport: "any" }));
  const player = { positions: ["RW"], passport: "Non-EU", tier: "Semi Pro" } as const;
  assert.equal(rolePreview(roles(8), player).line, "8 new roles for wingers");
  assert.equal(rolePreview(roles(1), player).line, "1 new role for wingers");
  assert.deepEqual(rolePreview([], player), { line: null, roles: [] });
  assert.equal(rolePreview(roles(2), { ...player, positions: ["LW", "Right Winger", "ST"] }).line, "2 new roles for wingers and strikers");
  assert.deepEqual(rolePreview(roles(8), { ...player, positions: [] }), { line: null, roles: [] });
  assert.deepEqual(rolePreview(roles(8), { ...player, tier: null }), { line: null, roles: [] }, "no level: nothing matches, as on the live page");
});

for (const live of [true, false]) {
  test(`preview, ${live ? "live" : "never live"}: open roles of the last 30 days by position, level and passport, as country and level only`, async () => {
    const s = await winger("completed", { live });
    try {
      await s.role("secret-role-1", { days: 1 });
      await s.role("secret-role-2", { country: "FI", level: "Entry Semi Pro", position: "LW", passport: "non_eu", days: 29 });
      for (const [index, other] of [{ days: 31 }, { level: "Entry Pro" }, { position: "GK" }, { passport: "eu" }, { open: false }, { archived: true }].entries()) await s.role(`secret-role-no-${index}`, other);
      const data = await s.preview();
      assert.deepEqual(data, { line: "2 new roles for wingers", roles: ["Sweden, semi pro", "Finland, entry semi pro"], requests: [] });
      const markup = renderToStaticMarkup(createElement(CompletedOpportunitiesView, { data }));
      for (const secret of SECRETS) assert.ok(!markup.includes(secret) && !JSON.stringify(data).includes(secret), secret);
      assert.ok(markup.includes("Sweden, semi pro") && markup.includes(MIGRATED_LOCKS.membership_completed.message));
      assert.ok(!/<button|<form|<input/.test(markup), "nothing to request or answer");
    } finally { await s.proxy.dispose(); }
  });
}

test("a completed player with a payment plan cannot request a role or be matched to one; renewed, they can request it", async () => {
  const s = await winger("active");
  try {
    await s.role("se");
    assert.equal(await accountCompleted(s.database, s.id), false);
    const move = (action: "complete" | "renew") => quietly(() => runPlayerWorkflow(s.database, { id: ADMIN.id }, s.contactId, action));
    await move("complete");
    assert.equal(await accountCompleted(s.database, s.id), true, "the admin's Complete action");
    const refused = await s.ask("se");
    assert.equal(refused.status, 409);
    assert.ok(refused.body.error?.includes(MIGRATED_LOCKS.membership_completed.message));
    const matched = await matchOpportunity({ database: s.database, zone: ZONE, now: () => NOW }, ADMIN, s.contactId, { opportunityId: "se" });
    assert.ok(!matched.ok && matched.status === 409);
    assert.equal(await s.database.prepare("SELECT count(*) AS n FROM opportunity_requests").first<number>("n"), 0);

    await move("renew");
    assert.equal(await readOnlyAccount(s.database, s.id), null);
    assert.deepEqual(await requestLock({ database: s.database, zone: ZONE, now: () => NOW }, s.id), { locked: false });
    assert.equal((await s.ask("se")).status, 200);
  } finally { await s.proxy.dispose(); }
});

test("a paused player who was onboarded in the portal keeps what they have: no read-only, no lock, the live Home", async () => {
  const s = await winger("paused");
  try {
    await s.role("se");
    assert.equal(await readOnlyAccount(s.database, s.id), null);
    assert.deepEqual(await requestLock({ database: s.database, zone: ZONE, now: () => NOW }, s.id), { locked: false });
    assert.equal((await s.home()).opportunities, 1);
  } finally { await s.proxy.dispose(); }
});

test("a new role alerts an active player and not a completed one: no bell, no email, no claim", async () => {
  const s = await winger("completed");
  try {
    await s.role("se");
    assert.deepEqual(await alertNewOpportunity(s.flow, "se"), { alerts: 0, alertEmails: 0 });
    assert.deepEqual([await s.notices(), s.sent.length], [[], 0]);
    await s.setStatus("active");
    assert.deepEqual(await quietly(() => alertNewOpportunity(s.flow, "se")), { alerts: 1, alertEmails: 1 });
  } finally { await s.proxy.dispose(); }
});

test("open requests: read only in the history with no reminder and no ask to answer; staff can still mark, expire and close them", async () => {
  const s = await winger("active");
  try {
    await s.role("se");
    const made = await requestOpportunity({ database: s.database, zone: ZONE, now: () => NOW }, s.id, await s.context(), { opportunityId: "se", confirmed: true });
    assert.ok(made.ok);
    await s.setStatus("completed");
    // Issue #862: a completed player's request is not sent to a club; it is sent while they are active, and they complete after.
    const send = () => quietly(() => changeRequestStatus({ database: s.database, now: () => NOW }, ADMIN, made.id, "sent_to_club"));
    assert.deepEqual(await send(), { ok: false, status: 409, error: REQUEST_COMPLETED_REFUSAL });
    assert.equal((await s.database.prepare("SELECT status FROM opportunity_requests WHERE id = ?").bind(made.id).first<{ status: string }>())!.status, "requested");
    await s.setStatus("active");
    assert.ok((await send()).ok);
    await s.setStatus("completed");
    const before = await s.notices();
    assert.ok((await quietly(() => markClubResponded(s.flow, ADMIN, made.id))).ok, "staff mark the club's response");
    s.setClock(NOW + 43 * HOUR);
    assert.deepEqual(await quietly(() => runOpportunityJobs(s.flow)), { responseReminders: 0, responseExpiries: 0 });
    assert.deepEqual((await s.notices()).filter(title => !before.includes(title) && !title.startsWith("Your status changed")), [], "no ask, no reminder");
    assert.equal(s.sent.length, 0);

    const { requests } = await s.preview();
    assert.deepEqual(requests.map(({ title, statusLabel }) => [title, statusLabel]), [["Sweden", "Club responded"]], "no record of what was shown: the country only");
    const markup = renderToStaticMarkup(createElement(CompletedOpportunitiesView, { data: await s.preview() }));
    assert.ok(markup.includes("Club responded") && !/<button|Interested|9,999/.test(markup));

    s.setClock(NOW + 49 * HOUR);
    assert.deepEqual(await quietly(() => runOpportunityJobs(s.flow)), { responseReminders: 0, responseExpiries: 1 }, "staff still see No response");
    assert.ok((await quietly(() => changeRequestStatus({ database: s.database, now: () => NOW + 50 * HOUR }, ADMIN, made.id, "closed"))).ok);
  } finally { await s.proxy.dispose(); }
});

test("a match the player never answered does not ask for an answer once they are completed", async () => {
  const s = await winger("active");
  try {
    await s.role("se");
    assert.ok((await quietly(() => matchOpportunity({ database: s.database, zone: ZONE, now: () => NOW }, ADMIN, s.contactId, { opportunityId: "se" }))).ok);
    await s.setStatus("completed");
    assert.deepEqual((await s.preview()).requests.map(request => [request.matched, request.statusLabel]), [[true, "Sent to club"]]);
  } finally { await s.proxy.dispose(); }
});

test("Home and Market: a completed player keeps the timeline and the feedback's words, with no opportunities tile, markets or upload; never live still gets Home", async () => {
  const s = await winger("completed"), never = await winger("completed", { live: false });
  try {
    await s.role("se");
    await s.database.batch([
      s.database.prepare("INSERT INTO player_markets(id, account_id, country, level_tier, sort, active, created_by, created_at, updated_by, updated_at) VALUES ('m1',?,'NO','Semi Pro',1,1,?,'t',?,'t')").bind(s.id, ADMIN.id, ADMIN.id),
      s.database.prepare("INSERT INTO club_feedback(id, account_id, body, kind, action, created_by, created_at) VALUES ('f1',?,'Show more one on ones','video','upload_extra_clips',?,'2026-12-01T00:00:00Z')").bind(s.id, ADMIN.id),
    ]);
    const market = await playerMarket(s.database, s.id, ZONE), markup = renderToStaticMarkup(createElement(PlayerMarketView, { market }));
    assert.ok(markup.includes("Profile live") && markup.includes("Show more one on ones"));
    assert.ok(!/Norway|Markets we are working|Upload extra clips|href=/.test(markup + JSON.stringify(market)));
    for (const player of [s, never]) {
      const home = await player.home();
      assert.equal(home.opportunities, null);
      assert.equal(home.oneThing?.title, MIGRATED_LOCKS.membership_completed.message);
      assert.ok(!/New opportunities|Upload extra clips/.test(renderToStaticMarkup(createElement(PaidHomeView, { home }))));
    }
    assert.ok((await s.home()).status);
    assert.equal((await never.home()).status, null, "no status for a profile that never went live");
    await s.setStatus("active");
    const active = await playerMarket(s.database, s.id, ZONE);
    assert.deepEqual([active.past, active.markets.length, !!active.feedback[0].action, (await s.home()).opportunities], [undefined, 1, true, 1], "active: as before");
  } finally { await s.proxy.dispose(); await never.proxy.dispose(); }
});

test("tabs: a completed player has Opportunities live or not, and Market only once live", () => {
  const tabs = (live: boolean, completed: boolean) => playerNav(live, { unread: 0 }, completed).flatMap(group => group.items.map(item => item.label));
  assert.deepEqual(tabs(true, true), ["Market", "Opportunities", "Messages", "Me"]);
  assert.deepEqual(tabs(false, true), ["Opportunities", "Messages", "Me"]);
  assert.deepEqual(tabs(false, false), ["Messages", "Me"]);
});

test("onboarding: a completed player who never went live gets no onboarding reminder and no overdue lock; both come back with the renewal", () => quietly(async () => {
  const world = await winger("completed", { live: false });
  try {
    for (const day of ["2027-01-20T10:00:00Z", "2027-01-28T10:00:00Z"]) {
      world.setClock(Date.parse(day));
      assert.deepEqual(await runOnboardByJobs(world.flow), { onboardReminders: 0, onboardLocks: 0, onboardLifts: 0 });
    }
    assert.deepEqual([await world.notices(), world.sent], [[], []]);
    await world.setStatus("active");
    world.setClock(Date.parse("2027-01-20T10:00:00Z"));
    assert.equal((await runOnboardByJobs(world.flow)).onboardReminders, 1);
    world.setClock(Date.parse("2027-01-28T10:00:00Z"));
    assert.equal((await runOnboardByJobs(world.flow)).onboardLocks, 1);
  } finally { await world.proxy.dispose(); }
}));

test("the rule reads the account's current contact, as the profile and footage do: never an older registration's", async () => {
  const s = await winger("completed");
  try {
    const deps = { database: s.database, zone: ZONE, now: () => NOW }, submission = seedSubmissionId("funds_received");
    // A newer registration that has no contact yet: the login's link is the current contact, the seeded registration's an old one.
    const columns = (await s.database.prepare("SELECT name FROM pragma_table_info('onboarding_submissions')").all<{ name: string }>()).results.map(row => row.name);
    const changed: Record<string, string> = { id: "'newer'", ghl_contact_id: "NULL", flow_version: "1", status: "'pending_review'", submitted_at: "'2026-12-27T00:00:00Z'" };
    await s.database.batch([
      s.database.prepare(`INSERT INTO onboarding_submissions(${columns.join(",")}) SELECT ${columns.map(name => changed[name] ?? name).join(",")} FROM onboarding_submissions WHERE id = ?`).bind(submission),
      s.database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES ('current','Wim','Winger','wim@example.test','active','portal','t','t')"),
      s.database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES (?1,'current','admin-1') ON CONFLICT(account_id) DO UPDATE SET contact_id = 'current'").bind(s.id),
    ]);
    const now = async () => { const lock = await requestLock(deps, s.id); return [await accountCompleted(s.database, s.id), await readOnlyAccount(s.database, s.id), lock.locked && lock.reasons.some(item => item.reason === "membership_completed")]; };
    assert.deepEqual(await now(), [false, null, false], "an old Completed contact does not lock an active player");
    await s.setStatus("active");
    await s.database.prepare("UPDATE player_contacts SET status = 'completed' WHERE contact_id = 'current'").run();
    assert.deepEqual(await now(), [true, "completed", true], "the current contact decides");
  } finally { await s.proxy.dispose(); }
});

test("the preview matches every new role: 500 newer ones that do not fit hide none that do", async () => {
  const s = await winger("completed");
  try {
    for (let index = 0; index < 8; index++) await s.role(`fit-${index}`, { days: 5 });
    await s.role("keeper", { position: "GK", days: 1 });
    await s.copies("keeper", 500);
    const { line, roles } = await s.preview();
    assert.deepEqual([line, roles.length], ["8 new roles for wingers", 8]);
  } finally { await s.proxy.dispose(); }
});

test("a past request reads as the role was when the player was shown it: a later edit by staff never reaches a completed player", async () => {
  const s = await winger("active");
  try {
    await s.role("se");
    await recordPortalPresentations(s.database, s.id, [{ id: "se", shown: "Sweden · Superettan: RW · Trial · January" }], new Date(NOW).toISOString());
    assert.equal((await s.ask("se")).status, 200);
    await s.setStatus("completed");
    await s.database.prepare("UPDATE opportunities SET division = 'Allsvenskan', timing = 'Next week', position = 'LW', positions_json = '[\"LW\"]' WHERE id = 'se'").run();
    const { requests } = await s.preview();
    assert.deepEqual(requests.map(({ title, detail }) => [title, detail]), [["Sweden · Superettan", "RW · Trial · January"]]);
  } finally { await s.proxy.dispose(); }
});

test("expired requests of completed players leave the reminder job, so 500 of them never keep an active player's reminder out", async () => {
  const s = await winger("active");
  try {
    await s.role("se");
    assert.equal((await s.ask("se")).status, 200);
    await s.database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('done','Done','done@example.test','player','active',1)").run();
    await s.copies("se", 500);
    const old = new Date(NOW - 10 * DAY).toISOString(), due = new Date(NOW + HOUR).toISOString();
    await s.database.batch([
      s.database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES ('done','D','One','done@example.test','completed','portal','t','t')"),
      s.database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES ('done','done','admin-1')"),
      s.database.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 500)
        INSERT INTO opportunity_requests(rowid, id, opportunity_id, account_id, status, created_at, status_at) SELECT -n.i, 'old-' || n.i, 'se-' || n.i, 'done', 'sent_to_club', ?1, ?1 FROM n`).bind(old),
      s.database.prepare("INSERT INTO opportunity_responses(request_id, responded_at, responded_by, deadline_at, expired_at) SELECT id, ?1, 'admin-1', ?1, ?1 FROM opportunity_requests WHERE account_id = 'done' ORDER BY rowid").bind(old),
      s.database.prepare("UPDATE opportunity_requests SET status = 'sent_to_club' WHERE account_id = ?").bind(s.id),
      s.database.prepare("INSERT INTO opportunity_responses(request_id, responded_at, responded_by, deadline_at) SELECT id, ?1, 'admin-1', ?2 FROM opportunity_requests WHERE account_id = ?3").bind(old, due, s.id),
    ]);
    assert.equal((await quietly(() => runOpportunityJobs(s.flow))).responseReminders, 1);
  } finally { await s.proxy.dispose(); }
});

test("own files: a completed player opens a CV and a video that still waited for their review, with no form and nothing to answer", () => {
  const show = (node: React.ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, node));
  const cv = show(createElement(CompletedCv, { cv: { status: "ready_for_player", hasFile: true }, oldLink: "" }));
  assert.ok(cv.includes("/api/player/cv/file\"") && cv.includes("/api/player/cv/file?download=1") && !/<button|<form/.test(cv));
  assert.ok(show(createElement(CompletedCv, { cv: null, oldLink: "https://files.example.test/cv.pdf" })).includes("files.example.test"));
  assert.ok(show(createElement(CompletedCv, { cv: null, oldLink: "" })).includes("There is no CV"));
  const video = show(createElement(CompletedVideo, { oldLink: "", video: { status: "player_review", onScreenLabel: "", labelSuggestion: null, clipNote: null, missingFilesNote: null, revisionsLeft: 2, photos: [], clips: [],
    finalUrl: "https://www.youtube.com/watch?v=abcdefghijk", deliverables: [], revisions: [] } }));
  assert.ok(video.includes("abcdefghijk") && !/Approve|Ask for|<form|<textarea/.test(video));
  const me = show(createElement(LiveSelfService, { actions: { cvUpdate: null, newFootage: null, readOnly: "Read only." } as never, files: { cv: true, video: true } }));
  assert.ok(me.includes("/player/home?step=cv") && me.includes("/player/home?step=video"));
});
