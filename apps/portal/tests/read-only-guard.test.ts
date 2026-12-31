import assert from "node:assert/strict";
import test from "node:test";
import { PUT as cvAnswersPut, GET as cvAnswersGet } from "../src/app/api/player/cv/answers/route";
import { POST as cvSubmit } from "../src/app/api/player/cv/answers/submit/route";
import { POST as cvChoice } from "../src/app/api/player/cv/choice/route";
import { POST as cvDecision } from "../src/app/api/player/cv/decision/route";
import { POST as cvImportIntake } from "../src/app/api/player/cv/import-intake/route";
import { POST as cvPhoto } from "../src/app/api/player/cv/photo/route";
import { DELETE as cvDelete } from "../src/app/api/player/cv/route";
import { POST as cvUpdateRequest } from "../src/app/api/player/cv/update-request/route";
import { POST as cvUpload } from "../src/app/api/player/cv/upload/route";
import { POST as videoPost, DELETE as videoDelete } from "../src/app/api/player/video/route";
import { POST as videoUpload } from "../src/app/api/player/video/upload/route";
import { POST as videoCvPhoto } from "../src/app/api/player/video/cv-photo/route";
import { POST as videoDecision } from "../src/app/api/player/video/decision/route";
import { POST as videoFilmingGuide } from "../src/app/api/player/video/filming-guide/route";
import { POST as videoTooFewClips } from "../src/app/api/player/video/too-few-clips/route";
import { POST as videoNewFootage } from "../src/app/api/player/video/new-footage/route";
import { PUT as shortlistDraft } from "../src/app/api/player/shortlist/draft/route";
import { POST as extraClips } from "../src/app/api/player/market/extra-clips/route";
import { DELETE as photoDelete, POST as photoPost } from "../src/app/api/player/photo/route";
import { PUT as guardianPut } from "../src/app/api/player/guardian/route";
import { POST as opportunityResponse } from "../src/app/api/player/opportunities/requests/[id]/response/route";
import { POST as messagesPost } from "../src/app/api/player/messages/route";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReadOnlyNotice } from "../src/components/read-only-notice";
import { MIGRATED_LOCKS, readOnlyLine } from "../src/lib/migrated-access";
import { readOnlyAccount } from "../src/server/migrated-access";
import { ACTIVE, STUB, configFor, cookieFor, fakeGhl, ghlFetch, importWorld, person, routeRequest, withBindings, seedPlayers } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";

/*
 * Issue #502 decision 4 (QA fix on PR #513): one read-only guard (`readOnlyRefusal`) refuses every profile, CV and footage write of a Paused or Completed migrated player
 * with 409 `{ error, readOnly }`, before the body is read. One case per covered route family; reads and Messages stay open; Active again passes the guard.
 */
Object.assign(globalThis, { React });
let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith(STUB)) return ghlFetch(ghl)(url, init);
    throw new Error("Network is off in tests.");
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });
const quiet = () => { const errors = console.error, warn = console.warn; console.error = () => undefined; console.warn = () => undefined; return () => { console.error = errors; console.warn = warn; }; };

type Route = (request: Request) => Promise<Response>;
const params = { params: Promise.resolve({ id: "req-1" }) };
/** Every covered route, by family: [name, method, handler]. */
const COVERED: Record<string, [string, string, Route][]> = {
  cv: [
    ["/api/player/cv/answers", "PUT", cvAnswersPut], ["/api/player/cv/answers/submit", "POST", cvSubmit], ["/api/player/cv/choice", "POST", cvChoice],
    ["/api/player/cv/decision", "POST", cvDecision], ["/api/player/cv/import-intake", "POST", cvImportIntake], ["/api/player/cv/photo", "POST", cvPhoto],
    ["/api/player/cv", "DELETE", cvDelete], ["/api/player/cv/update-request", "POST", cvUpdateRequest], ["/api/player/cv/upload", "POST", cvUpload],
  ],
  footage: [
    ["/api/player/video", "POST", videoPost], ["/api/player/video", "DELETE", videoDelete], ["/api/player/video/upload", "POST", videoUpload],
    ["/api/player/video/cv-photo", "POST", videoCvPhoto], ["/api/player/video/decision", "POST", videoDecision], ["/api/player/video/filming-guide", "POST", videoFilmingGuide],
    ["/api/player/video/too-few-clips", "POST", videoTooFewClips], ["/api/player/video/new-footage", "POST", videoNewFootage], ["/api/player/shortlist/draft", "PUT", shortlistDraft], ["/api/player/market/extra-clips", "POST", extraClips],
  ],
  profile: [["/api/player/guardian", "PUT", guardianPut], ["/api/player/photo", "POST", photoPost], ["/api/player/photo", "DELETE", photoDelete]],
  opportunities: [["/api/player/opportunities/requests/req-1/response", "POST", request => opportunityResponse(request, params)]],
};

