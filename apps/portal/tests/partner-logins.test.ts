import assert from "node:assert/strict";
import test from "node:test";
import { createAccountAuth } from "../src/server/account-auth";
import { invitePartnerLogin, listPartners, partnerCountriesRoute, partnerLoginRoute, resendPartnerInvitation, setPartnerCountries, updatePartner, createPartner } from "../src/server/partners";
import type { InviteDeps } from "../src/server/player-invite";
import { actorLabel } from "../src/lib/activity-log";
import { PARTNER_INVITE_SUBJECT } from "../src/lib/partner-portal";
import type { Mail } from "../src/lib/approval-notice";
import { TEST_SECRET, openPortalDb, sessionCookieFor } from "./portal-db";

/*
 * Issue #268, slice A: a partner's login made from /partners (one batch: account and partners.account_id; a failed email leaves no account), its set-password link
 * landing on /partner, the session gate (a partner session is no session for every caller that does not pass allowPartner), archive disabling the login, and the
 * partner's countries. Email goes to an in-memory mailer; nothing reaches the network.
 */
const ORIGIN = "https://portal.test", ADMIN = "admin-1";
const admin = { id: ADMIN, role: "admin", status: "active", mustChangePassword: false };
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };
const refused = async (work: Promise<unknown>) => work.then(() => assert.fail("expected a refusal"), (error: unknown) => (error as { status: number }).status);
const linkIn = (mail: Mail | undefined) => `${mail?.text ?? ""}`.match(/https:\/\/portal\.test\/accept-invite\?token=[A-Za-z0-9_-]+/)?.[0];
const count = async (database: D1Database, sql: string, ...values: unknown[]) => (await database.prepare(`SELECT count(*) n FROM ${sql}`).bind(...values).first<{ n: number }>())?.n ?? 0;

async function world() {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password) VALUES (?,?,?,1,'admin','active',0,0)").bind(ADMIN, "Ada", "ada@example.test").run();
  const invite: InviteDeps = { database, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN };
  const deps = { database, now: () => Date.parse("2026-11-27T10:00:00Z") };
  const partner = await createPartner(deps, ADMIN, { name: "Agency A" });
  const auth = createAccountAuth(database, { APP_URL: ORIGIN, environment: "production", BETTER_AUTH_SECRET: TEST_SECRET });
  const post = (path: string, body: unknown) => auth.handler(new Request(`${ORIGIN}/api/auth/${path}`, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": "1.1.1.1" }, body: JSON.stringify(body) }));
  return { ...opened, sent, invite, deps, partner, auth, post };
}
const request = (path: string, method: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });

test("Invite login makes an invited partner account linked to the partner, emails a 7-day set-password link and audits it; a second invite or a used email is refused", async () => {
  const { proxy, database, sent, invite, deps, partner } = await world();
  try {
    const { accountId, result } = await invitePartnerLogin(deps, invite, ADMIN, partner.id, { name: " Lee Scout ", email: "Lee@Example.test" });
    assert.equal(result, "sent");
    assert.deepEqual(await database.prepare("SELECT name, email, role, status, emailVerified, must_change_password FROM account WHERE id = ?").bind(accountId).first(),
      { name: "Lee Scout", email: "lee@example.test", role: "partner", status: "invited", emailVerified: 0, must_change_password: 0 });
    assert.equal((await database.prepare("SELECT account_id FROM partners WHERE id = ?").bind(partner.id).first<{ account_id: string }>())?.account_id, accountId);
    assert.equal(await count(database, "credential WHERE userId = ?", accountId), 0, "no password is made: the partner sets their own");
    assert.equal(sent.length, 1); assert.equal(sent[0]!.to, "lee@example.test"); assert.equal(sent[0]!.subject, PARTNER_INVITE_SUBJECT);
    assert.ok(linkIn(sent[0]), "the email carries the /accept-invite link");
    assert.match(sent[0]!.text, /expires in 7 days/);
    assert.doesNotMatch(sent[0]!.html + sent[0]!.text, /Player Portal/, "the partner email has its own wording");
    const audit = await database.prepare("SELECT actor_user_id, affected_user_id, metadata_json FROM audit_events WHERE action = 'partner.invited'").all<{ actor_user_id: string; affected_user_id: string; metadata_json: string }>();
    assert.deepEqual(audit.results.map(row => [row.actor_user_id, row.affected_user_id, JSON.parse(row.metadata_json)]), [[ADMIN, accountId, { partnerId: partner.id, partnerName: "Agency A" }]]);
    const [listed] = await listPartners(database);
    assert.deepEqual(listed!.login, { status: "invited", email: "lee@example.test", name: "Lee Scout" });

    assert.equal(await refused(invitePartnerLogin(deps, invite, ADMIN, partner.id, { name: "Other", email: "other@example.test" })), 409, "one login per partner");
    const second = await createPartner(deps, ADMIN, { name: "Agency B" });
    assert.equal(await refused(invitePartnerLogin(deps, invite, ADMIN, second.id, { name: "Ada", email: "ADA@example.test" })), 409, "an email used by any login is refused");
    assert.equal(await refused(invitePartnerLogin(deps, invite, ADMIN, second.id, { name: "", email: "x@example.test" })), 400);
    assert.equal(await refused(invitePartnerLogin(deps, invite, ADMIN, second.id, { name: "X", email: "not-an-email" })), 400);
    await updatePartner(deps, ADMIN, second.id, { archived: true });
    assert.equal(await refused(invitePartnerLogin(deps, invite, ADMIN, second.id, { name: "X", email: "x@example.test" })), 409, "an archived partner gets no login");
    assert.equal(await refused(invitePartnerLogin(deps, invite, ADMIN, "missing", { name: "X", email: "x@example.test" })), 404);
  } finally { await proxy.dispose(); }
});

