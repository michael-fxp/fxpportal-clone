import assert from "node:assert/strict";
import test from "node:test";
import { SEED_RATE_LIMIT, SUGGEST_RATE_LIMIT, handleContactSuggest, handleSearchSeed, handleSearchStatus } from "../src/server/search-engine";
import type { EngineCall, SearchDeps } from "../src/server/search-engine";
import { withinRateLimit } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { openPortalDb } from "./portal-db";

const ORIGIN = "https://portal.test", NOW = Date.parse("2026-10-27T10:00:00Z");
const ADMIN: OnboardingActor = { id: "admin-1", email: "admin@example.com", role: "admin", status: "active", mustChangePassword: false };
const CLOSER: OnboardingActor = { ...ADMIN, id: "closer-1", role: "closer" };

/** A GET as the form sends it: same origin, with the query. */
const suggest = (query: string, headers: Record<string, string> = {}) => new Request(`${ORIGIN}/api/onboarding/contacts/suggest?${query}`, { headers: { host: "portal.test", "sec-fetch-site": "same-origin", ...headers } });
const status = (headers: Record<string, string> = {}) => new Request(`${ORIGIN}/api/search/status`, { headers: { host: "portal.test", "sec-fetch-site": "same-origin", ...headers } });
/** A POST as a same-origin fetch sends it: the Origin header is this site. */
const seed = (headers: Record<string, string> = {}) => new Request(`${ORIGIN}/api/search/seed`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, ...headers } });

type Call = { path: string; method: string };
/** A fake engine. Every call is recorded; `answer` decides the response. Nothing leaves the process. */
function fakeEngine(answer: (path: string, init?: RequestInit) => Response | Promise<Response> = () => Response.json({ matches: [] })) {
  const calls: Call[] = [], signals: (AbortSignal | null | undefined)[] = [];
  const engine: EngineCall = async (path, init) => { calls.push({ path, method: init?.method ?? "GET" }); signals.push(init?.signal); return answer(path, init); };
  return { engine, calls, signals };
}
const deps = (database: D1Database, engine: EngineCall, extra: Partial<SearchDeps> = {}): SearchDeps => ({ database, session: async () => ADMIN, engine, now: () => NOW, ...extra });
const quiet = async <T>(run: () => Promise<T>) => { const original = console.error; console.error = () => undefined; try { return await run(); } finally { console.error = original; } };
const jane = { id: "c1", email: "jane@example.com", firstName: "Jane", lastName: "Doe" };

test("suggest: asks the engine for the typed text and answers only id, email, first and last name", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const engine = fakeEngine(() => Response.json({ matches: [{ ...jane, phone: "+15550100", tags: ["x"], run_id: "r1", first_name_lc: "jane" }] }));
    const response = await handleContactSuggest(suggest("q=%20%20Jane%20%20Do%20"), deps(database, engine.engine));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { matches: [jane] });
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(engine.calls, [{ path: "/suggest?q=Jane%20Do", method: "GET" }], "one call, with the text trimmed and its spacing collapsed");
    assert.ok(engine.signals[0], "the call has a time limit");
  } finally { await proxy.dispose(); }
});

test("suggest: a closer may use it, staff may not, signed out is 401, a suspended account is 401, a first password change comes first", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const engine = fakeEngine();
    const as = (actor: OnboardingActor | null) => handleContactSuggest(suggest("q=jane"), deps(database, engine.engine, { session: async () => actor }));
    assert.equal((await as(null)).status, 401);
    assert.equal((await as({ ...ADMIN, status: "suspended" })).status, 401);
    assert.equal((await as({ ...ADMIN, role: "staff" })).status, 403, "staff cannot onboard");
    assert.equal((await as({ ...ADMIN, mustChangePassword: true })).status, 403);
    assert.equal((await as(CLOSER)).status, 200, "a closer may onboard (plan 0026)");
    assert.equal((await as(ADMIN)).status, 200);
    assert.equal(engine.calls.length, 2, "only the closer and the admin reached the engine");
  } finally { await proxy.dispose(); }
});

test("suggest: a cross-site or same-site request, or a foreign Origin, is refused before the session is read", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const engine = fakeEngine();
    let sessions = 0;
    const counted = deps(database, engine.engine, { session: async () => { sessions++; return ADMIN; } });
    for (const site of ["cross-site", "same-site"]) assert.equal((await handleContactSuggest(suggest("q=jane", { "sec-fetch-site": site }), counted)).status, 403, site);
    assert.equal((await handleContactSuggest(suggest("q=jane", { origin: "https://evil.test" }), counted)).status, 403, "a foreign origin");
    assert.equal((await handleContactSuggest(suggest("q=jane", { origin: ORIGIN }), counted)).status, 200);
    assert.equal(sessions, 1);
    assert.equal(engine.calls.length, 1);
  } finally { await proxy.dispose(); }
});

