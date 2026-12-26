import assert from "node:assert/strict";
import test from "node:test";
import { PLAYER_INVITE_SUBJECT, playerInviteMail } from "../src/lib/player-invite-mail";
import { HUB_KEYS } from "../src/lib/hubs";
import type { ApprovalViewer } from "../src/lib/player-approvals";
import { createAccountAuth } from "../src/server/account-auth";
import type { Mailer } from "../src/server/approval-notice";
import { decideApproval } from "../src/server/player-approvals";
import type { ApprovalDeps } from "../src/server/player-approvals";
import { inviteApprovedPlayer, resendPlayerInvitation } from "../src/server/player-invite";
import type { InviteDeps } from "../src/server/player-invite";
import { createWelcomePdf, portalSignInUrl } from "../src/server/welcome-pdf";
import { tokenHash } from "../src/server/password";
import { validAnswers } from "./onboarding-fixtures";
import { applyMigrationFile, openPortalDb } from "./portal-db";

/*
 * Plan 0067 (from the design of plan 0059): the player's account and approval email. Every send goes to a fake mailer and the Welcome PDF Worker is a fake; nothing here reaches
 * the network, and a guard on global fetch fails the test if anything tries to.
 */
const ORIGIN = "https://portal.test", BASE = "https://portal.example", PDF_ID = "0123456789abcdef0123456789abcdef", PDF_URL = `${BASE}/welcome/${PDF_ID}.pdf`;
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = (async (input: unknown) => { throw new Error(`Network is off in tests: ${String(input)}`); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

type Sent = { to: string; subject: string; text: string; html: string };
function fakeMailer(fail = false) {
  const sent: Sent[] = [];
  const mailer: Mailer = async mail => { if (fail) throw new Error("mail service down"); sent.push(mail); };
  return { sent, mailer };
}
/** A fake Welcome PDF step: records the login emails it was asked for. */
function fakePdf(result: string | null = PDF_URL) {
  const asked: string[] = [], names: string[] = [];
  return { asked, names, welcomePdf: async (email: string, name: string) => { asked.push(email); names.push(name); return result ?? undefined; } };
}
const deps = (database: D1Database, mailer: Mailer | undefined, environment: InviteDeps["environment"] = "production", extra: Partial<InviteDeps> = {}): InviteDeps => ({ database, mailer, environment, testRecipients: [], baseUrl: BASE, contact: "help@fut.example / +1 555 0100", ...extra });
const tokenOf = (text: string) => new URL(text.match(/https:\/\/portal\.example\/accept-invite\S+/)![0]).searchParams.get("token")!;

async function submission(database: D1Database, id: string, email = "Ana.Player@Example.com", status = "pending_review") {
  const answers = validAnswers({ firstName: "Ana", lastName: "Player", playerEmail: email });
  const at = "2026-10-20T09:00:00.000Z";
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,version) VALUES (?,?,?,?,?,?,'[]',?,1)")
    .bind(id, at, at, at, email, JSON.stringify(answers), status).run();
  return { id, email, answers };
}
const count = async (database: D1Database, sql: string, ...values: unknown[]) => (await database.prepare(sql).bind(...values).first<{ n: number }>())!.n;
const logs = () => { const lines: string[] = [], errors = console.error, log = console.log; console.error = (...args: unknown[]) => { lines.push(args.join(" ")); }; console.log = (...args: unknown[]) => { lines.push(args.join(" ")); }; return { lines, restore: () => { console.error = errors; console.log = log; } }; };
const openInvitations = (database: D1Database) => count(database, "SELECT count(*) n FROM invitations WHERE accepted_at IS NULL AND revoked_at IS NULL");

test("the Welcome PDF greets the parent when a guardian filled in the form", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const sub = await submission(database, "g1"), pdf = fakePdf();
    await inviteApprovedPlayer(deps(database, fakeMailer().mailer, "production", pdf), { ...sub, answers: { ...sub.answers, respondentRole: "guardian", parentName: " Pat Parent " } });
    assert.deepEqual(pdf.names, ["Pat Parent"]);
  } finally { await proxy.dispose(); }
});