async function paused() {
  const made = await importWorld(), { database, files } = made;
  ghl = fakeGhl([person("c-ann", "Ann", "One", { tags: ACTIVE })]);
  await seedPlayers(configFor(ghl), database, { id: "admin-1" }, [{ contactId: "c-ann", status: "active" }], { database, environment: "production", testRecipients: [] });
  await database.prepare("UPDATE account SET status = 'active', password_reset_required = 0, emailVerified = 1 WHERE role = 'player'").run();
  const accountId = (await database.prepare("SELECT account_id FROM player_account_contacts WHERE contact_id = 'c-ann'").first<{ account_id: string }>())!.account_id;
  const cookie = await cookieFor(database, accountId);
  const call = (path: string, method: string, route: Route) => withBindings(database, files, async () => {
    const response = await route(routeRequest(path, {}, cookie, method));
    return { status: response.status, body: await response.json().catch(() => ({})) as { error?: string; readOnly?: string } };
  });
  const setStatus = (status: string) => database.prepare("UPDATE player_contacts SET status = ? WHERE contact_id = 'c-ann'").bind(status).run();
  return { ...made, call, setStatus };
}

for (const [family, routes] of Object.entries(COVERED)) {
  test(`read-only guard, ${family}: Paused and Completed get 409 with the reason; Active passes the guard`, async () => {
    const s = await paused(), restore = quiet();
    try {
      for (const status of ["paused", "completed"] as const) {
        await s.setStatus(status);
        const line = MIGRATED_LOCKS[status === "paused" ? "membership_paused" : "membership_completed"].message;
        for (const [path, method, route] of routes) assert.deepEqual(await s.call(path, method, route), { status: 409, body: { error: line, readOnly: status } }, `${status}: ${method} ${path}`);
      }
      await s.setStatus("active");
      for (const [path, method, route] of routes) assert.equal((await s.call(path, method, route)).body.readOnly, undefined, `active: ${method} ${path} passes the guard`);
    } finally { restore(); await s.proxy.dispose(); }
  });
}

test("issue #793, read-only guard: a player onboarded in the portal is refused every covered write once Completed, and none when Paused, Active or renewed", async () => {
  const s = await paused(), restore = quiet();
  try {
    await s.database.prepare("UPDATE player_contacts SET migrated_live_at = NULL").run();
    const line = MIGRATED_LOCKS.membership_completed.message, routes = Object.values(COVERED).flat();
    await s.setStatus("completed");
    for (const [path, method, route] of routes) assert.deepEqual(await s.call(path, method, route), { status: 409, body: { error: line, readOnly: "completed" } }, `completed: ${method} ${path}`);
    assert.equal((await s.call("/api/player/cv/answers", "GET", cvAnswersGet)).body.readOnly, undefined, "reading stays open");
    assert.equal((await s.call("/api/player/messages", "POST", messagesPost)).body.readOnly, undefined, "Messages stays open");
    for (const status of ["paused", "active"]) {
      await s.setStatus(status);
      for (const [path, method, route] of routes) assert.equal((await s.call(path, method, route)).body.readOnly, undefined, `${status}: ${method} ${path} passes the guard`);
    }
  } finally { restore(); await s.proxy.dispose(); }
});

test("read-only guard: reading the CV form and sending a message stay open for a Paused player", async () => {
  const s = await paused(), restore = quiet();
  try {
    await s.setStatus("paused");
    const read = await s.call("/api/player/cv/answers", "GET", cvAnswersGet);
    assert.notEqual(read.status, 409);
    assert.equal(read.body.readOnly, undefined);
    const message = await s.call("/api/player/messages", "POST", messagesPost);
    assert.equal(message.body.readOnly, undefined, "Messages never reads the guard");
    assert.notEqual(message.status, 409);
  } finally { restore(); await s.proxy.dispose(); }
});

test("read-only Home steps: a Paused or Completed player's CV and video steps show the read-only notice (the line and Messages), never a form; Active has none", async () => {
  const s = await paused();
  try {
    const accountId = (await s.database.prepare("SELECT account_id FROM player_account_contacts WHERE contact_id = 'c-ann'").first<{ account_id: string }>())!.account_id;
    for (const status of ["paused", "completed"] as const) {
      await s.setStatus(status);
      assert.equal(await readOnlyAccount(s.database, accountId), status);
      const markup = renderToStaticMarkup(createElement(ReadOnlyNotice, { title: "Your CV", line: readOnlyLine(status) }));
      assert.ok(markup.includes(readOnlyLine(status)) && markup.includes('href="/player/messages"'), "says why, links Messages");
      assert.ok(!/<form|<input|<textarea|<button/.test(markup), "no usable form");
    }
    await s.setStatus("active");
    assert.equal(await readOnlyAccount(s.database, accountId), null);
  } finally { await s.proxy.dispose(); }
});
