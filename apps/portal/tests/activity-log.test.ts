import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { activityTime, actorLabel, filterQuery, planKindType, readFilters } from "../src/lib/activity-log";
import { activityFrom, toPlayerView } from "../src/lib/player-detail";
import type { ActivityInput, PlayerDetail } from "../src/lib/player-detail";
import { activityPage, activityRoute, actorOptions, playerActivity } from "../src/server/activity-log";
import { resetFieldCache } from "../src/server/ghl";
import { getPlayerDetail } from "../src/server/player-detail";
import { openPortalDb } from "./portal-db";

/*
 * Issue #275: one timestamped activity log per player, and the admin-only log of all players. A local simulated D1 (nothing leaves the process); GHL mocked through
 * `fetchImpl`, read only. The people and events are invented.
 */

test("time: DD/MM/YYYY HH:mm in the business time zone; an unreadable moment is empty", () => {
  assert.equal(activityTime("2026-11-18T12:05:00.000Z"), "18/11/2026 20:05", "Asia/Manila by default (UTC+8)");
  assert.equal(activityTime("2026-11-18T23:30:00.000Z", "Asia/Manila"), "19/11/2026 07:30", "the date is the business zone's, not UTC's");
  assert.equal(activityTime("2026-07-01T00:00:00.000Z", "Europe/London"), "01/07/2026 01:00", "summer time applies");
  assert.equal(activityTime("2026-11-18T16:00:00.000Z"), "19/11/2026 00:00", "midnight reads 00, never 24");
  assert.equal(activityTime("not a date"), "");
});

test("types: new-flow event kinds land in a filter type by their words; actors read as a name, Player or System", () => {
  assert.deepEqual(["funds_received", "proof_uploaded", "instalment_due_set", "vat_decided", "video_approved", "market_added", "club_feedback_added", "whatsapp_requested", "welcome_failed", "login_link_sent", "task_completed", "setup_saved", "billing_details_saved"].map(planKindType),
    ["payment", "payment", "payment", "payment", "video", "opportunities", "opportunities", "contact", "contact", "account", "status", "status", "payment"]);
  assert.equal(actorLabel({ actorId: "a", actorName: "Kim Admin", actorRole: "admin" }), "Kim Admin");
  assert.equal(actorLabel({ actorId: "p", actorName: "Ana Silva", actorRole: "player" }), "Player", "never the player's name as the actor");
  // Issue #605: a guardian acting for their child is named, with the role: "<Parent Name> (Guardian)".
  assert.equal(actorLabel({ actorId: "g", actorName: "Pat Parent", actorRole: "parent" }), "Pat Parent (Guardian)");
  assert.equal(actorLabel({ actorId: "g", actorName: " ", actorRole: "parent" }), "Parent (Guardian)");
  assert.equal(actorLabel({ actorId: null, actorName: null, actorRole: null }), "System");
  assert.equal(actorLabel({ actorId: "gone", actorName: null, actorRole: null }), "System", "an account that no longer exists");
});

test("filters: unknown values are dropped, the page is at least 1, the size one of 25, 50, 100; the query string round-trips", () => {
  assert.deepEqual(readFilters(new URLSearchParams("type=nope&page=-3&size=7&player=bad id!&from=2026-13&actor=x y")), { page: 1, size: 25 });
  const filters = readFilters(new URLSearchParams("type=cv&page=2&size=50&player=c1&from=2026-11-01&to=2026-11-30&actor=admin-1&q=Ana"));
  assert.deepEqual(filters, { type: "cv", contactId: "c1", q: "Ana", actor: "admin-1", from: "2026-11-01", to: "2026-11-30", page: 2, size: 50 });
  assert.deepEqual(readFilters(new URLSearchParams(filterQuery(filters).slice(1))), filters);
  assert.equal(filterQuery({ page: 1, size: 25 }), "", "defaults leave no query string");
});

