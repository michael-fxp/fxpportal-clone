import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "../src/app/api/players/route";
import { createAccountAuth } from "../src/server/account-auth";
import { GET as facetsRoute } from "../src/app/api/players/facets/route";
import type { PlayerTab } from "../src/lib/players";
import { hashPassword } from "../src/server/password";
import { openPortalDb, carryOverPasswords } from "./portal-db";

/*
 * Plans 0071 and 0083 PR B: GET /api/players through the real route handler with real session cookies from a local D1. Players come from `player_contacts`
 * (plan 0083); any fetch fails the test, which proves the route never calls GHL.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "players-list-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");

const realFetch = globalThis.fetch;
let fetches = 0;
test.before(() => { globalThis.fetch = (async () => { fetches++; throw new Error("Network is off: Players reads D1 only."); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

type Stored = { id: string; first?: string; last?: string; email?: string; status?: PlayerTab; plan?: unknown; positions?: string[]; countries?: string[]; partners?: string[]; dateOfBirth?: string | null };
/**
 * The seed marker and these players, as an import leaves them: `list_json` is the snapshot (date of birth, not age). Issue #140: the partners are read from D1,
 * so each one is also a `partners` row assigned in `player_partners`, as the one-time partner import leaves them.
 */
async function seedPlayers(database: D1Database, players: Stored[], marker = true) {
  if (marker) await database.prepare("INSERT OR IGNORE INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'apply-1','admin','t')").run();
  for (const row of players) {
    const first = row.first ?? "Player", last = row.last ?? row.id;
    const snapshot = { id: row.id, name: `${first} ${last}`, window: "Single", passportRegion: "", passportCountry: row.countries ?? [], positions: row.positions ?? ["ST"], partners: row.partners ?? [],
      paymentPlan: row.plan ?? "", preferredCountries: [], club: "", cvUrl: "", videoUrl: "", tmUrl: "", dateOfBirth: row.dateOfBirth ?? null };
    await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,added_by,created_at,updated_at) VALUES (?,?,?,?,?,?,'apply-1','t','t')")
      .bind(row.id, first, last, row.email ?? `${row.id}@example.test`, row.status ?? "active", JSON.stringify(snapshot)).run();
    for (const name of row.partners ?? []) {
      await database.prepare("INSERT OR IGNORE INTO partners(id,name,created_at,created_by,updated_at,updated_by) VALUES (?,?,'t','admin','t','admin')").bind(`p-${name.replace(/[^A-Za-z0-9]/g, "")}`, name).run();
      await database.prepare("INSERT INTO player_partners(contact_id,partner_id,assigned_by,assigned_at) SELECT ?, id, 'admin', 't' FROM partners WHERE name = ?").bind(row.id, name).run();
    }
  }
}
const contact = (id: string, plan?: unknown): Stored => ({ id, plan: Array.isArray(plan) ? (plan.includes("Split") ? "split" : plan.includes("Full") ? "full" : "") : typeof plan === "string" ? plan.toLowerCase() : "" });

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

