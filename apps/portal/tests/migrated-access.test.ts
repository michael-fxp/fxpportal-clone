import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PaidHomeView } from "../src/components/paid-home";
import { PlayerOpportunitiesView } from "../src/components/player-opportunities";
import { OpportunityRequestsAdminCard } from "../src/components/opportunity-requests-admin-card";
import { MIGRATED_LOCKS, UNLOCK_REASONS, UNLOCK_TITLE, migratedLockReasons } from "../src/lib/migrated-access";
import type { MigratedLockReason } from "../src/lib/migrated-access";
import { LOCKED_TITLE } from "../src/lib/opportunities";
import { MIGRATED_LIVE_STATUSES, migratedLiveSql } from "../src/lib/player-stage";
import { CONTACT_TEAM_HREF } from "../src/lib/shortlist";
import { paidHome } from "../src/server/paid-home";
import { adminPlayerRequests, fitContext, playerOpportunities, playerRequestRoute, requestLock } from "../src/server/opportunity-requests";
import { playerIsLive } from "../src/server/player-stage";
import { planGhlStatus, runSync } from "../src/server/player-sync";
import { GHL_CHANGE_REASON, runPlayerWorkflow } from "../src/server/player-workflow";
import { wizardSteps } from "../src/lib/player-wizard";
import { ACTIVE, COMPLETED, FIELDS, configFor, cookieFor, fakeGhl, ghlFetch, importWorld, ONBOARDING, openPauses, person, routeRequest, statuses, withBindings, seedPlayers } from "./player-import-fixtures";
import { PATCH as editRoute } from "../src/app/api/players/[id]/route";
import { resetFieldCache } from "../src/server/ghl";
import type { FakeGhl } from "./player-import-fixtures";
import { applyMigrationFile, openPortalDb } from "./portal-db";
import { mapPlayer, matchFieldDefs, PLAYING_LEVEL_FIELD_ID } from "../src/lib/players";
import { accountTier } from "../src/server/player-tier";
import { playerActivity } from "../src/server/activity-log";

Object.assign(globalThis, { React });

/*
 * Issue #502 PR A (epic #500): every migrated player is live (Onboarding included), Apply is locked with every reason that holds (membership Paused or Completed, no
 * approved CV, no linked video), Home lists what is missing on the "To unlock Apply" card, the 0105 backfill matches `migratedLiveSql`, and the sync copies a status
 * that changed in GHL since the last sync. CV update and new footage refusals for a Paused player are in live-self-service.test.ts.
 */
const NOW = Date.parse("2026-12-09T10:00:00Z"), ZONE = "Europe/London", ORIGIN = "http://localhost:3000", MIGRATED_AT = "2026-12-01T09:00:00.000Z";
const importedSteps = () => wizardSteps({ onboarding: null, cv: null, video: null });

type Options = { status?: string; cv?: boolean; video?: boolean; level?: string };
/**
 * One migrated player (account p-mig, contact c-mig) in `status`, with or without an approved CV and a YouTube-linked video, the GHL level stored in the contact copy
 * (`list_json.level`, "Semi Pro" unless given; "" is none), ST and a Brazilian passport there too (issue #876: matching reads the player's own copy), and one open Semi Pro opportunity that fits.
 */
