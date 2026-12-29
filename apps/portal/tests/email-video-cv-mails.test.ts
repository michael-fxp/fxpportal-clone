import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Mail } from "../src/lib/approval-notice";
import { CV_APPROVED_SUBJECT, cvApprovedMail } from "../src/lib/cv-mail";
import { MAX_REVISIONS } from "../src/lib/video";
import type { VideoActor, VideoClip } from "../src/lib/video";
import { FOOTAGE_RECEIVED_SUBJECT, changesLine, footageLength, footageReceivedMail, upgradeOfferMail, videoReadyMail } from "../src/lib/video-mail";
import { TEST_MAIL_RECIPIENTS } from "../src/lib/mail-guard";
import { MembershipPageView } from "../src/components/membership-page";
import { captureMailer } from "../src/server/approval-notice";
import { cvApprovedMails, moveCvAsAdmin } from "../src/server/cv";
import type { CvMailDeps } from "../src/server/cv";
import { membershipState, requestMembershipUpgrade } from "../src/server/membership";
import { UPGRADE_REQUEST_MESSAGES } from "../src/lib/membership";
import { seedContactId, seedEmail, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import type { PlayerMailDeps } from "../src/server/player-event-mail";
import { claimUpgradePopup, upgradeOfferOnDelivery, upgradePopupSeenRoute, upgradePrompt } from "../src/server/upgrade-offers";
import { footageReceivedMails, totalFootageSeconds, videoReadyMails } from "../src/server/video-mails";
import { decidePlayerVideo, finalCheck, seedVideoSql, submitFinal, submitPlayerVideo } from "../src/server/videos";
import type { StoredSubmission } from "../src/server/videos";
import { openPortalDb } from "./portal-db";
import { attachItems } from "./video-items";

Object.assign(globalThis, { React });

/*
 * Issue #337, PR C (PRD "Email redesign (Black Card)"): emails 20 (CV approved), 21 (footage received), 22 (highlight video ready) and 23 (Two Window upgrade offer, migration
 * 0083), each through the once-per-event claim, against a local D1 with a recording mailer and a fixed clock. No network, no real mail.
 */
const ORIGIN = "http://localhost:3000", NOW = Date.parse("2026-11-30T09:00:00Z"), HOUR = 3_600_000, AT = new Date(NOW).toISOString();
const STATE: SeedState = "funds_received", CONTACT = seedContactId(STATE), ACCOUNT = `seed-pay-${STATE}`, EMAIL = seedEmail(STATE), SUB = seedSubmissionId(STATE);
const VIDEO = "seed-m-final_review";
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };
const admin: VideoActor = { kind: "admin", id: "lore" }, editor: VideoActor = { kind: "editor", id: "ed" }, player: VideoActor = { kind: "player", id: ACCOUNT };
const submission = (clips: { durationSeconds: number | null }[]): StoredSubmission => ({
  photos: [{ url: "https://example.com/p.jpg", fileKey: null }], onScreenLabel: "Ana 9", clipNote: "Number 9",
  clips: clips.map((clip, index) => ({ url: `https://example.com/c${index}.mp4`, title: `Clip ${index}`, timestamps: "", durationSeconds: clip.durationSeconds, fileKey: null })),
});

