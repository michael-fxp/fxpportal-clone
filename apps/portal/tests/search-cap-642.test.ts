import assert from "node:assert/strict";
import test from "node:test";
import { createAccountAuth } from "../src/server/account-auth";
import { hashPassword } from "../src/server/password";
import { GET as listPlayers } from "../src/app/api/players/route";
import { GET as listUsers } from "../src/app/api/users/route";
import { GET as approvalQueue } from "../src/app/api/approvals/route";
import { GET as closerPlayers } from "../src/app/api/closers/players/route";
import { GET as activity } from "../src/app/api/activity/route";
import { GET as playerPicker } from "../src/app/api/messages/players/route";
import { candidatesRoute } from "../src/server/group-messages";
import { handleContactSuggest } from "../src/server/search-engine";
import type { EngineCall } from "../src/server/search-engine";
import { suggestQuery } from "../src/lib/contact-suggest";
import { PICKER_SEARCH_CAP, SEARCH_CAP, searchText } from "../src/lib/search-term";
import { openPortalDb, carryOverPasswords } from "./portal-db";
import { validAnswers } from "./onboarding-fixtures";

/*
 * Issue #642: no staff search box answers an error for a long term. A term over the cap is cut to it at the boundary (`searchText`, `searchTerm`) and searched, so a long term
 * is a list or an empty list, never a 400 or a 500. Each test calls the real route with a signed-in admin against a local D1, with a 101 and a 500 character term and a normal one.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", PASSWORD = "search-cap-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const AT = "2026-11-01T09:00:00.000Z";
/** An email over the cap, so a term that is cut still has to match it. */
const LONG_EMAIL = `${"w".repeat(110)}@example.test`;

async function withBindings<T>(env: { DB: D1Database; PORTAL_FILES: R2Bucket }, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}
async function signedInAdmin(database: D1Database) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES ('adm','Ada Admin','adm@example.test','admin','active',1,?,0,0)")
    .bind(await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, {
    method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: "adm@example.test", password: PASSWORD }),
  }));
  assert.equal(login.status, 200);
  return login.headers.get("set-cookie")!.split(";")[0];
}
const submit = (database: D1Database, id: string, first: string, last: string, email: string) =>
  database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,version) VALUES (?,?,?,?,?,?,'[]','pending_review',1)")
    .bind(id, AT, AT, AT, email, JSON.stringify(validAnswers({ firstName: first, lastName: last, playerEmail: email }))).run();

/** The 101 and 500 character terms that used to be refused, and a long one that starts like a real value. */
const LONG = ["x".repeat(101), "x".repeat(500), "ä".repeat(500), "w".repeat(500)];

/** Calls `ask(term)` for each term and expects 200; returns the ids it found as `ids(body)` says, for the caller to compare. */
async function answers<T>(ask: (term: string) => Promise<Response>, ids: (body: T) => string[], terms: readonly string[]) {
  const found: Record<string, string[]> = {};
  for (const term of terms) {
    const response = await ask(encodeURIComponent(term));
    assert.equal(response.status, 200, `${term.slice(0, 12)}… (${term.length} characters)`);
    found[term.length > 40 ? `${term[0]}${term.length}` : term] = ids(await response.json() as T);
  }
  return found;
}

test("searchText cuts to the cap, trims, and never splits an emoji; searchTerm keeps an absent term absent", () => {
  assert.equal(searchText("  ab  "), "ab");
  assert.equal(searchText("x".repeat(500)).length, SEARCH_CAP);
  assert.equal(searchText("x".repeat(99) + "😀").length, 99, "a pair cut in half is dropped whole");
  assert.equal(searchText(`${"x".repeat(99)} ${"y".repeat(50)}`).length, 99, "a space left at the cut is trimmed");
  assert.equal(searchText(undefined), "");
  assert.equal(searchText(["a"]), "");
  assert.equal(searchText("y".repeat(200), PICKER_SEARCH_CAP).length, PICKER_SEARCH_CAP);
});

