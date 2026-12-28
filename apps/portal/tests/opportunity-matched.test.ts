import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { DeclineStep, PlayerOpportunitiesView } from "../src/components/player-opportunities";
import { FlagsView } from "../src/components/flags-page";
import { OpportunityRecordCard } from "../src/components/opportunity-record-card";
import { DECLINE_STEP, GUARANTEE_LABEL, decisionMessage } from "../src/lib/opportunity-decline";
import { MAIL_SAMPLES } from "../scripts/mail-samples";
import { alertNewOpportunity, markClubResponded, playerAnswerRoute, runOpportunityJobs } from "../src/server/opportunity-responses";
import { adminPlayerRequests, changeRequestStatus, fitContext, playerOpportunities, requestOpportunity } from "../src/server/opportunity-requests";
import { requestQueuePage } from "../src/server/opportunity-request-queue";
import { readQueueFilters } from "../src/lib/opportunity-request-queue";
import { matchOpportunity, matchRoute } from "../src/server/opportunity-matches";
import { declineDecisionRoute, decideDecline, playerDeclineRoute } from "../src/server/opportunity-declines";
import { presentationStatement, readGuarantee, recordPortalPresentations, shownSentence } from "../src/server/opportunity-record";
import { listAdminFlags, resolveFlagRoute } from "../src/server/admin-flags";
import { playerActivity } from "../src/server/activity-log";
import { exportPlayerData } from "../src/server/privacy";
import { raiseMissingDeclineFlags } from "../src/server/opportunity-declines";
import { runScheduledJobs } from "../src/server/scheduled-jobs";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedContactId, seedEmail, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #593 (R3.1 spec 6.9, 7.1, 7.2): Matched for you vs Open, the permanent presentation log, the 48-hour reply window with the reminder at 42 hours, the decline step and the
 * guarantee status, the flags and the player's activity log. Everything goes through the server functions and routes the app calls, and the emails are read as the player gets them.
 */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-11-25T10:00:00Z"), HOUR = 3_600_000, ZONE = "Europe/London", ORIGIN = "http://localhost:3000";
const ADMIN = { id: "admin-1", name: "Lore", role: "admin", status: "active", mustChangePassword: false };
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error, info = console.log; console.error = () => undefined; console.log = () => undefined; try { return await work(); } finally { console.error = error; console.log = info; } };
const request = (path: string, method: string, body: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify(body) });
const router = (view: React.ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, view));

/** "fit" and "other" are live strikers (funds received); "locked" is live with the second payment overdue. */
const PLAYERS = { fit: "funds_received", other: "funds_received_split", locked: "overdue" } as const satisfies Record<string, SeedState>;
async function seeded() {
  const opened = await openPortalDb(), { database } = opened, at = "2026-11-18T02:00:00Z", sent: Mail[] = [];
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES (?,?,?,?,?,1,1)").bind(ADMIN.id, "Lore", "lore@example.test", "admin", "active"),
  ]);
  for (const [key, state] of Object.entries(PLAYERS)) {
    await run(seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-27" }));
    const submission = seedSubmissionId(state);
    await database.prepare("UPDATE payment_plans SET playing_level = 'Semi Pro', offer_zone = ?, profile_json = ? WHERE submission_id = ?")
      .bind(ZONE, JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: ["ST"] }), submission).run();
    await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at, club_outreach_started_at) VALUES (?, ?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at, club_outreach_started_at = excluded.club_outreach_started_at").bind(submission, at, at).run();
    // Fully paid means the amount is in (a stamp alone does not count): the split player has the second payment recorded in full.
    if (state === "funds_received_split") await database.prepare("INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, received_on, uploaded_at, recorded_at, checked_at, created_at) SELECT 'paid-2', submission_id, 2, 'bank_transfer', split_second_minor, '2026-11-10', ?, ?, ?, ? FROM payment_plans WHERE submission_id = ?").bind(at, at, at, at, submission).run();
    void key;
  }
  const row = (id: string, values: { status?: "open" | "closed"; division?: string; kind?: "trial" | "signing" } = {}) => database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport,
    created_at, updated_at, division, positions_json, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, "SE", "Semi Pro", "ST", values.kind ?? "trial", "2026-11-24", "any", at, at, values.division ?? "Division 2", JSON.stringify(["ST"]), values.status ?? "open").run();
  let clock = NOW, counter = 0;
  const flow: FlowDeps = { database, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: ZONE, now: () => clock, newId: () => `id-${++counter}` };
  const account = (key: keyof typeof PLAYERS) => `seed-pay-${PLAYERS[key]}`, contact = (key: keyof typeof PLAYERS) => seedContactId(PLAYERS[key]);
  const to = (key: keyof typeof PLAYERS) => sent.filter(mail => mail.to === seedEmail(PLAYERS[key]));
  const presentations = async (key: keyof typeof PLAYERS) => (await database.prepare("SELECT opportunity_id, kind, channel, first_presented_at, created_by, shown, matched_at, matched_by FROM opportunity_presentations WHERE account_id = ? ORDER BY opportunity_id")
    .bind(account(key)).all<{ opportunity_id: string; kind: string; channel: string; first_presented_at: string; created_by: string; shown: string; matched_at: string | null; matched_by: string | null }>()).results;
  const messages = async (key: keyof typeof PLAYERS) => (await database.prepare("SELECT sender_side, body FROM messages WHERE player_account_id = ? ORDER BY created_at, rowid").bind(account(key)).all<{ sender_side: string; body: string }>()).results;
  const settings = (values: Record<string, string>) => database.batch(Object.entries(values).map(([key, value]) => database.prepare("INSERT INTO portal_settings(key,value,updated_at,updated_by) VALUES (?,?,'2026-11-01T00:00:00Z','lore')").bind(key, value)));
  return { ...opened, database, sent, flow, row, account, contact, to, presentations, messages, settings, setClock: (ms: number) => { clock = ms; } };
}
type World = Awaited<ReturnType<typeof seeded>>;
const match = (s: World, key: keyof typeof PLAYERS, opportunityId: string) => quietly(() => matchOpportunity(s.flow, ADMIN, s.contact(key), { opportunityId }));
const decline = (s: World, key: keyof typeof PLAYERS, requestId: string, body: unknown, at = NOW + HOUR) =>
  quietly(() => playerDeclineRoute(request(`/api/player/opportunities/requests/${requestId}/decline`, "POST", body), { ...s.flow, now: () => at }, { id: s.account(key), role: "player", status: "active" }, requestId));
