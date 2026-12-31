import assert from "node:assert/strict";
import { REQUEST_NOTE_ANONYMISED } from "../src/lib/opportunities";
import { dashboardSummary } from "../src/server/dashboard";
import type { DashboardViewer } from "../src/server/dashboard";
import { listNotifications, markNotificationsRead } from "../src/server/notifications";
import { playerDeclineRoute } from "../src/server/opportunity-declines";
import { matchOpportunity } from "../src/server/opportunity-matches";
import { requestPreview, requestQueuePage } from "../src/server/opportunity-request-queue";
import { readQueueFilters } from "../src/lib/opportunity-request-queue";
import { adminPlayerRequests, changeRequestStatus, requestLock } from "../src/server/opportunity-requests";
import { playerAnswerRoute } from "../src/server/opportunity-responses";
import { seedContactId, seedSubmissionId } from "../src/server/payment-flow-seed";
import { postEntries } from "../src/server/payments-ledger";
import { anonymisePlayer } from "../src/server/privacy";
import { countD1Calls } from "./d1-calls";
import { ADMIN, AT, FIT, HOUR, NOTE, NOW, OWING, PLAYERS, RECRUITER, ZONE, captured, hoursAgo, patch, quietly, withWorld } from "./opportunity-requests-862-world";
import type { World } from "./opportunity-requests-862-world";

/*
 * Issue #862, the risk review: what must stay true when a player is anonymised, shares a sibling's contact, or when a write fails half way; who still reads an old alert; that
 * the preview only reads; that every note is reachable; and that a page costs the same number of reads whatever its rows. All people are made up.
 */
