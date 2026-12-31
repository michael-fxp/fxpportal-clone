import assert from "node:assert/strict";
import test from "node:test";
import { POST as resendInvitation } from "../src/app/api/users/[id]/invitation/route";
import { getAuth } from "../src/server/auth";
import { hashPassword } from "../src/server/password";
import { STAFF_RESET_SUBJECT } from "../src/lib/staff-auth-mail";
import { carryOverPasswords, openPortalDb } from "./portal-db";

/*
 * Forgot password for an active account, through the real `getAuth()`: the settings of a deployed Worker (staging), with only Resend's endpoint stubbed. The older tests build
 * `createAccountAuth` with their own mailer, so they passed while the portal gave it none and every active account got "Email delivery is unavailable.".
 */
const APP = "https://portal.test", OLD = "old-test-password-1", NEW = "new-test-password-2";
const CONTEXT = Symbol.for("__cloudflare-context__");
type Sent = { to: string[]; subject: string; text: string };

async function world(resend: () => Response = () => Response.json({ id: "mail" })) {
  const { proxy, database } = await openPortalDb();
  const global = globalThis as unknown as Record<symbol, unknown>, previous = { context: global[CONTEXT], fetch: globalThis.fetch };
  const sent: Sent[] = [], background: Promise<unknown>[] = [];
  global[CONTEXT] = {
    env: { DB: database, APP_ENV: "staging", APP_URL: APP, BETTER_AUTH_SECRET: "forgot-password-test-secret-0123456789abcdef", RESEND_API_KEY: "re_test", RESEND_MAIL_FROM: "FutXPerform <portal@example.test>" },
    cf: {}, ctx: { waitUntil: (work: Promise<unknown>) => { background.push(work); }, passThroughOnException: () => undefined },
  };
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.resend.com/emails", "only Resend is called");
    sent.push(JSON.parse(String(init?.body)) as Sent);
    return resend();
  };
  const add = async (id: string, role: string, status: "active" | "invited" | "disabled", email = `delivered+${id}@resend.dev`) => {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,?,1,?,0,0)")
      .bind(id, id, email, role, status, await hashPassword(OLD)).run();
    if (status === "invited") await database.prepare("INSERT INTO invitations(id,user_id,expires_at) VALUES (?,?,datetime('now','+7 days'))").bind(`invite-${id}`, id).run();
    await carryOverPasswords(database);
  };
  const post = async (path: string, body: unknown) => (await getAuth()).handler(new Request(`${APP}/api/auth/${path}`, {
    method: "POST", headers: { "content-type": "application/json", origin: APP, host: "portal.test" }, body: JSON.stringify(body),
  }));
  return {
    sent, background, add, post, settle: () => Promise.all(background),
    forgot: (id: string) => post("request-password-reset", { email: `delivered+${id}@resend.dev` }),
    signIn: async (id: string, password: string) => (await post("sign-in/email", { email: `delivered+${id}@resend.dev`, password })).status,
    close: async () => { await Promise.all(background); global[CONTEXT] = previous.context; globalThis.fetch = previous.fetch; await proxy.dispose(); },
  };
}

test("Forgot password emails an active player a link that sets a new password", async () => {
  const w = await world();
  try {
    await w.add("pat", "player", "active");
    const answer = await w.forgot("pat");
    assert.equal(answer.status, 200); assert.deepEqual(await answer.json(), { status: true });
    await w.settle();
    assert.deepEqual(w.sent.map(mail => [mail.to, mail.subject]), [[["delivered+pat@resend.dev"], `[staging] ${STAFF_RESET_SUBJECT}`]]);
    const link = new URL(w.sent[0].text.match(/https:\/\/portal\.test\/reset-password\S+/)![0]);
    assert.equal((await w.post("reset-password", { token: link.searchParams.get("token"), newPassword: NEW })).status, 200);
    assert.deepEqual([await w.signIn("pat", OLD), await w.signIn("pat", NEW)], [401, 200]);
  } finally { await w.close(); }
});

test("every role with an active account gets the reset email; an unknown email, a disabled account and an invited staff member get the same answer and no email", async () => {
  const w = await world();
  try {
    const roles = ["admin", "staff", "closer", "parent", "partner"];
    for (const role of roles) await w.add(role, role, "active");
    await w.add("gone", "player", "disabled"); await w.add("sam", "staff", "invited");
    for (const id of [...roles, "nobody", "gone", "sam"]) {
      const answer = await w.forgot(id);
      assert.deepEqual([answer.status, await answer.json()], [200, { status: true }], id);
    }
    await w.settle();
    assert.deepEqual(w.sent.map(mail => [mail.to[0], mail.subject]).sort(), roles.map(role => [`delivered+${role}@resend.dev`, `[staging] ${STAFF_RESET_SUBJECT}`]).sort());
  } finally { await w.close(); }
});

test("Send me a new link emails an active player the same reset link", async () => {
  const w = await world();
  try {
    await w.add("pat", "player", "active");
    assert.equal((await w.post("new-link", { email: "delivered+pat@resend.dev" })).status, 200);
    await w.settle();
    assert.deepEqual(w.sent.map(mail => mail.subject), [`[staging] ${STAFF_RESET_SUBJECT}`]);
    assert.match(w.sent[0].text, /https:\/\/portal\.test\/reset-password\?token=/);
  } finally { await w.close(); }
});

test("staging emails no real address: the answer is the same and nothing reaches Resend", async () => {
  const w = await world();
  try {
    await w.add("real", "player", "active", "real.player@example.test");
    const answer = await w.post("request-password-reset", { email: "real.player@example.test" });
    assert.deepEqual([answer.status, await answer.json()], [200, { status: true }]);
    await w.settle();
    assert.equal(w.sent.length, 0);
  } finally { await w.close(); }
});

test("the answer does not wait for Resend and does not show that it failed", async () => {
  let release = () => {};
  const held = new Promise<void>(done => { release = done; });
  const w = await world(() => new Response("no", { status: 500 }));
  const stubbed = globalThis.fetch;
  globalThis.fetch = async (input, init) => { await held; return stubbed(input, init); };
  try {
    await w.add("pat", "player", "active");
    const answer = await w.forgot("pat");
    assert.equal(answer.status, 200); assert.deepEqual(await answer.json(), { status: true });
    assert.equal(w.sent.length, 0, "answered before Resend did");
    assert.equal(w.background.length, 1, "the Worker is asked to stay alive until the mail is out");
    release(); await w.settle();
    assert.equal(w.sent.length, 1);
  } finally { release(); await w.close(); }
});

test("staff invitation emails stay off (issue #337): the admin's Resend for an invited staff member answers 503 and sends nothing", async () => {
  const w = await world();
  try {
    await w.add("boss", "admin", "active"); await w.add("sam", "staff", "invited");
    const cookie = (await w.post("sign-in/email", { email: "delivered+boss@resend.dev", password: OLD })).headers.get("set-cookie")!.split(";")[0];
    const answer = await resendInvitation(new Request(`${APP}/api/users/sam/invitation`, {
      method: "POST", headers: { "content-type": "application/json", origin: APP, host: "portal.test", cookie }, body: JSON.stringify({ action: "resend" }),
    }), { params: Promise.resolve({ id: "sam" }) });
    assert.equal(answer.status, 503);
    await w.settle();
    assert.equal(w.sent.length, 0);
  } finally { await w.close(); }
});
