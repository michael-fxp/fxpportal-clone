import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { DEAD_LETTER_QUEUE, DELTA_OVERLAP_MS, FULL_HOUR_UTC, MAX_PAGES, STALE_AFTER_MS, cronMode, handleBatch, parseMessage, processMessage, retryDelay, startRun } from "../src/indexer";
import { GhlFailure } from "../src/ghl";
import worker from "../src/index";
import type { Env } from "../src/types";
import { captureLog, contacts, drain, fakeGhl, fakeQueue, openEngineDb, testEnv } from "./helpers";

// The cron handler reads the real clock, so the fixed test time starts at the real now (a literal date made the overlap test fail more than two hours later).
const T0 = Date.now();
type Run = { id: string; trigger: string; status: string; pages_done: number; contacts_indexed: number; failures: number; started_at: number; finished_at: number | null };
const runs = async (database: D1Database) => (await database.prepare("SELECT * FROM search_index_runs ORDER BY started_at, rowid").all<Run>()).results;
const rows = async (database: D1Database) => (await database.prepare("SELECT id, first_name, last_name, email, first_name_lc, last_name_lc, email_lc, run_id FROM search_contact ORDER BY id").all<Record<string, string>>()).results;
const count = async (database: D1Database) => (await database.prepare("SELECT COUNT(*) AS n FROM search_contact").first<{ n: number }>())!.n;
/** Rows an earlier run left behind, as the previous hour's finalize would have. */
async function seedOld(database: D1Database, ids: string[], runId = "old-run") {
  await database.batch(ids.map(id => database.prepare("INSERT INTO search_contact (id, first_name, last_name, email, first_name_lc, last_name_lc, email_lc, run_id) VALUES (?, 'Old', 'Name', 'old@example.com', 'old', 'name', 'old@example.com', ?)").bind(id, runId)));
}

async function setup(total: number, ghlOptions: { total?: boolean; searchAfter?: boolean; maxPage?: number } = {}) {
  const { proxy, database } = await openEngineDb();
  const queue = fakeQueue(), env = testEnv(database, queue), ghl = fakeGhl(contacts(total), ghlOptions);
  return { proxy, database, queue, env, ghl, deps: { fetchImpl: ghl.fetchImpl, now: () => T0 } };
}
const scheduled = (env: Env) => worker.scheduled({ cron: "0 * * * *", scheduledTime: T0, noRetry() {} } as ScheduledController, env);

test("a run pages through GHL one page per message, chains the cursor, and finalizes after the last page", async () => {
  const { proxy, database, queue, env, ghl, deps } = await setup(250);
  try {
    const started = await startRun(env, "cron", T0);
    assert.ok(started);
    assert.deepEqual(queue.sent, [{ runId: started.runId, cursor: null }], "the start sends the first message with no cursor and does no paging itself");
    assert.equal(ghl.calls.length, 0);
    const outcomes = await drain(env, queue, deps);
    assert.deepEqual(outcomes.map(outcome => outcome.body), [
      { runId: started.runId, cursor: null }, { runId: started.runId, cursor: 2 }, { runId: started.runId, cursor: 3 }, { runId: started.runId, finalize: true },
    ], "four messages: three pages and the finalize");
    assert.ok(outcomes.every(outcome => outcome.result === "ack"));
    assert.deepEqual(ghl.pages(), [1, 2, 3], "one GHL call per page, in order");
    for (const call of ghl.calls) {
      assert.equal(call.url, "https://services.leadconnectorhq.com/contacts/search");
      assert.equal(call.body.pageLimit, 100);
      assert.equal(call.body.locationId, "loc-1");
      assert.deepEqual(call.body.filters, [{ group: "OR", filters: [{ field: "type", operator: "eq", value: "customer" }, { field: "type", operator: "eq", value: "lead" }] }],
        "contacts of the configured type, lowercased as the portal does, or Lead");
      assert.equal(call.headers.Authorization, "Bearer ghl-token");
    }
    assert.equal(await count(database), 250);
    const [run] = await runs(database);
    assert.deepEqual({ status: run.status, pages: run.pages_done, indexed: run.contacts_indexed, failures: run.failures, trigger: run.trigger }, { status: "done", pages: 3, indexed: 250, failures: 0, trigger: "cron" });
    assert.equal(run.finished_at, T0);
  } finally { await proxy.dispose(); }
});

