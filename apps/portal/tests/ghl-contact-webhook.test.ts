import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../src/app/api/webhooks/ghl/contact-sync/route";

const request = (body: string) => new Request("https://portal.test/api/webhooks/ghl/contact-sync", { method: "POST", body });

test("echoes the webhook JSON payload", async () => {
  const payload = { contact: { id: "123", tags: ["player"] } };
  const response = await POST(request(JSON.stringify(payload)));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), payload);
});

test("rejects malformed JSON", async () => {
  const response = await POST(request("{"));
  assert.equal(response.status, 400);
});
