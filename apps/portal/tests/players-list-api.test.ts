import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "../src/app/api/players/route";
import { createAccountAuth } from "../src/server/account-auth";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { openPortalDb, carryOverPasswords } from "./portal-db";

/*
 * Plan 0071: the Payment Plan on GET /api/players, through the real route handler with real session cookies from a local D1. GHL is a stub on the loopback address
 * (`GHL_API_BASE`), answered by a fake global fetch, so nothing leaves the process; every request it gets is recorded to prove the route only reads.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "players-list-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const fields = [{ id: "ps", name: "Program Status" }, { id: "pp", name: "Primary Position" }, { id: "plan", name: "Payment Plan", fieldKey: "contact.payment_plan" }];
type Contact = { id: string; contactName: string; customFields: { id: string; value: unknown }[] };
const contact = (id: string, plan?: unknown): Contact => ({ id, contactName: `Player ${id}`, customFields: [{ id: "pp", value: "ST" }, ...(plan === undefined ? [] : [{ id: "plan", value: plan }])] });

const realFetch = globalThis.fetch, requests: { method: string; path: string; body?: Record<string, unknown> }[] = [];
let contacts: Contact[] = [];
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    const path = url.slice(STUB.length), method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    requests.push({ method, path, body });
    if (path.startsWith("/locations/")) return Response.json({ customFields: fields });
    const { page, pageLimit } = body as { page: number; pageLimit: number };
    return Response.json({ total: contacts.length, contacts: contacts.slice((page - 1) * pageLimit, page * pageLimit) });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

async function withBindings<T>(env: Record<string, unknown>, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}
const bindings = (database: D1Database, files: R2Bucket) => ({ DB: database, PORTAL_FILES: files, APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB });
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
let submissions = 0;
/** One submission. `plan` undefined leaves the answer out; `contactId` null is a submission not linked to a contact yet. */
async function submission(database: D1Database, contactId: string | null, plan: string | undefined, submittedAt: string, email = "player@example.test") {
  await database.prepare("INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json,status,submitted_at) VALUES (?,?,?,?,'[]',?,?)")
    .bind(`s${++submissions}`, email, contactId, JSON.stringify(plan === undefined ? { firstName: "A" } : { firstName: "A", paymentPlan: plan }), contactId ? "approved" : "pending_review", submittedAt).run();
}
const ask = (query: string, cookie = "") => GET(new Request(`${ORIGIN}/api/players?${query}`, { headers: { host: "portal.test", ...(cookie ? { cookie } : {}) } }));
async function plans(query: string, cookie: string) {
  const response = await ask(query, cookie);
  assert.equal(response.status, 200, query);
  const body = await response.json() as { rows: { id: string; paymentPlan: string; registration?: unknown }[]; total: number };
  // The Onboarding tab also lists saved registrations not approved yet; they are covered by their own test below.
  return { body, byId: Object.fromEntries(body.rows.filter(row => !row.registration).map(row => [row.id, row.paymentPlan])) };
}
const OLD = "2026-01-01T00:00:00.000Z", NEW = "2026-02-01T00:00:00.000Z";

test("GET /api/players: the portal's newest plan beats GHL, custom stops there, and only a player with no portal plan falls back; with search and filters too", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    resetFieldCache();
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-a", "admin");
      contacts = [
        contact("ghlFull", ["Full"]), contact("ghlSplit", "Split"), contact("ghlBoth", ["Full", "Split"]), contact("ghlOdd", ["Monthly"]), contact("none"),
        contact("d1Split", ["Full"]), contact("d1Empty", ["Full"]), contact("d1Custom", ["Full"]), contact("d1Newer", ["Full"]), contact("d1NewerCustom"), contact("d1OlderCustom"),
        contact("unlinked", ["Split"]), contact("unlinkedNone"), contact("junk", ["Split"]), contact("sameTime"),
      ];
      await submission(database, "d1Split", "split", OLD);
      await submission(database, "d1Empty", "", OLD);
      await submission(database, "d1Custom", "custom", OLD);
      await submission(database, "d1Newer", "full", OLD); await submission(database, "d1Newer", "split", NEW);
      await submission(database, "d1NewerCustom", "split", OLD); await submission(database, "d1NewerCustom", "custom", NEW);
      // A newer submission with no plan does not hide an older value.
      await submission(database, "d1OlderCustom", "custom", OLD); await submission(database, "d1OlderCustom", undefined, NEW);
      await submission(database, null, "full", NEW, "unlinked@example.test"); await submission(database, null, "split", NEW, "unlinked-none@example.test");
      await submission(database, "junk", "monthly", NEW);
      // The same second: the row written last wins.
      await submission(database, "sameTime", "full", NEW); await submission(database, "sameTime", "split", NEW);
      const expected = {
        ghlFull: "full", ghlSplit: "split", ghlBoth: "split", ghlOdd: "", none: "",
        d1Split: "split", d1Empty: "full", d1Custom: "custom", d1Newer: "split", d1NewerCustom: "custom", d1OlderCustom: "custom",
        unlinked: "split", unlinkedNone: "", junk: "split", sameTime: "split",
      };
      for (const tab of ["active", "completed", "paused", "onboarding"]) assert.deepEqual((await plans(`tab=${tab}&pageSize=100`, admin)).byId, expected, tab);
      assert.deepEqual((await plans("q=player&pageSize=100", admin)).byId, expected, "with a search");
      assert.deepEqual((await plans("positions=ST&pageSize=100", admin)).byId, expected, "with an advanced filter");
      const second = await plans("positions=ST&pageSize=5&page=2", admin);
      assert.deepEqual(second.byId, { d1Split: "split", d1Empty: "full", d1Custom: "custom", d1Newer: "split", d1NewerCustom: "custom" }, "the second page of a filtered list");
      assert.deepEqual((await plans("page=2&pageSize=5", admin)).byId, second.byId, "the second page without a filter");
      contacts = [];
      assert.deepEqual((await plans("", admin)).body.rows, [], "an empty list");
    });
  } finally { await proxy.dispose(); }
});