const decide = (s: World, declineId: string, decision: unknown, user: Parameters<typeof declineDecisionRoute>[2] = ADMIN, at = NOW + 2 * HOUR) =>
  quietly(() => declineDecisionRoute(request(`/api/opportunity-declines/${declineId}/decision`, "POST", { decision }), { database: s.database, now: () => at }, user, declineId));
const flagKinds = async (s: World) => { const flags = await listAdminFlags(s.database); return { open: flags.open.map(flag => flag.kind), resolved: flags.resolved.map(flag => flag.kind) }; };
const declineRow = (s: World, key: keyof typeof PLAYERS) => s.database.prepare("SELECT * FROM opportunity_declines WHERE account_id = ?").bind(s.account(key)).first<Record<string, string | null>>();

test("presentation log: the first presentation writes the row, a second way of telling the player makes it both, matched wins over open, and nothing else changes", async () => {
  const s = await seeded();
  try {
    const write = (opportunityId: string, kind: "matched" | "open", via: "email" | "portal", at: string, by = "system") =>
      presentationStatement(s.database, { opportunityId, accountId: s.account("fit"), kind, via, at, by, shown: "Sweden: Striker" }).run();
    await write("o-a", "open", "email", "2026-11-25T10:00:00.000Z");
    await write("o-a", "open", "email", "2026-11-25T11:00:00.000Z");
    assert.deepEqual((await s.presentations("fit")).map(row => [row.kind, row.channel, row.first_presented_at]), [["open", "email", "2026-11-25T10:00:00.000Z"]], "the same way again changes nothing");
    await write("o-a", "open", "portal", "2026-11-25T12:00:00.000Z");
    await write("o-a", "open", "email", "2026-11-25T13:00:00.000Z");
    assert.deepEqual((await s.presentations("fit")).map(row => [row.kind, row.channel, row.first_presented_at, row.created_by]), [["open", "both", "2026-11-25T10:00:00.000Z", "system"]], "email and portal make both; the first time and the first writer stay");
    assert.deepEqual((await s.presentations("fit")).map(row => [row.matched_at, row.matched_by]), [[null, null]], "an open row was not matched by anyone");
    await write("o-a", "matched", "portal", "2026-11-25T14:00:00.000Z", ADMIN.id);
    assert.deepEqual((await s.presentations("fit")).map(row => [row.kind, row.channel, row.created_by]), [["matched", "both", "system"]], "matched wins over open");
    // Open view first, staff match after: the row keeps the first view (time, system) and says when and by whom it was matched.
    assert.deepEqual((await s.presentations("fit")).map(row => [row.first_presented_at, row.created_by, row.matched_at, row.matched_by]),
      [["2026-11-25T10:00:00.000Z", "system", "2026-11-25T14:00:00.000Z", ADMIN.id]], "matched_at and matched_by are the match, not the first view");
    await write("o-a", "matched", "email", "2026-11-25T14:30:00.000Z", "admin-2");
    await write("o-a", "open", "portal", "2026-11-25T15:00:00.000Z");
    assert.equal((await s.presentations("fit"))[0].kind, "matched", "an open write never takes the tag away");
    assert.deepEqual((await s.presentations("fit")).map(row => [row.matched_at, row.matched_by]), [["2026-11-25T14:00:00.000Z", ADMIN.id]], "the first match stays: a later write never overwrites it");
    await write("o-b", "matched", "portal", "2026-11-25T16:00:00.000Z", ADMIN.id);
    assert.deepEqual((await s.presentations("fit")).filter(row => row.opportunity_id === "o-b").map(row => [row.first_presented_at, row.matched_at, row.matched_by]), [["2026-11-25T16:00:00.000Z", "2026-11-25T16:00:00.000Z", ADMIN.id]], "matched from the start: all the same");
    assert.equal((await s.presentations("other")).length, 0, "another player has nothing");
    assert.deepEqual((await s.presentations("fit")).map(row => row.opportunity_id), ["o-a", "o-b"]);
  } finally { await s.proxy.dispose(); }
});

test("open opportunities reach the log through the alert (notice in the portal, plus the email) and the first time the player sees it in the portal: always both once emailed", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    const counts = await quietly(() => alertNewOpportunity(s.flow, "se"));
    assert.equal(counts.alertEmails, 3, "every live striker: the fit, the other and the locked one");
    assert.deepEqual((await s.presentations("fit")).map(row => [row.opportunity_id, row.kind, row.channel, row.created_by]), [["se", "open", "both", "system"]], "the notice is the portal, the email is email");
    assert.deepEqual((await s.presentations("locked")).map(row => row.channel), ["both"], "a locked player is alerted too");
    // The player opens Opportunities: Fits me is on record as shown in the portal, once.
    const context = await fitContext(s.database, s.account("fit"), { positions: [], passports: [] }, ZONE, NOW);
    const page = await playerOpportunities(s.database, s.account("fit"), context, { zone: ZONE, now: () => NOW });
    const shown = page.fits.map(card => ({ id: card.id, shown: shownSentence(card) }));
    await recordPortalPresentations(s.database, s.account("fit"), shown, "2026-11-25T12:00:00.000Z");
    await recordPortalPresentations(s.database, s.account("fit"), shown, "2026-11-25T13:00:00.000Z");
    assert.deepEqual((await s.presentations("fit")).map(row => [row.kind, row.channel, row.first_presented_at]), [["open", "both", "2026-11-25T10:00:00.000Z"]]);
    // Staff read it on the player's page: the opportunity in words, never a club name.
    const record = (await adminPlayerRequests(s.database, s.contact("fit"), { zone: ZONE, now: () => NOW }))!.record;
    assert.deepEqual(record.presentations.map(row => [row.shown, row.kind, row.channel, row.by, row.matchedAt]), [["Sweden · Division 2: Striker · Trial", "open", "both", "System", null]]);
    assert.equal(record.guarantee.status, "active");
    const html = router(createElement(OpportunityRecordCard, { contactId: s.contact("fit"), record, canDecide: true, zone: ZONE }));
    for (const text of ["Shown to the player", "Sweden · Division 2", "Email and portal", "Open", "Active", "Match to player"]) assert.ok(html.includes(text), text);
  } finally { await s.proxy.dispose(); }
});