test("suggest: a missing or short text is 400 and never reaches the engine; a long or many-worded one is cut, not refused (issue #642)", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const engine = fakeEngine();
    for (const query of ["", "q=", "q=a", "q=%20a%20", "other=jane"]) {
      assert.equal((await handleContactSuggest(suggest(query), deps(database, engine.engine))).status, 400, query);
    }
    assert.equal(engine.calls.length, 0);
    assert.equal((await handleContactSuggest(suggest(`q=${"x".repeat(100)}`), deps(database, engine.engine))).status, 200, "100 characters is allowed");
    assert.equal((await handleContactSuggest(suggest(`q=${"x".repeat(101)}`), deps(database, engine.engine))).status, 200, "101 characters are cut to 100");
    assert.equal((await handleContactSuggest(suggest("q=a%20b%20c%20d"), deps(database, engine.engine))).status, 200, "a fourth word is cut");
    assert.equal((await handleContactSuggest(suggest("q=a%20b%20c"), deps(database, engine.engine))).status, 200, "three words are allowed");
  } finally { await proxy.dispose(); }
});

test("suggest: any engine failure is a generic 502 with nothing from the engine in the body", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const cases: [string, EngineCall][] = [
      ["a 500", async () => new Response("SQLITE secret details", { status: 500 })],
      ["a 401 (token refused)", async () => new Response("Unauthorized", { status: 401 })],
      ["an unreachable engine", async () => { throw new Error("service binding missing"); }],
      ["not JSON", async () => new Response("<html>", { status: 200 })],
      ["a body without matches", async () => Response.json({ other: [] })],
      ["matches that are not a list", async () => Response.json({ matches: "x" })],
    ];
    for (const [name, engine] of cases) {
      const response = await quiet(() => handleContactSuggest(suggest("q=jane"), deps(database, engine)));
      assert.equal(response.status, 502, name);
      const body = JSON.stringify(await response.json());
      assert.equal(body, JSON.stringify({ error: "The contacts could not be searched. Try again." }), name);
    }
  } finally { await proxy.dispose(); }
});

test("suggest: at most five matches, and an odd row is cleaned or dropped", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const rows = [...Array.from({ length: 7 }, (_, index) => ({ ...jane, id: `c${index}` })), { id: "", email: "x" }, null];
    const response = await handleContactSuggest(suggest("q=jane"), deps(database, fakeEngine(() => Response.json({ matches: rows })).engine));
    assert.equal(((await response.json()) as { matches: unknown[] }).matches.length, 5);
    const odd = await handleContactSuggest(suggest("q=jane"), deps(database, fakeEngine(() => Response.json({ matches: [{ id: "c9", email: 5, firstName: null }, { email: "no-id@example.com" }, "text"] })).engine));
    assert.deepEqual(await odd.json(), { matches: [{ id: "c9", email: "", firstName: "", lastName: "" }] });
  } finally { await proxy.dispose(); }
});

test(`suggest: ${SUGGEST_RATE_LIMIT} searches an hour per account on their own bucket, then 429; other accounts, the email lookup's bucket and a new hour count separately`, async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const engine = fakeEngine();
    for (let index = 0; index < SUGGEST_RATE_LIMIT; index++) assert.equal((await handleContactSuggest(suggest("q=jane"), deps(database, engine.engine))).status, 200, `search ${index + 1}`);
    const refused = await handleContactSuggest(suggest("q=jane"), deps(database, engine.engine));
    assert.equal(refused.status, 429);
    assert.equal(refused.headers.get("retry-after"), "3600");
    assert.equal(engine.calls.length, SUGGEST_RATE_LIMIT, "the refused search never reaches the engine");
    assert.equal((await handleContactSuggest(suggest("q=jane"), deps(database, engine.engine, { session: async () => ({ ...ADMIN, id: "admin-2" }) }))).status, 200, "another account has its own count");
    assert.equal(await withinRateLimit(database, ADMIN.id, NOW, "onboarding-lookup", 120), true, "the email lookup's own bucket was not used up");
    assert.equal((await handleContactSuggest(suggest("q=jane"), deps(database, engine.engine, { now: () => NOW + 3_600_000 }))).status, 200, "a new hour starts a new count");
  } finally { await proxy.dispose(); }
});

test("seed: admins only. Staff and closers are 403, signed out is 401, an unfinished first password change is 403; nothing reaches the engine", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const engine = fakeEngine(() => Response.json({ runId: "run-1" }, { status: 202 }));
    const as = (actor: OnboardingActor | null) => handleSearchSeed(seed(), deps(database, engine.engine, { session: async () => actor }));
    assert.equal((await as(null)).status, 401);
    assert.equal((await as({ ...ADMIN, status: "disabled" })).status, 401);
    assert.equal((await as({ ...ADMIN, role: "staff" })).status, 403);
    assert.equal((await as(CLOSER)).status, 403, "a closer is not an admin");
    assert.equal((await as({ ...ADMIN, mustChangePassword: true })).status, 403);
    assert.equal(engine.calls.length, 0);
    const accepted = await as(ADMIN);
    assert.equal(accepted.status, 202);
    assert.deepEqual(await accepted.json(), { runId: "run-1" });
    assert.deepEqual(engine.calls, [{ path: "/seed", method: "POST" }]);
  } finally { await proxy.dispose(); }
});