const files = { list: async () => ({ objects: [], truncated: false }), delete: async () => undefined } as never;
async function anonymise(w: World, accountId: string) {
  await w.run("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES (?, ?, 'open', ?)", `del-${accountId}`, accountId, AT);
  await quietly(() => anonymisePlayer({ database: w.database, files, now: () => NOW }, `del-${accountId}`, ADMIN));
}
/** What GHL's copy holds about a player: every field a request can show. */
const profile = (who: string, level: string) => JSON.stringify({ level, positions: ["GK"], passportCountry: ["France"], dateOfBirth: "2001-01-01", cvUrl: `https://files.example.test/${who}-cv.pdf`, videoUrl: `https://files.example.test/${who}-video`, tmUrl: `https://files.example.test/${who}-tm` });
const setProfile = (w: World, contactId: string, who: string, level: string) => w.run("UPDATE player_contacts SET list_json = ? WHERE contact_id = ?", profile(who, level), contactId);
const youtube = async (w: World, contactId: string, who: string) => {
  await w.run("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,created_at,updated_at) VALUES (?,?,'x','done','t','t')", `v-${who}`, contactId);
  await w.run("INSERT INTO player_video_youtube(video_id,url,set_at,set_by) VALUES (?,?,'t','admin')", `v-${who}`, `https://youtu.be/${who}`);
};
const registration = (w: World, id: string, account: string, contact: string, email: string, at: string) => w.run(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_email,player_account_id)
  VALUES (?1,?2,?2,?2,?3,?4,'{}','[]','approved','closer@example.test',?5)`, id, at, email, contact, account);

/* ---------- 1. A note and an erasure at the same time ---------- */

withWorld("review 1: a player anonymised while the Not a fit confirmation is open gets no note, checked inside the write; without a note the status can still be set", async w => {
  await w.ask("r1", FIT); await w.ask("r2", "mig");
  let raced = false;
  const database = new Proxy(w.database, { get(target, key) {
    const value = Reflect.get(target, key) as unknown;
    // The erasure lands between this change's reads and its batch.
    if (key === "batch") return async (statements: D1PreparedStatement[]) => { if (!raced) { raced = true; await anonymise(w, FIT); } return target.batch(statements); };
    return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
  } });
  const { value, lines } = await captured(() => changeRequestStatus({ ...w.deps, database }, ADMIN, "r1", "not_a_fit", NOTE));
  assert.ok(raced);
  assert.equal(await w.count("SELECT COUNT(*) n FROM opportunity_request_decisions WHERE note IS NOT NULL"), 0, "no note after the erasure");
  assert.deepEqual(value, { ok: false, status: 409, error: REQUEST_NOTE_ANONYMISED });
  assert.deepEqual([await w.statusOf("r1"), await w.decisions("r1")], ["requested", []]);
  assert.doesNotMatch(lines.join(), /Zebra/);
  assert.ok((await w.set("r1", "not_a_fit")).ok);
  assert.deepEqual((await w.decisions("r1")).map(row => row.note), [null]);
  assert.ok((await w.set("r2", "not_a_fit", NOTE)).ok, "another player is not affected");
});

/* ---------- 2. What an anonymised player's copy still holds ---------- */

withWorld("review 2: the list and the preview of an anonymised player show nothing the contact copy kept: no CV, video or Transfermarkt link, level, age, passport or position", async w => {
  await w.ask("r1", "mig"); await setProfile(w, "c-mig", "mika", "Semi Pro"); await youtube(w, "c-mig", "mika");
  await w.run("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,created_at,updated_at) VALUES ('c-mig','mig','Mika','own','approved','cv/c-mig/a.pdf','t','t')");
  const before = (await w.preview("r1"))!;
  assert.deepEqual([before.cvHref, before.videoHref, before.transfermarktHref, before.fit.level], ["https://files.example.test/mika-cv.pdf", "https://youtu.be/mika", "https://files.example.test/mika-tm", "Semi Pro"]);
  await anonymise(w, "mig");
  assert.match((await w.database.prepare("SELECT list_json FROM player_contacts WHERE contact_id = 'c-mig'").first<{ list_json: string }>())!.list_json, /mika-cv/, "the copy keeps its links");
  for (const hosted of [false, true]) {
    const after = (await w.preview("r1", hosted))!;
    assert.deepEqual([after.cvHref, after.videoHref, after.transfermarktHref, after.positions], [null, null, null, []], `hosted: ${hosted}`);
    assert.deepEqual([after.fit.level, after.fit.age, after.fit.passport], [null, null, null]);
    assert.doesNotMatch(JSON.stringify(after), /mika/i);
  }
  const row = (await w.list()).rows[0];
  assert.deepEqual([row.fit.level, row.fit.age, row.fit.passport], [null, null, null]);
  assert.doesNotMatch(JSON.stringify(row), /mika/i);
  // As on Player Detail: a file attached again after the erasure is a real one.
  await w.run("UPDATE player_cvs SET file_key = 'cv/c-mig/b.pdf' WHERE contact_id = 'c-mig'");
  assert.equal((await w.preview("r1", true))!.cvHref, "/cv/c-mig");
});

/* ---------- 3. A registration matched to a sibling's contact ---------- */

withWorld("review 3: the CV, video and fit are the player's own contact's, never those of a sibling's contact a newer registration matched; with no contact proven theirs, nothing", async w => {
  // Mika has a login link; their newer registration matched the sibling's contact by the guardian's details. Otto's (new-flow Fia's) only registration did the same.
  await w.run("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('sib','Sia Sibling','sib@example.test','player','active',1), ('solo','Solo Player','solo@example.test','player','active',1), ('shared','Shay Shared','shay@example.test','player','active',1)");
  for (const [contact, email] of [["c-sib", "sib@example.test"], ["c-solo", "solo@example.test"], ["c-family", "parent@example.test"]]) await w.run("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES (?,'','',?,'active','import','t','t')", contact, email);
  await w.run("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('sib','c-sib','admin')");
  for (const [contact, who] of [["c-mig", "mika"], ["c-sib", "sia"], ["c-solo", "solo"], ["c-family", "family"]]) { await setProfile(w, contact, who, who === "sia" || who === "family" ? "Professional" : "Amateur"); await youtube(w, contact, who); }
  await registration(w, "s-mig", "mig", "c-sib", "mig@example.test", hoursAgo(5));
  await registration(w, "s-solo", "solo", "c-solo", "solo@example.test", hoursAgo(5));
  await registration(w, "s-solo-2", "solo", "c-sib", "solo@example.test", hoursAgo(4));
  await registration(w, "s-shared", "shared", "c-family", "shay@example.test", hoursAgo(5));
  for (const account of ["mig", "solo", "shared"]) await w.ask(`r-${account}`, account);
  const rows = Object.fromEntries((await w.list()).rows.map(row => [row.id, row]));
  for (const [id, who, contact] of [["r-mig", "mika", "c-mig"], ["r-solo", "solo", "c-solo"]] as const) {
    const asked: string[] = [];
    const shown = (await requestPreview({ ...w.deps, hostedCv: async contactId => { asked.push(contactId); return false; } }, id))!;
    assert.deepEqual([shown.cvHref, shown.videoHref, shown.transfermarktHref, shown.fit.level, asked], [`https://files.example.test/${who}-cv.pdf`, `https://youtu.be/${who}`, `https://files.example.test/${who}-tm`, "Amateur", [contact]], id);
    assert.equal(rows[id].fit.level, "Amateur"); assert.equal(shown.request.contactId, contact, "the link opens the player's own page");
    assert.doesNotMatch(JSON.stringify([shown, rows[id]]), /sia|c-sib/i);
  }
  // The family's contact carries the parent's email: whose it is cannot be proven, so nothing of it shows, and the hosted CV is not even looked for.
  const unsure = (await requestPreview({ ...w.deps, hostedCv: async () => { throw new Error("not asked"); } }, "r-shared"))!;
  assert.deepEqual([unsure.cvHref, unsure.videoHref, unsure.transfermarktHref, unsure.fit.level, unsure.positions, rows["r-shared"].fit.level], [null, null, null, null, [], null]);
});

