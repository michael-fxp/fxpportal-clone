import assert from "node:assert/strict";
import test from "node:test";
import { TERMS_VERSION } from "../src/lib/payment-plan";
import type { Mail } from "../src/lib/approval-notice";
import { proofSenderLabel, rejectedNotice } from "../src/components/payment-plan-review";
import { actorIdOf } from "../src/lib/portal-context";
import { activityPage } from "../src/server/activity-log";
import { playerCheckinRoute, runCheckinJobs } from "../src/server/checkins";
import { cvHistoryItems } from "../src/components/cv-review-detail";
import { chooseCvForm, readCvReview } from "../src/server/cv";
import { cvUploadPrefix, importOwnCv } from "../src/server/cv-import";
import type { GhlConfig } from "../src/server/ghl";
import { listNotifications } from "../src/server/notifications";
import { playerMessagesRoute, playerReadRoute } from "../src/server/messages";
import { changeRequestStatus, fitContext, playerRequestRoute } from "../src/server/opportunity-requests";
import { markClubResponded, playerAnswerRoute } from "../src/server/opportunity-responses";
import { PARENT_PROOF_NOTICE_TITLE, evidenceRows, planAction, planReview, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { resolvePortalContext } from "../src/server/portal-context";
import type { PortalUser } from "../src/server/portal-context";
import type { SessionUser } from "../src/server/account-auth";
import { decidePlayerVideo, readPlayerVideo, submitPlayerVideo } from "../src/server/videos";
import { SAMPLE_CV_ROWS } from "./cv-import-pdfs";
import { receiptFile, seedTestPriceList } from "./onboarding-fixtures";
import { openPortalDb } from "./portal-db";

/*
 * Issue #605 (epic #606), criteria 4 and 5: a linked guardian acting for their child does what the player does (check-in, 1:1 message, opportunity request and answer, payment proof
 * and Terms, footage and its approval, CV), and every record names the guardian's own `parent` account as the one who did it while the data stays the child's. The admin activity
 * log reads "<Parent Name> (Guardian)". The same actions by the player themselves are unchanged. Local D1 and R2, a fixed clock, no network.
 */
const ORIGIN = "http://localhost:3000", NOW = Date.parse("2026-11-15T10:00:00Z"), AT = new Date(NOW).toISOString(), GUARDIAN = "Pat Parent (Guardian)";
const CHILD = "seed-pay-funds_received", UNPAID = "seed-pay-terms", SPLIT = "seed-pay-awaiting_payment_split", CONTACT = seedContactId("funds_received");
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };
const post = (path: string, body?: unknown, method = "POST") =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const session = (id: string, name: string, role: string): SessionUser => ({ id, name, email: `${id}@example.test`, role, status: "active", emailVerified: 1, hubs: [], mustChangePassword: false, isPlayerApprover: false });
const PAT = session("parent-pat", "Pat Parent", "parent"), ADMIN = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };

async function seeded() {
  const opened = await openPortalDb(), { database, files } = opened, sent: Mail[] = [];
  await seedTestPriceList(database);
  await run(database, seedSettingsSql(AT));
  for (const state of ["funds_received", "terms", "awaiting_payment_split"] as const) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30" }));
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,password_reset_required) VALUES ('parent-pat','Pat Parent','parent-pat@example.test',1,'parent','active',0,0)"),
    database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,password_reset_required,is_funds_reviewer) VALUES ('admin-1','Ada Admin','admin-1@example.test',1,'admin','active',0,0,1)"),
    database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('parent-pat', ?)").bind(CHILD),
    database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('parent-pat', ?)").bind(UNPAID),
    database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('parent-pat', ?)").bind(SPLIT),
    database.prepare("INSERT OR REPLACE INTO player_contacts (contact_id, first_name, last_name, email, status, added_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)").bind(CONTACT, "Pay", "Funds", "pay-funds-received@example.test", "active", "admin-1", AT, AT),
    database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at").bind(seedSubmissionId("funds_received"), "2026-11-01T09:00:00Z"),
    database.prepare("UPDATE payment_plans SET playing_level = 'Semi Pro', profile_json = ? WHERE submission_id = ?").bind(JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: ["ST"] }), seedSubmissionId("funds_received")),
    database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status)
      VALUES ('opp-1','SE','Semi Pro','ST','trial','2026-11-20','any',?,?,'Division 2','["ST"]','open')`).bind(AT, AT),
  ]);
  const flow: FlowDeps = { database, files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW, flowEnabled: async () => true };
  /** The player the routes serve for the guardian, picked as the cookie picks it: `resolvePortalContext` is the real boundary. */
  const guardianFor = async (childId: string): Promise<PortalUser> => {
    const portal = await resolvePortalContext(async () => database, PAT, childId);
    assert.equal(portal.kind, "context");
    return (portal as Extract<typeof portal, { kind: "context" }>).context.player;
  };
  const playerFor = (id: string, role = "player"): PortalUser => ({ ...session(id, id, role), actorId: id, actorName: id });
  const proof = async (user: PortalUser, parts: Record<string, string> = {}) => {
    const form = new FormData(); form.set("proof", receiptFile(), "proof.png"); form.set("terms", TERMS_VERSION);
    for (const [key, value] of Object.entries(parts)) form.set(key, value);
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    return quietly(() => uploadProof(new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), host: "localhost:3000", origin: ORIGIN } }), flow, user));
  };
  const log = async () => (await activityPage(database, { page: 1, size: 200 }, "UTC")).entries.map(entry => `${entry.title} | ${entry.actor}`);
  return { ...opened, database, files, flow, sent, guardianFor, playerFor, proof, log };
}

test("the guardian picks a child and is served that child as the player, with the guardian as the one who acts; the player is served as themselves", async () => {
  const s = await seeded();
  try {
    const user = await s.guardianFor(CHILD);
    assert.deepEqual([user.id, user.role, actorIdOf(user), user.actorName], [CHILD, "player", "parent-pat", "Pat Parent"]);
    assert.equal((await s.guardianFor(UNPAID)).id, UNPAID, "the other linked child");
    const own = s.playerFor(CHILD);
    assert.deepEqual([own.id, actorIdOf(own)], [CHILD, CHILD]);
  } finally { await s.proxy.dispose(); }
});

test("check-in: the guardian answers for the child; the answer is the child's, the actor is the guardian, and the log says Guardian; the player's own answer still says Player", async () => {
  const s = await seeded();
  try {
    await quietly(() => runCheckinJobs(s.flow));
    const good = { games: 2, minutes: "150", news: "New clip", needs: "" };
    const guardian = await s.guardianFor(CHILD);
    assert.equal((await playerCheckinRoute(post("/api/player/check-in", good), s.flow, guardian)).status, 200);
    const checkin = await s.database.prepare("SELECT account_id, outcome FROM checkins WHERE account_id = ?").bind(CHILD).first<{ account_id: string; outcome: string }>();
    assert.deepEqual([checkin?.account_id, checkin?.outcome], [CHILD, "answered"], "the child's check-in is answered");
    const event = await s.database.prepare("SELECT account_id, actor_id FROM checkin_events WHERE kind = 'answered'").first<{ account_id: string; actor_id: string }>();
    assert.deepEqual([event?.account_id, event?.actor_id], [CHILD, "parent-pat"]);
    assert.ok((await s.log()).includes(`Check-in answered | ${GUARDIAN}`), (await s.log()).join("; "));
    // A guardian with no usable child never reaches the route: the gate refuses it (guardian-portal-605.test.ts); another role is refused by the route as before.
    assert.equal((await playerCheckinRoute(post("/api/player/check-in", good), s.flow, ADMIN)).status, 403);
  } finally { await s.proxy.dispose(); }

  const own = await seeded();
  try {
    await quietly(() => runCheckinJobs(own.flow));
    assert.equal((await playerCheckinRoute(post("/api/player/check-in", { games: 1, minutes: "90", news: "x", needs: "" }), own.flow, own.playerFor(CHILD))).status, 200);
    assert.equal((await own.database.prepare("SELECT actor_id FROM checkin_events WHERE kind = 'answered'").first<{ actor_id: string }>())?.actor_id, CHILD);
    assert.ok((await own.log()).includes("Check-in answered | Player"));
  } finally { await own.proxy.dispose(); }
});

test("1:1 message: the guardian writes in the child's thread as themselves; the child's thread is the same, and a guardian's read marks nothing", async () => {
  const s = await seeded();
  try {
    const guardian = await s.guardianFor(CHILD);
    const sent = await playerMessagesRoute(post("/api/player/messages", { body: "Hello team, Pat here." }), { database: s.database, now: () => NOW }, guardian);
    assert.equal(sent.status, 200);
    const row = await s.database.prepare("SELECT player_account_id, sender_side, sender_account_id, sender_name, body FROM messages").first<Record<string, string>>();
    assert.deepEqual(row, { player_account_id: CHILD, sender_side: "player", sender_account_id: "parent-pat", sender_name: "Pat Parent", body: "Hello team, Pat here." });
    const thread = await (await playerMessagesRoute(post("/api/player/messages", undefined, "GET"), { database: s.database, now: () => NOW }, guardian)).json() as { messages: { body: string }[] };
    assert.deepEqual(thread.messages.map(message => message.body), ["Hello team, Pat here."], "the child's thread");
    assert.ok((await s.log()).some(line => line.endsWith(`| ${GUARDIAN}`) && /message/i.test(line)), (await s.log()).join("; "));
    // Staff reply; the guardian reading does not clear the player's unread state (the guardian's own read state is issue #604).
    await s.database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_account_id, sender_name, body, created_at) VALUES ('m-2', ?, 'staff', 'admin-1', 'Ada', 'Hi Pat', ?)").bind(CHILD, new Date(NOW + 1000).toISOString()).run();
    const unread = async () => (await (await playerMessagesRoute(post("/api/player/messages", undefined, "GET"), { database: s.database, now: () => NOW }, s.playerFor(CHILD))).json() as { unread: number }).unread;
    assert.equal(await unread(), 1);
    assert.equal((await playerReadRoute(post("/api/player/messages/read", {}), { database: s.database, now: () => NOW }, guardian)).status, 200);
    assert.equal(await unread(), 1, "still unread for the player");
    assert.equal((await playerReadRoute(post("/api/player/messages/read", {}), { database: s.database, now: () => NOW + 60_000 }, s.playerFor(CHILD))).status, 200);
    assert.equal(await unread(), 0, "the player's own read clears it");
  } finally { await s.proxy.dispose(); }
});

test("opportunities: the guardian requests one for the child and answers the club; the request is the child's, who sent it is the guardian", async () => {
  const s = await seeded();
  try {
    const guardian = await s.guardianFor(CHILD), deps = { database: s.database, zone: "UTC", now: () => NOW };
    const context = await fitContext(s.database, CHILD, { positions: [], passports: [] }, "UTC", NOW);
    const asked = await playerRequestRoute(post("/api/player/opportunities/requests", { opportunityId: "opp-1", confirmed: true }), deps, guardian, async () => true, async () => context);
    assert.equal(asked.status, 200);
    const { id } = await asked.json() as { id: string };
    const row = await s.database.prepare("SELECT account_id, status_by, requested_by FROM opportunity_requests WHERE id = ?").bind(id).first<Record<string, string>>();
    assert.deepEqual(row, { account_id: CHILD, status_by: "parent-pat", requested_by: "parent-pat" });
    assert.deepEqual((await s.database.prepare("SELECT actor_user_id FROM plan_events WHERE kind = 'opportunity_requested'").first<{ actor_user_id: string }>())?.actor_user_id, "parent-pat");
    assert.ok((await s.log()).some(line => /^Opportunity requested.*\| Pat Parent \(Guardian\)$/.test(line)), (await s.log()).join("; "));

    assert.ok((await changeRequestStatus({ database: s.database, now: () => NOW }, ADMIN, id, "sent_to_club")).ok);
    assert.ok((await quietly(() => markClubResponded(s.flow, ADMIN, id))).ok);
    const declined = await playerAnswerRoute(post(`/api/player/opportunities/requests/${id}/response`, { answer: "not_interested" }), { database: s.database, now: () => NOW }, guardian, id);
    assert.equal(declined.status, 200);
    assert.equal((await s.database.prepare("SELECT answer FROM opportunity_responses WHERE request_id = ?").bind(id).first<{ answer: string }>())?.answer, "not_interested");
    assert.equal((await s.database.prepare("SELECT actor_user_id FROM plan_events WHERE kind = 'opportunity_response_answered'").first<{ actor_user_id: string }>())?.actor_user_id, "parent-pat");
    assert.ok((await s.log()).includes(`Opportunity response answered | ${GUARDIAN}`), (await s.log()).join("; "));
  } finally { await s.proxy.dispose(); }
});

test("payment: the guardian sends the child's proof with the Terms tick, as the player does; the plan is the child's, the evidence names the guardian, and the proof is theirs", async () => {
  const s = await seeded();
  try {
    const guardian = await s.guardianFor(UNPAID);
    const answer = await s.proof(guardian);
    assert.equal(answer.status, 200, JSON.stringify(await answer.clone().json().catch(() => null)));
    const submission = seedSubmissionId("terms");
    assert.equal((await s.database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(submission).first<{ status: string }>())?.status, "proof_uploaded", "the child's plan moved");
    assert.equal((await s.database.prepare("SELECT uploaded_by FROM plan_payments WHERE submission_id = ? AND seq = 1").bind(submission).first<{ uploaded_by: string }>())?.uploaded_by, "parent-pat");
    assert.equal((await s.database.prepare("SELECT terms_accepted_by FROM payment_plan_extras WHERE submission_id = ?").bind(submission).first<{ terms_accepted_by: string }>())?.terms_accepted_by, "parent-pat", "the Terms were accepted by the guardian");
    const events = (await s.database.prepare("SELECT kind, actor_user_id FROM plan_events WHERE submission_id = ? AND kind IN ('proof_uploaded', 'terms_accepted') ORDER BY at, rowid").bind(submission).all<{ kind: string; actor_user_id: string }>()).results;
    assert.ok(events.length >= 2 && events.every(event => event.actor_user_id === "parent-pat"), JSON.stringify(events));
    const evidence = (await evidenceRows(s.database, submission)).map(row => `${row.kind} | ${row.actor}`);
    assert.ok(evidence.includes(`terms_accepted | ${GUARDIAN}`), evidence.join("; "));
    assert.ok((await s.log()).some(line => line.endsWith(`| ${GUARDIAN}`) && /terms|proof/i.test(line)), (await s.log()).join("; "));
  } finally { await s.proxy.dispose(); }
});

test("footage and CV: the guardian sends the child's footage and approves or asks for a revision; revisions are the player's count; the CV choice is the guardian's move on the child's CV", async () => {
  const s = await seeded();
  try {
    const guardian = await s.guardianFor(CHILD);
    const actor = { kind: "player" as const, id: guardian.id, by: guardian.actorId };
    await submitPlayerVideo(s.database, { contactId: CONTACT, name: "Pay", cvUrl: "", videoUrl: "" }, actor,
      { photos: [{ url: "https://example.test/p.jpg", fileKey: null }], clips: [{ url: "https://example.test/c.mp4", title: "Goal", timestamps: "", durationSeconds: null, fileKey: null }], onScreenLabel: "Goal", clipNote: "9" }, AT);
    const video = await s.database.prepare("SELECT id, player_name FROM player_videos WHERE ghl_contact_id = ?").bind(CONTACT).first<{ id: string }>();
    assert.ok(video, "the child's footage is stored under the child's contact");
    const submitters = (await s.database.prepare("SELECT DISTINCT actor_id FROM player_video_events WHERE video_id = ?").bind(video.id).all<{ actor_id: string }>()).results.map(row => row.actor_id);
    assert.deepEqual(submitters, ["parent-pat"], "the submission's events name the guardian");

    // The editor's work is done: the video waits for the player's review. The guardian asks for a revision, which counts against the player's limit.
    await s.database.prepare("UPDATE player_videos SET status = 'player_review', assigned_editor_id = NULL WHERE id = ?").bind(video.id).run();
    await decidePlayerVideo(s.database, CONTACT, actor, { decision: "revise", note: "Cut the second goal." }, AT);
    const after = await readPlayerVideo(s.database, CONTACT, CHILD);
    assert.equal(after?.revisions.length, 1, "the guardian's request is one of the player's revisions");
    assert.equal(after?.revisions[0].note, "Cut the second goal.");
    assert.equal(after?.revisionsLeft, 2);
    const revision = await s.database.prepare("SELECT actor_id FROM player_video_events WHERE video_id = ? AND to_status = 'revision'").bind(video.id).first<{ actor_id: string }>();
    assert.equal(revision?.actor_id, "parent-pat");
    assert.ok((await s.log()).some(line => line.endsWith(`| ${GUARDIAN}`) && /video|revision|footage/i.test(line)), (await s.log()).join("; "));

    // CV: the move is the child's CV, made by the guardian.
    const config = { token: "", locationId: "", contactType: "customer" } as GhlConfig;
    const account = { id: CHILD, email: guardian.email, name: guardian.name, actorId: guardian.actorId };
    assert.equal((await quietly(() => chooseCvForm(config, s.database, account))).status, "form_sent");
    const cv = await s.database.prepare("SELECT player_account_id, status FROM player_cvs WHERE contact_id = ?").bind(CONTACT).first<Record<string, string>>();
    assert.deepEqual(cv, { player_account_id: CHILD, status: "form_sent" });
    assert.equal((await s.database.prepare("SELECT actor_account_id FROM player_cv_events WHERE contact_id = ? AND to_status = 'form_sent'").bind(CONTACT).first<{ actor_account_id: string }>())?.actor_account_id, "parent-pat");
    assert.ok((await s.log()).some(line => line.endsWith(`| ${GUARDIAN}`) && /cv/i.test(line)), (await s.log()).join("; "));

    // The evidence export reads the guardian the same way in the CV and video rows as in the plan rows.
    await s.database.prepare("INSERT INTO player_cv_events(contact_id, actor_account_id, from_status, to_status, note, created_at) VALUES (?, 'parent-pat', 'for_review', 'approved', NULL, ?)").bind(CONTACT, AT).run();
    const rows = (await evidenceRows(s.database, seedSubmissionId("funds_received")))!;
    for (const kind of ["cv_approved", "video_revision"]) assert.equal(rows.find(row => row.kind === kind)?.actor, GUARDIAN, kind);
  } finally { await s.proxy.dispose(); }
});

test("the child's bell: a guardian's list leaves out the group chat notices, which stay with the player", async () => {
  const s = await seeded();
  try {
    for (const [id, kind, title] of [["n1", "video_ready", "Your video is ready for review"], ["n2", "group_message", "New message in Under 18s"], ["n3", "group_added", "You were added to Under 18s"]]) {
      await s.database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,NULL,?,?)").bind(id, CHILD, kind, title, "/player/home", AT).run();
    }
    await s.database.prepare("UPDATE parent_links SET created_at = '2026-11-01 00:00:00'").run();
    const guardian = await listNotifications(s.database, CHILD, 50, { guardian: "parent-pat" }), player = await listNotifications(s.database, CHILD, 50);
    assert.deepEqual(guardian.items.map(item => item.kind), ["video_ready"]);
    assert.equal(guardian.unread, 1, "the unread count leaves them out too");
    assert.deepEqual(player.items.map(item => item.kind).sort(), ["group_added", "group_message", "video_ready"]);
    assert.equal(player.unread, 3);
  } finally { await s.proxy.dispose(); }
});

test("payment, staff and mail: staff read the guardian as the sender; a rejected guardian proof emails that parent; the Terms and the second date picked with the proof are the guardian's, and the player is told once", async () => {
  const s = await seeded();
  try {
    const split = seedSubmissionId("awaiting_payment_split"), guardian = await s.guardianFor(SPLIT);
    await s.database.batch([
      s.database.prepare("UPDATE payment_plans SET terms_accepted_at = NULL, terms_version = NULL, split_due_date = NULL, schedule_json = NULL WHERE submission_id = ?").bind(split),
      s.database.prepare("INSERT INTO payment_plan_extras(submission_id, second_due_pick_required) VALUES (?, 1) ON CONFLICT(submission_id) DO UPDATE SET second_due_pick_required = 1, second_due_picked_at = NULL, second_due_picked_by = NULL, terms_accepted_by = NULL").bind(split),
    ]);
    assert.equal((await s.proof(guardian, { secondDueOn: "2026-11-15" })).status, 400, "the player's own limits on the date apply to the guardian too");
    assert.equal((await s.proof(guardian, { secondDueOn: "2026-11-20" })).status, 200);
    const plan = await s.database.prepare("SELECT x.terms_accepted_by, x.second_due_picked_by FROM payment_plan_extras x WHERE x.submission_id = ?").bind(split).first<Record<string, string>>();
    assert.deepEqual(plan, { terms_accepted_by: "parent-pat", second_due_picked_by: "parent-pat" });
    const viewer = { id: "admin-1", reviewer: true, admin: true, approver: false }, review = (await planReview(s.database, split, viewer, { zone: "UTC", nowMs: Date.now() }))!;
    assert.equal(review.payments[0].sentBy, "parent");
    assert.equal(`${proofSenderLabel(review.payments[0].sentBy)} ticked they sent`, "Parent ticked they sent");
    assert.equal(review.termsAcceptedBy, GUARDIAN);
    assert.equal(review.duePickedBy, GUARDIAN);
    assert.equal(review.events.find(event => event.kind === "proof_uploaded")?.actor, GUARDIAN, "the evidence log's By column");
    const csv = (await evidenceRows(s.database, split))!;
    for (const kind of ["proof_uploaded", "terms_accepted", "instalment_due_set"]) assert.equal(csv.find(row => row.kind === kind)?.actor, GUARDIAN, kind);
    const notices = (await s.database.prepare("SELECT title, body FROM notifications WHERE account_id = ? AND kind = 'payment_parent_proof'").bind(SPLIT).all<{ title: string; body: string }>()).results;
    assert.equal(notices.length, 1, "the player is told once");
    assert.equal(notices[0].title, PARENT_PROOF_NOTICE_TITLE);
    assert.match(notices[0].body, /accepted the Terms of Service for you/);

    // Staff reject it: the parent who sent it and the player are told why.
    const payment = (await s.database.prepare("SELECT id FROM plan_payments WHERE submission_id = ?").bind(split).first<{ id: string }>())!.id;
    s.sent.length = 0;
    const rejected = await quietly(() => planAction(new Request(`${ORIGIN}/api/approvals/${split}/plan`, { method: "POST", headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ action: "reject_proof", paymentId: payment, reason: "The reference is missing" }) }), s.flow, { ...ADMIN }, split));
    assert.equal(rejected.status, 200);
    const toParent = s.sent.filter(mail => mail.to === "parent-pat@example.test");
    assert.equal(toParent.length, 1, "the parent who sent it is told");
    assert.match(toParent[0].html ?? "", /The reference is missing\./);
    assert.ok(s.sent.some(mail => mail.to !== "parent-pat@example.test"), "the player is still told");
    assert.equal(rejectedNotice("parent"), "Proof rejected. The parent who sent it and the player were told why.");
    // No other email goes to the guardian: only the rejection above.
    assert.equal(s.sent.filter(mail => mail.to === "parent-pat@example.test").length, 1);
  } finally { await s.proxy.dispose(); }
});

test("issue #619: the CV prefill upload stores who uploaded it (the player, or the guardian) on the file and shows it in the CV history and the activity log", async () => {
  const s = await seeded();
  try {
    const guardian = await s.guardianFor(CHILD), config = { token: "", locationId: "", contactType: "customer" } as GhlConfig;
    const asGuardian = { id: CHILD, email: guardian.email, name: guardian.name, actorId: guardian.actorId }, asPlayer = { id: CHILD, email: guardian.email, name: guardian.name };
    assert.equal((await quietly(() => chooseCvForm(config, s.database, asGuardian))).status, "form_sent");
    const upload = (account: typeof asGuardian | typeof asPlayer, name: string) => quietly(() => importOwnCv(config, s.database, s.files, account, new File([new TextEncoder().encode("%PDF-1.7 sample")], name, { type: "application/pdf" }),
      { read: async () => ({ ok: true as const, rows: SAMPLE_CV_ROWS }) }));
    const stored = async () => (await s.files.list({ prefix: cvUploadPrefix(CONTACT), include: ["customMetadata"] } as R2ListOptions)).objects.map(object => ({ name: object.customMetadata?.fileName, actor: object.customMetadata?.actorId, account: object.customMetadata?.accountId })).sort((a, b) => String(a.name).localeCompare(String(b.name)));

    assert.ok((await upload(asGuardian, "guardian.pdf")).found.includes("dob"));
    await new Promise(resolve => setTimeout(resolve, 5));
    await upload(asPlayer, "player.pdf");
    assert.deepEqual(await stored(), [{ name: "guardian.pdf", actor: "parent-pat", account: CHILD }, { name: "player.pdf", actor: CHILD, account: CHILD }], "each file names who uploaded it; the data stays the child's");
    const audit = (await s.database.prepare("SELECT actor_user_id, affected_user_id FROM audit_events WHERE action = 'cv.prefill_uploaded' ORDER BY created_at, rowid").all<{ actor_user_id: string; affected_user_id: string }>()).results;
    assert.deepEqual(audit, [{ actor_user_id: "parent-pat", affected_user_id: CHILD }, { actor_user_id: CHILD, affected_user_id: CHILD }]);
    assert.equal((await s.database.prepare("SELECT status FROM player_cvs WHERE contact_id = ?").bind(CONTACT).first<{ status: string }>())?.status, "form_sent", "no CV status moved");

    const log = (await s.log()).filter(line => line.startsWith("CV uploaded to prefill the form"));
    assert.deepEqual(log.sort(), [`CV uploaded to prefill the form | ${GUARDIAN}`, "CV uploaded to prefill the form | Player"]);
    const review = (await readCvReview(s.database, CONTACT))!, titles = cvHistoryItems(review.history, NOW, review.prefillUploads).map(item => item.title);
    assert.ok(titles.includes(`CV uploaded to prefill the form by ${GUARDIAN}`), titles.join("; "));
    const child = (await s.database.prepare("SELECT name FROM account WHERE id = ?").bind(CHILD).first<{ name: string }>())!.name;
    assert.ok(titles.includes(`CV uploaded to prefill the form by ${child}`), titles.join("; "));
  } finally { await s.proxy.dispose(); }
});