test("past page 1 a run follows GHL's searchAfter cursor, so a list over GHL's 10,000-result page limit loads in full", async () => {
  const { proxy, database, queue, env, ghl, deps } = await setup(250, { searchAfter: true, maxPage: 1 });
  try {
    const started = await startRun(env, "cron", T0);
    assert.ok(started);
    const outcomes = await drain(env, queue, deps);
    assert.ok(outcomes.every(outcome => outcome.result === "ack"), "no page is refused: only page 1 goes by number");
    assert.deepEqual(outcomes.map(outcome => outcome.body), [
      { runId: started.runId, cursor: null }, { runId: started.runId, cursor: 2, after: [99, "c100"] }, { runId: started.runId, cursor: 3, after: [199, "c200"] },
      { runId: started.runId, finalize: true },
    ]);
    assert.deepEqual(ghl.calls.map(call => [call.body.page, call.body.searchAfter]), [[1, undefined], [undefined, [99, "c100"]], [undefined, [199, "c200"]]]);
    assert.equal(await count(database), 250);
    const [run] = await runs(database);
    assert.deepEqual([run.status, run.pages_done, run.contacts_indexed], ["done", 3, 250]);
  } finally { await proxy.dispose(); }
});

test("a message's searchAfter must be a short list of strings and numbers", () => {
  assert.deepEqual(parseMessage({ runId: "r", cursor: 2, after: [5, "c6"] }), { runId: "r", cursor: 2, after: [5, "c6"] });
  for (const after of [[], "c6", [{}], [1, 2, 3, 4, 5], [Number.NaN]]) assert.equal(parseMessage({ runId: "r", cursor: 2, after }), undefined);
});

test("a delta run loads only what GHL changed since the last good run (less an overlap) and deletes nothing; with no good run it is a full load", async () => {
  const { proxy, database, queue, env, ghl, deps } = await setup(150);
  try {
    const first = (await startRun(env, "cron", T0, "delta"))!;
    await drain(env, queue, deps);
    assert.deepEqual((await runs(database)).map(run => [run.id, run.status]), [[first.runId, "done"]]);
    assert.equal((await database.prepare("SELECT mode FROM search_index_runs").first<{ mode: string }>())!.mode, "full", "no good run yet: the delta became a full load");
    assert.ok(ghl.calls.every(call => (call.body.filters as unknown[]).length === 1), "a full load has the type filter only");
    await seedOld(database, ["gone-in-ghl"], first.runId);
    ghl.calls.length = 0;
    const later = T0 + 3_600_000, delta = (await startRun(env, "cron", later, "delta"))!;
    await drain(env, queue, { ...deps, now: () => later });
    const filters = ghl.calls[0]!.body.filters as unknown[];
    assert.deepEqual(filters[1], { field: "dateUpdated", operator: "range", value: { gte: new Date(T0 - DELTA_OVERLAP_MS).toISOString() } }, "changed since the last good run started, less the overlap");
    const run = (await runs(database)).find(row => row.id === delta.runId)!;
    assert.equal(run.status, "done");
    assert.equal(await count(database), 151, "a delta deletes nothing: the row the full load kept is still there");
  } finally { await proxy.dispose(); }
});

