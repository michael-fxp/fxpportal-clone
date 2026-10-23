import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { HUB_KEYS } from "../src/lib/hubs";
import { FINAL_APPROVER_MESSAGE, approverIneligibility, canDecide, canViewReceipt, playerApproverStatus } from "../src/lib/player-approvals";
import type { ApprovalViewer } from "../src/lib/player-approvals";
import { legacyApproverEmails, planApproverMigration } from "../src/lib/player-approver-migration";
import type { MigrationAccount } from "../src/lib/player-approver-migration";
import { createAccountAuth } from "../src/server/account-auth";
import { randomToken, tokenHash } from "../src/server/password";
import { decideApproval, getApproval, listApprovals } from "../src/server/player-approvals";
import type { ApprovalDeps } from "../src/server/player-approvals";
import { patchUser, setPlayerApprover } from "../src/server/user-admin";
import { applyMigrationFile, openPortalDb } from "./portal-db";
import { validAnswers } from "./onboarding-fixtures";

const ORIGIN = "https://portal.test";
const viewer = (patch: Partial<ApprovalViewer> = {}): ApprovalViewer => ({ id: "v", email: "v@example.com", name: "V", role: "admin", status: "active", mustChangePassword: false, hubs: HUB_KEYS, isPlayerApprover: true, ...patch });

// ---- Pure rules --------------------------------------------------------------

test("approver messages distinguish unassigned, ready, and account setup pending users", () => {
  assert.equal(playerApproverStatus([]).tone, "error");
  assert.match(playerApproverStatus([]).message, /No active Player Approver/);
  assert.deepEqual(playerApproverStatus([{ name: "Jaden", ready: true }]), { tone: "success", message: "Player Approver: Jaden. Can approve, reject or request changes." });
  const pending = playerApproverStatus([{ name: "Jaden", ready: false }]);
  assert.equal(pending.tone, "info");
  assert.match(pending.message, /Jaden needs to finish account setup/);
  const mixed = playerApproverStatus([{ name: "Jaden", ready: true }, { name: "Christian", ready: false }]);
  assert.equal(mixed.tone, "success");
  assert.match(mixed.message, /Player Approver: Jaden/);
  assert.match(mixed.message, /Christian needs to finish account setup/);
});

test("only an active admin with the flag and no pending password change can decide; receipts are admin-only", () => {
  assert.equal(canDecide(viewer()), true, "flagged active admin");
  assert.equal(canDecide(viewer({ isPlayerApprover: false })), false, "unflagged admin");
  assert.equal(canDecide(viewer({ role: "staff", hubs: ["player_management"] })), false, "flagged but demoted to staff");
  assert.equal(canDecide(viewer({ status: "disabled" })), false, "disabled");
  assert.equal(canDecide(viewer({ mustChangePassword: true })), false, "pending password change");
  assert.equal(canViewReceipt(viewer()), true);
  assert.equal(canViewReceipt(viewer({ role: "staff", hubs: ["player_management"], isPlayerApprover: false })), false);
});

test("only an active admin can be designated", () => {
  assert.equal(approverIneligibility({ role: "admin", status: "active" }), undefined);
  assert.match(approverIneligibility({ role: "staff", status: "active" }) ?? "", /Only an admin/);
  assert.match(approverIneligibility({ role: "admin", status: "invited" }) ?? "", /Only an active admin/);
  assert.match(approverIneligibility({ role: "admin", status: "disabled" }) ?? "", /Only an active admin/);
});

test("PLAYER_APPROVER_EMAILS is read once for the migration: trimmed, lower-cased, de-duplicated, blanks dropped", () => {
  assert.deepEqual(legacyApproverEmails(" Jaden@Example.com, ,jaden@example.com,ada@example.com "), ["jaden@example.com", "ada@example.com"]);
  assert.deepEqual(legacyApproverEmails(undefined), []);
  assert.deepEqual(legacyApproverEmails(""), []);
});

