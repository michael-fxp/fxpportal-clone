import assert from "node:assert/strict";
import test from "node:test";
import { POST as accountsRoute } from "../src/app/api/players/import/accounts/route";
import { createAccountAuth } from "../src/server/account-auth";
import type { Mailer } from "../src/server/approval-notice";
import { backfillAccounts, INVITE_BATCH, pendingInvites, sendPendingInvites } from "../src/server/player-accounts";
import { applyImport } from "../src/server/player-import";
import { applyEmailImport } from "../src/server/player-import-email";
import { inviteApprovedPlayer, resendPlayerInvitation } from "../src/server/player-invite";
import type { InviteDeps } from "../src/server/player-invite";
import { validAnswers } from "./onboarding-fixtures";
import { ACTIVE, audits, configFor, cookieFor, count, fakeGhl, ghlFetch, importWorld, ONBOARDING, person, routeRequest, withBindings } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";

/*
 * Plan 0097: the import creates password-less invited player accounts and sends the plan 0067 invite link. Mail goes to a fake mailer; GHL is the fake; nothing leaves the process.
 */
let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

const ADMIN = { id: "admin-1" }, BASE = "https://portal.example", ORIGIN = "https://portal.test";
type Sent = { to: string; subject: string; text: string; html: string };
function fakeMailer(fail = false) { const sent: Sent[] = []; const mailer: Mailer = async mail => { if (fail) throw new Error("down"); sent.push(mail); }; return { sent, mailer }; }
const inviteDeps = (database: D1Database, mailer: Mailer | undefined, environment: InviteDeps["environment"] = "production"): InviteDeps =>
  ({ database, mailer, environment, testRecipients: ["delivered@resend.dev"], baseUrl: BASE });
const quiet = () => { const errors = console.error, log = console.log, lines: string[] = []; console.error = (...a: unknown[]) => { lines.push(a.join(" ")); }; console.log = (...a: unknown[]) => { lines.push(a.join(" ")); }; return { lines, restore: () => { console.error = errors; console.log = log; } }; };
const seed = (state: FakeGhl, database: D1Database, deps: InviteDeps, newRows: { contactId: string; status: "active" | "onboarding" | "paused" | "completed" }[]) =>
  applyImport(configFor(state), database, ADMIN, { seed: true, newRows, refreshIds: [] }, deps);
const tokenOf = (text: string) => new URL(text.match(/https:\/\/portal\.example\/accept-invite\S+/)![0]).searchParams.get("token")!;
const account = (database: D1Database, email: string) => database.prepare("SELECT id,role,status,password_hash,must_change_password,emailVerified FROM account WHERE email=? COLLATE NOCASE").bind(email).first<Record<string, unknown>>();

test("seed creates a password-less invited account and sends one 0067 invite link; the link sets a password and the player reaches /player; a rerun creates and sends nothing", async () => {
  const { proxy, database } = await importWorld(), log = quiet();
  try {
    ghl = fakeGhl([person("c-ann", "Ann", "One", { tags: ACTIVE })]);
    const { sent, mailer } = fakeMailer(), deps = inviteDeps(database, mailer);
    const report = await seed(ghl, database, deps, [{ contactId: "c-ann", status: "active" }]);
    assert.deepEqual([report.accountsCreated, report.invitesSent, report.invitesPending], [1, 1, 0]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "c-ann@example.test");
    assert.doesNotMatch(sent[0].text + sent[0].html, /password(?!\.)\s*:|your password is|Futxperform1234|temporary/i);
    const row = await account(database, "c-ann@example.test");
    assert.deepEqual([row?.role, row?.status, row?.password_hash, row?.must_change_password], ["player", "invited", null, 0]);
    assert.equal(await count(database, `credential WHERE userId='${row!.id}'`), 0, "no credential row");
    assert.equal(await count(database, "player_account_contacts WHERE contact_id='c-ann'"), 1);
    const [audit] = await audits(database, "players.accounts_created");
    assert.deepEqual([audit.metadata.created, audit.metadata.contactIds], [1, ["c-ann"]]);
    assert.ok(!audit.metadata_json.includes("@"), "no email in the audit");
    // A later import of the same rows, and the admin button: nothing new.
    const again = await applyImport(configFor(ghl), database, ADMIN, { seed: false, newRows: [{ contactId: "c-ann", status: "active" }], refreshIds: [] }, deps);
    assert.deepEqual([again.accountsCreated, again.invitesSent], [0, 0]);
    const button = await backfillAccounts(deps, ADMIN, false);
    assert.deepEqual([button.accountsCreated, button.invites?.sent], [0, 0]);
    assert.equal(sent.length, 1);
    // The link works: the player sets a password and lands on /player.
    const auth = createAccountAuth(database, { APP_URL: ORIGIN });
    const ok = await auth.handler(new Request(`${ORIGIN}/api/auth/reset-password`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ token: tokenOf(sent[0].text), newPassword: "a-new-secret-1" }) }));
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { status: true, redirectTo: "/player/home" });
    assert.equal((await account(database, "c-ann@example.test"))?.status, "active");
    const logs = log.lines.join("\n");
    assert.doesNotMatch(logs, /@example\.test|token=|accept-invite/, "no email, token or link in the logs");
    assert.deepEqual(ghl.calls.filter(call => call.method !== "GET" && call.path !== "/contacts/search"), [], "no GHL write");
  } finally { log.restore(); await proxy.dispose(); }
});