async function migrated(options: Options = {}) {
  const opened = await openPortalDb(), { database } = opened;
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('p-mig','Mika Migrated','mika@example.test','player','active',1)").run();
  await database.prepare(`INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,migrated_live_at,ghl_status,list_json)
    VALUES ('c-mig','Mika','Migrated','mika@example.test',?,'import','t','t',?,?,?)`).bind(options.status ?? "onboarding", MIGRATED_AT, options.status ?? "onboarding", JSON.stringify({ level: options.level ?? "Semi Pro", positions: ["ST"], passportCountry: ["Brazil"] })).run();
  await database.prepare("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('p-mig','c-mig','admin')").run();
  if (options.cv) await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,created_at,updated_at) VALUES ('c-mig','p-mig','Mika Migrated','own','approved','t','t')").run();
  if (options.video) {
    await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,created_at,updated_at) VALUES ('v-1','c-mig','Mika Migrated','done','t','t')").run();
    await database.prepare("INSERT INTO player_video_youtube(video_id,url,set_at,set_by) VALUES ('v-1','https://youtu.be/abc','t','admin')").run();
  }
  await database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status)
    VALUES ('se','SE','Semi Pro','ST','trial','2026-12-20','any','t','t','Division 2',?, 'open')`).bind(JSON.stringify(["ST"])).run();
  const deps = { database, zone: ZONE, now: () => NOW };
  // A migrated player has no payment plan: the tier is the GHL level stored in the contact copy (#502), so the role fits and the lock alone decides.
  const context = await fitContext(database, "p-mig", { positions: ["ST"], passports: ["Brazil"] }, ZONE, NOW);
  const ask = async () => {
    const request = new Request(`${ORIGIN}/api/player/opportunities/requests`, { method: "POST", headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ opportunityId: "se", confirmed: true }) });
    const response = await playerRequestRoute(request, deps, { id: "p-mig", role: "player", status: "active" }, () => playerIsLive(database, "p-mig", importedSteps()), async () => context);
    return { status: response.status, body: await response.json() as { error?: string; reasons?: { reason: string }[] } };
  };
  const home = () => paidHome(deps, { id: "p-mig", name: "Mika Migrated" }, { positions: ["ST"], passports: ["Brazil"] }, importedSteps());
  return { ...opened, deps, ask, home, page: () => playerOpportunities(database, "p-mig", context, deps) };
}

const CASES: { name: string; options: Options; reasons: MigratedLockReason[] }[] = [
  { name: "no approved CV", options: { status: "active", video: true }, reasons: ["cv_missing"] },
  { name: "no linked video", options: { status: "active", cv: true }, reasons: ["video_missing"] },
  { name: "membership paused", options: { status: "paused", cv: true, video: true }, reasons: ["membership_paused"] },
  { name: "membership completed", options: { status: "completed", cv: true, video: true }, reasons: ["membership_completed"] },
  { name: "all four at once (paused, no CV, no video; completed shown alone below)", options: { status: "paused" }, reasons: ["membership_paused", "cv_missing", "video_missing"] },
  { name: "completed with nothing", options: { status: "completed" }, reasons: ["membership_completed", "cv_missing", "video_missing"] },
  { name: "no playing level (no plan, no GHL level)", options: { status: "active", cv: true, video: true, level: "" }, reasons: ["level_missing"] },
  { name: "everything missing", options: { status: "paused", level: "" }, reasons: ["membership_paused", "level_missing", "cv_missing", "video_missing"] },
];

for (const { name, options, reasons } of CASES) {
  test(`lock reason: ${name} → the 409 lists ${reasons.join(", ")}; Home's card lists only what is missing; staff see the same reasons`, async () => {
    const s = await migrated(options);
    try {
      const lock = await requestLock(s.deps, "p-mig");
      assert.ok(lock.locked);
      assert.deepEqual(lock.reasons.map(item => item.reason), reasons);
      const answer = await s.ask();
      assert.equal(answer.status, 409);
      assert.deepEqual(answer.body.reasons?.map(item => item.reason), reasons, "the 409 body lists every reason");
      for (const reason of reasons) assert.ok(answer.body.error?.includes(MIGRATED_LOCKS[reason].message), `the error names ${reason}`);
      assert.equal(await s.database.prepare("SELECT count(*) AS n FROM opportunity_requests").first<number>("n"), 0, "nothing written");

      const home = await s.home();
      const missing = reasons.filter(reason => UNLOCK_REASONS.includes(reason));
      assert.deepEqual(home.unlock?.map(item => item.title), missing.map(reason => MIGRATED_LOCKS[reason].title), "the card: only the missing items");
      const membershipReason = reasons.find(reason => reason.startsWith("membership_"));
      // QA fix: under a Paused or Completed membership the rows have no links and the card says why.
      assert.deepEqual(home.unlock?.map(item => item.href), missing.map(reason => (membershipReason ? undefined : MIGRATED_LOCKS[reason].href)));
      assert.equal(home.unlockNote, membershipReason && missing.length ? MIGRATED_LOCKS[membershipReason].message : undefined);
      const membership = reasons.find(reason => reason.startsWith("membership_"));
      assert.equal(home.oneThing?.title, membership ? MIGRATED_LOCKS[membership].message : undefined, "the membership lock is the one thing today; missing items are not");
      if (membership) assert.equal(home.oneThing?.action.href, CONTACT_TEAM_HREF);
      const markup = renderToStaticMarkup(createElement(PaidHomeView, { home }));
      if (missing.length) {
        assert.ok(markup.includes(`aria-label="${UNLOCK_TITLE}"`), "the card shows");
        const card = markup.slice(markup.indexOf('<section class="ds-unlock-card"'), markup.indexOf("</section>", markup.indexOf('<section class="ds-unlock-card"')));
        for (const reason of missing) assert.ok(card.includes(MIGRATED_LOCKS[reason].title) && card.includes(`href="${MIGRATED_LOCKS[reason].href}"`) === !membershipReason, `${reason}: a link only when not read-only`);
        if (membershipReason) assert.ok(markup.includes(`<p class="ds-unlock-card__note">${MIGRATED_LOCKS[membershipReason].message}</p>`), "the card says why");
      } else assert.ok(!markup.includes(UNLOCK_TITLE), "nothing missing: no card");

      const staff = await adminPlayerRequests(s.database, "c-mig", s.deps);
      assert.deepEqual(staff?.lockReasons.map(item => item.reason), reasons);
      assert.deepEqual(staff?.lockReasons.map(item => item.line), reasons.map(reason => MIGRATED_LOCKS[reason].staff));
      const card = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, createElement(OpportunityRequestsAdminCard, { contactId: "c-mig", data: staff! })));
      for (const reason of reasons) assert.ok(card.includes(MIGRATED_LOCKS[reason].staff), `staff line ${reason}`);

      const page = await s.page();
      const view = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, createElement(PlayerOpportunitiesView, { data: page })));
      for (const reason of reasons) assert.ok(view.includes(MIGRATED_LOCKS[reason].message), `Opportunities shows ${reason}`);
      if (reasons.length > 1) assert.ok(view.includes(LOCKED_TITLE));
      if (reasons.includes("level_missing")) assert.ok(view.includes("No open opportunity fits"), "no level: nothing fits, so there is no Request button");
      else assert.match(view, /<button[^>]*disabled=""[^>]*>Request this opportunity<\/button>/, "Request disabled");
    } finally { await s.proxy.dispose(); }
  });
}

