import assert from "node:assert/strict";
import test from "node:test";
import { findDuplicate, handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor, OnboardingDeps } from "../src/server/onboarding";
import { approverAddresses, notifyApprovers, resendMailer } from "../src/server/approval-notice";
import type { Mailer } from "../src/server/approval-notice";
import { approvalMailer } from "../src/server/approval-notice-runtime";
import { approvalMail, escapeHtml } from "../src/lib/approval-notice";
import type { Mail } from "../src/lib/approval-notice";
import type { OnboardingAnswers } from "../src/lib/onboarding";
import { LEDGER_CHECK_SQL } from "../src/server/payments-ledger";
import { openPortalDb } from "./portal-db";
import { receiptFile, validAnswers } from "./onboarding-fixtures";

/*
 * Plan 0039, the submission side: one registration per player (pending or approved blocks, rejected does not, a correction replaces its own), the 409 the form shows,
 * and the email to the Player Approvers (who gets it, what it says, escaped, never blocking the save). The mailer is always a fake and fetch is never reached.
 */
const ORIGIN = "https://portal.test", BASE = "https://portal.example";
const ANN: OnboardingActor = { id: "ann", email: "ann@example.test", name: "Ann Closer", role: "closer", status: "active", mustChangePassword: false };
const BOB: OnboardingActor = { id: "bob", email: "bob@example.test", name: "Bob Closer", role: "closer", status: "active", mustChangePassword: false };
const ADMIN: OnboardingActor = { id: "admin-1", email: "admin@example.test", name: "Ada Admin", role: "admin", status: "active", mustChangePassword: false };
const PRICED = { currency: "USD", totalPrice: "1200", amountPaid: "500", paymentPlan: "full" };
const UNPRICED = { currency: "", totalPrice: "", amountPaid: "", paymentPlan: "" };

