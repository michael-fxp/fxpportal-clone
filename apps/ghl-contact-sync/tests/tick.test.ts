import assert from "node:assert/strict";
import test from "node:test";
import { CRON_HEADER, CRON_URL, tick } from "../src/tick";
import type { PortalFetcher } from "../src/tick";

/* Plan 0083 PR C: the tick with a fake portal binding. No network. */
function fakePortal(status = 200, body: unknown = { status: "done", seen: 3, added: 1, skipped: 1, error: null }) {
  const requests: Request[] = [];
  const portal: PortalFetcher = { fetch: async (request: Request) => { requests.push(request); return Response.json(body, { status }); } };
  return { portal, requests };
}
function quiet<T>(run: () => Promise<T>) {
  const lines: string[] = [], original = console.log;
  console.log = (line: unknown) => { lines.push(String(line)); };
  return run().finally(() => { console.log = original; }).then(result => ({ result, lines }), error => { throw Object.assign(error as Error, { lines }); });
}

test("it POSTs to the portal's cron path with the secret in x-fxp-cron, and returns the run summary", async () => {
  const { portal, requests } = fakePortal();
  const { result, lines } = await quiet(() => tick(portal, "made-up-secret"));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, CRON_URL);
  assert.equal(new URL(requests[0].url).pathname, "/api/players/sync/cron");
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].headers.get(CRON_HEADER), "made-up-secret");
  assert.equal(CRON_HEADER, "x-fxp-cron");
  assert.deepEqual(result, { status: "done", seen: 3, added: 1, skipped: 1, error: null });
  assert.deepEqual(JSON.parse(lines[0]), { event: "ghl_contact_sync_done", http: 200, status: "done", seen: 3, added: 1, skipped: 1 });
  assert.doesNotMatch(lines.join("\n"), /made-up-secret/, "the secret is never logged");
});

for (const status of [401, 403, 500, 502, 503]) {
  test(`it throws on a ${status} answer, so the failed run shows in the Worker's logs`, async () => {
    const { portal } = fakePortal(status, { status: "failed", error: "ghl_incomplete" });
    await assert.rejects(quiet(() => tick(portal, "made-up-secret")), (error: Error & { lines: string[] }) => {
      assert.match(error.message, new RegExp(String(status)));
      assert.deepEqual(JSON.parse(error.lines[0]), { event: "ghl_contact_sync_failed", http: status, status: "failed", error: "ghl_incomplete" });
      return true;
    });
  });
}

test("a non-JSON error answer still throws", async () => {
  const portal: PortalFetcher = { fetch: async () => new Response("Forbidden", { status: 403 }) };
  await assert.rejects(quiet(() => tick(portal, "made-up-secret")), /403/);
});

test("without the secret it calls nothing and throws", async () => {
  for (const secret of [undefined, "", "  "]) {
    const { portal, requests } = fakePortal();
    await assert.rejects(quiet(() => tick(portal, secret)), /SYNC_CRON_SECRET/);
    assert.equal(requests.length, 0);
  }
});

test("the entry point exports its default handler with scheduled() only, and the handler awaits the tick", async () => {
  const entry = await import("../src/index");
  assert.deepEqual(Object.keys(entry), ["default"]);
  assert.deepEqual(Object.keys(entry.default), ["scheduled"]);
  const { portal, requests } = fakePortal(502, { status: "failed" });
  const env = { PORTAL: portal as unknown as Fetcher, SYNC_CRON_SECRET: "made-up-secret" };
  await assert.rejects(quiet(() => entry.default.scheduled({ cron: "30 18 * * *", scheduledTime: 0, noRetry: () => undefined } as ScheduledController, env)), /502/);
  assert.equal(requests.length, 1);
});