test("approval creates one player account with no password and sends ONE email: the first name, a one-time activation link that works 30 days (no held date), the Welcome PDF link in the body, the contact, no password and no attachment; only the token hash is stored", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const sub = await submission(database, "s1"), { sent, mailer } = fakeMailer(), pdf = fakePdf();
    await inviteApprovedPlayer(deps(database, mailer, "production", pdf), sub);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, "Ana, your FUTXPERFORM login is ready");
    assert.equal(sent[0].to, "ana.player@example.com");
    assert.deepEqual(Object.keys(sent[0]).sort(), ["html", "subject", "text", "to"], "no attachment: the PDF is a link in the body");
    assert.deepEqual(pdf.asked, ["ana.player@example.com"], "the PDF is made for the login email");
    assert.deepEqual(pdf.names, ["Ana Player"], "the PDF greets the player");
    const account = await database.prepare("SELECT role,status,password_hash,emailVerified,must_change_password,name FROM account WHERE email='ana.player@example.com'").first<Record<string, unknown>>();
    assert.deepEqual(account, { role: "player", status: "invited", password_hash: null, emailVerified: 0, must_change_password: 0, name: "Ana Player" });
    const token = tokenOf(sent[0].text);
    assert.match(token, /^[a-f0-9]{64}$/);
    assert.ok(sent[0].text.startsWith("Ana, your login is ready.") && sent[0].text.includes(`${BASE}/accept-invite?token=`) && sent[0].html.includes(token));
    assert.ok(sent[0].text.includes(PDF_URL) && sent[0].html.includes(`href="${PDF_URL}"`), "the Welcome PDF link is in the body");
    assert.ok(sent[0].text.includes("choose Send me a new link on the sign in page"), "the one recovery line (R3 4.4)");
    assert.doesNotMatch(sent[0].text + sent[0].html, /password(?!\.)\s*:|your password is(?! set)|temporary/i, "no password is ever in the email");
    assert.ok(/This link works for 30 days\./.test(sent[0].text) && !/24 hours/.test(sent[0].text));
    const invitation = await database.prepare("SELECT token_hash,expires_at,sent_at,send_error,accepted_at FROM invitations").first<Record<string, string | null>>();
    assert.equal(invitation!.token_hash, await tokenHash(token));
    assert.ok(invitation!.sent_at && invitation!.send_error === null);
    const hours = (Date.parse(invitation!.expires_at!.replace(" ", "T") + "Z") - Date.now()) / 3_600_000;
    assert.ok(hours > 719.9 && hours <= 720.01, `expires in 30 days, not ${hours} hours`);
    const dump = JSON.stringify([(await database.prepare("SELECT * FROM auth_tokens").all()).results, (await database.prepare("SELECT * FROM invitations").all()).results, (await database.prepare("SELECT * FROM account").all()).results]);
    assert.ok(!dump.includes(token), "the plain token is nowhere in the database");
    assert.equal(await count(database, "SELECT count(*) n FROM auth_tokens WHERE token_hash=? AND kind='invite'", await tokenHash(token)), 1);
    assert.equal((await database.prepare("SELECT player_account_id FROM onboarding_submissions WHERE id='s1'").first<{ player_account_id: string }>())?.player_account_id, (await database.prepare("SELECT id FROM account").first<{ id: string }>())?.id);
  } finally { await proxy.dispose(); }
});

test("approving twice never makes two accounts, two PDFs or two emails; a second submission for the same email while an invitation is open sends nothing", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const first = await submission(database, "s1"), second = await submission(database, "s2", "ANA.PLAYER@example.com"), { sent, mailer } = fakeMailer(), pdf = fakePdf();
    const base = deps(database, mailer, "production", pdf);
    await Promise.all([inviteApprovedPlayer(base, first), inviteApprovedPlayer(base, first)]);
    await inviteApprovedPlayer(base, first);
    assert.equal(sent.length, 1);
    await inviteApprovedPlayer(base, second);
    assert.equal(sent.length, 1, "the open invitation is enough");
    assert.equal(pdf.asked.length, 1, "one PDF");
    assert.equal(await count(database, "SELECT count(*) n FROM account WHERE role='player'"), 1);
    assert.equal(await count(database, "SELECT count(*) n FROM invitations"), 1);
    assert.equal(await count(database, "SELECT count(*) n FROM onboarding_submissions WHERE player_account_id IS NOT NULL"), 2);
  } finally { await proxy.dispose(); }
});

