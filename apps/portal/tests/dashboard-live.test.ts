import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaffDashboard } from "../src/components/staff-dashboard";
import { activityWindows, byPriority, changeOf, dashboardRedirect, dashboardSummary } from "../src/server/dashboard";
import type { AttentionData, CardData, DashboardSummary, DashboardViewer, Locked, Section } from "../src/server/dashboard";
import { isHeld } from "../src/server/held-players";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #381: the staff Dashboard loader against a seeded D1. Exact counts for every figure (with rows that must not count: other statuses, held players, archived partners,
 * closed responses, rows outside the window), the 30-day windows at their edges, the roles, one failed read at a time, and a fixed number of D1 calls.
 */
const ZONE = "Asia/Manila";
const NOW = Date.parse("2026-11-30T04:00:00.000Z"); // 12:00 on 30 November in Manila
const DAY = 86_400_000;
/** Noon in Manila, `days` before today. Day 0 is today; days 0 to 29 are the current window, 30 to 59 the previous one. */
const dayAgo = (days: number) => new Date(NOW - days * DAY).toISOString();
const OLD = dayAgo(100);

const viewer = (id: string, role: string, extra: Partial<DashboardViewer> = {}): DashboardViewer => ({ id, role, status: "active", hubs: [], ...extra });
const ADMIN = viewer("admin-1", "admin", { isPlayerApprover: true });
const PLAIN_ADMIN = viewer("admin-2", "admin");
const CREATIVE = viewer("staff-c", "staff", { hubs: ["creatives"] });
const RECRUITER = viewer("staff-r", "staff", { hubs: ["recruitment"] });
const EDITOR = viewer("editor-1", "staff", { hubs: ["highlight_editors"] });
const STAFF_FLAGGED = viewer("staff-f", "staff", { hubs: [] });

const LIVE = ["funds_received", "funds_received_split"] as const satisfies readonly SeedState[];
const HELD_STATE: SeedState = "proof_uploaded";
const HELD = seedContactId(HELD_STATE);
const account = (state: SeedState) => `seed-pay-${state}`;

type Db = D1Database;
const run = (database: Db, sql: string, ...binds: unknown[]) => database.prepare(sql).bind(...binds).run();
const quietly = async <T>(work: () => Promise<T>) => {
  const lines: string[] = [], error = console.error;
  console.error = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  try { return { value: await work(), lines }; } finally { console.error = error; }
};

async function accounts(database: Db, ids: readonly string[], role = "player") {
  for (const id of ids) await run(database, "INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,?,?,1)", id, `Name ${id}`, `${id}@example.test`, role, "active");
}