let sequence = 0;
async function post(answers: unknown, from?: string) {
  const form = new FormData();
  form.set("answers", JSON.stringify(answers));
  form.set("receipt", receiptFile());
  if (from !== undefined) form.set("from", from);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
}
const deps = (database: D1Database, files: R2Bucket, actor: OnboardingActor, extra: Partial<OnboardingDeps> = {}): OnboardingDeps => ({ database, files, session: async () => actor, newId: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`, ...extra });
/** Sends a registration for `email` as `actor`. Returns the status, the body and the id of the row it stored (empty when nothing was stored). */
async function submit(database: D1Database, files: R2Bucket, actor: OnboardingActor, email: string, patch: Partial<OnboardingAnswers> = PRICED, options: { from?: string } & Partial<OnboardingDeps> = {}) {
  const { from, ...extra } = options, before = sequence;
  const response = await handleOnboarding(await post(validAnswers({ playerEmail: email, ...patch }), from), deps(database, files, actor, extra));
  const row = await database.prepare("SELECT id FROM onboarding_submissions WHERE id = ?").bind(`00000000-0000-4000-8000-${String(before + 1).padStart(12, "0")}`).first<{ id: string }>();
  return { status: response.status, body: await response.json() as { ok?: boolean; error?: string; duplicate?: Record<string, string> }, id: row?.id ?? "" };
}
async function account(database: D1Database, row: { id: string; name?: string; email: string; role?: string; status?: string; flag?: boolean }) {
  await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,is_player_approver,password_reset_required) VALUES (?,?,?,1,?,?,0,?,0)")
    .bind(row.id, row.name ?? row.id, row.email, row.role ?? "admin", row.status ?? "active", row.flag ? 1 : 0).run();
}
const scalar = async (database: D1Database, sql: string, ...binds: (string | number)[]) => (await database.prepare(sql).bind(...binds).first<{ n: number }>())!.n;
const stored = (files: R2Bucket) => files.list({ prefix: "submissions/" }).then(list => list.objects.length);
const setStatus = (database: D1Database, id: string, status: string) => database.prepare("UPDATE onboarding_submissions SET status = ?, ghl_contact_id = CASE WHEN ? = 'approved' THEN 'c1' ELSE ghl_contact_id END WHERE id = ?").bind(status, status, id).run();
const quiet = async <T>(run: () => Promise<T>) => { const logs: string[] = [], original = console.error; console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); }; try { return { result: await run(), logs }; } finally { console.error = original; } };
/** A mailer that records what it is asked to send. */
const fakeMailer = (behave: (mail: Mail) => Promise<void> | void = () => undefined) => { const sent: Mail[] = []; const mailer: Mailer = async mail => { sent.push(mail); await behave(mail); }; return { sent, mailer }; };
const notifierFor = (database: D1Database, mailer: Mailer | undefined) => ({ notifier: (notice: Parameters<NonNullable<OnboardingDeps["notifier"]>>[0]) => notifyApprovers(database, mailer, { ...notice, baseUrl: BASE }) });

test("a pending submission refuses a second one for the same player: 409 naming the status and the closer, nothing stored, nothing emailed", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await account(database, { id: "ann", name: "Ann Closer", email: "ann@example.test", role: "closer" }); // the closer's name comes from the account table
    const first = await submit(database, files, ANN, "dup@example.test");
    assert.equal(first.status, 200);
    const mail = fakeMailer(), notifier = notifierFor(database, mail.mailer);

    const closer = await submit(database, files, BOB, "dup@example.test", PRICED, notifier);
    assert.equal(closer.status, 409);
    assert.equal(closer.body.error, "This player is already registered: the registration with this email is Pending Approval, submitted by Ann Closer. It cannot be submitted again.");
    assert.deepEqual(closer.body.duplicate, { status: "pending_review", statusLabel: "Pending Approval", closer: "Ann Closer" }, "a closer gets no link: they cannot open the review page");
    assert.doesNotMatch(JSON.stringify(closer.body), /dup@example\.test/, "the email is not echoed");

    const admin = await submit(database, files, ADMIN, "dup@example.test", PRICED, notifier);
    assert.equal(admin.status, 409);
    assert.deepEqual(admin.body.duplicate, { status: "pending_review", statusLabel: "Pending Approval", closer: "Ann Closer", reference: "FXP-00000000", reviewPath: `/player-approvals/${first.id}` }, "an admin also gets the reference and the link");

    assert.equal(await scalar(database, "SELECT COUNT(*) n FROM onboarding_submissions"), 1, "the refused attempts stored no row");
    assert.equal(await stored(files), 1, "and no receipt");
    assert.equal(await scalar(database, "SELECT COUNT(*) n FROM payments"), 4, "and posted no ledger line (the first submission has a price and a payment, two lines each)");
    assert.deepEqual((await database.prepare(LEDGER_CHECK_SQL).all()).results, []);
    assert.equal(mail.sent.length, 0, "a refused submission notifies nobody");
  } finally { await proxy.dispose(); }
});

test("status decides: pending and approved block; rejected and sent-back do not; a submission replaced by a correction does not", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const approved = await submit(database, files, ANN, "approved@example.test");
    await setStatus(database, approved.id, "approved");
    const blocked = await submit(database, files, BOB, "approved@example.test");
    assert.equal(blocked.status, 409);
    assert.match(blocked.body.error!, /is Approved, submitted by ann@example\.test/, "an approved registration blocks (no account row here, so the stored email stands in for the name)");

    for (const status of ["rejected", "changes_requested"]) {
      const email = `${status}@example.test`, old = await submit(database, files, ANN, email);
      await setStatus(database, old.id, status);
      assert.equal((await submit(database, files, BOB, email)).status, 200, `${status} does not block a new registration`);
      assert.equal((await submit(database, files, BOB, email)).status, 409, "and the new pending one blocks the next");
    }

    // Row A is pending but a later row names it as the one it replaces: A no longer counts. B is rejected, so it does not count either.
    const a = await submit(database, files, ANN, "replaced@example.test");
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,resubmitted_from) VALUES ('b-replaces-a','replaced@example.test','{}','[]','rejected',?)").bind(a.id).run();
    assert.equal(await findDuplicate(database, "replaced@example.test"), null);
    assert.equal((await submit(database, files, BOB, "replaced@example.test")).status, 200);
  } finally { await proxy.dispose(); }
});

test("the email is compared in lower case and a plus-alias is a different address", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    // A row written before emails were lower-cased on the way in.
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status) VALUES ('legacy','Mixed.Case@Example.TEST','{}','[]','pending_review')").run();
    assert.equal((await submit(database, files, ANN, "mixed.case@example.test")).status, 409, "a lower-case form email meets a stored mixed-case one");
    assert.equal((await submit(database, files, ANN, "MIXED.CASE@EXAMPLE.TEST")).status, 409, "and an upper-case form email too");

    assert.equal((await submit(database, files, ANN, "kid+a@example.test")).status, 200);
    assert.equal((await submit(database, files, BOB, "KID+A@Example.test")).status, 409, "the same alias in another case is the same player");
    assert.equal((await submit(database, files, BOB, "kid+b@example.test")).status, 200, "another alias is another address");
    assert.equal((await submit(database, files, BOB, "kid@example.test")).status, 200, "and so is the address without the alias");
  } finally { await proxy.dispose(); }
});

test("a correction of the same player still works; any other pending registration for that player still blocks it", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const sentBack = await submit(database, files, ANN, "fix@example.test");
    await setStatus(database, sentBack.id, "changes_requested");
    const corrected = await submit(database, files, ANN, "fix@example.test", { ...PRICED, amountPaid: "600" }, { from: sentBack.id });
    assert.equal(corrected.status, 200, "Edit and resubmit is not a duplicate of the submission it replaces");
    assert.deepEqual(await database.prepare("SELECT status, resubmitted_from FROM onboarding_submissions WHERE id = ?").bind(corrected.id).first(), { status: "pending_review", resubmitted_from: sentBack.id });
    assert.equal((await submit(database, files, ANN, "fix@example.test", PRICED, { from: sentBack.id })).status, 409, "it can be corrected once");
    assert.equal((await submit(database, files, BOB, "fix@example.test")).status, 409, "the correction is now the registration that blocks");

    const other = await submit(database, files, ANN, "two@example.test");
    await setStatus(database, other.id, "changes_requested");
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,submitted_by_user_id,submitted_by_email) VALUES ('rival','two@example.test','{}','[]','pending_review','bob','bob@example.test')").run();
    const refused = await submit(database, files, ANN, "two@example.test", PRICED, { from: other.id });
    assert.equal(refused.status, 409);
    assert.match(refused.body.error!, /already registered/, "another pending registration for the player blocks even a correction");
    assert.equal(await scalar(database, "SELECT COUNT(*) n FROM payments WHERE entry_type = 'reversal' AND submission_id = ?", other.id), 0, "and the replaced submission's payments were not moved");
  } finally { await proxy.dispose(); }
});

test("two requests racing for the same player: only one is saved, the other gets the 409, its receipt is removed and the ledger stays balanced", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await account(database, { id: "bob", name: "Bob Closer", email: "bob@example.test", role: "closer" });
    // The rival request commits between this request's early check and its insert: the early check cannot see it, only the conditional insert can.
    const rival = (email: string) => new Proxy(database, {
      get(target, property) {
        if (property === "batch") return async (statements: D1PreparedStatement[]) => {
          await target.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,submitted_by_user_id,submitted_by_email) VALUES (?,?,'{}','[]','pending_review','bob','bob@example.test')").bind(`rival-${email}`, email).run();
          return target.batch(statements);
        };
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    for (const [label, patch, email] of [["with a price and a payment", PRICED, "race1@example.test"], ["with no ledger entries at all", UNPRICED, "race2@example.test"]] as const) {
      const { result, logs } = await quiet(() => submit(rival(email), files, ANN, email, patch));
      assert.equal(result.status, 409, label);
      assert.match(result.body.error!, /Pending Approval, submitted by Bob Closer/, label);
      assert.match(logs.join("\n"), /duplicate_race/);
    }
    assert.equal(await scalar(database, "SELECT COUNT(*) n FROM onboarding_submissions"), 2, "only the two rivals exist");
    assert.equal(await stored(files), 0, "the receipts of the losing requests were deleted");
    assert.equal(await scalar(database, "SELECT COUNT(*) n FROM payments"), 0, "the losing request's ledger lines were rolled back with its insert");

    // A correction that loses the race leaves the submission it replaces untouched (its payments are not reversed).
    const original = await submit(database, files, ANN, "race3@example.test");
    await setStatus(database, original.id, "changes_requested");
    const lines = await scalar(database, "SELECT COUNT(*) n FROM payments");
    const lost = await quiet(() => submit(rival("race3@example.test"), files, ANN, "race3@example.test", PRICED, { from: original.id }));
    assert.equal(lost.result.status, 409);
    assert.equal(await scalar(database, "SELECT COUNT(*) n FROM payments"), lines, "no reversal was kept");
    assert.deepEqual((await database.prepare(LEDGER_CHECK_SQL).all()).results, []);
    assert.equal(await stored(files), 1, "only the original's receipt remains");
  } finally { await proxy.dispose(); }
});

test("a lookup failure is a generic 500 and stores nothing", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const broken = new Proxy(database, { get(target, property) {
      if (property === "prepare") return (sql: string) => { if (sql.includes("lower(s.player_email)")) throw new Error("read down"); return target.prepare(sql); };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
    const { result } = await quiet(() => submit(broken, files, ANN, "down@example.test"));
    assert.equal(result.status, 500);
    assert.doesNotMatch(JSON.stringify(result.body), /read down/);
    assert.equal(await stored(files), 0);
  } finally { await proxy.dispose(); }
});

test("who is emailed: every active admin with the Player Approver flag, once, and nobody else", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await account(database, { id: "a1", email: "Approver.One@Example.test", flag: true });
    await account(database, { id: "a2", email: "approver.two@example.test", flag: true });
    await account(database, { id: "a3", email: "approver.three@example.test", flag: true, status: "disabled" });
    await account(database, { id: "a4", email: "approver.four@example.test", flag: true, status: "invited" });
    await account(database, { id: "plain", email: "plain.admin@example.test" });
    await account(database, { id: "staff", email: "staff@example.test", role: "staff", flag: true });
    await account(database, { id: "closer", email: "closer@example.test", role: "closer", flag: true });
    assert.deepEqual(await approverAddresses(database), ["approver.one@example.test", "approver.two@example.test"]);
    const mail = fakeMailer();
    await notifyApprovers(database, mail.mailer, { submissionId: "s-1", answers: validAnswers(), closer: "Ann Closer", resubmitted: false, baseUrl: BASE });
    assert.deepEqual(mail.sent.map(item => item.to), ["approver.one@example.test", "approver.two@example.test"], "one message each, so the addresses are not shown to one another");
    assert.ok(mail.sent.every(item => item.subject === mail.sent[0].subject && item.html === mail.sent[0].html));
  } finally { await proxy.dispose(); }
});

test("the email says who, what, how much and where to look, and every interpolated value is escaped", async () => {
  const hostile = `<img src=x onerror=alert(1)>`;
  const answers = validAnswers({ firstName: hostile, lastName: `O'Neil & "Sons"`, program: "VSL", currency: "USD", totalPrice: "1200", amountPaid: "600.50" });
  const message = approvalMail({ submissionId: "11111111-2222-3333-4444-555555555555", answers, closer: `<script>steal()</script> Ann`, resubmitted: false, baseUrl: BASE });
  assert.equal(message.subject, `New registration awaiting approval: ${hostile} O'Neil & "Sons"`, "the subject is plain text");
  for (const text of ["VSL", "USD 1,200", "USD 600.50", "not verified", "https://portal.example/player-approvals/11111111-2222-3333-4444-555555555555"]) assert.ok(message.html.includes(text) && message.text.includes(text), text);
  assert.ok(message.html.includes("&lt;img src=x onerror=alert(1)&gt; O&#39;Neil &amp; &quot;Sons&quot;"), "the player name is escaped");
  assert.ok(message.html.includes("&lt;script&gt;steal()&lt;/script&gt; Ann"), "the closer is escaped");
  assert.doesNotMatch(message.html, /<img|<script/, "no value opens a tag");
  assert.ok(message.html.includes('<a href="https://portal.example/player-approvals/11111111-2222-3333-4444-555555555555">'));
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");

  const noMoney = approvalMail({ submissionId: "s", answers: validAnswers({ currency: "", totalPrice: "", amountPaid: "" }), closer: "Ann", resubmitted: false, baseUrl: BASE });
  assert.match(noMoney.text, /Program price: Not given/); assert.match(noMoney.text, /Amount reported \(not verified\): Not given/);
  const header = approvalMail({ submissionId: "s", answers: validAnswers({ firstName: "Ada\r\nBcc: attacker@example.test" }), closer: "Ann", resubmitted: false, baseUrl: BASE });
  assert.doesNotMatch(header.subject, /[\r\n]/, "a line break in a name cannot add a header");
  const again = approvalMail({ submissionId: "s", answers: validAnswers(), closer: "Ann", resubmitted: true, baseUrl: BASE });
  assert.match(again.subject, /^Corrected registration/); assert.match(again.text, /corrected and sent again/);
});

