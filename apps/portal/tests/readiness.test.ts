import assert from "node:assert/strict";
import test from "node:test";
import { liveLine, liveWindowName, readinessScore } from "../src/lib/readiness";
import type { WizardInput } from "../src/lib/player-wizard";
import { claimLive, readinessPlan } from "../src/server/readiness";
import { completePlayerTask, playerTasks } from "../src/server/player-tasks";
import { PLAYER_RULES, RULES_VERSION } from "../src/lib/player-tasks";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #227: the Window ready score per state. Issue #366: the payment row and the CV and video rows read two facts (funds confirmed, work open) (each row; approved, not submitted; a split plan; an old-flow player) and "You are live" (once, and only at 100).
 */
const DONE = "2026-11-20T10:00:00Z";
const paid = (over: Partial<NonNullable<WizardInput["tasks"]>> = {}): NonNullable<WizardInput["tasks"]> => ({ details: DONE, workOpen: true, fundsReceived: true, ...over });
const input = (over: Partial<WizardInput> = {}): WizardInput => ({ onboarding: "funds_received", cv: null, video: null, tasks: paid(), ...over });
const states = (value: ReturnType<typeof readinessScore>) => Object.fromEntries(value!.rows.map(row => [row.id, row.state]));

test("each row's points: payment 40, player details 20, CV 20, highlights 20; totals 0, 40, 60, 80 and 100", () => {
  // Proof uploaded with the invoice details (funds not confirmed), nothing done: 0, the payment with the team; issue #366: CV and video are already the player's turn.
  const none = readinessScore(input({ onboarding: "proof_uploaded", tasks: paid({ details: null, fundsReceived: false }) }))!;
  assert.equal(none.score, 0);
  assert.deepEqual(states(none), { payment: "team", details: "todo", cv: "todo", video: "todo" });
  assert.deepEqual(none.next && { id: none.next.id, step: none.next.step }, { id: "details", step: "details" });
  // Funds received and invoice details in: 40.
  const forty = readinessScore(input({ tasks: paid({ details: null }) }))!;
  assert.equal(forty.score, 40);
  assert.deepEqual(forty.next && { id: forty.next.id, step: forty.next.step }, { id: "details", step: "details" });
  // Details confirmed (issue #365: no Rules step, so nothing else is needed): 60, Continue: Your CV.
  const sixty = readinessScore(input())!;
  assert.equal(sixty.score, 60);
  assert.deepEqual(sixty.next && { id: sixty.next.id, title: sixty.next.title, step: sixty.next.step }, { id: "cv", title: "Your CV", step: "cv" });
  assert.equal(readinessScore(input({ cv: "approved" }))!.score, 80);
  assert.equal(readinessScore(input({ video: "done" }))!.score, 80);
  const full = readinessScore(input({ cv: "approved", video: "done" }))!;
  assert.equal(full.score, 100);
  assert.equal(full.next, undefined, "no Continue at 100");
});

test("a row counts when approved, not when submitted: CV and video with the team show as team", () => {
  for (const cv of ["own_check", "for_review", "revision_requested"] as const) {
    const value = readinessScore(input({ cv }))!;
    assert.equal(value.score, 60, cv);
    assert.equal(states(value).cv, "team", cv);
  }
  // Issue #654: a change request is a note the team works on, for a portal CV too: For Revision is the team's step (no longer the player's turn to resend), unless the team asked the
  // player for the change: then it is the player's turn to reply in Messages, and Continue goes there.
  const asked = readinessScore(input({ cv: "revision_requested", cvRevisionBy: "admin" }))!;
  assert.equal(states(asked).cv, "todo"); assert.equal(asked.score, 60); assert.equal(asked.next?.id, "cv");
  assert.equal(states(readinessScore(input({ cv: "revision_requested", cvRevisionBy: "player" }))!).cv, "team");
  for (const video of ["uploaded", "admin_review", "editing", "final_review"] as const) {
    const value = readinessScore(input({ video }))!;
    assert.equal(value.score, 60, video);
    assert.equal(states(value).video, "team", video);
  }
  assert.equal(readinessScore(input({ ghlVideo: true }))!.score, 80, "a GHL highlight video counts");
  // Every open row with the team: Continue opens the first of them.
  const waiting = readinessScore(input({ cv: "for_review", video: "editing" }))!;
  assert.equal(waiting.next?.id, "cv");
});

