import assert from "node:assert/strict";
import test from "node:test";
import pkg from "../package.json";
import { app } from "../src/app";
import worker from "../src/index";
import { startRun } from "../src/indexer";
import type { Env } from "../src/types";
import { TOKEN, captureLog, contacts, drain, fakeGhl, fakeQueue, openEngineDb, testEnv } from "./helpers";

const auth = { authorization: `Bearer ${TOKEN}` };
const T0 = Date.parse("2026-10-27T10:00:00Z");

async function setup(total = 0) {
  const { proxy, database } = await openEngineDb();
  const queue = fakeQueue(), env = testEnv(database, queue), ghl = fakeGhl(contacts(total));
  const call = (path: string, init: RequestInit = {}) => app.request(path, init, env);
  return { proxy, database, queue, env, ghl, call, deps: { fetchImpl: ghl.fetchImpl, now: () => T0 } };
}
const seedContacts = (database: D1Database) => database.batch([
  ["a", "Maria", "Lopez", "ml@example.com"], ["b", "Mark", "Stone", "mark@example.com"], ["c", "Zed", "Marin", "zed@example.com"],
].map(([id, first, last, email]) => database.prepare("INSERT INTO search_contact (id, first_name, last_name, email, first_name_lc, last_name_lc, email_lc, run_id) VALUES (?, ?, ?, ?, ?, ?, ?, 'r')")
  .bind(id, first, last, email, first.toLowerCase(), last.toLowerCase(), email.toLowerCase())));

test("GET /health answers ready and the package version with no-store", async () => {
  const { proxy, call } = await setup();
  try {
    const response = await call("/health", { headers: auth });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { ready: true, version: pkg.version });
    assert.match(pkg.version, /^\d+\.\d+\.\d+/);
  } finally { await proxy.dispose(); }
});

test("GET /health answers 503 with ready false and the version when the database fails", async () => {
  const { proxy, env } = await setup();
  try {
    const broken = { ...env, DB: { prepare: () => { throw new Error("database down"); } } as unknown as D1Database };
    const response = await app.request("/health", { headers: auth }, broken);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { ready: false, version: pkg.version });
  } finally { await proxy.dispose(); }
});

test("GET /health without the token is 401 and shows no version", async () => {
  const { proxy, call } = await setup();
  try {
    const response = await call("/health");
    assert.equal(response.status, 401);
    assert.equal((await response.text()).includes(pkg.version), false);
  } finally { await proxy.dispose(); }
});

test("GET /suggest answers the matches with id, email, firstName and lastName only", async () => {
  const { proxy, database, call } = await setup();
  try {
    await seedContacts(database);
    const response = await call("/suggest?q=mar", { headers: auth });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { matches: [
      { id: "a", email: "ml@example.com", firstName: "Maria", lastName: "Lopez" },
      { id: "b", email: "mark@example.com", firstName: "Mark", lastName: "Stone" },
      { id: "c", email: "zed@example.com", firstName: "Zed", lastName: "Marin" },
    ] });
    assert.deepEqual((await (await call("/suggest?q=mark%20st", { headers: auth })).json() as { matches: { id: string }[] }).matches.map(match => match.id), ["b"], "two words, URL-encoded");
    assert.deepEqual(await (await call("/suggest?q=nobody", { headers: auth })).json(), { matches: [] });
  } finally { await proxy.dispose(); }
});

test("GET /suggest refuses a missing, short, long or many-worded query with 400", async () => {
  const { proxy, call } = await setup();
  try {
    for (const query of ["", "?q=", "?q=a", "?q=%20a%20", "?q=a%20b%20c%20d", `?q=${"x".repeat(101)}`, "?q=ab&q=cd", "?query=john"]) {
      const response = await call(`/suggest${query}`, { headers: auth });
      assert.equal(response.status, 400, query);
      assert.deepEqual(await response.json(), { error: "Enter 2 to 100 characters, in up to 3 words." });
    }
    assert.equal((await call(`/suggest?q=${"x".repeat(100)}`, { headers: auth })).status, 200, "100 characters is allowed");
    assert.equal((await call("/suggest?q=a%20b%20c", { headers: auth })).status, 200, "three words are allowed");
  } finally { await proxy.dispose(); }
});