async function world(options: { oneWindowMinor?: number | null; video?: boolean } = {}) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('ed','Eddie','ed@example.test','staff','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('kaz','Kaz','kaz@example.test','closer','active',1)"),
  ]);
  await run(database, seedSettingsSql(AT));
  await run(database, seedPlayerSql(STATE, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30", closerEmail: "kaz@example.test" }));
  await database.prepare(`INSERT INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version,
    one_window_minor, two_window_minor, created_at, updated_at) VALUES (?, 'undecided', 0, '2027-01', 'Semi Pro', 'mens_minutes', 6, 'Entry Pro', 'half_season', 'full', ?, 250000, ?, ?)`)
    .bind(SUB, options.oneWindowMinor === undefined ? 160000 : options.oneWindowMinor, AT, AT).run();
  await database.prepare("UPDATE payment_plans SET package = 'one_window' WHERE submission_id = ?").bind(SUB).run();
  if (options.video !== false) await database.exec(seedVideoSql({ statuses: ["final_review"], contactId: CONTACT, suffix: "m", playerName: "Pay Funds", editorId: "ed" }).replaceAll("\n", " "));
  let clock = NOW;
  const deps: PlayerMailDeps = { mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "Europe/Nicosia", now: () => clock };
  const cvDeps: CvMailDeps = { config: async () => { throw new Error("no GHL in tests"); }, mailer: deps.mailer, environment: "production", testRecipients: [], baseUrl: ORIGIN };
  const offer = () => database.prepare("SELECT * FROM upgrade_offers WHERE submission_id = ?").bind(SUB).first<{ video_id: string; opened_at: string; closes_at: string; price_minor: number; currency: string }>();
  return { ...opened, sent, deps, cvDeps, offer, setClock: (ms: number) => { clock = ms; } };
}
const subjects = (mails: Mail[]) => mails.map(mail => mail.subject);

/* ---------- The emails (pure) ---------- */

test("email 20: design subject and wording, the CV tab link in both parts", () => {
  const mail = cvApprovedMail({ to: "ana@example.test", baseUrl: ORIGIN });
  assert.equal(mail.subject, CV_APPROVED_SUBJECT);
  assert.match(mail.text, /Your CV is approved and saved to your profile\. Once your highlight video is approved too, we start presenting you to clubs\./);
  assert.ok(mail.text.includes("View your CV: http://localhost:3000/player/home?step=cv") && mail.html.includes('href="http://localhost:3000/player/home?step=cv"'));
});

test("email 21: clips and date always; total footage only when every clip has a length", () => {
  const full = footageReceivedMail({ to: "a@example.test", firstName: "Ana", clips: 8, totalSeconds: 220, sentOn: "27/11/2026", baseUrl: ORIGIN });
  assert.equal(full.subject, FOOTAGE_RECEIVED_SUBJECT);
  assert.ok(full.text.includes("Thanks Ana. Our team checks your clips first") && full.text.includes("Clips: 8") && full.text.includes("Total footage: 3:40") && full.text.includes("Sent: 27/11/2026"));
  const bare = footageReceivedMail({ to: "a@example.test", firstName: "Ana", clips: 3, totalSeconds: null, sentOn: "27/11/2026", baseUrl: ORIGIN });
  assert.ok(!bare.text.includes("Total footage") && !bare.html.includes("Total footage"));
  const clip = (durationSeconds: number | null, extra: Partial<VideoClip> = {}): VideoClip => ({ url: `/api/player/video/files/${"a".repeat(32)}.mp4`, title: "", timestamps: "", durationSeconds, linkKind: null, ...extra });
  assert.equal(totalFootageSeconds([clip(100), clip(20)]), 120);
  assert.equal(totalFootageSeconds([clip(100), clip(5400, { url: "https://youtu.be/match", linkKind: "full", timestamps: "0:10 - 0:40" })]), 130, "issue #877: a full video adds its timestamps, not the whole match");
  assert.equal(totalFootageSeconds([clip(100), clip(20.6, { url: "https://youtu.be/reel", linkKind: "single" })]), 120, "rounded down, as the form shows it");
  assert.equal(totalFootageSeconds([clip(100), clip(null)]), null, "one clip without a length: no total");
  assert.equal(totalFootageSeconds([]), null);
  assert.equal(footageLength(3723), "1:02:03");
});

test("email 22: today's 3 change requests, never 'one full round'; how many are left on a later pass", () => {
  const first = videoReadyMail({ to: "a@example.test", firstName: "Ana", revisionsLeft: MAX_REVISIONS, baseUrl: ORIGIN });
  assert.equal(first.subject, "Ana, your highlight video is ready");
  assert.ok(first.text.includes(`up to ${MAX_REVISIONS} times`));
  assert.doesNotMatch(first.text + first.html, /one full round/);
  assert.match(changesLine(2), /2 of 3 change requests left/);
  assert.match(changesLine(0), /^Watch it in your portal, then approve it\. You've used all 3 change requests\. If something on it is factually wrong, like your name, club or shirt number, message us in your portal and we'll fix it\.$/);
  assert.ok(first.html.includes("Ana, your highlight video is ready.</h1>"));
  assert.ok(first.text.includes("Watch your video: http://localhost:3000/player/home?step=video"));
});

test("email 23: price, end date and today's request flow (nothing charged by the email)", () => {
  const mail = upgradeOfferMail({ to: "a@example.test", firstName: "Ana", price: "€1,600.00", endsOn: "03/12/2026", baseUrl: ORIGIN });
  assert.equal(mail.subject, "Ana, add a second window");
  for (const fact of ["Upgrade price: €1,600.00", "Offer ends: 03/12/2026", "Your program: One Window", "Upgrade to: Two Window", "See the upgrade: http://localhost:3000/player/membership", "Nothing is charged now"]) assert.ok(mail.text.includes(fact), fact);
});

/* ---------- Email 20 ---------- */

test("email 20: an admin's approval sends one email; again with two sends at once nothing more; not when the CV is no longer approved", async () => {
  const { proxy, database, sent, cvDeps } = await world({ video: false });
  try {
    await database.prepare("INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, file_key, created_at, updated_at) VALUES (?, ?, 'Pay Funds', 'own', 'own_check', 'k', ?, ?)").bind(CONTACT, ACCOUNT, AT, AT).run();
    const result = await quietly(() => moveCvAsAdmin(database, async () => cvDeps, CONTACT, "lore", { to: "approved" }));
    assert.equal(result.status, "approved");
    assert.deepEqual(sent.map(mail => [mail.to, mail.subject]), [[EMAIL, CV_APPROVED_SUBJECT]]);
    const approvedAt = (await database.prepare("SELECT approved_at FROM player_cvs WHERE contact_id = ?").bind(CONTACT).first<{ approved_at: string }>())!.approved_at;
    // Two runs at the same time and a retry: the claim lets none through again.
    assert.deepEqual(await Promise.all([cvApprovedMails(database, cvDeps, CONTACT, approvedAt), cvApprovedMails(database, cvDeps, CONTACT, approvedAt)]), [0, 0]);
    assert.equal(sent.length, 1);
    // Another approval event whose CV has moved on before the send: nothing.
    await database.prepare("UPDATE player_cvs SET status = 'revision_requested' WHERE contact_id = ?").bind(CONTACT).run();
    assert.equal(await cvApprovedMails(database, cvDeps, CONTACT, approvedAt), 0);
    await database.prepare("UPDATE player_cvs SET status = 'approved', approved_at = '2026-12-01T00:00:00.000Z' WHERE contact_id = ?").bind(CONTACT).run();
    // Held (funds not confirmed) at send time: nothing.
    await database.prepare("UPDATE onboarding_submissions SET status = 'awaiting_payment' WHERE id = ?").bind(SUB).run();
    assert.equal(await cvApprovedMails(database, cvDeps, CONTACT, "2026-12-01T00:00:00.000Z"), 0);
    await database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(SUB).run();
    const [a, b] = await Promise.all([cvApprovedMails(database, cvDeps, CONTACT, "2026-12-01T00:00:00.000Z"), cvApprovedMails(database, cvDeps, CONTACT, "2026-12-01T00:00:00.000Z")]);
    assert.equal(a + b, 1, "a new approval sends once, also with two sends at once");
    assert.equal(sent.length, 2);
  } finally { await proxy.dispose(); }
});

test("email 20: an approval already in place before the release sends nothing (no backfill), and a missing mailer never fails the approval", async () => {
  const { proxy, database, sent, cvDeps } = await world({ video: false });
  try {
    await database.prepare("INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, file_key, approved_at, created_at, updated_at) VALUES (?, ?, 'Pay Funds', 'own', 'approved', 'k', ?, ?, ?)").bind(CONTACT, ACCOUNT, AT, AT, AT).run();
    assert.equal(sent.length, 0, "nothing reads earlier approvals");
    await database.prepare("UPDATE player_cvs SET status = 'own_check' WHERE contact_id = ?").bind(CONTACT).run();
    const result = await quietly(() => moveCvAsAdmin(database, async () => { throw new Error("no mail settings"); }, CONTACT, "lore", { to: "approved" }));
    assert.equal(result.status, "approved");
    assert.equal(sent.length, 0);
    void cvDeps;
  } finally { await proxy.dispose(); }
});

/* ---------- Email 21 ---------- */

test("email 21: two submissions on the same day send one email; the next business day sends again; a withdrawn submission none", async () => {
  const { proxy, database, sent, deps, setClock } = await world({ video: false });
  try {
    await submitPlayerVideo(database, { contactId: CONTACT, name: "Pay Funds", cvUrl: "", videoUrl: "" }, player, submission([{ durationSeconds: 100 }, { durationSeconds: 120 }]), AT, deps);
    assert.deepEqual(subjects(sent), [FOOTAGE_RECEIVED_SUBJECT]);
    assert.equal(sent[0]!.to, EMAIL);
    assert.ok(sent[0]!.text.includes("Clips: 2") && sent[0]!.text.includes("Total footage: 3:40") && sent[0]!.text.includes("Sent: 30/11/2026"));
    // The admin marks files missing; the player corrects the same day: no second email.
    await database.prepare("UPDATE player_videos SET status = 'files_missing' WHERE ghl_contact_id = ?").bind(CONTACT).run();
    setClock(NOW + 4 * HOUR);
    await submitPlayerVideo(database, { contactId: CONTACT, name: "Pay Funds", cvUrl: "", videoUrl: "" }, player, submission([{ durationSeconds: null }]), new Date(NOW + 4 * HOUR).toISOString(), deps);
    assert.equal(sent.length, 1, "same calendar day in the business time zone");
    // 23:30 UTC on 30/11 is 01:30 on 01/12 in Nicosia: a new business day.
    await database.prepare("UPDATE player_videos SET status = 'files_missing' WHERE ghl_contact_id = ?").bind(CONTACT).run();
    setClock(Date.parse("2026-11-30T23:30:00Z"));
    await submitPlayerVideo(database, { contactId: CONTACT, name: "Pay Funds", cvUrl: "", videoUrl: "" }, player, submission([{ durationSeconds: null }]), "2026-11-30T23:30:00.000Z", deps);
    assert.equal(sent.length, 2);
    assert.ok(sent[1]!.text.includes("Sent: 01/12/2026") && !sent[1]!.text.includes("Total footage"));
    // Withdrawn before the send (the row is deleted): the guard stops it.
    await database.prepare("DELETE FROM player_videos WHERE ghl_contact_id = ?").bind(CONTACT).run();
    setClock(Date.parse("2026-12-03T08:00:00Z"));
    assert.equal(await footageReceivedMails(database, deps, { contactId: CONTACT, accountId: ACCOUNT, videoId: "gone", clips: [] }), 0);
    assert.equal(sent.length, 2);
  } finally { await proxy.dispose(); }
});

test("email 21: two submissions at once on the same day claim one email", async () => {
  const { proxy, database, sent, deps } = await world({ video: false });
  try {
    await submitPlayerVideo(database, { contactId: CONTACT, name: "Pay Funds", cvUrl: "", videoUrl: "" }, player, submission([{ durationSeconds: 10 }]), AT, { ...deps, mailer: async () => undefined });
    const id = (await database.prepare("SELECT id FROM player_videos WHERE ghl_contact_id = ?").bind(CONTACT).first<{ id: string }>())!.id;
    await database.prepare("DELETE FROM scheduled_sends WHERE key LIKE 'mail:21:%'").run();
    const counts = await Promise.all([1, 2].map(() => footageReceivedMails(database, deps, { contactId: CONTACT, accountId: ACCOUNT, videoId: id, clips: submission([{ durationSeconds: 10 }]).clips })));
    assert.equal(counts[0]! + counts[1]!, 1);
    assert.equal(sent.length, 1);
  } finally { await proxy.dispose(); }
});

test("email 21 outside production: the mail guard keeps a real address out, through the capture mailer", async () => {
  const { proxy, database, deps } = await world({ video: false });
  try {
    const lines: string[] = [];
    const local: PlayerMailDeps = { ...deps, environment: "local", testRecipients: TEST_MAIL_RECIPIENTS, mailer: captureMailer("local", TEST_MAIL_RECIPIENTS, line => lines.push(line)) };
    await quietly(() => submitPlayerVideo(database, { contactId: CONTACT, name: "Pay Funds", cvUrl: "", videoUrl: "" }, player, submission([{ durationSeconds: 10 }]), AT, local));
    assert.equal(lines.length, 0, "the seeded address is not a test recipient: nothing is captured");
  } finally { await proxy.dispose(); }
});

/* ---------- Emails 22 and 23 ---------- */

test("issue #363: a pass sends email 22 only; the player's approval (delivery) sends email 23 and stores the offer at Two Window minus One Window, open 3 days", async () => {
  const { proxy, database, sent, deps, offer, setClock } = await world();
  try {
    await finalCheck(database, VIDEO, admin, { decision: "pass" }, AT, deps);
    assert.deepEqual(subjects(sent), ["Pay, your highlight video is ready"], "Player review is not delivery: no offer yet");
    assert.equal(await offer(), null);
    assert.ok(sent[0]!.text.includes("up to 3 times"));

    // The player asks for changes, the editor sends again; the admin returns it once (nothing), then passes it (22 only, with 2 left). Still no offer.
    setClock(NOW + HOUR);
    await decidePlayerVideo(database, CONTACT, player, { decision: "revise", note: "Shorter intro" }, new Date(NOW + HOUR).toISOString(), deps);
    await database.prepare("UPDATE player_videos SET status = 'final_review' WHERE id = ?").bind(VIDEO).run();
    await finalCheck(database, VIDEO, admin, { decision: "return", note: "Wrong clip" }, new Date(NOW + 2 * HOUR).toISOString(), deps);
    assert.equal(sent.length, 1);
    await attachItems(database, VIDEO);
    await submitFinal(database, VIDEO, editor, { finalUrl: "https://example.com/f2.mp4", capcutUrl: "https://example.com/capcut" }, new Date(NOW + 3 * HOUR).toISOString());
    await finalCheck(database, VIDEO, admin, { decision: "pass" }, new Date(NOW + 4 * HOUR).toISOString(), deps);
    assert.equal(sent.length, 2);
    assert.ok(sent[1]!.text.includes("2 of 3 change requests left"));
    assert.equal(await offer(), null, "a second pass is not delivery either");

    // The player approves the final video: it is delivered, so the offer opens now for 3 days at €2,500 - €1,600 = €900.
    const delivered = new Date(NOW + 5 * HOUR).toISOString();
    setClock(NOW + 5 * HOUR);
    await decidePlayerVideo(database, CONTACT, player, { decision: "approve" }, delivered, deps);
    assert.equal(sent.length, 3);
    assert.equal(sent[2]!.subject, "Pay, add a second window");
    assert.ok(sent[2]!.text.includes("Upgrade price: €900.00") && sent[2]!.text.includes("Offer ends: 03/12/2026"), sent[2]!.text);
    const stored = await offer();
    assert.deepEqual(stored && { video: stored.video_id, opened: stored.opened_at, closes: stored.closes_at, price: stored.price_minor, currency: stored.currency },
      { video: VIDEO, opened: delivered, closes: "2026-12-03T14:00:00.000Z", price: 90000, currency: "EUR" });
  } finally { await proxy.dispose(); }
});

test("email 22: not sent when the video left Player review before the send; two sends at once claim one", async () => {
  const { proxy, database, sent, deps } = await world();
  try {
    await finalCheck(database, VIDEO, admin, { decision: "pass" }, AT, { ...deps, mailer: async () => undefined });
    const eventId = (await database.prepare("SELECT id FROM player_video_events WHERE video_id = ? AND to_status = 'player_review'").bind(VIDEO).first<{ id: string }>())!.id;
    await database.prepare("DELETE FROM scheduled_sends WHERE key LIKE 'mail:22:%'").run();
    const input = { videoId: VIDEO, eventId, contactId: CONTACT, revisionCount: 0, passedAt: AT };
    const counts = await Promise.all([videoReadyMails(database, deps, input), videoReadyMails(database, deps, input)]);
    assert.equal(counts[0]! + counts[1]!, 1);
    await database.prepare("DELETE FROM scheduled_sends WHERE key LIKE 'mail:22:%'").run();
    await database.prepare("UPDATE player_videos SET status = 'done' WHERE id = ?").bind(VIDEO).run();
    assert.equal(await videoReadyMails(database, deps, input), 0, "approved before the send: nothing");
    assert.equal(sent.length, 1);
  } finally { await proxy.dispose(); }
});

test("email 23: nothing for Two Window, an upgrade already asked, no price, or a video delivered before the release", async () => {
  const pass = async (database: D1Database, deps: PlayerMailDeps) => {
    await finalCheck(database, VIDEO, admin, { decision: "pass" }, AT, { ...deps, mailer: async () => undefined });
    await decidePlayerVideo(database, CONTACT, player, { decision: "approve" }, AT, deps);
  };
  for (const [label, setup] of [
    ["two window", (database: D1Database) => database.prepare("UPDATE payment_plans SET package = 'two_window' WHERE submission_id = ?").bind(SUB).run()],
    ["asked", (database: D1Database) => database.prepare("INSERT INTO membership_upgrade_requests(submission_id, requested_at, requested_by, price_minor, currency) VALUES (?, ?, ?, 160000, 'EUR')").bind(SUB, AT, ACCOUNT).run()],
    ["earlier delivery", (database: D1Database) => database.prepare("INSERT INTO player_video_events(id, video_id, actor_id, from_status, to_status, created_at) VALUES ('old-done', ?, 'lore', 'player_review', 'done', '2026-11-01T00:00:00.000Z')").bind(VIDEO).run()],
    ["two window not dearer", (database: D1Database) => database.prepare("UPDATE plan_pathway SET two_window_minor = 160000 WHERE submission_id = ?").bind(SUB).run()],
  ] as const) {
    const { proxy, database, sent, deps, offer } = await world();
    try {
      await setup(database);
      await pass(database, deps);
      assert.deepEqual(subjects(sent), [], label);
      assert.equal(await offer(), null, `${label}: no offer stored`);
    } finally { await proxy.dispose(); }
  }
  const { proxy, database, sent, deps, offer } = await world({ oneWindowMinor: null });
  try {
    await pass(database, deps);
    assert.deepEqual(subjects(sent), [], "no price: no offer");
    assert.equal(await offer(), null);
  } finally { await proxy.dispose(); }
});

test("email 23: two runs at once store one offer and send one email", async () => {
  const { proxy, database, sent, deps, offer } = await world();
  try {
    await quietly(() => finalCheck(database, VIDEO, admin, { decision: "pass" }, AT, { ...deps, mailer: undefined }));
    await quietly(() => decidePlayerVideo(database, CONTACT, player, { decision: "approve" }, AT, { ...deps, mailer: undefined }));
    await database.prepare("DELETE FROM upgrade_offers").run();
    await database.prepare("DELETE FROM scheduled_sends WHERE key LIKE 'mail:23:%'").run();
    const eventId = (await database.prepare("SELECT id FROM player_video_events WHERE video_id = ? AND to_status = 'done'").bind(VIDEO).first<{ id: string }>())!.id;
    const counts = await Promise.all([1, 2].map(() => upgradeOfferOnDelivery(database, deps, { videoId: VIDEO, eventId, contactId: CONTACT })));
    assert.equal(counts[0]! + counts[1]!, 1);
    assert.equal(sent.filter(mail => /second window/.test(mail.subject)).length, 1);
    assert.ok(await offer());
  } finally { await proxy.dispose(); }
});

test("issue #363: the offer for 3 days (Membership card, banner with countdown, pop-up once, the request), then on day 4 all gone and a request refused", async () => {
  const { proxy, database, deps } = await world();
  try {
    await finalCheck(database, VIDEO, admin, { decision: "pass" }, AT, { ...deps, mailer: async () => undefined });
    await decidePlayerVideo(database, CONTACT, player, { decision: "approve" }, AT, deps);
    const open = await membershipState({ database, zone: "UTC", now: () => NOW + HOUR }, { id: ACCOUNT, name: "Pay Funds" });
    assert.equal(open.kind === "member" && open.view.upgrade?.offerEndsOn, "03/12/2026");
    assert.equal(open.kind === "member" && open.view.upgrade?.price, "€900.00", "Two Window minus One Window");
    const html = renderToStaticMarkup(createElement(MembershipPageView, { view: open.kind === "member" ? open.view : (undefined as never), invoicing: false }));
    assert.ok(html.includes("Offer ends 03/12/2026") && html.includes("ds-upgrade__deadline") && html.includes("€900.00"));

    // The banner while it is open; the pop-up until it was on screen once. QA of PR #387: drawing a page (the sign-in lands on `/`, which only redirects) does not use it up.
    const first = await upgradePrompt(database, ACCOUNT, NOW + HOUR);
    assert.deepEqual(first, { price: "€900.00", closesAt: "2026-12-03T09:00:00.000Z", popup: true });
    assert.deepEqual(await upgradePrompt(database, ACCOUNT, NOW + HOUR + 1), first, "a page draw alone claims nothing");
    const seen = (user: { id: string; role: string; status: string } | null, origin = ORIGIN) =>
      quietly(() => upgradePopupSeenRoute(new Request(`${ORIGIN}/api/player/membership/offer-seen`, { method: "POST", headers: { origin, host: "localhost:3000" } }), { database, now: () => NOW + 2 * HOUR }, user));
    const playerUser = { id: ACCOUNT, role: "player", status: "active" };
    assert.equal((await seen(playerUser, "https://evil.test")).status, 403, "same origin only");
    assert.equal((await seen(null)).status, 401);
    assert.equal((await seen({ id: "lore", role: "admin", status: "active" })).status, 403, "players only");
    assert.deepEqual(await (await seen(playerUser)).json(), { claimed: true }, "the pop-up on screen claims its one sight");
    assert.deepEqual(await (await seen(playerUser)).json(), { claimed: false });
    assert.deepEqual(await upgradePrompt(database, ACCOUNT, NOW + 2 * HOUR), { price: "€900.00", closesAt: "2026-12-03T09:00:00.000Z", popup: false }, "the pop-up shows once; the banner stays");
    assert.equal(await claimUpgradePopup(database, SUB, NOW + 3 * HOUR), false);

    // Day 4: no card, no banner, no pop-up, and the request is refused (409). Nothing is written.
    const day4 = NOW + 3 * 24 * HOUR + 1;
    const closed = await membershipState({ database, zone: "UTC", now: () => day4 }, { id: ACCOUNT, name: "Pay Funds" });
    assert.equal(closed.kind === "member" && closed.view.upgrade, null, "the upgrade card is gone");
    assert.equal(await upgradePrompt(database, ACCOUNT, day4), null, "no banner or pop-up");
    const refused = await requestMembershipUpgrade({ database, now: () => day4 }, { id: ACCOUNT });
    assert.deepEqual(refused, { ok: false, status: 409, error: UPGRADE_REQUEST_MESSAGES.closed });
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM membership_upgrade_requests").first<{ n: number }>())?.n, 0);

    // While it was open the request worked, at the offer's price, and then the banner goes.
    const asked = await requestMembershipUpgrade({ database, now: () => NOW + 2 * HOUR }, { id: ACCOUNT });
    assert.equal(asked.ok, true);
    assert.equal((await database.prepare("SELECT price_minor FROM membership_upgrade_requests WHERE submission_id = ?").bind(SUB).first<{ price_minor: number }>())?.price_minor, 90000);
    assert.equal(await upgradePrompt(database, ACCOUNT, NOW + 3 * HOUR), null, "no banner once requested");
  } finally { await proxy.dispose(); }
});
