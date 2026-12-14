import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { GET as activityRoute } from "../src/app/api/players/[id]/activity/route";
import { GhlError } from "../src/server/ghl";
import { COPY_MAX_AGE_MS, REFRESH_RETRY_MS, copyFirst, playerCopyFirst, resetCopyRefreshes } from "../src/server/ghl-copy";
import type { Defer } from "../src/server/ghl-copy";
import { ownContactFromCopy } from "../src/server/own-contact";
import { getOwnPlayerDetail, getOwnPlayerJourney, getPlayerDetail } from "../src/server/player-detail";
import { fitContext } from "../src/server/opportunity-requests";
import { playerIsLive } from "../src/server/player-stage";
import { ACTIVE, configFor, cookieFor, fakeGhl, importWorld, person, routeRequest, seedPlayers, withBindings } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";

/*
 * Issue #538 (PRD #535, decision 6, AC 6 and 7): the copy-first read. The D1 copy answers the render; a copy older than 15 minutes is refreshed from GHL after the response
 * (handed to `defer`, never awaited), once; with no copy nothing reads GHL before the shell. A local D1 and a fake GHL that records every call. Names are made up.
 */
const NOW = Date.parse("2026-12-14T12:00:00.000Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

/** A `Defer` that keeps the work, as `ctx.waitUntil` does, so a test can wait for it after the read answered. */
function deferred() {
  const work: Promise<unknown>[] = [];
  const defer: Defer = promise => { work.push(promise); };
  return { defer, work, settle: () => Promise.all(work) };
}

/** Captures console.error and console.warn lines while `run` runs. */
async function logs<T>(run: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const lines: string[] = [], error = console.error, warn = console.warn;
  console.error = (line: unknown) => { lines.push(String(line)); };
  console.warn = (line: unknown) => { lines.push(String(line)); };
  try { return { value: await run(), lines }; } finally { console.error = error; console.warn = warn; }
}

test("copyFirst: a fresh copy is answered with no refresh; no copy answers none and starts nothing", async () => {
  resetCopyRefreshes();
  let refreshes = 0;
  const { defer, work } = deferred();
  const fresh = await copyFirst({ key: "k-fresh", event: "test_copy", defer, now: NOW, read: async () => ({ value: "v", copiedAt: ago(COPY_MAX_AGE_MS - 60_000) }), refresh: async () => { refreshes++; } });
  assert.deepEqual(fresh, { status: "copy", value: "v", copiedAt: ago(COPY_MAX_AGE_MS - 60_000), stale: false });
  const none = await copyFirst({ key: "k-none", event: "test_copy", defer, now: NOW, read: async () => undefined, refresh: async () => { refreshes++; } });
  assert.deepEqual(none, { status: "none" });
  assert.equal(work.length, 0, "nothing handed to waitUntil");
  assert.equal(refreshes, 0);
});

test("copyFirst: a stale copy is answered at once and refreshed once, after the read, without being awaited; no second refresh while one runs or within the retry window", async () => {
  resetCopyRefreshes();
  let refreshes = 0, release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  const { defer, work, settle } = deferred();
  const read = async () => ({ value: "old", copiedAt: ago(COPY_MAX_AGE_MS + 60_000) });
  const refresh = async () => { refreshes++; await gate; };
  const first = await copyFirst({ key: "k-stale", event: "test_copy", defer, now: NOW, read, refresh });
  assert.deepEqual(first, { status: "copy", value: "old", copiedAt: ago(COPY_MAX_AGE_MS + 60_000), stale: true }, "the read answers while the refresh is still running");
  assert.equal(work.length, 1, "the refresh is handed to waitUntil");
  // A second read in the same request (the sidebar and the page) while it runs: no second refresh.
  await copyFirst({ key: "k-stale", event: "test_copy", defer, now: NOW, read, refresh });
  assert.equal(work.length, 1);
  release();
  await settle();
  assert.equal(refreshes, 1, "one refresh");
  // Within the retry window no new refresh starts; after it, one does.
  await copyFirst({ key: "k-stale", event: "test_copy", defer, now: NOW + REFRESH_RETRY_MS - 1, read, refresh });
  assert.equal(work.length, 1);
  await copyFirst({ key: "k-stale", event: "test_copy", defer, now: NOW + REFRESH_RETRY_MS + 1, read, refresh });
  await settle();
  assert.equal(refreshes, 2);
});

test("copyFirst: a failed refresh never reaches the read; it logs the event and the GHL status only (no ID, name or email)", async () => {
  resetCopyRefreshes();
  const { defer, settle } = deferred();
  const { value, lines } = await logs(async () => {
    const read = await copyFirst({ key: "player:c-secret", event: "player_copy", defer, now: NOW, read: async () => ({ value: "from D1", copiedAt: ago(COPY_MAX_AGE_MS * 4) }),
      refresh: async () => { throw new GhlError("GHL says no for ann@example.test (c-secret)", 502, 503); } });
    await settle();
    return read;
  });
  assert.equal(value.status === "copy" && value.value, "from D1", "the page still renders from D1");
  assert.deepEqual(lines.map(line => JSON.parse(line) as unknown), [{ event: "player_copy_refresh_failed", status: 502, upstream: 503 }]);
  assert.doesNotMatch(lines.join("\n"), /c-secret|ann@example|Ann/);
});

const KEYED = [
  { id: "ps", name: "Program Status", fieldKey: "contact.program_status", dataType: "MULTIPLE_OPTIONS" },
  { id: "pp", name: "Primary Position", fieldKey: "contact.primary_position", dataType: "MULTIPLE_OPTIONS" },
];
const keyedGhl = (state: FakeGhl): FakeGhl => ({ ...state, fields: KEYED });
const copiedAt = async (database: D1Database, id: string) => (await database.prepare("SELECT contact_copied_at AS at FROM player_contacts WHERE contact_id = ?").bind(id).first<{ at: string | null }>())?.at ?? null;

test("playerCopyFirst on D1: fresh, no GHL call; stale, the old copy now and one refresh after it (GHL reads only) that the next read shows; no copy, none and no GHL call", async () => {
  resetCopyRefreshes();
  const { proxy, database } = await importWorld();
  try {
    const state = keyedGhl(fakeGhl([person("c1", "Ann", "One", { tags: ACTIVE, email: "ann@example.test" }), person("c2", "Bo", "Two", { tags: ACTIVE })]));
    const config = configFor(state);
    await seedPlayers(config, database, { id: "admin-1" }, [{ contactId: "c1", status: "active" }]);
    const now = Date.now(), { defer, work, settle } = deferred();
    state.calls = [];
    const fresh = await playerCopyFirst(config, database, "c1", defer, now);
    assert.deepEqual([fresh.status, fresh.status === "copy" && fresh.stale, fresh.status === "copy" && fresh.value.player.name], ["copy", false, "Ann One"]);
    assert.deepEqual(state.calls, [], "fresh: no GHL call");
    // Stale: GHL has a new last name since the copy.
    await database.prepare("UPDATE player_contacts SET contact_copied_at = ? WHERE contact_id = 'c1'").bind(new Date(now - COPY_MAX_AGE_MS - 60_000).toISOString()).run();
    state.contacts[0] = { ...state.contacts[0], lastName: "Renamed" };
    const stale = await playerCopyFirst(config, database, "c1", defer, now);
    assert.deepEqual([stale.status, stale.status === "copy" && stale.stale, stale.status === "copy" && stale.value.player.name], ["copy", true, "Ann One"], "this render: the D1 copy");
    assert.equal(work.length, 1);
    await settle();
    assert.ok(state.calls.length > 0 && state.calls.every(call => call.method === "GET"), "the refresh only reads GHL");
    assert.ok(Date.parse((await copiedAt(database, "c1"))!) >= now - 1000, "the copy was taken again");
    const next = await playerCopyFirst(config, database, "c1", defer, Date.now());
    assert.deepEqual([next.status === "copy" && next.stale, next.status === "copy" && next.value.player.name], [false, "Ann Renamed"], "the next render shows the new data");
    // No copy (no row): none, and nothing reads GHL.
    state.calls = [];
    assert.deepEqual(await playerCopyFirst(config, database, "c2", defer, now), { status: "none" });
    assert.deepEqual(state.calls, []);
    assert.equal(work.length, 1, "no refresh for a contact with no copy");
  } finally { await proxy.dispose(); }
});

test("playerCopyFirst on D1: a stale copy with GHL down still renders from D1; the failed refresh logs no PII and leaves the copy as it was", async () => {
  resetCopyRefreshes();
  const { proxy, database } = await importWorld();
  try {
    const state = keyedGhl(fakeGhl([person("c1", "Ann", "One", { tags: ACTIVE, email: "ann@example.test" })]));
    const config = configFor(state);
    await seedPlayers(config, database, { id: "admin-1" }, [{ contactId: "c1", status: "active" }]);
    const old = new Date(Date.now() - COPY_MAX_AGE_MS * 3).toISOString();
    await database.prepare("UPDATE player_contacts SET contact_copied_at = ? WHERE contact_id = 'c1'").bind(old).run();
    state.fail = 503;
    const { defer, settle } = deferred();
    const { value, lines } = await logs(async () => { const read = await playerCopyFirst(config, database, "c1", defer); await settle(); return read; });
    assert.equal(value.status === "copy" && value.value.player.name, "Ann One");
    assert.equal(await copiedAt(database, "c1"), old);
    // The GHL client logs its own failed request (the path, with the contact ID, as before #538); the refresh's event carries the status only.
    assert.deepEqual(lines.map(line => JSON.parse(line) as unknown).filter(line => (line as { event: string }).event.startsWith("player_copy")), [{ event: "player_copy_refresh_failed", status: 502, upstream: 503 }]);
    assert.doesNotMatch(lines.join("\n"), /ann@example|Ann|One/, "no name or email in any line");
  } finally { await proxy.dispose(); }
});

/** A player account linked to `c1` (approved registration), as the player pages resolve it. */
async function linkPlayer(database: D1Database) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES ('player-1','Ann','ann@example.test','player','active',1,NULL,0,0)").run();
  await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,ghl_contact_id,player_account_id) VALUES ('s1','ann@example.test','{}','[]','approved','c1','player-1')").run();
  return { id: "player-1", email: "ann@example.test", name: "Ann" };
}