test("nothing missing and Active: no lock, no unlock card, the request goes through", async () => {
  const s = await migrated({ status: "active", cv: true, video: true });
  try {
    assert.deepEqual(await requestLock(s.deps, "p-mig"), { locked: false });
    const home = await s.home();
    assert.deepEqual(home.unlock, []);
    assert.ok(!renderToStaticMarkup(createElement(PaidHomeView, { home })).includes(UNLOCK_TITLE));
    assert.equal((await s.ask()).status, 200);
  } finally { await s.proxy.dispose(); }
});

test("an Onboarding migrated player is live (live tabs, no onboarding steps as one thing today) and their Home shows the unlock card with both items", async () => {
  const s = await migrated({ status: "onboarding" });
  try {
    assert.equal(await playerIsLive(s.database, "p-mig", importedSteps()), true);
    const home = await s.home();
    assert.deepEqual(home.unlock?.map(item => item.title), ["Approved CV", "Highlight video"]);
    assert.equal(home.oneThing, null, "no CV or video step as the one thing today");
  } finally { await s.proxy.dispose(); }
});

test("a new flow-2 player is never a migrated player: no migrated reasons, and the live rule leaves them to profile_live_at", () => {
  assert.deepEqual(migratedLockReasons({ status: "active", cvApproved: true, videoLinked: true }), []);
  assert.deepEqual(migratedLockReasons({ status: "completed", cvApproved: false, videoLinked: false }), ["membership_completed", "cv_missing", "video_missing"]);
  assert.match(migratedLiveSql("s", "c"), /flow_version = 2/);
});