test("Users, Approvals, My Players, Activity and Players: a 101 or 500 character term is 200, a term that starts like a long email still finds it, a normal term finds its row", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const cookie = await signedInAdmin(database);
      await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('u-long','Long Address',?,'staff','active',1,0)").bind(LONG_EMAIL).run();
      await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('u-pat','Pat Planner','pat@example.test','staff','active',1,0)").run();
      await submit(database, "s-long", "Wanda", "Long", LONG_EMAIL);
      await submit(database, "s-zoe", "Zoe", "Findable", "zoe@example.test");
      await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES ('c1','Ana','Silva','ana@example.test','active','adm','t','t')").run();
      await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,created_at,updated_at) VALUES ('v1','c1','Ana Silva','ready_for_editing','t','t')").run();
      await database.prepare("INSERT INTO player_video_events(id,video_id,actor_id,from_status,to_status,note,created_at) VALUES ('ve1','v1','adm',NULL,'uploaded',NULL,'2026-11-18T13:00:00.000Z')").run();
      await database.prepare("INSERT OR IGNORE INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'apply-1','admin','t')").run();
      const get = (path: string) => new Request(`${ORIGIN}${path}`, { headers: { host: "portal.test", origin: ORIGIN, cookie, "sec-fetch-site": "same-origin" } });
      const long = [...LONG, LONG_EMAIL.toUpperCase()];
      
      const users = await answers<{ rows: { id: string }[] }>(term => listUsers(get(`/api/users?q=${term}`)), body => body.rows.map(row => row.id).sort(), [...long, "pat@"]);
      assert.deepEqual(users, { x101: [], x500: [], ä500: [], w500: ["u-long"], W123: ["u-long"], "pat@": ["u-pat"] });

      const approvals = await answers<{ rows: { id: string }[] }>(term => approvalQueue(get(`/api/approvals?view=pending_review&q=${term}`)), body => body.rows.map(row => row.id).sort(), [...long, "zoe@example"]);
      assert.deepEqual(approvals["w500"], ["s-long"], "a 500 character term is cut to 100 and finds the long email");
      assert.deepEqual(approvals["zoe@example"], ["s-zoe"]);
      assert.deepEqual([approvals["x101"], approvals["x500"], approvals["ä500"]], [[], [], []]);

      const closers = await answers<{ rows: { id: string }[] }>(term => closerPlayers(get(`/api/closers/players?tab=all&q=${term}`)), body => body.rows.map(row => row.id).sort(), [...long, "zoe@example"]);
      assert.deepEqual(closers["w500"], ["s-long"]);
      assert.deepEqual(closers["zoe@example"], ["s-zoe"]);
      assert.deepEqual([closers["x101"], closers["x500"]], [[], []]);

      const players = await answers<{ rows: { id: string }[]; total: number }>(term => listPlayers(get(`/api/players?tab=onboarding&q=${term}`)), body => body.rows.map(row => row.id).sort(), [...long, "zoe@example"]);
      assert.equal(players["w500"].length, 1, "the Onboarding tab finds the long email's registration");
      assert.equal(players["zoe@example"].length, 1);
      assert.deepEqual([players["x101"], players["x500"]], [[], []]);

      const log = await answers<{ rows: { playerName?: string | null; name?: string | null }[]; total: number }>(term => activity(get(`/api/activity?q=${term}`)), body => [String(body.total)], ["ana silva", ...LONG]);
      assert.deepEqual([log["x101"], log["x500"], log["ä500"], log["w500"]], [["0"], ["0"], ["0"], ["0"]]);
      assert.notEqual(log["ana silva"][0], "0", "a normal term finds the player's events");
    });
  } finally { await proxy.dispose(); }
});

test("the New message and group member pickers: a 101 or 500 character term is 200 and cut to 60, a normal term finds the player", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const cookie = await signedInAdmin(database);
      await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('p-alice','Alice Smith','alice@example.test','player','active',1,0)").run();
      await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('p-long',?,'long@example.test','player','active',1,0)").bind("v".repeat(80)).run();
      const get = (path: string) => new Request(`${ORIGIN}${path}`, { headers: { host: "portal.test", origin: ORIGIN, cookie, "sec-fetch-site": "same-origin" } });
      const ids = (body: { players: { accountId: string }[] }) => body.players.map(row => row.accountId);
      const terms = [...LONG, "v".repeat(500), "alice"];
      const messages = await answers(term => playerPicker(get(`/api/messages/players?q=${term}`)), ids, terms);
      assert.deepEqual(messages["alice"], ["p-alice"]);
      assert.deepEqual([messages["x101"], messages["x500"], messages["ä500"]], [[], [], []]);
      assert.deepEqual(messages["v500"], ["p-long"], "a 500 character term is cut to 60 characters and still finds the name that starts with it");

      const viewer = { id: "adm", role: "admin", status: "active", mustChangePassword: false, name: "Ada Admin" };
      const candidates = await answers(term => candidatesRoute(get(`/api/messages/groups/candidates?q=${term}`), { database, enabled: true, now: () => Date.parse(AT) }, viewer), ids, terms);
      assert.deepEqual(candidates["alice"], ["p-alice"]);
      assert.deepEqual([candidates["x101"], candidates["x500"], candidates["ä500"]], [[], [], []]);
    });
  } finally { await proxy.dispose(); }
});

test("the lead search: a long text is cut to 3 words and 100 characters and asked of the engine; only under 2 characters is refused", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const calls: string[] = [];
    const engine: EngineCall = async path => { calls.push(path); return Response.json({ matches: [{ id: "c1", email: "jane@example.com", firstName: "Jane", lastName: "Doe" }] }); };
    const ask = (query: string) => handleContactSuggest(new Request(`${ORIGIN}/api/onboarding/contacts/suggest?q=${encodeURIComponent(query)}`, { headers: { host: "portal.test", "sec-fetch-site": "same-origin" } }),
      { database, session: async () => ({ id: "adm", email: "adm@example.test", role: "admin", status: "active", mustChangePassword: false }), engine, now: () => Date.parse(AT) });
    for (const term of ["x".repeat(101), "x".repeat(500), "ä".repeat(500), "jane doe smith jones brown", `${"word ".repeat(200)}`, "jane"]) assert.equal((await ask(term)).status, 200, `${term.length} characters`);
    assert.deepEqual(calls.map(path => decodeURIComponent(path.slice("/suggest?q=".length)).length), [100, 100, 100, 14, 14, 4], "what reaches the engine is cut to the cap and 3 words");
    assert.equal(calls[3], "/suggest?q=jane%20doe%20smith");
    assert.equal((await ask("j")).status, 400, "one character is still too little to search");
    assert.equal(suggestQuery("x".repeat(500))?.length, 100, "the form asks the same text the route searches");
    assert.equal(suggestQuery("a b c d e"), "a b c");
  } finally { await proxy.dispose(); }
});