test("GET /api/players: the newest linked submission's plan beats the snapshot's GHL plan; a newest one with no valid plan falls back to GHL (issue #153 payment state rules); with search and filters too", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-a", "admin");
      await seedPlayers(database, [
        contact("ghlFull", ["Full"]), contact("ghlSplit", "Split"), contact("ghlBoth", ["Full", "Split"]), contact("ghlOdd", ["Monthly"]), contact("none"),
        contact("d1Split", ["Full"]), contact("d1Empty", ["Full"]), contact("d1Custom", ["Full"]), contact("d1Newer", ["Full"]), contact("d1NewerCustom"), contact("d1OlderCustom"),
        contact("unlinked", ["Split"]), contact("unlinkedNone"), contact("junk", ["Split"]), contact("sameTime"),
      ]);
      await submission(database, "d1Split", "split", OLD);
      await submission(database, "d1Empty", "", OLD);
      await submission(database, "d1Custom", "custom", OLD);
      await submission(database, "d1Newer", "full", OLD); await submission(database, "d1Newer", "split", NEW);
      await submission(database, "d1NewerCustom", "split", OLD); await submission(database, "d1NewerCustom", "custom", NEW);
      // Issue #153: the newest submission gives both plan and state, so a newer one with no plan falls back to GHL (here none), never to an older Custom.
      await submission(database, "d1OlderCustom", "custom", OLD); await submission(database, "d1OlderCustom", undefined, NEW);
      await submission(database, null, "full", NEW, "unlinked@example.test"); await submission(database, null, "split", NEW, "unlinked-none@example.test");
      await submission(database, "junk", "monthly", NEW);
      // The same second: the row written last wins.
      await submission(database, "sameTime", "full", NEW); await submission(database, "sameTime", "split", NEW);
      const expected = {
        ghlFull: "full", ghlSplit: "split", ghlBoth: "split", ghlOdd: "", none: "",
        d1Split: "split", d1Empty: "full", d1Custom: "custom", d1Newer: "split", d1NewerCustom: "custom", d1OlderCustom: "",
        unlinked: "split", unlinkedNone: "", junk: "split", sameTime: "split",
      };
      assert.deepEqual((await plans("tab=active&pageSize=100", admin)).byId, expected, "active");
      for (const tab of ["completed", "paused", "onboarding"]) assert.deepEqual((await plans(`tab=${tab}&pageSize=100`, admin)).byId, {}, `${tab}: these players are active`);
      assert.deepEqual((await plans("q=player&pageSize=100", admin)).byId, expected, "with a search");
      assert.deepEqual((await plans("positions=ST&pageSize=100", admin)).byId, expected, "with an advanced filter");
      const second = await plans("positions=ST&pageSize=5&page=2", admin);
      // Ordered by first name, then last name (here the id), then contact id.
      assert.deepEqual(second.body.rows.map(row => row.id), ["d1Split", "ghlBoth", "ghlFull", "ghlOdd", "ghlSplit"], "the second page of a filtered list");
      assert.deepEqual((await plans("tab=active&page=2&pageSize=5", admin)).byId, second.byId, "the second page without a filter");
      await database.prepare("DELETE FROM player_contacts").run();
      assert.deepEqual((await plans("tab=active", admin)).body.rows, [], "an empty list");
    });
  } finally { await proxy.dispose(); }
});

test("GET /api/players: a failing plan lookup is logged with no personal data and still answers 200 with the snapshot's values", async t => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const admin = await signedIn(database, "admin-b", "admin");
    await submission(database, "c1", "split", OLD);
    await seedPlayers(database, [contact("c1", ["Full"]), contact("c2")]);
    // Sign-in reads the other tables; only the plan lookup fails.
    const failing = { prepare(sql: string) { if (sql.includes("onboarding_submissions")) throw new Error("D1 is down"); return database.prepare(sql); }, batch: database.batch.bind(database), exec: database.exec.bind(database) } as unknown as D1Database;
    const logged = t.mock.method(console, "error", () => undefined);
    await withBindings(bindings(failing, files), async () => {
      assert.deepEqual((await plans("tab=active", admin)).byId, { c1: "full", c2: "" });
    });
    // The Onboarding count reads the same table, so the tab counts are hidden (null) too: logged, with no personal data. Issue #356: the critical-issue lookup reads it too
    // (logged once). Issue #501: so does the migrated-contact lookup, which then hides only the GHL balances. Issue #819: and the video lookup, so no footage
    // status and no YouTube link shows when the portal cannot tell whether the funds are in.
    assert.deepEqual(logged.mock.calls.map(call => call.arguments[0]).sort(), ["players_counts_failed", "players_few_clips_lookup_failed", "players_issues_lookup_failed", "players_level_lookup_failed", "players_migrated_lookup_failed", "players_payment_lookup_failed", "players_video_lookup_failed", "players_youtube_lookup_failed"].map(event => JSON.stringify({ event })));
  } finally { await proxy.dispose(); }
});

test("GET /api/players: a full page of 100 rows fits D1's limit of bound parameters", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-c", "admin");
      await seedPlayers(database, Array.from({ length: 130 }, (_, index) => contact(`p${String(index).padStart(3, "0")}`, ["Full"])));
      await submission(database, "p099", "split", OLD);
      const { body, byId } = await plans("tab=active&pageSize=100", admin);
      assert.equal(body.rows.length, 100); assert.equal(body.total, 130);
      assert.equal(byId.p099, "split"); assert.equal(byId.p000, "full");
      const last = await plans("tab=active&pageSize=100&page=2", admin);
      assert.deepEqual([last.body.rows.length, last.body.rows[0].id], [30, "p100"]);
    });
  } finally { await proxy.dispose(); }
});