const accounts: MigrationAccount[] = [
  { id: "a1", email: "ada@example.com", role: "admin", status: "active", isPlayerApprover: false },
  { id: "j1", email: "jaden@example.com", role: "admin", status: "active", isPlayerApprover: true },
  { id: "s1", email: "sam@example.com", role: "staff", status: "active", isPlayerApprover: false },
  { id: "i1", email: "invited@example.com", role: "admin", status: "invited", isPlayerApprover: false },
  { id: "d1", email: "gone@example.com", role: "admin", status: "disabled", isPlayerApprover: false },
];

test("the migration sets the flag only on active admins and reports every other listed email with its reason", () => {
  const plan = planApproverMigration(["ada@example.com", "jaden@example.com", "sam@example.com", "invited@example.com", "gone@example.com", "nobody@example.com"], accounts);
  assert.deepEqual(plan.flag, [{ id: "a1", email: "ada@example.com" }]);
  assert.deepEqual(plan.alreadyApprover, [{ id: "j1", email: "jaden@example.com" }]);
  assert.deepEqual(plan.skipped.map(item => item.email), ["sam@example.com", "invited@example.com", "gone@example.com", "nobody@example.com"]);
  assert.match(plan.skipped[0].reason, /not an admin/);
  assert.match(plan.skipped[1].reason, /not an active admin/);
  assert.match(plan.skipped[3].reason, /no account/);
});

test("when nothing qualifies the plan changes nothing", () => {
  const plan = planApproverMigration(["sam@example.com"], accounts);
  assert.deepEqual(plan.flag, []);
  assert.equal(plan.skipped.length, 1);
});

// ---- Database: migration 0010 -----------------------------------------------

test("migration 0010 adds the flag with default 0, accepts only 0 or 1, and leaves existing accounts alone", async () => {
  const { proxy, database } = await openPortalDb("0009_onboarding_submitted_by.sql");
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('a','A','a@example.test','admin','active',1,0)").run();
    await applyMigrationFile(database, "0010_player_approver.sql");
    assert.equal((await database.prepare("SELECT is_player_approver v FROM account WHERE id='a'").first<{ v: number }>())?.v, 0);
    await assert.rejects(database.prepare("UPDATE account SET is_player_approver=2 WHERE id='a'").run(), "only 0 or 1");
    await database.prepare("UPDATE account SET is_player_approver=1 WHERE id='a'").run();
    const sql = await readFile(resolve("migrations", "0010_player_approver.sql"), "utf8");
    assert.doesNotMatch(sql, /CREATE TABLE|DROP|DELETE/i, "account is not rebuilt");
  } finally { await proxy.dispose(); }
});

// ---- Database: the admin endpoints and the gate ------------------------------

type Seed = { id: string; role?: string; status?: string; flag?: boolean; mustChange?: boolean; hubs?: string[] };
async function account(database: D1Database, row: Seed) {
  await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,is_player_approver,password_reset_required) VALUES (?,?,?,1,?,?,?,?,0)")
    .bind(row.id, `${row.id} name`, `${row.id}@example.test`, row.role ?? "admin", row.status ?? "active", row.mustChange ? 1 : 0, row.flag ? 1 : 0).run();
  for (const hub of row.hubs ?? []) await database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES (?,?)").bind(row.id, hub).run();
}
/** A live session for the account; returns the cookie header value. Only the token's hash is stored, as in the app. */
async function sessionCookie(database: D1Database, userId: string) {
  const token = randomToken();
  await database.prepare("INSERT INTO session(id,expiresAt,token,userId) VALUES (?,?,?,?)").bind(crypto.randomUUID(), new Date(Date.now() + 86_400_000).toISOString(), await tokenHash(token), userId).run();
  return `fxp_session=${token}`;
}
const flagOf = async (database: D1Database, id: string) => (await database.prepare("SELECT is_player_approver v FROM account WHERE id=?").bind(id).first<{ v: number }>())?.v;
const roleOf = async (database: D1Database, id: string) => (await database.prepare("SELECT role FROM account WHERE id=?").bind(id).first<{ role: string }>())?.role;
const auditRows = async (database: D1Database, action = "user.player_approver_changed") => (await database.prepare("SELECT actor_user_id,affected_user_id,metadata_json FROM audit_events WHERE action=? ORDER BY created_at, id").bind(action).all<{ actor_user_id: string; affected_user_id: string; metadata_json: string }>()).results;