test("if the Welcome PDF step has nothing to give, the email still goes with the activation link and without a PDF line; a PDF step that is not wired is the same", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const { sent, mailer } = fakeMailer();
    await inviteApprovedPlayer(deps(database, mailer, "production", fakePdf(null)), await submission(database, "s1"));
    await inviteApprovedPlayer(deps(database, mailer), await submission(database, "s2", "bea@example.com"));
    assert.equal(sent.length, 2);
    for (const mail of sent) {
      assert.ok(mail.text.includes("/accept-invite?token="), "the activation link is there");
      assert.doesNotMatch(mail.text + mail.html, /Welcome guide|\.pdf/i, "no PDF line");
    }
    assert.equal(await openInvitations(database), 2);
  } finally { await proxy.dispose(); }
});

test("the portal's side of the PDF Worker: it sends the sign-in address, the login email and the contact, takes the link back, and a missing setting, a failing Worker or a bad answer is no PDF with an event name only in the log", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const worker = (answer: () => Response | Promise<Response>): Pick<Fetcher, "fetch"> => ({ fetch: (async (input: string, init?: RequestInit) => { calls.push({ url: String(input), init: init! }); return answer(); }) as Fetcher["fetch"] });
  const settings = { baseUrl: BASE, contact: " help@fut.example " };
  const quiet = logs();
  try {
    assert.equal(await createWelcomePdf({ ...settings, worker: worker(() => Response.json({ id: PDF_ID })) }, "ana.player@example.com", "Ana Player"), PDF_URL);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init.method, "POST");
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { recipientName: "Ana Player", portalUrl: `${BASE}/login`, playerEmail: "ana.player@example.com", contact: "help@fut.example" });
    assert.equal(portalSignInUrl("https://portal.example/"), `${BASE}/login`);
    assert.equal((calls[0].init.headers as Record<string, string>).authorization, undefined, "the service binding is the only caller: no bearer token");
    const before = calls.length;
    assert.equal(await createWelcomePdf({ ...settings, worker: undefined }, "a@example.com", "A"), undefined, "no binding");
    assert.equal(await createWelcomePdf({ ...settings, contact: undefined, worker: worker(() => Response.json({ id: PDF_ID })) }, "a@example.com", "A"), undefined, "no SUPPORT_CONTACT");
    assert.equal(await createWelcomePdf({ ...settings, contact: "   ", worker: worker(() => Response.json({ id: PDF_ID })) }, "a@example.com", "A"), undefined, "a blank SUPPORT_CONTACT");
    assert.equal(calls.length, before, "the Worker is not called without its settings");
    assert.equal(await createWelcomePdf({ ...settings, worker: worker(() => new Response("nope", { status: 500 })) }, "a@example.com", "A"), undefined, "a failing Worker");
    assert.equal(await createWelcomePdf({ ...settings, worker: worker(() => { throw new Error("binding down"); }) }, "a@example.com", "A"), undefined, "a throwing binding");
    assert.equal(await createWelcomePdf({ ...settings, worker: worker(() => Response.json({ id: "../submissions/abc/receipt.png" })) }, "a@example.com", "A"), undefined, "an id that is not 32 hex characters");
    assert.equal(await createWelcomePdf({ ...settings, worker: worker(() => Response.json({ other: 1 })) }, "a@example.com", "A"), undefined, "no id in the answer");
    assert.equal(await createWelcomePdf({ ...settings, worker: worker(() => new Response("not json")) }, "a@example.com", "A"), undefined, "an answer that is not JSON");
  } finally { quiet.restore(); }
  const text = quiet.lines.join("\n");
  assert.ok(text.includes("welcome_pdf_not_configured") && text.includes("welcome_pdf_failed"));
  assert.doesNotMatch(text, /@|binding down|help@/, "the log names the event only");
});