test("migration 0105: the Onboarding backfill and migratedLiveSql give the same result on Onboarding, Active and flow-2 contacts; ghl_status and the audit table exist", async () => {
  const { proxy, database } = await openPortalDb("0104~");
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer','Closer','closer@example.test','closer','active',1)").run();
    const rows = [["c-onb", "onboarding"], ["c-act", "active"], ["c-pau", "paused"], ["c-new-onb", "onboarding"], ["c-new-act", "active"], ["c-old-onb", "onboarding"]] as const;
    for (const [id, status] of rows) {
      await database.prepare("INSERT INTO player_contacts(contact_id,status,added_by,created_at,updated_at,migrated_live_at) VALUES (?,?,'seed','2026-11-01','2026-11-05',?)")
        .bind(id, status, status === "onboarding" ? null : id.startsWith("c-new") ? null : "2026-11-02").run();
    }
    const submission = (id: string, contactId: string, flow: number) => database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,version,submitted_by_user_id,submitted_by_email,flow_version)
      VALUES (?, 't', 't', 't', ?, ?, '{}', '[]', 'approved', 1, 'closer', 'closer@example.test', ?)`).bind(id, `${contactId}@example.test`, contactId, flow).run();
    await submission("s-1", "c-new-onb", 2); await submission("s-2", "c-new-act", 2); await submission("s-3", "c-old-onb", 1);
    // What migratedLiveSql would set for each row if it were added now.
    const expected = Object.fromEntries((await database.prepare(`SELECT contact_id, ${migratedLiveSql("status", "contact_id")} AS flag FROM player_contacts ORDER BY contact_id`).bind("set").all<{ contact_id: string; flag: string | null }>())
      .results.map(row => [row.contact_id, row.flag !== null]));
    await applyMigrationFile(database, "0105_migrated_access.sql");
    const flags = Object.fromEntries((await database.prepare("SELECT contact_id, migrated_live_at FROM player_contacts ORDER BY contact_id").all<{ contact_id: string; migrated_live_at: string | null }>()).results.map(row => [row.contact_id, row.migrated_live_at !== null]));
    assert.deepEqual(flags, expected, "the backfill is migratedLiveSql's rule");
    assert.deepEqual(flags, { "c-act": true, "c-new-act": false, "c-new-onb": false, "c-old-onb": true, "c-onb": true, "c-pau": true });
    const onb = await database.prepare("SELECT migrated_live_at, ghl_status FROM player_contacts WHERE contact_id = 'c-onb'").first<{ migrated_live_at: string; ghl_status: string | null }>();
    assert.deepEqual(onb, { migrated_live_at: "2026-11-05", ghl_status: null }, "dated by updated_at; no GHL status seen yet");
    const backfill = readFileSync("migrations/0105_migrated_access.sql", "utf8").replace(/--[^\n]*/g, "").split(";").map(part => part.trim()).find(part => part.startsWith("UPDATE"))!;
    await database.prepare(backfill).run();
    assert.equal(await database.prepare("SELECT migrated_live_at FROM player_contacts WHERE contact_id = 'c-act'").first<string>("migrated_live_at"), "2026-11-02", "idempotent: an earlier flag is kept");
    assert.deepEqual([...MIGRATED_LIVE_STATUSES].sort(), ["active", "completed", "onboarding", "paused"]);
    await assert.rejects(database.prepare("UPDATE player_contacts SET ghl_status = 'lead' WHERE contact_id = 'c-act'").run(), /CHECK/);
  } finally { await proxy.dispose(); }
});

test("planGhlStatus: copy only a change in GHL since the last sync (Onboarding included); record the first sighting and an equal status; a flow-2 contact only recorded", () => {
  const row = (status: "active" | "paused" | "completed" | "onboarding", seen: "active" | "paused" | "completed" | "onboarding" | null, newFlow = false) => ({ contactId: "c", status, seen, newFlow, marked: true });
  assert.equal(planGhlStatus(row("active", "active"), "active"), null, "unchanged in GHL");
  assert.equal(planGhlStatus(row("paused", "active"), "active"), null, "a portal pause stands while GHL is unchanged");
  assert.deepEqual(planGhlStatus(row("active", "active"), "paused"), { contactId: "c", from: "active", seen: "active", ghl: "paused", change: true });
  assert.equal(planGhlStatus({ ...row("active", null), marked: false }, "paused")?.change, false, "first sighting after 0105 (a row from before 0106): recorded only");
  assert.equal(planGhlStatus(row("completed", "completed"), "onboarding")?.change, true, "GHL back to Onboarding: copied like any change (QA fix)");
  assert.equal(planGhlStatus(row("paused", "active"), "paused")?.change, false, "the portal already has it: recorded");
  assert.deepEqual(planGhlStatus(row("active", "active", true), "paused"), { contactId: "c", from: "active", seen: "active", ghl: "paused", change: false }, "a flow-2 contact: GHL's status recorded, never applied (#516 QA)");
  assert.equal(planGhlStatus(row("active", "paused", true), "paused"), null, "a flow-2 contact, unchanged in GHL: nothing");
});

let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

test("status sync: GHL Active → Paused pauses the portal ('Changed in GHL', audit row with actor NULL) and locks Apply; a portal change stands while GHL is unchanged; GHL Active again unlocks; a flow-2 contact is untouched", async () => {
  const { proxy, database } = await importWorld();
  try {
    ghl = fakeGhl([person("c-a", "Ann", "Act", { tags: ACTIVE }), person("c-nf", "New", "Flow", { tags: ACTIVE }), person("c-o", "Oli", "Onb", { tags: ONBOARDING })]);
    await database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,version,submitted_by_user_id,submitted_by_email,flow_version)
      VALUES ('s-nf', 't', 't', 't', 'nf@example.test', 'c-nf', '{}', '[]', 'approved', 1, 'admin-1', 'admin-1@example.test', 2)`).run();
    // Issue #532: the sync adds nobody, so the flow-2 contact is in D1 as Onboarding already (as #516 leaves it at account creation).
    await seedPlayers(configFor(ghl), database, { id: "admin-1" }, [{ contactId: "c-a", status: "active" }, { contactId: "c-nf", status: "onboarding" }, { contactId: "c-o", status: "onboarding" }]);
    const sync = () => runSync(database, "cron", async () => configFor(ghl));
    assert.equal((await sync()).status, "done");
    // #516 QA F1: the flow-2 contact keeps Onboarding (the portal's own status), never GHL's; GHL's is only recorded as seen.
    assert.deepEqual(await statuses(database), { "c-a": "active", "c-nf": "onboarding", "c-o": "onboarding" });
    const seen = async () => Object.fromEntries((await database.prepare("SELECT contact_id, ghl_status FROM player_contacts ORDER BY contact_id").all<{ contact_id: string; ghl_status: string | null }>()).results.map(row => [row.contact_id, row.ghl_status]));
    assert.deepEqual(await seen(), { "c-a": "active", "c-nf": "active", "c-o": "onboarding" }, "the seed records GHL's status");
    const migratedFlag = await database.prepare("SELECT migrated_live_at FROM player_contacts WHERE contact_id = 'c-nf'").first<string | null>("migrated_live_at");
    assert.equal(migratedFlag, null, "the new rule leaves a flow-2 contact out");

    // GHL pauses Ann and the flow-2 contact.
    ghl.contacts = [person("c-a", "Ann", "Act", { tags: ACTIVE, ps: "Pause" }), person("c-nf", "New", "Flow", { tags: ACTIVE, ps: "Pause" }), person("c-o", "Oli", "Onb", { tags: ONBOARDING })];
    assert.equal((await sync()).status, "done");
    assert.deepEqual(await statuses(database), { "c-a": "paused", "c-nf": "onboarding", "c-o": "onboarding" }, "copied for Ann; the flow-2 contact is untouched");
    assert.deepEqual(await openPauses(database), { "c-a": GHL_CHANGE_REASON });
    const events = (await database.prepare("SELECT contact_id, from_status, to_status, source, actor_user_id FROM player_status_events").all()).results;
    assert.deepEqual(events, [{ contact_id: "c-a", from_status: "active", to_status: "paused", source: "ghl", actor_user_id: null }], "one audit row, actor NULL");
    // The lock follows: an account linked to Ann sees the paused reason.
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('p-a','Ann Act','c-a@example.test','player','active',1) ON CONFLICT(id) DO NOTHING").run();
    await database.prepare("INSERT OR IGNORE INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('p-a','c-a','admin-1')").run();
    const accountId = await database.prepare("SELECT account_id FROM player_account_contacts WHERE contact_id = 'c-a'").first<string>("account_id");
    const lock = await requestLock({ database, zone: ZONE, now: () => NOW }, accountId!);
    assert.ok(lock.locked && lock.reasons[0].reason === "membership_paused");

    // A second run with GHL unchanged changes nothing.
    await sync();
    assert.equal((await database.prepare("SELECT count(*) AS n FROM player_status_events").first<number>("n")), 1);

    // Staff unpause in the portal; GHL still says Paused, so the portal's Active stands.
    await runPlayerWorkflow(database, { id: "admin-1" }, "c-a", "unpause");
    await sync();
    assert.equal((await statuses(database))["c-a"], "active", "a portal change stands until GHL changes again");
    assert.deepEqual(await openPauses(database), {});

    // GHL completes Ann: copied (the portal had Active), and the lock says completed.
    ghl.contacts[0] = person("c-a", "Ann", "Act", { tags: COMPLETED });
    await sync();
    assert.equal((await statuses(database))["c-a"], "completed");
    const completed = await requestLock({ database, zone: ZONE, now: () => NOW }, accountId!);
    assert.ok(completed.locked && completed.reasons[0].reason === "membership_completed");
    // GHL Active again: the membership lock lifts.
    ghl.contacts[0] = person("c-a", "Ann", "Act", { tags: ACTIVE });
    await sync();
    assert.equal((await statuses(database))["c-a"], "active");
    const after = await requestLock({ database, zone: ZONE, now: () => NOW }, accountId!);
    assert.ok(!after.locked || !after.reasons.some(item => item.reason.startsWith("membership_")), "no membership reason once Active");
    assert.equal((await database.prepare("SELECT count(*) AS n FROM player_status_events WHERE contact_id = 'c-a'").first<number>("n")), 3);
  } finally { await proxy.dispose(); }
});

