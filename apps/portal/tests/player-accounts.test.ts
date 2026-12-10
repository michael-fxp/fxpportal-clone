import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { POST as accountsRoute } from "../src/app/api/players/import/accounts/route";
import { GET as invitesCountRoute, POST as invitesRoute } from "../src/app/api/players/import/invites/route";
import { accountsText, backfillText, inviteText } from "../src/components/player-import-page";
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
 * Plan 0097, issue #486: the import creates password-less invited player accounts and sends no email; only Send invites emails the plan 0067 invite link. The import is
 * handed a deps object that holds a working fake mailer, to prove it never uses it. Mail goes to a fake mailer; GHL is the fake; nothing leaves the process.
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

test("seed creates a password-less invited account and sends no email; Send invites sends one 0067 link that sets a password; a rerun creates and sends nothing", async () => {
  const { proxy, database } = await importWorld(), log = quiet();
  try {
    ghl = fakeGhl([person("c-ann", "Ann", "One", { tags: ACTIVE })]);
    const { sent, mailer } = fakeMailer(), deps = inviteDeps(database, mailer);
    const report = await seed(ghl, database, deps, [{ contactId: "c-ann", status: "active" }]);
    assert.equal(report.accountsCreated, 1);
    assert.ok(!("invitesSent" in report) && !("invitesPending" in report), "the import report has no invite counts");
    assert.equal(sent.length, 0, "the import sends no email");
    assert.equal(await count(database, "invitations"), 0, "the import writes no invitation");
    assert.equal(await pendingInvites(database), 1);
    const invites = await sendPendingInvites(deps);
    assert.deepEqual([invites.sent, invites.failed, invites.remaining], [1, 0, 0]);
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
    assert.equal(again.accountsCreated, 0);
    const button = await backfillAccounts(deps, ADMIN, false);
    assert.deepEqual([button.accountsCreated, button.pending], [0, 0]);
    assert.equal((await sendPendingInvites(deps)).sent, 0, "never a second invitation");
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

test("skip rules: existing account of any role (unchanged), no/invalid/shared email, each counted by reason; Paused gets an account; no mail", async () => {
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
    assert.equal(report.accountsCreated, 2);
    assert.deepEqual(report.accountsSkipped, { no_email: 1, invalid_email: 1, shared_email: 2, has_account: 2, guard: 0 });
    assert.deepEqual(sent, []);
    assert.ok(await account(database, "c-pause@example.test"), "the Paused player has an account");
    const old = await account(database, "c-old@example.test"), staff = await account(database, "staff-1@example.test");
    assert.deepEqual([old?.status, old?.password_hash, staff?.role, staff?.status], ["disabled", "keep-hash", "staff", "active"], "existing accounts untouched");
    assert.equal(await count(database, "account WHERE role='player'"), 3);
  } finally { log.restore(); await proxy.dispose(); }
});

test("staging: only mail-guard-allowed emails get an account; others are skipped as guard", async () => {
  const { proxy, database } = await importWorld(), log = quiet();
  try {
    ghl = fakeGhl([person("c-real", "Real", "Person", { tags: ACTIVE, email: "real@gmail.com" }), person("c-test", "Test", "Inbox", { tags: ACTIVE, email: "delivered+kid@resend.dev" })]);
    const { sent, mailer } = fakeMailer();
    const report = await seed(ghl, database, inviteDeps(database, mailer, "staging"), [{ contactId: "c-real", status: "active" }, { contactId: "c-test", status: "active" }]);
    assert.deepEqual([report.accountsCreated, report.accountsSkipped?.guard], [1, 1]);
    assert.equal(await account(database, "real@gmail.com"), null);
    assert.deepEqual(sent, [], "the import sends no email");
    await sendPendingInvites(inviteDeps(database, mailer, "staging"));
    assert.deepEqual(sent.map(mail => mail.to), ["delivered+kid@resend.dev"]);
  } finally { log.restore(); await proxy.dispose(); }
});

test("import by email of a new contact creates one account and sends no email; a refresh creates none", async () => {
  const { proxy, database } = await importWorld(), log = quiet();
  try {
    ghl = fakeGhl([person("c-seed", "Seed", "Row", { tags: ACTIVE }), person("c-kid", "Kid", "Player")]);
    const { sent, mailer } = fakeMailer(), deps = inviteDeps(database, mailer);
    await seed(ghl, database, deps, [{ contactId: "c-seed", status: "active" }]);
    const added = await applyEmailImport(configFor(ghl), database, ADMIN, { contactId: "c-kid", status: "onboarding" }, deps);
    assert.deepEqual([added.outcome, added.accountsCreated], ["added", 1]);
    const refreshed = await applyEmailImport(configFor(ghl), database, ADMIN, { contactId: "c-kid" }, deps);
    assert.deepEqual([refreshed.outcome, refreshed.accountsCreated], ["refreshed", undefined]);
    assert.equal(sent.length, 0, "the email import sends no email");
    assert.equal(await count(database, "invitations"), 0);
    assert.equal(await pendingInvites(database), 2);
  } finally { log.restore(); await proxy.dispose(); }
});

test("Send invites with more than 25 pending: one press sends 25 and reports the rest; the next sends the rest; a failed send is not picked again; nobody gets two invitations", async () => {
  const { proxy, database } = await importWorld(), log = quiet();
  try {
    const people = Array.from({ length: 30 }, (_, i) => person(`c-${String(i).padStart(2, "0")}`, `P${i}`, "Bulk", { tags: ACTIVE }));
    ghl = fakeGhl(people);
    const { sent, mailer } = fakeMailer(), deps = inviteDeps(database, mailer);
    const report = await seed(ghl, database, deps, people.map(p => ({ contactId: p.id, status: "active" as const })));
    assert.equal(report.accountsCreated, 30);
    assert.equal(sent.length, 0, "the import of 30 sends nothing");
    assert.equal(await pendingInvites(database), 30);
    // Send invites with a mail service that is down: 25 tried and failed, 5 never tried.
    const down = await sendPendingInvites(inviteDeps(database, fakeMailer(true).mailer));
    assert.deepEqual([down.sent, down.failed, down.remaining], [0, INVITE_BATCH, 5]);
    const press = await sendPendingInvites(deps);
    assert.deepEqual([press.sent, press.remaining], [5, 0], "the failed ones are not re-picked (Resend invite in Users)");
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

test("Check counts writes nothing; Create accounts creates and sends nothing, twice is a no-op; only an admin may call Create accounts or Send invites (403 for staff)", async () => {
  const { proxy, database, files } = await importWorld(), log = quiet();
  try {
    ghl = fakeGhl([person("c-a", "A", "One", { tags: ACTIVE }), person("c-b", "B", "Two", { tags: ACTIVE })]);
    // Imported before plan 0097: no accounts yet.
    await applyImport(configFor(ghl), database, ADMIN, { seed: true, newRows: [{ contactId: "c-a", status: "active" }, { contactId: "c-b", status: "active" }], refreshIds: [] });
    assert.equal(await count(database, "account WHERE role='player'"), 0);
    const dry = await backfillAccounts(inviteDeps(database, undefined), ADMIN, true);
    assert.deepEqual([dry.dryRun, dry.accountsCreated, dry.pending], [true, 2, 0]);
    assert.equal(await count(database, "account WHERE role='player'"), 0, "the dry run writes nothing");
    const staff = await withBindings(database, files, async () => accountsRoute(routeRequest("/api/players/import/accounts", { dryRun: true }, await cookieFor(database, "staff-1"))));
    assert.equal(staff.status, 403);
    const anon = await withBindings(database, files, async () => accountsRoute(routeRequest("/api/players/import/accounts", { dryRun: true })));
    assert.equal(anon.status, 401);
    const admin = await withBindings(database, files, async () => accountsRoute(routeRequest("/api/players/import/accounts", { dryRun: true }, await cookieFor(database, "admin-1"))));
    assert.equal(admin.status, 200);
    assert.equal(((await admin.json()) as { accountsCreated: number }).accountsCreated, 2);
    assert.equal(await count(database, "account WHERE role='player'"), 0);
    // Create accounts through the route: two accounts, no invitation, no email; a second press creates nothing.
    const created = await withBindings(database, files, async () => accountsRoute(routeRequest("/api/players/import/accounts", { dryRun: false }, await cookieFor(database, "admin-1"))));
    assert.deepEqual(await created.json(), { dryRun: false, accountsCreated: 2, accountsSkipped: { no_email: 0, invalid_email: 0, shared_email: 0, has_account: 0, guard: 0 }, pending: 2 });
    assert.equal(await count(database, "invitations"), 0, "Create accounts sends nothing");
    const twice = await withBindings(database, files, async () => accountsRoute(routeRequest("/api/players/import/accounts", { dryRun: false }, await cookieFor(database, "admin-1"))));
    assert.equal(((await twice.json()) as { accountsCreated: number }).accountsCreated, 0);
    assert.equal(await count(database, "account WHERE role='player'"), 2);
    // Send invites: admins only.
    const staffCookie = await cookieFor(database, "staff-1");
    assert.equal((await withBindings(database, files, async () => invitesRoute(routeRequest("/api/players/import/invites", {}, staffCookie)))).status, 403);
    assert.equal((await withBindings(database, files, async () => invitesCountRoute(routeRequest("/api/players/import/invites", undefined, staffCookie, "GET")))).status, 403);
    assert.equal((await withBindings(database, files, async () => invitesRoute(routeRequest("/api/players/import/invites", {})))).status, 401);
    const counted = await withBindings(database, files, async () => invitesCountRoute(routeRequest("/api/players/import/invites", undefined, await cookieFor(database, "admin-1"), "GET")));
    assert.deepEqual([counted.status, await counted.json()], [200, { pending: 2 }]);
    assert.equal(await count(database, "invitations"), 0, "a refused Send invites wrote nothing");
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
    assert.equal(sent.length, 0);
    await sendPendingInvites(deps);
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

test("Active, Onboarding, Completed and Paused contacts with unique valid emails all get an account; the import sends nothing", async () => {
  const { proxy, database } = await importWorld(), log = quiet();
  try {
    const statuses = ["active", "onboarding", "completed", "paused"] as const;
    ghl = fakeGhl(statuses.map(status => person(`c-${status}`, status, "Player", { tags: ACTIVE })));
    const { sent, mailer } = fakeMailer();
    const report = await seed(ghl, database, inviteDeps(database, mailer), statuses.map(status => ({ contactId: `c-${status}`, status })));
    assert.equal(report.accountsCreated, 4);
    for (const status of statuses) assert.equal((await account(database, `c-${status}@example.test`))?.status, "invited", status);
    assert.equal(await count(database, "player_account_contacts"), 4);
    assert.deepEqual([sent.length, await count(database, "invitations")], [0, 0]);
  } finally { log.restore(); await proxy.dispose(); }
});

test("the import page: the report says no invites were sent; the Player accounts card has Check counts, Create accounts and Send invites, and no 'paused' skip", async () => {
  const none = { no_email: 0, invalid_email: 0, shared_email: 0, has_account: 0, guard: 0 };
  assert.equal(accountsText({ accountsCreated: 3, accountsSkipped: { ...none, no_email: 1 } }), " Accounts created: 3. No invites sent. Skipped: 1 no email.");
  assert.match(accountsText({ accountsError: true }), /use Create accounts below/);
  assert.equal(backfillText({ dryRun: false, accountsCreated: 2, accountsSkipped: none, pending: 2 }), "Accounts created: 2. No invites sent. Waiting for an invite: 2. Skipped: none.");
  assert.match(backfillText({ dryRun: true, accountsCreated: 2, accountsSkipped: none, pending: 0 }), /^Check only, nothing changed: 2 accounts would be created/);
  assert.equal(inviteText({ sent: 25, notSent: 0, refused: 0, failed: 0, notConfigured: 0, remaining: 5 }), "Invites sent: 25. Failed: 0. Remaining: 5, press again to send the next batch.");
  assert.equal(inviteText({ sent: 3, notSent: 0, refused: 0, failed: 2, notConfigured: 0, remaining: 0 }), "Invites sent: 3. Failed: 2 (use Resend invite in Users). Remaining: 0.");
  const page = await readFile("src/components/player-import-page.tsx", "utf8");
  for (const label of [">Check counts<", ">Create accounts<", ">Send invites<"]) assert.ok(page.includes(label), label);
  assert.doesNotMatch(page, /Create accounts and send invites|status: "paused"|invitesSent/);
  assert.match(page, /title="Send invites"[^\n]*confirmDisabled=\{pending === 0\}/, "Send invites sits behind a confirm with the pending count");
});

test("no import path can reach a mailer: the import routes build mail-free deps, and only Send invites builds the invite deps", async () => {
  const read = (path: string) => readFile(path, "utf8");
  for (const route of ["src/app/api/players/import/apply/route.ts", "src/app/api/players/import/email/apply/route.ts", "src/app/api/players/import/accounts/route.ts"]) {
    const source = await read(route);
    assert.match(source, /playerAccountDeps\(database\)/, route);
    assert.doesNotMatch(source, /playerInviteDeps|sendPendingInvites|issueInvitation/, route);
  }
  assert.match(await read("src/app/api/players/import/invites/route.ts"), /sendPendingInvites\(await playerInviteDeps\(database, request\.url\)\)/);
  const accounts = await read("src/server/player-accounts.ts");
  const afterImport = accounts.slice(accounts.indexOf("export async function accountsAfterImport"), accounts.indexOf("export type BackfillReport"));
  assert.doesNotMatch(afterImport + accounts.slice(accounts.indexOf("export async function backfillAccounts")), /sendPendingInvites|issueInvitation|mailer/);
  // Issue #526 rewrote this on purpose: the sync now creates accounts for the players it adds, through `accountsAfterImport` only, and still sends no invite.
  const sync = await read("src/server/player-sync.ts");
  assert.match(sync, /accountsAfterImport\(accounts, \{ id: SYNC_ACTOR \}, ids\)/, "the sync creates accounts through the seed's path");
  assert.doesNotMatch(sync, /createAccounts|sendPendingInvites|issueInvitation|playerInviteDeps|mailer/, "the sync sends no invite");
  for (const route of ["src/app/api/players/sync/route.ts", "src/app/api/players/sync/cron/route.ts"]) {
    const source = await read(route);
    assert.match(source, /syncAccountDeps\(database\)/, route);
    assert.doesNotMatch(source, /playerInviteDeps|sendPendingInvites|issueInvitation/, route);
  }
  const runtime = await read("src/server/player-invite-runtime.ts");
  assert.match(runtime.slice(runtime.indexOf("export async function syncAccountDeps")), /return await playerAccountDeps\(database\)/, "the sync's deps are the mail-free account deps");
});