test("AC 6: with the D1 copy, the reads of the 5 pages (player Home, My profile, Market, Opportunities, players/[id]) and of the shell make no GHL request; the GHL client is stubbed and counts", async () => {
  resetCopyRefreshes();
  const { proxy, database } = await importWorld();
  const realFetch = globalThis.fetch;
  let network = 0;
  globalThis.fetch = (async () => { network++; throw new Error("no network in this test"); }) as typeof fetch;
  try {
    const state = keyedGhl(fakeGhl([person("c1", "Ann", "One", { tags: ACTIVE, email: "ann@example.test" })]));
    const config = configFor(state);
    await seedPlayers(config, database, { id: "admin-1" }, [{ contactId: "c1", status: "active" }]);
    const account = await linkPlayer(database), { defer, work } = deferred();
    state.calls = [];
    // Before the shell (app-gate `playerLiveNow`, `gateFor`'s unpaid profile): the contact from D1, the steps and the live check.
    const own = await ownContactFromCopy(config, database, account, defer);
    assert.equal(own.status, "ready");
    if (own.status !== "ready") return;
    const journey = await getOwnPlayerJourney(config, database, account, own);
    await playerIsLive(database, account.id, journey.steps);
    // The pages' bodies: Home and My profile (the record), Market and Opportunities (the live check and the fit), and players/[id].
    assert.equal((await getOwnPlayerDetail(config, database, account, own)).status, "ready");
    await fitContext(database, account.id, { positions: own.player.positions, passports: own.player.passportCountry }, "Asia/Manila", Date.now());
    const detail = await getPlayerDetail(config, database, "c1", { activity: false, defer });
    assert.equal(detail?.player.name, "Ann One");
    assert.deepEqual(detail?.activity, [], "players/[id] leaves the activity feed for its tab (AC 7)");
    assert.deepEqual(state.calls, [], "no GHL request");
    assert.equal(network, 0, "no other network request");
    assert.equal(work.length, 0, "fresh copies: no refresh");
  } finally { globalThis.fetch = realFetch; await proxy.dispose(); }
});

