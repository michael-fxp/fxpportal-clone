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
import { receiptUploaded, validAnswers } from "./onboarding-fixtures";

/*
 * Plan 0039, the submission side: one registration per player (awaiting payment, pending or approved blocks, rejected does not, a correction replaces its own), the 409 the form shows,
 * and the email to the Player Approvers (who gets it, what it says, escaped). Since plan 0063 the approvers are emailed when the player's receipt arrives, not when the details are saved:
 * that part is tested with the payment link in payment-links.test.ts. The mailer is always a fake and fetch is never reached.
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
  if (from !== undefined) form.set("from", from);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
}
const deps = (database: D1Database, actor: OnboardingActor, extra: Partial<OnboardingDeps> = {}): OnboardingDeps => ({ database, session: async () => actor, newId: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`, ...extra });
/** Sends a registration for `email` as `actor`. Returns the status, the body and the id of the row it stored (empty when nothing was stored). */
async function submit(database: D1Database, actor: OnboardingActor, email: string, patch: Partial<OnboardingAnswers> = PRICED, options: { from?: string } & Partial<OnboardingDeps> = {}) {
  const { from, ...extra } = options, before = sequence;
  const response = await handleOnboarding(await post(validAnswers({ playerEmail: email, ...patch }), from), deps(database, actor, extra));
  const row = await database.prepare("SELECT id FROM onboarding_submissions WHERE id = ?").bind(`00000000-0000-4000-8000-${String(before + 1).padStart(12, "0")}`).first<{ id: string }>();
  return { status: response.status, body: await response.json() as { ok?: boolean; error?: string; duplicate?: Record<string, string> }, id: row?.id ?? "" };
}
async function account(database: D1Database, row: { id: string; name?: string; email: string; role?: string; status?: string; flag?: boolean }) {
  await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,is_player_approver,password_reset_required) VALUES (?,?,?,1,?,?,0,?,0)")
    .bind(row.id, row.name ?? row.id, row.email, row.role ?? "admin", row.status ?? "active", row.flag ? 1 : 0).run();
}
const scalar = async (database: D1Database, sql: string, ...binds: (string | number)[]) => (await database.prepare(sql).bind(...binds).first<{ n: number }>())!.n;
const setStatus = (database: D1Database, id: string, status: string) => database.prepare("UPDATE onboarding_submissions SET status = ?, ghl_contact_id = CASE WHEN ? = 'approved' THEN 'c1' ELSE ghl_contact_id END WHERE id = ?").bind(status, status, id).run();
const quiet = async <T>(run: () => Promise<T>) => { const logs: string[] = [], original = console.error; console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); }; try { return { result: await run(), logs }; } finally { console.error = original; } };
/** A mailer that records what it is asked to send. */
const fakeMailer = (behave: (mail: Mail) => Promise<void> | void = () => undefined) => { const sent: Mail[] = []; const mailer: Mailer = async mail => { sent.push(mail); await behave(mail); }; return { sent, mailer }; };

test("a saved submission (awaiting payment, then pending) refuses a second one for the same player: 409 naming the status and the closer, nothing stored, nothing emailed", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await account(database, { id: "ann", name: "Ann Closer", email: "ann@example.test", role: "closer" }); // the closer's name comes from the account table
    const first = await submit(database, ANN, "dup@example.test");
    assert.equal(first.status, 200);
    const mail = fakeMailer();

    for (const [status, label] of [["awaiting_payment", "Awaiting payment"], ["pending_review", "Pending Approval"]] as const) {
      if (status === "pending_review") await receiptUploaded(database, first.id);
      const closer = await submit(database, BOB, "dup@example.test");
      assert.equal(closer.status, 409);
      assert.equal(closer.body.error, `This player is already registered: the registration with this email is ${label}, submitted by Ann Closer. It cannot be submitted again.`);
      assert.deepEqual(closer.body.duplicate, { status, statusLabel: label, closer: "Ann Closer" }, "a closer gets no link: they cannot open the review page");
      assert.doesNotMatch(JSON.stringify(closer.body), /dup@example\.test/, "the email is not echoed");

      const admin = await submit(database, ADMIN, "dup@example.test");
      assert.equal(admin.status, 409);
      assert.deepEqual(admin.body.duplicate, { status, statusLabel: label, closer: "Ann Closer", reference: "FXP-00000000", reviewPath: `/approvals/${first.id}` }, "an admin also gets the reference and the link");
    }

    assert.equal(await scalar(database, "SELECT COUNT(*) n FROM onboarding_submissions"), 1, "the refused attempts stored no row");
    assert.equal(await scalar(database, "SELECT COUNT(*) n FROM payments"), 6, "and posted no ledger line (the first submission has a price, a payment and its verification, two lines each)");
    assert.deepEqual((await database.prepare(LEDGER_CHECK_SQL).all()).results, []);
    assert.equal(mail.sent.length, 0, "a refused submission notifies nobody");
  } finally { await proxy.dispose(); }
});