test("Match to player: a Sent to club request with a 48-hour window, logged as matched, the player told in the portal and by email; refused for a lock, a closed row, a missing player or a repeat", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    await s.row("shut", { status: "closed" });
    assert.deepEqual(await match(s, "fit", "nope"), { ok: false, status: 404, error: "This opportunity is not open." });
    assert.equal((await match(s, "fit", "shut")).ok, false, "a closed row");
    assert.deepEqual(await quietly(() => matchOpportunity(s.flow, ADMIN, "no-such-contact", { opportunityId: "se" })), { ok: false, status: 404, error: "This player has no portal account." });
    assert.equal((await quietly(() => matchOpportunity(s.flow, ADMIN, s.contact("fit"), {}))).ok, false, "no opportunity chosen");
    const locked = await match(s, "locked", "se");
    assert.ok(!locked.ok && locked.status === 409 && /overdue/i.test(locked.error), "the request lock applies to a match too");
    assert.equal((await s.presentations("locked")).length, 0, "a refused match leaves no record");

    const made = await match(s, "fit", "se");
    assert.ok(made.ok);
    assert.equal(made.deadlineAt, new Date(NOW + 48 * HOUR).toISOString(), "the reply window is 48 hours");
    assert.ok(made.emailed);
    const row = await s.database.prepare("SELECT status, status_by FROM opportunity_requests WHERE id = ?").bind(made.requestId).first<{ status: string; status_by: string }>();
    assert.deepEqual(row, { status: "sent_to_club", status_by: ADMIN.id });
    assert.deepEqual((await s.presentations("fit")).map(item => [item.kind, item.channel, item.created_by]), [["matched", "both", ADMIN.id]], "matched, by the team, told in the portal and by email");
    assert.deepEqual((await match(s, "fit", "se")), { ok: false, status: 409, error: "This player already has a request for this opportunity." });
    const events = await s.database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'opportunity_matched'").bind(seedSubmissionId(PLAYERS.fit)).all<{ detail_json: string }>();
    assert.equal(events.results.length, 1, "logged on the registration, once");

    // The matched email, as the player gets it: spec 6.9 word for word, no club name, no decline button.
    const [mail] = s.to("fit");
    assert.match(mail.subject, /^Ana|^[A-Za-z]+, we've matched you to an opportunity\.$/);
    assert.match(mail.html, /Matched for you/i);
    assert.match(mail.text, /We only match you to opportunities we've checked fit your level\. You decide in your portal\./);
    assert.match(mail.text, /Country: Sweden\nLeague: Division 2\nPosition: Striker\nType: Trial\nReply by: 27\/11\/2026, 10:00 your time/);
    assert.match(mail.html, /View opportunity/i);
    assert.doesNotMatch(mail.html + mail.text, /decline|not interested/i);
    assert.match(mail.text, /\/player\/opportunities\?tab=requested/);

    // The player's page: tagged Matched for you, waiting for their answer (no club has answered).
    const context = await fitContext(s.database, s.account("fit"), { positions: [], passports: [] }, ZONE, NOW);
    const page = await playerOpportunities(s.database, s.account("fit"), context, { zone: ZONE, now: () => NOW });
    assert.deepEqual([page.requested[0].matched, page.requested[0].statusLabel, page.requested[0].stage], [true, "Waiting for your answer", "club_responded"]);
    assert.equal(page.all.find(card => card.id === "se")?.matched, true);
    const html = router(createElement(PlayerOpportunitiesView, { data: page, initialTab: "requested" }));
    for (const text of ["Matched for you", "Waiting for your answer", "Tell us within 48 hours if you are interested.", ">Interested<", ">Not interested<"]) assert.ok(html.includes(text), text);
    // Staff see it on the Opportunities log and the player's page as matched.
    assert.equal((await requestQueuePage({ database: s.database, now: () => NOW }, readQueueFilters(new URLSearchParams("view=all")))).rows[0].matched, true);
    assert.equal((await adminPlayerRequests(s.database, s.contact("fit"), { zone: ZONE, now: () => NOW }))!.requests[0].stageLabel, "Matched, waiting for the player");
    // Interested on a matched opportunity is the ordinary answer: no step, no flag, the guarantee as it was.
    const yes = await playerAnswerRoute(request(`/api/player/opportunities/requests/${made.requestId}/response`, "POST", { answer: "interested" }), { database: s.database, now: () => NOW + HOUR },
      { id: s.account("fit"), role: "player", status: "active" }, made.requestId);
    assert.equal(yes.status, 200);
    assert.equal((await readGuarantee(s.database, s.account("fit"))).status, "active");
    assert.deepEqual(await flagKinds(s), { open: [], resolved: [] });
  } finally { await s.proxy.dispose(); }
});

test("Match to player route: staff with opportunities.manage only, same origin; the page's open list excludes what the player already has", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    await s.row("pl", { division: "Ekstraklasa" });
    const call = (user: Parameters<typeof matchRoute>[2], origin = ORIGIN) => quietly(() => matchRoute(new Request(`${ORIGIN}/api/players/x/opportunity-match`, {
      method: "POST", headers: { origin, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ opportunityId: "se" }) }), s.flow, user, s.contact("fit")));
    assert.equal((await call(null)).status, 401);
    assert.equal((await call({ id: "p", role: "player", status: "active" })).status, 403);
    assert.equal((await call(ADMIN, "https://evil.test")).status, 403);
    assert.equal((await call({ ...ADMIN, role: "staff", hubs: ["creatives"] } as never)).status, 403, "a Creatives hub cannot match");
    assert.equal((await call(ADMIN)).status, 200);
    assert.equal((await call(ADMIN)).status, 409, "a second match of the same opportunity");
    const record = (await adminPlayerRequests(s.database, s.contact("fit"), { zone: ZONE, now: () => NOW }))!.record;
    assert.deepEqual(record.matchable.map(item => item.id), ["pl"], "only the one not yet matched or requested");
  } finally { await s.proxy.dispose(); }
});