/** The seeded world. Counts that must come out are in the comments; everything else is a row that must not count. */
async function seed(database: Db) {
  await seedTestPriceList(database);
  const batch = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await batch(seedSettingsSql("2026-10-01T00:00:00Z"));
  for (const state of [...LIVE, HELD_STATE, "terms"] as SeedState[]) await batch(seedPlayerSql(state, { passwordHash: "hash", now: "2026-10-20T00:00:00Z", offerExpiresOn: "2026-10-27" }));
  // Issue #366: a player is held only until their work opens (Proof uploaded plus the invoice details), so the held seed has sent no invoice details yet.
  await run(database, "DELETE FROM invoice_details WHERE submission_id = ?", seedSubmissionId(HELD_STATE));
  for (const user of [ADMIN, PLAIN_ADMIN]) await accounts(database, [user.id], "admin");
  await accounts(database, [CREATIVE.id, RECRUITER.id, EDITOR.id, STAFF_FLAGGED.id, "editor-2"], "staff");
  await run(database, "UPDATE account SET is_funds_reviewer = 1 WHERE id IN (?, ?)", ADMIN.id, STAFF_FLAGGED.id);
  await accounts(database, Array.from({ length: 12 }, (_, index) => `p${index + 1}`));

  // Players card: the two live players are active, one paused contact (plus the seed's two onboarding contacts). Check-ins: the live players.
  for (const state of LIVE) {
    await run(database, "INSERT OR REPLACE INTO player_contacts (contact_id, first_name, last_name, email, status, added_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)",
      seedContactId(state), state, "Player", `${state}@example.test`, "active", ADMIN.id, OLD, OLD);
    await run(database, "INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at",
      seedSubmissionId(state), "2026-10-01T09:00:00Z");
  }
  await run(database, "INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, added_by, created_at, updated_at) VALUES ('c-paused','P','Q','pq@example.test','paused',?,?,?)", ADMIN.id, OLD, OLD);
  // Check-ins: funds_received missed its last two cycles (final notice due); funds_received_split answered.
  for (const [index, outcome] of (["missed", "missed"] as const).entries()) {
    await run(database, "INSERT INTO checkins (id, account_id, cycle_on, due_at, outcome) VALUES (?,?,?,?,?)", `k-a-${index}`, account("funds_received"), `2026-11-${10 + index * 14}`, `2026-11-${13 + index * 14}T00:00:00Z`, outcome);
  }
  await run(database, "INSERT INTO checkins (id, account_id, cycle_on, due_at, outcome, answered_at) VALUES ('k-b','seed-pay-funds_received_split','2026-11-20','2026-11-23T00:00:00Z','answered','2026-11-21T00:00:00Z')");

  // Assets. CVs to review: 3 (own_check, for_review, revision_requested); not approved, ready_for_player or a held player's.
  const cv = (contact: string, status: string) => run(database, "INSERT INTO player_cvs (contact_id, player_account_id, player_name, source, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?)", contact, "p1", "N", "own", status, OLD, OLD);
  await cv("c-1", "own_check"); await cv("c-2", "for_review"); await cv("c-3", "revision_requested"); await cv("c-4", "approved"); await cv("c-5", "ready_for_player"); await cv(HELD, "for_review");
  // Videos to review: 2. Broken: 1. My editing queue (editor-1): 4. One video per contact, so the held player's other contacts are held through their CV rows.
  const held = (index: number) => `${HELD}-v${index}`;
  for (const index of [1, 2, 3]) await run(database, "INSERT INTO player_cvs (contact_id, player_account_id, player_name, source, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?)", held(index), account(HELD_STATE), "N", "own", "approved", OLD, OLD);
  const video = (id: string, status: string, editor: string | null = null, contact = `c-${id}`) =>
    run(database, "INSERT INTO player_videos (id, ghl_contact_id, player_name, status, assigned_editor_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?)", id, contact, "N", status, editor, OLD, OLD);
  await video("v1", "admin_review"); await video("v2", "final_review"); await video("v3", "uploaded"); await video("v4", "admin_review", null, held(1));
  await video("v5", "files_missing"); await video("v6", "files_missing", null, held(2));
  await video("v7", "editing", EDITOR.id); await video("v8", "ready_for_editing", EDITOR.id); await video("v9", "revision", EDITOR.id);
  await video("v10", "done", EDITOR.id); await video("v11", "editing", "editor-2"); await video("v12", "editing", EDITOR.id, held(3));
  // Extra clips to review: 2.
  const clip = (id: string, contact: string, status: string) => run(database, "INSERT INTO player_extra_clips (id, account_id, contact_id, url, status, created_at) VALUES (?,?,?,?,?,?)", id, "p1", contact, "https://x.test/c", status, OLD);
  await clip("x1", "c-1", "pending_review"); await clip("x2", "c-2", "pending_review"); await clip("x3", "c-3", "reviewed"); await clip("x4", HELD, "pending_review");

  // Opportunities card: open 2, closed 1 (archived ones do not count). Activity "posted": created on day 0 and 29 (current), 30, 31 and 59 (previous); 60 counts in neither.
  const opportunity = (id: string, status: string, createdAt: string, archived: string | null = null) => run(database, `INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport,
    created_at, updated_at, positions_json, status, archived_at) VALUES (?,'SE','Semi Pro','ST','trial','2026-12-01','any',?,?,'["ST"]',?,?)`, id, createdAt, createdAt, status, archived);
  await opportunity("o-open1", "open", OLD); await opportunity("o-open2", "open", OLD); await opportunity("o-open-arch", "open", OLD, OLD);
  await opportunity("o-closed1", "closed", OLD); await opportunity("o-closed-arch", "closed", OLD, OLD);
  for (const days of [0, 29, 30, 31, 59, 60]) await opportunity(`a-${days}`, "closed", dayAgo(days), OLD);

  // Requests: new 2, sent with no reply 1, waiting for the player's answer 1. Past deadline, answered, closed and not a fit do not count.
  const request = (id: string, who: string, status: string, createdAt = OLD, opportunityId = "o-open1") =>
    run(database, "INSERT INTO opportunity_requests (id, opportunity_id, account_id, status, created_at, status_at) VALUES (?,?,?,?,?,?)", id, opportunityId, who, status, createdAt, createdAt);
  const response = (requestId: string, deadline: string, extra: { answer?: string; closedAt?: string } = {}) =>
    run(database, "INSERT INTO opportunity_responses (request_id, responded_at, responded_by, deadline_at, answer, closed_at) VALUES (?,?,?,?,?,?)", requestId, OLD, ADMIN.id, deadline, extra.answer ?? null, extra.closedAt ?? null);
  await request("r1", "p1", "requested"); await request("r2", "p2", "requested"); await request("r3", "p3", "sent_to_club");
  await request("r4", "p4", "sent_to_club"); await response("r4", dayAgo(-3));
  await request("r5", "p5", "sent_to_club"); await response("r5", dayAgo(1));
  await request("r6", "p6", "sent_to_club"); await response("r6", dayAgo(-3), { answer: "interested" });
  await request("r7", "p7", "closed"); await response("r7", dayAgo(-3), { closedAt: OLD });
  await request("r8", "p8", "not_a_fit");
  // Activity "player requests": day 0 (current), day 30 (previous), day 60 (neither). Closed, so the Requests card does not count them.
  for (const [index, days] of [0, 30, 60].entries()) await request(`ra-${days}`, `p${9 + index}`, "closed", dayAgo(days));

  // Partners: active 2 (one archived); assigned players 3 (c-1 twice, c-2, c-4; c-3 only on the archived partner); partner opportunities waiting 2.
  // CVs sent 1: c-4 (approved, confirmed partner copy at its version); c-5 has a copy but no approved CV and no partner. Opened 1: c-4's ref (an unknown ref counts nothing).
  const partner = (id: string, archived: string | null = null) => run(database, "INSERT INTO partners (id, name, archived_at, created_at, created_by, updated_at, updated_by) VALUES (?,?,?,?,?,?,?)", id, `Partner ${id}`, archived, OLD, ADMIN.id, OLD, ADMIN.id);
  await partner("pa"); await partner("pb"); await partner("parch", OLD);
  for (const [contact, partnerId] of [["c-1", "pa"], ["c-1", "pb"], ["c-2", "pa"], ["c-3", "parch"], ["c-4", "pa"]]) await run(database, "INSERT INTO player_partners (contact_id, partner_id, assigned_by, assigned_at, ref) VALUES (?,?,?,?,?)", contact, partnerId, ADMIN.id, OLD, `ref-${contact}-${partnerId}`);
  for (const contact of ["c-4", "c-5"]) await run(database, "INSERT INTO cv_partner_copies (contact_id, version, confirmation_id, stem, partner_key, sha256, confirmed_by, confirmed_at) VALUES (?,1,?,?,?,?,?,?)", contact, `conf-${contact}`, `stem-${contact}`, "k", "s", ADMIN.id, OLD);
  for (const [id, ref] of [["ao1", "ref-c-4-pa"], ["ao2", "ref-c-4-pa"], ["ao3", "ref-gone"]]) await run(database, "INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?,?,?,?,?,?)", id, "p1", "partner.cv_opened", "p1", JSON.stringify({ ref }), OLD);
  for (const [id, status] of [["po1", "submitted"], ["po2", "submitted"], ["po3", "published"], ["po4", "declined"]]) {
    await run(database, `INSERT INTO partner_opportunities (id, partner_id, submitted_by, country, team, positions_json, passport, kind, level_tier, status, created_at)
      VALUES (?, 'pa', 'x', 'SE', 'Team', '["ST"]', 'any', 'trial', 'Semi Pro', ?, ?)`, id, status, OLD);
  }

  // Messages: unread threads 2, one of them (p2, 3 days) unread for over 2 days; admin-1's unread notifications 2 (one read, one for someone else).
  const thread = (who: string, player: string | null, staffRead: string | null) => run(database, "INSERT INTO message_threads (player_account_id, created_at, last_message_at, last_player_message_at, staff_read_at) VALUES (?,?,?,?,?)", who, OLD, OLD, player, staffRead);
  await thread("p1", dayAgo(1), dayAgo(2)); await thread("p2", dayAgo(3), null); await thread("p3", dayAgo(2), dayAgo(1)); await thread("p4", null, null);
  const notice = (id: string, who: string, read: string | null) => run(database, "INSERT INTO notifications (id, account_id, kind, title, created_at, read_at) VALUES (?,?,?,?,?,?)", id, who, "k", "T", OLD, read);
  await notice("n1", ADMIN.id, null); await notice("n2", ADMIN.id, null); await notice("n3", ADMIN.id, OLD); await notice("n4", RECRUITER.id, null);

  // Pathway: stage 2: 2, stage 3: 1, stage 4: 0, stage 5: 1 (stage 1 is coming soon). Stage changes: day 0 twice (current), day 31 (previous), day 60 (neither).
  for (const [who, stage] of [["p1", 1], ["p2", 2], ["p3", 2], ["p4", 3], ["p5", 5]] as const) await run(database, "INSERT INTO player_stages (account_id, stage, set_at) VALUES (?,?,?)", who, stage, OLD);
  for (const [index, days] of [0, 0, 31, 60].entries()) await run(database, "INSERT INTO player_stage_history (id, account_id, stage, set_at) VALUES (?,?,?,?)", `h${index}`, "p1", 2, dayAgo(days));

  // Needs Attention. Payment tasks: 2 open, 1 done. Approvals: 1 pending. Card requests: 1 open, 1 closed. Due dates: 1 overdue, 1 not, 1 decided. Deletions: 1 overdue (10 days), 1 recent, 1 handled.
  const task = (id: string, status: string, submission: string | null, createdAt: string) => run(database, "INSERT INTO payment_tasks (id, kind, submission_id, status, created_at) VALUES (?,?,?,?,?)", id, submission ? "short_payment" : "unmatched", submission, status, createdAt);
  await task("t1", "open", seedSubmissionId("funds_received"), dayAgo(5)); await task("t2", "open", null, dayAgo(4)); await task("t3", "done", null, dayAgo(9));
  await run(database, "UPDATE onboarding_submissions SET status = 'pending_review', flow_version = 1, submitted_at = ? WHERE id = ?", dayAgo(3), seedSubmissionId("terms"));
  const card = (id: string, closed: string | null) => run(database, "INSERT INTO card_requests (id, submission_id, reason, tick_terms, tick_cardholder, requested_at, closed_at) VALUES (?,?,?,1,1,?,?)", id, seedSubmissionId("funds_received"), "fees", dayAgo(2), closed);
  await card("cr1", null); await card("cr2", OLD);
  // One due-date request per registration.
  const due = (id: string, state: SeedState, on: string, status: string) => run(database, "INSERT INTO due_date_requests (id, submission_id, requested_on, reason, requested_at, status) VALUES (?,?,?,?,?,?)", id, seedSubmissionId(state), on, "Salary", dayAgo(1), status);
  await due("d1", "funds_received_split", "2026-11-20", "open"); await due("d2", "funds_received", "2026-12-15", "open"); await due("d3", HELD_STATE, "2026-11-01", "approved");
  const deletion = (id: string, who: string, at: string, handled: string | null) => run(database, "INSERT INTO deletion_requests (id, account_id, status, requested_at, handled_at) VALUES (?,?,?,?,?)", id, who, handled ? "anonymised" : "open", at, handled);
  await deletion("del1", "p10", dayAgo(10), null); await deletion("del2", "p11", dayAgo(2), null); await deletion("del3", "p12", dayAgo(20), OLD);
}

