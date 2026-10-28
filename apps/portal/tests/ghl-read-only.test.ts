import assert from "node:assert/strict";
import test from "node:test";
import { createContact, deleteContact, findContactByEmail, getContactFields, ghlConfig, isGhlRead, isReadOnly, listPlayers, resetFieldCache, searchContactsByEmail, setProgramStatus, updateContact, updateTags } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";

/*
 * Plan 0055, item 5: staging reads the production GHL location, so GHL_READ_ONLY makes ghl() skip everything that would change it. Reads and the POST to
 * /contacts/search go through; the switch is off when the setting is absent. fetch is always a fake here.
 */
type Call = { url: string; method: string; body?: string };

/** A GHL fake that records what was sent. The field list answers with a Program Status field, so setProgramStatus gets as far as the write. */
function fake(config: Partial<GhlConfig> = {}) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url: url.replace("https://services.leadconnectorhq.com", ""), method: init?.method ?? "GET", body: typeof init?.body === "string" ? init.body : undefined });
    if (url.includes("/customFields")) return Response.json({ customFields: [{ id: "ps", name: "Program Status", fieldKey: "contact.program_status" }] });
    if (url.includes("/contacts/search/duplicate")) return Response.json({ contact: { id: "found-1" } });
    if (url.includes("/contacts/search")) return Response.json({ contacts: [{ id: "c1", email: "a@example.test", firstName: "A", lastName: "B" }], total: 1 });
    if (init?.method === "POST" && url.endsWith("/contacts/")) return Response.json({ contact: { id: "real-new-id" } });
    return Response.json({});
  }) as typeof fetch;
  const full: GhlConfig = { token: "token-xyz", locationId: "loc-1", contactType: "customer", fetchImpl, ...config };
  return { config: full, calls };
}

/** Collects what is logged while `run` executes. */
async function logged(run: () => Promise<unknown>) {
  const lines: string[] = [], original = console.log;
  console.log = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  try { await run(); } finally { console.log = original; }
  return lines;
}

const PERSONAL = { firstName: "Zed", lastName: "Personal", email: "zed.personal@example.test", phone: "+10000000000" };

test("what counts as a read: GET, HEAD and the POST to /contacts/search; everything else is a write", () => {
  for (const [method, path] of [["GET", "/contacts/c1"], ["get", "/contacts/search/duplicate?locationId=l"], ["HEAD", "/x"], ["POST", "/contacts/search"], ["post", "/contacts/search?x=1"]]) assert.equal(isGhlRead(method, path), true, `${method} ${path}`);
  for (const [method, path] of [["POST", "/contacts/"], ["POST", "/contacts/c1/tags"], ["DELETE", "/contacts/c1/tags"], ["PUT", "/contacts/c1"], ["DELETE", "/contacts/c1"], ["POST", "/contacts/search/other"], ["POST", "/contacts/c1/notes"]]) assert.equal(isGhlRead(method, path), false, `${method} ${path}`);
});

test("the setting is off when absent or false, on for anything else (a mistyped value fails safe)", () => {
  for (const value of [undefined, "", "  ", "false", "FALSE", "0", "no", "off"]) assert.equal(isReadOnly(value), false, String(value));
  for (const value of ["true", "TRUE", " true ", "1", "yes", "on", "flase"]) assert.equal(isReadOnly(value), true, value);
});

test("read-only: every write is skipped, logged without contact data, and answered with an empty success", async () => {
  const { config, calls } = fake({ readOnly: true });
  const lines = await logged(async () => {
    await updateTags(config, "c1", "add", ["pro_pathway"]);
    await updateTags(config, "c1", "remove", ["program_paused"]);
    await updateContact(config, "c1", PERSONAL);
    await deleteContact(config, "c1");
    resetFieldCache();
    await setProgramStatus(config, "c1", "Pause");
  });
  assert.deepEqual(calls.filter(call => call.method !== "GET"), [], "no POST, PUT or DELETE reached GHL");
  assert.deepEqual(calls.map(call => call.url), ["/locations/loc-1/customFields?model=contact"], "only the field list (a read) was fetched");
  const events = lines.map(line => JSON.parse(line) as { event: string; method: string; path: string });
  assert.deepEqual(events.map(event => `${event.event} ${event.method} ${event.path}`), [
    "ghl_write_skipped POST /contacts/c1/tags", "ghl_write_skipped DELETE /contacts/c1/tags", "ghl_write_skipped PUT /contacts/c1", "ghl_write_skipped DELETE /contacts/c1", "ghl_write_skipped PUT /contacts/c1",
  ]);
  for (const line of lines) assert.doesNotMatch(line, /Zed|Personal|zed\.personal|\+1000|pro_pathway|Pause|token-xyz/, "the log line holds the method and the path only");
});

