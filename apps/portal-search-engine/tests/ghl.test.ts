import assert from "node:assert/strict";
import test from "node:test";
import { GhlFailure, fetchContactPage, ghlSettings, indexRow, localBaseUrl, retryAfterSeconds } from "../src/ghl";
import type { GhlSettings } from "../src/ghl";
import { ConfigError } from "../src/env";
import type { Env } from "../src/types";

const settings = (fetchImpl: typeof fetch, extra: Partial<GhlSettings> = {}): GhlSettings => ({ token: "tok", locationId: "loc", contactTypes: ["customer"], pageLimit: 100, fetchImpl, ...extra });
const answer = (body: unknown, init?: ResponseInit) => (async () => Response.json(body, init)) as unknown as typeof fetch;
const env = (values: Record<string, string>) => ({ ...values }) as unknown as Env;
const failure = async (run: Promise<unknown>) => { try { await run; } catch (error) { return error as GhlFailure; } throw new Error("expected a failure"); };

test("the request is the portal's contact search: POST with the location, the page, the page size and the contact type filter", async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const fetchImpl = (async (url: string, init: RequestInit) => { seen = { url, init }; return Response.json({ contacts: [], total: 0 }); }) as unknown as typeof fetch;
  await fetchContactPage(settings(fetchImpl, { pageLimit: 50 }), 3);
  assert.equal(seen!.url, "https://services.leadconnectorhq.com/contacts/search");
  assert.equal(seen!.init.method, "POST");
  assert.deepEqual(seen!.init.headers, { Authorization: "Bearer tok", Version: "2021-07-28", Accept: "application/json", "Content-Type": "application/json" });
  assert.deepEqual(JSON.parse(String(seen!.init.body)), { locationId: "loc", page: 3, pageLimit: 50, filters: [{ field: "type", operator: "eq", value: "customer" }] });
  assert.ok(seen!.init.signal, "a timeout is set");
});

test("a page answer becomes stored rows, and says whether it was the last", async () => {
  const full = Array.from({ length: 2 }, (_, index) => ({ id: `c${index}`, firstName: "A", lastName: "B", email: "a@b.c", phone: "+1555", tags: ["x"] }));
  const page = await fetchContactPage(settings(answer({ contacts: full, total: 5 }), { pageLimit: 2 }), 1);
  assert.equal(page.last, false, "a full page below the total is followed by another");
  assert.deepEqual(Object.keys(page.rows[0]).sort(), ["email", "emailLc", "firstName", "firstNameLc", "id", "isLead", "lastName", "lastNameLc"], "phone and tags are not kept");
  assert.equal((await fetchContactPage(settings(answer({ contacts: full, total: 4 }), { pageLimit: 2 }), 2)).last, true, "page 2 of size 2 reaches a total of 4");
  assert.equal((await fetchContactPage(settings(answer({ contacts: full.slice(0, 1), total: 99 }), { pageLimit: 2 }), 1)).last, true, "a short page is the last whatever the total says");
  assert.equal((await fetchContactPage(settings(answer({ contacts: full }), { pageLimit: 2 }), 1)).last, false, "no total: a full page is not the last");
  assert.deepEqual(await fetchContactPage(settings(answer({}), { pageLimit: 2 }), 1), { rows: [], last: true }, "an answer without contacts is an empty last page");
});