test("a delta that finds no changed contact is done, not failed", async () => {
  const { proxy, database, queue, env, deps } = await setup(0);
  try {
    await seedOld(database, ["kept"]);
    await database.prepare("INSERT INTO search_index_runs (id, \"trigger\", started_at, finished_at, status) VALUES ('good', 'cron', ?, ?, 'done')").bind(T0 - 3_600_000, T0 - 3_000_000).run();
    const delta = (await startRun(env, "cron", T0, "delta"))!;
    await drain(env, queue, deps);
    const run = (await runs(database)).find(row => row.id === delta.runId)!;
    assert.deepEqual([run.status, run.contacts_indexed], ["done", 0]);
    assert.equal(await count(database), 1);
  } finally { await proxy.dispose(); }
});

test("the cron is a full load at the nightly hour and a delta every other hour", () => {
  assert.equal(cronMode(Date.UTC(2026, 11, 18, FULL_HOUR_UTC, 0)), "full");
  assert.equal(cronMode(Date.UTC(2026, 11, 18, (FULL_HOUR_UTC + 1) % 24, 0)), "delta");
});

test("plan 0081: a full run makes one kind of GHL call, POST /contacts/search; staging has no read-only switch here because it needs none", async () => {
  const { proxy, env, queue, ghl, deps } = await setup(250);
  try {
    assert.ok(await startRun(env, "seed", T0));
    await drain(env, queue, deps);
    assert.ok(ghl.calls.length > 0);
    assert.deepEqual([...new Set(ghl.calls.map(call => `${call.method} ${call.url}`))], ["POST https://services.leadconnectorhq.com/contacts/search"]);
  } finally { await proxy.dispose(); }
  const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => { const full = join(dir, name); return statSync(full).isDirectory() ? walk(full) : /\.ts$/.test(name) ? [full] : []; });
  assert.deepEqual(walk(resolve("src")).filter(file => readFileSync(file, "utf8").includes("services.leadconnectorhq.com")).map(file => file.slice(resolve(".").length + 1)), ["src/ghl.ts"], "the host appears in one file");
});

test("the last page is the one that reaches GHL's total, or a short one when GHL gives no total", async () => {
  const exact = await setup(200);
  try {
    await startRun(exact.env, "cron", T0);
    await drain(exact.env, exact.queue, exact.deps);
    assert.deepEqual(exact.ghl.pages(), [1, 2], "200 contacts of a 200 total: page 2 is the last, so no third call");
    assert.equal(await count(exact.database), 200);
  } finally { await exact.proxy.dispose(); }
  const blind = await setup(200, { total: false });
  try {
    await startRun(blind.env, "cron", T0);
    await drain(blind.env, blind.queue, blind.deps);
    assert.deepEqual(blind.ghl.pages(), [1, 2, 3], "without a total a full page is followed by one more; the empty page ends the run");
    assert.equal(await count(blind.database), 200);
    assert.equal((await runs(blind.database))[0].status, "done");
  } finally { await blind.proxy.dispose(); }
});

test("a contact is stored trimmed with lowercase copies; one with no id, or neither name nor email, is skipped", async () => {
  const { proxy, database, queue, env, deps } = await setup(0);
  try {
    const ghl = fakeGhl([
      { id: "a", firstName: "  Maria ", lastName: "LOPEZ", email: " Maria@Example.COM " }, { id: "b", firstName: "", lastName: "", email: "" }, { id: "", firstName: "No", lastName: "Id" },
      { id: "c", email: "only@example.com" }, { id: "d", firstName: "Dee" },
    ]);
    await startRun(env, "cron", T0);
    await drain(env, queue, { ...deps, fetchImpl: ghl.fetchImpl });
    const stored = await rows(database), run = (await runs(database))[0];
    assert.deepEqual(stored.map(row => row.id), ["a", "c", "d"]);
    assert.deepEqual(stored[0], { id: "a", first_name: "Maria", last_name: "LOPEZ", email: "Maria@Example.COM", first_name_lc: "maria", last_name_lc: "lopez", email_lc: "maria@example.com", run_id: run.id });
    assert.equal(run.contacts_indexed, 3);
  } finally { await proxy.dispose(); }
});