test("read-only: createContact returns a made-up id and sends nothing", async () => {
  const { config, calls } = fake({ readOnly: true });
  let first, second;
  const lines = await logged(async () => { first = await createContact(config, PERSONAL); second = await createContact(config, PERSONAL); });
  assert.deepEqual(calls, []);
  assert.match((first as unknown as { id: string }).id, /^skipped-[0-9a-f-]{36}$/);
  assert.notEqual((first as unknown as { id: string }).id, (second as unknown as { id: string }).id, "a fresh id each time");
  assert.equal(lines.length, 2);
  for (const line of lines) assert.doesNotMatch(line, /Zed|Personal|zed\.personal/);
});

test("read-only: reads and /contacts/search still go to GHL", async () => {
  const { config, calls } = fake({ readOnly: true });
  resetFieldCache();
  const lines = await logged(async () => {
    assert.deepEqual(await findContactByEmail(config, "a@example.test"), { id: "found-1" });
    assert.equal((await getContactFields(config)).length, 1);
    assert.equal((await searchContactsByEmail(config, "a@example.test")).length, 1);
    assert.equal((await listPlayers(config, { tab: "onboarding", page: 1, pageSize: 10 })).total, 1);
  });
  assert.deepEqual(lines, [], "nothing was skipped");
  assert.ok(calls.some(call => call.method === "POST" && call.url === "/contacts/search"), "the search POST was sent");
  assert.ok(calls.some(call => call.url.startsWith("/contacts/search/duplicate")), "the duplicate lookup was sent");
});

test("off by default: without readOnly, or with it false, every write is sent as before", async () => {
  for (const config of [fake(), fake({ readOnly: false })]) {
    resetFieldCache();
    const lines = await logged(async () => {
      assert.deepEqual(await createContact(config.config, PERSONAL), { id: "real-new-id" });
      await updateTags(config.config, "c1", "add", ["pro_pathway"]);
      await updateContact(config.config, "c1", PERSONAL);
      await deleteContact(config.config, "c1");
    });
    assert.deepEqual(lines, []);
    assert.deepEqual(config.calls.map(call => `${call.method} ${call.url}`), ["POST /contacts/", "POST /contacts/c1/tags", "PUT /contacts/c1", "DELETE /contacts/c1"]);
  }
});

test("ghlConfig reads GHL_READ_ONLY from the settings: on for true, off when absent", async () => {
  const context = Symbol.for("__cloudflare-context__"), global = globalThis as unknown as Record<symbol, unknown>, previous = global[context];
  const saved = process.env.GHL_READ_ONLY;
  delete process.env.GHL_READ_ONLY;
  const base = { GHL_PRIVATE_TOKEN: "token-xyz", GHL_LOCATION_ID: "loc-1" };
  try {
    global[context] = { env: { ...base }, cf: {}, ctx: { waitUntil: () => undefined } };
    assert.equal((await ghlConfig()).readOnly, false, "absent means off");
    global[context] = { env: { ...base, GHL_READ_ONLY: "true" }, cf: {}, ctx: { waitUntil: () => undefined } };
    assert.equal((await ghlConfig()).readOnly, true);
    global[context] = { env: { ...base, GHL_READ_ONLY: "false" }, cf: {}, ctx: { waitUntil: () => undefined } };
    assert.equal((await ghlConfig()).readOnly, false);
    global[context] = { env: { ...base }, cf: {}, ctx: { waitUntil: () => undefined } };
    process.env.GHL_READ_ONLY = "true";
    assert.equal((await ghlConfig()).readOnly, true, "process.env counts too (a local dotenvx run)");
  } finally {
    global[context] = previous;
    if (saved === undefined) delete process.env.GHL_READ_ONLY; else process.env.GHL_READ_ONLY = saved;
  }
});