test("skip rules: existing account of any role (unchanged, no mail), no/invalid/shared email, paused; each counted by reason", async () => {
  const { proxy, database } = await importWorld(), log = quiet();
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES ('p-old','Old','c-old@example.test','player','disabled',0,'keep-hash',0,0)").run();
    ghl = fakeGhl([
      person("c-staff", "Sam", "Staff", { tags: ACTIVE, email: "STAFF-1@example.test" }), person("c-old", "Old", "Player", { tags: ACTIVE }),
      person("c-none", "No", "Email", { tags: ACTIVE, email: "" }), person("c-bad", "Bad", "Email", { tags: ACTIVE, email: "not-an-email" }),
      person("c-kid1", "Kid", "One", { tags: ACTIVE, email: "parent@example.test" }), person("c-kid2", "Kid", "Two", { tags: ACTIVE, email: "parent@example.test" }),
      person("c-pause", "Pat", "Paused", { tags: ACTIVE }), person("c-ok", "Ok", "Fine", { tags: ONBOARDING }),
    ]);
    const { sent, mailer } = fakeMailer();
    const report = await seed(ghl, database, inviteDeps(database, mailer), ["c-staff", "c-old", "c-none", "c-bad", "c-kid1", "c-kid2", "c-ok"].map(contactId => ({ contactId, status: "active" as const }) as { contactId: string; status: "active" | "paused" }).concat([{ contactId: "c-pause", status: "paused" }]));
    assert.equal(report.accountsCreated, 1);
    assert.deepEqual(report.accountsSkipped, { no_email: 1, invalid_email: 1, shared_email: 2, has_account: 2, status: 1, guard: 0 });
    assert.deepEqual(sent.map(mail => mail.to), ["c-ok@example.test"]);
    const old = await account(database, "c-old@example.test"), staff = await account(database, "staff-1@example.test");
    assert.deepEqual([old?.status, old?.password_hash, staff?.role, staff?.status], ["disabled", "keep-hash", "staff", "active"], "existing accounts untouched");
    assert.equal(await count(database, "account WHERE role='player'"), 2);
  } finally { log.restore(); await proxy.dispose(); }
});

test("staging: only mail-guard-allowed emails get an account; others are skipped as guard", async () => {
  const { proxy, database } = await importWorld(), log = quiet();
  try {
    ghl = fakeGhl([person("c-real", "Real", "Person", { tags: ACTIVE, email: "real@gmail.com" }), person("c-test", "Test", "Inbox", { tags: ACTIVE, email: "delivered+kid@resend.dev" })]);
    const { sent, mailer } = fakeMailer();
    const report = await seed(ghl, database, inviteDeps(database, mailer, "staging"), [{ contactId: "c-real", status: "active" }, { contactId: "c-test", status: "active" }]);
    assert.deepEqual([report.accountsCreated, report.accountsSkipped?.guard, report.invitesSent], [1, 1, 1]);
    assert.equal(await account(database, "real@gmail.com"), null);
    assert.deepEqual(sent.map(mail => mail.to), ["delivered+kid@resend.dev"]);
  } finally { log.restore(); await proxy.dispose(); }
});

test("import by email of a new contact creates one account and sends one invite; a refresh creates none", async () => {
  const { proxy, database } = await importWorld(), log = quiet();
  try {
    ghl = fakeGhl([person("c-seed", "Seed", "Row", { tags: ACTIVE }), person("c-kid", "Kid", "Player")]);
    const { sent, mailer } = fakeMailer(), deps = inviteDeps(database, mailer);
    await seed(ghl, database, deps, [{ contactId: "c-seed", status: "active" }]);
    const added = await applyEmailImport(configFor(ghl), database, ADMIN, { contactId: "c-kid", status: "onboarding" }, deps);
    assert.deepEqual([added.outcome, added.accountsCreated, added.invitesSent], ["added", 1, 1]);
    const refreshed = await applyEmailImport(configFor(ghl), database, ADMIN, { contactId: "c-kid" }, deps);
    assert.deepEqual([refreshed.outcome, refreshed.accountsCreated], ["refreshed", undefined]);
    assert.equal(sent.length, 2);
  } finally { log.restore(); await proxy.dispose(); }
});