test("GET /api/players and /facets: 401 signed out, 403 for closer and staff; an admin's load makes no GHL request at all", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      await seedPlayers(database, [contact("c1", ["Full"])]);
      fetches = 0;
      assert.equal((await ask("tab=active")).status, 401);
      assert.equal((await facetsRoute(new Request(`${ORIGIN}/api/players/facets`, { headers: { host: "portal.test" } }))).status, 401);
      for (const role of ["closer", "staff"]) {
        const cookie = await signedIn(database, `${role}-d`, role);
        assert.equal((await ask("tab=active", cookie)).status, 403, role);
        assert.equal((await facetsRoute(new Request(`${ORIGIN}/api/players/facets`, { headers: { host: "portal.test", cookie } }))).status, 403, role);
      }
      const admin = await signedIn(database, "admin-d", "admin");
      assert.deepEqual(Object.keys((await plans("tab=active", admin)).byId), ["c1"]);
      assert.equal(fetches, 0, "plan 0083: Players reads D1 only");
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

test("GET /api/players Onboarding: saved registrations not approved yet list with the Onboarding players in D1, sorted by name (issue #153) and paged as one list", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-e", "admin");
      await seedPlayers(database, ["g1", "g2", "g3", "g4", "g5"].map(id => ({ ...contact(id, ["Full"]), status: "onboarding" as const })));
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
      assert.deepEqual(all.rows.map(row => row.id), ["r-fixed", "r-new", "r-pending", "r-await", "g1", "g2", "g3", "g4", "g5"], "Ari Cruz, Ari Old, Jon Reyes, Mira Stone, then the players");
      const byId = (id: string) => all.rows.find(row => row.id === id)!;
      assert.deepEqual(byId("r-await"), {
        id: "r-await", name: "Mira Stone", window: "Double", passportRegion: "", passportCountry: [], positions: [], partners: [], cvUrl: "", videoUrl: "", tmUrl: "",
        age: null, preferredCountries: [], club: "", paymentPlan: "split", payment: { plan: "Split", state: "No payment" }, registration: { status: "awaiting_payment", submittedAt: "2026-03-03T00:00:00.000Z" },
        // Issue #356: a registration has no data-gap issues and, here, no critical item.
        issues: { issues: [], critical: [] },
      } as unknown as Row, "the name, window and the portal's own plan come from the answers");
      assert.equal(byId("r-pending").window, "", "VSL has no window");
      assert.equal(byId("r-pending").paymentPlan, "custom");
      assert.equal(byId("g1").registration, undefined, "a player is not a registration");

      // Pages cross from the registrations into the players; a page past the end gives the last page (issue #153).
      const pages = await Promise.all([1, 2, 3, 4].map(page => onboarding(`pageSize=3&page=${page}`, admin)));
      assert.deepEqual(pages.map(page => page.rows.map(row => row.id)), [["r-fixed", "r-new", "r-pending"], ["r-await", "g1", "g2"], ["g3", "g4", "g5"], ["g3", "g4", "g5"]]);
      assert.equal((pages[3] as unknown as { page: number }).page, 3, "the answer says which page it is");
      assert.ok(pages.every(page => page.total === 9));

      const search = await onboarding("q=reyes&pageSize=100", admin);
      assert.deepEqual(search.rows.filter(row => row.registration).map(row => row.id), ["r-pending"], "the search matches a registration's name");
      assert.deepEqual((await onboarding("q=r-new%40example&pageSize=100", admin)).rows.filter(row => row.registration).map(row => row.id), ["r-new"], "and its email");
      assert.deepEqual((await onboarding("q=100%25&pageSize=100", admin)).rows.filter(row => row.registration), [], "LIKE wildcards are matched literally");
      // The registrations search is the same plain match as the players' (`containsSql`): the accented name as typed finds it, "álvaro" does not.
      await registration(database, "r-alvaro", "pending_review", "2026-01-01T00:00:00.000Z", { firstName: "Álvaro", lastName: "Núñez" });
      for (const q of ["Álvaro", "ÁLVARO", "Álvaro Núñez"]) assert.deepEqual((await onboarding(`q=${encodeURIComponent(q)}&pageSize=100`, admin)).rows.map(row => row.id), ["r-alvaro"], q);
      assert.deepEqual((await onboarding(`q=${encodeURIComponent("álvaro")}&pageSize=100`, admin)).rows, [], "álvaro");

      const filtered = await onboarding("positions=ST&pageSize=100", admin);
      assert.deepEqual(filtered.rows.map(row => row.id), ["g1", "g2", "g3", "g4", "g5"], "advanced filters match the players' list columns only, so registrations are left out");
      assert.equal(filtered.total, 5);

      // Other tabs never list registrations.
      assert.ok((await (await ask("tab=active&pageSize=100", admin)).json() as { rows: Row[] }).rows.every(row => !row.registration));
    });
  } finally { await proxy.dispose(); }
});

