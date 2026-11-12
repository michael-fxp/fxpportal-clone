import assert from "node:assert/strict";
import test from "node:test";
import { MailRefusedError, mailAllowed, mailRefusalMessage, subjectPrefix, TEST_MAIL_RECIPIENTS } from "../src/lib/mail-guard";
import { approverAddresses, notifyApprovers, resendMailer } from "../src/server/approval-notice";
import type { Mail } from "../src/lib/approval-notice";
import { approvalMailer, mailContext } from "../src/server/approval-notice-runtime";
import { openPortalDb } from "./portal-db";
import { validAnswers } from "./onboarding-fixtures";

/* Plan 0067: the recipient guard. Outside production the one mailer function emails only delivered@resend.dev (TEST_MAIL_RECIPIENTS). Nothing here reaches the network: fetch is a recorder. */

const mail: Mail = { to: "player@example.test", subject: "Subject", html: "<p>Hi</p>", text: "Hi" };
function recorder(status = 200) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => { calls.push({ url: String(input), body: JSON.parse(String(init?.body)) }); return new Response("{}", { status }); }) as typeof fetch;
  return { calls, fetchImpl };
}

test("the guard's list is fixed in code: Resend's test inbox only, and it is not read from any setting", () => {
  assert.deepEqual([...TEST_MAIL_RECIPIENTS], ["delivered@resend.dev"]);
  for (const environment of ["staging", "local"] as const) {
    assert.equal(mailAllowed(environment, TEST_MAIL_RECIPIENTS, " Delivered@Resend.dev "), true, `${environment}: the test inbox, case and spaces do not matter`);
    assert.equal(mailAllowed(environment, TEST_MAIL_RECIPIENTS, "player@example.test"), false, `${environment}: a real address is refused`);
    assert.equal(mailAllowed(environment, TEST_MAIL_RECIPIENTS, " Delivered+Player4@Resend.dev "), true, `${environment}: a label on the test inbox (plan 0072)`);
    for (const refused of ["delivered+@resend.dev", "delivered+a+b@resend.dev", "delivered+x@resend.dev.example.test", "delivered+x@example.test", "bounced+x@resend.dev", "xdelivered+x@resend.dev", "delivered+x@resend.dev,player@example.test"]) {
      assert.equal(mailAllowed(environment, TEST_MAIL_RECIPIENTS, refused), false, `${environment}: ${refused} is not a label on the test inbox`);
    }
    assert.equal(mailAllowed(environment, [], "delivered+x@resend.dev"), false, `${environment}: nothing listed, nothing sent, labels included`);
  }
});

test("the guard: production emails anyone; staging and local only a listed address, exactly (a plus-alias or a domain is not a match), in any case; an empty list sends nothing", () => {
  assert.equal(mailAllowed("production", [], "anyone@example.test"), true);
  for (const environment of ["staging", "local"] as const) {
    assert.equal(mailAllowed(environment, [], "me@example.test"), false, `${environment}: nothing listed, nothing sent`);
    assert.equal(mailAllowed(environment, ["me@example.test"], "ME@Example.test "), true, `${environment}: case and spaces do not matter`);
    assert.equal(mailAllowed(environment, ["me@example.test"], "me+x@example.test"), false, `${environment}: a plus alias is another address`);
    assert.equal(mailAllowed(environment, ["me@example.test"], "other@example.test"), false);
    assert.equal(mailAllowed(environment, ["example.test"], "me@example.test"), false, `${environment}: only whole addresses`);
  }
  assert.equal(mailRefusalMessage("staging"), "Staging only emails the Resend test address (delivered@resend.dev) and the owner's labelled test addresses.");
  assert.equal(mailRefusalMessage("local"), "A local run only emails the Resend test address (delivered@resend.dev).");
  assert.equal(subjectPrefix("production"), ""); assert.equal(subjectPrefix("staging"), "[staging] "); assert.equal(subjectPrefix("local"), "[local] ");
});

test("the mailer in production sends to anyone with the subject unchanged", async () => {
  const { calls, fetchImpl } = recorder();
  await resendMailer({ apiKey: "re_key", from: "Portal <portal@example.test>", environment: "production", testRecipients: [], fetchImpl })(mail);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.subject, "Subject");
  assert.deepEqual(calls[0].body.to, ["player@example.test"]);
});

test("the mailer in staging sends to a listed address with a [staging] subject, and refuses every other address before anything is sent", async () => {
  const { calls, fetchImpl } = recorder();
  const staging = resendMailer({ apiKey: "re_key", from: "Portal Staging <staging@example.test>", environment: "staging", testRecipients: ["player@example.test"], fetchImpl });
  await staging(mail);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.subject, "[staging] Subject");
  await assert.rejects(staging({ ...mail, to: "real.player@example.com" }), error => error instanceof MailRefusedError && error.message === "Staging only emails the Resend test address (delivered@resend.dev) and the owner's labelled test addresses." && !/real\.player/.test(error.message));
  assert.equal(calls.length, 1, "the refused message never reached the provider");
  const empty = resendMailer({ apiKey: "re_key", from: "staging@example.test", environment: "staging", testRecipients: [], fetchImpl });
  await assert.rejects(empty(mail), MailRefusedError);
  assert.equal(calls.length, 1, "an empty list sends nothing");
});