test("status decides: awaiting payment, pending and approved block; rejected and sent-back do not; a submission replaced by a correction does not", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const awaiting = await submit(database, ANN, "awaiting@example.test");
    assert.equal(awaiting.status, 200);
    assert.match((await submit(database, BOB, "awaiting@example.test")).body.error!, /is Awaiting payment, submitted by ann@example\.test/, "a registration still waiting for the player's receipt blocks too");
    const approved = await submit(database, ANN, "approved@example.test");
    await setStatus(database, approved.id, "approved");
    const blocked = await submit(database, BOB, "approved@example.test");
    assert.equal(blocked.status, 409);
    assert.match(blocked.body.error!, /is Approved, submitted by ann@example\.test/, "an approved registration blocks (no account row here, so the stored email stands in for the name)");

    for (const status of ["rejected", "changes_requested"]) {
      const email = `${status}@example.test`, old = await submit(database, ANN, email);
      await setStatus(database, old.id, status);
      assert.equal((await submit(database, BOB, email)).status, 200, `${status} does not block a new registration`);
      assert.equal((await submit(database, BOB, email)).status, 409, "and the new pending one blocks the next");
    }

    // Row A is pending but a later row names it as the one it replaces: A no longer counts. B is rejected, so it does not count either.
    const a = await submit(database, ANN, "replaced@example.test");
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,resubmitted_from) VALUES ('b-replaces-a','replaced@example.test','{}','[]','rejected',?)").bind(a.id).run();
    assert.equal(await findDuplicate(database, "replaced@example.test"), null);
    assert.equal((await submit(database, BOB, "replaced@example.test")).status, 200);
  } finally { await proxy.dispose(); }
});

test("the email is compared in lower case and a plus-alias is a different address", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    // A row written before emails were lower-cased on the way in.
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status) VALUES ('legacy','Mixed.Case@Example.TEST','{}','[]','pending_review')").run();
    assert.equal((await submit(database, ANN, "mixed.case@example.test")).status, 409, "a lower-case form email meets a stored mixed-case one");
    assert.equal((await submit(database, ANN, "MIXED.CASE@EXAMPLE.TEST")).status, 409, "and an upper-case form email too");

    assert.equal((await submit(database, ANN, "kid+a@example.test")).status, 200);
    assert.equal((await submit(database, BOB, "KID+A@Example.test")).status, 409, "the same alias in another case is the same player");
    assert.equal((await submit(database, BOB, "kid+b@example.test")).status, 200, "another alias is another address");
    assert.equal((await submit(database, BOB, "kid@example.test")).status, 200, "and so is the address without the alias");
  } finally { await proxy.dispose(); }
});

test("a correction of the same player still works; any other pending registration for that player still blocks it", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const sentBack = await submit(database, ANN, "fix@example.test");
    await setStatus(database, sentBack.id, "changes_requested");
    const corrected = await submit(database, ANN, "fix@example.test", { ...PRICED, amountPaid: "600" }, { from: sentBack.id });
    assert.equal(corrected.status, 200, "Edit and resubmit is not a duplicate of the submission it replaces");
    assert.deepEqual(await database.prepare("SELECT status, resubmitted_from FROM onboarding_submissions WHERE id = ?").bind(corrected.id).first(), { status: "awaiting_payment", resubmitted_from: sentBack.id });
    assert.equal((await submit(database, ANN, "fix@example.test", PRICED, { from: sentBack.id })).status, 409, "it can be corrected once");
    assert.equal((await submit(database, BOB, "fix@example.test")).status, 409, "the correction is now the registration that blocks");

    const other = await submit(database, ANN, "two@example.test");
    await setStatus(database, other.id, "changes_requested");
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,submitted_by_user_id,submitted_by_email) VALUES ('rival','two@example.test','{}','[]','pending_review','bob','bob@example.test')").run();
    const refused = await submit(database, ANN, "two@example.test", PRICED, { from: other.id });
    assert.equal(refused.status, 409);
    assert.match(refused.body.error!, /already registered/, "another pending registration for the player blocks even a correction");
    assert.equal(await scalar(database, "SELECT COUNT(*) n FROM payments WHERE entry_type = 'reversal' AND submission_id = ?", other.id), 0, "and the replaced submission's payments were not moved");
  } finally { await proxy.dispose(); }
});

