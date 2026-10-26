import assert from "node:assert/strict";
import test from "node:test";
import { GhlError } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { LOOKUP_RATE_LIMIT, handleContactLookup, resetContactLookupCache } from "../src/server/onboarding-contacts";
import type { ContactLookupDeps } from "../src/server/onboarding-contacts";
import type { OnboardingActor } from "../src/server/onboarding";
import { openPortalDb } from "./portal-db";

const ORIGIN = "https://portal.test", URL_ = `${ORIGIN}/api/onboarding/contacts`;
const NOW = Date.parse("2026-10-26T10:00:00Z");
const ADMIN: OnboardingActor = { id: "admin-1", email: "admin@example.com", role: "admin", status: "active", mustChangePassword: false };

/** A GET as the form sends it: same origin, with the query. */
const get = (query: string, headers: Record<string, string> = {}) => new Request(`${URL_}?${query}`, { headers: { host: "portal.test", "sec-fetch-site": "same-origin", ...headers } });

type Call = { method: string; path: string; body?: Record<string, unknown> };
/**
 * Mocked GHL. Every call is recorded and the search answers with `contacts`. No request leaves the process. Failures use 403, which the GHL client
 * does not retry, so the tests stay fast.
 */
function mockGhl(contacts: unknown[] = [], status?: number): { calls: Call[]; config: GhlConfig } {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ method: init?.method ?? "GET", path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (status) return new Response("upstream details", { status });
    return Response.json({ contacts, total: contacts.length });
  }) as unknown as typeof fetch;
  return { calls, config: { token: "t0k3n", locationId: "loc", contactType: "customer", fetchImpl } };
}

function deps(database: D1Database, ghl: { config: GhlConfig }, extra: Partial<ContactLookupDeps> = {}): ContactLookupDeps {
  return { database, session: async () => ADMIN, ghl: async () => ghl.config, now: () => NOW, ...extra };
}
const quiet = async <T>(run: () => Promise<T>) => { const original = console.error; console.error = () => undefined; try { return await run(); } finally { console.error = original; } };

test("the lookup answers only id, email, first and last name, of player contacts, with the email as the GHL query", async () => {
  resetContactLookupCache();
  const { proxy, database } = await openPortalDb();
  try {
    const ghl = mockGhl([{ id: "c1", email: "jane@example.com", firstName: "Jane", lastName: "Doe", phone: "+15550100", tags: ["pro_pathway"], customFields: [{ id: "f", value: "secret" }], type: "customer", dateOfBirth: "2000-01-01" }]);
    const response = await handleContactLookup(get("email=Jane@Example.com"), deps(database, ghl));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { matches: [{ id: "c1", email: "jane@example.com", firstName: "Jane", lastName: "Doe" }] });
    const search = ghl.calls.find(call => call.path === "/contacts/search")!;
    assert.equal(search.body!.query, "jane@example.com", "the lower-cased address is the query");
    assert.deepEqual(search.body!.filters, [{ field: "type", operator: "eq", value: "customer" }], "player contacts only");
    assert.equal(search.body!.pageLimit, 5, "at most five matches");
    assert.equal(search.body!.locationId, "loc");
  } finally { await proxy.dispose(); }
});

test("no match is an empty list, not an error", async () => {
  resetContactLookupCache();
  const { proxy, database } = await openPortalDb();
  try {
    const response = await handleContactLookup(get("email=nobody@example.com"), deps(database, mockGhl([])));
    assert.deepEqual(await response.json(), { matches: [] });
  } finally { await proxy.dispose(); }
});

test("callers: no session is 401; staff, a suspended account and an account that must change its password are refused; nothing reaches GHL", async () => {
  resetContactLookupCache();
  const { proxy, database } = await openPortalDb();
  try {
    const ghl = mockGhl([{ id: "c1", email: "a@example.com" }]);
    const as = (actor: OnboardingActor | null) => handleContactLookup(get("email=a@example.com"), deps(database, ghl, { session: async () => actor }));
    assert.equal((await as(null)).status, 401);
    assert.equal((await as({ ...ADMIN, status: "suspended" })).status, 401);
    assert.equal((await as({ ...ADMIN, role: "staff" })).status, 403, "staff cannot onboard");
    assert.equal((await as({ ...ADMIN, mustChangePassword: true })).status, 403, "the first password change comes first");
    assert.equal((await as({ ...ADMIN, role: "closer" })).status, 200, "a closer may onboard (plan 0026)");
    assert.equal(ghl.calls.length, 1, "only the closer's lookup reached GHL");
  } finally { await proxy.dispose(); }
});

