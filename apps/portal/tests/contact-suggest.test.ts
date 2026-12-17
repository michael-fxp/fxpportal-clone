import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { SUGGEST_MAX_CHARS, suggestFields, suggestFillHint, suggestPatch, suggestQuery, suggestUrl } from "../src/lib/contact-suggest";
import { LOOKUP_DELAY_MS, scheduleLookup } from "../src/lib/email-lookup";
import type { LookupContact } from "../src/lib/email-lookup";
import { emptyAnswers } from "../src/lib/onboarding";

const jane: LookupContact = { id: "c1", email: "jane@example.com", firstName: "Jane", lastName: "Doe" };
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };

test("the text to search is trimmed with its spacing collapsed and cut to 100 characters and 3 words; under 2 characters is not worth asking", () => {
  assert.equal(suggestQuery("  Jane   Doe "), "Jane Doe");
  assert.equal(suggestQuery("ja"), "ja");
  assert.equal(suggestQuery("jane@example.com"), "jane@example.com");
  assert.equal(suggestQuery("a b c"), "a b c");
  for (const text of ["", " ", "j", " j ", undefined, null, 5]) assert.equal(suggestQuery(text), undefined, String(text));
  assert.equal(suggestQuery("a b c d"), "a b c", "a fourth word is cut (issue #642)");
  assert.equal(suggestQuery("x".repeat(SUGGEST_MAX_CHARS + 1)), "x".repeat(SUGGEST_MAX_CHARS), "a longer text is cut to the cap");
  assert.equal(suggestQuery("x".repeat(SUGGEST_MAX_CHARS))?.length, SUGGEST_MAX_CHARS);
  assert.equal(suggestUrl("jane doe"), "/api/onboarding/contacts/suggest?q=jane%20doe");
  assert.equal(suggestUrl("a+b@example.com"), "/api/onboarding/contacts/suggest?q=a%2Bb%40example.com");
});

test("a Player's first name, last name and email suggest; for a Guardian only the parent's email does", () => {
  assert.deepEqual(suggestFields("player"), ["firstName", "lastName", "playerEmail"]);
  assert.deepEqual(suggestFields("guardian"), ["guardianEmail"], "the player's own names and email are typed for the player and never suggest");
  assert.deepEqual(suggestFields(""), ["firstName", "lastName", "playerEmail"], "before a choice is made the form is a player's");
});

test("a pick for a Player fills first name, last name and the player's email, from whichever field it was chosen in", () => {
  assert.deepEqual(suggestPatch("player", jane), { firstName: "Jane", lastName: "Doe", playerEmail: "jane@example.com" });
  assert.deepEqual(suggestPatch("player", { ...jane, lastName: "" }), { firstName: "Jane", playerEmail: "jane@example.com" }, "a name the contact does not hold is left alone");
  assert.deepEqual(suggestPatch("player", { ...jane, email: "" }), { firstName: "Jane", lastName: "Doe" }, "a contact without an email leaves the typed email");
  assert.deepEqual(suggestPatch("player", { ...jane, email: "  " }), { firstName: "Jane", lastName: "Doe" });
  assert.deepEqual(suggestPatch("player", { id: "c9", email: "x@y.z", firstName: "", lastName: "" }), { playerEmail: "x@y.z" });
});

test("a pick for a Guardian fills the parent name and the parent's email, and never the player's names or email", () => {
  const patch = suggestPatch("guardian", jane);
  assert.deepEqual(patch, { parentName: "Jane Doe", guardianEmail: "jane@example.com" });
  for (const key of ["firstName", "lastName", "playerEmail"]) assert.equal(key in patch, false, key);
  assert.deepEqual(suggestPatch("guardian", { ...jane, email: "" }), { parentName: "Jane Doe" });
});