test("seed: needs a same-origin POST (the Origin header must be this site)", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const engine = fakeEngine(() => Response.json({ runId: "run-1" }, { status: 202 }));
    for (const headers of [{ origin: "https://evil.test" }, { origin: "" }, { origin: "http://portal.test" }]) {
      assert.equal((await handleSearchSeed(new Request(`${ORIGIN}/api/search/seed`, { method: "POST", headers: { host: "portal.test", ...headers } }), deps(database, engine.engine))).status, 403, JSON.stringify(headers));
    }
    assert.equal((await handleSearchSeed(new Request(`${ORIGIN}/api/search/seed`, { method: "POST", headers: { host: "portal.test" } }), deps(database, engine.engine))).status, 403, "no Origin at all");
    assert.equal(engine.calls.length, 0);
  } finally { await proxy.dispose(); }
});

test("seed: a run already going is 409, an engine fault is a generic 502, and the third seed an hour is the last", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const running = await handleSearchSeed(seed(), deps(database, fakeEngine(() => Response.json({ error: "A run is already in progress." }, { status: 409 })).engine, { session: async () => ({ ...ADMIN, id: "a-409" }) }));
    assert.equal(running.status, 409);
    for (const [name, engine] of [["a 500", async () => new Response("secret", { status: 500 })], ["a 401", async () => new Response("no", { status: 401 })], ["unreachable", async () => { throw new Error("down"); }], ["a 202 without a run id", async () => Response.json({}, { status: 202 })]] as [string, EngineCall][]) {
      const response = await quiet(() => handleSearchSeed(seed(), deps(database, engine, { session: async () => ({ ...ADMIN, id: `a-${name}` }) })));
      assert.equal(response.status, 502, name);
      assert.equal(JSON.stringify(await response.json()), JSON.stringify({ error: "The search index could not be reached. Try again." }), name);
    }
    const engine = fakeEngine(() => Response.json({ runId: "run-1" }, { status: 202 }));
    for (let index = 0; index < SEED_RATE_LIMIT; index++) assert.equal((await handleSearchSeed(seed(), deps(database, engine.engine))).status, 202, `seed ${index + 1}`);
    const refused = await handleSearchSeed(seed(), deps(database, engine.engine));
    assert.equal(refused.status, 429);
    assert.equal(refused.headers.get("retry-after"), "3600");
    assert.equal(engine.calls.length, SEED_RATE_LIMIT, "the refused seed never reaches the engine");
    assert.equal((await handleSearchSeed(seed(), deps(database, engine.engine, { now: () => NOW + 3_600_000 }))).status, 202, "a new hour starts a new count");
  } finally { await proxy.dispose(); }
});

test("status: admins only, same origin; passes the engine's run, last good run and contact count through", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const run = { id: "r1", trigger: "seed", status: "done", startedAt: "2026-10-27T09:00:00.000Z", finishedAt: "2026-10-27T09:01:00.000Z", pagesDone: 3, contactsIndexed: 230, failures: 0 };
    const engine = fakeEngine(() => Response.json({ run, lastSuccess: run, contacts: 230, extra: "ignored" }));
    const as = (actor: OnboardingActor | null, request = status()) => handleSearchStatus(request, deps(database, engine.engine, { session: async () => actor }));
    assert.equal((await as(null)).status, 401);
    assert.equal((await as({ ...ADMIN, role: "staff" })).status, 403);
    assert.equal((await as(CLOSER)).status, 403);
    assert.equal((await as(ADMIN, status({ "sec-fetch-site": "cross-site" }))).status, 403);
    assert.equal(engine.calls.length, 0);
    const response = await as(ADMIN);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { run, lastSuccess: run, contacts: 230 });
    assert.deepEqual(engine.calls, [{ path: "/status", method: "GET" }]);
    assert.equal(response.headers.get("cache-control"), "no-store");
  } finally { await proxy.dispose(); }
});

test("status: an engine fault is a generic 502", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    for (const engine of [async () => new Response("secret", { status: 500 }), async () => { throw new Error("down"); }, async () => Response.json({ run: null }), async () => new Response("<html>")] as EngineCall[]) {
      const response = await quiet(() => handleSearchStatus(status(), deps(database, engine)));
      assert.equal(response.status, 502);
      assert.equal(JSON.stringify(await response.json()), JSON.stringify({ error: "The search index could not be reached. Try again." }));
    }
  } finally { await proxy.dispose(); }
});

test("a session failure is a generic 500 on every route", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const broken = deps(database, fakeEngine().engine, { session: async () => { throw new Error("db down"); } });
    assert.equal((await quiet(() => handleContactSuggest(suggest("q=jane"), broken))).status, 500);
    assert.equal((await quiet(() => handleSearchSeed(seed(), broken))).status, 500);
    assert.equal((await quiet(() => handleSearchStatus(status(), broken))).status, 500);
  } finally { await proxy.dispose(); }
});