test("AC 6: with no D1 copy, the shell's reads still make no GHL request (the contact is no_copy, the live check uses the D1 migration date); only the page's streamed read asks GHL", async () => {
  resetCopyRefreshes();
  const { proxy, database } = await importWorld();
  try {
    const state = keyedGhl(fakeGhl([person("c1", "Ann", "One", { tags: ACTIVE, email: "ann@example.test" })]));
    const config = configFor(state);
    await seedPlayers(config, database, { id: "admin-1" }, [{ contactId: "c1", status: "active" }]);
    await database.prepare("UPDATE player_contacts SET contact_json = '{}', contact_copied_at = NULL, migrated_live_at = '2026-12-01T00:00:00.000Z' WHERE contact_id = 'c1'").run();
    const account = await linkPlayer(database), { defer, work } = deferred();
    await database.prepare("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('player-1','c1','admin-1')").run();
    state.calls = [];
    assert.deepEqual(await ownContactFromCopy(config, database, account, defer), { status: "no_copy" });
    assert.equal(await playerIsLive(database, account.id, undefined), true, "a migrated player is live from D1 alone");
    assert.deepEqual(state.calls, [], "nothing before the shell asks GHL");
    assert.equal(work.length, 0);
    // The page's own section (players/[id] in its Suspense): GHL live, as before.
    const detail = await getPlayerDetail(config, database, "c1", { activity: false, defer });
    assert.equal(detail?.copiedAt, null);
    assert.ok(state.calls.some(call => call.path === "/contacts/c1"));
  } finally { await proxy.dispose(); }
});

