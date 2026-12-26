import assert from "node:assert/strict";
import test from "node:test";
import { PARENT_NOT_CONNECTED, PRIVACY_TICK_REFUSED } from "../src/lib/privacy";
import { createAccountAuth } from "../src/server/account-auth";
import { loginAction } from "../src/server/login-link-route";
import { planReview } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { linkedChildren, resolvePortalContext } from "../src/server/portal-context";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

/*
 * Issue #270, #605: staff invite a parent for any registration with the email they enter, and remove the link; both are logged with the staff member. The link is the one thing that lets a
 * guardian act for a child (`parent_links`, read on every request), so removing it stops the access at the next request. Local D1 and R2, a fixed clock, no network.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-25T10:00:00Z"), AT = new Date(NOW).toISOString();
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };
const child = (state: SeedState) => `seed-pay-${state}`;

async function seeded(states: SeedState[]) {
  const opened = await openPortalDb(), { database, files } = opened;
  await run(database, seedSettingsSql(AT));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30" }));
  await database.prepare("INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES ('admin-1', 'Ada Admin', 'ada@example.test', 1, 'admin', 'active', 0, 0)").run();
  const flow: FlowDeps = { database, files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW, flowEnabled: async () => true };
  return { ...opened, database, flow };
}

test("issue #791: Remove parent before the parent set a password leaves them Invited, their old link cannot set one, and Invite parent sends a new link that asks for the tick", async () => {
  const s = await seeded(["funds_received"]);
  try {
    const id = seedSubmissionId("funds_received"), mails: string[] = [], auth = createAccountAuth(s.database, { APP_URL: ORIGIN });
    const flow: FlowDeps = { ...s.flow, now: Date.now, mailer: async mail => { mails.push(mail.html); } };
    const staff = async (body: Record<string, unknown>) => assert.equal((await quietly(() => loginAction(new Request(`${ORIGIN}/api/approvals/${id}/login`, {
      method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) }), flow, { id: "admin-1", role: "admin", status: "active" }, id))).status, 200);
    const newestLink = () => mails.flatMap(html => /accept-invite\?token=([a-f0-9]{64})/.exec(html)?.[1] ?? []).at(-1)!;
    const setPassword = async (token: string, extra = {}) => {
      const answer = await auth.handler(new Request(`${ORIGIN}/api/auth/reset-password`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ token, newPassword: "a-good-password-1", ...extra }) }));
      return [answer.status, await answer.json()];
    };
    const status = () => s.database.prepare("SELECT status FROM account WHERE email = 'new.parent@example.test'").first<string>("status");
    const invite = { action: "invite_parent", email: "new.parent@example.test", name: "Nia Parent" };
    await staff(invite);
    const old = newestLink();
    await staff({ action: "remove_parent" });
    assert.deepEqual([await setPassword(old), await status()], [[400, PARENT_NOT_CONNECTED], "invited"]);
    await staff(invite);
    const fresh = newestLink();
    assert.notEqual(fresh, old);
    assert.deepEqual([await setPassword(fresh), await status()], [[400, PRIVACY_TICK_REFUSED], "invited"]);
    assert.deepEqual([await setPassword(fresh, { privacyTick: "parent" }), await status()], [[200, { status: true, redirectTo: "/parent" }], "active"]);
    assert.deepEqual((await s.database.prepare("SELECT account_id, respondent FROM account_consents").all()).results, [{ account_id: child("funds_received"), respondent: "guardian" }]);
  } finally { await s.proxy.dispose(); }
});

test("staff invite a parent by email for a registration with no guardian answer, then remove the link; both logged with the admin, never the address", async () => {
  const s = await seeded(["funds_received"]);
  try {
    const id = seedSubmissionId("funds_received"), admin = { id: "admin-1", role: "admin", status: "active" };
    const post = (body: Record<string, unknown>, user: Parameters<typeof loginAction>[2] = admin) => quietly(() => loginAction(new Request(`${ORIGIN}/api/approvals/${id}/login`, {
      method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) }), s.flow, user, id));
    const events = async (kind: string) => (await s.database.prepare("SELECT detail_json, actor_user_id FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(id, kind).all<{ detail_json: string; actor_user_id: string | null }>()).results;
    const before = await planReview(s.database, id, { id: "admin-1", reviewer: false, admin: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.deepEqual([before?.login.parent?.email, before?.login.parent?.canInvite, before?.login.parent?.canRemove], [null, true, false], "no guardian answer: staff can still invite");

    assert.equal((await post({ action: "invite_parent" })).status, 400, "an email is needed without a guardian answer");
    assert.equal((await post({ action: "invite_parent", email: "not-an-email" })).status, 400);
    assert.equal((await post({ action: "invite_parent", email: "new.parent@example.test" }, { id: child("funds_received"), role: "player", status: "active" })).status, 403);

    const invited = await post({ action: "invite_parent", email: " New.Parent@example.test ", name: "Nia Parent" });
    assert.equal(invited.status, 200);
    const parent = await s.database.prepare("SELECT id, role, status, name FROM account WHERE email = 'new.parent@example.test'").first<{ id: string; role: string; status: string; name: string }>();
    assert.deepEqual([parent?.role, parent?.status, parent?.name], ["parent", "invited", "Nia Parent"]);
    assert.deepEqual((await linkedChildren(s.database, parent!.id)).map(row => row.id), [child("funds_received")], "the parent can open their child");
    const linked = await events("parent_linked");
    assert.equal(linked.length, 1);
    assert.equal(linked[0].actor_user_id, "admin-1");
    assert.deepEqual(JSON.parse(linked[0].detail_json), { status: "created", entered: true });
    assert.ok(!linked[0].detail_json.includes("@"), "no address in the evidence");
    const after = await planReview(s.database, id, { id: "admin-1", reviewer: false, admin: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.deepEqual([after?.login.parent?.email, after?.login.parent?.linked, after?.login.parent?.canInvite, after?.login.parent?.canRemove], ["new.parent@example.test", true, false, true]);

    assert.equal((await post({ action: "remove_parent" }, { id: "closer-x", role: "closer", status: "active" })).status, 403, "admins only");
    const removed = await post({ action: "remove_parent" });
    assert.equal(removed.status, 200);
    assert.deepEqual(await linkedChildren(s.database, parent!.id), []);
    assert.equal((await s.database.prepare("SELECT parent_account_id, parent_invite_link FROM payment_plans WHERE submission_id = ?").bind(id).first<{ parent_account_id: string | null; parent_invite_link: string | null }>())?.parent_account_id, null);
    const unlinked = await events("parent_unlinked");
    assert.equal(unlinked.length, 1);
    assert.equal(unlinked[0].actor_user_id, "admin-1");
    assert.ok(!unlinked[0].detail_json.includes("@"));
    assert.ok(await s.database.prepare("SELECT 1 FROM account WHERE id = ?").bind(parent!.id).first(), "the parent account stays");
    assert.equal((await resolvePortalContext(async () => s.database, { id: parent!.id, name: "Nia Parent", email: "new.parent@example.test", role: "parent", status: "active", emailVerified: 1, hubs: [], mustChangePassword: false, isPlayerApprover: false }, child("funds_received"))).kind, "refused", "the parent acts for nobody at the next request");
    assert.equal((await post({ action: "remove_parent" })).status, 409, "nothing left to remove");
    const reset = await planReview(s.database, id, { id: "admin-1", reviewer: false, admin: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.deepEqual([reset?.login.parent?.canInvite, reset?.login.parent?.flag], [true, null]);
  } finally { await s.proxy.dispose(); }
});