withWorld("review 3: a player whose only registration matched a sibling's login-linked contact gets no link to the sibling's page", async w => {
  await w.run("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('solo','Solo Player','solo@example.test','player','active',1)");
  await registration(w, "s-solo", "solo", "c-mig", "solo@example.test", hoursAgo(4)); await setProfile(w, "c-mig", "mika", "Professional");
  await w.ask("r-solo", "solo");
  const row = (await w.list()).rows[0], shown = (await w.preview("r-solo", true))!;
  assert.deepEqual([row.contactId, shown.request.contactId, shown.cvHref, row.fit.level], [null, null, null, null]);
  assert.doesNotMatch(JSON.stringify([row, shown]), /mika|c-mig/i);
});

/* ---------- 4. An alert outlives the access ---------- */

withWorld("review 4: request and answer alerts are read only while the account may manage opportunities: gone from the list and every unread count without Recruitment, back with it", async w => {
  await w.run("INSERT INTO notifications(id, account_id, kind, title, href, created_at) SELECT k.kind || a.id, a.id, k.kind, 'Fia Fit ' || k.kind, '/x', ? FROM account a, (SELECT 'opportunity_request_new' AS kind UNION ALL SELECT 'opportunity_answer' UNION ALL SELECT 'message') k WHERE a.id IN ('admin-1','recruit-1')", AT);
  const read = async (id: string) => { const found = await listNotifications(w.database, id); return [found.unread, found.items.map(item => item.kind).sort()]; };
  const card = async () => {
    const summary = await quietly(() => dashboardSummary({ database: w.database, zone: ZONE, now: () => NOW }, { id: RECRUITER.id, role: "staff", status: "active", hubs: ["highlight_editors"] } as unknown as DashboardViewer));
    return summary.messages.state === "data" ? summary.messages.data.figures.find(figure => figure.key === "notifications")?.value : null;
  };
  const all = [3, ["message", "opportunity_answer", "opportunity_request_new"]];
  assert.deepEqual([await read("admin-1"), await read("recruit-1"), await card()], [all, all, 3]);
  await w.run("UPDATE user_hub_access SET hub = 'highlight_editors' WHERE user_id = 'recruit-1'");
  assert.deepEqual([await read("recruit-1"), await card(), await read("admin-1")], [[1, ["message"]], 1, all]);
  assert.equal(await markNotificationsRead(w.database, "recruit-1", { all: true }), 1, "what they cannot see is not marked read");
  await w.run("UPDATE user_hub_access SET hub = 'recruitment' WHERE user_id = 'recruit-1'");
  assert.deepEqual(await read("recruit-1"), [2, all[1]]);
});

/* ---------- 5. The preview reads ---------- */

