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
/** The seed marker and these players, as an import leaves them: `list_json` is the snapshot (date of birth, not age). */
async function seedPlayers(database: D1Database, players: Stored[], marker = true) {
  if (marker) await database.prepare("INSERT OR IGNORE INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'apply-1','admin','t')").run();
  for (const row of players) {
    const first = row.first ?? "Player", last = row.last ?? row.id;
    const snapshot = { id: row.id, name: `${first} ${last}`, window: "Single", passportRegion: "", passportCountry: row.countries ?? [], positions: row.positions ?? ["ST"], partners: row.partners ?? [],
      paymentPlan: row.plan ?? "", preferredCountries: [], club: "", cvUrl: "", videoUrl: "", tmUrl: "", dateOfBirth: row.dateOfBirth ?? null };
    await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,added_by,created_at,updated_at) VALUES (?,?,?,?,?,?,'apply-1','t','t')")
      .bind(row.id, first, last, row.email ?? `${row.id}@example.test`, row.status ?? "active", JSON.stringify(snapshot)).run();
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

test("GET /api/players: the portal's newest plan beats the snapshot's GHL plan, custom stops there, and only a player with no portal plan falls back; with search and filters too", async () => {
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
      assert.deepEqual((await plans("tab=active&pageSize=100", admin)).byId, expected, "active");
      for (const tab of ["completed", "paused", "onboarding"]) assert.deepEqual((await plans(`tab=${tab}&pageSize=100`, admin)).byId, {}, `${tab}: these players are active`);
      assert.deepEqual((await plans("q=player&pageSize=100", admin)).byId, expected, "with a search");
      assert.deepEqual((await plans("positions=ST&pageSize=100", admin)).byId, expected, "with an advanced filter");
      const second = await plans("positions=ST&pageSize=5&page=2", admin);
      // Ordered by first name, then last name (here the id), then contact id.
      assert.deepEqual(second.body.rows.map(row => row.id), ["d1Split", "ghlBoth", "ghlFull", "ghlOdd", "ghlSplit"], "the second page of a filtered list");
      assert.deepEqual((await plans("page=2&pageSize=5", admin)).byId, second.byId, "the second page without a filter");
      await database.prepare("DELETE FROM player_contacts").run();
      assert.deepEqual((await plans("", admin)).body.rows, [], "an empty list");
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
    assert.deepEqual(logged.mock.calls.map(call => call.arguments), [[JSON.stringify({ event: "players_plan_lookup_failed" })]]);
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

test("GET /api/players Onboarding: saved registrations not approved yet come first (newest first), then the Onboarding players in D1, paged as one list", async () => {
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
      assert.deepEqual(all.rows.map(row => row.id), ["r-await", "r-pending", "r-fixed", "r-new", "g1", "g2", "g3", "g4", "g5"]);
      assert.deepEqual(all.rows[0], {
        id: "r-await", name: "Mira Stone", window: "Double", passportRegion: "", passportCountry: [], positions: [], partners: [], cvUrl: "", videoUrl: "", tmUrl: "",
        age: null, preferredCountries: [], club: "", paymentPlan: "split", registration: { status: "awaiting_payment", submittedAt: "2026-03-03T00:00:00.000Z" },
      } as unknown as Row, "the name, window and the portal's own plan come from the answers");
      assert.equal(all.rows[1].window, "", "VSL has no window");
      assert.equal(all.rows[1].paymentPlan, "custom");
      assert.equal(all.rows[4].registration, undefined, "a player is not a registration");

      // Pages cross from the registrations into the players at the right offset.
      const pages = await Promise.all([1, 2, 3, 4].map(page => onboarding(`pageSize=3&page=${page}`, admin)));
      assert.deepEqual(pages.map(page => page.rows.map(row => row.id)), [["r-await", "r-pending", "r-fixed"], ["r-new", "g1", "g2"], ["g3", "g4", "g5"], []]);
      assert.ok(pages.every(page => page.total === 9));

      const search = await onboarding("q=reyes&pageSize=100", admin);
      assert.deepEqual(search.rows.filter(row => row.registration).map(row => row.id), ["r-pending"], "the search matches a registration's name");
      assert.deepEqual((await onboarding("q=r-new%40example&pageSize=100", admin)).rows.filter(row => row.registration).map(row => row.id), ["r-new"], "and its email");
      assert.deepEqual((await onboarding("q=100%25&pageSize=100", admin)).rows.filter(row => row.registration), [], "LIKE wildcards are matched literally");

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
    assert.deepEqual(logged.mock.calls.map(call => call.arguments), [[JSON.stringify({ event: "players_registrations_lookup_failed" })]]);
  } finally { await proxy.dispose(); }
});

type Listing = { seeded: boolean; rows: { id: string; name: string; age: number | null; registration?: unknown }[]; total: number };
const listing = async (query: string, cookie: string) => { const response = await ask(query, cookie); assert.equal(response.status, 200, query); return await response.json() as Listing; };

test("GET /api/players before the seed: 200 with seeded false and no D1 players on every tab; the Onboarding tab still lists saved registrations; facets are empty", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-g", "admin");
      // Rows without the marker (as an interrupted QA reset might leave) are still not listed: the seed marker decides.
      await seedPlayers(database, [contact("c1"), { ...contact("c2"), status: "onboarding" }], false);
      await registration(database, "r1", "awaiting_payment", NEW, { firstName: "A" });
      for (const tab of ["active", "completed", "paused"]) assert.deepEqual(await listing(`tab=${tab}`, admin), { seeded: false, rows: [], total: 0, page: 1, pageSize: 25 } as unknown as Listing, tab);
      // Staging is never seeded, so the registrations saved from the Onboard Player form stay listed; the D1 Onboarding player c2 does not.
      const onboardingTab = await listing("tab=onboarding", admin);
      assert.deepEqual([onboardingTab.seeded, onboardingTab.rows.map(row => row.id), onboardingTab.total], [false, ["r1"], 1], "registrations only");
      assert.deepEqual((await listing("tab=onboarding&positions=ST", admin)).rows, [], "advanced filters match players only, so none before the seed");
      await database.prepare("DELETE FROM player_contacts").run();
      const cookie = admin;
      assert.deepEqual(await (await facetsRoute(new Request(`${ORIGIN}/api/players/facets`, { headers: { host: "portal.test", cookie } }))).json(), { countries: [], partners: [], preferred: [] });
      await seedPlayers(database, [contact("c1")]);
      const after = await listing("tab=active", admin);
      assert.deepEqual([after.seeded, after.rows.map(row => row.id)], [true, ["c1"]], "after the seed: seeded true and the rows");
    });
  } finally { await proxy.dispose(); }
});

