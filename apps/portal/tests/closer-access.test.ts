import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_STAFF_HUB_KEYS } from "../src/lib/hubs";
import { createAccountAuth } from "../src/server/account-auth";
import { hashPassword } from "../src/server/password";
import { generatePassword } from "../src/lib/generated-password";
import { GET as listPlayers } from "../src/app/api/players/route";
import { GET as playerFacets } from "../src/app/api/players/facets/route";
import { POST as runWorkflow } from "../src/app/api/players/[id]/workflow/route";
import { GET as listUsers, POST as inviteUser } from "../src/app/api/users/route";
import { GET as readUser, PATCH as patchUser } from "../src/app/api/users/[id]/route";
import { PUT as setApprover } from "../src/app/api/users/[id]/player-approver/route";
import { POST as resetPassword } from "../src/app/api/users/[id]/reset-password/route";
import { DELETE as revokeSessions } from "../src/app/api/users/[id]/sessions/route";
import { GET as approvalQueue } from "../src/app/api/approvals/route";
import { GET as approvalDetail } from "../src/app/api/approvals/[id]/route";
import { GET as approvalReceipt } from "../src/app/api/approvals/[id]/receipt/route";
import { POST as approvalDecision } from "../src/app/api/approvals/[id]/decision/route";
import { POST as submitOnboarding } from "../src/app/api/onboarding/route";
import { GET as signInHistory } from "../src/app/api/sign-in-sessions/route";
import { GET as cvFile, POST as cvUpload } from "../src/app/api/cv-review/[id]/file/route";
import { POST as cvStatus } from "../src/app/api/cv-review/[id]/status/route";
import { openPortalDb, carryOverPasswords } from "./portal-db";
import { validAnswers } from "./onboarding-fixtures";

/** The password the admin's browser sends with an invite or a reset (issue #900). */
const GENERATED_PASSWORD = generatePassword();

/*
 * Route-level checks for the closer role (plan 0026). Each test calls the Next route handler itself, with the Worker's bindings
 * supplied the way opennextjs provides them, and a real session cookie from the same local D1. No GHL call is made.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", PASSWORD = "closer-test-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");

async function withBindings<T>(env: { DB: D1Database; PORTAL_FILES: R2Bucket }, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>;
  const previous = global[CONTEXT];
  global[CONTEXT] = { env, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}

/** An active account of the given role with a real sign-in; returns its session cookie. */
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

/** A request to the portal as the browser sends it: same host and origin, optional JSON body and session cookie. */
function request(path: string, { method = "GET", body, cookie = "" }: { method?: string; body?: unknown; cookie?: string } = {}) {
  const headers: Record<string, string> = { host: "portal.test", origin: ORIGIN };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });

/** Every admin-only route, called with the given cookie. Each call makes no outbound request when refused. */
function adminRoutes(cookie: string): Record<string, () => Promise<Response>> {
  return {
    "players list": () => listPlayers(request("/api/players", { cookie })),
    "player suggestions": () => playerFacets(request("/api/players/facets", { cookie })),
    "player workflow": () => runWorkflow(request("/api/players/c1/workflow", { method: "POST", cookie, body: { action: "complete" } }), params("c1")),
    "users list": () => listUsers(request("/api/users", { cookie })),
    "invite a user": () => inviteUser(request("/api/users", { method: "POST", cookie, body: { email: "new@example.test", name: "New", role: "closer", password: GENERATED_PASSWORD } })),
    "read a user": () => readUser(request("/api/users/staff-a", { cookie }), params("staff-a")),
    "change a user": () => patchUser(request("/api/users/staff-a", { method: "PATCH", cookie, body: { role: "closer" } }), params("staff-a")),
    "set the approver flag": () => setApprover(request("/api/users/staff-a/player-approver", { method: "PUT", cookie, body: { enabled: true } }), params("staff-a")),
    "reset a password": () => resetPassword(request("/api/users/staff-a/reset-password", { method: "POST", cookie, body: { password: GENERATED_PASSWORD } }), params("staff-a")),
    "revoke sessions": () => revokeSessions(request("/api/users/staff-a/sessions", { method: "DELETE", cookie }), params("staff-a")),
    "CV Review move": () => cvStatus(request("/api/cv-review/c1/status", { method: "POST", cookie, body: { to: "approved" } }), params("c1")),
    "CV Review upload": () => cvUpload(request("/api/cv-review/c1/file", { method: "POST", cookie, body: {} }), params("c1")),
    "CV Review file": () => cvFile(request("/api/cv-review/c1/file", { cookie }), params("c1")),
  };
}

/** The Approvals routes. A closer may read their own (plan 0053) but never decide; staff and signed-out callers are refused everywhere. */
function approvalRoutes(cookie: string): Record<string, () => Promise<Response>> {
  return {
    "approval queue": () => approvalQueue(request("/api/approvals", { cookie })),
    "approval detail": () => approvalDetail(request("/api/approvals/s1", { cookie }), params("s1")),
    "approval receipt": () => approvalReceipt(request("/api/approvals/s1/receipt", { cookie }), params("s1")),
    "approval decision": () => approvalDecision(request("/api/approvals/s1/decision", { method: "POST", cookie, body: { decision: "reject", reason: "no", version: 1 } }), params("s1")),
  };
}