test("timing: the matched window is 48 hours, the reminder goes at 42 hours (6 hours left) once and says so, and the settings change both", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    const made = await match(s, "fit", "se");
    assert.ok(made.ok);
    const jobs = (ms: number) => { s.setClock(ms); return quietly(() => runOpportunityJobs(s.flow)); };
    assert.deepEqual(await jobs(NOW + 41 * HOUR + 59 * 60_000), { responseReminders: 0, responseExpiries: 0 }, "not before 42 hours");
    assert.deepEqual(await jobs(NOW + 42 * HOUR), { responseReminders: 1, responseExpiries: 0 });
    assert.deepEqual(await jobs(NOW + 43 * HOUR), { responseReminders: 0, responseExpiries: 0 }, "once");
    const reminder = s.to("fit").at(-1)!;
    assert.match(reminder.subject, /6 hours left to answer the club\.$/);
    assert.match(reminder.html, /6 hours left/i);
    assert.match(reminder.text, /Open your request and answer before 27\/11\/2026, 10:00 your time\. After that, the request closes\./);
    assert.match(reminder.html, /Answer in your portal/i);
    assert.doesNotMatch(reminder.html + reminder.text, /decline/i);
    assert.deepEqual(await jobs(NOW + 48 * HOUR), { responseReminders: 0, responseExpiries: 1 }, "the window ends at 48 hours");

    // The settings: 72 hours to reply, the reminder at 70 (2 hours left).
    await s.settings({ opportunity_reply_hours: "72", opportunity_reminder_hours: "70" });
    s.setClock(NOW);
    await s.row("pl");
    const longer = await quietly(() => matchOpportunity(s.flow, ADMIN, s.contact("other"), { opportunityId: "pl" }));
    assert.ok(longer.ok);
    assert.equal(longer.deadlineAt, new Date(NOW + 72 * HOUR).toISOString());
    assert.deepEqual(await jobs(NOW + 69 * HOUR), { responseReminders: 0, responseExpiries: 0 });
    assert.deepEqual(await jobs(NOW + 70 * HOUR), { responseReminders: 1, responseExpiries: 0 });
    assert.match(s.to("other").at(-1)!.subject, /2 hours left to answer the club\.$/);
  } finally { await s.proxy.dispose(); }
});

test("club responded (a request the player made): 48 hours, in the player's time, the email names country, league, position and type and no club", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    const fit = s.account("fit"), context = await fitContext(s.database, fit, { positions: [], passports: [] }, ZONE, NOW);
    const made = await requestOpportunity({ database: s.database, zone: ZONE, now: () => NOW }, fit, context, { opportunityId: "se", confirmed: true });
    assert.ok(made.ok);
    assert.ok((await changeRequestStatus({ database: s.database, now: () => NOW }, ADMIN, made.id, "sent_to_club")).ok);
    assert.ok((await quietly(() => markClubResponded(s.flow, ADMIN, made.id))).ok);
    const [mail] = s.to("fit");
    assert.match(mail.subject, /a club has responded\.$/);
    assert.match(mail.html, /Club response/i);
    assert.match(mail.text, /A club in Sweden, Division 2 has responded to your request for the Striker trial\. Answer in your portal by 27\/11\/2026, 10:00 your time\./);
    assert.match(mail.text, /Country: Sweden\nLeague: Division 2\nPosition: Striker\nReply by: 27\/11\/2026, 10:00 your time/);
    assert.doesNotMatch(mail.text, /Type:/, "the spec's rows for this email have no type");
    assert.deepEqual((await s.presentations("fit")).length, 0, "a club response is not a presentation: the request is the player's own");
  } finally { await s.proxy.dispose(); }
});

test("an Open opportunity has no decline step: the decline route refuses it, Not interested just passes, the guarantee never changes and nobody is flagged", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    const fit = s.account("fit"), context = await fitContext(s.database, fit, { positions: [], passports: [] }, ZONE, NOW);
    const made = await requestOpportunity({ database: s.database, zone: ZONE, now: () => NOW }, fit, context, { opportunityId: "se", confirmed: true });
    assert.ok(made.ok);
    assert.ok((await changeRequestStatus({ database: s.database, now: () => NOW }, ADMIN, made.id, "sent_to_club")).ok);
    assert.ok((await quietly(() => markClubResponded(s.flow, ADMIN, made.id))).ok);
    const refused = await decline(s, "fit", made.id, { action: "decline_anyway" });
    assert.equal(refused.status, 409);
    assert.match(((await refused.json()) as { error: string }).error, /was not matched to you/);
    assert.equal(await declineRow(s, "fit"), null);
    const passed = await playerAnswerRoute(request(`/api/player/opportunities/requests/${made.id}/response`, "POST", { answer: "not_interested" }), { database: s.database, now: () => NOW + HOUR },
      { id: fit, role: "player", status: "active" }, made.id);
    assert.equal(passed.status, 200);
    assert.deepEqual((await readGuarantee(s.database, fit)).status, "active");
    assert.deepEqual(await flagKinds(s), { open: [], resolved: [] });
    // The page of an open card offers no tag and no decline step.
    const page = await playerOpportunities(s.database, fit, context, { zone: ZONE, now: () => NOW });
    assert.equal(page.requested[0].matched, false);
    assert.doesNotMatch(router(createElement(PlayerOpportunitiesView, { data: page, initialTab: "requested" })), /Matched for you|Decline anyway/);
  } finally { await s.proxy.dispose(); }
});