test("through the approval itself: a second approve is refused and sends nothing; a send failure, a missing mailer and a throwing hook leave the approval recorded, and a failed email leaves no open link", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const approver: ApprovalViewer = { id: "admin-1", email: "admin@example.com", name: "Ada", role: "admin", status: "active", mustChangePassword: false, hubs: HUB_KEYS, isPlayerApprover: true };
    await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,is_player_approver,password_reset_required) VALUES ('admin-1','Ada','admin@example.com',1,'admin','active',1,0)").run();
    const ghl = { token: "t", locationId: "l", contactType: "customer", fetchImpl: (async (input: string, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.startsWith("/locations/")) return Response.json({ customFields: [{ id: "f_status", name: "Program Status" }] });
      if (init?.method === "POST" && url.pathname === "/contacts/") return Response.json({ contact: { id: "c1" } });
      return Response.json({});
    }) as unknown as typeof fetch };
    const run = (id: string, hook: ApprovalDeps["afterApproval"]) => decideApproval(new Request(`${ORIGIN}/api/approvals/${id}/decision`, {
      method: "POST", body: JSON.stringify({ decision: "approve", version: 1, paymentCheck: true }), headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json" },
    }), { database, files: undefined, session: async () => approver, ghl: async () => ghl, afterApproval: hook }, id);
    await submission(database, "a"); const mail = fakeMailer();
    const hook = (environment: InviteDeps["environment"], mailer: Mailer | undefined): ApprovalDeps["afterApproval"] => approval => inviteApprovedPlayer(deps(database, mailer, environment, fakePdf()), { id: approval.submissionId, email: approval.email, answers: approval.answers });
    assert.equal((await run("a", hook("production", mail.mailer))).status, 200);
    assert.equal((await run("a", hook("production", mail.mailer))).status, 409);
    assert.equal(mail.sent.length, 1, "approving twice sends once");
    assert.equal(await count(database, "SELECT count(*) n FROM account WHERE role='player'"), 1);
    // Mail service down: the approval still stands, the invitation says it was not sent and is revoked, so no open link is left.
    await submission(database, "b", "bea@example.com"); const down = fakeMailer(true), quiet = logs();
    try { assert.equal((await run("b", hook("production", down.mailer))).status, 200); } finally { quiet.restore(); }
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id='b'").first<{ status: string }>())?.status, "approved");
    const failed = await database.prepare("SELECT i.send_error,i.sent_at,i.revoked_at IS NOT NULL AS revoked FROM invitations i JOIN account a ON a.id=i.user_id WHERE a.email='bea@example.com'").first();
    assert.deepEqual(failed, { send_error: "send_failed", sent_at: null, revoked: 1 });
    assert.equal(await count(database, "SELECT count(*) n FROM auth_tokens t JOIN account a ON a.id=t.account_id WHERE a.email='bea@example.com'"), 0, "the link cannot be used");
    assert.ok(!quiet.lines.join("\n").match(/bea@|token=|mail service down/), "the log names the event only");
    // No mailer configured, and a hook that throws.
    await submission(database, "c", "cy@example.com");
    const unconfigured = logs();
    try { assert.equal((await run("c", hook("production", undefined))).status, 200); } finally { unconfigured.restore(); }
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id='c'").first<{ status: string }>())?.status, "approved");
    assert.ok(unconfigured.lines.join("\n").includes("player_invite_mail_unconfigured"));
    await submission(database, "d", "di@example.com"); const noisy = logs();
    try { assert.equal((await run("d", () => { throw new Error("boom"); })).status, 200); } finally { noisy.restore(); }
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id='d'").first<{ status: string }>())?.status, "approved");
  } finally { await proxy.dispose(); }
});