const data = <T>(section: Section<T> | Locked): T => { assert.equal(section.state, "data", `expected data, got ${section.state}`); return (section as { data: T }).data; };
const values = (section: Section<CardData>) => Object.fromEntries(data(section).figures.map(item => [item.key, item.value]));
const states = (summary: DashboardSummary) => Object.fromEntries(Object.entries(summary).map(([key, section]) => [key, section.state]));

async function world() {
  const opened = await openPortalDb();
  await seed(opened.database);
  return opened;
}
const load = (database: Db, who: DashboardViewer) => dashboardSummary({ database, zone: ZONE, now: () => NOW }, who);

test("admin: every card with the exact count of each figure; held players, other statuses, archived and closed rows and rows outside the windows do not count", async () => {
  const { proxy, database } = await world();
  try {
    for (const contact of [HELD, `${HELD}-v1`, `${HELD}-v3`]) assert.equal(await isHeld(database, contact), true, `${contact} is held`);
    assert.equal(await isHeld(database, "c-v1"), false);
    const summary = await load(database, ADMIN);
    assert.deepEqual(states(summary), { paymentTasks: "data", players: "data", assets: "data", requests: "data", partners: "data", messages: "data", opportunities: "data", pathway: "data", activity: "data", attention: "data" });
    assert.equal(data(summary.paymentTasks), 2);
    // The seed lists the two players before Funds received (held, terms) as onboarding contacts.
    assert.deepEqual(data(summary.players), { active: 2, paused: 1, completed: 0, onboarding: 2, total: 5 });
    // Admins hold cv.review, videos.manage and players.market; videos.edit too (the editing figure counts their own queue: none).
    assert.deepEqual(values(summary.assets), { cvs: 3, videos: 2, editing: 0, broken: 1, clips: 2 });
    assert.equal(data(summary.assets).total, 8);
    assert.deepEqual(values(summary.requests), { fresh: 2, sent: 1, answer: 1 });
    assert.equal(data(summary.requests).total, 4);
    // Issue #390: the reference's labels and captions, from the same figures.
    assert.deepEqual(data(summary.assets).figures.map(item => item.label), ["CVs", "Videos", "Editing queue", "Broken videos", "Extra clips"]);
    assert.equal(data(summary.assets).caption, "For review");
    assert.deepEqual(data(summary.requests).figures.map(item => item.label), ["New", "Awaiting club", "Awaiting player"]);
    assert.equal(data(summary.requests).caption, "Open");
    assert.equal(data(summary.partners).caption, "3 assigned · 2 to decide");
    assert.equal(data(summary.messages).caption, "4 unread");
    assert.equal(data(summary.opportunities).caption, "2 in review · 1 closed");
    assert.deepEqual(values(summary.partners), { assigned: 3, submitted: 2, cvs: 1, opened: 1 });
    assert.equal(data(summary.partners).total, 2, "active partners");
    assert.equal(data(summary.partners).note, "1 CV sent to partners · 1 opened");
    assert.deepEqual(values(summary.messages), { unread: 2, notifications: 2 });
    assert.equal(data(summary.messages).note, "1 unread for over 2 days");
    assert.deepEqual(values(summary.opportunities), { review: 2, closed: 1 });
    assert.equal(data(summary.opportunities).total, 2, "open opportunities");
    const pathway = data(summary.pathway);
    assert.deepEqual(pathway.bars.map(bar => [bar.label, bar.value, bar.href]), [["Presented", 2, "/players"], ["In talks", 1, "/players"], ["Offer", 0, "/players"], ["Signed", 1, "/players"]], "issue #390: the Dashboard's short names");
    assert.deepEqual(pathway.comingSoon, ["Profile live"]);
    const activity = data(summary.activity);
    assert.deepEqual(activity.metrics.map(metric => [metric.key, metric.current, metric.previous, metric.change]), [
      ["posted", 2, 3, { value: "33%", direction: "down" }], ["requests", 1, 1, { value: "No change", direction: "neutral" }], ["stages", 2, 1, { value: "100%", direction: "up" }],
    ]);
    assert.deepEqual([activity.from, activity.to], ["2026-11-01", "2026-11-30"]);
    assert.equal(activity.range, "Last 30 days");
    assert.deepEqual(activity.metrics.map(metric => [metric.label, metric.noun]), [["Opportunities", "opportunities posted"], ["Requests", "player requests"], ["Stage changes", "stage changes"]]);
    assert.deepEqual(activity.metrics.map(metric => metric.href), ["/opportunities", "/activity?type=opportunities&from=2026-11-01&to=2026-11-30", "/activity?type=status&from=2026-11-01&to=2026-11-30"]);
  } finally { await proxy.dispose(); }
});