test("Tell us why: the answer, a decline row and one review flag; the guarantee stays; the decision (Reason accepted) resolves the flag and messages the player; a second decision is refused", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    const made = await match(s, "fit", "se");
    assert.ok(made.ok);
    // The boundary: a reason from the four and a note are required.
    for (const body of [{}, { action: "tell_us_why" }, { action: "tell_us_why", reason: "boredom", note: "x" }, { action: "tell_us_why", reason: "injury", note: "  " }, { action: "tell_us_why", reason: "injury", note: "x".repeat(501) }]) {
      assert.equal((await decline(s, "fit", made.requestId, body)).status, 400, JSON.stringify(body).slice(0, 60));
    }
    assert.equal((await decline(s, "other", made.requestId, { action: "decline_anyway" })).status, 404, "another player's request");
    // The plain answer cannot skip the step: Not interested on a matched opportunity is refused there.
    const plain = (answer: string) => playerAnswerRoute(request(`/api/player/opportunities/requests/${made.requestId}/response`, "POST", { answer }), { database: s.database, now: () => NOW + HOUR },
      { id: s.account("fit"), role: "player", status: "active" }, made.requestId);
    const skipped = await plain("not_interested");
    assert.deepEqual([skipped.status, ((await skipped.json()) as { error: string }).error], [409, "The team matched this opportunity to you. Choose Not interested to see your options before you decline it."]);
    assert.equal(await declineRow(s, "fit"), null);
    assert.equal((await s.database.prepare("SELECT answer FROM opportunity_responses WHERE request_id = ?").bind(made.requestId).first<{ answer: string | null }>())?.answer, null, "nothing was recorded");
    const sent = await decline(s, "fit", made.requestId, { action: "tell_us_why", reason: "injury", note: "Hamstring, back in six weeks." });
    assert.deepEqual([sent.status, await sent.json()], [200, { ok: true, action: "tell_us_why", guarantee: "active" }]);
    const row = (await declineRow(s, "fit"))!;
    assert.deepEqual([row.action, row.reason, row.note, row.created_at, row.decision], ["tell_us_why", "injury", "Hamstring, back in six weeks.", new Date(NOW + HOUR).toISOString(), null]);
    assert.equal((await s.database.prepare("SELECT answer FROM opportunity_responses WHERE request_id = ?").bind(made.requestId).first<{ answer: string }>())?.answer, "not_interested");
    assert.equal((await readGuarantee(s.database, s.account("fit"))).status, "active", "the guarantee does not change until the team decides");
    assert.deepEqual(await flagKinds(s), { open: ["decline_reason_review"], resolved: [] });
    const flag = (await listAdminFlags(s.database)).open[0];
    assert.deepEqual(flag.details, ["Opportunity: Sweden · Division 2: Striker · Trial", "Reason: Injury", "Note: Hamstring, back in six weeks."], "the team reads what happened; the decline id is not shown");
    assert.equal(flag.declineId, row.id);
    assert.equal((await decline(s, "fit", made.requestId, { action: "decline_anyway" })).status, 409, "answered once");
    assert.deepEqual(await flagKinds(s), { open: ["decline_reason_review"], resolved: [] }, "raised once");

    // The Flags page offers the decision, not a bare Resolve; the Resolve route refuses a waiting decline.
    const html = renderToStaticMarkup(createElement(FlagsView, { open: [flag], resolved: [], zone: "UTC", onChanged: () => undefined }));
    assert.ok(html.includes("Reason accepted") && html.includes("Guarantee ended") && !html.includes(">Resolve<"));
    const resolve = await resolveFlagRoute(new Request(`${ORIGIN}/api/flags/${flag.id}/resolve`, { method: "POST", headers: { origin: ORIGIN, host: "localhost:3000" } }), { database: s.database, now: () => NOW }, ADMIN, flag.id);
    assert.equal(resolve.status, 409);

    // The decision: admins only; Reason accepted changes nothing; the flag resolves; the player gets the outcome in the portal.
    const declineId = row.id!;
    assert.equal((await decide(s, declineId, "reason_accepted", null)).status, 401);
    assert.equal((await decide(s, declineId, "reason_accepted", { id: "x", role: "staff", status: "active", hubs: ["recruitment"] })).status, 403, "recruitment staff cannot end a guarantee");
    assert.equal((await decide(s, declineId, "maybe")).status, 400);
    const accepted = await decide(s, declineId, "reason_accepted");
    assert.deepEqual([accepted.status, await accepted.json()], [200, { ok: true, decision: "reason_accepted", label: "Reason accepted", messaged: true }]);
    assert.equal((await readGuarantee(s.database, s.account("fit"))).status, "active", "Reason accepted: no change");
    assert.deepEqual(await flagKinds(s), { open: [], resolved: ["decline_reason_review"] });
    const decided = (await declineRow(s, "fit"))!;
    assert.deepEqual([decided.decision, decided.decided_by, decided.decided_at], ["reason_accepted", ADMIN.id, new Date(NOW + 2 * HOUR).toISOString()]);
    assert.deepEqual(await s.messages("fit"), [{ sender_side: "staff", body: decisionMessage("reason_accepted", "Sweden · Division 2: Striker · Trial") }]);
    assert.match((await s.messages("fit"))[0].body, /accepted your reason, so nothing changes with your guarantee/);
    assert.equal((await decide(s, declineId, "guarantee_ended")).status, 409, "one decision per decline");
    assert.equal((await readGuarantee(s.database, s.account("fit"))).status, "active");
    assert.equal((await s.messages("fit")).length, 1, "a refused decision sends nothing");
  } finally { await s.proxy.dispose(); }
});

test("Tell us why, then Guarantee ended: the status becomes the team's decision, with who and when, and the player is told", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    const made = await match(s, "fit", "se");
    assert.ok(made.ok);
    assert.equal((await decline(s, "fit", made.requestId, { action: "tell_us_why", reason: "other", note: "I signed elsewhere." })).status, 200);
    const declineId = (await declineRow(s, "fit"))!.id!;
    const ended = await quietly(() => decideDecline({ database: s.database, now: () => NOW + 3 * HOUR }, ADMIN, declineId, { decision: "guarantee_ended" }));
    assert.deepEqual(ended, { ok: true, decision: "guarantee_ended", messaged: true });
    const guarantee = await readGuarantee(s.database, s.account("fit"));
    assert.deepEqual(guarantee, { status: "ended_team_decision", changedAt: new Date(NOW + 3 * HOUR).toISOString(), changedBy: ADMIN.id, reason: "Guarantee ended after review: Sweden · Division 2: Striker · Trial" });
    assert.match((await s.messages("fit"))[0].body, /your guarantee has ended/);
    assert.deepEqual(await flagKinds(s), { open: [], resolved: ["decline_reason_review"] });
    const record = (await adminPlayerRequests(s.database, s.contact("fit"), { zone: ZONE, now: () => NOW }))!.record;
    assert.equal(record.guarantee.status, "ended_team_decision");
    assert.deepEqual(record.declines.map(item => [item.action, item.reason, item.decision, item.decidedBy]), [["tell_us_why", "other", "guarantee_ended", "Lore"]]);
    const html = router(createElement(OpportunityRecordCard, { contactId: s.contact("fit"), record, canDecide: true, zone: ZONE }));
    assert.ok(html.includes("Ended: team decision") && html.includes("Guarantee ended") && html.includes("I signed elsewhere."));
  } finally { await s.proxy.dispose(); }
});

