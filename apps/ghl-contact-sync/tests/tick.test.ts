import assert from "node:assert/strict";
import test from "node:test";
import { CRON_HEADER, CRON_URL, PAYMENT_SCHEDULE, SYNC_SCHEDULE, paymentTick, tick } from "../src/tick";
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

test("a skipped run (2xx) is logged as done and returned", async () => {
  const { portal } = fakePortal(200, { status: "skipped", seen: 0, added: 0, skipped: 0, error: "not_seeded" });
  const { result, lines } = await quiet(() => tick(portal, "made-up-secret"));
  assert.equal(result.status, "skipped");
  assert.equal(JSON.parse(lines[0]).event, "ghl_contact_sync_done");
});

for (const body of [{}, { status: "failed", error: "write_failed" }, { status: "running" }, "not json"]) {
  test(`a 2xx without a done or skipped status throws and is logged as failed (${JSON.stringify(body)})`, async () => {
    const portal: PortalFetcher = typeof body === "string"
      ? { fetch: async () => new Response(body, { status: 200 }) }
      : fakePortal(200, body).portal;
    await assert.rejects(quiet(() => tick(portal, "made-up-secret")), (error: Error & { lines: string[] }) => {
      assert.match(error.message, /200 without a run status/);
      const line = JSON.parse(error.lines[0]);
      assert.equal(line.event, "ghl_contact_sync_failed");
      assert.equal(line.http, 200);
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

test("the entry point exports its default handler with scheduled() only; the handler awaits the tick and calls noRetry() on a failure", async () => {
  const entry = await import("../src/index");
  assert.deepEqual(Object.keys(entry), ["default"]);
  assert.deepEqual(Object.keys(entry.default), ["scheduled"]);
  const controller = (noRetries: number[]) => ({ cron: "30 18 * * *", scheduledTime: 0, noRetry: () => { noRetries.push(1); } }) as ScheduledController;

  const failed = fakePortal(502, { status: "failed" }), failedRetries: number[] = [];
  const failedEnv = { PORTAL: failed.portal as unknown as Fetcher, SYNC_CRON_SECRET: "made-up-secret" };
  await assert.rejects(quiet(() => entry.default.scheduled(controller(failedRetries), failedEnv)), /502/);
  assert.equal(failed.requests.length, 1);
  assert.equal(failedRetries.length, 1, "a failed run calls noRetry() before rethrowing");

  const done = fakePortal(), doneRetries: number[] = [];
  await quiet(() => entry.default.scheduled(controller(doneRetries), { PORTAL: done.portal as unknown as Fetcher, SYNC_CRON_SECRET: "made-up-secret" }));
  assert.equal(done.requests.length, 1);
  assert.equal(doneRetries.length, 0, "a done run does not call noRetry()");

  const unconfiguredRetries: number[] = [];
  await assert.rejects(quiet(() => entry.default.scheduled(controller(unconfiguredRetries), { PORTAL: done.portal as unknown as Fetcher })), /SYNC_CRON_SECRET/);
  assert.equal(unconfiguredRetries.length, 1, "no secret: noRetry() too");
});

test("plan 0108: the payment tick POSTs to the payment cron path with the secret, and throws on a failed run", async () => {
  const { portal, requests } = fakePortal(200, { status: "done", reminders: 2 });
  const { result } = await quiet(() => paymentTick(portal, "made-up-secret"));
  assert.equal(new URL(requests[0].url).pathname, "/api/payment-flow/cron");
  assert.equal(requests[0].headers.get(CRON_HEADER), "made-up-secret");
  assert.deepEqual(result, { status: "done", reminders: 2 });
  await assert.rejects(quiet(() => paymentTick(fakePortal(500, { status: "failed" }).portal, "s")));
  await assert.rejects(quiet(() => paymentTick(fakePortal().portal, "")));
  assert.equal(PAYMENT_SCHEDULE, "*/15 * * * *"); assert.equal(SYNC_SCHEDULE, "7,22,37,52 * * * *");
});