test("more than 25 pending: one press sends 25 and reports the rest; the next sends the rest; a failed send is not picked again; nobody gets two invitations", async () => {
  const { proxy, database } = await importWorld(), log = quiet();
  try {
    const people = Array.from({ length: 30 }, (_, i) => person(`c-${String(i).padStart(2, "0")}`, `P${i}`, "Bulk", { tags: ACTIVE }));
    ghl = fakeGhl(people);
    const down = fakeMailer(true);
    // The seed with a mail service that is down: 25 tried and failed, 5 never tried.
    const report = await seed(ghl, database, inviteDeps(database, down.mailer), people.map(p => ({ contactId: p.id, status: "active" as const })));
    assert.deepEqual([report.accountsCreated, report.invitesSent, report.invitesPending], [30, 0, 5]);
    const { sent, mailer } = fakeMailer(), deps = inviteDeps(database, mailer);
    const press = await backfillAccounts(deps, ADMIN, false);
    assert.deepEqual([press.accountsCreated, press.invites?.sent, press.invites?.remaining], [0, 5, 0], "the failed ones are not re-picked (Resend invite in Users)");
    assert.equal(await count(database, "invitations"), 30);
    // A fresh batch of 30 accounts with a working mailer: 25, then 5.
    await database.prepare("DELETE FROM invitations").run();
    await database.prepare("DELETE FROM auth_tokens").run();
    sent.length = 0;
    const first = await sendPendingInvites(deps);
    assert.deepEqual([first.sent, first.remaining], [INVITE_BATCH, 5]);
    const second = await sendPendingInvites(deps);
    assert.deepEqual([second.sent, second.remaining], [5, 0]);
    assert.equal(new Set(sent.map(mail => mail.to)).size, 30, "each account once");
    assert.equal((await sendPendingInvites(deps)).sent, 0);
  } finally { log.restore(); await proxy.dispose(); }
});

test("the admin button: dry run counts and writes nothing; only an admin may call it (403 for staff)", async () => {
  const { proxy, database, files } = await importWorld(), log = quiet();
  try {
    ghl = fakeGhl([person("c-a", "A", "One", { tags: ACTIVE }), person("c-b", "B", "Two", { tags: ACTIVE })]);
    // Imported before plan 0097: no accounts yet.
    await applyImport(configFor(ghl), database, ADMIN, { seed: true, newRows: [{ contactId: "c-a", status: "active" }, { contactId: "c-b", status: "active" }], refreshIds: [] });
    assert.equal(await count(database, "account WHERE role='player'"), 0);
    const dry = await backfillAccounts(inviteDeps(database, undefined), ADMIN, true);
    assert.deepEqual([dry.dryRun, dry.accountsCreated, dry.pendingBefore, dry.invites], [true, 2, 0, null]);
    assert.equal(await count(database, "account WHERE role='player'"), 0, "the dry run writes nothing");
    const staff = await withBindings(database, files, async () => accountsRoute(routeRequest("/api/players/import/accounts", { dryRun: true }, await cookieFor(database, "staff-1"))));
    assert.equal(staff.status, 403);
    const anon = await withBindings(database, files, async () => accountsRoute(routeRequest("/api/players/import/accounts", { dryRun: true })));
    assert.equal(anon.status, 401);
    const admin = await withBindings(database, files, async () => accountsRoute(routeRequest("/api/players/import/accounts", { dryRun: true }, await cookieFor(database, "admin-1"))));
    assert.equal(admin.status, 200);
    assert.equal(((await admin.json()) as { accountsCreated: number }).accountsCreated, 2);
    assert.equal(await count(database, "account WHERE role='player'"), 0);
  } finally { log.restore(); await proxy.dispose(); }
});

test("a later 0067 approval of an imported player sends no second invite; an expired link is replaced through Resend invite", async () => {
  const { proxy, database } = await importWorld(), log = quiet();
  try {
    ghl = fakeGhl([person("c-ann", "Ann", "One", { tags: ACTIVE }), person("c-bo", "Bo", "Two", { tags: ACTIVE })]);
    const at = "2026-10-20T09:00:00.000Z";
    const submit = (id: string, email: string, contact: string | null) => database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,version) VALUES (?,?,?,?,?,?,?,'[]','approved',1)")
      .bind(id, at, at, at, email, contact, JSON.stringify(validAnswers({ firstName: "Ann", lastName: "One", playerEmail: email }))).run();
    await submit("s-ann", "c-ann@example.test", "c-ann");
    await submit("s-bo", "c-bo@example.test", "c-other");
    const { sent, mailer } = fakeMailer(), deps = inviteDeps(database, mailer);
    await seed(ghl, database, deps, [{ contactId: "c-ann", status: "active" }, { contactId: "c-bo", status: "active" }]);
    assert.equal(sent.length, 2);
    const answers = validAnswers({ firstName: "Ann", lastName: "One", playerEmail: "c-ann@example.test" });
    await inviteApprovedPlayer(deps, { id: "s-ann", email: "c-ann@example.test", answers });
    await inviteApprovedPlayer(deps, { id: "s-bo", email: "c-bo@example.test", answers: { ...answers, playerEmail: "c-bo@example.test" } });
    assert.equal(sent.length, 2, "linked submission: handled; unlinked one: the open invitation is enough");
    // The link expires (24 h, 0067): Resend invite in Users sends a new one.
    await database.prepare("UPDATE invitations SET expires_at=datetime('now','-1 hour')").run();
    const id = (await account(database, "c-bo@example.test"))!.id as string;
    assert.equal(await resendPlayerInvitation(deps, id), "sent");
    assert.equal(sent.length, 3);
    assert.equal(await pendingInvites(database), 0);
  } finally { log.restore(); await proxy.dispose(); }
});