test("429, 5xx and no answer are worth retrying; 429 carries Retry-After; other statuses are not", async () => {
  const retry = await failure(fetchContactPage(settings(answer({}, { status: 429, headers: { "retry-after": "12" } })), 1));
  assert.deepEqual([retry.retry, retry.status, retry.retryAfter], [true, 429, 12]);
  for (const status of [500, 502, 503]) assert.equal((await failure(fetchContactPage(settings(answer({}, { status })), 1))).retry, true, String(status));
  for (const status of [400, 401, 403, 404, 422]) assert.equal((await failure(fetchContactPage(settings(answer({}, { status })), 1))).retry, false, String(status));
  const offline = await failure(fetchContactPage(settings((async () => { throw new Error("offline"); }) as unknown as typeof fetch), 1));
  assert.deepEqual([offline.retry, offline.status], [true, undefined]);
  const notJson = await failure(fetchContactPage(settings((async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch), 1));
  assert.equal(notJson.retry, true, "a 200 that is not JSON is a blip, not a verdict");
});

test("a contact becomes a row only when it has an id and a name or an email", () => {
  assert.deepEqual(indexRow({ id: " a ", firstName: " Ann ", lastName: "Lee", email: " A@B.C " }), { id: "a", firstName: "Ann", lastName: "Lee", email: "A@B.C", firstNameLc: "ann", lastNameLc: "lee", emailLc: "a@b.c", isLead: false });
  assert.equal(indexRow({ id: "b", firstName: "Bo", type: "Lead" })?.isLead, true, "a Lead is marked, whatever the case of its type");
  assert.equal(indexRow({ id: "a" }), undefined);
  assert.equal(indexRow({ id: "a", firstName: "  ", email: "" }), undefined);
  assert.equal(indexRow({ firstName: "Ann" }), undefined);
  assert.equal(indexRow({ id: "a", email: "x@y.z" })?.firstName, "");
  assert.equal(indexRow({ id: "a", firstName: 5 as unknown as string, email: "x@y.z" })?.firstName, "", "a value that is not text is ignored");
});

test("Retry-After is seconds or an HTTP date", () => {
  assert.equal(retryAfterSeconds("30"), 30);
  assert.equal(retryAfterSeconds("0"), 0);
  assert.equal(retryAfterSeconds(null), undefined);
  assert.equal(retryAfterSeconds("soon"), undefined);
  assert.equal(retryAfterSeconds("-5"), undefined);
  assert.equal(retryAfterSeconds("Tue, 27 Oct 2026 10:00:45 GMT", Date.parse("2026-10-27T10:00:00Z")), 45);
  assert.equal(retryAfterSeconds("Tue, 27 Oct 2026 09:00:00 GMT", Date.parse("2026-10-27T10:00:00Z")), undefined, "a date in the past is no wait");
});

test("settings: the portal's names, the contact type lowercased with Customer as default, the page size capped at 100", () => {
  const base = { GHL_PRIVATE_TOKEN: "t", GHL_LOCATION_ID: "l" };
  assert.deepEqual(ghlSettings(env({ ...base, REQUIRED_CONTACT_TYPE: "Lead", GHL_PAGE_LIMIT: "50" })), { token: "t", locationId: "l", contactTypes: ["lead"], pageLimit: 50, baseUrl: undefined, fetchImpl: undefined }, "Lead configured: one type, not twice");
  assert.deepEqual(ghlSettings(env(base)).contactTypes, ["customer", "lead"], "the default type, then Lead");
  assert.equal(ghlSettings(env({ ...base, GHL_PAGE_LIMIT: "500" })).pageLimit, 100, "GHL's page size cap");
  for (const bad of ["0", "-3", "abc", "2.5"]) assert.equal(ghlSettings(env({ ...base, GHL_PAGE_LIMIT: bad })).pageLimit, 100, bad);
  assert.throws(() => ghlSettings(env({ GHL_LOCATION_ID: "l" })), ConfigError);
  assert.throws(() => ghlSettings(env({ GHL_PRIVATE_TOKEN: "t" })), ConfigError);
});

test("only a loopback address may replace the GHL address", () => {
  assert.equal(localBaseUrl("http://127.0.0.1:4599"), "http://127.0.0.1:4599");
  assert.equal(localBaseUrl("http://localhost:8080"), "http://localhost:8080");
  assert.equal(localBaseUrl("https://evil.example.com"), undefined);
  assert.equal(localBaseUrl("http://127.0.0.1.evil.com"), undefined);
  assert.equal(localBaseUrl(undefined), undefined);
  assert.equal(ghlSettings(env({ GHL_PRIVATE_TOKEN: "t", GHL_LOCATION_ID: "l", GHL_API_BASE: "https://evil.example.com" })).baseUrl, undefined);
});
