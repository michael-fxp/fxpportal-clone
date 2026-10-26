import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getPlatformProxy } from "wrangler";
import { planWorkflow } from "../src/lib/players";
import { resetFieldCache } from "../src/server/ghl";
import { openPauseReasons, runPlayerWorkflow, WorkflowError, workflowDenied } from "../src/server/player-workflow";

const BASE = "https://services.leadconnectorhq.com";
const fields = [{ id: "ps", name: "Program Status", fieldKey: "contact.program_status" }];

type Call = { method: string; path: string; body?: Record<string, unknown> };
/** Mocked GHL: serves one contact and records every call. No request ever leaves the process. */
function mockGhl(contact: Record<string, unknown> | null, options: { failOn?: (call: Call) => number | undefined } = {}) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    const call: Call = { method: init?.method ?? "GET", path: String(input).replace(BASE, ""), body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const failure = options.failOn?.(call);
    if (failure) return new Response("secret upstream details", { status: failure });
    if (call.path.startsWith("/locations/")) return Response.json({ customFields: fields });
    if (call.method === "GET") return contact ? Response.json({ contact }) : new Response("missing", { status: 404 });
    return Response.json({ succeeded: true });
  }) as unknown as typeof fetch;
  return { calls, config: { token: "t", locationId: "l", contactType: "customer", fetchImpl } };
}
const writes = (calls: Call[]) => calls.filter(call => call.method !== "GET" && !call.path.startsWith("/locations/")).map(call => `${call.method} ${call.path.replace("/contacts/c1", "")} ${JSON.stringify(call.body)}`);
const player = (tags: string[], status?: string) => ({ id: "c1", type: "customer", contactName: "Ann Player", tags, customFields: status ? [{ id: "ps", value: status }] : [] });

async function setup() {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: resolve("wrangler.jsonc"), persist: false });
  const database = proxy.env.DB;
  for (const filename of (await readdir(resolve("migrations"))).filter(name => name.endsWith(".sql")).sort()) {
    const sql = await readFile(resolve("migrations", filename), "utf8");
    await database.batch(sql.replace(/--[^\n]*/g, "").split(";").map(s => s.trim()).filter(Boolean).map(s => database.prepare(s)));
  }
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required) VALUES ('u1','U','u@example.test','admin','active',1,'x',0)").run();
  return { proxy, database };
}

test("planWorkflow applies the plan's preconditions and stays retry-safe", () => {
  assert.deepEqual(planWorkflow("complete", ["shortlist_completed", "program_paused"], "Pause"), { addTags: ["program_completed"], removeTags: ["program_paused"], programStatus: "" });
  assert.deepEqual(planWorkflow("complete", ["shortlist_completed"], ""), { addTags: ["program_completed"], removeTags: [], programStatus: undefined });
  assert.match(String(planWorkflow("complete", [], "").error), /shortlist_completed/);
  assert.match(String(planWorkflow("complete", ["shortlist_completed", "program_completed"], "").error), /already completed/);
  assert.deepEqual(planWorkflow("pause", ["shortlist_completed"], ""), { addTags: ["program_paused"], removeTags: [], programStatus: "Pause" });
  assert.deepEqual(planWorkflow("pause", ["shortlist_completed", "program_paused"], ""), { addTags: [], removeTags: [], programStatus: "Pause" }, "finishes a half-applied pause");
  assert.match(String(planWorkflow("pause", ["shortlist_completed", "program_paused"], "Pause").error), /already paused/);
  assert.match(String(planWorkflow("pause", ["shortlist_completed", "program_completed"], "").error), /renewed/);
  assert.deepEqual(planWorkflow("unpause", ["program_paused"], "Pause"), { addTags: [], removeTags: ["program_paused"], programStatus: "" });
  assert.deepEqual(planWorkflow("unpause", [], "Pause"), { addTags: [], removeTags: [], programStatus: "" });
  assert.match(String(planWorkflow("unpause", ["shortlist_completed"], "").error), /not paused/);
  assert.deepEqual(planWorkflow("renew", ["program_completed"], ""), { addTags: [], removeTags: ["program_completed"] });
  assert.match(String(planWorkflow("renew", ["shortlist_completed"], "").error), /not completed/);
});