test("GET /api/players Onboarding: a failing registration lookup is logged with no personal data and the players list still answers 200", async t => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const admin = await signedIn(database, "admin-f", "admin");
    await registration(database, "r1", "awaiting_payment", NEW, { firstName: "A" });
    await seedPlayers(database, [{ ...contact("g1"), status: "onboarding" }]);
    const failing = { prepare(sql: string) { if (sql.includes("resubmitted_from")) throw new Error("D1 is down"); return database.prepare(sql); }, batch: database.batch.bind(database), exec: database.exec.bind(database) } as unknown as D1Database;
    const logged = t.mock.method(console, "error", () => undefined);
    await withBindings(bindings(failing, files), async () => {
      const body = await onboarding("pageSize=20", admin);
      assert.deepEqual(body.rows.map(row => row.id), ["g1"]);
      assert.equal(body.total, 1);
    });
    assert.deepEqual(logged.mock.calls.map(call => call.arguments[0]).sort(), ["players_counts_failed", "players_issues_lookup_failed", "players_level_lookup_failed", "players_payment_lookup_failed", "players_registrations_lookup_failed"].map(event => JSON.stringify({ event })));
  } finally { await proxy.dispose(); }
});

type Listing = { seeded: boolean; rows: { id: string; name: string; age: number | null; registration?: unknown }[]; total: number };
/** A date of birth (YYYY-MM-DD) that makes a player `years` old today, half a year past the birthday so the clock and leap days never change the age. */
const born = (years: number) => { const today = new Date(); return new Date(Date.UTC(today.getUTCFullYear() - years, today.getUTCMonth(), today.getUTCDate()) - 182 * 86_400_000).toISOString().slice(0, 10); };
const listing = async (query: string, cookie: string) => { const response = await ask(query, cookie); assert.equal(response.status, 200, query); return await response.json() as Listing; };

test("GET /api/players before the seed: 200 with seeded false and no rows on every tab, registrations included; facets are empty", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-g", "admin");
      // Rows without the marker (as an interrupted QA reset might leave) are still not listed: the seed marker decides.
      await seedPlayers(database, [contact("c1"), { ...contact("c2"), status: "onboarding" }], false);
      await registration(database, "r1", "awaiting_payment", NEW, { firstName: "A" });
      for (const tab of ["active", "completed", "paused", "onboarding"]) assert.deepEqual(await listing(`tab=${tab}`, admin), { seeded: false, rows: [], total: 0, page: 1, pageSize: 20 } as unknown as Listing, tab);
      // The stored rows carry countries and partners, but before the seed the suggestions are empty too.
      await seedPlayers(database, [{ ...contact("c3"), countries: ["Brazilian"], partners: ["Club A"] }], false);
      assert.deepEqual(await (await facetsRoute(new Request(`${ORIGIN}/api/players/facets`, { headers: { host: "portal.test", cookie: admin } }))).json(), { countries: [], partners: [], preferred: [] });
      await database.prepare("INSERT INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'apply-1','admin','t')").run();
      const after = await listing("tab=active", admin);
      assert.deepEqual([after.seeded, after.rows.map(row => row.id)], [true, ["c1", "c3"]], "after the seed: seeded true and the rows");
    });
  } finally { await proxy.dispose(); }
});