test("the row hint names what a pick fills, and says so when it replaces what is typed", () => {
  const typed = { ...emptyAnswers(), firstName: "Ja", lastName: "", playerEmail: "", parentName: "" };
  assert.equal(suggestFillHint("player", "firstName", typed), "Fills first name, last name and email", "only the field itself holds text");
  assert.equal(suggestFillHint("player", "firstName", { ...typed, lastName: "Smith" }), "Fills first name, last name and email, replacing what is typed");
  assert.equal(suggestFillHint("player", "lastName", { ...typed, firstName: "", lastName: "Do" }), "Fills first name, last name and email");
  assert.equal(suggestFillHint("player", "lastName", { ...typed, lastName: "Do", playerEmail: "x@y.z" }), "Fills first name, last name and email, replacing what is typed");
  assert.equal(suggestFillHint("player", "playerEmail", { ...typed, firstName: "", playerEmail: "ja" }), "Fills first and last name", "the email field keeps the plan 0027 wording");
  assert.equal(suggestFillHint("player", "playerEmail", typed), "Fills first and last name, replacing what is typed");
  assert.equal(suggestFillHint("guardian", "guardianEmail", { ...typed, parentName: "Pat" }), "Fills parent name, replacing what is typed");
});

/** A fetch that records each URL and answers with the matches. */
function fakeFetch(matches: LookupContact[] = [jane]) {
  const urls: string[] = [];
  const fetcher = (async (input: string | URL | Request) => { urls.push(String(input)); return new Response(JSON.stringify({ matches }), { status: 200 }); }) as unknown as typeof fetch;
  return { urls, fetcher };
}

test("typing waits a full second after the last change, asks the suggest route once with the final text, and cancels what came before", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    assert.equal(LOOKUP_DELAY_MS, 1000, "the debounce is one second on first name, last name and email");
    const { urls, fetcher } = fakeFetch();
    const results: LookupContact[][] = [];
    // The form's hook does this on every keystroke: cancel the last request, start again with the new text.
    let cancel = scheduleLookup("ja", () => undefined, contacts => results.push(contacts), LOOKUP_DELAY_MS, fetcher, suggestUrl);
    mock.timers.tick(600);
    cancel(); cancel = scheduleLookup("jan", () => undefined, contacts => results.push(contacts), LOOKUP_DELAY_MS, fetcher, suggestUrl);
    mock.timers.tick(600);
    await settle();
    assert.deepEqual(urls, [], "600 ms after the last change nothing has been sent, though the first keystroke is 1.2 s old");
    cancel(); cancel = scheduleLookup("jane", () => undefined, contacts => results.push(contacts), LOOKUP_DELAY_MS, fetcher, suggestUrl);
    mock.timers.tick(999);
    await settle();
    assert.deepEqual(urls, []);
    mock.timers.tick(1);
    await settle();
    assert.deepEqual(urls, ["/api/onboarding/contacts/suggest?q=jane"], "one request, for the text in the field now");
    assert.deepEqual(results, [[jane]]);
  } finally { mock.timers.reset(); }
});

test("a request already running is aborted by the next change, and its late answer is dropped", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const signals: AbortSignal[] = [];
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const fetcher = (async (_input: string | URL | Request, init?: RequestInit) => { signals.push(init!.signal!); await held; return new Response(JSON.stringify({ matches: [jane] }), { status: 200 }); }) as unknown as typeof fetch;
    const results: LookupContact[][] = [];
    const cancel = scheduleLookup("jane", () => undefined, contacts => results.push(contacts), LOOKUP_DELAY_MS, fetcher, suggestUrl);
    mock.timers.tick(1000);
    await settle();
    assert.equal(signals.length, 1, "the request is running");
    cancel(); // the next keystroke
    assert.equal(signals[0].aborted, true, "so the running request is aborted");
    release();
    await settle();
    assert.deepEqual(results, [], "an answer for text no longer in the field is dropped");
  } finally { mock.timers.reset(); }
});

test("a failed suggest request gives no matches, so the form carries on", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const results: LookupContact[][] = [];
    const fetcher = (async () => new Response(JSON.stringify({ error: "x" }), { status: 502 })) as unknown as typeof fetch;
    scheduleLookup("jane", () => undefined, contacts => results.push(contacts), 0, fetcher, suggestUrl);
    mock.timers.tick(0);
    await settle();
    assert.deepEqual(results, [[]]);
  } finally { mock.timers.reset(); }
});