test("every route needs the bearer token: missing, wrong, or another scheme is 401 (a malformed header 400)", async () => {
  const { proxy, call } = await setup();
  try {
    for (const [method, path] of [["GET", "/health"], ["GET", "/suggest?q=mar"], ["GET", "/status"], ["POST", "/seed"], ["GET", "/nothing-here"]]) {
      assert.equal((await call(path, { method })).status, 401, `${method} ${path} without a token`);
      assert.equal((await call(path, { method, headers: { authorization: "Bearer not-the-token" } })).status, 401, `${method} ${path} with a wrong token`);
      assert.equal((await call(path, { method, headers: { authorization: `Bearer ${TOKEN}x` } })).status, 401, `${method} ${path} with a longer token`);
      assert.equal((await call(path, { method, headers: { authorization: `Basic ${TOKEN}` } })).status, 400, `${method} ${path} with another scheme`);
    }
    assert.equal((await call("/seed", { method: "POST", headers: { authorization: "Bearer not-the-token" } })).status, 401);
  } finally { await proxy.dispose(); }
});

test("a wrong token never reaches the search or starts a run", async () => {
  const { proxy, database, queue, call } = await setup();
  try {
    await call("/seed", { method: "POST", headers: { authorization: "Bearer wrong" } });
    assert.equal(queue.sent.length, 0);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM search_index_runs").first<{ n: number }>())!.n, 0);
  } finally { await proxy.dispose(); }
});

test("anything else is 404: unknown paths, and other methods on the four routes", async () => {
  const { proxy, call } = await setup();
  try {
    for (const [method, path] of [["GET", "/"], ["GET", "/nothing-here"], ["GET", "/admin"], ["POST", "/health"], ["POST", "/suggest?q=mar"], ["POST", "/status"], ["GET", "/seed"], ["DELETE", "/seed"], ["PUT", "/suggest"]]) {
      const response = await call(path, { method, headers: auth });
      assert.equal(response.status, 404, `${method} ${path}`);
      assert.deepEqual(await response.json(), { error: "Not found." });
    }
  } finally { await proxy.dispose(); }
});

test("GET /status: no run yet, then a run in flight, then the last good run", async () => {
  const { proxy, database, queue, env, call, deps } = await setup(120);
  try {
    assert.deepEqual(await (await call("/status", { headers: auth })).json(), { run: null, lastSuccess: null, contacts: 0 });
    const started = (await startRun(env, "cron", T0))!;
    const running = await (await call("/status", { headers: auth })).json() as { run: Record<string, unknown>; lastSuccess: unknown; contacts: number };
    assert.deepEqual(running, { run: { id: started.runId, trigger: "cron", mode: "full", status: "running", startedAt: new Date(T0).toISOString(), finishedAt: null, pagesDone: 0, contactsIndexed: 0, failures: 0 }, lastSuccess: null, contacts: 0 });
    await drain(env, queue, deps);
    const done = await (await call("/status", { headers: auth })).json() as { run: Record<string, unknown>; lastSuccess: Record<string, unknown>; contacts: number };
    assert.deepEqual(done.run, { id: started.runId, trigger: "cron", mode: "full", status: "done", startedAt: new Date(T0).toISOString(), finishedAt: new Date(T0).toISOString(), pagesDone: 2, contactsIndexed: 120, failures: 0 });
    assert.deepEqual(done.lastSuccess, done.run, "freshness: finished_at and contacts_indexed of the last good run");
    assert.equal(done.contacts, 120);
    // A failed run after a good one: the latest run is the failure, the last success is still the good one.
    await database.prepare("INSERT INTO search_index_runs (id, \"trigger\", started_at, finished_at, status, failures) VALUES ('bad', 'cron', ?, ?, 'failed', 4)").bind(T0 + 3_600_000, T0 + 3_700_000).run();
    const after = await (await call("/status", { headers: auth })).json() as { run: { id: string; status: string }; lastSuccess: { id: string } };
    assert.deepEqual([after.run.id, after.run.status, after.lastSuccess.id], ["bad", "failed", started.runId]);
    assert.equal(JSON.stringify(after).includes("ghl-token"), false);
  } finally { await proxy.dispose(); }
});

test("POST /seed answers 202 with the run id, writes a seed run row and enqueues once", async () => {
  const { proxy, database, queue, call } = await setup(5);
  try {
    const response = await call("/seed", { method: "POST", headers: auth });
    assert.equal(response.status, 202);
    const { runId } = await response.json() as { runId: string };
    assert.match(runId, /^[0-9a-f-]{36}$/);
    assert.deepEqual(queue.sent, [{ runId, cursor: null }], "one message, no cursor: the same start as the cron");
    const run = await database.prepare("SELECT id, \"trigger\" AS trigger, status FROM search_index_runs").first<{ id: string; trigger: string; status: string }>();
    assert.deepEqual(run, { id: runId, trigger: "seed", status: "running" });
  } finally { await proxy.dispose(); }
});