const TABS = ["onboarding", "active", "paused", "completed"] as const;
const tagsOf = (status: typeof TABS[number]) => status === "onboarding" ? { tags: ONBOARDING } : status === "completed" ? { tags: COMPLETED } : status === "paused" ? { tags: ACTIVE, ps: "Pause" } : { tags: ACTIVE };
test("status sync, every from/to pair among Onboarding, Active, Paused and Completed: copied from GHL, the pause opened only for Paused (closed otherwise), one event each, still live", async () => {
  const { proxy, database } = await importWorld();
  try {
    const pairs = TABS.flatMap(from => TABS.filter(to => to !== from).map(to => ({ from, to, id: `c-${from}-${to}` })));
    ghl = fakeGhl(pairs.map(({ from, id }) => person(id, "Pat", id, tagsOf(from))));
    await seedPlayers(configFor(ghl), database, { id: "admin-1" }, pairs.map(({ from, id }) => ({ contactId: id, status: from })));
    const sync = () => runSync(database, "cron", async () => configFor(ghl));
    await sync();
    for (const { from, id } of pairs) if (from === "paused") await database.prepare("INSERT OR IGNORE INTO player_pause(id, contact_id, reason, started_at, actor_user_id) VALUES (?, ?, 'Imported', 't', 'admin-1')").bind(`pause-${id}`, id).run();
    assert.deepEqual(await statuses(database), Object.fromEntries(pairs.map(({ from, id }) => [id, from])), "the start: every contact in its from status");
    ghl.contacts = pairs.map(({ to, id }) => person(id, "Pat", id, tagsOf(to)));
    assert.equal((await sync()).status, "done");
    assert.deepEqual(await statuses(database), Object.fromEntries(pairs.map(({ to, id }) => [id, to])), "every change copied, Onboarding included");
    assert.deepEqual(await openPauses(database), Object.fromEntries(pairs.filter(({ to }) => to === "paused").map(({ id }) => [id, GHL_CHANGE_REASON])), "a pause is open only for a move to Paused");
    const events = (await database.prepare("SELECT contact_id, from_status, to_status, actor_user_id FROM player_status_events ORDER BY contact_id").all()).results;
    assert.deepEqual(events, [...pairs].sort((a, b) => a.id.localeCompare(b.id)).map(({ from, to, id }) => ({ contact_id: id, from_status: from, to_status: to, actor_user_id: null })), "one event per change");
    const live = await database.prepare("SELECT count(*) AS n FROM player_contacts WHERE migrated_live_at IS NULL").first<number>("n");
    assert.equal(live, 0, "every migrated player stays live");
    const log = await playerActivity(database, "c-completed-onboarding");
    assert.ok(log.some(entry => entry.title === "Status changed in GHL: Completed → Onboarding"), "the activity log shows the move to Onboarding");
  } finally { await proxy.dispose(); }
});