function request(method: string, path: string, body: unknown, cookie?: string, origin = ORIGIN) {
  return new Request(`${ORIGIN}${path}`, { method, headers: { host: "portal.test", origin, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
}
const approverPut = (database: D1Database, id: string, enabled: unknown, cookie?: string, origin?: string) => setPlayerApprover({ database, auth: createAccountAuth(database, { APP_URL: ORIGIN }) }, request("PUT", `/api/users/${id}/player-approver`, { enabled }, cookie, origin), id);
const userPatch = (database: D1Database, id: string, body: unknown, cookie?: string) => patchUser({ database, auth: createAccountAuth(database, { APP_URL: ORIGIN }) }, request("PATCH", `/api/users/${id}`, body, cookie), id);
const errorOf = async (response: Response) => (await response.json() as { error?: string }).error ?? "";

test("queue and detail approver status follow current account assignment, role, status and setup readiness", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await account(database, { id: "ready", flag: true });
    await account(database, { id: "setup", flag: true, mustChange: true });
    await account(database, { id: "disabled", flag: true, status: "disabled" });
    await account(database, { id: "invited", flag: true, status: "invited" });
    await account(database, { id: "staff", flag: true, role: "staff" });
    await account(database, { id: "unassigned" });
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json) VALUES ('status-test','test@example.test',?,'[]')").bind(JSON.stringify(validAnswers())).run();
    const deps: ApprovalDeps = { database, files: undefined, session: async () => viewer({ isPlayerApprover: false }), ghl: async () => { throw new Error("No GHL writes expected"); } };
    const read = async () => {
      const queue = await listApprovals(new Request(`${ORIGIN}/api/player-approvals`), deps);
      const detail = await getApproval(new Request(`${ORIGIN}/api/player-approvals/status-test`), deps, "status-test");
      assert.equal(queue.status, 200); assert.equal(detail.status, 200);
      const listed = await queue.json() as { approvers: { name: string; ready: boolean }[]; approverConfigured: boolean };
      assert.deepEqual((await detail.json() as typeof listed).approvers, listed.approvers);
      return listed;
    };
    assert.deepEqual((await read()).approvers, [{ name: "ready name", ready: true }, { name: "setup name", ready: false }]);
    await database.prepare("UPDATE account SET must_change_password=0 WHERE id='setup'").run();
    await database.prepare("UPDATE account SET is_player_approver=0 WHERE id='ready'").run();
    assert.deepEqual((await read()).approvers, [{ name: "setup name", ready: true }], "assignment and setup changes appear on the next read");
    await database.prepare("UPDATE account SET password_reset_required=1 WHERE id='setup'").run();
    assert.deepEqual((await read()).approvers, [{ name: "setup name", ready: false }]);
    await database.prepare("UPDATE account SET password_reset_required=0,emailVerified=0 WHERE id='setup'").run();
    assert.deepEqual((await read()).approvers, [{ name: "setup name", ready: false }]);
    await database.prepare("UPDATE account SET status='disabled' WHERE id='setup'").run();
    const none = await read();
    assert.deepEqual(none.approvers, []);
    assert.equal(none.approverConfigured, false);
  } finally { await proxy.dispose(); }
});