test("loading a page twice leaves one row per contact with the newest values and the run id", async () => {
  const { proxy, database, queue, env, deps } = await setup(0);
  try {
    const started = (await startRun(env, "cron", T0))!;
    queue.sent.length = 0;
    const first = fakeGhl([{ id: "a", firstName: "Ann", lastName: "Old", email: "ann@example.com" }, { id: "b", firstName: "Bo", lastName: "Two" }]);
    await processMessage(env, { runId: started.runId, cursor: null }, { ...deps, fetchImpl: first.fetchImpl });
    const second = fakeGhl([{ id: "a", firstName: "Ann", lastName: "New", email: "ann.new@example.com" }, { id: "b", firstName: "Bo", lastName: "Two" }]);
    await processMessage(env, { runId: started.runId, cursor: null }, { ...deps, fetchImpl: second.fetchImpl });
    const stored = await rows(database);
    assert.equal(stored.length, 2, "no duplicates");
    assert.deepEqual([stored[0].last_name, stored[0].email, stored[0].last_name_lc, stored[0].run_id], ["New", "ann.new@example.com", "new", started.runId], "the second load overwrote the first");
    const [run] = await runs(database);
    assert.deepEqual([run.pages_done, run.contacts_indexed], [1, 2], "the progress is set, not added to: still one page and two contacts");
  } finally { await proxy.dispose(); }
});

test("finalize deletes the contacts GHL no longer has and keeps the rest, stamped with the new run", async () => {
  const { proxy, database, queue, env, deps } = await setup(3);
  try {
    await seedOld(database, ["c001", "c002", "gone-1", "gone-2"]);
    const started = (await startRun(env, "cron", T0))!;
    await drain(env, queue, deps);
    const stored = await rows(database);
    assert.deepEqual(stored.map(row => row.id), ["c001", "c002", "c003"], "gone-1 and gone-2 were not in GHL this time");
    assert.ok(stored.every(row => row.run_id === started.runId));
    assert.equal(stored[0].first_name, "First001", "a kept contact has GHL's current values");
  } finally { await proxy.dispose(); }
});

test("nothing is deleted before the finalize message: old and new rows serve together while pages load", async () => {
  const { proxy, database, queue, env, deps } = await setup(250);
  try {
    await seedOld(database, ["gone-1", "c001"]);
    const started = (await startRun(env, "cron", T0))!;
    const step = async () => { const body = queue.sent.shift()!; await processMessage(env, body, deps); };
    await step(); // page 1
    await step(); // page 2
    assert.deepEqual(queue.sent, [{ runId: started.runId, cursor: 3 }], "page 3 is next; the finalize has not been sent");
    assert.equal((await rows(database)).some(row => row.id === "gone-1"), true, "the old contact is still searchable");
    assert.equal(await count(database), 201, "200 loaded (c001 replaced the old row) plus gone-1");
    assert.equal((await runs(database))[0].status, "running");
    await step(); // page 3 sends the finalize
    assert.deepEqual(queue.sent, [{ runId: started.runId, finalize: true }]);
    assert.equal(await count(database), 251, "still not deleted: the finalize has not run");
    await step();
    assert.equal(await count(database), 250);
    assert.equal((await runs(database))[0].status, "done");
  } finally { await proxy.dispose(); }
});