test("issue #366: once the held player sends the invoice details after the proof, their CV counts, as CV Review shows it; issue #819: their footage only once the funds are confirmed", async () => {
  const { proxy, database } = await world();
  try {
    await run(database, "INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at) VALUES (?, ?, 'Pay', '1 St', 'Town', '1', 'US', 'pay@example.test', 'x', ?)",
      seedSubmissionId(HELD_STATE), account(HELD_STATE), OLD);
    for (const contact of [HELD, `${HELD}-v1`, `${HELD}-v3`]) assert.equal(await isHeld(database, contact), false, `${contact} is shown`);
    assert.deepEqual(values((await load(database, ADMIN)).assets), { cvs: 4, videos: 2, editing: 0, broken: 1, clips: 2 });
    await run(database, "UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?", seedSubmissionId(HELD_STATE));
    assert.deepEqual(values((await load(database, ADMIN)).assets), { cvs: 4, videos: 3, editing: 0, broken: 2, clips: 3 });
  } finally { await proxy.dispose(); }
});

test("every count links to its list (no filter exists on most), and its accessible name says what it counts", async () => {
  const { proxy, database } = await world();
  try {
    const summary = await load(database, ADMIN);
    const links = (section: Section<CardData>) => Object.fromEntries(data(section).figures.map(item => [item.key, [item.href, item.linkLabel]]));
    assert.deepEqual(links(summary.assets), {
      cvs: ["/cv-review", "3 CVs to review"], videos: ["/video", "2 videos to review"], editing: ["/video/editing", "0 highlights in my editing queue"], broken: ["/video", "1 broken video"],
      clips: [null, "2 extra clips to review"],
    });
    assert.deepEqual(links(summary.requests).fresh, ["/opportunities?tab=requests&stage=requested", "2 new requests"]);
    assert.deepEqual(links(summary.messages), { unread: ["/messages", "2 unread message threads"], notifications: ["/notifications", "2 unread notifications"] });
    assert.deepEqual(links(summary.partners).submitted, ["/opportunities?tab=partners", "2 partner opportunities waiting for a decision"]);
  } finally { await proxy.dispose(); }
});