test("401 without a session, 403 for anyone but an active admin", async () => {
  assert.equal(workflowDenied(null)?.status, 401);
  assert.equal(workflowDenied({ status: "disabled", role: "admin" })?.status, 401);
  assert.equal(workflowDenied({ status: "active", role: "staff" })?.status, 403);
  assert.equal(workflowDenied({ status: "active", role: "closer" })?.status, 403, "closers have no Players access");
  assert.equal(workflowDenied({ status: "active", role: "admin", mustChangePassword: true })?.status, 403);
  assert.equal(workflowDenied({ status: "active", role: "admin" }), null);
});

test("each action writes the planned GHL calls, then D1; pause reason is kept and closed on unpause", async () => {
  const { proxy, database } = await setup();
  try {
    const actor = { id: "u1" };
    resetFieldCache();
    let ghl = mockGhl(player(["pro_pathway", "shortlist_completed"]));
    await runPlayerWorkflow(ghl.config, database, actor, "c1", "pause", "  Injured  ");
    assert.deepEqual(writes(ghl.calls), ['POST /tags {"tags":["program_paused"]}', 'PUT  {"customFields":[{"id":"ps","value":"Pause"}]}']);
    assert.deepEqual(await openPauseReasons(database, ["c1", "c2"]), { c1: "Injured" });

    resetFieldCache();
    ghl = mockGhl(player(["shortlist_completed", "program_paused"], "Pause"));
    await runPlayerWorkflow(ghl.config, database, actor, "c1", "unpause");
    assert.deepEqual(writes(ghl.calls), ['DELETE /tags {"tags":["program_paused"]}', 'PUT  {"customFields":[{"id":"ps","value":""}]}']);
    assert.deepEqual(await openPauseReasons(database, ["c1"]), {});
    const row = await database.prepare("SELECT reason, resumed_at, actor_user_id, resumed_by_user_id FROM player_pause WHERE contact_id='c1'").first<Record<string, string>>();
    assert.equal(row?.reason, "Injured"); assert.ok(row?.resumed_at); assert.equal(row?.resumed_by_user_id, "u1");

    resetFieldCache();
    ghl = mockGhl(player(["shortlist_completed"]));
    await runPlayerWorkflow(ghl.config, database, actor, "c1", "complete");
    assert.deepEqual(writes(ghl.calls), ['POST /tags {"tags":["program_completed"]}']);

    resetFieldCache();
    ghl = mockGhl(player(["shortlist_completed", "program_completed"]));
    await runPlayerWorkflow(ghl.config, database, actor, "c1", "renew");
    assert.deepEqual(writes(ghl.calls), ['DELETE /tags {"tags":["program_completed"]}']);

    const audit = await database.prepare("SELECT action FROM audit_events ORDER BY created_at, rowid").all<{ action: string }>();
    assert.deepEqual(audit.results.map(entry => entry.action), ["player.pause", "player.unpause", "player.complete", "player.renew"]);
  } finally { await proxy.dispose(); }
});

test("completing a paused player lifts the pause; a repeated pause updates the open row", async () => {
  const { proxy, database } = await setup();
  try {
    resetFieldCache();
    await runPlayerWorkflow(mockGhl(player(["shortlist_completed"])).config, database, { id: "u1" }, "c1", "pause", "First");
    resetFieldCache();
    await runPlayerWorkflow(mockGhl(player(["shortlist_completed", "program_paused"])).config, database, { id: "u1" }, "c1", "pause", "Second");
    assert.deepEqual(await openPauseReasons(database, ["c1"]), { c1: "Second" });
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM player_pause").first<{ n: number }>())?.n, 1);
    resetFieldCache();
    const ghl = mockGhl(player(["shortlist_completed", "program_paused"], "Pause"));
    await runPlayerWorkflow(ghl.config, database, { id: "u1" }, "c1", "complete");
    assert.deepEqual(writes(ghl.calls), ['POST /tags {"tags":["program_completed"]}', 'DELETE /tags {"tags":["program_paused"]}', 'PUT  {"customFields":[{"id":"ps","value":""}]}']);
    assert.deepEqual(await openPauseReasons(database, ["c1"]), {});
  } finally { await proxy.dispose(); }
});