test("a failed page is retried after a delay and the run still finishes; failures are counted", async () => {
  const { proxy, database, queue, env, ghl, deps } = await setup(250);
  try {
    ghl.fail.set(2, { status: 503, times: 1 });
    const started = (await startRun(env, "cron", T0))!;
    const { value: outcomes } = await captureLog(() => drain(env, queue, deps));
    const retried = outcomes.filter(outcome => outcome.result === "retry");
    assert.equal(retried.length, 1);
    assert.deepEqual(retried[0].body, { runId: started.runId, cursor: 2 });
    assert.equal(retried[0].delaySeconds, 30, "the first retry waits 30 seconds");
    assert.deepEqual(ghl.pages(), [1, 2, 2, 3], "page 2 was asked for twice");
    assert.equal(await count(database), 250, "no page lost, none doubled");
    const [run] = await runs(database);
    assert.deepEqual([run.status, run.failures, run.pages_done], ["done", 1, 3]);
  } finally { await proxy.dispose(); }
});

test("a 429 is retried after the Retry-After seconds; the wait doubles from 30 seconds for other failures and is capped", async () => {
  const { proxy, queue, env, ghl, deps } = await setup(150);
  try {
    ghl.fail.set(1, { status: 429, headers: { "retry-after": "7" }, times: 1 });
    ghl.fail.set(2, { status: 500, times: 3 });
    await startRun(env, "cron", T0);
    const { value: outcomes } = await captureLog(() => drain(env, queue, deps, { maxRetries: 3 }));
    assert.deepEqual(outcomes.filter(outcome => outcome.result === "retry").map(outcome => outcome.delaySeconds), [7, 30, 60, 120], "Retry-After 7, then 30, 60 and 120 seconds");
    assert.equal((outcomes.at(-1)!.body as { finalize?: boolean }).finalize, true, "the fourth try of page 2 got through and the run finalized");
  } finally { await proxy.dispose(); }
  assert.equal(retryDelay(new GhlFailure(true, 429, 99999), 1), 3600, "a Retry-After beyond an hour is capped at an hour");
  assert.equal(retryDelay(new GhlFailure(true, 429, 0), 1), 1, "and is at least one second");
  assert.equal(retryDelay(new Error("d1"), 20), 900, "the doubling stops at 15 minutes");
});

test("a message that fails every retry goes to the dead-letter queue, which marks the run failed; the previous contents keep serving", async () => {
  const { proxy, database, queue, env, ghl, deps } = await setup(250);
  try {
    await seedOld(database, ["old-1", "old-2"]);
    ghl.fail.set(2, { status: 502, times: 99 });
    const started = (await startRun(env, "cron", T0))!;
    const { value: outcomes } = await captureLog(() => drain(env, queue, deps));
    const page2 = outcomes.filter(outcome => (outcome.body as { cursor?: number }).cursor === 2);
    assert.equal(page2.filter(outcome => outcome.queue === "portal-search-engine-queue").length, 4, "the first try and three retries");
    assert.deepEqual(outcomes.at(-1), { body: { runId: started.runId, cursor: 2 }, queue: DEAD_LETTER_QUEUE, attempt: 1, result: "ack", delaySeconds: undefined }, "then the dead-letter queue got it");
    const [run] = await runs(database);
    assert.equal(run.status, "failed");
    assert.equal(run.failures, 4);
    assert.ok(run.finished_at);
    assert.equal((await rows(database)).filter(row => row.run_id === "old-run").length, 2, "the old rows were never deleted");
    assert.equal(queue.sent.some(message => message.finalize), false, "the run never finalized");
  } finally { await proxy.dispose(); }
});

test("a refused token (401) fails the run at once: no retry, the message is acknowledged, the old rows stay", async () => {
  const { proxy, database, queue, env, ghl, deps } = await setup(10);
  try {
    await seedOld(database, ["old-1"]);
    ghl.fail.set(1, { status: 401, times: 99 });
    await startRun(env, "cron", T0);
    const { value: outcomes, lines } = await captureLog(() => drain(env, queue, deps));
    assert.deepEqual(outcomes.map(outcome => outcome.result), ["ack"]);
    assert.deepEqual((await runs(database)).map(run => [run.status, run.failures]), [["failed", 1]]);
    assert.equal(await count(database), 1);
    assert.ok(lines.some(line => line.includes("index_ghl_401")));
    assert.ok(lines.every(line => !line.includes("upstream details") && !line.includes("ghl-token")), "nothing GHL said and no token in the log");
  } finally { await proxy.dispose(); }
});

