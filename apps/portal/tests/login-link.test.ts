import assert from "node:assert/strict";
import test from "node:test";
import { activatePlan, planReview, welcome } from "../src/server/payment-flow";
import { loginAction } from "../src/server/login-link-route";
import type { FlowDeps } from "../src/server/payment-flow";
import { claimCooldown, sendLoginLink } from "../src/server/login-link";
import { createAccountAuth } from "../src/server/account-auth";
import { resendPlayerInvitation } from "../src/server/player-invite";
import { parentChildren } from "../src/server/parent-accounts";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { OPEN_PORTAL_BUTTON, START_PROFILE_BUTTON, START_PROFILE_PATH, letterMail, namedLetterSubject, playerLetterSubject } from "../src/lib/payment-flow-mail";

/** Issue #337 (design 04): the parent's letter email is the one with the parent login line. */
const isParentLetter = (mail: { subject: string; text: string }) => mail.subject === namedLetterSubject("Pay") && mail.text.includes("You have your own parent login");
import { PARENT_INVITE_SUBJECT, playerInviteMail } from "../src/lib/player-invite-mail";
import { NEW_LINK_ANSWER } from "../src/lib/login-link";
import { heldDateOf, heldEndMs } from "../src/lib/link-expiry";
import type { Mail } from "../src/lib/approval-notice";
import { TEST_SECRET, applyMigrationFile, openPortalDb, sessionCookieFor } from "./portal-db";
import { TEST_PACK, seedWelcomePack } from "./welcome-pack-fixtures";
import { WELCOME_PACK_FILE_NAME } from "../src/lib/welcome-pack";

/*
 * Plan 0109 (issue #152): the login goes out with the Acceptance Letter, links work to the place held date (issue #595; 30 days before it, 72 hours before that), "Send me a new link", the approvals resend, the parent's own login and the parent's
 * Welcome Pack attachment, all through one invitation policy.
 */
// The test clock follows the real time: Better Auth checks the 72 h set-password link against the real clock, so a fixed date made these tests fail once it was 72 h past.
const ORIGIN = "https://portal.test", NOW = Math.floor(Date.now() / 3_600_000) * 3_600_000, OFFER_EXPIRES_ON = new Date(NOW + 12 * 86_400_000).toISOString().slice(0, 10);
const ID = seedSubmissionId("awaiting_payment"), PLAYER = "seed-pay-awaiting_payment", PLAYER_EMAIL = "pay-awaiting-payment@example.test";
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };
const linkIn = (mail: Mail | undefined) => `${mail?.text ?? ""}`.match(/https:\/\/portal\.test\/accept-invite\?token=[A-Za-z0-9_-]+/)?.[0];
const tokenOf = (link: string) => new URL(link).searchParams.get("token")!;
/** Issue #595 (R3 4.4): the plan's place held date at 23:59 in the player's zone, which is when the player's and the parent's links stop working. */
const heldEnd = async (database: D1Database) => heldEndMs(heldDateOf((await database.prepare("SELECT offer_expires_on, offer_deadline_at, offer_zone FROM payment_plans WHERE submission_id = ?").bind(ID).first<{ offer_expires_on: string; offer_deadline_at: string | null; offer_zone: string | null }>())!));
const WORKS_UNTIL = /This link works until \d\d\/\d\d\/\d{4}, 23:59 your time\./;
/** Issue #600 (R3 3.3): a parent reads the player's first name and city, never "your time". */
const WORKS_UNTIL_PARENT = /This link works until \d\d\/\d\d\/\d{4}, 23:59 \w+'s time \([A-Za-z ]+\)\./;