test("same origin: a cross-site or same-site request, or a foreign Origin header, is refused before anything else", async () => {
  resetContactLookupCache();
  const { proxy, database } = await openPortalDb();
  try {
    const ghl = mockGhl();
    for (const site of ["cross-site", "same-site"]) {
      assert.equal((await handleContactLookup(get("email=a@example.com", { "sec-fetch-site": site }), deps(database, ghl))).status, 403, site);
    }
    assert.equal((await handleContactLookup(get("email=a@example.com", { origin: "https://evil.test" }), deps(database, ghl))).status, 403, "a foreign origin");
    assert.equal((await handleContactLookup(get("email=a@example.com", { origin: ORIGIN }), deps(database, ghl))).status, 200, "the same origin is fine");
    assert.equal(ghl.calls.length, 1);
  } finally { await proxy.dispose(); }
});

test("a partial or missing address is 400 and never reaches GHL", async () => {
  resetContactLookupCache();
  const { proxy, database } = await openPortalDb();
  try {
    const ghl = mockGhl();
    for (const query of ["", "email=", "email=jane", "email=jane@", "email=" + "a".repeat(250) + "@example.com"]) {
      assert.equal((await handleContactLookup(get(query), deps(database, ghl))).status, 400, query);
    }
    assert.equal(ghl.calls.length, 0, "no GHL call for an invalid address");
  } finally { await proxy.dispose(); }
});

test("a GHL failure answers a generic 502, with nothing from GHL in the body", async () => {
  resetContactLookupCache();
  const { proxy, database } = await openPortalDb();
  try {
    const response = await quiet(async () => handleContactLookup(get("email=jane@example.com"), deps(database, mockGhl([], 403))));
    assert.equal(response.status, 502);
    const body = await response.json() as { error: string };
    assert.equal(body.error, "The contacts could not be searched. Try again.");
    assert.doesNotMatch(JSON.stringify(body), /t0k3n|upstream/);
    const unconfigured = await quiet(async () => handleContactLookup(get("email=jane@example.com"), deps(database, mockGhl(), { ghl: async () => { throw new GhlError("Player data is not configured.", 503); } })));
    assert.equal(unconfigured.status, 502, "not configured also gives the form nothing, as a failure");
  } finally { await proxy.dispose(); }
});

test("a repeat lookup of the same address within 60 seconds is served from the cache; after that it asks GHL again", async () => {
  resetContactLookupCache();
  const { proxy, database } = await openPortalDb();
  try {
    const ghl = mockGhl([{ id: "c1", email: "jane@example.com", firstName: "Jane", lastName: "Doe" }]);
    await handleContactLookup(get("email=jane@example.com"), deps(database, ghl));
    await handleContactLookup(get("email=JANE@example.com"), deps(database, ghl));
    assert.equal(ghl.calls.length, 1, "retyping costs no GHL call");
    await handleContactLookup(get("email=jane@example.com"), deps(database, ghl, { now: () => NOW + 61_000 }));
    assert.equal(ghl.calls.length, 2, "after 60 seconds the cache is stale");
    const other = mockGhl([]);
    await handleContactLookup(get("email=jane@example.com"), deps(database, other, { session: async () => ({ ...ADMIN, id: "admin-2", email: "second@example.com" }) }));
    assert.equal(other.calls.length, 1, "the cache is per account: another admin's lookup of the same address asks GHL");
  } finally { await proxy.dispose(); }
});

test("rate limit: 120 lookups an hour per account on their own bucket (new addresses), then 429; a new hour starts again", async () => {
  resetContactLookupCache();
  const { proxy, database } = await openPortalDb();
  try {
    const ghl = mockGhl([]);
    for (let index = 0; index < LOOKUP_RATE_LIMIT; index++) {
      assert.equal((await handleContactLookup(get(`email=p${index}@example.com`), deps(database, ghl))).status, 200, `lookup ${index + 1}`);
    }
    const refused = await handleContactLookup(get("email=one-more@example.com"), deps(database, ghl));
    assert.equal(refused.status, 429);
    assert.equal(refused.headers.get("retry-after"), "3600");
    assert.equal(ghl.calls.length, LOOKUP_RATE_LIMIT, "the refused lookup never reaches GHL");
    assert.equal((await handleContactLookup(get("email=later@example.com"), deps(database, ghl, { now: () => NOW + 3_600_000 }))).status, 200, "a new hour starts a new count");
  } finally { await proxy.dispose(); }
});

test("the answer is never cached or stored by a shared cache", async () => {
  resetContactLookupCache();
  const { proxy, database } = await openPortalDb();
  try {
    const response = await handleContactLookup(get("email=jane@example.com"), deps(database, mockGhl([])));
    assert.equal(response.headers.get("cache-control"), "no-store");
  } finally { await proxy.dispose(); }
});