test("a failed invitation email leaves no account, no link and no audit row, and the partner can be invited again", async () => {
  const { proxy, database, invite, deps, partner } = await world();
  try {
    const failing: InviteDeps = { ...invite, mailer: async () => { throw new Error("down"); } };
    assert.equal(await quietly(() => refused(invitePartnerLogin(deps, failing, ADMIN, partner.id, { name: "Lee", email: "lee@example.test" }))), 502);
    assert.equal(await count(database, "account WHERE email = 'lee@example.test'"), 0);
    assert.equal((await database.prepare("SELECT account_id FROM partners WHERE id = ?").bind(partner.id).first<{ account_id: string | null }>())?.account_id, null);
    assert.equal(await count(database, "invitations"), 0); assert.equal(await count(database, "auth_tokens"), 0);
    assert.equal(await count(database, "audit_events WHERE action = 'partner.invited'"), 0);
    const unconfigured: InviteDeps = { ...invite, mailer: undefined };
    assert.equal(await quietly(() => refused(invitePartnerLogin(deps, unconfigured, ADMIN, partner.id, { name: "Lee", email: "lee@example.test" }))), 503, "no mailer outside a local run");
    assert.equal(await count(database, "account WHERE email = 'lee@example.test'"), 0);
    assert.equal((await invitePartnerLogin(deps, invite, ADMIN, partner.id, { name: "Lee", email: "lee@example.test" })).result, "sent");
  } finally { await proxy.dispose(); }
});

test("the partner sets a password from the link and lands on /partner; the partner session is no session anywhere that does not pass allowPartner", async () => {
  const { proxy, database, sent, invite, deps, partner, auth, post } = await world();
  try {
    const { accountId } = await invitePartnerLogin(deps, invite, ADMIN, partner.id, { name: "Lee", email: "lee@example.test" });
    const token = new URL(linkIn(sent[0])!).searchParams.get("token");
    const set = await post("reset-password", { token, newPassword: "partner-password" });
    assert.equal(set.status, 200);
    assert.equal((await set.json() as { redirectTo?: string }).redirectTo, "/partner");
    assert.match(set.headers.get("set-cookie") ?? "", /session_token=/, "signed in on accepting, as a parent is");
    assert.equal((await database.prepare("SELECT status FROM account WHERE id = ?").bind(accountId).first<{ status: string }>())?.status, "active");

    const headers = new Headers({ cookie: await sessionCookieFor(database, accountId, ORIGIN) });
    assert.equal(await auth.api.getSession({ headers }), null, "staff, player and admin pages and APIs see no session");
    assert.equal(await auth.api.getSession({ headers, allowParent: true }), null, "a route that lets a parent in still refuses a partner");
    assert.equal((await auth.api.getSession({ headers, allowPartner: true }))?.user.role, "partner", "/partner and the (app) layout see the partner");
    // A parent stays refused where only allowPartner is passed.
    await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password) VALUES ('parent-1','Pat','pat@example.test',1,'parent','active',0,0)").run();
    const parentHeaders = new Headers({ cookie: await sessionCookieFor(database, "parent-1", ORIGIN) });
    assert.equal(await auth.api.getSession({ headers: parentHeaders, allowPartner: true }), null);

    // Admin-only routes refuse the partner (no session: 401) and a closer (403).
    const partnerUser = (await auth.api.getSession({ headers }))?.user ?? null;
    assert.equal((await partnerLoginRoute(request(`/api/partners/${partner.id}/login`, "POST", { action: "resend" }), deps, partnerUser, partner.id, async () => invite)).status, 401);
    assert.equal((await partnerCountriesRoute(request(`/api/partners/${partner.id}/countries`, "PUT", { countries: ["ES"] }), deps, { id: "c", role: "closer", status: "active", mustChangePassword: false }, partner.id)).status, 403);
    assert.equal((await partnerCountriesRoute(request(`/api/partners/${partner.id}/countries`, "PUT", { countries: ["ES"] }), deps, { id: accountId, role: "partner", status: "active", mustChangePassword: false }, partner.id)).status, 403, "partner.self opens no admin route");
    assert.equal(await refused(resendPartnerInvitation(database, invite, ADMIN, accountId)), 409, "an active login gets no new invitation");
  } finally { await proxy.dispose(); }
});

