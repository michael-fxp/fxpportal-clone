import assert from "node:assert/strict";
import test from "node:test";
import { markGate, serverTimingHeader, withServerTiming } from "../src/server/server-timing";

// Issue #536 (PRD #535, decision 12): the Server-Timing header the Worker adds to page responses (gate time from the (app) layout, total time to the headers).

const clock = (...times: number[]) => () => times.shift() ?? 0;
const html = (body = "<p>ok</p>", init: ResponseInit = {}) => new Response(body, { ...init, headers: { "content-type": "text/html; charset=utf-8", ...(init.headers ?? {}) } });

test("serverTimingHeader: gate and total in milliseconds, one decimal; no gate when the layout did not mark one", () => {
  assert.equal(serverTimingHeader({ gate: 12.345, total: 45.66 }), "gate;dur=12.3, total;dur=45.7");
  assert.equal(serverTimingHeader({ total: 3 }), "total;dur=3");
  assert.equal(serverTimingHeader({ gate: -1, total: 0 }), "gate;dur=0, total;dur=0");
});

test("withServerTiming: the gate marked during the request and the total time go on an HTML page; the body is passed through", async () => {
  const response = await withServerTiming(async () => { markGate(130); return html("<p>shell</p>", { status: 200, headers: { "x-other": "kept" } }); }, clock(100, 180));
  assert.equal(response.headers.get("server-timing"), "gate;dur=30, total;dur=80");
  assert.equal(response.headers.get("x-other"), "kept");
  assert.equal(await response.text(), "<p>shell</p>");
});

test("withServerTiming: only the first gate mark counts; an RSC response is timed too; a page with no gate gets the total only", async () => {
  const twice = await withServerTiming(async () => { markGate(110); markGate(150); return new Response("0:[]", { headers: { "content-type": "text/x-component" } }); }, clock(100, 200));
  assert.equal(twice.headers.get("server-timing"), "gate;dur=10, total;dur=100");
  const plain = await withServerTiming(async () => html(), clock(0, 5));
  assert.equal(plain.headers.get("server-timing"), "total;dur=5");
});

test("withServerTiming: JSON and body-less redirects are left as they are; a redirect with an HTML body gets the total; requests do not share a gate", async () => {
  const json = Response.json({ ok: true });
  assert.equal(await withServerTiming(async () => json), json);
  const redirect = new Response(null, { status: 307, headers: { location: "/login" } });
  assert.equal(await withServerTiming(async () => redirect), redirect);
  const toLogin = await withServerTiming(async () => html("", { status: 307, headers: { location: "/login" } }), clock(0, 4));
  assert.equal(toLogin.status, 307);
  assert.equal(toLogin.headers.get("location"), "/login");
  assert.equal(toLogin.headers.get("server-timing"), "total;dur=4");
  const [first, second] = await Promise.all([
    withServerTiming(async () => { markGate(); await new Promise(done => setTimeout(done, 5)); return html(); }),
    withServerTiming(async () => { await new Promise(done => setTimeout(done, 1)); return html(); }),
  ]);
  assert.match(first.headers.get("server-timing")!, /^gate;dur=[\d.]+, total;dur=[\d.]+$/);
  assert.match(second.headers.get("server-timing")!, /^total;dur=[\d.]+$/, "the other request's gate is not seen here");
});

test("markGate outside a timed request (next dev, tests) does nothing", () => {
  assert.doesNotThrow(() => markGate());
});