test("outside production only a listed address is emailed: staging refuses the others (no link, no PDF, the account still exists), a listed one gets the email; a local run prints the link and sends nothing unless listed", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const { sent, mailer } = fakeMailer(), pdf = fakePdf();
    const staging = logs();
    try { await inviteApprovedPlayer(deps(database, mailer, "staging", pdf), await submission(database, "s1", "st@example.test")); } finally { staging.restore(); }
    assert.equal(sent.length, 0); assert.equal(pdf.asked.length, 0, "no PDF is made for an address that will not be emailed");
    assert.ok(staging.lines.join("\n").includes("player_invite_refused"));
    assert.ok(!staging.lines.join("\n").match(/token=|st@example/), "staging logs no link, token or address");
    assert.equal(await count(database, "SELECT count(*) n FROM invitations"), 0, "no invitation, so no open link");
    assert.equal(await count(database, "SELECT count(*) n FROM account WHERE role='player'"), 1, "the account exists, invited, so Resend invite can send later");

    await inviteApprovedPlayer(deps(database, mailer, "staging", { ...pdf, testRecipients: ["Tester@Example.test"] }), await submission(database, "s2", "tester@example.test"));
    assert.equal(sent.length, 1); assert.deepEqual(pdf.asked, ["tester@example.test"]);
    assert.equal(await openInvitations(database), 1);

    const local = logs();
    try { await inviteApprovedPlayer(deps(database, mailer, "local", pdf), await submission(database, "s3", "lo@example.com")); } finally { local.restore(); }
    assert.equal(sent.length, 1, "local sends nothing to an address that is not listed");
    assert.match(local.lines.join("\n"), /player_invite_local_link.*accept-invite\?token=[a-f0-9]{64}/);
    assert.equal(pdf.asked.length, 1, "and makes no PDF");
    assert.equal((await database.prepare("SELECT sent_at,send_error FROM invitations i JOIN account a ON a.id=i.user_id WHERE a.email='lo@example.com'").first())?.send_error, "not_sent_environment");

    // Staging without mail settings: nothing is made either.
    const none = logs();
    try { await inviteApprovedPlayer(deps(database, undefined, "staging", { testRecipients: ["x@example.test"] }), await submission(database, "s4", "x@example.test")); } finally { none.restore(); }
    assert.ok(none.lines.join("\n").includes("player_invite_mail_unconfigured"));
    assert.equal(await count(database, "SELECT count(*) n FROM invitations i JOIN account a ON a.id=i.user_id WHERE a.email='x@example.test'"), 0);
  } finally { await proxy.dispose(); }
});

test("staging: a real player account is created without sending an activation email", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const { sent, mailer } = fakeMailer(), quiet = logs();
    try { await inviteApprovedPlayer(deps(database, mailer, "staging", { testRecipients: ["delivered@resend.dev"] }), await submission(database, "s1", "real@gmail.com")); } finally { quiet.restore(); }
    assert.equal(sent.length, 0);
    assert.equal(await count(database, "SELECT count(*) n FROM account"), 1);
    assert.equal(await count(database, "SELECT count(*) n FROM invitations"), 0);
    assert.equal((await database.prepare("SELECT player_account_id p FROM onboarding_submissions WHERE id='s1'").first<{ p: string | null }>())?.p === null, false);
    assert.ok(!quiet.lines.join("\n").includes("real@gmail"), "the address is not logged");
  } finally { await proxy.dispose(); }
});

test("an address that belongs to staff is never touched or emailed; a disabled player is reactivated and invited; an active player gets no email", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const { sent, mailer } = fakeMailer();
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required) VALUES ('st','Sam','sam@example.com','staff','active',1,'h',0)").run();
    const quiet = logs();
    try { await inviteApprovedPlayer(deps(database, mailer), await submission(database, "s1", "SAM@example.com")); } finally { quiet.restore(); }
    assert.equal(sent.length, 0);
    assert.deepEqual(await database.prepare("SELECT role,status,password_hash FROM account WHERE id='st'").first(), { role: "staff", status: "active", password_hash: "h" });
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required) VALUES ('pd','Dee','dee@example.com','player','disabled',1,'old',0)").run();
    await database.prepare("INSERT INTO session(id,expiresAt,token,userId) VALUES ('x','2099-01-01T00:00:00.000Z','t','pd')").run();
    await inviteApprovedPlayer(deps(database, mailer), await submission(database, "s2", "dee@example.com"));
    assert.equal(sent.length, 1);
    assert.deepEqual(await database.prepare("SELECT status,password_hash,emailVerified FROM account WHERE id='pd'").first(), { status: "invited", password_hash: null, emailVerified: 0 });
    assert.equal(await count(database, "SELECT count(*) n FROM session WHERE userId='pd'"), 0);
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required) VALUES ('pa','Al','al@example.com','player','active',1,'mine',0)").run();
    await inviteApprovedPlayer(deps(database, mailer), await submission(database, "s3", "al@example.com"));
    assert.equal(sent.length, 1);
    assert.equal((await database.prepare("SELECT password_hash FROM account WHERE id='pa'").first<{ password_hash: string }>())?.password_hash, "mine");
  } finally { await proxy.dispose(); }
});