test("missing GHL settings fail the run instead of retrying", async () => {
  const { proxy, database, queue, deps } = await setup(10);
  try {
    const env = testEnv(database, queue, { GHL_PRIVATE_TOKEN: "" });
    await startRun(env, "cron", T0);
    const { value: outcomes } = await captureLog(() => drain(env, queue, deps));
    assert.deepEqual(outcomes.map(outcome => outcome.result), ["ack"]);
    assert.equal((await runs(database))[0].status, "failed");
  } finally { await proxy.dispose(); }
});

test("a D1 or queue error is retried like a GHL one", async () => {
  const { proxy, database, queue, env, deps } = await setup(5);
  try {
    await startRun(env, "cron", T0);
    const message = queue.sent.shift()!;
    queue.failNext = true; // the send of the next message fails after the page is stored
    const outcomes: string[] = [];
    const batch = { queue: "portal-search-engine-queue", messages: [{ body: message, attempts: 1, ack: () => outcomes.push("ack"), retry: (options?: { delaySeconds?: number }) => outcomes.push(`retry ${options?.delaySeconds}`) }] };
    await captureLog(() => handleBatch(batch as unknown as MessageBatch<unknown>, env, deps));
    assert.deepEqual(outcomes, ["retry 30"]);
    assert.equal((await runs(database))[0].status, "running", "still running: the retry will do the page again");
    queue.sent.push(message);
    await drain(env, queue, deps);
    assert.equal(await count(database), 5);
    assert.equal((await runs(database))[0].status, "done");
  } finally { await proxy.dispose(); }
});

test("overlap: a second start while a run is running does nothing; the cron handler skips too", async () => {
  const { proxy, database, queue, env } = await setup(5);
  try {
    const first = await startRun(env, "cron", T0);
    assert.ok(first);
    assert.equal(await startRun(env, "seed", T0 + 60_000), null, "a seed during a run is refused");
    assert.equal(await startRun(env, "cron", T0 + 3_600_000), null, "so is the next hour's cron while the run is one hour old");
    assert.equal(queue.sent.length, 1, "only the first run enqueued anything");
    assert.equal((await runs(database)).length, 1, "and wrote a run row");
    const { lines } = await captureLog(() => scheduled(env));
    assert.equal(queue.sent.length, 1);
    assert.deepEqual(lines.map(line => JSON.parse(line).event), ["cron_skipped"]);
  } finally { await proxy.dispose(); }
});

test("a run older than two hours counts as dead: it is marked failed and a new run starts", async () => {
  const { proxy, database, queue, env } = await setup(5);
  try {
    const stale = (await startRun(env, "cron", T0))!;
    assert.equal(await startRun(env, "cron", T0 + STALE_AFTER_MS - 1), null, "just under two hours is still running");
    const fresh = await startRun(env, "cron", T0 + STALE_AFTER_MS);
    assert.ok(fresh && fresh.runId !== stale.runId, "at two hours the old run no longer blocks");
    assert.deepEqual((await runs(database)).map(run => run.status), ["failed", "running"]);
    assert.equal(queue.sent.length, 2);
  } finally { await proxy.dispose(); }
});

test("a message of a run that is over writes nothing: a dead run cannot stamp rows the next finalize would delete", async () => {
  const { proxy, database, queue, env, ghl, deps } = await setup(5);
  try {
    const stale = (await startRun(env, "cron", T0))!;
    await startRun(env, "cron", T0 + STALE_AFTER_MS); // closes the stale run and starts another
    queue.sent.length = 0;
    const { lines } = await captureLog(async () => {
      await processMessage(env, { runId: stale.runId, cursor: null }, deps);
      await processMessage(env, { runId: stale.runId, finalize: true }, deps);
      await processMessage(env, { runId: "never-existed", cursor: null }, deps);
    });
    assert.equal(ghl.calls.length, 0, "GHL was not even asked");
    assert.equal(await count(database), 0);
    assert.equal(queue.sent.length, 0, "and nothing was chained on");
    assert.equal(lines.filter(line => line.includes("run_not_running")).length, 3);
  } finally { await proxy.dispose(); }
});