const BASE = "https://services.leadconnectorhq.com";
function mockGhl(contacts: Record<string, Record<string, unknown>>) {
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") !== "GET") throw new Error("no GHL write");
    const path = String(input).replace(BASE, "");
    if (path.startsWith("/locations/")) return Response.json({ customFields: [] });
    const contact = contacts[decodeURIComponent(path.replace("/contacts/", ""))];
    return contact ? Response.json({ contact }) : new Response("missing", { status: 404 });
  }) as unknown as typeof fetch;
  return { token: "t", locationId: "l", contactType: "customer", fetchImpl };
}

/** Ana (contact c1, player account acc-1) with one event in every source, half an hour apart; Ben (c2) with one plan event that Ana's log must never show. */
async function seeded() {
  const opened = await openPortalDb(), { database } = opened;
  const run = (sql: string, ...binds: unknown[]) => database.prepare(sql).bind(...binds).run();
  for (const [id, name, role] of [["admin-1", "Kim Admin", "admin"], ["closer-1", "Jaden L.", "closer"], ["staff-1", "Sam Staff", "staff"], ["acc-1", "Ana Silva", "player"], ["acc-2", "Ben Ode", "player"]])
    await run("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES (?,?,?,?,'active',1,0)", id, name, `${id}@example.test`, role);
  await run("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES ('c1','Ana','Silva','ana@example.test','active','admin-1','t','t')");
  await run("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('acc-1','c1','admin-1'), ('acc-2','c2','admin-1')");
  const submit = (id: string, contact: string, account: string, email: string, at: string) => run(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_user_id,submitted_by_email,player_account_id)
    VALUES (?,?,?,?,?,?,'{}','[]','approved','closer-1','jaden@example.test',?)`, id, at, at, at, email, contact, account);
  await submit("s1", "c1", "acc-1", "ana@example.test", "2026-11-18T10:00:00.000Z");
  await submit("s2", "c2", "acc-2", "ben@example.test", "2026-11-18T09:00:00.000Z");
  const plan = (id: string, submission: string, at: string, kind: string, actor: string | null, detail = "{}") => run("INSERT INTO plan_events(id,submission_id,at,kind,actor_user_id,detail_json) VALUES (?,?,?,?,?,?)", id, submission, at, kind, actor, detail);
  await plan("p1", "s1", "2026-11-18T10:30:00.000Z", "setup_saved", "closer-1");
  await plan("p2", "s1", "2026-11-18T11:00:00.000Z", "funds_received", "admin-1");
  await plan("p3", "s1", "2026-11-18T14:00:00.000Z", "player_stage_set", "admin-1", JSON.stringify({ from: 1, to: 2 }));
  await plan("p4", "s1", "2026-11-18T14:30:00.000Z", "opportunity_requested", "acc-1");
  await plan("ben", "s2", "2026-11-18T09:30:00.000Z", "funds_received", null);
  await run("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) VALUES ('c1','acc-1','not_started','own_check',NULL,'2026-11-18T12:00:00.000Z')");
  await run("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) VALUES ('c1','admin-1','for_review','approved','Private note','2026-11-18T12:30:00.000Z')");
  await run("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,created_at,updated_at) VALUES ('v1','c1','Ana Silva','ready_for_editing','t','t')");
  await run("INSERT INTO player_video_events(id,video_id,actor_id,from_status,to_status,note,created_at) VALUES ('ve1','v1','acc-1',NULL,'uploaded',NULL,'2026-11-18T13:00:00.000Z')");
  await run("INSERT INTO player_video_events(id,video_id,actor_id,from_status,to_status,note,created_at,event_kind) VALUES ('ve2','v1','admin-1','ready_for_editing','ready_for_editing',NULL,'2026-11-18T13:30:00.000Z','assigned')");
  await run("INSERT INTO player_stage_history(id,account_id,stage,set_at,set_by) VALUES ('h1','acc-1',2,'2026-11-18T14:00:00.000Z','admin-1')");
  await run(`INSERT INTO opportunities(id,country,level_tier,position,kind,opportunity_on,passport,created_at,updated_at) VALUES ('o1','SE','Semi Pro','ST','trial','2026-12-01','any','t','t')`);
  await run("INSERT INTO opportunity_requests(id,opportunity_id,account_id,status,created_at,status_at,status_by) VALUES ('r1','o1','acc-1','sent_to_club','2026-11-18T14:30:00.000Z','2026-11-18T15:00:00.000Z','admin-1')");
  await run("INSERT INTO contact_log(id,submission_id,player_account_id,kind,target,body,actor_user_id,at) VALUES ('k1','s1','acc-1','whatsapp_tap','closer',NULL,NULL,'2026-11-18T15:30:00.000Z')");
  await run("INSERT INTO contact_log(id,submission_id,player_account_id,kind,target,body,actor_user_id,at) VALUES ('k2','s1',NULL,'staff_note',NULL,'Called the parent at home','admin-1','2026-11-18T16:00:00.000Z')");
  // An audit row with SQLite's own CURRENT_TIMESTAMP format sorts with the ISO ones.
  await run("INSERT INTO audit_events(id,actor_user_id,action,affected_user_id,metadata_json,created_at) VALUES ('e1','admin-1','player.edited','admin-1',?,'2026-11-18 16:30:00')", JSON.stringify({ contactId: "c1", fields: ["Phone"] }));
  return { ...opened, database };
}

const ANA_NEW = [
  ["Staff note added", "Kim Admin", "/approvals/s1", "19/11/2026 00:00"],
  ["WhatsApp opened to the closer", "Player", "/approvals/s1", "18/11/2026 23:30"],
  ["Opportunity request: Sent to club (ST, SE)", "Kim Admin", "/players/c1", "18/11/2026 23:00"],
  ["Opportunity requested (ST, SE)", "Player", "/players/c1", "18/11/2026 22:30"],
  ["Stage set: Actively being presented", "Kim Admin", "/players/c1", "18/11/2026 22:00"],
  ["Video editor assigned", "Kim Admin", "/video", "18/11/2026 21:30"],
  ["Highlight footage sent", "Player", "/video", "18/11/2026 21:00"],
  ["CV moved to Approved", "Kim Admin", "/cv-review/c1", "18/11/2026 20:30"],
  ["CV uploaded", "Player", "/cv-review/c1", "18/11/2026 20:00"],
  ["Funds received", "Kim Admin", "/approvals/s1", "18/11/2026 19:00"],
  ["Setup saved", "Jaden L.", "/approvals/s1", "18/11/2026 18:30"],
];

test("player log: every new source appears once, newest first, with the business-zone time, the actor and the related page; never another player's, never a note's text", async () => {
  const { proxy, database } = await seeded();
  try {
    const entries = await playerActivity(database, "c1", ["s1"]);
    assert.deepEqual(entries.map(entry => [entry.title, entry.actor, entry.href, activityTime(entry.at)]), ANA_NEW);
    assert.deepEqual(entries.map(entry => entry.type), ["contact", "contact", "opportunities", "opportunities", "status", "video", "video", "cv", "cv", "payment", "status"]);
    assert.ok(!entries.some(entry => entry.id === "plan-ben"), "Ben's event stays on Ben's log");
    assert.ok(!entries.some(entry => entry.id === "plan-p3" || entry.id === "plan-p4"), "a stage or a request is listed once, from its own table");
    assert.ok(!JSON.stringify(entries).includes("Called the parent") && !JSON.stringify(entries).includes("Private note"), "notes stay on their own pages");
    assert.deepEqual((await playerActivity(database, "c2")).map(entry => entry.title), ["Funds received"]);
    assert.deepEqual((await playerActivity(database, "c2")).map(entry => entry.actor), ["System"]);
  } finally { await proxy.dispose(); }
});

test("player page: the Activity tab merges the old and new sources in one newest-first list, each upload once; the player's own view gets none of the new ones", async () => {
  const { proxy, database } = await seeded();
  try {
    resetFieldCache();
    await database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at,ghl_contact_id) VALUES ('d1','s1','approved','pending_review',NULL,'admin-1','2026-11-18T10:15:00.000Z','c1')").run();
    const ghl = mockGhl({ c1: { id: "c1", type: "customer", contactName: "Ana Silva", email: "ana@example.test", customFields: [] } });
    const detail = await getPlayerDetail(ghl, database, "c1");
    assert.ok(detail);
    assert.deepEqual(detail.activity.map(event => event.title), ["Edited player details: Phone by Kim Admin", ...ANA_NEW.map(row => row[0]), "Registration approved", "Registration submitted by Jaden L."]);
    assert.equal(detail.activity.filter(event => event.title === "CV uploaded").length, 1, "the player's upload is not listed twice");
    assert.equal(detail.activity.find(event => event.title === "Registration approved")?.actor, "Kim Admin", "who decided");
    const times = detail.activity.map(event => Date.parse(event.at));
    assert.deepEqual(times, [...times].sort((a, b) => b - a), "newest first");
    assert.ok(detail.activity.every(event => event.type), "every event has a filter type");
    const input: ActivityInput = { submissions: [], decisions: [{ id: "d1", decision: "approved", decidedAt: "2026-11-18T10:15:00.000Z", actorName: "Kim Admin" }], links: [], payments: [], pauses: [] };
    assert.equal(activityFrom(input)[0].actor, "Kim Admin");
    const own = toPlayerView({ detail: { ...detail, player: { ...detail.player, cvUrl: "", videoUrl: "" } } as PlayerDetail, activityInput: input, staffName: null });
    assert.deepEqual(own.activity.map(event => [event.title, event.actor]), [["Registration approved", undefined]], "the player's view: no staff name and no new sources");
    const server = await readFile("src/server/player-detail.ts", "utf8");
    const ownPart = server.slice(server.indexOf("export async function getOwnPlayerDetail"), server.indexOf("export async function getOwnPlayerSteps"));
    assert.ok(!ownPart.includes("playerActivity"), "getOwnPlayerDetail never reads the staff log");
  } finally { await proxy.dispose(); }
});

test("/activity: every player, newest first, paged; filters by type, player, name, actor and business-zone dates", async () => {
  const { proxy, database } = await seeded();
  try {
    const all = await activityPage(database, { page: 1, size: 25 });
    // Ana: 11 new + the edit + her registration; Ben: the plan event + his registration. Pauses, decisions and links: none seeded.
    assert.equal(all.total, 15);
    assert.deepEqual([all.page, all.pages, all.size, all.entries.length], [1, 1, 25, 15]);
    assert.equal(all.entries[0].title, "Edited player details: Phone", "the audit row's own timestamp format sorts with the rest");
    assert.deepEqual(all.entries.slice(-3).map(entry => [entry.title, entry.playerName]), [["Registration submitted", "Ana Silva"], ["Funds received", "Ben Ode"], ["Registration submitted", "Ben Ode"]], "a player without a contact copy is named from the account");
    const ats = all.entries.map(entry => Date.parse(entry.at));
    assert.deepEqual(ats, [...ats].sort((a, b) => b - a));

    assert.deepEqual((await activityPage(database, { type: "cv", page: 1, size: 25 })).entries.map(entry => entry.title), ["CV moved to Approved", "CV uploaded"]);
    assert.deepEqual((await activityPage(database, { contactId: "c2", page: 1, size: 25 })).entries.map(entry => entry.id), ["plan-ben", "submitted-s2"]);
    assert.equal((await activityPage(database, { q: "ben", page: 1, size: 25 })).total, 2, "name search");
    assert.equal((await activityPage(database, { q: "%", page: 1, size: 25 })).total, 0, "a wildcard is a plain character");
    assert.equal((await activityPage(database, { q: "z".repeat(100), page: 1, size: 25 })).total, 0, "issue #637: a 100-character term is an empty page, not a D1 error (LIKE patterns over 50 bytes are refused)");
    assert.equal((await activityPage(database, { q: "BEN ODE", page: 1, size: 25 })).total, 2, "a full name, any case");
    assert.deepEqual((await activityPage(database, { actor: "player", page: 1, size: 25 })).entries.map(entry => entry.title), ["WhatsApp opened to the closer", "Opportunity requested (ST, SE)", "Highlight footage sent", "CV uploaded"]);
    assert.deepEqual((await activityPage(database, { actor: "system", page: 1, size: 25 })).entries.map(entry => entry.id), ["plan-ben"]);
    assert.equal((await activityPage(database, { actor: "closer-1", page: 1, size: 25 })).total, 3, "Jaden: setup saved and the two registrations");
    // 18 Nov 16:00 UTC is 19 Nov in Manila: the note and the edit are on the 19th there.
    assert.deepEqual((await activityPage(database, { from: "2026-11-19", page: 1, size: 25 })).entries.map(entry => entry.title), ["Edited player details: Phone", "Staff note added"]);
    assert.equal((await activityPage(database, { to: "2026-11-18", page: 1, size: 25 })).total, 13, "the end date is included, to midnight in the business zone");

    // Paging: 30 more events for Ben.
    for (let index = 0; index < 30; index++) await database.prepare("INSERT INTO plan_events(id,submission_id,at,kind,actor_user_id,detail_json) VALUES (?,?,?,?,NULL,'{}')").bind(`bulk-${String(index).padStart(2, "0")}`, "s2", `2026-11-17T${String(index % 24).padStart(2, "0")}:00:00.000Z`, "reminder_sent").run();
    const first = await activityPage(database, { page: 1, size: 25 }), second = await activityPage(database, { page: 2, size: 25 });
    assert.deepEqual([first.total, first.pages, first.entries.length, second.page, second.entries.length], [45, 2, 25, 2, 20]);
    assert.equal(new Set([...first.entries, ...second.entries].map(entry => entry.id)).size, 45, "no event on two pages");
    assert.equal((await activityPage(database, { page: 9, size: 25 })).page, 2, "a page past the end is the last page");
    assert.deepEqual((await actorOptions(database)).map(option => option.label), ["System", "Player", "Jaden L.", "Kim Admin", "Sam Staff"], "staff, closers and admins; no player accounts");
  } finally { await proxy.dispose(); }
});

test("/activity access: admins only; signed out is 401, every other role 403; the page sends anyone else to /forbidden", async () => {
  const { proxy, database } = await seeded();
  try {
    const request = () => new Request("http://localhost:3000/api/activity?type=cv");
    const admin = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
    assert.equal((await activityRoute(request(), { database }, null)).status, 401);
    for (const user of [{ ...admin, role: "closer" }, { ...admin, role: "staff" }, { ...admin, role: "player" }, { ...admin, role: "parent" }, { ...admin, mustChangePassword: true }]) {
      const response = await activityRoute(request(), { database }, user);
      assert.equal(response.status, 403, `${user.role}${user.mustChangePassword ? " (must change password)" : ""}`);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.ok(!(await response.text()).includes("CV"), "no data in a refusal");
    }
    const ok = await activityRoute(request(), { database }, admin);
    assert.equal(ok.status, 200);
    assert.deepEqual(((await ok.json()) as { entries: { title: string }[] }).entries.map(entry => entry.title), ["CV moved to Approved", "CV uploaded"]);
    const layout = await readFile("src/app/(app)/activity/layout.tsx", "utf8");
    assert.ok(layout.includes('await staffPage("activity.view");'));
    const page = await readFile("src/app/(app)/players/[id]/page.tsx", "utf8");
    assert.ok(page.includes('await staffPage("players.detail");'), "the player page refuses closers (issue #274: players.detail is admins and Recruitment or Creatives staff)");
    assert.ok(page.includes('full = can(user, "players.list")') && page.includes("if (!full) return"), "the per-player log (PlayerDetail) renders for admins only: staff see just their cards");
  } finally { await proxy.dispose(); }
});

test("merged sources: messages, announcements, fixed prices, privacy requests and the overdue request lock; never a message's text; a privacy event listed once", async () => {
  const { proxy, database } = await seeded();
  const run = (sql: string, ...binds: unknown[]) => database.prepare(sql).bind(...binds).run();
  try {
    await run("INSERT INTO message_threads(player_account_id,created_at,last_message_at) VALUES ('acc-1','2026-11-20T10:00:00.000Z','2026-11-20T10:30:00.000Z')");
    await run("INSERT INTO messages(id,player_account_id,sender_side,sender_account_id,sender_name,body,created_at) VALUES ('m1','acc-1','player','acc-1','Ana','Secret question about my trial','2026-11-20T10:00:00.000Z')");
    await run("INSERT INTO messages(id,player_account_id,sender_side,sender_account_id,sender_name,body,created_at) VALUES ('m2','acc-1','staff','staff-1','Sam Staff','Private reply','2026-11-20T10:30:00.000Z')");
    await run("INSERT INTO announcements(id,audience,audience_value,body,author_account_id,author_name,recipient_count,created_at) VALUES ('an1','live',NULL,'Hello all','admin-1','Kim Admin',2,'2026-11-20T11:00:00.000Z')");
    const row = await database.prepare("SELECT id, program FROM price_book_rows ORDER BY id LIMIT 1").first<{ id: string; program: string }>();
    assert.ok(row, "the price book seed has rows");
    await run("INSERT INTO price_book_fixed_log(id,at,actor_id,action,currency,row_id,detail_json) VALUES ('f1','2026-11-20T11:30:00.000Z','admin-1','fixed','GBP',?,'{}')", row.id);
    await run("INSERT INTO price_book_fixed_log(id,at,actor_id,action,currency,row_id,detail_json) VALUES ('f2','2026-11-20T12:00:00.000Z','admin-1','mode','GBP',NULL,?)", JSON.stringify({ from: "live", to: "fixed" }));
    await run("INSERT INTO deletion_requests(id,account_id,status,requested_at) VALUES ('d1','acc-1','open','2026-11-20T12:30:00.000Z')");
    await run("INSERT INTO deletion_request_events(id,request_id,at,kind,actor_account_id) VALUES ('de1','d1','2026-11-20T12:30:00.000Z','requested','acc-1')");
    await run("INSERT INTO plan_events(id,submission_id,at,kind,actor_user_id,detail_json) VALUES ('dup','s1','2026-11-20T12:30:00.000Z','privacy_deletion_requested','acc-1','{}')");
    await run("INSERT INTO plan_events(id,submission_id,at,kind,actor_user_id,detail_json) VALUES ('lock','s1','2026-11-20T13:00:00.000Z','opportunity_requests_locked',NULL,?)", JSON.stringify({ seq: 2 }));

    for (const [id, at, kind] of [["ob1", "2026-11-20T13:10:00.000Z", "onboard_reminder_sent"], ["ob2", "2026-11-20T13:20:00.000Z", "onboarding_lock_started"], ["ob3", "2026-11-20T13:30:00.000Z", "onboarding_lock_lifted"]])
      await run("INSERT INTO plan_events(id,submission_id,at,kind,actor_user_id,detail_json) VALUES (?,'s1',?,?,NULL,'{}')", id, at, kind);
    const onboarding = (await playerActivity(database, "c1", ["s1"])).slice(0, 3);
    assert.deepEqual(onboarding.map(entry => [entry.title, entry.tone, entry.type]), [
      ["Onboarding lock lifted", "success", "status"], ["Onboarding locked: onboard-by date passed", "warning", "status"], ["Onboarding reminder sent", "neutral", "contact"],
    ], "issue #276's onboard-by events come through the plan source");
    await run("DELETE FROM plan_events WHERE id IN ('ob1', 'ob2', 'ob3')");

    for (const [id, at, kind, detail] of [["pa1", "2026-11-20T13:10:00.000Z", "parent_linked", { status: "invited", entered: true }], ["pa2", "2026-11-20T13:20:00.000Z", "parent_unlinked", { parentAccountId: "par-1" }], ["pa3", "2026-11-20T13:30:00.000Z", "parent_flagged", { reason: "player_email" }]] as const)
      await run("INSERT INTO plan_events(id,submission_id,at,kind,actor_user_id,detail_json) VALUES (?,'s1',?,?,'admin-1',?)", id, at, kind, JSON.stringify(detail));
    const parents = (await playerActivity(database, "c1", ["s1"])).slice(0, 3);
    assert.deepEqual(parents.map(entry => [entry.title, entry.tone, entry.type, entry.actor]), [
      ["Parent not linked", "warning", "account", "Kim Admin"], ["Parent removed", "warning", "account", "Kim Admin"], ["Parent invited", "info", "account", "Kim Admin"],
    ], "issue #270's parent invite and removal come through the plan source with the staff member");
    await run("DELETE FROM plan_events WHERE id IN ('pa1', 'pa2', 'pa3')");

    const ana = (await playerActivity(database, "c1", ["s1"])).slice(0, 4);
    assert.deepEqual(ana.map(entry => [entry.title, entry.actor, entry.href, entry.type]), [
      ["Opportunity requests locked: instalment overdue", "System", "/approvals/s1", "opportunities"],
      ["Data deletion requested", "Player", "/privacy-requests", "account"],
      ["Message sent by staff", "Sam Staff", "/messages/acc-1", "contact"],
      ["Message sent by the player", "Player", "/messages/acc-1", "contact"],
    ], "the privacy request once (its plan_events copy is left out); announcements and prices are not one player's");

    const all = (await activityPage(database, { from: "2026-11-20", page: 1, size: 25 })).entries;
    assert.deepEqual(all.map(entry => [entry.title, entry.actor, entry.href]), [
      ["Opportunity requests locked: instalment overdue", "System", "/approvals/s1"],
      ["Data deletion requested", "Player", "/privacy-requests"],
      ["GBP prices switched to fixed", "Kim Admin", "/price-book"],
      [`Fixed GBP price set: ${row.program}`, "Kim Admin", "/price-book"],
      ["Announcement posted to live players (2)", "Kim Admin", "/messages"],
      ["Message sent by staff", "Sam Staff", "/messages/acc-1"],
      ["Message sent by the player", "Player", "/messages/acc-1"],
    ]);
    assert.deepEqual((await activityPage(database, { type: "payment", from: "2026-11-20", page: 1, size: 25 })).entries.map(entry => entry.id), ["price-f2", "price-f1"]);
    assert.ok(!JSON.stringify(all).includes("Secret question") && !JSON.stringify(all).includes("Private reply") && !JSON.stringify(all).includes("Hello all"), "message and announcement text stays in Messages");
  } finally { await proxy.dispose(); }
});

test("issue #163: a deleted CV and a withdrawn highlight submission show on /activity once; the player page lists them through activityFrom, not the sources", async () => {
  const { proxy, database } = await seeded();
  const run = (sql: string, ...binds: unknown[]) => database.prepare(sql).bind(...binds).run();
  try {
    await run("INSERT INTO player_asset_deletions(id,contact_id,actor_account_id,kind,from_status,snapshot,file_keys,created_at) VALUES ('w1','c1','acc-1','cv','own_check','{}','[]','2026-11-21T09:00:00.000Z')");
    await run("INSERT INTO player_asset_deletions(id,contact_id,actor_account_id,kind,from_status,snapshot,file_keys,created_at) VALUES ('w2','c1','acc-1','video','admin_review','{}','[]','2026-11-21T10:00:00.000Z')");
    const all = (await activityPage(database, { from: "2026-11-21", page: 1, size: 25 })).entries;
    assert.deepEqual(all.map(entry => [entry.title, entry.actor, entry.href, entry.type]), [
      ["Highlight submission withdrawn by the player", "Player", "/players/c1", "video"],
      ["Uploaded CV deleted by the player", "Player", "/players/c1", "cv"],
    ]);
    assert.ok(!(await playerActivity(database, "c1", ["s1"])).some(entry => entry.id.startsWith("withdrawn-")), "the player page reads withdrawals through activityFrom only");
  } finally { await proxy.dispose(); }
});