test("status sync: a contact with no GHL status seen yet (before migration 0105) is recorded on the first run, never changed", async () => {
  const { proxy, database } = await importWorld();
  try {
    ghl = fakeGhl([person("c-a", "Ann", "Act", { tags: ACTIVE })]);
    await seedPlayers(configFor(ghl), database, { id: "admin-1" }, [{ contactId: "c-a", status: "paused" }]);
    // A row from before 0105 is also from before 0106, so it has no `ghl_status_rule` marker (#526 QA fix 2: on a marked row NULL means "in no list", a real state).
    await database.prepare("UPDATE player_contacts SET ghl_status = NULL, ghl_status_rule = NULL").run();
    await runSync(database, "cron", async () => configFor(ghl));
    assert.deepEqual(await statuses(database), { "c-a": "paused" }, "the portal's Paused stays");
    assert.equal(await database.prepare("SELECT ghl_status FROM player_contacts").first<string>("ghl_status"), "active");
  } finally { await proxy.dispose(); }
});

test("tier (#502): the import keeps the Application Playing Level's tier, else GHL's \"Level\" text, else \"\"; every Application option maps", () => {
  const defs = matchFieldDefs([{ id: "f-level", name: "Level", fieldKey: "contact.level", dataType: "TEXT" }]);
  const level = (fields: Record<string, string>) => mapPlayer({ id: "c-1", customFields: Object.entries(fields).map(([id, value]) => ({ id, value })) }, defs).level;
  assert.deepEqual(["Amateur or youth", "College or university", "Semi Pro", "International academy programme", "Professional"].map(option => level({ [PLAYING_LEVEL_FIELD_ID]: option })),
    ["Amateur", "College or academy", "Semi Pro", "College or academy", "Mid-Level Pro"], "the live Application options");
  assert.equal(level({ [PLAYING_LEVEL_FIELD_ID]: "Professional", "f-level": "Amateur" }), "Mid-Level Pro", "the Application level wins");
  assert.equal(level({ "f-level": "Semi-pro (lower league)" }), "Semi Pro", "the Level text when the Application level is empty");
  assert.equal(level({ "f-level": "unsure" }), "", "unknown text is no tier");
  assert.equal(level({}), "");
});