test("GET /api/players: a failing plan lookup is logged with no personal data and still answers 200 with the GHL values", async t => {
  const { proxy, database, files } = await openPortalDb();
  try {
    resetFieldCache();
    const admin = await signedIn(database, "admin-b", "admin");
    await submission(database, "c1", "split", OLD);
    contacts = [contact("c1", ["Full"]), contact("c2")];
    // Sign-in reads the other tables; only the plan lookup fails.
    const failing = { prepare(sql: string) { if (sql.includes("onboarding_submissions")) throw new Error("D1 is down"); return database.prepare(sql); }, batch: database.batch.bind(database), exec: database.exec.bind(database) } as unknown as D1Database;
    const logged = t.mock.method(console, "error", () => undefined);
    await withBindings(bindings(failing, files), async () => {
      assert.deepEqual((await plans("tab=active", admin)).byId, { c1: "full", c2: "" });
    });
    assert.deepEqual(logged.mock.calls.map(call => call.arguments), [[JSON.stringify({ event: "players_plan_lookup_failed" })]]);
  } finally { await proxy.dispose(); }
});

test("GET /api/players: a full page of 100 rows fits D1's limit of bound parameters", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    resetFieldCache();
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-c", "admin");
      contacts = Array.from({ length: 100 }, (_, index) => contact(`p${index}`, ["Full"]));
      await submission(database, "p99", "split", OLD);
      const { body, byId } = await plans("tab=active&pageSize=100", admin);
      assert.equal(body.rows.length, 100);
      assert.equal(byId.p99, "split"); assert.equal(byId.p0, "full");
    });
  } finally { await proxy.dispose(); }
});

test("GET /api/players: 401 signed out, 403 for closer and staff before any GHL request; an admin's load sends GHL only the field read and /contacts/search", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    resetFieldCache();
    await withBindings(bindings(database, files), async () => {
      contacts = [contact("c1", ["Full"])];
      requests.length = 0;
      assert.equal((await ask("tab=active")).status, 401);
      for (const role of ["closer", "staff"]) assert.equal((await ask("tab=active", await signedIn(database, `${role}-d`, role))).status, 403, role);
      assert.equal(requests.length, 0, "nobody but an admin reaches GHL");
      const admin = await signedIn(database, "admin-d", "admin");
      await plans("tab=active", admin);
      assert.deepEqual([...new Set(requests.map(request => `${request.method} ${request.path.replace(/^\/locations\/.*/, "/locations/*")}`))].sort(), ["GET /locations/*", "POST /contacts/search"]);
    });
  } finally { await proxy.dispose(); }
});

/** A registration with its own status, name and (optionally) the submission it corrects. */
async function registration(database: D1Database, id: string, status: string, submittedAt: string, answers: Record<string, string>, resubmittedFrom: string | null = null) {
  await database.prepare("INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json,status,submitted_at,resubmitted_from) VALUES (?,?,?,?,'[]',?,?,?)")
    .bind(id, `${id}@example.test`, status === "approved" ? `contact-${id}` : null, JSON.stringify(answers), status, submittedAt, resubmittedFrom).run();
}
type Row = { id: string; name: string; window: string; paymentPlan: string; registration?: { status: string; submittedAt: string } };
async function onboarding(query: string, cookie: string) {
  const response = await ask(`tab=onboarding&${query}`, cookie);
  assert.equal(response.status, 200, query);
  return await response.json() as { rows: Row[]; total: number };
}

