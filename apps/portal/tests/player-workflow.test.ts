import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { POST as workflowRoute } from "../src/app/api/players/[id]/workflow/route";
import { planWorkflow, WORKFLOW_ACTIONS } from "../src/lib/players";
import type { PlayerTab, WorkflowAction } from "../src/lib/players";
import { openPauseReasons, runPlayerWorkflow, WORKFLOW_RACE, WorkflowError, workflowDenied } from "../src/server/player-workflow";
import { audits, cookieFor, count, importWorld, openPauses, routeRequest, statuses, withBindings } from "./player-import-fixtures";

/*
 * Plan 0083 PR B, decision 7: the status actions on D1 only, with the from-status guard, last_write_id and the pause and audit in one batch.
 * A local D1; any fetch fails the test, which proves no action reaches GHL.
 */
const realFetch = globalThis.fetch;
let fetches = 0;
test.before(() => { globalThis.fetch = (async () => { fetches++; throw new Error("No network: the status actions never call GHL."); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

const ADMIN = { id: "admin-1" };
const player = (database: D1Database, id: string, status: PlayerTab, name = "Ann Player") => database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,added_by,created_at,updated_at) VALUES (?,?,?,?,?,?,'apply-1','t','t')")
  .bind(id, name.split(" ")[0], name.split(" ")[1] ?? "", `${id}@example.test`, status, JSON.stringify({ id, name })).run();
const fail = (promise: Promise<unknown>) => promise.then(() => assert.fail("expected a refusal"), (error: unknown) => { assert.ok(error instanceof WorkflowError, String(error)); return error; });
const workflowAudits = async (database: D1Database) => (await database.prepare("SELECT action, metadata_json FROM audit_events WHERE action LIKE 'player.%' ORDER BY created_at, rowid").all<{ action: string; metadata_json: string }>())
  .results.map(row => ({ action: row.action, ...(JSON.parse(row.metadata_json) as Record<string, unknown>) }));

test("planWorkflow: each action's from-statuses and the status it moves to; anything else is refused", () => {
  const table: Record<WorkflowAction, Partial<Record<PlayerTab, PlayerTab>>> = {
    activate: { onboarding: "active" }, complete: { active: "completed", paused: "completed" }, pause: { active: "paused" }, unpause: { paused: "active" }, renew: { completed: "active" },
  };
  for (const action of WORKFLOW_ACTIONS) for (const status of ["onboarding", "active", "paused", "completed"] as const) {
    const plan = planWorkflow(action, status), to = table[action][status];
    if (to) assert.deepEqual(plan, { to }, `${action} from ${status}`);
    else assert.ok(plan.error, `${action} from ${status} is refused`);
  }
  assert.ok(!Object.values(table).some(moves => Object.values(moves).includes("onboarding")), "no action leads back to Onboarding");
});

test("401 without a session, 403 for anyone but an active admin", () => {
  assert.equal(workflowDenied(null)?.status, 401);
  assert.equal(workflowDenied({ status: "disabled", role: "admin" })?.status, 401);
  assert.equal(workflowDenied({ status: "active", role: "staff" })?.status, 403);
  assert.equal(workflowDenied({ status: "active", role: "closer" })?.status, 403, "closers have no Players access");
  assert.equal(workflowDenied({ status: "active", role: "admin", mustChangePassword: true })?.status, 403);
  assert.equal(workflowDenied({ status: "active", role: "admin" }), null);
});

test("each transition moves the D1 status, opens or closes the pause and audits from and to, with no GHL call", async () => {
  const { proxy, database } = await importWorld();
  try {
    fetches = 0;
    await player(database, "c1", "onboarding");
    assert.deepEqual(await runPlayerWorkflow(database, ADMIN, "c1", "activate"), { id: "c1", name: "Ann Player", action: "activate", status: "active" });
    await runPlayerWorkflow(database, ADMIN, "c1", "pause", "  Injured  ");
    assert.deepEqual(await statuses(database), { c1: "paused" });
    assert.deepEqual(await openPauseReasons(database, ["c1", "c2"]), { c1: "Injured" });
    await runPlayerWorkflow(database, ADMIN, "c1", "unpause");
    assert.deepEqual(await openPauses(database), {});
    const closed = await database.prepare("SELECT reason, resumed_at, resumed_by_user_id FROM player_pause WHERE contact_id = 'c1'").first<Record<string, string>>();
    assert.equal(closed?.reason, "Injured"); assert.ok(closed?.resumed_at); assert.equal(closed?.resumed_by_user_id, "admin-1");
    await runPlayerWorkflow(database, ADMIN, "c1", "pause", "Travel");
    await runPlayerWorkflow(database, ADMIN, "c1", "complete");
    assert.deepEqual([await statuses(database), await openPauses(database)], [{ c1: "completed" }, {}], "completing a paused player lifts the pause");
    await runPlayerWorkflow(database, ADMIN, "c1", "renew");
    assert.deepEqual(await statuses(database), { c1: "active" });
    await runPlayerWorkflow(database, ADMIN, "c1", "complete");
    assert.deepEqual((await workflowAudits(database)).map(entry => `${entry.action} ${entry.from}>${entry.to}`), [
      "player.activate onboarding>active", "player.pause active>paused", "player.unpause paused>active", "player.pause active>paused", "player.complete paused>completed", "player.renew completed>active", "player.complete active>completed",
    ]);
    const [pauseAudit] = await audits(database, "player.pause");
    assert.deepEqual([pauseAudit.actor_user_id, pauseAudit.affected_user_id, pauseAudit.metadata.contactId, pauseAudit.metadata.reason], ["admin-1", "admin-1", "c1", "Injured"]);
    assert.ok((await database.prepare("SELECT last_write_id FROM player_contacts WHERE contact_id = 'c1'").first<{ last_write_id: string }>())?.last_write_id, "last_write_id is stamped");
    assert.equal(fetches, 0, "no GHL call");
  } finally { await proxy.dispose(); }
});

test("a malformed list_json does not block an action: the name falls back to the first and last name", async () => {
  const { proxy, database } = await importWorld();
  try {
    await player(database, "c1", "active");
    await database.prepare("UPDATE player_contacts SET list_json = '{broken' WHERE contact_id = 'c1'").run();
    assert.deepEqual(await runPlayerWorkflow(database, ADMIN, "c1", "complete"), { id: "c1", name: "Ann Player", action: "complete", status: "completed" });
    assert.deepEqual(await statuses(database), { c1: "completed" });
  } finally { await proxy.dispose(); }
});

test("a pause over an open pre-release portal pause keeps one open row and takes the new reason", async () => {
  const { proxy, database } = await importWorld();
  try {
    await player(database, "c1", "active");
    await database.prepare("INSERT INTO player_pause(id,contact_id,reason,actor_user_id) VALUES ('old','c1','Old reason','admin-1')").run();
    await runPlayerWorkflow(database, ADMIN, "c1", "pause", "New reason");
    assert.deepEqual(await openPauses(database), { c1: "New reason" });
    assert.equal(await count(database, "player_pause"), 1);
  } finally { await proxy.dispose(); }
});

test("refusals: 409 from a wrong status, 400 for a missing reason, 404 without a row; nothing is written", async () => {
  const { proxy, database } = await importWorld();
  try {
    await player(database, "c-on", "onboarding"); await player(database, "c-act", "active"); await player(database, "c-done", "completed");
    const refused = async (id: string, action: WorkflowAction, reason?: string) => (await fail(runPlayerWorkflow(database, ADMIN, id, action, reason)) as WorkflowError).status;
    assert.equal(await refused("c-on", "pause", "why"), 409);
    assert.equal(await refused("c-on", "complete"), 409);
    assert.equal(await refused("c-act", "activate"), 409);
    assert.equal(await refused("c-act", "unpause"), 409);
    assert.equal(await refused("c-act", "renew"), 409);
    assert.equal(await refused("c-done", "pause", "why"), 409);
    assert.equal(await refused("c-act", "pause"), 400);
    assert.equal(await refused("c-act", "pause", "   "), 400);
    assert.equal(await refused("c-act", "pause", "x".repeat(1001)), 400);
    assert.equal(await refused("nobody", "activate"), 404, "a contact with no player_contacts row");
    assert.deepEqual(await statuses(database), { "c-act": "active", "c-done": "completed", "c-on": "onboarding" });
    assert.equal(await count(database, "player_pause") + await count(database, "audit_events"), 0);
  } finally { await proxy.dispose(); }
});

/** A D1 whose batch first runs `before` (another request's write landing between this one's read and its batch). */
const interleaved = (database: D1Database, before: () => Promise<unknown>) => ({
  prepare: database.prepare.bind(database), exec: database.exec.bind(database),
  batch: async (statements: D1PreparedStatement[]) => { await before(); return database.batch(statements); },
}) as unknown as D1Database;

test("the from-status no longer holds at the batch: 409, and no pause or audit is written", async () => {
  const { proxy, database } = await importWorld();
  try {
    await player(database, "c1", "active");
    const moved = interleaved(database, () => database.prepare("UPDATE player_contacts SET status = 'completed' WHERE contact_id = 'c1'").run());
    const error = await fail(runPlayerWorkflow(moved, ADMIN, "c1", "pause", "Injured")) as WorkflowError;
    assert.deepEqual([error.status, error.message], [409, WORKFLOW_RACE]);
    assert.deepEqual(await statuses(database), { c1: "completed" });
    assert.equal(await count(database, "player_pause") + await count(database, "audit_events"), 0);
  } finally { await proxy.dispose(); }
});

test("pause racing complete on the same player: one succeeds, the other gets 409, and the audit's from is the real prior status", async () => {
  const { proxy, database } = await importWorld();
  try {
    await player(database, "c1", "active");
    // Both requests read "active" before either batch runs; the batches then run one after the other.
    let waiting = 0, release!: () => void;
    const bothRead = new Promise<void>(resolve => { release = resolve; });
    const gated = interleaved(database, async () => { if (++waiting === 2) release(); await bothRead; });
    const outcomes = await Promise.allSettled([runPlayerWorkflow(gated, ADMIN, "c1", "pause", "Injured"), runPlayerWorkflow(gated, ADMIN, "c1", "complete")]);
    const won = outcomes.filter(outcome => outcome.status === "fulfilled"), lost = outcomes.filter(outcome => outcome.status === "rejected");
    assert.equal(won.length, 1); assert.equal(lost.length, 1);
    assert.equal(((lost[0] as PromiseRejectedResult).reason as WorkflowError).status, 409);
    const winner = (won[0] as PromiseFulfilledResult<{ action: WorkflowAction; status: PlayerTab }>).value;
    assert.deepEqual(await statuses(database), { c1: winner.status });
    const entries = await workflowAudits(database);
    assert.deepEqual(entries.map(entry => [entry.action, entry.from, entry.to]), [[`player.${winner.action}`, "active", winner.status]], "one audit row, from the real prior status");
    assert.deepEqual(await openPauses(database), winner.action === "pause" ? { c1: "Injured" } : {}, "the loser's pause statement changed nothing");
  } finally { await proxy.dispose(); }
});

test("POST /api/players/[id]/workflow: activate through the route on D1, same-origin, admin only, no GHL call", async () => {
  const { proxy, database, files } = await importWorld();
  try {
    fetches = 0;
    await player(database, "c1", "onboarding");
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
      const call = (body: unknown, cookie: string, origin?: string) => workflowRoute(routeRequest("/api/players/c1/workflow", body, cookie, "POST", origin), { params: Promise.resolve({ id: "c1" }) });
      assert.equal((await call({ action: "activate" }, "")).status, 401);
      assert.equal((await call({ action: "activate" }, staff)).status, 403);
      assert.equal((await call({ action: "activate" }, admin, "https://evil.test")).status, 403);
      assert.equal((await call({ action: "promote" }, admin)).status, 400);
      const ok = await call({ action: "activate" }, admin);
      assert.equal(ok.status, 200);
      assert.deepEqual(await ok.json(), { id: "c1", name: "Ann Player", action: "activate", status: "active" });
      const again = await call({ action: "activate" }, admin);
      assert.equal(again.status, 409, "already active");
      assert.deepEqual(await statuses(database), { c1: "active" });
    });
    assert.equal(fetches, 0, "no GHL call");
  } finally { await proxy.dispose(); }
});

test("migration 0006 is additive and allows one open pause per contact", async () => {
  const { proxy, database } = await importWorld();
  try {
    const sql = await readFile(resolve("migrations/0006_player_pause.sql"), "utf8");
    assert.doesNotMatch(sql, /\b(DROP|ALTER|DELETE)\b/i);
    await database.prepare("INSERT INTO player_pause(id,contact_id,reason,actor_user_id) VALUES ('a','c9','r','admin-1')").run();
    await assert.rejects(database.prepare("INSERT INTO player_pause(id,contact_id,reason,actor_user_id) VALUES ('b','c9','r2','admin-1')").run());
    await database.prepare("UPDATE player_pause SET resumed_at=CURRENT_TIMESTAMP WHERE id='a'").run();
    await database.prepare("INSERT INTO player_pause(id,contact_id,reason,actor_user_id) VALUES ('b','c9','r2','admin-1')").run();
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM player_pause WHERE contact_id='c9'").first<{ n: number }>())?.n, 2);
  } finally { await proxy.dispose(); }
});