test("Needs Attention: overdue first (final notice due, deletion open 7+ days, due date passed), then oldest first, each with its own link; View all opens the top row's queue", async () => {
  const { proxy, database } = await world();
  try {
    const attention: AttentionData = data((await load(database, ADMIN)).attention);
    assert.deepEqual(attention.failedSources, []);
    assert.deepEqual(attention.rows.map(row => [row.id, row.overdue, row.href]), [
      ["checkin:seed-pay-funds_received", true, "/checkins"],
      ["request:r1", true, "/opportunities?tab=requests&request=r1"],
      ["request:r2", true, "/opportunities?tab=requests&request=r2"],
      ["deletion:del1", true, "/privacy-requests"],
      ["due:d1", true, `/approvals/${seedSubmissionId("funds_received_split")}`],
      ["task:t1", false, "/payment-tasks"],
      ["task:t2", false, "/payment-tasks"],
      ["approval:seed-sub-terms", false, "/approvals/seed-sub-terms"],
      ["card:cr1", false, "/approvals?tab=cards"],
      ["deletion:del2", false, "/privacy-requests"],
    ], "the newest row, due:d2, is the 11th");
    assert.equal(attention.viewAll, "/checkins");
    assert.deepEqual(attention.rows[0].status, { label: "Final notice due", tone: "red" });
    assert.match(attention.rows.find(row => row.id === "task:t2")!.item, /^No player matched · Unmatched deposit$/);
  } finally { await proxy.dispose(); }
});

test("Needs Attention shows at most 10 rows and an empty list has no View all", async () => {
  const { proxy, database } = await world();
  try {
    for (let index = 0; index < 12; index++) await run(database, "INSERT INTO payment_tasks (id, kind, status, created_at) VALUES (?, 'unmatched', 'open', ?)", `tx${index}`, dayAgo(50 + index));
    const attention = data((await load(database, ADMIN)).attention);
    assert.equal(attention.rows.length, 10);
    assert.deepEqual(attention.rows.slice(0, 5).map(row => row.overdue), [true, true, true, true, true], "overdue rows are never cut for older ones");
    assert.equal(attention.rows[5].id, "task:tx11", "then the oldest");
  } finally { await proxy.dispose(); }
  const empty = await openPortalDb();
  try {
    await accounts(empty.database, [ADMIN.id], "admin");
    await run(empty.database, "UPDATE account SET is_funds_reviewer = 1 WHERE id = ?", ADMIN.id);
    const summary = await load(empty.database, ADMIN);
    assert.deepEqual(data(summary.attention), { rows: [], viewAll: null, failedSources: [] });
    assert.deepEqual(values(summary.assets), { cvs: 0, videos: 0, editing: 0, broken: 0, clips: 0 });
    assert.equal(data(summary.assets).caption, "For review", "issue #390: the total's label, zero included");
    assert.equal(data(summary.requests).caption, "None waiting");
    assert.deepEqual(data(summary.activity).metrics.map(metric => metric.change), [{ value: "No change", direction: "neutral" }, { value: "No change", direction: "neutral" }, { value: "No change", direction: "neutral" }]);
  } finally { await empty.proxy.dispose(); }
});

