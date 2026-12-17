import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PUT } from "../src/app/api/player/guardian/route";
import { GET as adminDetail } from "../src/app/api/players/[id]/route";
import { GuardianCard } from "../src/components/guardian-card";
import { GUARDIAN_MAX_AGE, GUARDIAN_MESSAGES, guardianAccess, guardianSchema, splitPhone } from "../src/lib/guardian";
import type { GuardianCardState } from "../src/lib/guardian";
import { createAccountAuth } from "../src/server/account-auth";
import { GhlError, ghlConfig, resetFieldCache } from "../src/server/ghl";
import { guardianCardState, readGuardian } from "../src/server/guardian";
import { hashPassword } from "../src/server/password";
import { PRIVACY_VERSION } from "../src/lib/privacy";
import { openPortalDb, carryOverPasswords } from "./portal-db";

/*
 * Plan 0073: PUT /api/player/guardian through the real route handler, with real session cookies from a local D1. GHL is a stub on the loopback address, answered by a fake
 * global fetch; every request is recorded to prove the route only reads GHL. The age is always computed from the stubbed date of birth, on the server.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "guardian-test-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB };
const VALID = { name: "Gina Guardian", email: "Gina@Example.test", phone: "+639171234567", relationship: "Parent" };

/** A date of birth that makes the player exactly `age` today, in UTC. */
const bornAged = (age: number) => { const now = new Date(); return `${now.getUTCFullYear() - age}-01-01`; };
const contacts: Record<string, Record<string, unknown>> = {};
const realFetch = globalThis.fetch, requests: { method: string; url: string }[] = [];
let ghlDown = false;
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input), method = init?.method ?? "GET";
    requests.push({ method, url });
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    if (ghlDown) return new Response("down", { status: 401 });
    const path = url.slice(STUB.length);
    if (path.startsWith("/locations/")) return Response.json({ customFields: [{ id: "ps", name: "Program Status" }] });
    const contact = contacts[decodeURIComponent(path.replace("/contacts/", ""))];
    return contact ? Response.json({ contact }) : new Response("missing", { status: 400 });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

async function withBindings<T>(env: Record<string, unknown>, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}
async function signedIn(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)")
    .bind(id, id, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, {
    method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }),
  }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}