test("preconditions answer 409, a missing reason 400, an unknown or wrong-type contact 404, all without GHL writes or D1 rows", async () => {
  const { proxy, database } = await setup();
  try {
    const attempt = async (contact: Record<string, unknown> | null, action: "complete" | "pause" | "unpause" | "renew", reason?: string) => {
      resetFieldCache();
      const ghl = mockGhl(contact);
      const error = await runPlayerWorkflow(ghl.config, database, { id: "u1" }, "c1", action, reason).then(() => undefined, (failure: unknown) => failure);
      assert.ok(error instanceof WorkflowError, `${action} should fail`);
      assert.deepEqual(writes(ghl.calls), []);
      return { status: error.status, calls: ghl.calls.length };
    };
    assert.equal((await attempt(player(["pro_pathway"]), "complete")).status, 409);
    assert.equal((await attempt(player(["pro_pathway"]), "pause", "why")).status, 409);
    assert.equal((await attempt(player(["shortlist_completed"]), "unpause")).status, 409);
    assert.equal((await attempt(player(["shortlist_completed"]), "renew")).status, 409);
    assert.deepEqual(await attempt(player(["shortlist_completed"]), "pause"), { status: 400, calls: 0 }, "no reason: rejected before GHL is contacted");
    assert.equal((await attempt(player(["shortlist_completed"]), "pause", "   ")).status, 400);
    assert.equal((await attempt(player(["shortlist_completed"]), "pause", "x".repeat(1001))).status, 400);
    assert.equal((await attempt(null, "complete")).status, 404);
    assert.equal((await attempt({ ...player(["shortlist_completed"]), type: "lead" }, "complete")).status, 404);
    assert.equal((await database.prepare("SELECT (SELECT COUNT(*) FROM player_pause)+(SELECT COUNT(*) FROM audit_events) n").first<{ n: number }>())?.n, 0);
  } finally { await proxy.dispose(); }
});

test("a GHL failure leaves no D1 write and the client sees only a generic message", async () => {
  const { proxy, database } = await setup();
  try {
    for (const failOn of [(call: Call) => call.method === "POST" && call.path.endsWith("/tags") ? 403 : undefined, (call: Call) => call.method === "PUT" ? 403 : undefined]) {
      resetFieldCache();
      const ghl = mockGhl(player(["shortlist_completed"]), { failOn });
      const error = await runPlayerWorkflow(ghl.config, database, { id: "u1" }, "c1", "pause", "Injured").then(() => undefined, (failure: unknown) => failure) as Error & { status: number };
      assert.ok(error, "must fail");
      assert.equal(error.status, 502);
      assert.doesNotMatch(error.message, /secret|upstream|403/);
      assert.equal((await database.prepare("SELECT (SELECT COUNT(*) FROM player_pause)+(SELECT COUNT(*) FROM audit_events) n").first<{ n: number }>())?.n, 0);
    }
  } finally { await proxy.dispose(); }
});

test("write requests retry on 429/5xx and then succeed", async () => {
  const { proxy, database } = await setup();
  try {
    resetFieldCache();
    let tagAttempts = 0;
    const ghl = mockGhl(player(["program_completed", "shortlist_completed"]), { failOn: call => call.path.endsWith("/tags") && ++tagAttempts === 1 ? 429 : undefined });
    await runPlayerWorkflow(ghl.config, database, { id: "u1" }, "c1", "renew");
    assert.equal(tagAttempts, 2);
  } finally { await proxy.dispose(); }
});

test("migration 0006 is additive and allows one open pause per contact", async () => {
  const { proxy, database } = await setup();
  try {
    const sql = await readFile(resolve("migrations/0006_player_pause.sql"), "utf8");
    assert.doesNotMatch(sql, /\b(DROP|ALTER|DELETE)\b/i);
    await database.prepare("INSERT INTO player_pause(id,contact_id,reason,actor_user_id) VALUES ('a','c9','r','u1')").run();
    await assert.rejects(database.prepare("INSERT INTO player_pause(id,contact_id,reason,actor_user_id) VALUES ('b','c9','r2','u1')").run());
    await database.prepare("UPDATE player_pause SET resumed_at=CURRENT_TIMESTAMP WHERE id='a'").run();
    await database.prepare("INSERT INTO player_pause(id,contact_id,reason,actor_user_id) VALUES ('b','c9','r2','u1')").run();
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM player_pause WHERE contact_id='c9'").first<{ n: number }>())?.n, 2);
  } finally { await proxy.dispose(); }
});