test("archiving a partner disables its login, revokes its links and ends its sessions; restoring the partner leaves the login disabled", async () => {
  const { proxy, database, sent, invite, deps, partner, auth } = await world();
  try {
    const { accountId } = await invitePartnerLogin(deps, invite, ADMIN, partner.id, { name: "Lee", email: "lee@example.test" });
    const resent = await partnerLoginRoute(request(`/api/partners/${partner.id}/login`, "POST", { action: "resend" }), deps, admin, partner.id, async () => invite);
    assert.equal(resent.status, 200, await resent.clone().text());
    assert.equal(sent.length, 2, "Resend invite sends a new link");
    assert.equal(await count(database, "invitations WHERE user_id = ? AND revoked_at IS NULL", accountId), 1, "older links are revoked");
    const cookie = await sessionCookieFor(database, accountId, ORIGIN);
    await updatePartner(deps, ADMIN, partner.id, { archived: true });
    assert.equal((await database.prepare("SELECT status FROM account WHERE id = ?").bind(accountId).first<{ status: string }>())?.status, "disabled");
    assert.equal(await count(database, "session WHERE userId = ?", accountId), 0);
    assert.equal(await count(database, "invitations WHERE user_id = ? AND revoked_at IS NULL", accountId), 0);
    assert.equal(await auth.api.getSession({ headers: new Headers({ cookie }), allowPartner: true }), null);
    const archived = await database.prepare("SELECT metadata_json FROM audit_events WHERE action = 'partner.updated'").first<{ metadata_json: string }>();
    assert.deepEqual(JSON.parse(archived!.metadata_json), { partnerId: partner.id, archived: true, loginDisabled: true });
    await updatePartner(deps, ADMIN, partner.id, { archived: false });
    assert.equal((await database.prepare("SELECT status FROM account WHERE id = ?").bind(accountId).first<{ status: string }>())?.status, "disabled", "restore does not enable the login");
  } finally { await proxy.dispose(); }
});

test("countries: the admin sets a partner's countries (codes from the list, upper case), each change audited once; the list shows them", async () => {
  const { proxy, database, deps, partner } = await world();
  try {
    assert.deepEqual(await setPartnerCountries(deps, ADMIN, partner.id, { countries: ["pt", "ES"] }), ["ES", "PT"]);
    assert.deepEqual((await listPartners(database))[0]!.countries, ["ES", "PT"]);
    await setPartnerCountries(deps, ADMIN, partner.id, { countries: ["ES", "PT"] });
    await setPartnerCountries(deps, ADMIN, partner.id, { countries: ["ES", "IT"] });
    const audits = (await database.prepare("SELECT metadata_json FROM audit_events WHERE action = 'partner.countries_set' ORDER BY created_at, rowid").all<{ metadata_json: string }>()).results.map(row => JSON.parse(row.metadata_json));
    assert.deepEqual(audits, [{ partnerId: partner.id, added: ["ES", "PT"], removed: [] }, { partnerId: partner.id, added: ["IT"], removed: ["PT"] }], "no change, no row");
    assert.equal(await refused(setPartnerCountries(deps, ADMIN, partner.id, { countries: ["XX"] })), 400);
    assert.equal(await refused(setPartnerCountries(deps, ADMIN, partner.id, { countries: ["ES", "es"] })), 400);
    assert.equal(await refused(setPartnerCountries(deps, ADMIN, "missing", { countries: [] })), 404);
    const saved = await partnerCountriesRoute(request(`/api/partners/${partner.id}/countries`, "PUT", { countries: [] }), deps, admin, partner.id);
    assert.deepEqual(await saved.json(), { countries: [] });
    assert.equal(await count(database, "partner_countries"), 0);
    await assert.rejects(database.prepare("INSERT INTO partner_countries(partner_id,country,created_at,created_by) VALUES (?, 'es', 't', 'a')").bind(partner.id).run(), "the table keeps codes upper case");
  } finally { await proxy.dispose(); }
});

test("the activity log names a partner's actions 'Partner'", () => {
  assert.equal(actorLabel({ actorId: "p", actorName: "Lee", actorRole: "partner" }), "Partner");
});