test("Decline anyway: logged with its date and time, the guarantee ends at once with the spec's label, the team is flagged once, and nothing else needs deciding", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    const made = await match(s, "fit", "se");
    assert.ok(made.ok);
    const sent = await decline(s, "fit", made.requestId, { action: "decline_anyway", reason: "injury", note: "ignored" });
    assert.deepEqual([sent.status, await sent.json()], [200, { ok: true, action: "decline_anyway", guarantee: "ended_declined_matched" }]);
    const row = (await declineRow(s, "fit"))!;
    assert.deepEqual([row.action, row.reason, row.note, row.created_at, row.decision], ["decline_anyway", null, null, new Date(NOW + HOUR).toISOString(), null], "no reason, no note, the date and time");
    const guarantee = await readGuarantee(s.database, s.account("fit"));
    assert.deepEqual([guarantee.status, guarantee.changedAt, guarantee.changedBy], ["ended_declined_matched", new Date(NOW + HOUR).toISOString(), s.account("fit")]);
    assert.equal(GUARANTEE_LABEL[guarantee.status], "Ended: declined matched opportunity");
    assert.deepEqual(await flagKinds(s), { open: ["matched_opportunity_declined"], resolved: [] });
    assert.equal((await decline(s, "fit", made.requestId, { action: "decline_anyway" })).status, 409);
    assert.equal((await listAdminFlags(s.database)).open.length, 1, "flagged once");
    assert.deepEqual(await decideDecline({ database: s.database, now: () => NOW }, ADMIN, row.id!, { decision: "reason_accepted" }), { ok: false, status: 409, error: "A decline with no reason has nothing to decide: the guarantee ended when the player declined." });
    // Another player's guarantee is untouched, and the stage of the page says Not interested.
    assert.equal((await readGuarantee(s.database, s.account("other"))).status, "active");
    const context = await fitContext(s.database, s.account("fit"), { positions: [], passports: [] }, ZONE, NOW + 2 * HOUR);
    const page = await playerOpportunities(s.database, s.account("fit"), context, { zone: ZONE, now: () => NOW + 2 * HOUR });
    assert.equal(page.requested[0].statusLabel, "Not interested");
    // The team reads it on the player's page and the Flags page.
    const record = (await adminPlayerRequests(s.database, s.contact("fit"), { zone: ZONE, now: () => NOW + 2 * HOUR }))!.record;
    const html = router(createElement(OpportunityRecordCard, { contactId: s.contact("fit"), record, canDecide: true, zone: ZONE }));
    assert.ok(html.includes("Ended: declined matched opportunity") && html.includes("Declined anyway"));
    // Guarantee ended once stays the first record: a second matched decline does not rewrite it.
    await s.row("pl");
    const second = await match(s, "fit", "pl");
    assert.ok(second.ok);
    assert.equal((await decline(s, "fit", second.requestId, { action: "decline_anyway" }, NOW + 5 * HOUR)).status, 200);
    assert.equal((await readGuarantee(s.database, s.account("fit"))).changedAt, new Date(NOW + HOUR).toISOString(), "the first record stands");
    assert.equal((await listAdminFlags(s.database)).open.length, 2, "each decline is flagged");
  } finally { await s.proxy.dispose(); }
});

test("a guardian declines for their child (issue #605): the guarantee and the decline stay the child's, the guardian is the one who declined", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    const made = await match(s, "fit", "se");
    assert.ok(made.ok);
    const guardian = "parent-pat";
    const sent = await quietly(() => playerDeclineRoute(request(`/api/player/opportunities/requests/${made.requestId}/decline`, "POST", { action: "decline_anyway" }), { ...s.flow, now: () => NOW + HOUR },
      { id: s.account("fit"), actorId: guardian, role: "player", status: "active" }, made.requestId));
    assert.equal(sent.status, 200);
    const row = (await declineRow(s, "fit"))!;
    assert.deepEqual([row.account_id, row.declined_by], [s.account("fit"), guardian], "the decline is the child's, made by the guardian");
    const guarantee = await readGuarantee(s.database, s.account("fit"));
    assert.deepEqual([guarantee.status, guarantee.changedBy], ["ended_declined_matched", guardian], "the child's guarantee ends; the guardian is who ended it");
    const event = await s.database.prepare("SELECT actor_user_id FROM plan_events WHERE kind = 'opportunity_response_answered' ORDER BY rowid DESC").first<{ actor_user_id: string }>();
    assert.equal(event?.actor_user_id, guardian, "the answer's plan event names the guardian");
    assert.equal((await readGuarantee(s.database, s.account("other"))).status, "active");
  } finally { await s.proxy.dispose(); }
});

test("both actions are in the player's activity log, with the decision after the decline", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    await s.row("pl");
    const first = await match(s, "fit", "se"), second = await match(s, "fit", "pl");
    assert.ok(first.ok && second.ok);
    assert.equal((await decline(s, "fit", first.requestId, { action: "tell_us_why", reason: "plans_changed", note: "Moving abroad." })).status, 200);
    assert.equal((await decline(s, "fit", second.requestId, { action: "decline_anyway" }, NOW + 2 * HOUR)).status, 200);
    const declineId = (await s.database.prepare("SELECT id FROM opportunity_declines WHERE action = 'tell_us_why'").first<{ id: string }>())!.id;
    assert.equal((await decide(s, declineId, "reason_accepted", ADMIN, NOW + 3 * HOUR)).status, 200);
    const log = (await playerActivity(s.database, s.contact("fit"), [seedSubmissionId(PLAYERS.fit)])).filter(entry => /decline|Decline/.test(entry.title));
    assert.deepEqual(log.map(entry => [entry.title, entry.actor]), [
      ["Decline reason accepted: guarantee unchanged (Sweden · Division 2: Striker · Trial)", "Lore"],
      ["Declined a matched opportunity anyway: guarantee ended (Sweden · Division 2: Striker · Trial)", "Player"],
      ["Declined a matched opportunity and told us why: plans changed (Sweden · Division 2: Striker · Trial)", "Player"],
    ]);
    assert.ok(log.every(entry => !entry.title.includes("Moving abroad")), "the note stays out of the log");
    assert.ok((await playerActivity(s.database, s.contact("fit"), [seedSubmissionId(PLAYERS.fit)])).some(entry => entry.title === "Opportunity matched"), "the match is logged too");
  } finally { await s.proxy.dispose(); }
});

test("the decline step reads as the spec says: the two paragraphs and the two buttons, nothing else to press first", () => {
  const request = { id: "r-1", title: "Sweden · Division 2", detail: "Striker · Trial", status: "sent_to_club", statusLabel: "Waiting for your answer", stage: "club_responded", opportunityId: "se", matched: true,
    response: { respondedAt: new Date(NOW).toISOString(), deadlineAt: new Date(NOW + 48 * HOUR).toISOString(), answer: null } } as const;
  const html = router(createElement(DeclineStep, { request: request as never, onClose: () => undefined, onDone: () => undefined }));
  assert.ok(html.includes("You&#x27;re free to say no. This one was matched to you after we discussed it with you, so under the Program Terms (clause 4) declining it ends your guarantee."));
  assert.ok(html.includes("If something has changed, like an injury, your availability or your plans, tell us why and the team will review it before anything changes."));
  assert.equal(DECLINE_STEP.intro.startsWith("You're free to say no."), true);
  assert.ok(html.includes(">Tell us why<") && html.includes(">Decline anyway<"));
  assert.ok(html.indexOf(">Tell us why<") < html.indexOf(">Decline anyway<"));
});