test("a new submission emails the approvers, and so does a resubmission; the link opens the new row", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await account(database, { id: "a1", email: "approver@example.test", flag: true });
    await account(database, { id: "plain", email: "plain@example.test" });
    const mail = fakeMailer(), extra = notifierFor(database, mail.mailer);
    const first = await submit(database, files, ANN, "mail@example.test", { ...PRICED, firstName: "Ada", lastName: "Lovelace", program: "Double Window" }, extra);
    assert.equal(first.status, 200);
    assert.equal(mail.sent.length, 1);
    assert.equal(mail.sent[0].to, "approver@example.test");
    assert.match(mail.sent[0].text, /Player: Ada Lovelace/);
    assert.match(mail.sent[0].text, /Program: Double Window/);
    assert.match(mail.sent[0].text, /Program price: USD 1,200/);
    assert.match(mail.sent[0].text, /Amount reported \(not verified\): USD 500/);
    assert.match(mail.sent[0].text, /Submitted by: Ann Closer/);
    assert.ok(mail.sent[0].text.includes(`${BASE}/player-approvals/${first.id}`));

    await setStatus(database, first.id, "changes_requested");
    const second = await submit(database, files, ANN, "mail@example.test", PRICED, { ...extra, from: first.id });
    assert.equal(second.status, 200);
    assert.equal(mail.sent.length, 2, "the resubmission is announced too");
    assert.match(mail.sent[1].subject, /^Corrected registration/);
    assert.ok(mail.sent[1].text.includes(`${BASE}/player-approvals/${second.id}`), "and links to the new submission");
  } finally { await proxy.dispose(); }
});