test("roles: Creatives, Recruitment, a highlight editor, funds review and the redirects", async () => {
  const { proxy, database } = await world();
  try {
    const creative = await load(database, CREATIVE);
    assert.deepEqual(states(creative), { paymentTasks: "locked", players: "hidden", assets: "data", requests: "hidden", partners: "hidden", messages: "data", opportunities: "hidden", pathway: "hidden", activity: "hidden", attention: "hidden" });
    assert.deepEqual(values(creative.assets), { cvs: 3, clips: 2 });
    assert.deepEqual(values(creative.messages), { unread: 2 }, "the inbox; Creatives have no notifications bell");

    const recruiter = await load(database, RECRUITER);
    assert.deepEqual(states(recruiter), { paymentTasks: "locked", players: "hidden", assets: "hidden", requests: "data", partners: "hidden", messages: "data", opportunities: "data", pathway: "data", activity: "data", attention: "data" });
    assert.ok(data(recruiter.pathway).bars.every(bar => bar.href === null), "no link to /players without players.list");
    assert.deepEqual(data(recruiter.activity).metrics.map(metric => metric.key), ["posted"], "activity.view is admin only");
    assert.deepEqual(data(recruiter.attention).rows.map(row => row.kind), ["checkin", "opportunity_request", "opportunity_request"], "check-ins and (issue #862) unanswered requests only");
    assert.deepEqual(values(recruiter.messages), { unread: 2, notifications: 1 });

    const editor = await load(database, EDITOR);
    assert.deepEqual(values(editor.assets), { editing: 4 }, "only the editing figure; issue #819: with the held player's video that already has an editor");
    assert.equal(data(editor.assets).href, "/video/editing");
    for (const key of ["requests", "partners", "opportunities", "pathway", "activity", "attention", "players"] as const) assert.equal(editor[key].state, "hidden", key);
    assert.deepEqual(editor.paymentTasks, { state: "locked" }, "issue #390: every active staff member without funds review sees the card locked");

    const plain = await load(database, PLAIN_ADMIN);
    assert.deepEqual(plain.paymentTasks, { state: "locked" }, "an admin who is not a funds reviewer: locked, with no data");
    assert.ok(!data(plain.attention).rows.some(row => row.kind === "payment_task" || row.kind === "due_date" || row.kind === "approval"), "no funds or approval rows");
    const funds = data((await load(database, ADMIN)).attention).rows.map(row => row.kind);
    assert.ok(funds.includes("payment_task") && funds.includes("due_date"), "the funds reviewer gets payment-task and due-date rows");
    const flagged = await load(database, STAFF_FLAGGED);
    assert.deepEqual(flagged.paymentTasks, { state: "locked" }, "the funds reviewer flag on a non-admin grants nothing");
    assert.equal((await load(database, { ...PLAIN_ADMIN, status: "disabled" })).paymentTasks.state, "hidden", "a disabled account is not told about the card");
    assert.equal(flagged.attention.state, "hidden");

    assert.equal(dashboardRedirect({ role: "closer" }), "/closers");
    assert.equal(dashboardRedirect({ role: "player" }), "/player/home");
    assert.equal(dashboardRedirect({ role: "partner" }), "/partner");
    for (const user of [ADMIN, CREATIVE, RECRUITER]) assert.equal(dashboardRedirect(user), null);
    // Editor Portal (portal 0.147.1): editor-only staff land on the Editor's Task Board.
    assert.equal(dashboardRedirect(EDITOR), "/video/editing");
    assert.match(readFileSync("src/server/app-gate.ts", "utf8"), /if \(can\(user, "partner\.self"\)\) return "\/partner";/, "the layout sends partners to /partner before the page");
  } finally { await proxy.dispose(); }
});

// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React.
Object.assign(globalThis, { React });
/** The page's markup without the icons (their path data is full of digits), so a number can be looked for in the text and in every attribute. */
const pageMarkup = (summary: DashboardSummary) => renderToStaticMarkup(createElement(StaffDashboard, { summary, onboard: true })).replace(/<svg[\s\S]*?<\/svg>/g, "");