/** A seeded new-flow player put back to just before activation, `invited`; optionally a guardian registration whose parent email is `guardian`. */
async function setup(options: { guardian?: string; payer?: string; states?: ("awaiting_payment" | "funds_received")[] } = {}) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of options.states ?? ["awaiting_payment"]) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: OFFER_EXPIRES_ON }));
  if (!options.states || options.states.includes("awaiting_payment")) await database.batch([
    database.prepare("UPDATE payment_plans SET activated_at = NULL, letter_sent_at = NULL, invite_sent_at = NULL, payer_email = ? WHERE submission_id = ?").bind(options.payer ?? "payer@example.test", ID),
    database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(PLAYER),
    ...(options.guardian ? [database.prepare("UPDATE onboarding_submissions SET answers_json = json_set(answers_json, '$.respondentRole', 'guardian', '$.guardianEmail', ?, '$.parentName', 'Gina Guardian') WHERE id = ?").bind(options.guardian, ID)] : []),
  ]);
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock, flowEnabled: async () => true };
  const inviteDeps = { database, mailer: flow.mailer, environment: "production" as const, testRecipients: [], baseUrl: ORIGIN, now: () => clock };
  const events = async (kind: string, id = ID) => (await database.prepare("SELECT detail_json, actor_user_id FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(id, kind).all<{ detail_json: string; actor_user_id: string | null }>()).results;
  const auth = createAccountAuth(database, { APP_URL: ORIGIN, environment: "production", BETTER_AUTH_SECRET: TEST_SECRET, loginLink: (accountId, reason) => sendLoginLink(inviteDeps, accountId, reason) }, async mail => { sent.push(mail); });
  const post = (path: string, body: unknown, ip = "1.1.1.1") => auth.handler(new Request(`${ORIGIN}/api/auth/${path}`, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": ip }, body: JSON.stringify(body) }));
  return { ...opened, sent, flow, inviteDeps, events, auth, post, setClock: (ms: number) => { clock = ms; } };
}

test("Gap 1 and 2: setup sends ONE player email (letter attached, Open your portal to the set-password link, to the held date); a failed letter keeps its link and the retry carries the same link", async () => {
  const { proxy, database, sent, flow, events } = await setup();
  try {
    const mailer = flow.mailer!;
    flow.mailer = async mail => { if (mail.to === PLAYER_EMAIL) throw new Error("down"); return mailer(mail); };
    assert.equal(await quietly(() => activatePlan(flow, ID)), "failed");
    const stored = (await database.prepare("SELECT invite_link FROM payment_plans WHERE submission_id = ?").bind(ID).first<{ invite_link: string }>())!.invite_link;
    assert.ok(stored, "the link is stored before the send");
    flow.mailer = mailer;
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    const toPlayer = sent.filter(mail => mail.to === PLAYER_EMAIL);
    assert.equal(toPlayer.length, 1, "one setup email");
    assert.equal(toPlayer[0]!.subject, playerLetterSubject("Pay"));
    assert.equal(toPlayer[0]!.attachments?.[0]?.filename, "FUTXPERFORM-Acceptance-Letter-Pay-awaiting-payment.pdf");
    assert.equal(linkIn(toPlayer[0]), stored, "the current valid link, never a revoked one");
    assert.match(toPlayer[0]!.text, WORKS_UNTIL); assert.doesNotMatch(toPlayer[0]!.text, /30 days|24 hours/); assert.match(toPlayer[0]!.html, new RegExp(`>${OPEN_PORTAL_BUTTON}<`));
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM invitations WHERE user_id = ?").bind(PLAYER).first<{ n: number }>())?.n, 1, "one invitation across the retry");
    assert.equal(((await database.prepare("SELECT expires_at FROM auth_tokens WHERE account_id = ?").bind(PLAYER).first<{ expires_at: number }>())?.expires_at ?? 0) * 1000, await heldEnd(database), "works until the held date at 23:59");
    const evidence = (await events("email_sent")).map(row => JSON.parse(row.detail_json) as { template: string; text: string; attachments: string[] });
    const letter = evidence.find(row => row.template === "acceptance_letter")!;
    assert.deepEqual(letter.attachments, ["FUTXPERFORM-Acceptance-Letter.pdf"], "the log keeps no player name"); assert.ok(!letter.text.includes("token="), "link redacted");
    assert.ok(!evidence.some(row => row.template === "set_password"), "no separate invite email");
    // A repeat sends nothing.
    assert.equal(await quietly(() => activatePlan(flow, ID)), "done");
    assert.equal(sent.filter(mail => mail.to === PLAYER_EMAIL).length, 1);
    // The legacy approval email says how long its link works too (no 24 hour line); the payer copy never carries a login.
    assert.match(playerInviteMail({ to: "x@example.test", firstName: "X", link: "https://p.test/accept-invite?token=a" }).text, /This link works for 30 days\./);
    assert.doesNotMatch(playerInviteMail({ to: "x@example.test", firstName: "X", link: "https://p.test/accept-invite?token=a" }).text, /24 hours/);
    assert.ok(!letterMail({ playerName: "P", package: "one_window", windows: "W", offerExpiresOn: "2026-12-01", reference: "FXP-1", paymentOption: "full", btPriceMinor: 1, standardPriceMinor: 1, savingMinor: 0, splitFirstMinor: null, splitSecondMinor: null, splitDueDate: null, firstFundsOn: null, to: "c@example.test", copy: true, baseUrl: ORIGIN, setPasswordUrl: "https://portal.test/accept-invite?token=a" }).text.includes("token="));
  } finally { await proxy.dispose(); }
});

test("AC3 and 4: a link sets the password once; Send me a new link revokes the older link; the same answer for every address and refusal; throttles answer 429", async () => {
  const { proxy, database, sent, flow, post, setClock } = await setup();
  try {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    const first = linkIn(sent.find(mail => mail.to === PLAYER_EMAIL))!;
    // Unknown, invited (sends), invited again within the cooldown (nothing), active and on hold: one answer.
    const answers: string[] = [];
    for (const email of ["nobody@example.test", ` ${PLAYER_EMAIL.toUpperCase()} `, PLAYER_EMAIL]) answers.push(await (await quietly(() => post("new-link", { email }))).text());
    assert.ok(answers.every(answer => answer === JSON.stringify({ status: true, message: NEW_LINK_ANSWER })), answers.join(" | "));
    const resent = sent.filter(mail => mail.to === PLAYER_EMAIL).slice(1);
    assert.equal(resent.length, 1, "the cooldown sends once");
    assert.match(resent[0]!.text, WORKS_UNTIL);
    const second = linkIn(resent[0])!;
    assert.notEqual(second, first);
    const reset = (token: string) => post("reset-password", { token: tokenOf(token), newPassword: "a-new-password", privacyTick: "guardian" }); // no date of birth on record
    assert.equal((await reset(first)).status, 400, "the older link stops working");
    const used = await reset(second);
    assert.equal(used.status, 200); assert.equal((await used.json() as { redirectTo?: string }).redirectTo, "/player/home");
    assert.equal((await reset(second)).status, 400, "works once");
    // Active now: the normal reset email, same answer.
    setClock(NOW + 11 * 60_000);
    const before = sent.length;
    assert.equal(await (await post("new-link", { email: PLAYER_EMAIL })).text(), JSON.stringify({ status: true, message: NEW_LINK_ANSWER }));
    assert.match(sent.slice(before).map(mail => mail.text).join(""), /reset-password\?token=/);
    // On hold: nothing is sent, same answer.
    await database.batch([database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(PLAYER), database.prepare("UPDATE onboarding_submissions SET status = 'rejected' WHERE id = ?").bind(ID)]);
    setClock(NOW + 30 * 60_000);
    const held = sent.length;
    assert.equal(await (await post("new-link", { email: PLAYER_EMAIL }, "2.2.2.2")).text(), JSON.stringify({ status: true, message: NEW_LINK_ANSWER }));
    assert.equal(sent.length, held, "an ineligible registration sends nothing");
    // Throttles: 5 per email, 20 per IP per 15 minutes.
    for (let index = 0; index < 5; index++) await post("new-link", { email: "spam@example.test" }, "3.3.3.3");
    assert.equal((await post("new-link", { email: " SPAM@example.test" }, "3.3.3.4")).status, 429, "per email, normalised");
    for (let index = 0; index < 20; index++) await post("new-link", { email: `n${index}@example.test` }, "4.4.4.4");
    assert.equal((await post("new-link", { email: "other@example.test" }, "4.4.4.4")).status, 429, "per IP");
  } finally { await proxy.dispose(); }
});

test("one policy: Forgot password for an invited new-flow player sends a 30-day link (never the 7-day token); the cooldown is atomic across entry points; staff resends skip it", async () => {
  const { proxy, database, sent, flow, inviteDeps, post, events } = await setup();
  try {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    sent.length = 0;
    // Concurrent public requests: one send.
    const results = await quietly(() => Promise.all([sendLoginLink(inviteDeps, PLAYER, "new_link"), sendLoginLink(inviteDeps, PLAYER, "new_link"), sendLoginLink(inviteDeps, PLAYER, "forgot_password")]));
    assert.equal(results.filter(result => result === "sent").length, 1, results.join(","));
    assert.equal(sent.length, 1);
    // Forgot password inside the cooldown: nothing.
    assert.equal((await quietly(() => post("request-password-reset", { email: PLAYER_EMAIL }))).status, 200);
    assert.equal(sent.length, 1);
    const expires = await database.prepare("SELECT expires_at FROM auth_tokens WHERE account_id = ? AND kind = 'invite'").bind(PLAYER).first<{ expires_at: number }>();
    assert.equal((expires?.expires_at ?? 0) * 1000, await heldEnd(database), "to the held date, not the 7-day staff token");
    // Users > Resend invite and the approvals resend skip the cooldown (staff), and record invite_resent without the link.
    assert.equal(await quietly(() => resendPlayerInvitation(inviteDeps, PLAYER, "lore")), "sent");
    assert.equal(sent.length, 2);
    const resent = await events("invite_resent");
    assert.ok(resent.some(row => row.actor_user_id === "lore" && JSON.parse(row.detail_json).reason === "users_resend"));
    assert.ok(resent.every(row => !row.detail_json.includes("token=")));
    assert.equal(await claimCooldown(database, PLAYER, NOW), false, "the cooldown is recorded");
    assert.equal(await claimCooldown(database, PLAYER, NOW + 11 * 60_000), true);
  } finally { await proxy.dispose(); }
});

test("Gap 4 (AC6): Lore resends from /approvals/[id]; the log shows invite_resent without the link; a closer cannot", async () => {
  const { proxy, database, sent, flow, events } = await setup();
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    const review = await planReview(database, ID, { id: "lore", reviewer: true, admin: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.equal(review?.login.player.canResend, true);
    assert.ok(!JSON.stringify(review).includes("accept-invite"), "no link in the payload");
    const request = (body: unknown) => new Request(`${ORIGIN}/api/approvals/${ID}/login`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await loginAction(request({ action: "resend_player" }), flow, { id: "c", role: "closer", status: "active" }, ID)).status, 403);
    const before = sent.length;
    const answer = await quietly(() => loginAction(request({ action: "resend_player" }), flow, { id: "lore", role: "admin", status: "active" }, ID));
    assert.equal(answer.status, 200, await answer.clone().text());
    assert.ok(!(await answer.clone().text()).includes("token="));
    assert.equal(sent.length, before + 1);
    const logged = await events("invite_resent");
    assert.equal(logged.length, 1); assert.equal(logged[0]!.actor_user_id, "lore");
    assert.deepEqual(JSON.parse(logged[0]!.detail_json), { reason: "approvals_resend", recipient: "player", email: "sent", whatsapp: "stubbed" });
  } finally { await proxy.dispose(); }
});

test("Gap 5 (AC7): a guardian registration gives the parent their own letter email and own link; passwords never cross; a parent session is read only and scoped", async () => {
  const { proxy, database, sent, flow, post, auth } = await setup({ guardian: "gina@example.test" });
  try {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    const parentMail = sent.find(mail => mail.to === "gina@example.test")!;
    assert.ok(isParentLetter(parentMail));
    assert.equal(parentMail.attachments?.[0]?.filename, "FUTXPERFORM-Acceptance-Letter-Pay-awaiting-payment.pdf");
    const parent = await database.prepare("SELECT id, role, status FROM account WHERE email = 'gina@example.test'").first<{ id: string; role: string; status: string }>();
    assert.deepEqual([parent?.role, parent?.status], ["parent", "invited"]);
    assert.ok(await database.prepare("SELECT 1 FROM parent_links WHERE parent_account_id = ? AND player_account_id = ?").bind(parent!.id, PLAYER).first());
    const playerLink = linkIn(sent.find(mail => mail.to === PLAYER_EMAIL))!, parentLink = linkIn(parentMail)!;
    assert.ok(parentLink && parentLink !== playerLink);
    const set = await post("reset-password", { token: tokenOf(parentLink), newPassword: "parent-password", privacyTick: "parent" });
    assert.equal((await set.json() as { redirectTo?: string }).redirectTo, "/parent");
    assert.equal((await database.prepare("SELECT status FROM account WHERE id = ?").bind(PLAYER).first<{ status: string }>())?.status, "invited", "the player's account is untouched");
    assert.equal((await post("reset-password", { token: tokenOf(playerLink), newPassword: "player-password", privacyTick: "guardian" })).status, 200, "the player's own link still works");
    // A parent session: no session for every other caller; /parent reads linked children only.
    const cookie = await sessionCookieFor(database, parent!.id, ORIGIN);
    const headers = new Headers({ cookie });
    assert.equal(await auth.api.getSession({ headers }), null);
    assert.equal((await auth.api.getSession({ headers, allowParent: true }))?.user.role, "parent");
    assert.deepEqual(await parentChildren(database, parent!.id), [{ name: "Pay awaiting payment", statusText: "Complete your payment" }]);
    await database.prepare("DELETE FROM parent_links WHERE parent_account_id = ?").bind(parent!.id).run();
    assert.deepEqual(await parentChildren(database, parent!.id), [], "removing the link removes access");
  } finally { await proxy.dispose(); }
});

test("Gap 5 collisions: the player's own email, another role's email and a disabled parent are refused and flagged; an active parent is linked with no email; Invite parent runs it later", async () => {
  for (const [label, guardian, prepare, expected] of [
    ["same as player", PLAYER_EMAIL, async () => undefined, "same_as_player"],
    ["closer email", "closer@example.test", async (database: D1Database) => { await database.prepare("INSERT INTO account(id,name,email,role,status) VALUES ('c1','C','closer@example.test','closer','active')").run(); }, "other_role"],
    ["disabled parent", "gone@example.test", async (database: D1Database) => { await database.prepare("INSERT INTO account(id,name,email,role,status) VALUES ('p0','P','gone@example.test','parent','disabled')").run(); }, "disabled"],
  ] as const) {
    const { proxy, database, sent, flow, events } = await setup({ guardian });
    try {
      await prepare(database);
      assert.equal(await quietly(() => activatePlan(flow, ID)), "activated", label);
      assert.deepEqual((await events("parent_flagged")).map(row => JSON.parse(row.detail_json).reason), [expected], label);
      assert.equal((await database.prepare("SELECT parent_account_id FROM payment_plans WHERE submission_id = ?").bind(ID).first<{ parent_account_id: string | null }>())?.parent_account_id, null, label);
      assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM parent_links").first<{ n: number }>())?.n, 0, label);
      assert.ok(!sent.some(isParentLetter), label);
      const review = await planReview(database, ID, { id: "lore", reviewer: true, admin: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
      assert.ok(review?.login.parent?.flag, `${label}: flagged on the page`);
    } finally { await proxy.dispose(); }
  }
  const { proxy, database, sent, flow } = await setup({ guardian: "active.parent@example.test" });
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('pa','Pa','active.parent@example.test','parent','active',1,0)").run();
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.ok(await database.prepare("SELECT 1 FROM parent_links WHERE parent_account_id = 'pa'").first());
    assert.ok(!sent.some(mail => mail.to === "active.parent@example.test"), "no login email for an active parent");
  } finally { await proxy.dispose(); }
});

test("Gap 5: a second child with an invited parent links it and sends a fresh link through the policy; Invite parent sets up a registration made before", async () => {
  const { proxy, database, sent, flow } = await setup({ guardian: "twice@example.test" });
  try {
    // The parent exists from another child, invited, with an expired link.
    await database.batch([
      database.prepare("INSERT INTO account(id,name,email,role,status) VALUES ('pt','Pt','twice@example.test','parent','invited')"),
      database.prepare("INSERT INTO invitations(id,user_id,token_hash,expires_at) VALUES ('old','pt','h','2026-01-01 00:00:00')"),
    ]);
    // Set up before this shipped: the plan has no parent step; Invite parent runs it.
    await database.prepare("UPDATE onboarding_submissions SET answers_json = json_remove(answers_json, '$.guardianEmail') WHERE id = ?").bind(ID).run();
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    await database.prepare("UPDATE onboarding_submissions SET answers_json = json_set(answers_json, '$.guardianEmail', 'twice@example.test') WHERE id = ?").bind(ID).run();
    assert.equal((await planReview(database, ID, { id: "lore", reviewer: true, admin: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))?.login.parent?.canInvite, true);
    const answer = await quietly(() => loginAction(new Request(`${ORIGIN}/api/approvals/${ID}/login`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify({ action: "invite_parent" }) }), flow, { id: "lore", role: "admin", status: "active" }, ID));
    assert.equal(answer.status, 200, await answer.clone().text());
    const mail = sent.find(item => item.to === "twice@example.test")!;
    assert.equal(mail.subject, PARENT_INVITE_SUBJECT); assert.match(mail.text, WORKS_UNTIL_PARENT); assert.doesNotMatch(mail.text, /your time/);
    assert.ok(await database.prepare("SELECT 1 FROM parent_links WHERE parent_account_id = 'pt' AND player_account_id = ?").bind(PLAYER).first());
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM invitations WHERE user_id = 'pt' AND revoked_at IS NULL AND accepted_at IS NULL").first<{ n: number }>())?.n, 1);
  } finally { await proxy.dispose(); }
});

test("R3 4.4: a parent invite after payment lasts 30 days and says so; a resend after the held date lasts 30 days; before the date an unpaid player's link still ends on it", async () => {
  const { proxy, database, sent, flow, inviteDeps, setClock } = await setup({ states: ["awaiting_payment", "funds_received"] });
  try {
    await database.batch([
      database.prepare("INSERT INTO account(id,name,email,role,status) VALUES ('pt3','Pat Parent','pat3@example.test','parent','invited')"),
      database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('pt3', 'seed-pay-funds_received')"),
      database.prepare("UPDATE payment_plans SET parent_account_id = 'pt3' WHERE submission_id = ?").bind(seedSubmissionId("funds_received")),
    ]);
    const expiry = async (account: string) => ((await database.prepare("SELECT expires_at FROM auth_tokens WHERE account_id = ? AND kind = 'invite' ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(account).first<{ expires_at: number }>())?.expires_at ?? 0) * 1000;
    // The spec's own example: the parent is invited after the payment. The held date is in the future, but nothing is waiting for it.
    assert.equal(await quietly(() => sendLoginLink(inviteDeps, "pt3", "parent_setup", { skipCooldown: true, submissionId: seedSubmissionId("funds_received") })), "sent");
    assert.equal(await expiry("pt3"), NOW + 30 * 86_400_000, "30 days from when it was sent");
    const parentMail = sent.find(item => item.to === "pat3@example.test")!;
    assert.match(parentMail.text, /This link works for 30 days\./); assert.doesNotMatch(parentMail.text, /works until/);
    // The unpaid player before the held date: unchanged, to the held date.
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.equal(await expiry(PLAYER), await heldEnd(database));
    // The same player after the deadline: a resend works 30 days, and the email does not name a past date.
    const late = NOW + 20 * 86_400_000;
    setClock(late); sent.length = 0;
    assert.equal(await quietly(() => resendPlayerInvitation(inviteDeps, PLAYER, "lore")), "sent");
    assert.equal(await expiry(PLAYER), late + 30 * 86_400_000);
    const resent = sent.find(item => item.to === PLAYER_EMAIL)!;
    assert.match(resent.text, /This link works for 30 days\./); assert.doesNotMatch(resent.text, /works until/);
  } finally { await proxy.dispose(); }
});

test("a parent of two siblings: the set-password email names the child of the registration being set up, not the oldest one", async () => {
  const { proxy, database, sent, inviteDeps } = await setup({ states: ["awaiting_payment", "funds_received"] });
  try {
    const older = ID, newer = seedSubmissionId("funds_received");
    await database.batch([
      database.prepare("UPDATE account SET name = 'Olga Older' WHERE id = ?").bind(PLAYER),
      database.prepare("UPDATE account SET name = 'Nina Newer' WHERE id = 'seed-pay-funds_received'"),
      database.prepare("UPDATE onboarding_submissions SET submitted_at = '2026-01-01T00:00:00Z' WHERE id = ?").bind(older),
      database.prepare("UPDATE onboarding_submissions SET submitted_at = '2026-02-01T00:00:00Z' WHERE id = ?").bind(newer),
      database.prepare("INSERT INTO account(id,name,email,role,status) VALUES ('pt2','Pat Parent','pat@example.test','parent','invited')"),
      database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('pt2', ?), ('pt2', 'seed-pay-funds_received')").bind(PLAYER),
      database.prepare("UPDATE payment_plans SET parent_account_id = 'pt2' WHERE submission_id IN (?, ?)").bind(older, newer),
    ]);
    assert.equal(await quietly(() => sendLoginLink(inviteDeps, "pt2", "parent_setup", { skipCooldown: true, submissionId: newer })), "sent");
    const mail = sent.find(item => item.to === "pat@example.test")!;
    assert.match(mail.text, /Nina's program/); assert.doesNotMatch(mail.text, /Olga/);
    assert.equal(await quietly(() => sendLoginLink(inviteDeps, "pt2", "parent_setup", { skipCooldown: true })), "sent");
    assert.match(sent.filter(item => item.to === "pat@example.test").at(-1)!.text, /Olga's program/);
  } finally { await proxy.dispose(); }
});

test("payer equal to parent: one letter email to that address (the parent's) and one You're in (the parent's, with the Welcome Pack PDF bytes attached); a failed attachment retries the parent only", async () => {
  const { proxy, database, sent, flow, files } = await setup({ guardian: "pat@example.test", payer: "Pat@Example.test" });
  try {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.deepEqual(sent.filter(mail => mail.to.toLowerCase() === "pat@example.test").map(isParentLetter), [true]);
    // Funds received: no invitation is created; the player email says You're in. Go do Step 1; the parent's carries the pack.
    const invitations = async () => (await database.prepare("SELECT COUNT(*) AS n FROM invitations").first<{ n: number }>())?.n;
    const before = await invitations();
    await database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(ID).run();
    await database.prepare("UPDATE payment_plans SET funds_received_at = ?, welcome_sent_at = NULL WHERE submission_id = ?").bind(new Date(NOW).toISOString(), ID).run();
    // Issue #307: the uploaded Welcome Pack; the first bucket read fails (the wait is not over, so the emails wait for a retry).
    await seedWelcomePack(database, files);
    let reads = 0;
    const withPack: FlowDeps = { ...flow, files: { get: async (key: string) => (++reads === 1 ? null : files.get(key)) } as unknown as R2Bucket };
    sent.length = 0;
    assert.equal(await quietly(() => welcome(withPack, ID)), false, "the first bucket read fails: nothing that carries the pack goes");
    assert.deepEqual(sent.map(mail => mail.to), []);
    assert.equal(await quietly(() => welcome(withPack, ID)), true);
    const player = sent.find(mail => mail.to === PLAYER_EMAIL)!, parent = sent.find(mail => mail.to === "pat@example.test")!;
    assert.equal(sent.filter(mail => mail.to === PLAYER_EMAIL).length, 1, "the player is not sent twice");
    assert.equal(player.subject, "Pay, you're in"); assert.ok(player.text.includes("Your payment is confirmed.")); assert.ok(player.text.includes(`${START_PROFILE_BUTTON}: ${ORIGIN}${START_PROFILE_PATH}`)); assert.doesNotMatch(player.text, /Step 1/);
    assert.deepEqual(player.attachments?.map(file => file.filename), [WELCOME_PACK_FILE_NAME], "the player's email carries the pack");
    assert.match(parent.text, /The Welcome Pack is attached so you can follow each step with them\./);
    assert.deepEqual(parent.attachments?.map(file => file.filename), [WELCOME_PACK_FILE_NAME]);
    assert.equal(Buffer.from(parent.attachments![0]!.content, "base64").toString("latin1"), Buffer.from(TEST_PACK).toString("latin1"), "the stored PDF bytes");
    assert.deepEqual((await database.prepare("SELECT recipient || ':' || kind || ':' || status AS v FROM welcome_pack_sends WHERE submission_id = ? ORDER BY recipient").bind(ID).all<{ v: string }>()).results.map(row => row.v), ["parent:welcome:attached", "player:welcome:attached"]);
    assert.ok(!sent.some(mail => mail.subject.startsWith("Payment received for")), "payer = parent: one email to that address");
    assert.equal(await invitations(), before, "no new invitation at Funds received");
  } finally { await proxy.dispose(); }
});

test("migration 0039 on a populated database keeps every account, session, credential, contact link and sign-in row; parent role and parent_links work", async () => {
  const opened = await openPortalDb("0038_payment_flow_invite_link.sql"), { database } = opened;
  try {
    for (const statement of [
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,lastActiveAt,is_funds_reviewer,is_player_approver) VALUES ('a1','A','a@example.test','admin','active',1,'2026-11-01',1,1)"),
      database.prepare("INSERT INTO account(id,name,email,role,status) VALUES ('p1','P','p@example.test','player','invited')"),
      database.prepare("INSERT INTO session(id,expiresAt,token,userId) VALUES ('s1','2099-01-01T00:00:00.000Z','t1','a1')"),
      database.prepare("INSERT INTO credential(id,accountId,providerId,userId,password) VALUES ('c1','a1','credential','a1','hash')"),
      database.prepare("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('p1','ghl-1','test')"),
      database.prepare("INSERT INTO sign_in_sessions(id,account_id,location,device,ip_address,created_at,status) VALUES ('si1','a1','x','y','z','2026-11-01','success')"),
      database.prepare("INSERT INTO invitations(id,user_id,token_hash,expires_at) VALUES ('i1','p1','h1','2099-01-01')"),
      database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES ('h1','p1','invite',9999999999,1)"),
      database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES ('a1','closers')"),
      database.prepare("INSERT INTO audit_events(id,actor_user_id,action,affected_user_id) VALUES ('e1','a1','x','p1')"),
    ]) await statement.run();
    await applyMigrationFile(database, "0039_login_link.sql");
    const one = async (sql: string) => Object.values((await database.prepare(sql).first()) ?? {})[0];
    assert.equal(await one("SELECT COUNT(*) FROM account"), 2);
    assert.equal(await one("SELECT lastActiveAt || ':' || is_funds_reviewer || ':' || is_player_approver FROM account WHERE id = 'a1'"), "2026-11-01:1:1");
    for (const table of ["session", "credential", "player_account_contacts", "sign_in_sessions", "invitations", "auth_tokens", "user_hub_access", "audit_events"]) assert.equal(await one(`SELECT COUNT(*) FROM ${table}`), 1, table);
    assert.equal(await one("SELECT account_id FROM sign_in_sessions WHERE id = 'si1'"), "a1", "the SET NULL reference kept its value");
    await database.prepare("INSERT INTO account(id,name,email,role,status) VALUES ('g1','G','g@example.test','parent','invited')").run();
    await database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('g1','p1')").run();
    await assert.rejects(database.prepare("INSERT INTO account(id,name,email,role,status) VALUES ('x1','X','x@example.test','coach','invited')").run(), "the CHECK still refuses other roles");
    await database.prepare("DELETE FROM audit_events").run();
    await database.prepare("DELETE FROM account WHERE id = 'a1'").run();
    assert.equal(await one("SELECT COUNT(*) FROM session"), 0, "cascades still point at the rebuilt account table");
    assert.equal(await one("SELECT COUNT(*) FROM credential"), 0);
    assert.ok(await one("SELECT COUNT(*) FROM payment_plans WHERE parent_account_id IS NULL AND parent_invite_link IS NULL AND parent_invite_id IS NULL AND parent_invite_sent_at IS NULL") !== undefined);
  } finally { await opened.proxy.dispose(); }
});