test("sending never blocks or fails the save: a failing mailer, no mailer, no approver, a failing lookup and a throwing notifier all still answer 200 and store the row", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await account(database, { id: "a1", email: "approver@example.test", flag: true });
    await account(database, { id: "a2", email: "second@example.test", flag: true });
    const run = async (email: string, extra: Partial<OnboardingDeps>) => { const out = await quiet(() => submit(database, files, ANN, email, PRICED, extra)); return { ...out.result, logs: out.logs.join("\n") }; };

    const failing = fakeMailer(() => { throw new Error("smtp refused a1@example.test with key re_secret"); });
    const refused = await run("m1@example.test", notifierFor(database, failing.mailer));
    assert.equal(refused.status, 200); assert.ok(refused.id, "saved");
    assert.equal(failing.sent.length, 2, "every approver is tried");
    assert.match(refused.logs, /approval_email_failed/);
    assert.doesNotMatch(refused.logs, /@|re_secret|smtp/, "the log names the event only: no address, no key, no provider message");

    const oneBad = fakeMailer(mail => { if (mail.to === "approver@example.test") throw new Error("down"); });
    assert.equal((await run("m2@example.test", notifierFor(database, oneBad.mailer))).status, 200);
    assert.deepEqual(oneBad.sent.map(item => item.to), ["approver@example.test", "second@example.test"], "one failure does not stop the next approver's email");

    const skipped = await run("m3@example.test", notifierFor(database, undefined));
    assert.equal(skipped.status, 200); assert.match(skipped.logs, /approval_email_skipped/);
    assert.equal((await run("m4@example.test", { notifier: async () => { throw new Error("boom"); } })).status, 200, "even a notifier that throws is contained");
    const unreadable = new Proxy(database, { get(target, property) {
      if (property === "prepare") return (sql: string) => { if (sql.includes("is_player_approver")) throw new Error("read down"); return target.prepare(sql); };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
    const lookup = await run("m5@example.test", { notifier: notice => notifyApprovers(unreadable, fakeMailer().mailer, { ...notice, baseUrl: BASE }) });
    assert.equal(lookup.status, 200); assert.match(lookup.logs, /approval_email_failed/);
    assert.equal(await scalar(database, "SELECT COUNT(*) n FROM onboarding_submissions"), 5, "all five were saved");

    await database.prepare("UPDATE account SET is_player_approver = 0").run();
    const none = fakeMailer(), nobody = await run("m6@example.test", notifierFor(database, none.mailer));
    assert.equal(nobody.status, 200); assert.equal(none.sent.length, 0); assert.match(nobody.logs, /approval_email_no_recipient/);
  } finally { await proxy.dispose(); }
});

test("with a runtime that can finish work after the response, the email is deferred: the save is answered while the mailer is still busy", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await account(database, { id: "a1", email: "approver@example.test", flag: true });
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; }), mail = fakeMailer(() => hold), deferred: Promise<unknown>[] = [];
    const result = await submit(database, files, ANN, "slow@example.test", PRICED, { ...notifierFor(database, mail.mailer), defer: work => { deferred.push(work); } });
    assert.equal(result.status, 200, "answered without waiting for the mailer");
    assert.equal(deferred.length, 1);
    release(); await Promise.all(deferred);
    assert.equal(mail.sent.length, 1);
  } finally { await proxy.dispose(); }
});