test("issue #390: a non-reviewer gets Payment tasks locked with no data: no payment-task or due-date query runs, and neither the page nor its props hold the count", async () => {
  const { proxy, database } = await world();
  try {
    // 37 open tasks: a number no other figure of the seed has.
    for (let index = 0; index < 35; index++) await run(database, "INSERT INTO payment_tasks (id, kind, status, created_at) VALUES (?, 'unmatched', 'open', ?)", `leak${index}`, dayAgo(3));
    const reviewer = await load(database, ADMIN);
    assert.equal(data(reviewer.paymentTasks), 37, "the funds reviewer sees the count");
    assert.match(pageMarkup(reviewer), /<p class="dash-stat__value">37<span class="sr-only">\. Open payment tasks<\/span><\/p>/, "the check below can find the number");

    for (const who of [PLAIN_ADMIN, CREATIVE, RECRUITER, EDITOR, STAFF_FLAGGED]) {
      const spy = spied(database);
      const sqls: string[] = [];
      const recorded = new Proxy(spy.database, { get(target, key) {
        if (key === "prepare") return (sql: string) => { sqls.push(sql); return target.prepare(sql); };
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      } });
      const summary = await load(recorded, who);
      assert.deepEqual(summary.paymentTasks, { state: "locked" }, `${who.id}: the state carries nothing`);
      assert.deepEqual(sqls.filter(sql => /payment_tasks|due_date_requests/.test(sql)), [], `${who.id}: no payment-task or due-date query`);
      if (summary.attention.state === "data") assert.ok(!summary.attention.data.rows.some(row => row.kind === "payment_task" || row.kind === "due_date"), `${who.id}: no funds rows`);
      // What the server component holds and renders: the summary is the only input of the page (no client component takes it), so the RSC payload holds no more than these two.
      assert.equal(JSON.stringify(summary.paymentTasks), '{"state":"locked"}');
      const markup = pageMarkup(summary);
      assert.doesNotMatch(markup, /\b37\b/, `${who.id}: the count is nowhere in the HTML, text or attributes`);
      assert.match(markup, /<article class="dash-stat is-locked" aria-label="Payment tasks, for funds reviewers only">/, `${who.id}: the locked card`);
      assert.doesNotMatch(markup, /href="\/payment-tasks"/, `${who.id}: no link to the list`);
    }
  } finally { await proxy.dispose(); }
});

