import assert from "node:assert/strict";
import test from "node:test";
import { createAccountAuth } from "../src/server/account-auth";
import { getContactFields, resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { GET as openFile } from "../src/app/api/player/video/files/[id]/route";
import { carryOverPasswords, openPortalDb } from "./portal-db";

/*
 * Issue #510: footage files failed to load when the video page asked for several at once. Each file request read GHL live (no `player_contacts` copy for a new-flow player),
 * and the field read shared one module-level in-flight promise across requests, which Workers can cancel as hung. These tests pin both fixes.
 */

const config = (fetchImpl: typeof fetch): GhlConfig => ({ token: "t", locationId: "loc", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" });
const FIELDS = { customFields: [{ id: "f1", name: "Field 1", fieldKey: "contact.f1", dataType: "TEXT" }] };

test("getContactFields: two requests at once never share one pending fetch; one request's calls share its own", async () => {
  resetFieldCache();
  let calls = 0;
  // Request A's read never answers (as a hung or slow GHL call would); request B must not wait on it.
  const hung = (() => { calls++; return new Promise<Response>(() => undefined); }) as typeof fetch;
  const answered = (async () => { calls++; return Response.json(FIELDS); }) as typeof fetch;
  const requestA = config(hung), requestB = config(answered);
  const pendingA = getContactFields(requestA);
  const fieldsB = await Promise.race([getContactFields(requestB), new Promise<"waited">(resolve => setTimeout(() => resolve("waited"), 1_000))]);
  assert.notEqual(fieldsB, "waited", "request B does not await request A's fetch");
  assert.deepEqual(fieldsB, [{ id: "f1", name: "Field 1", fieldKey: "contact.f1", dataType: "TEXT" }]);
  assert.equal(calls, 2, "each request made its own read");
  void pendingA;

  // Within one request (one config), two calls at once share that request's read.
  resetFieldCache();
  let sameRequest = 0;
  const one = config((async () => { sameRequest++; await new Promise(resolve => setTimeout(resolve, 10)); return Response.json(FIELDS); }) as typeof fetch);
  const [first, second] = await Promise.all([getContactFields(one), getContactFields(one)]);
  assert.equal(sameRequest, 1, "one read for one request");
  assert.deepEqual(first, second);
  // The finished list is cached across requests: a new request reads nothing.
  let later = 0;
  await getContactFields(config((async () => { later++; return Response.json(FIELDS); }) as typeof fetch));
  assert.equal(later, 0, "the cached list, not a new read");
  resetFieldCache();
});

/* ---------- The footage route: D1 only ---------- */

const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "footage-510-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB };
const AT = "2026-12-01T10:00:00.000Z";
const realFetch = globalThis.fetch, ghlCalls: string[] = [];
/** GHL's contacts for this test (by ID); anything else answers 400 as GHL does for a missing contact. */
const ghlContacts: Record<string, Record<string, unknown>> = {};
const contactReads = () => ghlCalls.filter(call => call.startsWith("/contacts/")).length;

async function run<T>(body: (database: D1Database, files: R2Bucket) => Promise<T>) {
  const { proxy, database, files } = await openPortalDb();
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { ...ENV, DB: database, PORTAL_FILES: files }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  // Every GHL call is counted; GHL answers as a slow API would, so a live read per file would show.
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    ghlCalls.push(url.slice(STUB.length));
    await new Promise(resolve => setTimeout(resolve, 20));
    const path = url.slice(STUB.length);
    if (path.startsWith("/locations/")) return Response.json({ customFields: [{ id: "cv", name: "Approved CV Link" }] });
    const contact = ghlContacts[decodeURIComponent(path.replace("/contacts/", ""))];
    return contact ? Response.json({ contact }) : new Response("missing", { status: 400 });
  }) as typeof fetch;
  resetFieldCache(); ghlCalls.length = 0;
  for (const key of Object.keys(ghlContacts)) delete ghlContacts[key];
  try { return await body(database, files); } finally { globalThis.fetch = realFetch; global[CONTEXT] = previous; await proxy.dispose(); }
}

async function signedIn(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)")
    .bind(id, `Name ${id}`, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, {
    method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }),
  }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}

/** A new-flow player at Funds received with invoice details sent, a real (not `skipped-`) GHL contact ID and no `player_contacts` row. */
async function newFlowPlayer(database: D1Database, id: string, email = `${id}@example.test`) {
  const cookie = await signedIn(database, id, "player");
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id,flow_version) VALUES (?,?,?,?,?,?,'{}','[]','funds_received',?,2)")
    .bind(`s-${id}`, AT, AT, AT, email, `c-${id}`, id).run();
  await database.prepare("INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at) VALUES (?, ?, 'Pay', '1 St', 'Town', '1', 'US', 'pay@example.test', 'x', ?)")
    .bind(`s-${id}`, id, AT).run();
  return cookie;
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]);
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 1, 2, 3, 4]);
const fileId = (n: number, ext: string) => `${String(n).repeat(32).slice(0, 32)}.${ext}`;