test("setting the flag: signed out is 401; staff, a cross-origin request and an admin with a pending password change are 403; nothing changes", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await account(database, { id: "boss" });
    await account(database, { id: "staffer", role: "staff", hubs: ["player_management"] });
    await account(database, { id: "pending", mustChange: true });
    await account(database, { id: "newadmin" });
    const boss = await sessionCookie(database, "boss"), staff = await sessionCookie(database, "staffer"), pending = await sessionCookie(database, "pending");
    assert.equal((await approverPut(database, "newadmin", true)).status, 401, "signed out");
    assert.equal((await approverPut(database, "newadmin", true, staff)).status, 403, "staff with the hub");
    assert.equal((await approverPut(database, "newadmin", true, pending)).status, 403, "admin who has not finished the password change");
    assert.equal((await approverPut(database, "newadmin", true, boss, "https://evil.test")).status, 403, "cross-origin");
    assert.equal(await flagOf(database, "newadmin"), 0);
    assert.equal((await approverPut(database, "newadmin", "yes", boss)).status, 400, "the body must be a boolean");
    assert.equal((await approverPut(database, "newadmin", true, boss)).status, 200);
  } finally { await proxy.dispose(); }
});

test("setting the flag: an active admin is designated, the change is audited with actor, target and old and new values", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await account(database, { id: "boss" });
    await account(database, { id: "newadmin" });
    const boss = await sessionCookie(database, "boss");
    const response = await approverPut(database, "newadmin", true, boss);
    assert.equal(response.status, 200);
    assert.equal((await response.json() as { isPlayerApprover: boolean }).isPlayerApprover, true, "the saved value is returned");
    assert.equal(await flagOf(database, "newadmin"), 1);
    const rows = await auditRows(database);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].actor_user_id, "boss");
    assert.equal(rows[0].affected_user_id, "newadmin");
    assert.deepEqual(JSON.parse(rows[0].metadata_json), { before: "false", after: "true" });
    const again = await approverPut(database, "newadmin", true, boss);
    assert.equal(again.status, 200, "saving the current value is a no-op");
    assert.equal((await auditRows(database)).length, 1, "and writes no audit event");
  } finally { await proxy.dispose(); }
});

test("ineligible targets: staff, invited and disabled accounts cannot be designated (409); unknown users are 404", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await account(database, { id: "boss" });
    await account(database, { id: "staff-target", role: "staff", hubs: ["player_management"] });
    await account(database, { id: "invited-admin", status: "invited" });
    await account(database, { id: "disabled-admin", status: "disabled" });
    const boss = await sessionCookie(database, "boss");
    for (const id of ["staff-target", "invited-admin", "disabled-admin"]) {
      const response = await approverPut(database, id, true, boss);
      assert.equal(response.status, 409, id);
      assert.match(await errorOf(response), /Only (an admin|an active admin) can be a Player Approver/, id);
      assert.equal(await flagOf(database, id), 0, `${id} keeps the flag clear`);
    }
    assert.equal((await approverPut(database, "missing", true, boss)).status, 404);
  } finally { await proxy.dispose(); }
});

test("removing the flag from, disabling, or demoting the final active approver is refused until a replacement is designated", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await account(database, { id: "boss" });
    await account(database, { id: "only", flag: true });
    const boss = await sessionCookie(database, "boss");
    const refused = async (response: Response) => { assert.equal(response.status, 409); assert.equal(await errorOf(response), FINAL_APPROVER_MESSAGE); };
    await refused(await approverPut(database, "only", false, boss));
    await refused(await userPatch(database, "only", { status: "disabled" }, boss));
    await refused(await userPatch(database, "only", { role: "staff" }, boss));
    assert.equal(await flagOf(database, "only"), 1, "nothing changed");
    assert.equal(await roleOf(database, "only"), "admin");

    assert.equal((await approverPut(database, "boss", true, boss)).status, 200, "a replacement is designated");
    assert.equal((await approverPut(database, "only", false, boss)).status, 200, "now the other approver can be removed");
    assert.equal(await flagOf(database, "only"), 0);
    assert.equal((await approverPut(database, "boss", false, boss)).status, 409, "boss is now the final approver");
  } finally { await proxy.dispose(); }
});