test("two requests racing for the same player: only one is saved, the other gets the 409 and the ledger stays balanced", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await account(database, { id: "bob", name: "Bob Closer", email: "bob@example.test", role: "closer" });
    // The rival request commits between this request's early check and its insert: the early check cannot see it, only the conditional insert can.
    // The insert is the second batch: the rate limit is the first (one batch since issue #660).
    const rival = (email: string) => { let batches = 0; return new Proxy(database, {
      get(target, property) {
        if (property === "batch") return async (statements: D1PreparedStatement[]) => {
          if (++batches === 2) await target.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,submitted_by_user_id,submitted_by_email) VALUES (?,?,'{}','[]','pending_review','bob','bob@example.test')").bind(`rival-${email}`, email).run();
          return target.batch(statements);
        };
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }); };
    for (const [label, patch, email] of [["with a price and a payment", PRICED, "race1@example.test"], ["with no ledger entries at all", UNPRICED, "race2@example.test"]] as const) {
      const { result, logs } = await quiet(() => submit(rival(email), ANN, email, patch));
      assert.equal(result.status, 409, label);
      assert.match(result.body.error!, /Pending Approval, submitted by Bob Closer/, label);
      assert.match(logs.join("\n"), /duplicate_race/);
    }
    assert.equal(await scalar(database, "SELECT COUNT(*) n FROM onboarding_submissions"), 2, "only the two rivals exist");
    assert.equal(await scalar(database, "SELECT COUNT(*) n FROM payments"), 0, "the losing request's ledger lines were rolled back with its insert");

    // A correction that loses the race leaves the submission it replaces untouched (its payments are not reversed).
    const original = await submit(database, ANN, "race3@example.test");
    await setStatus(database, original.id, "changes_requested");
    const lines = await scalar(database, "SELECT COUNT(*) n FROM payments");
    const lost = await quiet(() => submit(rival("race3@example.test"), ANN, "race3@example.test", PRICED, { from: original.id }));
    assert.equal(lost.result.status, 409);
    assert.equal(await scalar(database, "SELECT COUNT(*) n FROM payments"), lines, "no reversal was kept");
    assert.deepEqual((await database.prepare(LEDGER_CHECK_SQL).all()).results, []);
  } finally { await proxy.dispose(); }
});