test("a closer gets 403 from every Players and Users route, as staff do, and from the Approvals decision; signed-out callers are refused too", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('staff-a','Sam','staff-a@example.test','staff','active',1,0)").run();
      const closer = await signedIn(database, "closer-a", "closer"), staff = await signedIn(database, "staff-b", "staff");
      for (const [name, call] of Object.entries(adminRoutes(closer))) assert.equal((await call()).status, 403, `closer: ${name}`);
      for (const [name, call] of Object.entries({ ...adminRoutes(staff), ...approvalRoutes(staff) })) assert.equal((await call()).status, 403, `staff: ${name}`);
      for (const [name, call] of Object.entries({ ...adminRoutes(""), ...approvalRoutes("") })) assert.ok([401, 403].includes((await call()).status), `signed out: ${name}`);
      assert.equal((await approvalRoutes(closer)["approval decision"]()).status, 403, "a closer cannot decide");
      assert.equal((await database.prepare("SELECT count(*) n FROM account WHERE email='new@example.test'").first<{ n: number }>())?.n, 0, "a refused invite creates nothing");
      assert.equal((await database.prepare("SELECT role FROM account WHERE id='staff-a'").first<{ role: string }>())?.role, "staff", "a refused role change changes nothing");
      assert.equal((await database.prepare("SELECT is_player_approver n FROM account WHERE id='staff-a'").first<{ n: number }>())?.n, 0, "a refused approver change changes nothing");
    });
  } finally { await proxy.dispose(); }
});

test("a closer reads their own Approvals through the real routes (plan 0053): the queue and their own submission open, another closer's is a 404, and a closer on the default password is refused", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const closer = await signedIn(database, "closer-a", "closer"), other = await signedIn(database, "closer-b", "closer");
      const answers = (email: string) => JSON.stringify(validAnswers({ playerEmail: email }));
      for (const [id, by, email] of [["mine", "closer-a", "mine@example.com"], ["theirs", "closer-b", "theirs@example.com"]]) {
        await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,version,submitted_by_user_id,submitted_by_email) VALUES (?,?,?,?,?,?,'[]','pending_review',1,?,?)")
          .bind(id, "2026-10-20T09:00:00.000Z", "2026-10-20T09:00:00.000Z", "2026-10-20T09:00:00.000Z", email, answers(email), by, `${by}@example.test`).run();
      }
      const queue = await approvalQueue(request("/api/approvals", { cookie: closer }));
      assert.equal(queue.status, 200);
      const body = await queue.json() as { rows: { id: string }[]; counts: Record<string, number>; approvers?: unknown };
      assert.deepEqual([body.rows.map(row => row.id), body.counts.pending_review, "approvers" in body], [["mine"], 1, false]);
      assert.equal((await approvalDetail(request("/api/approvals/mine", { cookie: closer }), params("mine"))).status, 200);
      assert.equal((await approvalDetail(request("/api/approvals/theirs", { cookie: closer }), params("theirs"))).status, 404);
      assert.equal((await approvalReceipt(request("/api/approvals/theirs/receipt", { cookie: closer }), params("theirs"))).status, 404);
      assert.equal((await approvalDetail(request("/api/approvals/theirs", { cookie: other }), params("theirs"))).status, 200, "and it is open to its own closer");
      const decision = await approvalDecision(request("/api/approvals/mine/decision", { method: "POST", cookie: closer, body: { decision: "approve", version: 1, paymentCheck: true } }), params("mine"));
      assert.equal(decision.status, 403);
      assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id='mine'").first<{ status: string }>())?.status, "pending_review");
      await database.prepare("UPDATE account SET must_change_password=1 WHERE id='closer-a'").run();
      assert.equal((await approvalQueue(request("/api/approvals", { cookie: closer }))).status, 401, "a closer on the default password is refused (no session while the password must change)");
    });
  } finally { await proxy.dispose(); }
});

test("a closer submits onboarding through the real route and is recorded as the submitter; staff and a closer who must change the default password are refused", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const closer = await signedIn(database, "closer-a", "closer"), staff = await signedIn(database, "staff-b", "staff");
      const form = new FormData();
      form.set("answers", JSON.stringify(validAnswers()));
      const encoded = new Response(form), bytes = new Uint8Array(await encoded.arrayBuffer());
      const submit = (cookie: string) => new Request(`${ORIGIN}/api/onboarding`, {
        method: "POST", body: bytes, headers: { host: "portal.test", origin: ORIGIN, cookie, "content-type": encoded.headers.get("content-type")!, "content-length": String(bytes.byteLength) },
      });
      assert.equal((await submitOnboarding(submit(staff))).status, 403, "staff are refused");
      const accepted = await submitOnboarding(submit(closer));
      assert.equal(accepted.status, 200, "a closer can submit");
      assert.deepEqual(await database.prepare("SELECT status,submitted_by_user_id,submitted_by_email FROM onboarding_submissions").first(), { status: "awaiting_payment", submitted_by_user_id: "closer-a", submitted_by_email: "closer-a@example.test" });
      await database.prepare("UPDATE account SET must_change_password=1 WHERE id='closer-a'").run();
      assert.equal((await submitOnboarding(submit(closer))).status, 401, "a closer who has not changed the default password is refused (no session while the password must change)");
      assert.equal((await database.prepare("SELECT count(*) n FROM onboarding_submissions").first<{ n: number }>())?.n, 1, "only the accepted submission is stored");
    });
  } finally { await proxy.dispose(); }
});