/** The database with every `prepare` counted, and a throw for SQL that matches `failOn`. */
function spied(database: Db, failOn?: RegExp) {
  let calls = 0;
  const wrapped = new Proxy(database, {
    get(target, key) {
      if (key === "prepare") return (sql: string) => { calls++; if (failOn?.test(sql)) throw new Error("D1_ERROR: boom for p1@example.test"); return target.prepare(sql); };
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { database: wrapped, calls: () => calls };
}

test("one failed read: only that section is unavailable, the others keep their data, and the log line names the section with no personal data", async () => {
  const { proxy, database } = await world();
  try {
    const failing = spied(database, /FROM partners WHERE archived_at IS NULL/);
    const { value: summary, lines } = await quietly(() => load(failing.database, ADMIN));
    assert.equal(summary.partners.state, "unavailable");
    for (const key of ["paymentTasks", "players", "assets", "requests", "messages", "opportunities", "pathway", "activity", "attention"] as const) assert.equal(summary[key].state, "data", key);
    assert.deepEqual(lines.map(line => JSON.parse(line)), [{ event: "dashboard_partners_failed" }]);
    assert.ok(lines.every(line => !/@|p1|admin-1|boom/.test(line)), "no email, id or error text");

    const checkins = await quietly(() => load(spied(database, /WITH live AS/).database, ADMIN));
    const attention = data(checkins.value.attention);
    assert.deepEqual(attention.failedSources, ["Check-ins"]);
    assert.ok(attention.rows.length > 0 && !attention.rows.some(row => row.kind === "checkin"), "the other rows stay");
    assert.deepEqual(checkins.lines.map(line => JSON.parse(line)), [{ event: "dashboard_checkins_failed" }]);

    const assets = await quietly(() => load(spied(database, /FROM player_cvs/).database, ADMIN));
    assert.equal(assets.value.assets.state, "unavailable", "a failed figure fails its card: never a 0");
    assert.deepEqual(assets.lines.map(line => JSON.parse(line)), [{ event: "dashboard_assets_failed" }]);

    const recruiter = await quietly(() => load(spied(database, /WITH live AS|r\.created_at, a\.name, o\.country/).database, RECRUITER));
    assert.equal(recruiter.value.attention.state, "unavailable", "every allowed source failed");
    assert.deepEqual(recruiter.lines.map(line => (JSON.parse(line) as { event: string }).event).sort(), ["dashboard_attention_failed", "dashboard_checkins_failed", "dashboard_opportunity_requests_failed"]);
  } finally { await proxy.dispose(); }
});

/** Copies a row of `table` with some columns replaced, so a test can make many players from one seeded one. */
async function cloneRow(database: Db, table: string, key: string, from: string, replace: Record<string, string>) {
  const { results } = await database.prepare("SELECT name FROM pragma_table_info(?)").bind(table).all<{ name: string }>();
  const columns = results.map(row => row.name), values = columns.map(column => column in replace ? "?" : column);
  await database.prepare(`INSERT INTO ${table} (${columns.join(", ")}) SELECT ${values.join(", ")} FROM ${table} WHERE ${key} = ?`)
    .bind(...columns.filter(column => column in replace).map(column => replace[column]), from).run();
}

test("batching: the number of D1 calls is the same for 1 live player and for 50", async () => {
  const count = async (players: number) => {
    const opened = await openPortalDb();
    try {
      const { database } = opened;
      await seedTestPriceList(database);
      await database.batch(seedSettingsSql("2026-10-01T00:00:00Z").split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
      await database.batch(seedPlayerSql("funds_received", { passwordHash: "hash", now: "2026-10-20T00:00:00Z", offerExpiresOn: "2026-10-27" }).split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
      await accounts(database, [ADMIN.id], "admin");
      await run(database, "UPDATE account SET is_funds_reviewer = 1 WHERE id = ?", ADMIN.id);
      const base = account("funds_received"), submission = seedSubmissionId("funds_received");
      await run(database, "INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at", submission, "2026-10-01T09:00:00Z");
      for (let index = 1; index < players; index++) {
        const id = `${base}-${index}`, sub = `${submission}-${index}`, contact = `skipped-many-${index}`;
        await cloneRow(database, "account", "id", base, { id, email: `many-${index}@example.test` });
        await cloneRow(database, "onboarding_submissions", "id", submission, { id: sub, player_account_id: id, ghl_contact_id: contact, player_email: `many-${index}@example.test` });
        await cloneRow(database, "payment_plans", "submission_id", submission, { submission_id: sub, reference: `FXP-M${String(index).padStart(5, "0")}`, public_code: `M${String(index).padStart(5, "0")}` });
        await run(database, "INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at", sub, "2026-10-01T09:00:00Z");
        await run(database, "INSERT INTO player_stages (account_id, stage, set_at) VALUES (?, 2, ?)", id, OLD);
        await run(database, "INSERT INTO player_cvs (contact_id, player_account_id, player_name, source, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?)", contact, id, "N", "own", "for_review", OLD, OLD);
        for (const outcome of ["missed", "missed"].entries()) await run(database, "INSERT INTO checkins (id, account_id, cycle_on, due_at, outcome) VALUES (?,?,?,?,?)", `k-${index}-${outcome[0]}`, id, `2026-11-${10 + outcome[0] * 14}`, "2026-11-13T00:00:00Z", outcome[1]);
      }
      const spy = spied(database), summary = await load(spy.database, ADMIN);
      assert.equal(data(summary.pathway).bars[0].value, players - 1, "the clones are counted");
      assert.equal(data(summary.attention).rows.filter(row => row.kind === "checkin").length, Math.min(10, players - 1));
      return spy.calls();
    } finally { await opened.proxy.dispose(); }
  };
  // The first clone makes 1 live player with a check-in row; 1 player and 50 players read the same number of statements.
  assert.equal(await count(2), await count(51));
});

test("windows: day 0 to 29 is the current window, 30 to 59 the previous one, in the business time zone", () => {
  const window = activityWindows(ZONE, NOW);
  assert.deepEqual([window.from, window.to, window.previousFrom, window.previousTo], ["2026-11-01", "2026-11-30", "2026-10-02", "2026-10-31"]);
  assert.deepEqual(window.edges, { previousStart: "2026-10-01T16:00:00.000Z", currentStart: "2026-10-31T16:00:00.000Z", end: "2026-11-30T16:00:00.000Z" });
  const inCurrent = (iso: string) => iso >= window.edges.currentStart && iso < window.edges.end, inPrevious = (iso: string) => iso >= window.edges.previousStart && iso < window.edges.currentStart;
  assert.deepEqual([0, 29, 30, 31, 59, 60].map(days => [inCurrent(dayAgo(days)), inPrevious(dayAgo(days))]), [[true, false], [true, false], [false, true], [false, true], [false, true], [false, false]]);
  // Just before midnight in Manila on day 30 is still the previous window; midnight starts the current one.
  assert.ok(inPrevious("2026-10-31T15:59:59.999Z") && inCurrent("2026-10-31T16:00:00.000Z"));
});

test("changes: a previous count of 0 is neutral, never Infinity or NaN", () => {
  assert.deepEqual(changeOf(5, 0), { value: "None before", direction: "neutral" });
  assert.deepEqual(changeOf(0, 0), { value: "No change", direction: "neutral" });
  assert.deepEqual(changeOf(0, 4), { value: "100%", direction: "down" });
  assert.deepEqual(changeOf(3, 2), { value: "50%", direction: "up" });
  for (const [current, previous] of [[5, 0], [0, 0], [1, 3]]) assert.doesNotMatch(changeOf(current, previous).value, /Infinity|NaN/);
});

test("priority: overdue first, then the oldest", () => {
  const row = (id: string, overdue: boolean, since: string) => ({ id, kind: "approval" as const, item: "", type: "", status: { label: "", tone: "gray" as const }, overdue, since, href: "", action: "" });
  assert.deepEqual([row("a", false, "2026-01-01"), row("b", true, "2026-06-01"), row("c", false, "2025-01-01"), row("d", true, "2026-02-01")].sort(byPriority).map(item => item.id), ["d", "b", "c", "a"]);
});

test("migration 0091 only adds the six indexes, each IF NOT EXISTS", () => {
  const sql = readFileSync("migrations/0091_dashboard_indexes.sql", "utf8").replace(/--[^\n]*/g, "").split(";").map(statement => statement.trim()).filter(Boolean);
  assert.deepEqual(sql, [
    "CREATE INDEX IF NOT EXISTS idx_player_videos_status ON player_videos(status)",
    "CREATE INDEX IF NOT EXISTS idx_player_extra_clips_status ON player_extra_clips(status, created_at)",
    "CREATE INDEX IF NOT EXISTS idx_player_stages_stage ON player_stages(stage)",
    "CREATE INDEX IF NOT EXISTS idx_opportunities_created ON opportunities(created_at)",
    "CREATE INDEX IF NOT EXISTS idx_opportunity_requests_created ON opportunity_requests(created_at)",
    "CREATE INDEX IF NOT EXISTS idx_player_stage_history_set_at ON player_stage_history(set_at)",
  ]);
});
