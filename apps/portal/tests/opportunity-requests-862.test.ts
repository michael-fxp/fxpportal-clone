import assert from "node:assert/strict";
import test from "node:test";
import { REQUEST_ARCHIVED_REFUSAL, REQUEST_CHANGED_REFUSAL, REQUEST_CLOSED_REFUSAL, REQUEST_COMPLETED_REFUSAL, REQUEST_NOTE_REPEATED, requestAdminHref } from "../src/lib/opportunities";
import { queueParams, readQueueFilters } from "../src/lib/opportunity-request-queue";
import { playerActivity } from "../src/server/activity-log";
import { dashboardSummary } from "../src/server/dashboard";
import type { DashboardViewer } from "../src/server/dashboard";
import { playerDeclineRoute } from "../src/server/opportunity-declines";
import { matchOpportunity } from "../src/server/opportunity-matches";
import { requestPreview, requestPreviewRoute, requestQueuePage, requestQueueRoute } from "../src/server/opportunity-request-queue";
import type { RequestQueuePage } from "../src/server/opportunity-request-queue";
import { adminPlayerRequests, changeRequestStatus, fitContext, playerOpportunities, requestStatusRoute } from "../src/server/opportunity-requests";
import { markClubResponded, playerAnswerRoute } from "../src/server/opportunity-responses";
import { opportunityWork } from "../src/server/opportunity-work";
import { partnerSubmissions, staffPartnerSubmissions } from "../src/server/partner-opportunities";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { anonymisePlayer, exportPlayerData } from "../src/server/privacy";
import { seedTestPriceList } from "./onboarding-fixtures";
import { openPortalDb } from "./portal-db";

/*
 * Issue #862: the Player requests tab on the server. The staff decision and its staff-only note, what a request can no longer do (closed, completed player, archived opportunity),
 * the list (search, filters, pages, order), the preview, who is told and who is let in. Everything goes through the functions and routes the app calls. All people are made up.
 */