test("the four opportunity emails keep to the spec: labels, headlines, rows, buttons; the facts are country, league, position and type; no club name and no decline button anywhere", () => {
  const sample = (file: string) => MAIL_SAMPLES.find(item => item.file === file)!.mail;
  const names = ["x-opportunity-alert-matched.html", "x-opportunity-alert-open.html", "x-opportunity-club-responded.html", "x-opportunity-reminder.html"];
  const [matched, open, responded, reminder] = names.map(sample);
  const check = (mail: Mail, parts: { label: RegExp; headline: string; button: RegExp }) => {
    assert.match(mail.html, parts.label);
    assert.equal(mail.subject, parts.headline, "the headline is the subject");
    assert.ok(mail.text.startsWith(parts.headline), "the headline leads the text");
    assert.match(mail.html, parts.button);
  };
  check(matched, { label: /MATCHED FOR YOU|Matched for you/i, headline: "Christian, we've matched you to an opportunity.", button: /View opportunity/i });
  check(open, { label: /New opportunity/i, headline: "Christian, a new opportunity is open.", button: /View opportunity/i });
  check(responded, { label: /Club response/i, headline: "Christian, a club has responded.", button: /Answer in your portal/i });
  check(reminder, { label: /6 hours left/i, headline: "Christian, 6 hours left to answer the club.", button: /Answer in your portal/i });
  assert.match(matched.text, /Country: Sweden\nLeague: Division 2\nPosition: Striker\nType: Trial\nReply by: 18\/12\/2026, 14:30 your time\n\nWe only match you to opportunities we've checked fit your level\. You decide in your portal\./);
  assert.match(open.text, /Country: Sweden\nLeague: Division 2\nPosition: Striker\nType: Trial\n\nIf you're interested, request it in your portal\./);
  assert.doesNotMatch(open.text, /Reply by/);
  assert.match(responded.text, /Answer in your portal by 18\/12\/2026, 14:30 your time\./);
  for (const name of names) {
    const mail = sample(name), all = `${mail.subject}\n${mail.html}\n${mail.text}`;
    assert.doesNotMatch(all, /decline|not interested|reject/i, `${name}: no decline button`);
    assert.doesNotMatch(all, /\b(FC|F\.C\.|United|City|Sporting|Club:)\b/, `${name}: no club name`);
    assert.equal((mail.html.match(/<h1 /g) ?? []).length, 1);
    assert.equal((mail.html.match(/padding:18px 40px/g) ?? []).length, 1, `${name}: one button`);
  }
  assert.equal(MAIL_SAMPLES.some(item => item.file === "x-opportunity-alert.html"), false, "the one alert is now two");
});

test("the open alert's in-app notice is on record by itself: with the email both, with the notice only the portal", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    const counts = await quietly(() => alertNewOpportunity({ ...s.flow, environment: undefined as never }, "se"));
    assert.deepEqual([counts.alerts, counts.alertEmails], [3, 0], "three notices, no email went out");
    assert.deepEqual((await s.presentations("fit")).map(row => [row.kind, row.channel, row.created_by, row.shown]), [["open", "portal", "system", "Sweden · Division 2: Striker · Trial"]], "notice only: portal");
    assert.equal((await s.database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE account_id = ? AND kind = 'opportunity_alert'").bind(s.account("fit")).first<{ n: number }>())?.n, 1);
  } finally { await s.proxy.dispose(); }
});

test("the log keeps what the player was shown: a later edit of the opportunity changes neither the log, the decline, the activity log nor the decision message", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    await s.row("pl");
    await quietly(() => alertNewOpportunity(s.flow, "pl"));
    const first = await match(s, "fit", "se");
    assert.ok(first.ok);
    assert.equal((await decline(s, "fit", first.requestId, { action: "tell_us_why", reason: "injury", note: "Knee." })).status, 200);
    const wordsBefore = "Sweden · Division 2: Striker · Trial";
    // Staff edit both opportunities after the fact.
    await s.database.prepare("UPDATE opportunities SET country = 'NO', division = 'Eliteserien', kind = 'signing', position = 'GK', positions_json = '[\"GK\"]'").run();
    await presentationStatement(s.database, { opportunityId: "pl", accountId: s.account("fit"), kind: "open", via: "email", at: "2026-11-25T20:00:00.000Z", by: "system", shown: "Norway · Eliteserien: Goalkeeper · Signing" }).run();
    const record = (await adminPlayerRequests(s.database, s.contact("fit"), { zone: ZONE, now: () => NOW }))!.record;
    assert.deepEqual(record.presentations.map(row => [row.opportunityId, row.shown]).sort(), [["pl", wordsBefore], ["se", wordsBefore]], "the log shows the words of the time, also for a later write of other words");
    assert.deepEqual(record.declines.map(row => row.shown), [wordsBefore]);
    const html = router(createElement(OpportunityRecordCard, { contactId: s.contact("fit"), record, canDecide: true, zone: ZONE }));
    const logHtml = html.slice(html.indexOf("Shown to the player")); // the Match to player list below it reads the live rows, as it should
    assert.ok(logHtml.includes(wordsBefore) && !logHtml.includes("Norway") && !logHtml.includes("Eliteserien"));
    const entries = (await playerActivity(s.database, s.contact("fit"), [seedSubmissionId(PLAYERS.fit)])).filter(entry => /Declined/.test(entry.title));
    assert.deepEqual(entries.map(entry => entry.title), [`Declined a matched opportunity and told us why: injury (${wordsBefore})`]);
    const declineId = (await declineRow(s, "fit"))!.id!;
    assert.equal((await decide(s, declineId, "guarantee_ended")).status, 200);
    assert.match((await s.messages("fit"))[0].body, new RegExp(wordsBefore.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.equal((await readGuarantee(s.database, s.account("fit"))).reason, `Guarantee ended after review: ${wordsBefore}`);
    assert.equal((await listAdminFlags(s.database)).resolved[0].details[0], `Opportunity: ${wordsBefore}`, "the flag holds the words of the time too");
  } finally { await s.proxy.dispose(); }
});

test("a decline whose flag was not resolved after the decision can still be resolved: Resolve works, and repeating the decision resolves it too", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    const made = await match(s, "fit", "se");
    assert.ok(made.ok);
    assert.equal((await decline(s, "fit", made.requestId, { action: "tell_us_why", reason: "other", note: "Signed elsewhere." })).status, 200);
    const declineId = (await declineRow(s, "fit"))!.id!;
    assert.equal((await decide(s, declineId, "reason_accepted")).status, 200);
    const stick = () => s.database.prepare("UPDATE admin_flags SET resolved_at = NULL, resolved_by = NULL").run();
    const resolve = (id: string) => resolveFlagRoute(new Request(`${ORIGIN}/api/flags/${id}/resolve`, { method: "POST", headers: { origin: ORIGIN, host: "localhost:3000" } }), { database: s.database, now: () => NOW }, ADMIN, id);
    // The resolve after the decision did not go through: the flag is open with its decision recorded.
    await stick();
    const [stuck] = (await listAdminFlags(s.database)).open;
    assert.equal(stuck.declineId, null, "no decision buttons: the decision is already recorded");
    assert.ok(renderToStaticMarkup(createElement(FlagsView, { open: [stuck], resolved: [], zone: "UTC", onChanged: () => undefined })).includes(">Resolve<"), "the page offers Resolve");
    assert.equal((await resolve(stuck.id)).status, 200);
    assert.deepEqual(await flagKinds(s), { open: [], resolved: ["decline_reason_review"] });
    // A repeated decision is refused, and it retries the resolve.
    await stick();
    assert.equal((await decide(s, declineId, "reason_accepted")).status, 409);
    assert.deepEqual(await flagKinds(s), { open: [], resolved: ["decline_reason_review"] });
    assert.equal((await s.messages("fit")).length, 1, "the repeat messaged nobody");
  } finally { await s.proxy.dispose(); }
});

