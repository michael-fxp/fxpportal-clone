import assert from "node:assert/strict";
import test from "node:test";
import { GET as listRoute } from "../src/app/api/players/route";
import { PUT as managerRoute } from "../src/app/api/players/[id]/manager/route";
import { GET as managersRoute } from "../src/app/api/players/managers/route";
import { createAccountAuth } from "../src/server/account-auth";
import { hashPassword } from "../src/server/password";
import { workflowDenied } from "../src/server/player-workflow";
import { playerChanges } from "../src/server/player-edit";
import { activityPage } from "../src/server/activity-log";
import { changeTitle } from "../src/lib/player-detail";
import type { Player } from "../src/lib/players";
import { applyMigrationFile, carryOverPasswords, openPortalDb } from "./portal-db";

/*
 * Issue #356 through the real route handlers with real session cookies on a local D1: the issues of every row and Needs Attention on GET /api/players, the `issues` and
 * `manager` filters, PUT /api/players/[id]/manager (who may, what it checks, its audit row and activity entry) and migration 0087. No network call anywhere.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", PASSWORD = "player-manager-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = (async () => { throw new Error("Network is off"); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

type Listing = { rows: Player[]; total: number; needsAttention: number | null };

async function setup() {
  const { proxy, database, files } = await openPortalDb();
  const run = (sql: string, ...binds: unknown[]) => database.prepare(sql).bind(...binds).run();
  const account = async (id: string, role: string, status = "active", hubs: string[] = []) => {
    await run("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,?,1,?,0,0)", id, `Name ${id}`, `${id}@example.test`, role, status, await hashPassword(PASSWORD));
    for (const hub of hubs) await run("INSERT INTO user_hub_access(user_id,hub) VALUES (?,?)", id, hub);
  };
  await account("adm", "admin");
  await account("stf", "staff", "active", ["recruitment"]);
  await account("clo", "closer");
  await account("ply", "player");
  await account("gone", "staff", "disabled");
  await carryOverPasswords(database);
  const cookie = async (id: string) => {
    const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }) }));
    assert.equal(login.status, 200, `${id} signs in`);
    return login.headers.get("set-cookie")!.split(";")[0];
  };
  await run("INSERT INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'a','adm','t')");
  const full = { passportRegion: "EU", positions: ["ST"], primaryPositions: ["ST"], secondaryPositions: [], dateOfBirth: "2000-01-01", level: "Low pro" };
  const players: [string, string, object][] = [
    ["c-ok", "Ana Ok", full],
    ["c-gaps", "Bo Gaps", { passportRegion: "", positions: [], dateOfBirth: null, level: "" }],
    // An older snapshot: positions with no main/secondary split. Not a gap.
    ["c-old", "Cy Old", { ...full, primaryPositions: undefined, secondaryPositions: undefined, positions: ["CM", "ST"] }],
    ["c-video", "Di Video", full],
    ["c-over", "Ed Over", full],
    ["c-onb", "Fi Onb", full],
  ];
  for (const [id, name, patch] of players) {
    const snapshot = { name, window: "Single", passportCountry: [], partners: [], paymentPlan: "full", preferredCountries: [], club: "", cvUrl: "", videoUrl: "", tmUrl: "", ...patch };
    await run("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,added_by,created_at,updated_at) VALUES (?,?,?,?,'active',?,'a','t','t')", id, name.split(" ")[0], name.split(" ")[1], `${id}@example.test`, JSON.stringify(snapshot));
  }
  const submission = (id: string, contact: string | null, status: string) =>
    run("INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json,status,submitted_at,flow_version) VALUES (?,?,?,?,'[]',?,'2026-02-01T00:00:00Z',2)", id, `${id}@example.test`, contact, JSON.stringify({ firstName: "Reg", lastName: id }), status);
  const plan = (id: string, offerExpires: string, extra: { funds?: boolean; overdue?: boolean } = {}) =>
    run(`INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, created_at, updated_at, funds_received_at, overdue_flag_at)
      VALUES (?, ?, ?, 'one_window', '[]', 'full', 250000, 263000, 13000, ?, 'PH', 'EUR', 'Payer', 'p@example.test', '+63900', 't', 't', ?, ?)`,
    id, id.slice(-6).toUpperCase().padEnd(6, "X"), `REF-${id}`, offerExpires, extra.funds ? "t" : null, extra.overdue ? "t" : null);
  // Di: the newest video's files are missing (Broken).
  await run("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,created_at,updated_at) VALUES ('v-old','c-video','Di','done','2026-01-01','t'),('v-new','c-video','Di','files_missing','2026-02-01','t')");
  // Ed: a flow 2 plan flagged overdue, nothing paid (Payment "Overdue").
  await submission("s-over", "c-over", "approved"); await plan("s-over", "2099-12-31", { overdue: true });
  // Fi: paid (Funds received), not live, the onboard-by date has passed.
  await submission("s-onb", "c-onb", "funds_received"); await plan("s-onb", "2020-01-01", { funds: true });
  // A new-flow registration with funds received and no GHL contact (#355): paid but locked.
  await submission("r-locked", null, "funds_received"); await plan("r-locked", "2099-12-31", { funds: true });
  const global = globalThis as unknown as Record<symbol, unknown>;
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files, APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "t", GHL_LOCATION_ID: "l", GHL_API_BASE: "http://127.0.0.1:9" }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  const list = async (query: string, as: string) => {
    const response = await listRoute(new Request(`${ORIGIN}/api/players?${query}`, { headers: { host: "portal.test", cookie: as } }));
    assert.equal(response.status, 200, query);
    return await response.json() as Listing;
  };
  const put = (id: string, body: unknown, as = "", origin = ORIGIN) => managerRoute(new Request(`${ORIGIN}/api/players/${encodeURIComponent(id)}/manager`, {
    method: "PUT", headers: { host: "portal.test", origin, "content-type": "application/json", ...(as ? { cookie: as } : {}) }, body: JSON.stringify(body),
  }), { params: Promise.resolve({ id }) });
  return { proxy, database, cookie, list, put, run };
}

test("GET /api/players: issues for every row of the filtered set, the issues filter and sort, and Needs Attention over the whole list", async () => {
  const { proxy, cookie, list } = await setup();
  try {
    const admin = await cookie("adm");
    const all = await list("pageSize=100", admin);
    const byId = (id: string) => all.rows.find(row => row.id === id)!;
    const codes = (id: string) => ({ issues: byId(id).issues!.issues.map(item => item.code), critical: byId(id).issues!.critical.map(item => item.code) });
    assert.deepEqual(codes("c-ok"), { issues: [], critical: [] });
    assert.deepEqual(codes("c-gaps"), { issues: ["passport_missing", "position_missing", "dob_missing", "level_missing"], critical: [] });
    assert.deepEqual(codes("c-old"), { issues: [], critical: [] }, "an older snapshot with no split is not a gap");
    assert.deepEqual(codes("c-video").critical, ["video_broken"]);
    assert.deepEqual(codes("c-over").critical, ["payment_overdue"]);
    assert.deepEqual(byId("c-onb").issues!.critical, [{ code: "onboard_by_passed", label: "Onboard-by date passed", href: "/approvals/s-onb" }]);
    assert.deepEqual(byId("r-locked").issues, { issues: [], critical: [{ code: "paid_locked", label: "Paid but locked: not in GHL", href: "/approvals/r-locked" }] });
    assert.equal(all.needsAttention, 4, "Di, Ed, Fi and the locked registration");
    // The critical filter finds as many rows as the button counts; any adds the data gaps.
    const critical = await list("issues=critical&pageSize=100", admin);
    assert.equal(critical.total, all.needsAttention);
    assert.deepEqual(critical.rows.map(row => row.id).sort(), ["c-onb", "c-over", "c-video", "r-locked"]);
    assert.equal((await list("issues=any&pageSize=100", admin)).total, 5);
    // Issues are worked out before paging: page 2 of a 2-row page size still filters on the whole set.
    const paged = await list("issues=critical&pageSize=2&page=2", admin);
    assert.deepEqual([paged.total, paged.rows.length], [4, 2]);
    // Sort: most critical first, then the issue count, then the name.
    const sorted = (await list("sort=issues&pageSize=100", admin)).rows;
    assert.ok(sorted.slice(0, 4).every(row => row.issues!.critical.length === 1), "the 4 critical rows first");
    assert.equal(sorted[4].id, "c-gaps", "then the row with 4 data gaps");
    // Needs Attention ignores the tab, the search and the filters.
    for (const query of ["tab=active", "tab=completed", "q=zzz", "issues=any", "region=EU", "manager=none"]) assert.equal((await list(query, admin)).needsAttention, 4, query);
  } finally { await proxy.dispose(); }
});

test("PUT /api/players/[id]/manager: admins only; checks the account and the row; one audit row per change, shown in the activity log", async () => {
  const { proxy, database, cookie, list, put } = await setup();
  try {
    const [admin, staff, closer, player] = [await cookie("adm"), await cookie("stf"), await cookie("clo"), await cookie("ply")];
    assert.equal((await put("c-ok", { managerAccountId: "stf" })).status, 401, "no session");
    for (const [who, as] of [["staff with a hub", staff], ["closer", closer], ["player", player]] as const) assert.equal((await put("c-ok", { managerAccountId: "stf" }, as)).status, 403, who);
    // A partner's session does not open staff APIs at all (401, issue #268); the gate itself refuses the role too.
    assert.equal(workflowDenied({ role: "partner", status: "active", mustChangePassword: false } as never)?.status, 403, "partner");
    assert.equal((await put("c-ok", { managerAccountId: "stf" }, admin, "https://evil.test")).status, 403, "another origin");
    const error = async (response: Response) => [response.status, (await response.json() as { error: string }).error];
    assert.deepEqual(await error(await put("c-ok", { managerAccountId: "gone" }, admin)), [400, "Choose an active admin or staff account as the manager."], "an inactive account");
    assert.equal((await put("c-ok", { managerAccountId: "clo" }, admin)).status, 400, "a closer cannot manage");
    assert.equal((await put("c-ok", { managerAccountId: "nobody" }, admin)).status, 400, "an unknown account");
    assert.equal((await put("c-ok", { manager: "stf" }, admin)).status, 400, "a bad body");
    assert.deepEqual(await error(await put("r-locked", { managerAccountId: "stf" }, admin)), [409, "Set a manager after approval."], "a registration");
    assert.equal((await put("c-missing", { managerAccountId: "stf" }, admin)).status, 404);
    const audits = async () => (await database.prepare("SELECT actor_user_id, metadata_json FROM audit_events WHERE action = 'player.manager_set' ORDER BY rowid").all<{ actor_user_id: string; metadata_json: string }>()).results;
    assert.deepEqual(await audits(), [], "nothing refused was written");
    const saved = await put("c-ok", { managerAccountId: "stf" }, admin);
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), { manager: { id: "stf", name: "Name stf" } });
    assert.deepEqual((await audits()).map(row => [row.actor_user_id, JSON.parse(row.metadata_json)]), [["adm", { contactId: "c-ok", from: null, to: "stf" }]], "exactly one audit row");
    assert.equal((await put("c-ok", { managerAccountId: "stf" }, admin)).status, 200);
    assert.equal((await audits()).length, 1, "saving the same manager again changes nothing");
    // The row shows the new value; the filter finds it by account, by "me" and by none.
    assert.deepEqual((await list("pageSize=100", admin)).rows.find(row => row.id === "c-ok")!.manager, { id: "stf", name: "Name stf" });
    assert.deepEqual((await list("manager=stf", admin)).rows.map(row => row.id), ["c-ok"]);
    assert.equal((await list("manager=me", admin)).total, 0, "me is the admin, who manages no one yet");
    assert.ok(!(await list("manager=none&pageSize=100", admin)).rows.some(row => row.id === "c-ok" || row.registration), "none: players with no manager, no registrations");
    assert.equal((await list("manager=unknown-id&pageSize=100", admin)).total, (await list("pageSize=100", admin)).total, "an unknown account is no filter");
    assert.equal((await put("c-gaps", { managerAccountId: "adm" }, admin)).status, 200);
    assert.deepEqual((await list("manager=me", admin)).rows.map(row => row.id), ["c-gaps"], "me resolves to the signed-in admin on the server");
    // Clearing writes a second row; both show in the activity log and on the player's Activity.
    assert.equal((await put("c-ok", { managerAccountId: null }, admin)).status, 200);
    assert.deepEqual((await audits()).slice(-1).map(row => JSON.parse(row.metadata_json)), [{ contactId: "c-ok", from: "stf", to: null }]);
    const titles = (await playerChanges(database, "c-ok")).map(change => changeTitle(change));
    assert.deepEqual(titles.sort(), ["Manager cleared by Name adm", "Manager set to Name stf by Name adm"]);
    const log = (await activityPage(database, { contactId: "c-ok", page: 1, size: 25 })).entries.map(entry => [entry.title, entry.href]);
    assert.deepEqual(log.sort(), [["Manager cleared", "/players/c-ok"], ["Manager set to Name stf", "/players/c-ok"]]);
  } finally { await proxy.dispose(); }
});

test("GET /api/players and /api/players/managers stay admin only (no counts for closers, partners or staff); the managers are the active admins and staff", async () => {
  const { proxy, cookie } = await setup();
  try {
    const get = (route: typeof listRoute, path: string, as = "") => route(new Request(`${ORIGIN}${path}`, { headers: { host: "portal.test", ...(as ? { cookie: as } : {}) } }));
    for (const id of ["stf", "clo", "ply"]) {
      const as = await cookie(id);
      assert.equal((await get(listRoute, "/api/players", as)).status, 403, id);
      assert.equal((await get(managersRoute, "/api/players/managers", as)).status, 403, id);
    }
    assert.equal((await get(listRoute, "/api/players")).status, 401);
    const response = await get(managersRoute, "/api/players/managers", await cookie("adm"));
    assert.deepEqual((await response.json() as { managers: unknown }).managers, [{ id: "adm", name: "Name adm" }, { id: "stf", name: "Name stf" }], "no closer, player or disabled account");
  } finally { await proxy.dispose(); }
});

test("migration 0087 adds a nullable manager_account_id and its index; every existing player keeps its values", async () => {
  const { proxy, database } = await openPortalDb("0086_airwallex_deposits.sql");
  try {
    await database.prepare("INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at) VALUES ('c1', 'Ana', 'Silva', 'a@example.test', 'active', '{\"name\":\"Ana Silva\"}', 'apply-1', 't1', 't2')").run();
    const before = await database.prepare("SELECT * FROM player_contacts WHERE contact_id = 'c1'").first<Record<string, unknown>>();
    const tables = async () => (await database.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name <> 'player_contacts' ORDER BY name").all<{ name: string; sql: string }>()).results;
    const others = await tables();
    await applyMigrationFile(database, "0087_player_manager.sql");
    const after = await database.prepare("SELECT * FROM player_contacts WHERE contact_id = 'c1'").first<Record<string, unknown>>();
    assert.deepEqual(after, { ...before, manager_account_id: null });
    assert.deepEqual(await tables(), others, "no other table changes");
    const index = await database.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_player_contacts_manager'").first<{ name: string }>();
    assert.equal(index?.name, "idx_player_contacts_manager");
  } finally { await proxy.dispose(); }
});