const NOW = Date.parse("2026-11-25T10:00:00Z"), HOUR = 3_600_000, ZONE = "Europe/London", ORIGIN = "http://localhost:3000", AT = "2026-11-18T02:00:00Z";
const NOTE = "Zebra-note: too slow for this club";
const user = (id: string, role: string, extra: Record<string, unknown> = {}) => ({ id, name: id, email: `${id}@example.test`, role, status: "active", mustChangePassword: false, hubs: [] as string[], ...extra });
const ADMIN = user("admin-1", "admin"), RECRUITER = user("recruit-1", "staff", { hubs: ["recruitment"] });
type Session = Parameters<typeof requestPreviewRoute>[1];
const viewer = (value: ReturnType<typeof user> | null) => value as unknown as Session;
const hoursAgo = (hours: number) => new Date(NOW - hours * HOUR).toISOString();
const captured = async <T>(work: () => Promise<T>) => {
  const { error, log } = console, lines: string[] = [];
  console.error = console.log = (...parts: unknown[]) => { lines.push(parts.join(" ")); };
  try { return { value: await work(), lines }; } finally { Object.assign(console, { error, log }); }
};
const quietly = async <T>(work: () => Promise<T>) => (await captured(work)).value;
const patch = (body: unknown, origin = ORIGIN) => new Request(`${ORIGIN}/api/opportunity-requests/x`, { method: "PATCH", headers: { origin, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify(body) });

/** New-flow live strikers: "fit" paid in full, "owing" with the second payment still open. Migrated: "mig" (nothing owed) and "mig-owing" (a balance in the stored copy). */
const PLAYERS = { fit: "funds_received", owing: "funds_received_split" } as const satisfies Record<string, SeedState>;
const FIT = `seed-pay-${PLAYERS.fit}`, OWING = `seed-pay-${PLAYERS.owing}`;

async function world() {
  const opened = await openPortalDb(), { database } = opened;
  await seedTestPriceList(database);
  const batch = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
  await batch(seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const [id, name, role, status] of [["admin-1", "Ada Admin", "admin", "active"], ["admin-off", "Gone Admin", "admin", "disabled"], ["recruit-1", "Rae Recruit", "staff", "active"], ["recruit-off", "Old Recruit", "staff", "disabled"],
    ["creative-1", "Cleo Creative", "staff", "active"], ["closer-1", "Clay Closer", "closer", "active"], ["guard-1", "Gwen Guardian", "parent", "active"], ["mig", "Mika Migrated", "player", "active"], ["mig-owing", "Otto Owing", "player", "active"]])
    await run("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,?,?,1)", id, name, `${id}@example.test`, role, status);
  await run("INSERT INTO user_hub_access(user_id, hub) VALUES ('recruit-1','recruitment'), ('recruit-off','recruitment'), ('creative-1','creatives')");
  for (const state of Object.values(PLAYERS)) {
    await batch(seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-27" }));
    const submission = seedSubmissionId(state);
    await run("UPDATE payment_plans SET playing_level = 'Semi Pro', offer_zone = ?, profile_json = ? WHERE submission_id = ?", ZONE, JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: ["ST"] }), submission);
    await run("INSERT INTO payment_plan_extras(submission_id, profile_live_at, club_outreach_started_at) VALUES (?1, ?2, ?2) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at, club_outreach_started_at = excluded.club_outreach_started_at", submission, AT);
    await run(`INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES (?1,'','',?2,'active','portal','t','t') ON CONFLICT(contact_id) DO UPDATE SET status = 'active'`, seedContactId(state), `${state}@example.test`);
  }
  await run("UPDATE account SET name = 'Fia Fit' WHERE id = ?", FIT); await run("UPDATE account SET name = 'Uma Unpaid' WHERE id = ?", OWING);
  for (const [id, balance] of [["mig", null], ["mig-owing", { totalMinor: 500000, paidMinor: 100000, dueOn: "2026-12-01" }]] as const) {
    await run(`INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,migrated_live_at,ghl_status,list_json) VALUES (?,'M','M',?,'active','import','t','t',?,'active',?)`,
      `c-${id}`, `${id}@example.test`, AT, JSON.stringify({ level: "Amateur", ...(balance ? { balance } : {}) }));
    await run("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES (?,?,'admin')", id, `c-${id}`);
  }
  const role = (id: string, { country = "SE", division = "Division 2", status = "open", archived = false, passport = "any" } = {}) => run(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division,
    positions_json, status, archived_at) VALUES (?,?,'Semi Pro','ST','trial','2026-11-24',?,?,?,?,'["ST"]',?,?)`, id, country, passport, AT, AT, division, status, archived ? AT : null);
  await role("se-open"); await role("no-closed", { country: "NO", division: "Second League", status: "closed" }); await role("dk-arch", { country: "DK", division: "Third Tier", status: "closed", archived: true });
  /** A request as an earlier step left it. */
  const ask = async (id: string, account: string, { opportunity = "se-open", status = "requested", at = hoursAgo(1), by = null as string | null } = {}) => {
    await run("INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at, status_by, requested_by) VALUES (?,?,?,?,?,?,?,?)", id, opportunity, account, status, at, at, by ?? account, by ?? account);
    return id;
  };
  let clock = NOW;
  const flow: FlowDeps = { database, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: ZONE, now: () => clock };
  const deps = { database, zone: ZONE, now: () => clock };
  const set = (id: string, status: string, note?: string, actor: { id: string } = ADMIN) => quietly(() => changeRequestStatus(deps, actor, id, status, note));
  const statusOf = async (id: string) => (await database.prepare("SELECT status FROM opportunity_requests WHERE id = ?").bind(id).first<{ status: string }>())!.status;
  const decisions = async (id: string) => (await database.prepare("SELECT from_status, status, by_id, note FROM opportunity_request_decisions WHERE request_id = ? ORDER BY at, rowid").bind(id).all<{ from_status: string; status: string; by_id: string; note: string | null }>()).results;
  const notices = async (kind: string) => (await database.prepare("SELECT account_id, title, body, href FROM notifications WHERE kind = ? ORDER BY account_id").bind(kind).all<{ account_id: string; title: string; body: string | null; href: string }>()).results;
  const count = async (sql: string) => (await database.prepare(sql).first<{ n: number }>())!.n;
  /** Everything a status change writes: nothing of it may move on a refusal. */
  const written = async () => Object.fromEntries(await Promise.all(["opportunity_request_decisions", "plan_events", "notifications", "opportunity_responses", "opportunity_request_pauses"].map(async table => [table, await count(`SELECT COUNT(*) n FROM ${table}`)] as const)));
  const list = (query = "") => requestQueuePage(deps, readQueueFilters(new URLSearchParams(query)));
  const ids = async (query = "") => (await list(query)).rows.map(row => row.id);
  const preview = (id: string, hosted = false) => requestPreview({ ...deps, hostedCv: async () => hosted }, id);
  return { ...opened, database, run, role, ask, flow, deps, set, statusOf, decisions, notices, count, written, list, ids, preview, setClock: (ms: number) => { clock = ms; } };
}
const withWorld = (name: string, work: (w: Awaited<ReturnType<typeof world>>) => Promise<void>) => test(name, async () => {
  const w = await world();
  try { await work(w); } finally { await w.proxy.dispose(); }
});

/* ---------- The decision and its note ---------- */

withWorld("AC4: a Not a fit keeps its staff-only note for a new-flow and a migrated player; a blank note is none; 500 characters is the limit; no other status takes one", async w => {
  await w.ask("r-new", FIT); await w.ask("r-mig", "mig"); await w.ask("r-blank", OWING); await w.ask("r-long", "mig-owing");
  assert.deepEqual(await w.set("r-new", "not_a_fit", `  ${NOTE}  `), { ok: true, paused: false });
  assert.deepEqual(await w.set("r-mig", "not_a_fit", NOTE, RECRUITER), { ok: true, paused: false });
  assert.deepEqual(await w.set("r-blank", "not_a_fit", "   "), { ok: true, paused: false });
  assert.deepEqual(await w.decisions("r-new"), [{ from_status: "requested", status: "not_a_fit", by_id: "admin-1", note: NOTE }]);
  assert.deepEqual(await w.decisions("r-mig"), [{ from_status: "requested", status: "not_a_fit", by_id: "recruit-1", note: NOTE }], "a migrated player has no submission, and the note is kept all the same");
  assert.deepEqual((await w.decisions("r-blank"))[0].note, null);
  const before = await w.written();
  for (const [status, note] of [["not_a_fit", "x".repeat(501)], ["sent_to_club", NOTE], ["closed", NOTE]] as const) {
    const refused = await w.set("r-long", status, note);
    assert.ok(!refused.ok && refused.status === 400, status);
  }
  const wrongType = await quietly(() => changeRequestStatus(w.deps, ADMIN, "r-long", "not_a_fit", { text: NOTE }));
  assert.ok(!wrongType.ok && wrongType.status === 400, "not a text");
  assert.deepEqual([await w.statusOf("r-long"), await w.written()], ["requested", before], "a refused note changes nothing");
  assert.ok((await w.set("r-long", "not_a_fit", "x".repeat(500))).ok);
});

withWorld("a second Not a fit with a note is refused, so the note is never dropped in silence; without a note it changes nothing", async w => {
  await w.ask("r1", FIT); await w.set("r1", "not_a_fit", NOTE);
  const before = await w.written();
  assert.deepEqual(await w.set("r1", "not_a_fit", "another"), { ok: false, status: 409, error: REQUEST_NOTE_REPEATED });
  assert.deepEqual(await w.set("r1", "not_a_fit"), { ok: true, paused: false });
  assert.deepEqual(await w.written(), before);
});

withWorld("two staff at once: one decision is written, the other is refused and records nothing", async w => {
  await w.ask("r1", FIT);
  // The other person's change lands between this one's read and its batch.
  let raced = false;
  const database = new Proxy(w.database, { get(target, key) {
    const value = Reflect.get(target, key) as unknown;
    if (key === "batch") return async (statements: D1PreparedStatement[]) => {
      if (!raced) { raced = true; await w.run("UPDATE opportunity_requests SET status = 'closed', status_at = ? WHERE id = 'r1'", new Date(NOW).toISOString()); }
      return target.batch(statements);
    };
    return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
  } });
  const before = await w.written(), { value, lines } = await captured(() => changeRequestStatus({ ...w.deps, database }, ADMIN, "r1", "not_a_fit", NOTE));
  assert.deepEqual(value, { ok: false, status: 409, error: REQUEST_CHANGED_REFUSAL });
  assert.deepEqual([await w.statusOf("r1"), await w.written()], ["closed", before], "no decision, event, notice or pause for a change that did not happen");
  assert.ok(!lines.join().includes("Zebra"));

  await w.ask("r2", "mig");
  const both = await Promise.all([w.set("r2", "not_a_fit", NOTE), w.set("r2", "closed", undefined, RECRUITER)]);
  const kept = await w.decisions("r2");
  assert.equal(kept.at(-1)!.status, await w.statusOf("r2"), "the last decision is the status the request has");
  assert.equal(kept.length, both.filter(result => result.ok).length, "one row per decision that happened");
});

withWorld("AC13: a closed request is read-only on the server: no status, no note and no Club responded; AC10, AC11: Send to club is refused for a completed player and an archived opportunity; AC12: a closed opportunity is allowed", async w => {
  await w.ask("r-closed", FIT, { status: "closed" }); await w.ask("r-arch", FIT, { opportunity: "dk-arch" }); await w.ask("r-off", FIT, { opportunity: "no-closed" }); await w.ask("r-done", "mig");
  await w.run("UPDATE player_contacts SET status = 'completed' WHERE contact_id = 'c-mig'");
  const before = await w.written();
  for (const status of ["sent_to_club", "not_a_fit"]) assert.deepEqual(await w.set("r-closed", status), { ok: false, status: 409, error: REQUEST_CLOSED_REFUSAL });
  assert.deepEqual(await quietly(() => markClubResponded(w.flow, ADMIN, "r-closed")), { ok: false, status: 409, error: REQUEST_CLOSED_REFUSAL });
  assert.deepEqual(await w.set("r-done", "sent_to_club"), { ok: false, status: 409, error: REQUEST_COMPLETED_REFUSAL });
  assert.deepEqual(await w.set("r-arch", "sent_to_club"), { ok: false, status: 409, error: REQUEST_ARCHIVED_REFUSAL });
  assert.deepEqual([await w.statusOf("r-closed"), await w.statusOf("r-done"), await w.statusOf("r-arch"), await w.written()], ["closed", "requested", "requested", before], "refused: nothing is written");
  assert.deepEqual(await w.set("r-off", "sent_to_club"), { ok: true, paused: false }, "closed, not archived: the page warns, the server allows");
  assert.ok((await w.set("r-arch", "not_a_fit")).ok && (await w.set("r-done", "closed")).ok, "the other statuses stay possible");
});

withWorld("AC18: the Unpaid mark and the Send to club refusal follow the same rule, for a new-flow and a migrated player", async w => {
  await w.ask("r-fit", FIT); await w.ask("r-owing", OWING); await w.ask("r-mig", "mig"); await w.ask("r-mig-owing", "mig-owing");
  const unpaid = Object.fromEntries((await w.list()).rows.map(row => [row.id, row.unpaid]));
  assert.deepEqual(unpaid, { "r-fit": false, "r-owing": true, "r-mig": false, "r-mig-owing": true });
  for (const [id, marked] of Object.entries(unpaid)) {
    assert.equal((await w.preview(id))!.unpaid, marked, `${id}: the preview agrees`);
    const sent = await w.set(id, "sent_to_club");
    assert.equal(sent.ok, !marked, id);
    if (!sent.ok) { assert.equal(sent.status, 409); assert.match(sent.error, /not fully paid|balance/i); assert.equal(await w.statusOf(id), "requested"); }
  }
});

withWorld("the third Not a fit since the last unpause still pauses the player, and the list counts toward it", async w => {
  await w.role("se-2"); await w.role("se-3"); await w.role("se-4");
  for (const [id, opportunity] of [["r1", "se-open"], ["r2", "se-2"], ["r3", "se-3"], ["r4", "se-4"]]) await w.ask(id, FIT, { opportunity });
  await w.set("r1", "not_a_fit"); await w.set("r2", "not_a_fit");
  const row = (await w.list()).rows.find(item => item.id === "r3")!;
  assert.deepEqual([row.mismatches, row.paused], [2, false]);
  assert.deepEqual(await w.set("r3", "not_a_fit"), { ok: true, paused: true });
  const last = await w.preview("r4");
  assert.deepEqual([last!.mismatches, last!.pause.paused, last!.pause.automatic], [3, true, true]);
});

/* ---------- Who reads the note ---------- */

withWorld("AC14, AC15, AC16: the note is on the staff preview and player record only: not in anything a player, a guardian or a partner gets, the export, the events, the bells, the staff activity or the logs", async w => {
  await w.ask("r1", FIT);
  await w.run("INSERT INTO partners(id, name, created_at, created_by, updated_at, updated_by) VALUES ('pt-1','Partner One',?1,'admin-1',?1,'admin-1')", AT);
  const { lines } = await captured(async () => {
    const response = await requestStatusRoute(patch({ status: "not_a_fit", note: NOTE }), w.flow, RECRUITER, "r1");
    assert.equal(response.status, 200); assert.doesNotMatch(await response.text(), /Zebra/);
  });
  assert.deepEqual((await w.preview("r1"))!.history.map(item => [item.title, item.by, item.note]), [["Set to Not a fit", "Rae Recruit", NOTE], ["Requested", "Fia Fit", null]]);
  const record = (await adminPlayerRequests(w.database, seedContactId(PLAYERS.fit), { zone: ZONE, now: () => NOW }))!;
  assert.deepEqual(record.notes.map(note => [note.requestId, note.note, note.by]), [["r1", NOTE, "Rae Recruit"]]);

  const context = await fitContext(w.database, FIT, { positions: ["ST"], passports: ["Brazil"] }, ZONE, NOW);
  // A guardian's pages and routes read the player's own functions with the child's account.
  const outside: Record<string, unknown> = {
    page: await playerOpportunities(w.database, FIT, context, w.deps), export: await exportPlayerData(w.database, FIT, NOW), partner: await partnerSubmissions(w.database, "pt-1"), fromPartners: await staffPartnerSubmissions(w.database),
    activity: await playerActivity(w.database, seedContactId(PLAYERS.fit), [seedSubmissionId(PLAYERS.fit)]),
    list: await w.list("view=all"),
  };
  for (const [name, value] of Object.entries(outside)) assert.doesNotMatch(JSON.stringify(value) ?? "", /Zebra/, name);
  const tables = (await w.database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'opportunity_request_decisions'").all<{ name: string }>()).results;
  for (const { name } of tables) assert.doesNotMatch(JSON.stringify((await w.database.prepare(`SELECT * FROM "${name}"`).all()).results), /Zebra/, `${name} holds no note`);
  assert.doesNotMatch(lines.join("\n"), /Zebra|Fia|@example/, "no note, name or email in the logs");
});

withWorld("AC16: a failed change, list and preview log their event name and nothing else", async w => {
  await w.ask("r1", FIT);
  const broken = new Proxy(w.database, { get(target, key) {
    const value = Reflect.get(target, key) as unknown;
    if (key === "batch") return async () => { throw new Error(`boom ${NOTE}`); };
    return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
  } });
  const dead = { prepare() { throw new Error(`boom ${NOTE}`); }, batch() { throw new Error("boom"); } } as unknown as D1Database;
  const change = await captured(() => requestStatusRoute(patch({ status: "not_a_fit", note: NOTE }), { ...w.flow, database: broken }, ADMIN, "r1"));
  assert.equal(change.value.status, 500);
  const list = await captured(() => requestQueueRoute(new Request(`${ORIGIN}/api/opportunity-requests?q=Fia`), async () => ({ database: dead }), viewer(ADMIN)));
  const preview = await captured(() => requestPreviewRoute(async () => ({ database: dead, hostedCv: async () => false }), viewer(ADMIN), "r1"));
  assert.deepEqual([list.value.status, preview.value.status], [500, 500]);
  assert.deepEqual([change, list, preview].map(result => result.lines.map(line => JSON.parse(line) as unknown)),
    [[{ event: "opportunity_request_status_failed" }], [{ event: "opportunity_queue_failed" }], [{ event: "opportunity_preview_failed" }]]);
  for (const response of [change.value, list.value, preview.value]) assert.doesNotMatch(await response.text(), /Zebra|boom/);
  assert.deepEqual(await w.decisions("r1"), []);
});

withWorld("AC17: anonymising the player erases the notes and keeps the decisions; another player's note stays", async w => {
  await w.ask("r1", FIT); await w.ask("r2", "mig"); await w.set("r1", "not_a_fit", NOTE); await w.set("r2", "not_a_fit", NOTE);
  await w.run("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('del-1', ?, 'open', ?)", FIT, AT);
  const files = { list: async () => ({ objects: [], truncated: false }), delete: async () => undefined } as never;
  await quietly(() => anonymisePlayer({ database: w.database, files, now: () => NOW }, "del-1", ADMIN));
  assert.deepEqual((await w.decisions("r1")).map(row => [row.status, row.note]), [["not_a_fit", null]]);
  assert.deepEqual((await w.decisions("r2")).map(row => row.note), [NOTE]);
});

/* ---------- The list ---------- */

withWorld("AC22: Needs action is the unanswered requests, the longest wait first; All holds every stage; the page size is 25, 50 or 100", async w => {
  await w.ask("new", FIT, { at: hoursAgo(2) }); await w.ask("old", "mig", { at: hoursAgo(70) }); await w.ask("mid", OWING, { at: hoursAgo(30) }); await w.ask("sent", "mig-owing", { status: "sent_to_club", at: hoursAgo(90) });
  assert.deepEqual(await w.ids(), ["old", "mid", "new"]);
  assert.deepEqual(await w.ids("view=all"), ["old", "mid", "new", "sent"]);
  assert.deepEqual([(await w.list()).size, (await w.list("size=50")).size, (await w.list("size=100")).size, (await w.list("size=7")).size], [25, 50, 100, 25]);
  assert.deepEqual(await opportunityWork(w.database), { requests: 3, partners: 0 }, "the tab's count is the list's total");
  assert.equal((await w.list()).total, 3);
});

withWorld("AC2: search, stage, source and country filter on the server; a stage overrides Needs action; unknown values are left out", async w => {
  await w.role("se-2", { division: "50% League" }); await w.role("se-3"); await w.role("se-4"); await w.role("se-5");
  await w.ask("asked", FIT); await w.ask("guardian", "mig", { by: "guard-1" }); await w.ask("closed", OWING, { opportunity: "no-closed", status: "closed" }); await w.ask("percent", "mig-owing", { opportunity: "se-2" });
  const answered = async (id: string, opportunity: string, deadline: string, answer: string | null) => {
    await w.ask(id, FIT, { opportunity, status: "sent_to_club" });
    await w.run("INSERT INTO opportunity_responses(request_id, responded_at, responded_by, deadline_at, answer, answered_at) VALUES (?,?,'admin-1',?,?,?)", id, hoursAgo(50), deadline, answer, answer ? hoursAgo(49) : null);
  };
  await answered("waiting", "se-3", new Date(NOW + HOUR).toISOString(), null); await answered("late", "se-4", hoursAgo(2), null); await answered("yes", "se-5", hoursAgo(2), "interested");
  await w.ask("sent", "mig", { opportunity: "se-3", status: "sent_to_club" });
  for (const [stage, id] of [["sent_to_club", "sent"], ["club_responded", "waiting"], ["no_response", "late"], ["interested", "yes"], ["closed", "closed"]]) assert.deepEqual(await w.ids(`stage=${stage}`), [id], stage);
  assert.deepEqual((await w.ids("stage=closed,interested,nonsense")).sort(), ["closed", "yes"]);
  assert.deepEqual((await w.list("view=all")).rows.filter(row => row.stage === "no_response").map(row => row.id), ["late"], "the filter and the badge agree");
  assert.deepEqual(await w.ids("view=all&source=guardian"), ["guardian"]);
  assert.deepEqual(await w.ids("view=all&country=no"), ["closed"]);
  assert.deepEqual(await w.ids("q=mika"), ["guardian"], "the player");
  assert.deepEqual(await w.ids("view=all&q=second league"), ["closed"], "the league");
  assert.deepEqual(await w.ids("view=all&q=norw"), ["closed"], "the country's name");
  assert.deepEqual(await w.ids("view=all&q=50%25"), ["percent"], "% is a character, not a wildcard");
  assert.deepEqual((await w.list("view=all")).countries, ["NO", "SE"], "only the countries that have a request, by name");
  assert.equal((await w.ids("view=all&source=nonsense&country=zzz")).length, 8);
});

withWorld("AC2: every request is reachable past 200 rows, each on one page only", async w => {
  await w.run(`INSERT INTO account(id,name,email,role,status,emailVerified) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 230) SELECT 'bulk-' || i, 'Bulk ' || i, 'bulk-' || i || '@example.test', 'player', 'active', 1 FROM n`);
  // The same moment for all, so only the id can order them.
  await w.run("INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at) SELECT 'q-' || id, 'se-open', id, 'requested', ?1, ?1 FROM account WHERE id LIKE 'bulk-%'", hoursAgo(3));
  const seen: string[] = [];
  for (let page = 1; page <= 3; page++) { const found = await w.list(`size=100&page=${page}`); assert.deepEqual([found.total, found.pages, found.page], [230, 3, page]); seen.push(...found.rows.map(row => row.id)); }
  assert.deepEqual([seen.length, new Set(seen).size], [230, 230]);
  assert.equal((await w.list("size=100&page=99")).page, 3, "a page past the end is the last one");
});

test("the filters go to the address and back, and only what differs from the start is written", () => {
  const query = "q=mika&view=all&stage=requested%2Cclosed&source=guardian&country=SE&page=2&size=50";
  const written = new URLSearchParams(Object.entries(queueParams(readQueueFilters(new URLSearchParams(query)))).filter(([, value]) => value));
  assert.equal(written.toString(), query);
  assert.deepEqual(Object.values(queueParams(readQueueFilters(new URLSearchParams("")))).filter(Boolean), []);
});

/* ---------- The preview ---------- */

withWorld("AC3, AC20, AC21: the preview opens any request by its id, whatever the filters; the CV is the hosted page or the player's own address, never the CV Review file", async w => {
  await w.ask("r1", "mig", { status: "closed", at: hoursAgo(400) });
  await w.run("UPDATE player_contacts SET list_json = json_set(list_json, '$.cvUrl', 'https://files.example.test/cv.pdf', '$.videoUrl', 'https://youtu.be/abc') WHERE contact_id = 'c-mig'");
  const hosted = (await w.preview("r1", true))!, own = (await w.preview("r1"))!;
  assert.deepEqual([hosted.cvHref, own.cvHref, own.videoHref], ["/cv/c-mig", "https://files.example.test/cv.pdf", "https://youtu.be/abc"]);
  await w.run("UPDATE player_contacts SET list_json = json_set(list_json, '$.cvUrl', 'https://portal.example.test/api/cv-review/c-mig/file') WHERE contact_id = 'c-mig'");
  assert.equal((await w.preview("r1"))!.cvHref, null);
  assert.deepEqual([own.fit.level, own.fit.minimum, own.fit.levelState], ["Amateur", "Semi Pro", "off"], "the stored level, judged by the rule matching uses");
  assert.equal(await w.preview("nope"), null);
  assert.equal(await w.preview("' OR 1=1"), null);
});

withWorld("AC19: a guardian's request names the guardian in the list, the preview and its history; the guardian's answer too", async w => {
  await w.ask("r1", FIT, { by: "guard-1" });
  const row = (await w.list()).rows[0], preview = (await w.preview("r1"))!;
  assert.deepEqual([row.source, row.guardianName, preview.request.guardianName], ["guardian", "Gwen Guardian", "Gwen Guardian"]);
  assert.equal(preview.history.at(-1)!.by, "Gwen Guardian (guardian)");
  await w.set("r1", "sent_to_club");
  assert.ok((await quietly(() => markClubResponded(w.flow, ADMIN, "r1"))).ok);
  const answered = await quietly(() => playerAnswerRoute(patch({ answer: "interested" }), w.deps, { id: FIT, actorId: "guard-1", role: "player", status: "active" }, "r1"));
  assert.equal(answered.status, 200);
  assert.deepEqual((await w.preview("r1"))!.history.filter(item => item.id === "answered").map(item => [item.title, item.by]), [["Answered Interested", "Gwen Guardian (guardian)"]]);
});

withWorld("AC23: a matched request keeps its Matched mark in every stage; the opportunity's state is on the row", async w => {
  const made = await quietly(() => matchOpportunity(w.flow, ADMIN, seedContactId(PLAYERS.fit), { opportunityId: "se-open" }));
  assert.ok(made.ok, JSON.stringify(made));
  const id = (await w.database.prepare("SELECT id FROM opportunity_requests WHERE account_id = ?").bind(FIT).first<{ id: string }>())!.id;
  const row = async () => { const found = (await w.list("view=all")).rows.find(item => item.id === id)!; return [found.stage, found.matched, found.source]; };
  assert.deepEqual(await row(), ["club_responded", true, "matched"]);
  await w.run("UPDATE opportunity_responses SET answer = 'interested', answered_at = ? WHERE request_id = ?", hoursAgo(0), id);
  assert.deepEqual(await row(), ["interested", true, "matched"]);
  for (const status of ["not_a_fit", "closed"]) { assert.ok((await w.set(id, status)).ok); assert.deepEqual(await row(), [status, true, "matched"]); }
  await w.ask("r-off", "mig", { opportunity: "no-closed" }); await w.ask("r-arch", "mig", { opportunity: "dk-arch" });
  assert.deepEqual(Object.fromEntries((await w.list("view=all")).rows.map(item => [item.id, item.opportunityState])), { [id]: "open", "r-off": "closed", "r-arch": "archived" });
});

/* ---------- Who is told, and who is let in ---------- */

withWorld("AC9, AC28: an answer rings for active admins and Recruitment staff once, and opens the request", async w => {
  await w.ask("r1", FIT, { status: "sent_to_club" });
  await w.run("INSERT INTO opportunity_responses(request_id, responded_at, responded_by, deadline_at) VALUES ('r1',?,'admin-1',?)", hoursAgo(1), new Date(NOW + 47 * HOUR).toISOString());
  const player = { id: FIT, role: "player", status: "active" };
  const answer = () => quietly(() => playerAnswerRoute(patch({ answer: "interested" }), w.deps, player, "r1"));
  await answer(); await answer();
  const href = requestAdminHref("r1"), title = "Fia Fit answered the club: Interested";
  assert.equal(href, "/opportunities?tab=requests&request=r1");
  assert.deepEqual(await w.notices("opportunity_answer"), ["admin-1", "recruit-1"].map(account_id => ({ account_id, title, body: null, href })));
});

withWorld("AC9: a matched player's Not interested rings the same way, once, without the reason; the funds review flag stays as it was", async w => {
  assert.ok((await quietly(() => matchOpportunity(w.flow, ADMIN, seedContactId(PLAYERS.fit), { opportunityId: "se-open" }))).ok);
  const id = (await w.database.prepare("SELECT id FROM opportunity_requests WHERE account_id = ?").bind(FIT).first<{ id: string }>())!.id;
  const player = { id: FIT, role: "player", status: "active" };
  const decline = () => quietly(() => playerDeclineRoute(patch({ action: "tell_us_why", reason: "injury", note: "Yak-reason in private" }), w.flow, player, id));
  const first = await decline(); await decline();
  assert.equal(first.status, 200, await first.clone().text());
  assert.deepEqual(await w.notices("opportunity_answer"), ["admin-1", "recruit-1"].map(account_id => ({ account_id, title: "Fia Fit answered the club: Not interested", body: null, href: requestAdminHref(id) })));
  assert.equal(await w.count("SELECT COUNT(*) n FROM admin_flags"), 1);
});

withWorld("AC28: the list, the preview and a status change are refused to disabled accounts and staff without the Recruitment hub; a change also needs the same origin", async w => {
  await w.ask("r1", FIT);
  const deps = async () => ({ ...w.deps, hostedCv: async () => false });
  const tries = async (who: ReturnType<typeof user> | null) => [
    (await requestQueueRoute(new Request(`${ORIGIN}/api/opportunity-requests`), deps, viewer(who))).status, (await requestPreviewRoute(deps, viewer(who), "r1")).status,
    (await quietly(() => requestStatusRoute(patch({ status: "not_a_fit" }), w.flow, who, "r1"))).status,
  ];
  for (const [name, who, statuses] of [
    ["signed out", null, [401, 401, 401]], ["a disabled admin", { ...ADMIN, status: "disabled" }, [401, 401, 401]], ["a disabled recruiter", { ...RECRUITER, status: "disabled" }, [401, 401, 401]],
    ["Creatives", user("creative-1", "staff", { hubs: ["creatives"] }), [403, 403, 403]], ["a closer", user("closer-1", "closer"), [403, 403, 403]], ["the player", user(FIT, "player"), [403, 403, 403]],
    ["a guardian", user("guard-1", "parent"), [403, 403, 403]], ["a partner", user("pt-1", "partner"), [403, 403, 403]], ["an admin who must change the password", { ...ADMIN, mustChangePassword: true }, [403, 403, 403]],
  ] as const) assert.deepEqual(await tries(who), statuses, name);
  assert.equal(await w.statusOf("r1"), "requested");
  assert.equal((await quietly(() => requestStatusRoute(patch({ status: "not_a_fit" }, "https://evil.example"), w.flow, ADMIN, "r1"))).status, 403);
  assert.deepEqual(await tries(RECRUITER), [200, 200, 200]);
  const missing = await requestPreviewRoute(deps, viewer(ADMIN), "nope");
  assert.equal(missing.status, 404);
  const response = await requestQueueRoute(new Request(`${ORIGIN}/api/opportunity-requests?view=all`), deps, viewer(RECRUITER));
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual((await response.json() as RequestQueuePage).rows.map(row => row.id), ["r1"]);
});

/* ---------- The Dashboard ---------- */

withWorld("AC6, AC27: Needs Attention lists the unanswered requests, High priority from 48 hours, and Review opens that request; the Requests card opens the filtered tab", async w => {
  await w.ask("r-late", FIT, { at: hoursAgo(48) }); await w.ask("r-new", "mig", { at: hoursAgo(47.9) }); await w.ask("r-sent", OWING, { status: "sent_to_club", at: hoursAgo(300) });
  for (const who of [{ id: ADMIN.id, role: "admin", status: "active", hubs: [] }, { id: RECRUITER.id, role: "staff", status: "active", hubs: ["recruitment"] }]) {
    const summary = await quietly(() => dashboardSummary({ database: w.database, zone: ZONE, now: () => NOW }, who as unknown as DashboardViewer));
    assert.ok(summary.attention.state === "data" && summary.requests.state === "data");
    assert.deepEqual(summary.attention.data.rows.filter(row => row.kind === "opportunity_request").map(row => [row.id, row.overdue, row.href, row.action]),
      [["request:r-late", true, requestAdminHref("r-late"), "Review"], ["request:r-new", false, requestAdminHref("r-new"), "Review"]], who.role);
    const links = summary.requests.data.figures.map(figure => figure.href);
    assert.ok(links.length > 1 && links.every(href => /^\/opportunities\?tab=requests&stage=[a-z_]+$/.test(href ?? "")), links.join(" "));
    for (const figure of summary.requests.data.figures) assert.equal((await w.list(figure.href!.split("?")[1])).total, figure.value, `${figure.label}: the figure is what the link lists`);
  }
});