test("GET /api/players after the seed: each tab lists its D1 status only; full-name, last-name and email search; filters and facets over the snapshots", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-h", "admin");
      await seedPlayers(database, [
        { id: "a1", first: "Ana", last: "Silva", status: "active", countries: ["Brazilian"], partners: ["Club A"], dateOfBirth: born(20) },
        { id: "a2", first: "bo", last: "Kim", email: "Bo.Kim@Example.test", status: "active", countries: ["Brazilian", "Korean"], positions: ["GK"], dateOfBirth: born(36) },
        { id: "a3", first: "Ana", last: "Abreu", status: "active", partners: ["Club A", "Club B"] },
        { id: "p1", first: "Cy", last: "Paused", status: "paused" },
        { id: "c1", first: "Di", last: "Done", status: "completed" },
        { id: "o1", first: "Ed", last: "New", status: "onboarding" },
        { id: "x_1", first: "Wild", last: "100%", status: "active" },
      ]);
      const ids = async (query: string) => (await listing(query, admin)).rows.map(row => row.id);
      assert.deepEqual(await ids("tab=active"), ["a3", "a1", "a2", "x_1"], "ordered by first name, then last name, then contact id");
      assert.deepEqual([await ids("tab=paused"), await ids("tab=completed"), await ids("tab=onboarding")], [["p1"], ["c1"], ["o1"]], "tab membership is the D1 status");
      assert.deepEqual(await ids("tab=active&q=ana%20silva"), ["a1"], "a full name finds the player");
      // Plain LIKE: case-insensitive for A-Z only, no accent folding (the plan's search). "ÁLVARO" matches because Á is typed as stored and LVARO folds;
      // "álvaro" does not, as SQLite does not fold á to Á: the accepted limit.
      await seedPlayers(database, [{ id: "c2", first: "Álvaro", last: "Núñez", status: "completed" }]);
      for (const q of ["Álvaro", "ÁLVARO", "Álvaro Núñez"]) assert.deepEqual(await ids(`tab=completed&q=${encodeURIComponent(q)}`), ["c2"], q);
      for (const q of ["álvaro", "alvaro"]) assert.deepEqual(await ids(`tab=completed&q=${encodeURIComponent(q)}`), [], q);
      assert.deepEqual(await ids("tab=active&q=SILVA"), ["a1"], "the last name, any case");
      assert.deepEqual(await ids("tab=active&q=bo.kim%40example"), ["a2"], "the email");
      assert.deepEqual(await ids("tab=active&q=100%25"), ["x_1"], "LIKE wildcards match literally");
      assert.deepEqual(await ids("tab=active&q=_"), ["x_1"]);
      assert.deepEqual(await ids("tab=paused&q=ana"), [], "a search stays in its tab");
      assert.deepEqual(await ids("tab=active&countries=brazil"), ["a1", "a2"], "an advanced filter over list_json");
      assert.deepEqual(await ids("tab=active&ageMin=18&ageMax=23"), ["a1"], "the age comes from the snapshot's date of birth");
      assert.deepEqual(await ids("tab=active&positions=GK&q=kim"), ["a2"], "a search and a filter together");
      const filteredPage = await listing("tab=active&partners=Club%20A&pageSize=1&page=2", admin);
      assert.deepEqual([filteredPage.rows.map(row => row.id), filteredPage.total], [["a1"], 2], "filtered lists page in memory");
      // Paused: the open pause reason recorded by the portal rides on the row; a player paused outside the portal has an empty one.
      await database.prepare("INSERT INTO player_pause(id,contact_id,reason,started_at,actor_user_id) VALUES ('pp1','p1','Injured','t','admin-h')").run();
      assert.deepEqual((await listing("tab=paused", admin)).rows.map(row => [row.id, (row as { pauseReason?: string }).pauseReason]), [["p1", "Injured"]], "the pause reason overlay");
      const facets = await (await facetsRoute(new Request(`${ORIGIN}/api/players/facets`, { headers: { host: "portal.test", cookie: admin } }))).json() as { countries: string[]; partners: string[] };
      assert.deepEqual([facets.countries, facets.partners], [["Brazilian", "Korean"], ["Club A", "Club B"]], "facets across every player in D1");
    });
    assert.equal(fetches, 0);
  } finally { await proxy.dispose(); }
});