test("a split plan earns the 40 on its first payment; an old-flow player has no score", () => {
  // The score does not read the payment option: a split at Funds received (first payment) has the same 40 as a full plan.
  assert.equal(readinessScore(input({ onboarding: "funds_received" }))!.rows[0].state, "done");
  assert.equal(readinessScore({ onboarding: "approved", cv: "approved", video: "done" }), null, "old flow keeps the wizard");
  assert.equal(readinessScore({ onboarding: "funds_received", cv: null, video: null, tasks: null }), null);
});

async function seeded(state: SeedState) {
  const opened = await openPortalDb(), { database } = opened;
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(seedPlayerSql(state, { passwordHash: "hash", now: "2026-11-18T02:00:00Z", offerExpiresOn: "2026-11-27" }));
  const live = () => database.prepare("SELECT profile_live_at, live_seen_at FROM payment_plan_extras WHERE submission_id = ?").bind(seedSubmissionId(state)).first<{ profile_live_at: string | null; live_seen_at: string | null }>();
  return { ...opened, database, live, accountId: `seed-pay-${state}` };
}

test("You are live: nothing under 100; at 100 the claim is true once (two loads at once open it once) and the first time is kept", async () => {
  const { proxy, database, live, accountId } = await seeded("funds_received");
  try {
    let clock = Date.parse("2026-11-24T09:00:00Z");
    const deps = { database, now: () => clock };
    assert.equal(await claimLive(deps, accountId, { score: 80 }), false);
    assert.equal(await live(), null, "under 100 nothing is stored");
    const claims = await Promise.all([claimLive(deps, accountId, { score: 100 }), claimLive(deps, accountId, { score: 100 })]);
    assert.deepEqual(claims.filter(Boolean).length, 1, "one of two concurrent loads claims it");
    clock += 3_600_000;
    assert.equal(await claimLive(deps, accountId, { score: 100 }), false, "never again");
    assert.deepEqual(await live(), { profile_live_at: "2026-11-24T09:00:00.000Z", live_seen_at: "2026-11-24T09:00:00.000Z" });
  } finally { await proxy.dispose(); }
});

test("the live screen names window 1 by its label; a plan made before the pathway keeps the season of its frozen text", () => {
  assert.equal(liveLine(liveWindowName("2027-01", "January 2027")), "Your CV and highlights are in front of clubs for the Early 2027 (Jan to Mar) window.");
  assert.equal(liveWindowName("2027-07", null), "Mid 2027 (Jun to Sep)");
  assert.equal(liveWindowName(null, "Winter 2027"), "Winter");
  assert.equal(liveLine(liveWindowName(null, null)), "Your CV and highlights are in front of clubs for the next transfer window.");
});

test("the plan facts: onboard-by date, the window, and a split not fully paid", async () => {
  const split = await seeded("funds_received_split");
  try {
    assert.deepEqual(await readinessPlan(split.database, split.accountId), { onboardBy: "Fri 27 Nov", window: "Winter", fullyPaid: false, firstWeekVideoUrl: null });
    await split.database.prepare("INSERT INTO payment_plan_extras(submission_id, club_outreach_started_at) VALUES (?, '2026-11-24T00:00:00Z') ON CONFLICT(submission_id) DO UPDATE SET club_outreach_started_at = excluded.club_outreach_started_at").bind(seedSubmissionId("funds_received_split")).run();
    await split.database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('first_week_video_url', 'https://player.vimeo.com/video/2', '2026-11-01', 'lore')").run();
    assert.deepEqual(await readinessPlan(split.database, split.accountId), { onboardBy: "Fri 27 Nov", window: "Winter", fullyPaid: true, firstWeekVideoUrl: "https://player.vimeo.com/video/2" });
  } finally { await split.proxy.dispose(); }
});