test("a closer can open Settings: sign-in history loads and the password can be changed", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const cookie = await signedIn(database, "closer-a", "closer");
      assert.equal((await signInHistory(request("/api/sign-in-sessions?range=30d", { cookie }))).status, 200, "sign-in history");
      const change = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/settings/change-password`, {
        method: "POST", headers: { "content-type": "application/json", origin: LOCAL, cookie }, body: JSON.stringify({ newPassword: "Closer-settings-2", confirmPassword: "Closer-settings-2" }),
      }));
      assert.equal(change.status, 200, "Settings password change");
    });
  } finally { await proxy.dispose(); }
});

test("an admin invites a closer; the closer signs in on the default password, sets their own, and a role change signs them out", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const admin = await signedIn(database, "admin-a", "admin");
      const auth = createAccountAuth(database, { APP_URL: LOCAL });
      const invited = await inviteUser(request("/api/users", { method: "POST", cookie: admin, body: { email: "cy@example.test", name: "Cy Closer", role: "closer", hubs: ["recruitment"], password: GENERATED_PASSWORD } }));
      assert.equal(invited.status, 201, "the invite is accepted and any hub list is ignored for a closer");
      const id = (await invited.json() as { id: string }).id;
      assert.equal((await database.prepare("SELECT count(*) n FROM user_hub_access WHERE user_id=?").bind(id).first<{ n: number }>())?.n, 0, "a closer has the Closers hub from the role, with no stored rows");

      const first = await auth.handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: "cy@example.test", password: GENERATED_PASSWORD }) }));
      assert.equal(first.status, 200, "the password sent with the invite signs the closer in");
      const invitedCookie = first.headers.get("set-cookie")!.split(";")[0];
      assert.equal(await auth.api.getSession({ headers: new Headers({ cookie: invitedCookie }) }), null, "no staff session until the password changes");
      const pending = await auth.api.getSession({ headers: new Headers({ cookie: invitedCookie }), allowPasswordChange: true });
      assert.deepEqual([pending?.user.role, pending?.user.hubs, pending?.user.mustChangePassword], ["closer", ["closers"], true]);
      const changed = await auth.handler(new Request(`${LOCAL}/api/auth/change-password`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL, cookie: invitedCookie }, body: JSON.stringify({ newPassword: "Cy-closer-pass-1" }) }));
      assert.equal(changed.status, 200, "the first change needs no current password");
      const closerCookie = (await auth.handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: "cy@example.test", password: "Cy-closer-pass-1" }) }))).headers.get("set-cookie")!.split(";")[0];
      assert.equal((await listPlayers(request("/api/players", { cookie: closerCookie }))).status, 403, "still no Players");

      const toStaff = await patchUser(request(`/api/users/${id}`, { method: "PATCH", cookie: admin, body: { role: "staff" } }), params(id));
      assert.equal(toStaff.status, 200, "an admin changes the role");
      assert.equal(await auth.api.getSession({ headers: new Headers({ cookie: closerCookie }) }), null, "the role change signs the closer out");
      assert.equal((await database.prepare("SELECT count(*) n FROM user_hub_access WHERE user_id=?").bind(id).first<{ n: number }>())?.n, DEFAULT_STAFF_HUB_KEYS.length, "a staff member gets the default hubs");
      const back = await patchUser(request(`/api/users/${id}`, { method: "PATCH", cookie: admin, body: { role: "closer" } }), params(id));
      assert.equal(back.status, 200);
      const again = await auth.handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: "cy@example.test", password: "Cy-closer-pass-1" }) }));
      const reCookie = again.headers.get("set-cookie")!.split(";")[0];
      assert.deepEqual((await auth.api.getSession({ headers: new Headers({ cookie: reCookie }) }))?.user.hubs, ["closers"], "back to a closer, with the Closers hub from the role");
      assert.equal((await database.prepare("SELECT count(*) n FROM audit_events WHERE affected_user_id=? AND action='user.updated'").bind(id).first<{ n: number }>())?.n, 2, "each role change is audited");
      const detail = await readUser(request(`/api/users/${id}`, { cookie: admin }), params(id));
      assert.equal((await detail.json() as { role: string }).role, "closer");
    });
  } finally { await proxy.dispose(); }
});