test("a local run is guarded the same way and its subject says [local]", async () => {
  const { calls, fetchImpl } = recorder();
  const local = resendMailer({ apiKey: "re_key", from: "portal@example.test", environment: "local", testRecipients: ["player@example.test"], fetchImpl });
  await assert.rejects(local({ ...mail, to: "someone@example.test" }), MailRefusedError);
  await local(mail);
  assert.deepEqual(calls.map(call => call.body.subject), ["[local] Subject"]);
});

test("the settings feed the guard: APP_ENV is read through the same path as the key and the sender (RESEND_API_KEY, RESEND_MAIL_FROM); the test inbox is fixed, so a MAIL_TEST_RECIPIENTS value changes nothing", async () => {
  const context = Symbol.for("__cloudflare-context__"), global = globalThis as unknown as Record<symbol, unknown>, previous = global[context];
  const names = ["RESEND_API_KEY", "RESEND_MAIL_FROM", "APP_ENV", "MAIL_TEST_RECIPIENTS"] as const, saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
  for (const name of names) delete process.env[name];
  const use = (env: Record<string, string>) => { global[context] = { env, cf: {}, ctx: { waitUntil: () => undefined } }; };
  try {
    use({ RESEND_API_KEY: "re_key", RESEND_MAIL_FROM: "portal@example.test", APP_ENV: "staging", MAIL_TEST_RECIPIENTS: "Me@Example.test, you@example.test" });
    assert.deepEqual(await mailContext(), { environment: "staging", testRecipients: ["delivered@resend.dev"] }, "an environment value does not widen the list");
    assert.equal(typeof await approvalMailer(), "function");
    use({ RESEND_API_KEY: "re_key", RESEND_MAIL_FROM: "portal@example.test", APP_ENV: "production" });
    assert.deepEqual((await mailContext()).environment, "production");
    use({ RESEND_API_KEY: "re_key", RESEND_MAIL_FROM: "portal@example.test" });
    assert.equal((await mailContext()).environment, "local", "no APP_ENV is a local run, which is guarded too");
    use({ APP_ENV: "staging" });
    assert.equal(await approvalMailer(), undefined, "without the key and the sender there is no mailer");
  } finally {
    global[context] = previous;
    for (const name of names) if (saved[name] !== undefined) process.env[name] = saved[name];
  }
});

test("the approvers' notice goes through the same guard: from staging it reaches a listed approver only, a refused one is logged by name and never throws", async () => {
  const { proxy, database } = await openPortalDb();
  const { calls, fetchImpl } = recorder();
  const lines: string[] = [], errors = console.error;
  console.error = (...args: unknown[]) => { lines.push(args.join(" ")); };
  try {
    for (const [id, email] of [["a1", "listed@example.test"], ["a2", "real.approver@example.com"]]) {
      await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,is_player_approver,password_reset_required) VALUES (?,?,?,1,'admin','active',1,0)").bind(id, id, email).run();
    }
    assert.deepEqual(await approverAddresses(database), ["listed@example.test", "real.approver@example.com"]);
    const mailer = resendMailer({ apiKey: "re_key", from: "staging@example.test", environment: "staging", testRecipients: ["listed@example.test"], fetchImpl });
    await notifyApprovers(database, mailer, { submissionId: "s1", answers: validAnswers(), closer: "Ann", resubmitted: false, baseUrl: "https://portal.example" });
    assert.deepEqual(calls.map(call => call.body.to), [["listed@example.test"]], "only the listed approver was emailed");
    assert.match(String(calls[0].body.subject), /^\[staging\] New registration/);
    assert.ok(lines.join("\n").includes("approval_email_failed"));
    assert.doesNotMatch(lines.join("\n"), /real\.approver|listed@/, "the log names the event only");
  } finally { console.error = errors; await proxy.dispose(); }
});

test("staging also emails the owner's labelled Gmail aliases, and only those: never the bare address, other users, other domains, local or an empty list", async () => {
  const { stagingEmailAllowed } = await import("../src/lib/mail-guard");
  assert.equal(mailAllowed("staging", TEST_MAIL_RECIPIENTS, " Chpecson+FXP_Player1@Gmail.com "), true);
  for (const refused of ["chpecson@gmail.com", "chpecson+@gmail.com", "chpecson+a@gmail.com.evil.test", "xchpecson+a@gmail.com", "chpecson+a@googlemail.com", "other+a@gmail.com"]) assert.equal(mailAllowed("staging", TEST_MAIL_RECIPIENTS, refused), false, refused);
  assert.equal(mailAllowed("local", TEST_MAIL_RECIPIENTS, "chpecson+fxp_player1@gmail.com"), false, "local stays on the test inbox");
  assert.equal(mailAllowed("staging", [], "chpecson+fxp_player1@gmail.com"), false, "nothing listed, nothing sent");
  assert.equal(stagingEmailAllowed("staging", "chpecson+fxp_player1@gmail.com"), true);
  assert.equal(stagingEmailAllowed("staging", "chpecson@gmail.com"), false);
  assert.equal(stagingEmailAllowed("staging", "someone@gmail.com"), false);
});