test("issue #365: a player who never ticked the rules reaches 100 and goes live; a rules tick stored before stays as it was", async () => {
  const { proxy, database, live, accountId } = await seeded("funds_received");
  try {
    let clock = Date.parse("2026-11-24T09:00:00Z");
    const deps = { database, now: () => clock };
    const user = { id: accountId, role: "player", status: "active" };
    const post = (body: unknown) => completePlayerTask(new Request("http://localhost/api/player/tasks", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify(body) }), deps, user);
    assert.equal((await post({ task: "confirm_details" })).status, 200);
    const tasks = await playerTasks(database, accountId);
    assert.ok(tasks?.details, "details confirmed");
    assert.equal(tasks?.rules, null, "the rules were never ticked");
    const score = readinessScore({ onboarding: "funds_received", cv: "approved", video: "done", tasks })!;
    assert.equal(score.score, 100);
    assert.equal(score.rows.find(row => row.id === "details")?.state, "done");
    assert.equal(await claimLive(deps, accountId, score), true);
    assert.equal((await live())?.profile_live_at, "2026-11-24T09:00:00.000Z", "profile_live_at is set");

    // An older page may still send the rules: accepted and stored once, with its evidence; nothing reads it for the score and nothing deletes it.
    clock += 60_000;
    assert.equal((await post({ task: "rules", version: RULES_VERSION, ticked: PLAYER_RULES.map(rule => rule.id) })).status, 200);
    const rows = async () => (await database.prepare("SELECT task, completed_at FROM player_tasks WHERE account_id = ? ORDER BY task").bind(accountId).all<{ task: string; completed_at: string }>()).results;
    const events = async () => (await database.prepare("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = 'task_completed'").bind(seedSubmissionId("funds_received")).first<{ n: number }>())?.n;
    const stored = await rows();
    assert.deepEqual(stored.map(row => row.task), ["confirm_details", "rules"]);
    assert.equal(await events(), 2);
    const after = await playerTasks(database, accountId);
    assert.equal(readinessScore({ onboarding: "funds_received", cv: "approved", video: "done", tasks: after })!.score, 100, "a stored tick changes nothing");
    assert.deepEqual(await rows(), stored, "the stored rules acceptance is kept");
  } finally { await proxy.dispose(); }
});

test("issue #366 (Q3): CV and video progress from Proof uploaded, but live needs the funds confirmed, the details, an approved CV and an approved video", async () => {
  const { proxy, database, live, accountId } = await seeded("proof_uploaded");
  try {
    const deps = { database, now: () => Date.parse("2026-11-24T09:00:00Z") };
    const user = { id: accountId, role: "player", status: "active" };
    assert.equal((await completePlayerTask(new Request("http://localhost/api/player/tasks", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify({ task: "confirm_details" }) }), deps, user)).status, 200);
    const proof = await playerTasks(database, accountId);
    assert.deepEqual([proof?.workOpen, proof?.fundsReceived], [true, false], "work open, funds not confirmed");
    // CV and video rows move while the payment is checked; the payment row stays with the team, so everything else done is 60, never live.
    const early = readinessScore({ onboarding: "proof_uploaded", cv: "approved", video: "done", tasks: proof })!;
    assert.deepEqual(states(early), { payment: "team", details: "done", cv: "done", video: "done" });
    assert.equal(early.score, 60);
    assert.equal(await claimLive(deps, accountId, early), false);
    assert.equal(await live(), null, "not live before Funds received");
    // Funds confirmed: each of the four facts on its own still keeps the player under 100.
    await database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(seedSubmissionId("proof_uploaded")).run();
    const paidNow = await playerTasks(database, accountId);
    assert.equal(paidNow?.fundsReceived, true);
    const score = (over: Partial<WizardInput>) => readinessScore({ onboarding: "funds_received", cv: "approved", video: "done", tasks: paidNow, ...over })!.score;
    assert.equal(score({ cv: "for_review" }), 80, "CV not approved");
    assert.equal(score({ video: "final_review" }), 80, "video not approved");
    assert.equal(score({ tasks: { ...paidNow!, details: null } }), 80, "details not confirmed");
    assert.equal(score({ tasks: { ...paidNow!, fundsReceived: false } }), 60, "funds not confirmed");
    const full = readinessScore({ onboarding: "funds_received", cv: "approved", video: "done", tasks: paidNow })!;
    assert.equal(full.score, 100);
    assert.equal(await claimLive(deps, accountId, full), true);
    assert.equal((await live())?.profile_live_at, "2026-11-24T09:00:00.000Z");
  } finally { await proxy.dispose(); }
});