test("Resend invite for a player: a new link-only email (no new PDF), the older link stops working, only a pending player can be resent, and the guard applies", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const { sent, mailer } = fakeMailer(), pdf = fakePdf(), base = deps(database, mailer, "production", pdf);
    await inviteApprovedPlayer(base, await submission(database, "s1"));
    const id = (await database.prepare("SELECT id FROM account").first<{ id: string }>())!.id;
    assert.equal(await resendPlayerInvitation(base, id), "sent");
    assert.equal(sent.length, 2); assert.equal(pdf.asked.length, 1, "the resend asks for no new PDF");
    assert.doesNotMatch(sent[1].text, /Welcome guide|\.pdf/i);
    assert.notEqual(tokenOf(sent[0].text), tokenOf(sent[1].text));
    assert.equal(await openInvitations(database), 1, "the older link was revoked");
    assert.equal(await resendPlayerInvitation(base, "missing"), "not_found");
    await database.prepare("INSERT INTO account(id,name,email,role,status) VALUES ('stf','Sam','sam@example.com','staff','invited')").run();
    assert.equal(await resendPlayerInvitation(base, "stf"), "not_found", "only players are handled here");
    assert.equal(await resendPlayerInvitation(deps(database, mailer, "staging"), id), "refused", "staging with nothing listed");
    assert.equal(await resendPlayerInvitation(deps(database, undefined), id), "not_configured");
    assert.equal(sent.length, 2);
    const down = fakeMailer(true), quiet = logs();
    try { assert.equal(await resendPlayerInvitation(deps(database, down.mailer), id), "failed"); } finally { quiet.restore(); }
    assert.equal(await openInvitations(database), 0, "a failed email leaves no open link");
    await database.prepare("UPDATE account SET status='active' WHERE id=?").bind(id).run();
    assert.equal(await resendPlayerInvitation(base, id), "not_pending");
  } finally { await proxy.dispose(); }
});

const auth = (database: D1Database) => createAccountAuth(database, { APP_URL: ORIGIN });
const accept = (database: D1Database, token: string, password = "a-new-secret-1") => auth(database).handler(new Request(`${ORIGIN}/api/auth/reset-password`, {
  method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ token, newPassword: password, privacyTick: "guardian" }), // no date of birth on record
}));

test("accepting the link: the player sets a password, is signed in with the player role and the invitation is Used; a reused, expired or replaced link gets the same generic error", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const { sent, mailer } = fakeMailer(), base = deps(database, mailer);
    await inviteApprovedPlayer(base, await submission(database, "s1"));
    const first = tokenOf(sent[0].text);
    const id = (await database.prepare("SELECT id FROM account").first<{ id: string }>())!.id;
    assert.equal(await resendPlayerInvitation(base, id), "sent");
    const second = tokenOf(sent[1].text);
    assert.notEqual(first, second);
    const replaced = await accept(database, first);
    assert.deepEqual([replaced.status, await replaced.json()], [400, { error: "Invalid or expired link" }]);
    await database.prepare("UPDATE auth_tokens SET expires_at=1").run();
    const expired = await accept(database, second);
    assert.deepEqual([expired.status, await expired.json()], [400, { error: "Invalid or expired link" }]);
    await database.prepare("UPDATE auth_tokens SET expires_at=9999999999").run();
    const ok = await accept(database, second);
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.clone().json(), { status: true, redirectTo: "/player/home" }, "a player lands on /player/home");
    const cookie = ok.headers.get("set-cookie")!.split(";")[0];
    const session = await auth(database).api.getSession({ headers: new Headers({ cookie }) });
    assert.deepEqual([session?.user.role, session?.user.status, session?.user.hubs, session?.user.mustChangePassword], ["player", "active", [], false]);
    const account = await database.prepare("SELECT a.status,a.emailVerified,a.password_hash,c.password FROM account a JOIN credential c ON c.userId=a.id WHERE a.id=?").bind(id).first<{ status: string; emailVerified: number; password_hash: string | null; password: string }>();
    assert.deepEqual([account?.status, account?.emailVerified, account?.password.startsWith("pbkdf2-sha256$"), account?.password_hash], ["active", 1, true, null]);
    assert.equal(await count(database, "SELECT count(*) n FROM invitations WHERE accepted_at IS NOT NULL AND revoked_at IS NULL"), 1, "the invitation is Used");
    const again = await accept(database, second, "another-secret-2");
    assert.deepEqual([again.status, await again.json()], [400, { error: "Invalid or expired link" }]);
    const login = await auth(database).handler(new Request(`${ORIGIN}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ email: "ana.player@example.com", password: "a-new-secret-1" }) }));
    assert.equal(login.status, 200);
    const unknown = await accept(database, "a".repeat(64));
    assert.deepEqual([unknown.status, await unknown.json()], [400, { error: "Invalid or expired link" }]);
  } finally { await proxy.dispose(); }
});

test("a player cannot sign in or hold a session before accepting, and a staff invitation still does not sign anyone in", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const { sent, mailer } = fakeMailer();
    await inviteApprovedPlayer(deps(database, mailer), await submission(database, "s1"));
    const login = await auth(database).handler(new Request(`${ORIGIN}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ email: "ana.player@example.com", password: "anything-at-all" }) }));
    assert.equal(login.status, 401);
    assert.equal(sent.length, 1);
    await database.prepare("INSERT INTO account(id,name,email,role,status,password_reset_required) VALUES ('stf','Sam','sam@example.com','staff','invited',1)").run();
    await database.prepare("INSERT INTO invitations(id,user_id,expires_at) VALUES ('i1','stf',datetime('now','+7 days'))").run();
    await database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?, 'stf','invite',9999999999,1)").bind(await tokenHash("b".repeat(64))).run();
    const ok = await accept(database, "b".repeat(64));
    assert.deepEqual([ok.status, await ok.json()], [200, { status: true }]);
    assert.equal(await count(database, "SELECT count(*) n FROM session WHERE userId='stf'"), 0);
  } finally { await proxy.dispose(); }
});