/*
 * Issue #153 (plan 0115 PR A): one query model. All and tab counts, flow 2 registrations, a registration linked to a listed contact shown once, filters on
 * registrations, region counts, the wider search, the sort, legacy keys and the row's own status (actions and pause reason) on every tab.
 */
type Board = Listing & { page: number; counts: Record<string, number> | null; regionCounts: { EU: number; NonEU: number; unknown: number }; rows: (Listing["rows"][number] & { status?: string; pauseReason?: string })[] };
async function contactRow(database: D1Database, id: string, status: PlayerTab, created: string, snapshot: Record<string, unknown> | string, first = "Player", last = id) {
  await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,added_by,created_at,updated_at) VALUES (?,?,?,?,?,?,'apply-1',?,'t')")
    .bind(id, first, last, `${id}@example.test`, status, typeof snapshot === "string" ? snapshot : JSON.stringify({ name: `${first} ${last}`, window: "Single", passportRegion: "", passportCountry: [], positions: [], partners: [], club: "", ...snapshot }), created).run();
}
async function flowRegistration(database: D1Database, id: string, status: string, flow: 1 | 2, submittedAt: string, answers: Record<string, string>, contactId: string | null = null) {
  await database.prepare("INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json,status,submitted_at,flow_version) VALUES (?,?,?,?,'[]',?,?,?)")
    .bind(id, `${id}@example.test`, contactId, JSON.stringify(answers), status, submittedAt, flow).run();
}

test("GET /api/players (issue #153): All is the default tab; tab counts ignore search and filters; flow 2 registrations list; a linked registration shows once, as the contact", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-i", "admin");
      await database.prepare("INSERT INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'apply-1','admin','t')").run();
      await contactRow(database, "a1", "active", "2026-01-01", { passportRegion: "EU", passportCountry: ["Italian"], club: "FC Porto", positions: ["CB"] }, "Ana", "Silva");
      await contactRow(database, "a2", "active", "2026-01-02", { passportRegion: "Non-EU", passportCountry: ["Brazilian"], positions: ["ST"] }, "Bo", "Kim");
      await contactRow(database, "p1", "paused", "2026-01-03", { passportRegion: "EU", passportCountry: ["Spanish"] }, "Cy", "Paused");
      await contactRow(database, "o1", "onboarding", "2026-01-04", {}, "Di", "New");
      await contactRow(database, "c1", "completed", "2026-01-05", {}, "Ed", "Done");
      // A malformed snapshot still lists, by its D1 name, and is still found by name and email.
      await contactRow(database, "bad", "active", "2026-01-06", "{not json", "Flo", "Broken");
      await flowRegistration(database, "r1", "pending_review", 1, "2026-02-01", { firstName: "Gus", lastName: "One" });
      for (const [id, status, first] of [["f2a", "awaiting_payment", "Hal"], ["f2b", "proof_uploaded", "Ida"], ["f2c", "card_requested", "Jo"], ["f2d", "card_link_sent", "Kai"], ["f2e", "funds_received", "Lu"]] as const) {
        await flowRegistration(database, id, status, 2, "2026-02-02", { firstName: first, lastName: "Two" });
      }
      // Linked to a listed contact: a1 (active) and o1 (onboarding) stand for them, so neither is listed or counted again.
      await flowRegistration(database, "linked-active", "proof_uploaded", 2, "2026-02-03", { firstName: "Ana", lastName: "Silva" }, "a1");
      await flowRegistration(database, "linked-onboarding", "pending_review", 1, "2026-02-03", { firstName: "Di", lastName: "New" }, "o1");
      // Linked to a contact not listed yet: it still lists, as a registration.
      await flowRegistration(database, "linked-later", "awaiting_payment", 1, "2026-02-04", { firstName: "Max", lastName: "Later" }, "not-yet");

      const all = await listing("", admin) as Board;
      const expectedCounts = { all: 13, active: 3, paused: 1, onboarding: 8, completed: 1 };
      assert.deepEqual(all.counts, expectedCounts, "1 + 5 + 1 open registrations plus o1 in Onboarding; All is the four tabs together");
      assert.equal(all.total, 13);
      assert.ok(!all.rows.some(row => row.id.startsWith("linked-") && row.id !== "linked-later"), "a linked registration shows once, as the contact");
      assert.deepEqual(all.rows.filter(row => row.registration).map(row => row.id).sort(), ["f2a", "f2b", "f2c", "f2d", "f2e", "linked-later", "r1"]);
      for (const tab of ["active", "paused", "onboarding", "completed"] as const) {
        const page = await listing(`tab=${tab}&pageSize=100`, admin) as Board;
        assert.equal(page.total, expectedCounts[tab], `${tab}: the count matches the unfiltered list total`);
        assert.deepEqual(page.counts, expectedCounts, `${tab}: the counts are the same on every tab`);
      }
      const filtered = await listing("q=silva&region=EU", admin) as Board;
      assert.deepEqual([filtered.rows.map(row => row.id), filtered.counts], [["a1"], expectedCounts], "counts ignore the search and filters");
      assert.equal((await listing("tab=active", admin) as Board).rows.find(row => row.id === "bad")?.name, "Flo Broken");
      assert.equal(fetches, 0);
    });
  } finally { await proxy.dispose(); }
});