test("GET /api/players Onboarding: saved registrations not approved yet come first (newest first), then the GHL contacts, paged as one list", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    resetFieldCache();
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-e", "admin");
      contacts = ["g1", "g2", "g3", "g4", "g5"].map(id => contact(id, ["Full"]));
      await registration(database, "r-await", "awaiting_payment", "2026-03-03T00:00:00.000Z", { firstName: "mira", lastName: "stone", program: "Double Window", paymentPlan: "split" });
      await registration(database, "r-pending", "pending_review", "2026-03-02T00:00:00.000Z", { firstName: "Jon", lastName: "Reyes", program: "VSL", paymentPlan: "custom" });
      await registration(database, "r-old", "changes_requested", "2026-03-01T00:00:00.000Z", { firstName: "Ari", lastName: "Old" });
      await registration(database, "r-fixed", "changes_requested", "2026-03-01T12:00:00.000Z", { firstName: "Ari", lastName: "Cruz", program: "Single Window" });
      // r-old was corrected by r-new, so only r-new is listed; approved and rejected ones are not.
      await registration(database, "r-new", "awaiting_payment", "2026-02-01T00:00:00.000Z", { firstName: "Ari", lastName: "Old" }, "r-old");
      await registration(database, "r-approved", "approved", "2026-03-04T00:00:00.000Z", { firstName: "Done" });
      await registration(database, "r-rejected", "rejected", "2026-03-04T00:00:00.000Z", { firstName: "No" });

      const all = await onboarding("pageSize=100", admin);
      assert.equal(all.total, 9, "four registrations and five contacts");
      assert.deepEqual(all.rows.map(row => row.id), ["r-await", "r-pending", "r-fixed", "r-new", "g1", "g2", "g3", "g4", "g5"]);
      assert.deepEqual(all.rows[0], {
        id: "r-await", name: "Mira Stone", window: "Double", passportRegion: "", passportCountry: [], positions: [], partners: [], cvUrl: "", videoUrl: "", tmUrl: "",
        age: null, preferredCountries: [], club: "", paymentPlan: "split", registration: { status: "awaiting_payment", submittedAt: "2026-03-03T00:00:00.000Z" },
      } as unknown as Row, "the name, window and the portal's own plan come from the answers");
      assert.equal(all.rows[1].window, "", "VSL has no window");
      assert.equal(all.rows[1].paymentPlan, "custom");
      assert.equal(all.rows[4].registration, undefined, "a GHL contact is not a registration");

      // Pages cross from the registrations into GHL at the right offset.
      const pages = await Promise.all([1, 2, 3, 4].map(page => onboarding(`pageSize=3&page=${page}`, admin)));
      assert.deepEqual(pages.map(page => page.rows.map(row => row.id)), [["r-await", "r-pending", "r-fixed"], ["r-new", "g1", "g2"], ["g3", "g4", "g5"], []]);
      assert.ok(pages.every(page => page.total === 9));

      const search = await onboarding("q=reyes&pageSize=100", admin);
      assert.deepEqual(search.rows.filter(row => row.registration).map(row => row.id), ["r-pending"], "the search matches a registration's name");
      assert.deepEqual((await onboarding("q=r-new%40example&pageSize=100", admin)).rows.filter(row => row.registration).map(row => row.id), ["r-new"], "and its email");
      assert.deepEqual((await onboarding("q=100%25&pageSize=100", admin)).rows.filter(row => row.registration), [], "LIKE wildcards are matched literally");

      const filtered = await onboarding("positions=ST&pageSize=100", admin);
      assert.deepEqual(filtered.rows.map(row => row.id), ["g1", "g2", "g3", "g4", "g5"], "advanced filters match GHL fields only, so registrations are left out");
      assert.equal(filtered.total, 5);

      // Other tabs never list registrations.
      assert.ok((await (await ask("tab=active&pageSize=100", admin)).json() as { rows: Row[] }).rows.every(row => !row.registration));
    });
  } finally { await proxy.dispose(); }
});

test("GET /api/players Onboarding: a failing registration lookup is logged with no personal data and the GHL list still answers 200", async t => {
  const { proxy, database, files } = await openPortalDb();
  try {
    resetFieldCache();
    const admin = await signedIn(database, "admin-f", "admin");
    await registration(database, "r1", "awaiting_payment", NEW, { firstName: "A" });
    contacts = [contact("g1")];
    const failing = { prepare(sql: string) { if (sql.includes("resubmitted_from")) throw new Error("D1 is down"); return database.prepare(sql); }, batch: database.batch.bind(database), exec: database.exec.bind(database) } as unknown as D1Database;
    const logged = t.mock.method(console, "error", () => undefined);
    await withBindings(bindings(failing, files), async () => {
      const body = await onboarding("pageSize=20", admin);
      assert.deepEqual(body.rows.map(row => row.id), ["g1"]);
      assert.equal(body.total, 1);
    });
    assert.deepEqual(logged.mock.calls.map(call => call.arguments), [[JSON.stringify({ event: "players_registrations_lookup_failed" })]]);
  } finally { await proxy.dispose(); }
});