test("the email (issue #337, designs 06 and 07): the first name on one line in the subject, escaped in the body, the link and how long it works, the PDF link only when given, never a password or an attachment", () => {
  const mail = playerInviteMail({ to: "a@example.com", firstName: "<b>Ana</b>\nBcc: x@y.test", link: "https://p.example/accept-invite?token=abc", contact: `help@fut.example <script>alert("x")</script>` });
  assert.equal(mail.subject, "<b>Ana</b>, your FUTXPERFORM login is ready", "the first word only, on one line: no header can be added");
  assert.equal(playerInviteMail({ to: "a@example.com", firstName: "", link: "https://p.example/a" }).subject, PLAYER_INVITE_SUBJECT);
  assert.equal(mail.to, "a@example.com", "nor the recipient header");
  assert.ok(!mail.html.includes("<b>") && !mail.html.includes("<script>"), "markup in the name never renders");
  assert.ok(mail.html.includes("&lt;b&gt;Ana&lt;/b&gt;, your login is ready."), "the name shows with its brackets, escaped, in the headline");
  assert.ok(!mail.text.includes("help@fut.example"), "the design's support line replaces SUPPORT_CONTACT");
  assert.ok(mail.text.includes("token=abc") && mail.text.includes("works for 30 days") && !mail.text.includes("24 hours"));
  assert.doesNotMatch(mail.text + mail.html, /password:|Welcome Guide|\.pdf/i);
  assert.ok(!("attachments" in mail));
  const withPdf = playerInviteMail({ to: "a@example.com", firstName: "Ana", link: "https://p.example/accept-invite?token=abc", welcomePdfUrl: PDF_URL });
  assert.ok(withPdf.text.includes(`Open the Welcome Guide: ${PDF_URL}`));
  assert.match(withPdf.html, new RegExp(`<a href="${PDF_URL.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}"[^>]*>Open the Welcome Guide</a>`), "the PDF link and its label");
});

test("the invitation email (issue #337, design 07): the design wording in the text part, the same sentences on the Black Card, the gold button to the activation link", () => {
  const link = "https://p.example/accept-invite?token=abc", contact = "help@fut.example / +1 555 0100";
  const mail = playerInviteMail({ to: "a@example.com", firstName: "Ana", link, welcomePdfUrl: PDF_URL, contact });
  assert.equal(mail.subject, "Ana, your FUTXPERFORM login is ready");
  assert.equal(mail.text, [
    "Ana, your login is ready.",
    "Your FUTXPERFORM registration is approved. Activate your Player Portal and choose your password. Your Welcome Guide is linked below so you know what happens next.",
    `Activate your portal: ${link}`,
    `Open the Welcome Guide: ${PDF_URL}`,
    "This link works for 30 days. Once your password is set, it takes you to sign in. If the link has expired, choose Send me a new link on the sign in page. We never send passwords by email.",
    "The FUTXPERFORM Team", "Questions about the portal? onboarding@futxperform.com\nFUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U\n20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus · Privacy Policy: https://futxperform.com/pages/privacy-policy",
  ].join("\n\n"));
  for (const sentence of mail.text.split("\n\n").slice(0, 5).filter(line => !line.includes("https://"))) assert.ok(mail.html.includes(sentence), sentence);
  assert.ok(mail.html.includes('href="https://p.example/accept-invite?token=abc"') && />Activate your portal<\/a>/.test(mail.html) && mail.html.includes(">Your login</div>"));
  assert.ok(mail.html.includes("https://p.example/email/futxperform-logo.png") && mail.html.includes('content="dark"'));
  assert.doesNotMatch(mail.text + mail.html, /program|price|amount|USD/i, "nothing about the player beyond the first name");
  const plain = playerInviteMail({ to: "a@example.com", firstName: "Ana", link });
  assert.equal(plain.text, mail.text.replace(`\n\nOpen the Welcome Guide: ${PDF_URL}`, "").replace(" Your Welcome Guide is linked below so you know what happens next.", ""));
});