test("GET /api/players (issue #153): search by name, email, club and passport country, a registration by its email; region counts; filters leave registrations out", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-j", "admin");
      await database.prepare("INSERT INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'apply-1','admin','t')").run();
      await contactRow(database, "a1", "active", "2026-01-01", { passportRegion: "EU", passportCountry: ["Italian"], club: "FC Porto", positions: ["CB", "ST"], tmUrl: "https://tm.test/a1" }, "Ana", "Silva");
      await contactRow(database, "a2", "active", "2026-01-02", { passportRegion: "Non-EU", passportCountry: ["Brazilian"], positions: ["ST"] }, "Bo", "Kim");
      await contactRow(database, "a3", "paused", "2026-01-03", {}, "Cy", "Nopass");
      await contactRow(database, "bad", "active", "2026-01-06", "{not json", "Flo", "Broken");
      await flowRegistration(database, "r1", "card_link_sent", 2, "2026-02-01", { firstName: "Gus", lastName: "Reg" });
      const ids = async (query: string) => (await listing(query, admin)).rows.map(row => row.id);
      assert.deepEqual(await ids("q=porto"), ["a1"], "the club");
      assert.deepEqual(await ids("q=brazil"), ["a2"], "a passport country");
      assert.deepEqual(await ids("q=ana%20silva"), ["a1"], "the full name");
      assert.deepEqual(await ids("q=broken"), ["bad"], "a malformed snapshot matches by name");
      assert.deepEqual(await ids("q=bad%40example"), ["bad"], "and by email");
      assert.deepEqual(await ids("q=r1%40example"), ["r1"], "a registration by its player_email");
      assert.deepEqual(await ids("q=gus"), ["r1"], "and by name");

      const board = await listing("", admin) as Board;
      assert.deepEqual(board.regionCounts, { EU: 1, NonEU: 1, unknown: 3 }, "no passport (a3, the malformed row and the registration) is in neither badge");
      assert.deepEqual((await listing("region=EU", admin) as Board).regionCounts, { EU: 1, NonEU: 0, unknown: 0 }, "region counts follow the filters");
      for (const query of ["club=signed", "club=free_agent", "tm=1", "tm=0", "region=Non-EU", "pos=ST", "age=18-21"]) {
        assert.ok(!(await ids(query)).includes("r1"), `a registration is left out by ${query}`);
      }
      assert.deepEqual(await ids("club=free_agent"), ["a2", "a3", "bad"], "contacts with a blank club are free agents");
      assert.deepEqual(await ids("pos=ST"), ["a1", "a2"], "a position matches any listed position until PR B splits them");
      // Legacy keys give the same list as before.
      assert.deepEqual(await ids("tab=active&status=EU&positions=ST"), ["a1"]);
      assert.deepEqual(await ids("tab=active&positions=ST&pos=CB"), ["a1"], "pos wins over positions");
      // Bad values fall back to the defaults (200), they are not an error.
      const fallback = await ask("tab=nope&sort=height&page=-3&pageSize=9999&region=Mars", admin);
      assert.equal(fallback.status, 200);
      assert.equal((await fallback.json() as Board).total, 5);
    });
  } finally { await proxy.dispose(); }
});

