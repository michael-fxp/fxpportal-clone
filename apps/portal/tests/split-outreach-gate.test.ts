import assert from "node:assert/strict";
import test from "node:test";
import type { Mail } from "../src/lib/approval-notice";
import { cvApprovedMail } from "../src/lib/cv-mail";
import { CLUB_OUTREACH_UNPAID_REFUSAL, PLAN_NOT_PAID_MESSAGE } from "../src/lib/opportunities";
import { SPLIT_NOTE } from "../src/lib/letter-header";
import { onboardReminderMail } from "../src/lib/onboard-by";
import { videoReadyMail } from "../src/lib/video-mail";
import { MAIL_SAMPLES } from "../scripts/mail-samples";
import { cvApprovedMails } from "../src/server/cv";
import type { CvMailDeps } from "../src/server/cv";
import { matchOpportunity } from "../src/server/opportunity-matches";
import { changeRequestStatus, fitContext, playerRequestRoute, requestLock } from "../src/server/opportunity-requests";
import { runOnboardByJobs } from "../src/server/payment-flow-jobs";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import type { PlayerMailDeps } from "../src/server/player-event-mail";
import { finalCheck, seedVideoSql } from "../src/server/videos";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #598 (R3.1 spec 4.7, decision D2: reverses the 25 Nov decision of #264): a player whose plan is not fully paid is never presented to clubs and cannot request opportunities.
 * Emails 20, 22 (all three) and the onboard reminder say so in the spec's words; the letter's note says outreach starts after full payment. Split sample: only the first payment made.
 */
const ZONE = "Europe/London", ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-25T10:00:00Z"), AT = new Date(NOW).toISOString();
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };

const CV_LINE = "Once your highlight video is approved and your program is fully paid, we start presenting you to clubs.";
const VIDEO_LINE = "Once your CV and video are both approved and your program is fully paid, we start presenting you to clubs.";
const ONBOARD_LINE = "Finish your details, CV and highlight footage by 27/11/2026 so your profile is ready. We start presenting you to clubs once your program is fully paid.";