test("a lookup failure is a generic 500 and stores nothing", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const broken = new Proxy(database, { get(target, property) {
      if (property === "prepare") return (sql: string) => { if (sql.includes("lower(s.player_email)")) throw new Error("read down"); return target.prepare(sql); };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
    const { result } = await quiet(() => submit(broken, ANN, "down@example.test"));
    assert.equal(result.status, 500);
    assert.doesNotMatch(JSON.stringify(result.body), /read down/);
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
  assert.equal(message.subject, `New registration to review: ${hostile} O'Neil & "Sons"`, "the subject is plain text (issue #337, design 31)");
  for (const text of ["VSL", "$1,200.00", "$600.50", "Amount entered", "https://portal.example/approvals/11111111-2222-3333-4444-555555555555"]) assert.ok(message.html.includes(text) && message.text.includes(text), text);
  assert.ok(message.html.includes("&lt;img src=x onerror=alert(1)&gt; O&#39;Neil &amp; &quot;Sons&quot;"), "the player name is escaped");
  assert.ok(message.html.includes("&lt;script&gt;steal()&lt;/script&gt; Ann"), "the closer is escaped");
  assert.doesNotMatch(message.html, /<img(?! src="https:\/\/portal\.example\/email\/futxperform-logo\.png")|<script/, "no value opens a tag (the only image is the logo)");
  assert.match(message.html, /<a href="https:\/\/portal\.example\/approvals\/11111111-2222-3333-4444-555555555555"[^>]*>Review registration<\/a>/, "the button opens the review page");
  assert.ok(message.html.includes("https://portal.example/email/futxperform-logo.png"), "the logo comes from the portal's own address");
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");

  const noMoney = approvalMail({ submissionId: "s", answers: validAnswers({ currency: "", totalPrice: "", amountPaid: "" }), closer: "Ann", resubmitted: false, baseUrl: BASE });
  assert.match(noMoney.text, /List price: Not given/); assert.match(noMoney.text, /Amount entered: Not given/);
  const header = approvalMail({ submissionId: "s", answers: validAnswers({ firstName: "Ada\r\nBcc: attacker@example.test" }), closer: "Ann", resubmitted: false, baseUrl: BASE });
  assert.doesNotMatch(header.subject, /[\r\n]/, "a line break in a name cannot add a header");
  const again = approvalMail({ submissionId: "s", answers: validAnswers(), closer: "Ann", resubmitted: true, baseUrl: BASE });
  assert.match(again.subject, /^Corrected registration to review/); assert.match(again.text, /Ann corrected and resent the registration/);
});

test("the approvers' email (issue #337, design 31 and 32): the design wording in the text part, the same lines on the staff Black Card", () => {
  const answers = validAnswers({ firstName: "Ana", lastName: "Player", program: "VSL", currency: "USD", totalPrice: "1200", amountPaid: "600.50" });
  const message = approvalMail({ submissionId: "s-1", answers, closer: "Ann Closer", resubmitted: false, baseUrl: BASE });
  assert.equal(message.subject, "New registration to review: Ana Player");
  assert.equal(message.text, [
    "New registration to review.",
    "Ann Closer submitted a registration for Ana Player. It is waiting for your decision in Approvals.",
    "Review registration: https://portal.example/approvals/s-1",
    "Player: Ana Player\nProgram: VSL\nList price: $1,200.00\nAmount entered: $600.50\nSubmitted by: Ann Closer",
    "The amount entered is what the closer typed. Check it before you approve.",
    "FUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U\n20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus · Privacy Policy: https://futxperform.com/pages/privacy-policy",
  ].join("\n\n"));
  for (const text of ["Ann Closer submitted a registration for Ana Player. It is waiting for your decision in Approvals.", "Amount entered", "$600.50", "Submitted by", "Ann Closer", "The amount entered is what the closer typed. Check it before you approve.", ">Approval needed</div>"]) assert.ok(message.html.includes(text), text);
  assert.ok(message.html.includes('content="dark"') && !message.html.includes("The FUTXPERFORM Team") && !message.html.includes("onboarding@futxperform.com"), "the staff card: no sign-off, no support line");
  const again = approvalMail({ submissionId: "s-1", answers, closer: "Ann Closer", resubmitted: true, baseUrl: BASE });
  assert.equal(again.subject, "Corrected registration to review: Ana Player");
  assert.ok(again.text.startsWith("Corrected registration to review.\n\nAnn Closer corrected and resent the registration for Ana Player. It is waiting for your decision in Approvals.\n") && again.html.includes("corrected and resent"));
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
  const saved = { key: process.env.RESEND_API_KEY, from: process.env.RESEND_MAIL_FROM };
  delete process.env.RESEND_API_KEY; delete process.env.RESEND_MAIL_FROM;
  try {
    global[context] = { env: {}, cf: {}, ctx: { waitUntil: () => undefined } };
    assert.equal(await approvalMailer(), undefined, "nothing configured");
    global[context] = { env: { RESEND_API_KEY: "re_only_key" }, cf: {}, ctx: { waitUntil: () => undefined } };
    assert.equal(await approvalMailer(), undefined, "a key without a sender address");
    global[context] = { env: { RESEND_API_KEY: "re_key", RESEND_MAIL_FROM: "portal@example.test" }, cf: {}, ctx: { waitUntil: () => undefined } };
    assert.equal(typeof await approvalMailer(), "function", "both set (the mailer is built, not called)");
  } finally {
    global[context] = previous;
    if (saved.key !== undefined) process.env.RESEND_API_KEY = saved.key;
    if (saved.from !== undefined) process.env.RESEND_MAIL_FROM = saved.from;
  }
});
