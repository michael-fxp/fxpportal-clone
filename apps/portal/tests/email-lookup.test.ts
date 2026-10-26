import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { LOOKUP_DELAY_MS, contactName, lookupFill, lookupFillHint, lookupUrl, scheduleLookup } from "../src/lib/email-lookup";
import type { LookupContact } from "../src/lib/email-lookup";

const jane: LookupContact = { id: "c1", email: "jane@example.com", firstName: "Jane", lastName: "Doe" };
/** Lets pending promises (the response body) settle. The timers under test are mocked; setImmediate is not. */
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };

/** A fetch that records each URL and answers with `body`. */
function fakeFetch(body: unknown = { matches: [jane] }, status = 200) {
  const urls: string[] = [];
  const fetcher = (async (input: string | URL | Request) => { urls.push(String(input)); return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch;
  return { urls, fetcher };
}

test("the lookup waits the full second after the last keystroke, then asks once", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    assert.equal(LOOKUP_DELAY_MS, 1000);
    const { urls, fetcher } = fakeFetch();
    const starts: number[] = [], results: LookupContact[][] = [];
    scheduleLookup("Jane@Example.com", () => starts.push(1), contacts => results.push(contacts), LOOKUP_DELAY_MS, fetcher);
    mock.timers.tick(999);
    await settle();
    assert.deepEqual(urls, [], "no request before one second");
    mock.timers.tick(1);
    await settle();
    assert.deepEqual(urls, ["/api/onboarding/contacts?email=Jane%40Example.com"], "one request after one second, with the address as typed");
    assert.deepEqual(starts, [1], "the form is told the search has started");
    assert.deepEqual(results, [[jane]]);
  } finally { mock.timers.reset(); }
});

test("cancelling before the second is up sends nothing at all", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { urls, fetcher } = fakeFetch();
    const results: LookupContact[][] = [];
    const cancel = scheduleLookup("jane@example.com", () => undefined, contacts => results.push(contacts), LOOKUP_DELAY_MS, fetcher);
    mock.timers.tick(500);
    cancel();
    mock.timers.tick(1000);
    await settle();
    assert.deepEqual(urls, [], "the field changed (or the respondent switched) before the wait ended");
    assert.deepEqual(results, []);
  } finally { mock.timers.reset(); }
});

test("an answer that arrives after the lookup was cancelled is ignored", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const fetcher = (async () => { await held; return new Response(JSON.stringify({ matches: [jane] }), { status: 200 }); }) as unknown as typeof fetch;
    const results: LookupContact[][] = [];
    const cancel = scheduleLookup("jane@example.com", () => undefined, contacts => results.push(contacts), 0, fetcher);
    mock.timers.tick(0);
    await settle();
    cancel();
    release();
    await settle();
    assert.deepEqual(results, [], "a stale answer for an address no longer in the field is dropped");
  } finally { mock.timers.reset(); }
});

test("a failed or unreachable lookup gives no matches, so the form carries on", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const failed = fakeFetch({ error: "x" }, 502);
    const failedResults: LookupContact[][] = [];
    scheduleLookup("jane@example.com", () => undefined, contacts => failedResults.push(contacts), 0, failed.fetcher);
    mock.timers.tick(0);
    await settle();
    assert.deepEqual(failedResults, [[]]);
    const broken = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    const brokenResults: LookupContact[][] = [];
    scheduleLookup("jane@example.com", () => undefined, contacts => brokenResults.push(contacts), 0, broken);
    mock.timers.tick(0);
    await settle();
    assert.deepEqual(brokenResults, [[]]);
  } finally { mock.timers.reset(); }
});

test("the address is encoded in the lookup URL", () => {
  assert.equal(lookupUrl("a+b@example.com"), "/api/onboarding/contacts?email=a%2Bb%40example.com");
});

test("picking a match for a Player fills the first and last name it holds, and leaves a missing one alone", () => {
  assert.deepEqual(lookupFill("player", jane), { firstName: "Jane", lastName: "Doe" });
  assert.deepEqual(lookupFill("player", { ...jane, lastName: "" }), { firstName: "Jane" });
  assert.deepEqual(lookupFill("player", { ...jane, firstName: "  ", lastName: " Doe " }), { lastName: "Doe" }, "spaces are not a name; the rest is trimmed");
  assert.deepEqual(lookupFill("player", { ...jane, firstName: "", lastName: "" }), {}, "a contact with no names fills nothing");
});

test("picking a match for a Guardian fills the parent name only, joined from first and last name, and never the player's names", () => {
  assert.deepEqual(lookupFill("guardian", jane), { parentName: "Jane Doe" });
  assert.deepEqual(lookupFill("guardian", { ...jane, lastName: "" }), { parentName: "Jane" });
  assert.deepEqual(lookupFill("guardian", { ...jane, firstName: "", lastName: "" }), {}, "nothing to fill, so the typed parent name is kept");
  assert.equal("firstName" in lookupFill("guardian", jane), false, "the player's own names are never touched");
});

test("contact names are joined without empty parts", () => {
  assert.equal(contactName(jane), "Jane Doe");
  assert.equal(contactName({ firstName: "", lastName: "Doe" }), "Doe");
  assert.equal(contactName({ firstName: "", lastName: "" }), "");
});

test("the row hint says what a pick fills, and that it replaces text already typed", () => {
  assert.equal(lookupFillHint("player", { firstName: "", lastName: "", parentName: "" }), "Fills first and last name");
  assert.equal(lookupFillHint("player", { firstName: "Old", lastName: "", parentName: "" }), "Fills first and last name, replacing what is typed");
  assert.equal(lookupFillHint("guardian", { firstName: "", lastName: "", parentName: "" }), "Fills parent name");
  assert.equal(lookupFillHint("guardian", { firstName: "Player", lastName: "Name", parentName: "Pat" }), "Fills parent name, replacing what is typed", "the player's names do not count for a guardian");
});