async function seeded(state: SeedState) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('ed','Eddie','ed@example.test','staff','active',1)").run();
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(seedPlayerSql(state, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-27" }));
  const submission = seedSubmissionId(state), accountId = `seed-pay-${state}`, contactId = seedContactId(state);
  await database.prepare("UPDATE payment_plans SET playing_level = 'Semi Pro', offer_zone = ?, profile_json = ? WHERE submission_id = ?")
    .bind(ZONE, JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: ["ST"] }), submission).run();
  await database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status)
    VALUES ('se','SE','Semi Pro','ST','trial','2026-11-20','any',?,?,'Division 2',?, 'open')`).bind(AT, AT, JSON.stringify(["ST"])).run();
  const context = await fitContext(database, accountId, { positions: [], passports: [] }, ZONE, NOW);
  const deps = { database, zone: ZONE, now: () => NOW };
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW };
  const playerMail: PlayerMailDeps = { mailer: flow.mailer, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW };
  const cvDeps: CvMailDeps = { config: async () => { throw new Error("no GHL in tests"); }, mailer: flow.mailer, environment: "production", testRecipients: [], baseUrl: ORIGIN };
  const ask = async () => {
    const request = new Request(`${ORIGIN}/api/player/opportunities/requests`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify({ opportunityId: "se", confirmed: true }) });
    const response = await playerRequestRoute(request, deps, { id: accountId, role: "player", status: "active" }, async () => true, async () => context);
    return { status: response.status, body: await response.json() as { error?: string } };
  };
  const recordSecond = () => database.prepare("SELECT split_second_minor FROM payment_plans WHERE submission_id = ?").bind(submission).first<{ split_second_minor: number }>().then(plan =>
    database.prepare(`INSERT INTO plan_payments (id, submission_id, seq, uploaded_at, created_at, method, amount_minor, received_on, recorded_at, checked_at)
      VALUES (?,?,2,?,?,'bank_transfer',?,?,?,?)`).bind(crypto.randomUUID(), submission, AT, AT, plan!.split_second_minor, "2026-11-25", AT, AT).run());
  const cvApproved = async (at: string) => {
    await database.prepare("INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, file_key, approved_at, created_at, updated_at) VALUES (?, ?, 'Pay Player', 'own', 'approved', 'k', ?, ?, ?)")
      .bind(contactId, accountId, at, at, at).run();
    return cvApprovedMails(database, cvDeps, contactId, at);
  };
  const goLive = () => database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at").bind(submission, AT).run();
  return { ...opened, goLive, database, sent, submission, accountId, contactId, deps, flow, playerMail, cvDeps, ask, recordSecond, cvApproved };
}

test("the split lines are the spec's words, in all variants; a fully paid player keeps the standard lines", () => {
  const cv = (notFullyPaid: boolean) => cvApprovedMail({ to: "a@example.test", baseUrl: ORIGIN, notFullyPaid });
  assert.ok(cv(true).text.includes(CV_LINE) && cv(true).html.includes(CV_LINE));
  assert.ok(cv(false).text.includes("Once your highlight video is approved too, we start presenting you to clubs.") && !cv(false).text.includes("fully paid"));
  for (const revisionsLeft of [3, 2, 0]) {
    const split = videoReadyMail({ to: "a@example.test", firstName: "Ana", revisionsLeft, baseUrl: ORIGIN, notFullyPaid: true });
    assert.ok(split.text.includes(VIDEO_LINE) && split.html.includes(VIDEO_LINE), `video ready, ${revisionsLeft} change requests left`);
    assert.ok(!videoReadyMail({ to: "a@example.test", firstName: "Ana", revisionsLeft, baseUrl: ORIGIN }).text.includes("fully paid"));
  }
  const reminder = (notFullyPaid: boolean) => onboardReminderMail({ to: "a@example.test", playerName: "Ana Silva", days: 2, onboardBy: "2026-11-27", baseUrl: ORIGIN, notFullyPaid });
  assert.ok(reminder(true).text.includes(ONBOARD_LINE) && reminder(true).text.includes("Ana, 2 days left to finish onboarding."), reminder(true).text);
  assert.ok(reminder(false).text.includes("by 27/11/2026 so we can start presenting you to clubs this window. Your Window Ready score on Home shows what's left.") && !reminder(false).text.includes("fully paid"));
  assert.match(SPLIT_NOTE, /Club outreach starts only after full payment\.$/, "the letter says outreach starts after full payment");
});

test("the mail samples show the split variants", () => {
  const sample = (file: string) => MAIL_SAMPLES.find(item => item.file === file)!.mail;
  assert.ok(sample("20-cv-approved-split.html").text.includes(CV_LINE));
  for (const file of ["22-video-ready-split.html", "22-video-ready-revised-split.html", "22-video-ready-last-split.html"]) assert.ok(sample(file).text.includes(VIDEO_LINE), file);
  assert.ok(sample("x-onboard-reminder-split.html").text.includes("We start presenting you to clubs once your program is fully paid."));
});

test("split player with only the first payment: emails 20 and 22 and the onboard reminder carry the fully paid lines; requests and matching are refused; Sent to club too", async () => {
  const s = await seeded("funds_received_split");
  try {
    // Email 20.
    assert.equal(await s.cvApproved("2026-11-25T08:00:00.000Z"), 1);
    assert.ok(s.sent.at(-1)!.text.includes(CV_LINE), s.sent.at(-1)!.text);
    // Email 22: the admin's pass sends it.
    await s.database.exec(seedVideoSql({ statuses: ["final_review"], contactId: s.contactId, suffix: "m", playerName: "Pay Player", editorId: "ed" }).replaceAll("\n", " "));
    await quietly(() => finalCheck(s.database, "seed-m-final_review", { kind: "admin", id: "lore" }, { decision: "pass" }, AT, s.playerMail));
    const video = s.sent.find(mail => mail.subject.includes("highlight video is ready"))!;
    assert.ok(video.text.includes(VIDEO_LINE), video.text);
    // The onboard reminder (2 days left to the onboard-by date).
    const jobFlow = { ...s.flow, now: () => Date.parse("2026-11-25T10:00:00Z") };
    assert.equal((await quietly(() => runOnboardByJobs(jobFlow))).onboardReminders, 1);
    const reminder = s.sent.find(mail => mail.subject.includes("left to finish onboarding"))!;
    assert.ok(reminder.text.includes("highlight footage by") && reminder.text.includes("We start presenting you to clubs once your program is fully paid."), reminder.text);
    const notice = await s.database.prepare("SELECT body FROM notifications WHERE account_id = ? AND kind = 'onboard_reminder'").bind(s.accountId).first<{ body: string }>();
    assert.ok(notice!.body.includes("fully paid"));

    // The profile goes live (the reminders stop). Cannot request.
    await s.goLive();
    const refused = await s.ask();
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error, PLAN_NOT_PAID_MESSAGE);
    // Cannot be matched.
    assert.deepEqual(await quietly(() => matchOpportunity(s.flow, { id: "lore" }, s.contactId, { opportunityId: "se" })), { ok: false, status: 409, error: CLUB_OUTREACH_UNPAID_REFUSAL });
    assert.equal((await s.database.prepare("SELECT COUNT(*) AS n FROM opportunity_requests").first<{ n: number }>())!.n, 0, "no request was made");
    // An older request is not sent to the club either.
    await s.database.prepare("INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at, status_by) VALUES ('r1','se',?,'requested',?,?,?)").bind(s.accountId, AT, AT, s.accountId).run();
    assert.deepEqual(await changeRequestStatus(s.deps, { id: "lore" }, "r1", "sent_to_club"), { ok: false, status: 409, error: CLUB_OUTREACH_UNPAID_REFUSAL });
    assert.equal((await changeRequestStatus(s.deps, { id: "lore" }, "r1", "closed")).ok, true, "closing is still allowed");
    await s.database.prepare("UPDATE opportunity_requests SET status = 'requested' WHERE id = 'r1'").run();

    // Fully paid: allowed, and the standard line is used again.
    await s.recordSecond();
    assert.deepEqual(await requestLock(s.deps, s.accountId), { locked: false });
    assert.equal((await changeRequestStatus(s.deps, { id: "lore" }, "r1", "sent_to_club")).ok, true, "Sent to club once fully paid");
    await s.database.prepare("DELETE FROM opportunity_requests").run();
    assert.equal((await s.ask()).status, 200);
    assert.equal((await quietly(() => matchOpportunity(s.flow, { id: "lore" }, s.contactId, { opportunityId: "se" }))).ok, false, "already requested");
  } finally { await s.proxy.dispose(); }
});

test("a player on a full plan has the standard lines and can request", async () => {
  const s = await seeded("funds_received");
  try {
    await s.goLive();
    assert.equal(await s.cvApproved("2026-11-25T08:00:00.000Z"), 1);
    assert.ok(s.sent.at(-1)!.text.includes("Once your highlight video is approved too, we start presenting you to clubs.") && !s.sent.at(-1)!.text.includes("fully paid"));
    assert.deepEqual(await requestLock(s.deps, s.accountId), { locked: false });
    assert.equal((await s.ask()).status, 200);
  } finally { await s.proxy.dispose(); }
});