test("POST /seed answers 409 while a run is going and enqueues nothing more", async () => {
  const { proxy, queue, env, call, deps } = await setup(5);
  try {
    assert.equal((await call("/seed", { method: "POST", headers: auth })).status, 202);
    const again = await call("/seed", { method: "POST", headers: auth });
    assert.equal(again.status, 409);
    assert.deepEqual(await again.json(), { error: "A run is already in progress." });
    assert.equal(queue.sent.length, 1, "still one message");
    assert.equal(await startRun(env, "cron"), null, "the cron is held off too");
    await drain(env, queue, deps);
    assert.equal((await call("/seed", { method: "POST", headers: auth })).status, 202, "once the run is done a new seed starts");
  } finally { await proxy.dispose(); }
});

test("a seed run loads every page, finalizes, and the contacts are searchable", async () => {
  const { proxy, database, queue, env, ghl, call, deps } = await setup(230);
  try {
    await database.prepare("INSERT INTO search_contact (id, first_name, last_name, email, first_name_lc, last_name_lc, email_lc, run_id) VALUES ('gone', 'Gone', 'Person', 'gone@example.com', 'gone', 'person', 'gone@example.com', 'old')").run();
    const { runId } = await (await call("/seed", { method: "POST", headers: auth })).json() as { runId: string };
    await drain(env, queue, deps);
    assert.deepEqual(ghl.pages(), [1, 2, 3], "230 contacts at 100 a page");
    const status = await (await call("/status", { headers: auth })).json() as { run: { id: string; status: string; trigger: string; pagesDone: number; contactsIndexed: number }; contacts: number };
    assert.deepEqual([status.run.id, status.run.trigger, status.run.status, status.run.pagesDone, status.run.contactsIndexed, status.contacts], [runId, "seed", "done", 3, 230, 230]);
    const found = await (await call("/suggest?q=first230", { headers: auth })).json() as { matches: { id: string; lastName: string }[] };
    assert.deepEqual(found.matches.map(match => [match.id, match.lastName]), [["c230", "Last230"]]);
    assert.deepEqual(await (await call("/suggest?q=gone", { headers: auth })).json(), { matches: [] }, "the contact GHL no longer has is gone after the finalize");
  } finally { await proxy.dispose(); }
});

test("a failure answers a generic 500 and the log holds the event name only", async () => {
  const { proxy, call, env } = await setup();
  try {
    const broken = { ...env, DB: { prepare() { throw new Error("SQLITE secret table details"); } } } as unknown as Env;
    const { value: response, lines } = await captureLog(async () => app.request("/suggest?q=mar", { headers: auth }, broken));
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "The request could not be completed." });
    assert.deepEqual(lines.map(line => JSON.parse(line)), [{ event: "engine_request_failed" }]);
    const seed = await captureLog(async () => app.request("/seed", { method: "POST", headers: auth }, broken));
    assert.equal(seed.value.status, 500);
    assert.equal(seed.lines.some(line => line.includes("secret")), false);
    assert.equal((await call("/status", { headers: auth })).status, 200, "and a working Worker is unaffected");
  } finally { await proxy.dispose(); }
});

test("without a token configured nothing is served: 500, logged as engine_not_configured", async () => {
  const { proxy, database, queue } = await setup();
  try {
    const env = testEnv(database, queue, { SEARCH_ENGINE_TOKEN: "" });
    const { value: response, lines } = await captureLog(async () => app.request("/suggest?q=mar", { headers: auth }, env));
    assert.equal(response.status, 500);
    assert.deepEqual(lines.map(line => JSON.parse(line)), [{ event: "engine_not_configured" }]);
    assert.equal((await captureLog(async () => app.request("/suggest?q=mar", {}, env))).value.status, 500, "not even a 401 that would hint the token is the missing part");
  } finally { await proxy.dispose(); }
});

test("the Worker exports fetch, scheduled and queue", async () => {
  assert.deepEqual(Object.keys(worker).sort(), ["fetch", "queue", "scheduled"]);
  const { proxy, database, queue } = await setup();
  try {
    await seedContacts(database);
    const response = await worker.fetch!(new Request("https://engine.internal/suggest?q=zed", { headers: auth }), testEnv(database, queue), {} as ExecutionContext);
    assert.equal(response.status, 200);
    assert.equal(((await response.json()) as { matches: unknown[] }).matches.length, 1);
  } finally { await proxy.dispose(); }
});
