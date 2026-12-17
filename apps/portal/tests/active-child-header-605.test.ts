import assert from "node:assert/strict";
import test from "node:test";
import { installActiveChildHeader } from "../src/lib/active-child-header";
import { ACTIVE_CHILD_HEADER } from "../src/lib/portal-context";

/*
 * Issue #605 (epic #606): a guardian's page names the child on screen on every write it sends (`installActiveChildHeader`), so a switch in another tab cannot move a write to the
 * other child. These tests install it on a fake browser scope and check the requests the server would receive: fetch (JSON, FormData upload, Request object) and XMLHttpRequest.
 */
const ORIGIN = "https://portal.example.test";
function browser() {
  const sent: { url: string; method: string; child: string | null; kind: "fetch" | "xhr" }[] = [];
  const fetchStub = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : null;
    const headers = new Headers(init?.headers ?? request?.headers);
    sent.push({ url: request ? request.url : String(input), method: init?.method ?? request?.method ?? "GET", child: headers.get(ACTIVE_CHILD_HEADER), kind: "fetch" });
    return new Response("{}");
  }) as typeof fetch;
  class FakeXhr {
    headers = new Map<string, string>(); method = ""; url = "";
    open(method: string, url: string | URL) { this.method = method; this.url = String(url); }
    setRequestHeader(name: string, value: string) { this.headers.set(name.toLowerCase(), value); }
    send() { sent.push({ url: this.url, method: this.method, child: this.headers.get(ACTIVE_CHILD_HEADER) ?? null, kind: "xhr" }); }
  }
  const scope = { fetch: fetchStub, XMLHttpRequest: FakeXhr as unknown as typeof XMLHttpRequest, location: { href: `${ORIGIN}/player/home`, origin: ORIGIN } };
  return { sent, scope, Xhr: FakeXhr };
}

test("every write to this site's API carries the child on screen; reads and other sites' requests do not", async () => {
  const { sent, scope, Xhr } = browser();
  installActiveChildHeader("player-alex", scope);
  await scope.fetch("/api/player/check-in", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  await scope.fetch("/api/player/cv/upload", { method: "POST", body: new FormData() });
  await scope.fetch("/api/player/cv/answers", { method: "PUT", body: "{}" });
  await scope.fetch(new Request(`${ORIGIN}/api/player/messages`, { method: "POST", headers: { "x-other": "kept" }, body: "{}" }));
  await scope.fetch(`${ORIGIN}/api/notifications/read`, { method: "POST" });
  const xhr = new Xhr() as unknown as XMLHttpRequest; xhr.open("POST", "/api/player/video/files"); xhr.send();
  assert.deepEqual(sent.map(request => [request.kind, request.method, request.child]), [
    ["fetch", "POST", "player-alex"], ["fetch", "POST", "player-alex"], ["fetch", "PUT", "player-alex"], ["fetch", "POST", "player-alex"], ["fetch", "POST", "player-alex"], ["xhr", "POST", "player-alex"],
  ]);
  sent.length = 0;
  await scope.fetch("/api/player/messages");
  await scope.fetch("/api/player/messages", { method: "GET" });
  await scope.fetch("https://other.example.test/api/player/check-in", { method: "POST" });
  await scope.fetch("/some/page", { method: "POST" });
  const read = new Xhr() as unknown as XMLHttpRequest; read.open("GET", "/api/player/video/files/1"); read.send();
  assert.deepEqual(sent.map(request => request.child), [null, null, null, null, null], "nothing but a write to this site's API is changed");
});

test("installing again keeps the one patch; a different child reloads the page and never retargets this page's writes", async () => {
  const { sent, scope } = browser();
  let reloads = 0;
  (scope.location as { reload?: () => void }).reload = () => { reloads += 1; };
  installActiveChildHeader("player-alex", scope);
  const patched = scope.fetch;
  installActiveChildHeader("player-alex", scope);
  assert.equal(reloads, 0, "same child: nothing to do");
  installActiveChildHeader("player-bea", scope);
  assert.equal(scope.fetch, patched, "patched once");
  assert.equal(reloads, 1, "another child: the page reloads");
  await scope.fetch("/api/player/check-in", { method: "POST" });
  assert.equal(sent[0].child, "player-alex", "until the reload, writes still name the child this page was loaded for, so the server refuses them");
});