test("the Resend mailer posts one message to Resend's API with the key in a header only, reads no response body, and fails on a refusal; with no settings there is no mailer", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const answer = (status: number) => (async (input: string | URL | Request, init?: RequestInit) => { calls.push({ url: String(input), init: init! }); return new Response("provider detail a1@example.test", { status }); }) as typeof fetch;
  const mail: Mail = { to: "approver@example.test", subject: "Subject", html: "<p>Hi</p>", text: "Hi" };
  await resendMailer({ apiKey: "re_test_key", from: "Portal <portal@example.test>", fetchImpl: answer(200) })(mail);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal(calls[0].init.method, "POST");
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer re_test_key");
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { from: "Portal <portal@example.test>", to: ["approver@example.test"], subject: "Subject", html: "<p>Hi</p>", text: "Hi" });
  assert.doesNotMatch(String(calls[0].init.body), /re_test_key/, "the key is never in the body");
  await assert.rejects(resendMailer({ apiKey: "k", from: "f@example.test", fetchImpl: answer(422) })(mail), error => error instanceof Error && !/a1@example\.test/.test(error.message), "a refusal fails, without the provider's text");

  // Settings: both the key and the sender are needed. Nothing is configured in tests, so there is no mailer.
  const context = Symbol.for("__cloudflare-context__"), global = globalThis as unknown as Record<symbol, unknown>, previous = global[context];
  const saved = { key: process.env.RESEND_API_KEY, from: process.env.MAIL_FROM };
  delete process.env.RESEND_API_KEY; delete process.env.MAIL_FROM;
  try {
    global[context] = { env: {}, cf: {}, ctx: { waitUntil: () => undefined } };
    assert.equal(await approvalMailer(), undefined, "nothing configured");
    global[context] = { env: { RESEND_API_KEY: "re_only_key" }, cf: {}, ctx: { waitUntil: () => undefined } };
    assert.equal(await approvalMailer(), undefined, "a key without a sender address");
    global[context] = { env: { RESEND_API_KEY: "re_key", MAIL_FROM: "portal@example.test" }, cf: {}, ctx: { waitUntil: () => undefined } };
    assert.equal(typeof await approvalMailer(), "function", "both set (the mailer is built, not called)");
  } finally {
    global[context] = previous;
    if (saved.key !== undefined) process.env.RESEND_API_KEY = saved.key;
    if (saved.from !== undefined) process.env.MAIL_FROM = saved.from;
  }
});