withWorld("review 5: the preview and the list write nothing, also for a player whose second payment is overdue; the lock is still named", async w => {
  await w.run("UPDATE payment_plans SET first_funds_on = '2026-10-01', funds_received_at = '2026-10-01T10:00:00Z' WHERE submission_id = ?", seedSubmissionId(PLAYERS.owing));
  await w.ask("r1", OWING);
  const { database, calls } = countD1Calls(w.database), before = await w.written();
  const shown = (await requestPreview({ ...w.deps, database, hostedCv: async () => false }, "r1"))!;
  await requestQueuePage({ ...w.deps, database }, readQueueFilters(new URLSearchParams()));
  assert.ok(shown.locks.some(lock => lock.reason === "payment_overdue"));
  assert.deepEqual(calls.filter(call => !/^(first|all) \s*(SELECT|WITH)\b/.test(call)), []);
  assert.deepEqual(await w.written(), before);
  await requestLock(w.deps, OWING);
  assert.equal(await w.count("SELECT COUNT(*) n FROM plan_events WHERE kind = 'opportunity_requests_locked'"), 1, "the player's own pages still log the lock once");
});

/* ---------- 6. Every note is reachable ---------- */

withWorld("review 6: a note on a request older than the newest 100 is on the player's record, with its request", async w => {
  await w.run("INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 130) SELECT 'o-' || i, 'SE', 'Semi Pro', 'ST', 'trial', '2026-11-24', 'any', ?1, ?1, 'Division 2', '[\"ST\"]', 'open' FROM n", AT);
  await w.ask("old", FIT, { at: hoursAgo(900) }); await w.ask("older", FIT, { opportunity: "no-closed", at: hoursAgo(950) }); await w.set("old", "not_a_fit", NOTE);
  await w.run("INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at) SELECT 'n-' || id, id, ?1, 'sent_to_club', ?2, ?2 FROM opportunities WHERE id LIKE 'o-%'", FIT, hoursAgo(3));
  const record = (await adminPlayerRequests(w.database, seedContactId(PLAYERS.fit), { zone: ZONE, now: () => NOW }))!;
  assert.deepEqual(record.notes.map(note => [note.requestId, note.note]), [["old", NOTE]]);
  assert.deepEqual([record.requests.length, record.requests.at(-1)!.id], [101, "old"], "the newest 100, and the one with a note: the card draws a note under its request");
});

/* ---------- 7. The cost of a page ---------- */

withWorld("review 7: a page of players who owe by the old ledger costs as many reads as a page of one, and each Unpaid mark is the Send to club refusal", async w => {
  // Migrated players with no balance in the copy: priced and part paid, priced and unpaid, paid in full, and a ledger with no price.
  const kinds = [["part", 1000, 400, true], ["none", 1000, 0, true], ["full", 1000, 1000, false], ["free", 0, 0, false]] as const;
  const add = async (index: number) => {
    const [kind, price, paid] = kinds[index % 4], id = `led-${index}`, submissionId = `s-${id}`;
    await w.run("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?1,?1,?2,'player','active',1)", id, `${id}@example.test`);
    await w.run("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,migrated_live_at,ghl_status,list_json) VALUES (?,'','',?,'active','import','t','t',?,'active','{}')", `c-${id}`, `${id}@example.test`, AT);
    await w.run("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES (?,?,'admin')", id, `c-${id}`);
    await registration(w, submissionId, id, `c-${id}`, `${id}@example.test`, AT);
    // An older registration's money does not count, nor does the one a correction replaced.
    await registration(w, `${submissionId}-old`, id, `c-${id}`, `${id}@example.test`, "2026-01-01T00:00:00Z");
    const common = { currency: "USD", actorUserId: "closer-1", ghlContactId: `c-${id}` };
    await postEntries(w.database, [
      { ...common, submissionId: `${submissionId}-old`, entryId: `${id}-old`, type: "price", amountMinor: 5000, at: AT },
      ...(price ? [{ ...common, submissionId, entryId: `${id}-price`, type: "price" as const, amountMinor: price, at: AT }] : []),
      ...(paid ? [{ ...common, submissionId, entryId: `${id}-pay`, type: "payment_reported" as const, amountMinor: paid, paidOn: "2026-11-01", at: AT },
        { ...common, submissionId, entryId: `${id}-ver`, type: "payment_verified" as const, relatedEntryId: `${id}-pay`, amountMinor: paid, paidOn: "2026-11-01", at: AT }] : []),
    ]);
    await w.ask(`r-${id}`, id);
    return kind;
  };
  const reads = async () => { const { database, calls } = countD1Calls(w.database); const page = await requestQueuePage({ ...w.deps, database }, readQueueFilters(new URLSearchParams("size=100"))); return { calls: calls.length, page }; };
  await add(0);
  const one = await reads();
  for (let index = 1; index < 12; index++) await add(index);
  const many = await reads();
  assert.deepEqual([one.page.rows.length, many.page.rows.length], [1, 12]);
  assert.equal(many.calls, one.calls, "the number of reads does not grow with the rows");
  for (const row of many.page.rows) {
    const index = Number(row.accountId.slice(4)), [kind, , , owes] = kinds[index % 4];
    assert.equal(row.unpaid, owes, kind);
    const sent = await w.set(row.id, "sent_to_club");
    assert.deepEqual([sent.ok, sent.ok ? "" : sent.status], owes ? [false, 409] : [true, ""], kind);
  }
});