test("tier (#502): a migrated player with no plan fits by the stored GHL level (the Semi Pro opportunity is Fits me and Apply goes through); with none, Playing level is on the card and nothing fits", async () => {
  const s = await migrated({ status: "active", cv: true, video: true });
  try {
    assert.equal(await accountTier(s.database, "p-mig", null), "Semi Pro");
    const context = await fitContext(s.database, "p-mig", { positions: ["ST"], passports: ["Brazil"] }, ZONE, NOW);
    assert.equal(context.player.tier, "Semi Pro");
    assert.deepEqual((await s.page()).fits.map(item => item.id), ["se"], "Fits me");
    assert.equal((await s.ask()).status, 200, "Apply goes through");
    assert.equal(await accountTier(s.database, "nobody", null), null, "no such account: no stored tier");
  } finally { await s.proxy.dispose(); }
  const none = await migrated({ status: "active", cv: true, video: true, level: "" });
  try {
    assert.equal((await fitContext(none.database, "p-mig", { positions: ["ST"], passports: ["Brazil"] }, ZONE, NOW)).player.tier, null);
    const home = await none.home();
    assert.deepEqual(home.unlock?.map(item => item.title), [MIGRATED_LOCKS.level_missing.title]);
    assert.ok(renderToStaticMarkup(createElement(PaidHomeView, { home })).includes(MIGRATED_LOCKS.level_missing.title));
  } finally { await none.proxy.dispose(); }
});