test("the user PATCH clears the flag in the same change when an approver is demoted or disabled, and re-enabling does not restore it", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await account(database, { id: "boss", flag: true });
    await account(database, { id: "second", flag: true });
    await account(database, { id: "third", flag: true });
    const boss = await sessionCookie(database, "boss");
    const demoted = await userPatch(database, "second", { role: "staff" }, boss);
    assert.equal(demoted.status, 200);
    assert.equal(await flagOf(database, "second"), 0, "demotion clears the flag");
    assert.equal(await roleOf(database, "second"), "staff");
    assert.equal(await database.prepare("SELECT count(*) n FROM session WHERE userId='second'").first<{ n: number }>().then(row => row?.n), 0, "sessions are revoked");
    assert.equal((await userPatch(database, "second", { role: "admin" }, boss)).status, 200);
    assert.equal(await flagOf(database, "second"), 0, "promoting back does not restore the flag");

    const disabled = await userPatch(database, "third", { status: "disabled" }, boss);
    assert.equal(disabled.status, 200);
    assert.equal(await flagOf(database, "third"), 0, "disabling clears the flag");
    assert.equal((await userPatch(database, "third", { status: "active" }, boss)).status, 200);
    assert.equal(await flagOf(database, "third"), 0, "re-enabling does not restore it");

    const rows = await auditRows(database);
    assert.deepEqual(rows.map(row => [row.affected_user_id, JSON.parse(row.metadata_json).reason]).sort(), [["second", "role_changed"], ["third", "status_changed"]], "each clear is audited with its reason");
    assert.ok(rows.every(row => row.actor_user_id === "boss"));
    assert.equal(await auditRows(database, "user.updated").then(rows => rows.length > 0), true, "the ordinary user audit is still written");
    assert.equal(await flagOf(database, "boss"), 1, "the actor keeps its own flag");
    assert.equal(await flagOf(database, "second"), 0);
  } finally { await proxy.dispose(); }
});

test("the user PATCH cannot set the flag, and it refuses a signed-out, staff or pending-change caller", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await account(database, { id: "boss" });
    await account(database, { id: "staffer", role: "staff", hubs: ["player_management"] });
    await account(database, { id: "pending", mustChange: true });
    await account(database, { id: "staff-target", role: "staff", hubs: ["player_management"] });
    const boss = await sessionCookie(database, "boss"), staff = await sessionCookie(database, "staffer"), pending = await sessionCookie(database, "pending");
    assert.equal((await userPatch(database, "staff-target", { name: "x", isPlayerApprover: true }, boss)).status, 200);
    assert.equal(await flagOf(database, "staff-target"), 0, "the flag field is ignored by PATCH");
    assert.equal((await userPatch(database, "staff-target", { name: "y" })).status, 401, "signed out");
    assert.equal((await userPatch(database, "staff-target", { name: "y" }, staff)).status, 403, "staff");
    assert.equal((await userPatch(database, "staff-target", { name: "y" }, pending)).status, 403, "pending password change");
  } finally { await proxy.dispose(); }
});