test("GET /api/players (issue #153): sort by name, age, status and date added, both ways, blanks last; the row's own status and pause reason on All", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-k", "admin");
      await database.prepare("INSERT INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'apply-1','admin','t')").run();
      await contactRow(database, "a1", "active", "2026-01-03", { dateOfBirth: born(25) }, "Ana", "Silva");
      await contactRow(database, "p1", "paused", "2026-01-01", { dateOfBirth: born(19) }, "Bo", "Kim");
      await contactRow(database, "c1", "completed", "2026-01-02", {}, "Cy", "Done");
      await flowRegistration(database, "r1", "pending_review", 1, "2026-02-01", { firstName: "Di", lastName: "Reg" });
      await database.prepare("INSERT INTO player_pause(id,contact_id,reason,started_at,actor_user_id) VALUES ('pp1','p1','Injured','t','admin-k')").run();
      const ids = async (query: string) => (await listing(query, admin)).rows.map(row => row.id);
      assert.deepEqual(await ids(""), ["a1", "p1", "c1", "r1"]);
      assert.deepEqual(await ids("sort=name&dir=desc"), ["r1", "c1", "p1", "a1"]);
      assert.deepEqual(await ids("sort=age"), ["p1", "a1", "c1", "r1"], "youngest first, no age last");
      assert.deepEqual(await ids("sort=age&dir=desc"), ["a1", "p1", "c1", "r1"], "no age still last");
      assert.deepEqual(await ids("sort=status"), ["a1", "p1", "r1", "c1"], "Active, Paused, Onboarding (registrations), Completed");
      assert.deepEqual(await ids("sort=added"), ["r1", "a1", "c1", "p1"], "newest first: a registration's submitted_at, a contact's created_at");
      assert.deepEqual(await ids("sort=added&dir=asc&pageSize=2&page=2"), ["a1", "r1"], "sorted before paging");
      const all = await listing("", admin) as Board;
      assert.deepEqual(all.rows.map(row => [row.id, row.status, row.pauseReason]), [["a1", "active", undefined], ["p1", "paused", "Injured"], ["c1", "completed", undefined], ["r1", undefined, undefined]],
        "each row carries its own status; the paused one its reason, on All");
    });
  } finally { await proxy.dispose(); }
});

test("issue #637: a 120-character search is not a server error on the players list or the Onboarding registrations (D1 refuses a LIKE pattern over 50 bytes) and finds the row it spells", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-l", "admin"), longEmail = `${"e".repeat(105)}@example.test`, longName = "Q".repeat(120);
      await seedPlayers(database, [{ id: "long-p", first: "Lo", last: "Ng", email: longEmail, status: "active" }, { id: "short-p", first: "Ana", last: "Silva", status: "active" }]);
      await registration(database, "r-long", "pending_review", "2026-03-02T00:00:00.000Z", { firstName: longName, lastName: "" });
      const ids = async (query: string) => { const response = await ask(query, admin); assert.equal(response.status, 200, query); return (await response.json() as { rows: Row[] }).rows.map(row => row.id); };
      assert.deepEqual(await ids(`tab=active&q=${longEmail.toUpperCase()}`), ["long-p"], "players: a long term finds its row, any case");
      assert.deepEqual(await ids(`tab=active&q=${"z".repeat(120)}`), [], "players: and a long term that matches nothing is an empty list");
      assert.deepEqual(await ids("tab=active&q=ana%20silva"), ["short-p"], "players: a short term works as before");
      assert.deepEqual(await ids(`tab=onboarding&pageSize=100&q=${longName.toLowerCase()}`), ["r-long"], "registrations: a long name finds its row");
      assert.deepEqual(await ids(`tab=onboarding&pageSize=100&q=${"z".repeat(120)}`), [], "registrations: and nothing is an empty list");
    });
  } finally { await proxy.dispose(); }
});