/** A signed-in player whose approved submission links to a contact with this date of birth. */
async function player(database: D1Database, id: string, dateOfBirth: string | null, answers: Record<string, unknown> = {}) {
  const cookie = await signedIn(database, id, "player"), at = "2026-09-01T10:00:00.000Z";
  contacts[`c-${id}`] = { id: `c-${id}`, type: "customer", contactName: id, email: `${id}@example.test`, dateOfBirth, tags: [] };
  await database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (?,?,?,?,?,?,?,'[]','approved',?)`)
    .bind(`s-${id}`, at, at, at, `${id}@example.test`, `c-${id}`, JSON.stringify(answers), id).run();
  return cookie;
}
const put = (cookie: string, body: unknown = VALID, origin = ORIGIN) => PUT(new Request(`${ORIGIN}/api/player/guardian`, { method: "PUT", headers: { host: "portal.test", origin, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }));
const count = async (database: D1Database, table: string) => (await database.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;
const stored = async (database: D1Database) => [await count(database, "player_profiles"), await count(database, "guardian_contacts"), await count(database, "audit_events")];
const account = (id: string) => ({ id, email: `${id}@example.test`, name: id });

test("the age rule: eligible up to the cutoff, over age above it, unknown without a date", () => {
  assert.equal(GUARDIAN_MAX_AGE, 16);
  assert.deepEqual([0, 15, 16, 17, 40, null].map(guardianAccess), ["eligible", "eligible", "eligible", "over_age", "over_age", "unknown"]);
});

test("the schema: all four fields required, strict, the same phone rule as the form; a stored number splits back into country and national", () => {
  const parsed = guardianSchema.parse({ ...VALID, name: "  Gina  ", phone: "+63 917 123 4567" });
  assert.deepEqual(parsed, { name: "Gina", email: "gina@example.test", phone: "+639171234567", relationship: "Parent" });
  const problem = (change: Record<string, unknown>) => guardianSchema.safeParse({ ...VALID, ...change }).error?.issues[0].message;
  assert.equal(problem({ name: "  " }), "Enter the guardian's name.");
  assert.equal(problem({ email: "nope" }), "Enter a valid email address for the guardian.");
  assert.equal(problem({ phone: "" }), "Enter the guardian's phone number.");
  assert.equal(problem({ phone: "+63917" }), "Enter a 10-digit number without the country code.");
  assert.equal(problem({ phone: "12345" }), "Enter a valid phone number with its country code.");
  assert.equal(problem({ relationship: "Friend" }), "Choose the guardian's relationship to you.");
  assert.equal(guardianSchema.safeParse({ ...VALID, contactId: "c9" }).success, false);
  assert.deepEqual(splitPhone("+639171234567"), { country: "ph", national: "9171234567" });
  assert.deepEqual(splitPhone("+12025550147"), { country: "us", national: "2025550147" }, "a shared code opens on its main country");
  assert.equal(splitPhone(""), null);
});

test("ages 15 and 16 save, and edit in place; 17 and no date answer 403 and write nothing; the audit row has no values; GHL only read; nothing else changes", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    resetFieldCache();
    await withBindings({ ...ENV, DB: database, PORTAL_FILES: files }, async () => {
      const age15 = await player(database, "p15", bornAged(15)), age16 = await player(database, "p16", bornAged(16)), age17 = await player(database, "p17", bornAged(17)), noDate = await player(database, "pnone", null);
      for (const cookie of [age17, noDate]) {
        const refused = await put(cookie);
        assert.equal(refused.status, 403); assert.equal(refused.headers.get("cache-control"), "no-store");
      }
      assert.deepEqual(await stored(database), [0, 0, 0], "a refusal writes nothing");
      assert.deepEqual(await (await put(age17)).json(), { error: GUARDIAN_MESSAGES.over_age });
      assert.deepEqual(await (await put(noDate)).json(), { error: GUARDIAN_MESSAGES.unknown });

      for (const cookie of [age15, age16]) {
        const saved = await put(cookie);
        assert.equal(saved.status, 200); assert.equal(saved.headers.get("cache-control"), "no-store");
      }
      assert.deepEqual(await readGuardian(database, "p15"), { name: "Gina Guardian", email: "gina@example.test", phone: "+639171234567", relationship: "Parent" });
      assert.equal((await database.prepare("SELECT date_of_birth FROM player_profiles WHERE user_id='p16'").first<{ date_of_birth: string }>())?.date_of_birth, bornAged(16), "the date from GHL at that moment");

      assert.equal((await put(age15, { ...VALID, name: "Edited Name", relationship: "Other" })).status, 200);
      assert.equal((await readGuardian(database, "p15"))?.name, "Edited Name");
      assert.deepEqual(await stored(database), [2, 2, 3], "one guardian per player; one audit row per save");
      assert.equal((await readGuardian(database, "p16"))?.name, "Gina Guardian", "another player's row is untouched");

      const audit = await database.prepare("SELECT actor_user_id, action, affected_user_id, metadata_json FROM audit_events WHERE actor_user_id='p16'").first();
      assert.deepEqual(audit, { actor_user_id: "p16", action: "player.guardian_saved", affected_user_id: "p16", metadata_json: "{}" });
      assert.ok(requests.length > 0 && requests.every(request => request.method === "GET" && request.url.startsWith(STUB)), "GHL reads only, on the stub; no mail call");
    });
  } finally { await proxy.dispose(); }
});

test("a saved guardian stays visible read only at 17, and the admin's Player Detail carries it", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    resetFieldCache();
    await withBindings({ ...ENV, DB: database, PORTAL_FILES: files }, async () => {
      const cookie = await player(database, "grow", bornAged(16));
      assert.equal((await put(cookie)).status, 200);
      contacts["c-grow"].dateOfBirth = bornAged(17);
      assert.equal((await put(cookie, { ...VALID, name: "Too Late" })).status, 403, "eligibility comes from the live date, not the stored copy");
      const state = await guardianCardState(database, account("grow"), ghlConfig);
      assert.equal(state.access, "over_age"); assert.equal(state.saved?.name, "Gina Guardian"); assert.equal(state.prefill, null);

      const admin = await signedIn(database, "admin-a", "admin");
      const body = await (await adminDetail(new Request(`${ORIGIN}/api/players/c-grow`, { headers: { host: "portal.test", cookie: admin } }), { params: Promise.resolve({ id: "c-grow" }) })).json() as { guardian: unknown };
      assert.deepEqual(body.guardian, { name: "Gina Guardian", email: "gina@example.test", phone: "+639171234567", relationship: "Parent" });
    });
  } finally { await proxy.dispose(); }
});

test("admin, staff and closer 403; signed out 401; another origin 403; a must-change-password player 403; a body with a contact ID or a bad value 400; nothing stored", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    resetFieldCache();
    await withBindings({ ...ENV, DB: database, PORTAL_FILES: files }, async () => {
      for (const role of ["admin", "staff", "closer"]) assert.equal((await put(await signedIn(database, `${role}-a`, role))).status, 403, role);
      assert.equal((await put("")).status, 401);
      const cookie = await player(database, "p15", bornAged(15));
      assert.equal((await put(cookie, VALID, "https://evil.test")).status, 403);
      for (const extra of [{ contactId: "c-other" }, { accountId: "someone" }, { userId: "someone" }]) {
        const refused = await put(cookie, { ...VALID, ...extra });
        assert.equal(refused.status, 400); assert.deepEqual(await refused.json(), { error: "Invalid request." });
      }
      for (const change of [{ email: "nope" }, { phone: "+63917" }, { name: "" }, { relationship: "" }]) {
        const refused = await put(cookie, { ...VALID, ...change });
        assert.equal(refused.status, 400); assert.notEqual(((await refused.json()) as { error: string }).error, "Invalid request.", "a field problem has its own message");
      }
      assert.equal((await put(cookie, "not an object")).status, 400);
      await database.prepare("UPDATE account SET must_change_password=1 WHERE id='p15'").run();
      assert.equal((await put(cookie)).status, 401, "no session while the password must change");
      assert.deepEqual(await stored(database), [0, 0, 0]);
    });
  } finally { await proxy.dispose(); }
});

test("a player who cannot be matched to a contact is refused; GHL down answers its GhlError status and writes nothing, and the card holds the error", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    resetFieldCache();
    await withBindings({ ...ENV, DB: database, PORTAL_FILES: files }, async () => {
      const unlinked = await signedIn(database, "nolink", "player");
      assert.equal((await put(unlinked)).status, 403);
      const mismatch = await player(database, "minor", bornAged(15));
      contacts["c-minor"].email = "parent@example.test";
      assert.equal((await put(mismatch)).status, 403, "the guardian's contact: no write through it");
      assert.deepEqual(await guardianCardState(database, account("minor"), ghlConfig), { access: "unavailable", saved: null, prefill: null, error: GUARDIAN_MESSAGES.not_ready });

      const cookie = await player(database, "p15", bornAged(15));
      resetFieldCache(); ghlDown = true;
      try {
        const failed = await put(cookie);
        assert.ok(failed.status >= 500, `GHL failure status (${failed.status})`);
        assert.deepEqual(await stored(database), [0, 0, 0]);
        const state = await guardianCardState(database, account("p15"), ghlConfig);
        assert.equal(state.access, "unavailable"); assert.ok(state.error);
        const notConfigured = await guardianCardState(database, account("p15"), async () => { throw new GhlError("Player data is not configured.", 503); });
        assert.equal(notConfigured.error, "Player data is not configured.");
      } finally { ghlDown = false; resetFieldCache(); }
    });
  } finally { await proxy.dispose(); }
});

test("prefill: a guardian's registration fills name and email for a player with no saved guardian, stores nothing and stops once saved; a player's own registration fills nothing", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    resetFieldCache();
    await withBindings({ ...ENV, DB: database, PORTAL_FILES: files }, async () => {
      const guardianAnswers = { respondentRole: "guardian", parentName: "Rita Parent", guardianEmail: "rita@example.test" };
      const cookie = await player(database, "kid", bornAged(15), guardianAnswers);
      await player(database, "self", bornAged(15), { respondentRole: "player", parentName: "Ignored", guardianEmail: "ignored@example.test" });
      await player(database, "older", bornAged(17), guardianAnswers);
      assert.deepEqual((await guardianCardState(database, account("kid"), ghlConfig)).prefill, { name: "Rita Parent", email: "rita@example.test" });
      assert.deepEqual(await stored(database), [0, 0, 0], "nothing stored until Save");
      assert.equal((await guardianCardState(database, account("self"), ghlConfig)).prefill, null);
      assert.equal((await guardianCardState(database, account("older"), ghlConfig)).prefill, null, "no prefill on a disabled card");
      assert.equal((await put(cookie)).status, 200);
      const state = await guardianCardState(database, account("kid"), ghlConfig);
      assert.equal(state.prefill, null); assert.equal(state.saved?.name, "Gina Guardian");
    });
  } finally { await proxy.dispose(); }
});

test("the card: a form when eligible; disabled with the reason when over age or without a date; an error stays inside the card", () => {
  const html = (state: GuardianCardState) => renderToStaticMarkup(createElement(GuardianCard, { state }));
  const saved = { name: "Gina Guardian", email: "gina@example.test", phone: "+639171234567", relationship: "Parent" as const };
  const eligible = html({ access: "eligible", saved: null, prefill: { name: "Rita Parent", email: "rita@example.test" } });
  assert.match(eligible, /<h2 id="guardian-title">Guardian<\/h2>/);
  assert.match(eligible, /value="Rita Parent"/); assert.match(eligible, /value="rita@example.test"/);
  assert.match(eligible, /<button[^>]*type="submit"[^>]*>Save<\/button>/);
  assert.doesNotMatch(eligible, /disabled=""/);
  const older = html({ access: "over_age", saved, prefill: null });
  assert.match(older, /value="Gina Guardian"/); assert.match(older, /value="9171234567"/);
  assert.match(older, /Guardian details can be managed by players aged 16 or under\./);
  assert.doesNotMatch(older, /type="submit"/);
  assert.equal(older.match(/<input[^>]*name="guardianName"[^>]*>/)?.[0].includes("disabled"), true);
  assert.match(older, /class="phone-country" disabled=""/, "the country picker is disabled too");
  const noDate = html({ access: "unknown", saved: null, prefill: null });
  assert.match(noDate, /We do not have your date of birth yet\. Contact the FUTXPERFORM team to add it\./);
  assert.doesNotMatch(noDate, /type="submit"/);
  const failed = html({ access: "unavailable", saved: null, prefill: null, error: "GHL is unavailable." });
  assert.match(failed, /GHL is unavailable\./); assert.doesNotMatch(failed, /type="submit"/);
});

test("issue #279: the card's privacy tick (privacyConsent true) records the guardian's consent with the policy version; another value is refused; without it nothing is recorded", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    resetFieldCache();
    await withBindings({ ...ENV, DB: database, PORTAL_FILES: files }, async () => {
      const cookie = await player(database, "p15", bornAged(15));
      const consents = () => database.prepare("SELECT kind, version, actor_account_id, account_id, respondent, guardian_agreed FROM privacy_consents").all().then(result => result.results);
      for (const privacyConsent of ["yes", false, 1]) assert.equal((await put(cookie, { ...VALID, privacyConsent })).status, 400, String(privacyConsent));
      assert.deepEqual(await stored(database), [0, 0, 0], "a refused tick saves nothing");
      assert.equal((await put(cookie)).status, 200);
      assert.deepEqual(await consents(), [], "no tick sent, no consent recorded");
      assert.equal((await put(cookie, { ...VALID, privacyConsent: true })).status, 200);
      assert.deepEqual(await consents(), [{ kind: "guardian", version: PRIVACY_VERSION, actor_account_id: "p15", account_id: "p15", respondent: "guardian", guardian_agreed: 1 }]);
      assert.equal((await put(cookie, { ...VALID, privacyConsent: true, contactId: "c-other" })).status, 400, "the schema stays strict");
    });
  } finally { await proxy.dispose(); }
});