/** 2 photos, 2 clips and a final video (Player review) in the player's folder. Answers the five file IDs. */
async function footage(database: D1Database, files: R2Bucket, contactId: string) {
  const photos = [fileId(1, "png"), fileId(2, "png")], clips = [fileId(3, "mp4"), fileId(4, "mp4")], final = fileId(5, "mp4");
  for (const id of photos) await files.put(`videos/${contactId}/${id}`, PNG, { httpMetadata: { contentType: "image/png" } });
  for (const id of clips) await files.put(`videos/${contactId}/${id}`, MP4, { httpMetadata: { contentType: "video/mp4" } });
  await files.put(`videos/${contactId}/edits/${final}`, MP4, { httpMetadata: { contentType: "video/mp4" } });
  await database.prepare("INSERT INTO player_videos (id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES (?, ?, 'Nia', 'player_review', ?, ?)").bind(`v-${contactId}`, contactId, AT, AT).run();
  await database.prepare("INSERT INTO player_video_files (id, video_id, kind, url, file_key, created_at) VALUES (?, ?, 'final', ?, ?, ?)")
    .bind(`f-${contactId}`, `v-${contactId}`, `/api/player/video/files/${final}`, `videos/${contactId}/edits/${final}`, AT).run();
  return [...photos, ...clips, final];
}

const open = (cookie: string, id: string) => openFile(new Request(`${ORIGIN}/api/player/video/files/${id}`, { headers: { host: "portal.test", ...(cookie ? { cookie } : {}) } }), { params: Promise.resolve({ id }) });

test("5 footage requests at once for a new-flow player with no player_contacts row: all 200, zero GHL calls", async () => {
  await run(async (database, files) => {
    const nia = await newFlowPlayer(database, "nia");
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_contacts WHERE contact_id = 'c-nia'").first("n"), 0, "no D1 copy");
    const ids = await footage(database, files, "c-nia");
    for (let load = 1; load <= 5; load++) {
      const answers = await Promise.all(ids.map(id => open(nia, id)));
      assert.deepEqual(answers.map(answer => answer.status), [200, 200, 200, 200, 200], `page load ${load}`);
      assert.deepEqual(answers.map(answer => answer.headers.get("content-type")), ["image/png", "image/png", "video/mp4", "video/mp4", "video/mp4"]);
      await Promise.all(answers.map(answer => answer.arrayBuffer()));
    }
    assert.deepEqual(ghlCalls, [], "no GHL call for any file");
  });
});

const copyOf = (contactId: string, email: string) => JSON.stringify({ id: contactId, type: "customer", email, custom: {} });
const ghlContact = (contactId: string, email: string) => { ghlContacts[contactId] = { id: contactId, type: "customer", contactName: "Stub", email, tags: [], customFields: [] }; };

test("with a D1 copy whose email is the account's, 5 footage requests at once make zero GHL calls", async () => {
  await run(async (database, files) => {
    const nia = await newFlowPlayer(database, "nia", "registration@example.test");
    await database.prepare("INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at) VALUES ('c-nia', 'Nia', 'P', '', 'active', '{}', ?, ?, 'test', ?, ?)")
      .bind(copyOf("c-nia", " NIA@example.test"), AT, AT, AT).run();
    const ids = await footage(database, files, "c-nia");
    assert.deepEqual((await Promise.all(ids.map(id => open(nia, id)))).map(answer => answer.status), [200, 200, 200, 200, 200]);
    assert.deepEqual(ghlCalls, [], "the copy decides; no GHL call");
    await database.prepare("UPDATE player_contacts SET contact_json = ? WHERE contact_id = 'c-nia'").bind(copyOf("c-nia", "other@example.test")).run();
    assert.equal((await open(nia, ids[0])).status, 404, "the copy's email is another: refused, as main refuses it");
    assert.deepEqual(ghlCalls, [], "refused from D1 with no GHL call");
  });
});

test("D1 cannot decide (registration email differs, no copy): one resolveOwnContact check per request, as on main", async () => {
  await run(async (database, files) => {
    // QA's case: the account email is the GHL contact's, the registration has another email, no D1 copy.
    const nia = await newFlowPlayer(database, "nia", "registration@example.test");
    ghlContact("c-nia", "nia@example.test");
    const ids = await footage(database, files, "c-nia");
    assert.equal((await open(nia, ids[0])).status, 200, "GHL confirms the account's email");
    assert.equal(contactReads(), 1, "one contact read for one request");
    ghlCalls.length = 0;
    assert.deepEqual((await Promise.all(ids.map(id => open(nia, id)))).map(answer => answer.status), [200, 200, 200, 200, 200]);
    assert.equal(contactReads(), 5, "one contact read per request, never more");
    // GHL has another email: refused, as on main.
    ghlContact("c-nia", "someone-else@example.test");
    assert.equal((await open(nia, ids[0])).status, 404);
  });
});

test("a link-only player (player_account_contacts, no registration, no copy) opens their files through the GHL check", async () => {
  await run(async (database, files) => {
    const lia = await signedIn(database, "lia", "player");
    await database.prepare("INSERT INTO player_account_contacts (account_id, contact_id, created_by) VALUES ('lia', 'c-lia', 'test')").run();
    ghlContact("c-lia", "lia@example.test");
    const ids = await footage(database, files, "c-lia");
    assert.deepEqual((await Promise.all(ids.map(id => open(lia, id)))).map(answer => answer.status), [200, 200, 200, 200, 200]);
    assert.equal(contactReads(), 5, "one contact read per request");
  });
});

test("another player and a signed-out user get 404 for every file", async () => {
  await run(async (database, files) => {
    await newFlowPlayer(database, "nia");
    const olu = await newFlowPlayer(database, "olu");
    const ids = await footage(database, files, "c-nia");
    for (const id of ids) assert.equal((await open(olu, id)).status, 404, "another player never opens Nia's files");
    for (const id of ids) assert.equal((await open("", id)).status, 404, "signed out");
    assert.deepEqual(ghlCalls, [], "no GHL call: Olu's own contact is decided in D1, and the files are not in Olu's folder");
  });
});