test("a decline whose flag was never raised gets it from the cron, once: both kinds, none for a decline the team already decided, and none twice", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    await s.row("pl");
    await s.row("no");
    const [a, b, c] = [await match(s, "fit", "se"), await match(s, "fit", "pl"), await match(s, "other", "no")];
    assert.ok(a.ok && b.ok && c.ok);
    assert.equal((await decline(s, "fit", a.requestId, { action: "tell_us_why", reason: "injury", note: "Knee." })).status, 200);
    assert.equal((await decline(s, "fit", b.requestId, { action: "decline_anyway" })).status, 200);
    assert.equal((await decline(s, "other", c.requestId, { action: "tell_us_why", reason: "other", note: "Moved." })).status, 200);
    assert.equal((await decide(s, (await s.database.prepare("SELECT id FROM opportunity_declines WHERE account_id = ?").bind(s.account("other")).first<{ id: string }>())!.id, "reason_accepted")).status, 200);
    // The raise after the batch failed for all three (the Worker stopped, a database error): no flag exists.
    await s.database.prepare("DELETE FROM admin_flags").run();
    assert.deepEqual(await flagKinds(s), { open: [], resolved: [] });
    const all = await quietly(() => runScheduledJobs(s.flow));
    assert.equal(all.declineFlags, 2, "the cron raised the two that wait; the decided one needs none");
    const flags = await listAdminFlags(s.database);
    // Issue #599: the scheduled jobs also raise the overdue player's own flag (the day after the due date).
    assert.deepEqual(flags.open.map(flag => flag.kind).sort(), ["decline_reason_review", "matched_opportunity_declined", "second_payment_overdue"]);
    assert.deepEqual(flags.open.find(flag => flag.kind === "decline_reason_review")?.details, ["Opportunity: Sweden · Division 2: Striker · Trial", "Reason: Injury", "Note: Knee."]);
    assert.deepEqual(await quietly(() => raiseMissingDeclineFlags(s.flow)), { declineFlags: 0 }, "a second run raises nothing");
    assert.equal((await listAdminFlags(s.database)).open.length, 3);
  } finally { await s.proxy.dispose(); }
});

test("the privacy export has the player's presentations, declines and guarantee status, and nobody else's", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    await s.row("pl");
    await quietly(() => alertNewOpportunity(s.flow, "pl"));
    const made = await match(s, "fit", "se");
    assert.ok(made.ok);
    assert.equal((await decline(s, "fit", made.requestId, { action: "decline_anyway" })).status, 200);
    const data = (await exportPlayerData(s.database, s.account("fit"), NOW))!;
    const shown = data.opportunitiesShown as { kind: string; shown: string; channel: string; matched_at: string | null }[];
    assert.deepEqual(shown.map(row => [row.shown, row.kind, row.channel]).sort(), [["Sweden · Division 2: Striker · Trial", "matched", "both"], ["Sweden · Division 2: Striker · Trial", "open", "both"]]);
    assert.equal(shown.find(row => row.kind === "matched")?.matched_at, new Date(NOW).toISOString());
    assert.deepEqual((data.opportunityDeclines as { action: string; shown: string }[]).map(row => [row.action, row.shown]), [["decline_anyway", "Sweden · Division 2: Striker · Trial"]]);
    assert.deepEqual([(data.guarantee as { status: string }).status], ["ended_declined_matched"]);
    const other = (await exportPlayerData(s.database, s.account("locked"), NOW))!;
    assert.deepEqual([(other.opportunitiesShown as unknown[]).length, (other.opportunityDeclines as unknown[]).length, other.guarantee], [1, 0, { status: "active" }], "another player has only their own alert, and an active guarantee");
  } finally { await s.proxy.dispose(); }
});

test("open first, matched after: the row shows when and by whom it was matched, apart from the first view by the system", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    await quietly(() => alertNewOpportunity({ ...s.flow, environment: undefined as never }, "se"));
    s.setClock(NOW + 5 * HOUR);
    assert.ok((await match(s, "fit", "se")).ok);
    assert.deepEqual((await s.presentations("fit")).map(row => [row.kind, row.created_by, row.first_presented_at, row.matched_at, row.matched_by]),
      [["matched", "system", new Date(NOW).toISOString(), new Date(NOW + 5 * HOUR).toISOString(), ADMIN.id]]);
    const record = (await adminPlayerRequests(s.database, s.contact("fit"), { zone: ZONE, now: () => NOW }))!.record;
    assert.deepEqual(record.presentations.map(row => [row.by, row.matchedBy, row.matchedAt]), [["System", "Lore", new Date(NOW + 5 * HOUR).toISOString()]]);
    const html = router(createElement(OpportunityRecordCard, { contactId: s.contact("fit"), record, canDecide: true, zone: ZONE }));
    assert.ok(html.includes("Matched for you") && /Matched [^<]*· Lore/.test(html) && html.includes("System"), "the card shows the match apart from the first view");
  } finally { await s.proxy.dispose(); }
});