test("GET /api/players after the seed: each tab lists its D1 status only; full-name, last-name and email search; filters and facets over the snapshots", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-h", "admin");
      await seedPlayers(database, [
        { id: "a1", first: "Ana", last: "Silva", status: "active", countries: ["Brazilian"], partners: ["Club A"], dateOfBirth: "2006-01-01" },
        { id: "a2", first: "bo", last: "Kim", email: "Bo.Kim@Example.test", status: "active", countries: ["Brazilian", "Korean"], positions: ["GK"], dateOfBirth: "1990-01-01" },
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
      assert.deepEqual(await ids("tab=active&q=SILVA"), ["a1"], "the last name, any case");
      assert.deepEqual(await ids("tab=active&q=bo.kim%40example"), ["a2"], "the email");
      assert.deepEqual(await ids("tab=active&q=100%25"), ["x_1"], "% and _ match literally");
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

test("GET /api/players: the search ignores accents and case, and accented names sort with their letter, not after Z", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-i", "admin");
      await seedPlayers(database, [
        { id: "z1", first: "Zoe", last: "Moss" }, { id: "a1", first: "Álvaro", last: "Núñez", email: "alvaro@example.test" }, { id: "a2", first: "alan", last: "Ortiz" },
        { id: "e1", first: "Émile", last: "Roy" }, { id: "e2", first: "Eli", last: "Ramos" },
      ]);
      const ids = async (query: string) => (await listing(query, admin)).rows.map(row => row.id);
      assert.deepEqual(await ids("tab=active"), ["a2", "a1", "e2", "e1", "z1"], "Álvaro between alan and Eli; Émile after Eli");
      for (const q of ["alvaro", "ÁLVARO", "álvaro nuñez", "nunez", "NÚÑEZ"]) assert.deepEqual(await ids(`tab=active&q=${encodeURIComponent(q)}`), ["a1"], q);
      assert.deepEqual(await ids("tab=active&q=emile"), ["e1"], "an unaccented first name");
      const page = await listing("tab=active&q=r&pageSize=2&page=2", admin);
      assert.deepEqual([page.rows.map(row => row.id), page.total], [["e2", "e1"], 4], "counts and paging follow the in-memory search");
      assert.deepEqual(await ids("tab=active&q=al&positions=ST"), ["a2", "a1"], "with an advanced filter too");
      assert.deepEqual(await ids(`tab=active&q=${encodeURIComponent("álvaro   núñez")}`), ["a1"], "extra spaces are collapsed");
      // The row shows the snapshot's GHL name; a name seen in the list is always found, even when it differs from first + last name.
      await database.prepare("UPDATE player_contacts SET list_json = json_set(list_json, '$.name', 'Zed Nickname') WHERE contact_id = 'z1'").run();
      assert.deepEqual(await ids("tab=active&q=nickname"), ["z1"], "the shown name");
    });
  } finally { await proxy.dispose(); }
});