test("migration 0018 keeps every row and index, adds the player role, the invitation tracking columns and the submission's account link, and still refuses unknown roles", async () => {
  const { proxy, database } = await openPortalDb("0017_does_not_exist.sql");
  try {
    // openPortalDb stops at the last file not after the name: this name sorts before 0018, so everything up to 0014 (the files that exist before 0018 are 0001 to 0014) is applied.
    const run = (sql: string) => database.prepare(sql).run();
    await run("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password,is_player_approver) VALUES ('a','Ada','ada@example.test','admin','active',1,'h',0,0,1)");
    await run("INSERT INTO account(id,name,email,role,status) VALUES ('i','Ivy','ivy@example.test','staff','invited')");
    await run("INSERT INTO user_hub_access(user_id,hub) VALUES ('i','recruitment')");
    await run("INSERT INTO session(id,expiresAt,token,userId) VALUES ('s','2099-01-01T00:00:00.000Z','tok','a')");
    await run("INSERT INTO invitations(id,user_id,expires_at) VALUES ('inv','i',datetime('now','+7 days'))");
    await run("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES ('h','i','invite',9999999999,1)");
    await run("INSERT INTO audit_events(id,actor_user_id,action,affected_user_id) VALUES ('e','a','x','i')");
    const tables = ["account", "session", "invitations", "auth_tokens", "user_hub_access", "audit_events"];
    const snapshot = async () => Object.fromEntries(await Promise.all(tables.map(async table => [table, (await database.prepare(`SELECT * FROM ${table}`).all()).results.map(row => JSON.stringify(row)).sort()])));
    const indexes = async () => (await database.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%' ORDER BY name").all<{ name: string }>()).results.map(row => row.name);
    const before = await snapshot(), indexesBefore = await indexes();
    await applyMigrationFile(database, "0018_player_role.sql");
    const after = await snapshot();
    for (const table of tables.filter(table => table !== "invitations")) assert.deepEqual(after[table], before[table], table);
    assert.deepEqual(after.invitations, before.invitations.map(row => JSON.stringify({ ...JSON.parse(row), sent_at: null, send_error: null })), "the invitation is kept, with the two new columns empty");
    assert.deepEqual(await indexes(), indexesBefore, "the same indexes on the same tables");
    const columns = (await database.prepare("SELECT name FROM pragma_table_info('invitations')").all<{ name: string }>()).results.map(row => row.name);
    for (const name of ["sent_at", "send_error"]) assert.ok(columns.includes(name), name);
    for (const name of ["message_id", "delivered_at", "bounced_at"]) assert.ok(!columns.includes(name), `${name} is left out (no webhook, no delivery tracking)`);
    assert.ok((await database.prepare("SELECT name FROM pragma_table_info('onboarding_submissions')").all<{ name: string }>()).results.some(row => row.name === "player_account_id"));
    await run("INSERT INTO account(id,name,email,role) VALUES ('p','Pat','pat@example.test','player')");
    await assert.rejects(run("INSERT INTO account(id,name,email,role) VALUES ('x','Xi','xi@example.test','coach')"));
    assert.equal((await database.prepare("PRAGMA foreign_key_check").all()).results.length, 0);
    assert.equal(await count(database, "SELECT count(*) n FROM sqlite_master WHERE name LIKE '_stash%'"), 0);
  } finally { await proxy.dispose(); }
});