test("activity log (#502): a status the sync copied from GHL reads \"Status changed in GHL: Active → Paused\" with no actor, on the player page too", async () => {
  const s = await migrated({ status: "paused", cv: true, video: true });
  try {
    await s.database.prepare("INSERT INTO player_status_events(id, contact_id, from_status, to_status, source, actor_user_id, created_at) VALUES ('e-1','c-mig','active','paused','ghl',NULL,'2026-12-09T09:00:00.000Z')").run();
    const entries = await playerActivity(s.database, "c-mig");
    const entry = entries.find(item => item.id === "ghl-status-e-1");
    assert.equal(entry?.title, "Status changed in GHL: Active → Paused");
    assert.equal(entry?.actor, "System");
  } finally { await s.proxy.dispose(); }
});

test("tier (#502 QA fix): staff set Application Playing Level on Player Detail (GHL accepts the write) and Apply unlocks: the copy stores the tier and level_missing goes", async () => {
  resetFieldCache();
  const { proxy, database, files } = await importWorld();
  try {
    ghl = { ...fakeGhl([{ ...person("c-l", "Lee", "Level", { tags: ACTIVE }), customFields: [{ id: "pp", value: ["ST"] }] }]),
      fields: [...FIELDS, { id: "pp", name: "Primary Position", fieldKey: "contact.primary_position", dataType: "MULTIPLE_OPTIONS" }, { id: PLAYING_LEVEL_FIELD_ID, name: "What level are you currently playing?", fieldKey: "contact.application_playing_level", dataType: "SINGLE_OPTIONS" }] };
    await seedPlayers(configFor(ghl), database, { id: "admin-1" }, [{ contactId: "c-l", status: "active" }], { database, environment: "production", testRecipients: [] });
    const accountId = (await database.prepare("SELECT account_id FROM player_account_contacts WHERE contact_id = 'c-l'").first<{ account_id: string }>())!.account_id;
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,created_at,updated_at) VALUES ('c-l',?,'Lee Level','own','approved','t','t')").bind(accountId).run();
    await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,created_at,updated_at) VALUES ('v-l','c-l','Lee Level','done','t','t')").run();
    await database.prepare("INSERT INTO player_video_youtube(video_id,url,set_at,set_by) VALUES ('v-l','https://youtu.be/abc','t','admin-1')").run();
    const deps = { database, zone: ZONE, now: () => NOW };
    const before = await requestLock(deps, accountId);
    assert.ok(before.locked && before.reasons.map(item => item.reason).join() === "level_missing", "no level: only level_missing");
    const saved = await withBindings(database, files, async () => editRoute(routeRequest("/api/players/c-l", { changes: { [`cf.${PLAYING_LEVEL_FIELD_ID}`]: "Semi Pro" } }, await cookieFor(database, "admin-1"), "PATCH"), { params: Promise.resolve({ id: "c-l" }) }));
    assert.equal(saved.status, 200, "the staff save goes through (GHL mocked to accept the write)");
    assert.ok(ghl.calls.some(call => call.method === "PUT"), "the level is written to GHL");
    assert.equal(await accountTier(database, accountId, null), "Semi Pro", "the copy stores the tier");
    assert.deepEqual(await requestLock(deps, accountId), { locked: false }, "Apply unlocks");
    assert.equal((await fitContext(database, accountId, { positions: ["ST"], passports: ["Brazil"] }, ZONE, NOW)).player.tier, "Semi Pro");
  } finally { await proxy.dispose(); }
});