/* ---------- 8. An answer and its bell ---------- */

const STOP_BELL = "CREATE TRIGGER stop_bell BEFORE INSERT ON notifications WHEN NEW.kind = 'opportunity_answer' BEGIN SELECT RAISE(ABORT, 'bell down'); END";
const player = { id: FIT, role: "player", status: "active" };
const answered = (w: World, id: string) => w.database.prepare("SELECT answer FROM opportunity_responses WHERE request_id = ?").bind(id).first<{ answer: string | null }>().then(row => row!.answer);
const events = (w: World) => w.count("SELECT COUNT(*) n FROM plan_events WHERE kind = 'opportunity_response_answered'");

withWorld("review 8: a decline whose bell cannot be written is not saved, so trying again saves it and rings", async w => {
  assert.ok((await quietly(() => matchOpportunity(w.flow, ADMIN, seedContactId(PLAYERS.fit), { opportunityId: "se-open" }))).ok);
  const id = (await w.database.prepare("SELECT id FROM opportunity_requests WHERE account_id = ?").bind(FIT).first<{ id: string }>())!.id;
  const decline = () => quietly(() => playerDeclineRoute(patch({ action: "decline_anyway" }), w.flow, player, id));
  await w.run(STOP_BELL);
  assert.equal((await decline()).status, 500);
  assert.deepEqual([await answered(w, id), await events(w), await w.count("SELECT COUNT(*) n FROM opportunity_declines"), await w.count("SELECT COUNT(*) n FROM player_guarantee WHERE status <> 'active'"), await w.count("SELECT COUNT(*) n FROM admin_flags")], [null, 0, 0, 0, 0]);
  await w.run("DROP TRIGGER stop_bell");
  assert.equal((await decline()).status, 200);
  assert.deepEqual((await w.notices("opportunity_answer")).map(row => row.account_id), ["admin-1", "recruit-1"]);
});

withWorld("review 8: an answer whose bell cannot be written is not saved either; two answers at the same moment save one, with one event and one bell each", async w => {
  await w.ask("r1", FIT, { status: "sent_to_club" });
  await w.run("INSERT INTO opportunity_responses(request_id, responded_at, responded_by, deadline_at) VALUES ('r1',?,'admin-1',?)", hoursAgo(1), new Date(NOW + 47 * HOUR).toISOString());
  const answer = (value = "interested") => quietly(() => playerAnswerRoute(patch({ answer: value }), w.deps, player, "r1"));
  await w.run(STOP_BELL);
  assert.equal((await answer()).status, 500);
  assert.deepEqual([await answered(w, "r1"), await events(w)], [null, 0]);
  await w.run("DROP TRIGGER stop_bell");
  const both = await Promise.all([answer(), answer()]);
  assert.deepEqual(both.map(response => response.status).sort(), [200, 409]);
  assert.deepEqual([await answered(w, "r1"), await events(w)], ["interested", 1]);
  assert.deepEqual((await w.notices("opportunity_answer")).map(row => row.account_id), ["admin-1", "recruit-1"]);
});