test("approval decisions read the stored flag on every request: removing it refuses the next decision, and disabled, demoted and pending-change approvers are refused", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await account(database, { id: "boss" });
    await account(database, { id: "approver", flag: true });
    await account(database, { id: "plain" });
    await account(database, { id: "staffer", role: "staff", hubs: ["player_management"] });
    const boss = await sessionCookie(database, "boss"), approver = await sessionCookie(database, "approver"), plain = await sessionCookie(database, "plain"), staff = await sessionCookie(database, "staffer");
    const auth = createAccountAuth(database, { APP_URL: ORIGIN });
    const deps: ApprovalDeps = {
      database, files: undefined,
      session: async req => (await auth.api.getSession({ headers: req.headers }))?.user ?? null,
      ghl: async () => { throw new Error("GHL is not used by a rejection"); },
      now: () => Date.parse("2026-10-22T10:00:00Z"), newId: () => crypto.randomUUID(),
    };
    const answers = JSON.stringify(validAnswers());
    for (const id of ["s1", "s2", "s3", "s4", "s5"]) {
      await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,submitted_at,updated_at) VALUES (?,?,?,'[]','2026-10-20T09:00:00.000Z','2026-10-20T09:00:00.000Z')").bind(id, `${id}@example.test`, answers).run();
    }
    const reject = (id: string, cookie: string) => decideApproval(request("POST", `/api/player-approvals/${id}/decision`, { decision: "reject", reason: "Receipt unreadable", version: 1 }, cookie), deps, id);
    const readQueue = (cookie: string) => listApprovals(new Request(`${ORIGIN}/api/player-approvals`, { headers: { host: "portal.test", cookie } }), deps);

    assert.equal((await reject("s1", approver)).status, 200, "a flagged active admin decides");
    assert.equal((await reject("s2", plain)).status, 403, "an unflagged admin cannot");
    assert.equal((await reject("s2", staff)).status, 403, "staff with the hub cannot");
    assert.equal((await reject("s2", "fxp_session=" + "0".repeat(64))).status, 401, "an unknown session cannot");
    assert.equal(await (await readQueue(plain)).json().then((body: { approverConfigured: boolean }) => body.approverConfigured), true, "the banner is off while an approver exists");

    // The final approver cannot be removed, but a replacement lets the first one go; the next decision is refused at once.
    assert.equal((await approverPut(database, "approver", false, boss)).status, 409);
    assert.equal((await approverPut(database, "boss", true, boss)).status, 200);
    assert.equal((await approverPut(database, "approver", false, boss)).status, 200);
    assert.equal((await reject("s2", approver)).status, 403, "removed approver is refused on the very next request");
    assert.equal((await reject("s2", boss)).status, 200, "the new approver decides");
    assert.equal((await approverPut(database, "approver", true, boss)).status, 200);
    assert.equal((await reject("s3", approver)).status, 200, "designated again, decisions work again");

    // Demoted without clearing (a direct database change): the role check still refuses.
    await database.prepare("UPDATE account SET role='staff' WHERE id='approver'").run();
    await database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES ('approver','player_management')").run();
    assert.equal((await reject("s4", approver)).status, 403, "flagged but demoted");
    await database.prepare("UPDATE account SET role='admin' WHERE id='approver'").run();
    await database.prepare("DELETE FROM user_hub_access WHERE user_id='approver'").run();

    // Pending password change: the session still exists but the gate refuses.
    await database.prepare("UPDATE account SET must_change_password=1 WHERE id='approver'").run();
    assert.equal((await reject("s4", approver)).status, 403, "pending password change");
    await database.prepare("UPDATE account SET must_change_password=0 WHERE id='approver'").run();

    // Disabled: the session stops working at once.
    await database.prepare("UPDATE account SET status='disabled' WHERE id='approver'").run();
    assert.equal((await reject("s4", approver)).status, 401, "disabled approver");
    assert.equal((await getApproval(new Request(`${ORIGIN}/api/player-approvals/s4`, { headers: { host: "portal.test", cookie: approver } }), deps, "s4")).status, 401);
    await database.prepare("UPDATE account SET status='active' WHERE id='approver'").run();

    // With no flagged admin left, the queue says so and nobody decides.
    await database.prepare("UPDATE account SET is_player_approver=0 WHERE id='boss' OR id='approver'").run();
    assert.equal(await (await readQueue(plain)).json().then((body: { approverConfigured: boolean }) => body.approverConfigured), false, "the banner shows");
    assert.equal((await reject("s5", boss)).status, 403);
    const detail = await (await getApproval(new Request(`${ORIGIN}/api/player-approvals/s5`, { headers: { host: "portal.test", cookie: plain } }), deps, "s5")).json() as { approverConfigured: boolean; canDecide: boolean };
    assert.equal(detail.approverConfigured, false);
    assert.equal(detail.canDecide, false);
  } finally { await proxy.dispose(); }
});