test("AC 6: the layout's gates read the player's contact from D1 only (no GHL-reading helper before the shell)", async () => {
  const gate = await readFile("src/server/app-gate.ts", "utf8");
  assert.match(gate, /ownPlayerProfileFromCopy\(\)/);
  assert.match(gate, /playerIsLive\(database, accountId, await ownPlayerStepsFromCopy\(\)\)/);
  assert.doesNotMatch(gate, /ownPlayerSteps\(\)|ownPlayerProfile\(\)|resolveOwnContact|ghlConfig|playerProfile\(/);
  const layout = await readFile("src/app/(app)/layout.tsx", "utf8");
  assert.doesNotMatch(layout, /server\/ghl"|resolveOwnContact|ownPlayerSteps\(\)|ownPlayerProfile\(\)|playerProfile\(/);
});

test("AC 7: Player Detail never imports its parts behind a click; they load with next/dynamic, and the page asks for the activity feed on open", async () => {
  const detail = await readFile("src/components/player-detail.tsx", "utf8");
  for (const part of ["player-edit-modal", "player-partners-editor", "player-video-board", "cv-card", "payments-card", "player-activity-log", "player-ghl-details", "cv-pdf-modal"]) {
    assert.doesNotMatch(detail, new RegExp(`from "\\./${part}"`), `${part} is not imported by the page's component`);
  }
  const parts = await readFile("src/components/player-detail-parts.tsx", "utf8");
  for (const part of ["player-edit-modal", "player-partners-editor", "player-video-board", "cv-card", "payments-card", "player-activity-log", "player-ghl-details"]) {
    assert.match(parts, new RegExp(`dynamic\\(\\(\\) => import\\("\\./${part}"\\)`), `${part} loads with next/dynamic`);
    assert.doesNotMatch(parts, new RegExp(`^import \\{[^}]*\\} from "\\./${part}"`, "m"), `${part}: type imports only`);
  }
  const page = await readFile("src/app/(app)/players/[id]/page.tsx", "utf8");
  assert.match(page, /getPlayerDetail\(await ghlConfig\(\), await db\(\), id, \{ activity: false \}\)/);
  assert.match(page, /activityHref=\{`\/api\/players\/\$\{encodeURIComponent\(contactId\)\}\/activity`\}/);
});

test("AC 7: GET /api/players/<id>/activity answers the activity feed to admins only (401, 403, 404), read only", async () => {
  resetCopyRefreshes();
  const { proxy, database, files } = await importWorld();
  const realFetch = globalThis.fetch;
  const state = keyedGhl(fakeGhl([person("c1", "Ann", "One", { tags: ACTIVE, email: "ann@example.test" })]));
  globalThis.fetch = ((input: unknown, init?: RequestInit) => configFor(state).fetchImpl!(input as string, init)) as typeof fetch;
  try {
    await seedPlayers(configFor(state), database, { id: "admin-1" }, [{ contactId: "c1", status: "active" }]);
    await linkPlayer(database);
    await database.prepare("INSERT INTO player_pause(id,contact_id,reason,actor_user_id) VALUES ('p1','c1','Injured','admin-1')").run();
    const get = (id: string, cookie = "") => activityRoute(routeRequest(`/api/players/${id}/activity`, undefined, cookie, "GET"), { params: Promise.resolve({ id }) });
    await withBindings(database, files, async () => {
      assert.equal((await get("c1")).status, 401);
      for (const user of ["staff-1", "player-1"]) assert.equal((await get("c1", await cookieFor(database, user))).status, 403, user);
      const admin = await cookieFor(database, "admin-1");
      assert.equal((await get("nobody", admin)).status, 404);
      state.calls = [];
      const answer = await get("c1", admin);
      assert.equal(answer.status, 200);
      assert.equal(answer.headers.get("cache-control"), "no-store");
      const { activity } = await answer.json() as { activity: { title: string }[] };
      assert.ok(activity.some(event => /pause/i.test(event.title)), JSON.stringify(activity));
      assert.deepEqual(state.calls, [], "the profile is the D1 copy");
    });
  } finally { globalThis.fetch = realFetch; await proxy.dispose(); }
});