test("a run that found no contact at all fails instead of deleting the whole index", async () => {
  const { proxy, database, queue, env, deps } = await setup(0);
  try {
    await seedOld(database, ["old-1", "old-2", "old-3"]);
    await startRun(env, "cron", T0);
    const { lines } = await captureLog(() => drain(env, queue, deps));
    assert.equal((await runs(database))[0].status, "failed");
    assert.equal(await count(database), 3, "the previous contents are kept");
    assert.ok(lines.some(line => line.includes("index_run_empty")));
  } finally { await proxy.dispose(); }
});

test("a chain longer than the page cap fails the run rather than finishing on partial data", async () => {
  const { proxy, database, queue, env, ghl, deps } = await setup(5);
  try {
    const started = (await startRun(env, "cron", T0))!;
    queue.sent.length = 0;
    queue.sent.push({ runId: started.runId, cursor: MAX_PAGES + 1 });
    await captureLog(() => drain(env, queue, deps));
    assert.equal((await runs(database))[0].status, "failed");
    assert.equal(ghl.calls.length, 0);
  } finally { await proxy.dispose(); }
});

test("a message that is not one of ours is acknowledged and dropped", async () => {
  const { proxy, queue, env, deps } = await setup(5);
  try {
    for (const body of [null, "text", {}, { runId: "" }, { runId: "r", cursor: 0 }, { runId: "r", cursor: "2" }, { runId: "r", cursor: 1.5 }]) {
      queue.sent.push(body as never);
      const { value: outcomes } = await captureLog(() => drain(env, queue, deps));
      assert.deepEqual(outcomes.map(outcome => outcome.result), ["ack"], JSON.stringify(body));
    }
    assert.deepEqual(parseMessage({ runId: "r", cursor: null }), { runId: "r", cursor: null });
    assert.deepEqual(parseMessage({ runId: "r", cursor: 4 }), { runId: "r", cursor: 4 });
    assert.deepEqual(parseMessage({ runId: "r", finalize: true }), { runId: "r", finalize: true });
  } finally { await proxy.dispose(); }
});

test("a start whose first message cannot be sent marks the run failed, so it does not block the next hour", async () => {
  const { proxy, database, queue, env } = await setup(5);
  try {
    queue.failNext = true;
    await assert.rejects(() => startRun(env, "cron", T0), /queue down/);
    assert.deepEqual((await runs(database)).map(run => run.status), ["failed"]);
    assert.ok(await startRun(env, "cron", T0 + 1000), "the next start is not blocked");
  } finally { await proxy.dispose(); }
});

test("the cron handler starts a run: a running row and the first message; a failure logs the event name only", async () => {
  const { proxy, database, queue, env } = await setup(5);
  try {
    const { lines } = await captureLog(() => scheduled(env));
    assert.deepEqual(lines.map(line => JSON.parse(line).event), ["cron_started"]);
    const [run] = await runs(database);
    assert.deepEqual([run.status, run.trigger], ["running", "cron"]);
    assert.deepEqual(queue.sent, [{ runId: run.id, cursor: null }]);
    const broken = { ...env, DB: { prepare() { throw new Error("secret details"); } } } as unknown as Env;
    const failed = await captureLog(() => assert.rejects(() => scheduled(broken)));
    assert.deepEqual(failed.lines.map(line => JSON.parse(line)), [{ event: "cron_failed" }], "the log names the event and nothing else");
  } finally { await proxy.dispose(); }
});
