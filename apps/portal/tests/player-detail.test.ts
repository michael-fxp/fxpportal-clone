import assert from "node:assert/strict";
import test from "node:test";
import { activityFrom, birthLabel, countryCode, detailTab, detailTabs, eventDate, flagEmoji, nextActionFor, pathwayLabel, paymentStatusLabel, positionLabel, programBadge, relativeTime } from "../src/lib/player-detail";
import { birthDate, mapPlayer, mapPlayerDetail, matchFieldDefs, playerList } from "../src/lib/players";
import { GhlError, getPlayer, resetFieldCache } from "../src/server/ghl";
import { getPlayerDetail } from "../src/server/player-detail";
import { postEntries } from "../src/server/payments-ledger";
import { openPortalDb } from "./portal-db";

/*
 * Plan 0068, Player Detail: the pure helpers, the GHL mapping and the composition with D1 (a local simulated D1, GHL mocked through `fetchImpl`, nothing leaves the process).
 * Sample players here are invented; the live page shows only real GHL and D1 data.
 */
const BASE = "https://services.leadconnectorhq.com";
const fields = [
  { id: "ps", name: "Program Status" }, { id: "pc", name: "Passport Countries" }, { id: "pp", name: "Primary Position" }, { id: "cv", name: "Approved CV Link" },
  { id: "vd", name: "Video Highlight" }, { id: "tm", name: "Transfermarkt Link" }, { id: "pa", name: "Partner Access" }, { id: "pf", name: "Preferred Countries" },
];
const defs = matchFieldDefs(fields);
const james = {
  id: "c1", type: "customer", contactName: "James T.", email: "James@Example.test", phone: "+15550100", dateOfBirth: "2002-02-14", tags: ["pro_pathway", "shortlist_completed"],
  customFields: [{ id: "pc", value: ["United States"] }, { id: "pp", value: "ST (9)" }, { id: "cv", value: "https://example.test/cv" }, { id: "pf", value: "Australia, Thailand, Poland" }, { id: "pa", value: "Club A" }],
};

type Call = { method: string; path: string };
function mockGhl(contacts: Record<string, Record<string, unknown>>) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    const call = { method: init?.method ?? "GET", path: String(input).replace(BASE, "") };
    calls.push(call);
    if (call.path.startsWith("/locations/")) return Response.json({ customFields: fields });
    const contact = contacts[decodeURIComponent(call.path.replace("/contacts/", ""))];
    return contact ? Response.json({ contact }) : new Response("missing", { status: 404 });
  }) as unknown as typeof fetch;
  return { calls, config: { token: "t", locationId: "l", contactType: "customer", fetchImpl } };
}

test("labels: tab from ?tab=, pathway, position, date of birth with age, event date and relative time", () => {
  assert.equal(detailTab("payments"), "payments"); assert.equal(detailTab("nope"), "overview"); assert.equal(detailTab(null), "overview");
  assert.equal(pathwayLabel("Single"), "1-Window"); assert.equal(pathwayLabel("Double"), "2-Window");
  assert.equal(positionLabel("ST"), "Striker (ST)"); assert.equal(positionLabel("cb"), "Centre Back (CB)"); assert.equal(positionLabel("Sweeper"), "Sweeper");
  assert.equal(birthLabel("2002-02-14", 24), "Feb 14, 2002 (24)"); assert.equal(birthLabel(null, null), null);
  assert.equal(eventDate("2026-09-08T10:00:00.000Z"), "Sep 08, 2026");
  const now = Date.parse("2026-09-14T12:00:00.000Z");
  assert.equal(relativeTime("2026-09-14T11:59:40.000Z", now), "just now");
  assert.equal(relativeTime("2026-09-14T11:15:00.000Z", now), "45m ago");
  assert.equal(relativeTime("2026-09-14T10:00:00.000Z", now), "2h ago");
  assert.equal(relativeTime("2026-09-13T11:00:00.000Z", now), "1 day ago");
  assert.equal(relativeTime("2026-09-12T12:00:00.000Z", now), "2 days ago");
  assert.equal(relativeTime("2026-06-01T12:00:00.000Z", now), "3 months ago");
  assert.equal(relativeTime("2024-01-01T12:00:00.000Z", now), "2 years ago");
  assert.equal(relativeTime("2026-09-15T12:00:00.000Z", now), "just now", "a clock ahead of the server is not negative");
});

test("nationality flag from the first passport country, by name or code; unknown gives none", () => {
  assert.equal(countryCode("Philippines"), "ph"); assert.equal(countryCode("PH"), "ph"); assert.equal(countryCode("England"), "gb"); assert.equal(countryCode("Atlantis"), "");
  assert.equal(flagEmoji("United States"), "🇺🇸"); assert.equal(flagEmoji("Italy"), "🇮🇹"); assert.equal(flagEmoji(""), ""); assert.equal(flagEmoji("Atlantis"), "");

  // A nationality instead of a country name (QA bug 3).
  assert.equal(countryCode("Canadian"), "ca"); assert.equal(countryCode(" south  African "), "za"); assert.equal(countryCode("Northern Irish"), "gb"); assert.equal(countryCode("Irish"), "ie");
  assert.equal(countryCode("Filipino citizen"), "ph"); assert.equal(flagEmoji("Canadian"), "🇨🇦"); assert.equal(countryCode("Martian"), "");
});

test("GHL mapping: date of birth, email, phone and Program Status on top of the table row, and no list (plan 0083: the list comes from D1 only)", () => {
  const player = mapPlayerDetail(james, defs);
  assert.deepEqual({ ...player }, { ...mapPlayer(james, defs), dateOfBirth: "2002-02-14", email: "James@Example.test", phone: "+15550100", programStatus: "", assetText: { cv: "https://example.test/cv", video: "", tm: "" } });
  assert.equal("list" in player, false, "no GHL-derived list, though the GHL rule would say active");
  assert.equal("list" in mapPlayerDetail({ ...james, tags: ["pro_pathway"], customFields: [{ id: "ps", value: "Pause" }] }, defs), false);
  assert.equal(birthDate(Date.UTC(2002, 1, 14)), "2002-02-14", "epoch milliseconds, as GHL sends it");
  assert.equal(birthDate("not a date"), null); assert.equal(birthDate(undefined), null);
  const bare = mapPlayerDetail({ id: "c9" }, defs);
  assert.deepEqual([bare.dateOfBirth, bare.email, bare.phone, bare.age], [null, "", "", null], "missing values stay empty, never undefined");
  assert.equal(playerList(["pro_pathway", "shortlist_completed", "program_completed"], ""), "completed");
  assert.equal(playerList(["pro_pathway"], "Pause"), "paused");
  assert.equal(playerList(["pro_pathway"], ""), "onboarding");
  assert.equal(playerList([], ""), null);
  assert.deepEqual(programBadge({ list: "active" }), { label: "Active", tone: "success" });
  assert.deepEqual(programBadge({ list: "paused" }), { label: "Paused", tone: "warning" });
  assert.deepEqual(programBadge({ list: null }), { label: "Not in a list", tone: "neutral" });
  assert.deepEqual(programBadge({ list: null, programStatus: "Pause" } as never), { label: "Not in a list", tone: "neutral" }, "plan 0083: never the GHL Program Status");
});

test("payment status label from verified payments against the price", () => {
  assert.equal(paymentStatusLabel(null), "No payment record");
  assert.equal(paymentStatusLabel({ priceMinor: 0, verifiedMinor: 0 }), "No payment record");
  assert.equal(paymentStatusLabel({ priceMinor: 120000, verifiedMinor: 0 }), "Awaiting payment");
  assert.equal(paymentStatusLabel({ priceMinor: 120000, verifiedMinor: 40000 }), "Deposit paid");
  assert.equal(paymentStatusLabel({ priceMinor: 120000, verifiedMinor: 120000 }), "Paid in full");
});

test("next action: first match of pending approval, awaiting payment, missing CV or video, else none", () => {
  const assets = { cvUrl: "https://x.test/cv", videoUrl: "https://x.test/v" };
  const pending = nextActionFor({ submission: { id: "s 1", status: "pending_review" }, payment: "Awaiting payment", player: { cvUrl: "", videoUrl: "" } });
  assert.deepEqual([pending.kind, pending.action], ["approval", { label: "Review in Approvals", href: "/approvals/s%201" }], "uses the submission ID, encoded");
  assert.equal(nextActionFor({ submission: { id: "s1", status: "awaiting_payment" }, payment: "Awaiting payment", player: assets }).action?.href, "/approvals/s1");
  const owed = nextActionFor({ submission: { id: "s1", status: "approved" }, payment: "Deposit paid", player: assets });
  assert.deepEqual([owed.kind, owed.title, owed.action?.tab], ["payment", "Balance outstanding", "payments"]);
  const noVideo = nextActionFor({ submission: { id: "s1", status: "approved" }, payment: "Paid in full", player: { ...assets, videoUrl: "" } });
  assert.deepEqual([noVideo.kind, noVideo.title, noVideo.action?.tab], ["assets", "Highlight video missing", "assets"]);
  assert.equal(nextActionFor({ submission: null, payment: "No payment record", player: { cvUrl: "", videoUrl: "" } }).title, "CV and highlight video missing");
  // Plan 0075: the CV record comes after payment and approval, and wins over the GHL link.
  const cvAction = (status: "own_check" | "form_sent" | "for_review" | "revision_requested" | "ready_for_player" | "own_failed" | "approved", player = assets) => nextActionFor({ submission: null, payment: "No payment record", player, cv: { status, contactId: "c 1" } });
  for (const status of ["own_check", "form_sent", "for_review", "revision_requested"] as const) assert.deepEqual([cvAction(status).title, cvAction(status).action?.href], ["CV to review", "/cv-review/c%201"], status);
  for (const status of ["ready_for_player", "own_failed"] as const) assert.equal(cvAction(status).title, "Waiting on the player", status);
  // Issue #654: For Revision belongs to the admin when the player asked for the change, and waits on the player's reply when the team asked.
  const revision = (revisionBy?: "player" | "admin", extra: { held?: boolean; portalFlow?: boolean } = {}) => nextActionFor({ submission: null, payment: "No payment record", player: assets, cv: { status: "revision_requested", contactId: "c 1", ...(revisionBy ? { revisionBy } : {}), ...extra } });
  assert.deepEqual([revision("player").title, revision("player").action?.href], ["CV to review", "/cv-review/c%201"]);
  assert.equal(revision().title, "CV to review", "no answer: as before");
  const waiting = revision("admin");
  assert.deepEqual([waiting.title, waiting.action?.href], ["Waiting for the player's reply about the CV", "/cv-review/c%201"], "the admin asked: not waiting on an admin");
  assert.match(waiting.description, /replies in Messages/);
  assert.equal(revision("admin", { portalFlow: true }).title, "Waiting for the player's reply about the CV");
  assert.equal(revision("admin", { held: true }).title, "No pending action", "a held player's CV Review is not linked");
  assert.equal(cvAction("approved", { cvUrl: "", videoUrl: assets.videoUrl }).kind, "none", "an approved CV is not missing");
  assert.equal(nextActionFor({ submission: { id: "s1", status: "pending_review" }, payment: "Paid in full", player: assets, cv: { status: "own_check", contactId: "c1" } }).kind, "approval", "approval tasks still come first");
  // Issue #727: an anonymised player's CV was removed, so nobody is asked to review it, answer it or add it again.
  for (const status of ["own_check", "own_failed", "form_sent", "for_review", "ready_for_player", "revision_requested", "approved"] as const) for (const revisionBy of ["player", "admin"] as const)
    assert.equal(nextActionFor({ submission: null, payment: "No payment record", player: { cvUrl: "", videoUrl: assets.videoUrl }, cv: { status, contactId: "c 1", revisionBy, removed: true } }).kind, "none", `${status}, ${revisionBy}`);
  const none = nextActionFor({ submission: null, payment: "No payment record", player: assets });
  assert.deepEqual([none.kind, none.title, none.action], ["none", "No pending action", undefined]);
});

test("activity: a form amount with its automatic verification is one event, and a link entry says so (plan 0079)", () => {
  const common = { amountMinor: 50000, currency: "USD", createdAt: "2026-09-04T10:00:00.000Z", reversesPayment: false };
  const events = activityFrom({ submissions: [], decisions: [], links: [], pauses: [], payments: [
    { ...common, entryId: "r1", type: "payment_reported", entryKey: "open-paid:s1" }, { ...common, entryId: "v1", type: "payment_verified", entryKey: "open-verified:s1" },
    { ...common, entryId: "r2", type: "payment_reported", entryKey: "open-paid:s0" }, { ...common, entryId: "l1", type: "payment_reported", entryKey: "link-paid:k1" },
  ] });
  assert.deepEqual(events.map(event => event.title).sort(), ["Payment of $500.00 entered on the form, counted as verified", "Payment of $500.00 reported", "Payment of $500.00 reported by payment link"]);
});

test("activity: every event kind, newest first; a price reversal is not an event", () => {
  const events = activityFrom({
    submissions: [{ id: "s1", submittedAt: "2026-09-01T10:00:00.000Z", resubmittedFrom: null, closerName: "Jaden L." }, { id: "s2", submittedAt: "2026-09-03T10:00:00.000Z", resubmittedFrom: "s1", closerName: null }],
    decisions: [{ id: "d1", decision: "changes_requested", decidedAt: "2026-09-02T10:00:00.000Z" }, { id: "d2", decision: "approved", decidedAt: "2026-09-05T10:00:00.000Z" }],
    links: [{ id: "l1", sentAt: "2026-09-03T11:00:00.000Z" }],
    payments: [
      { entryId: "p1", type: "payment_reported", amountMinor: 40000, currency: "USD", createdAt: "2026-09-04T10:00:00.000Z", reversesPayment: false },
      { entryId: "p2", type: "payment_verified", amountMinor: 40000, currency: "USD", createdAt: "2026-09-04T12:00:00.000Z", reversesPayment: false },
      { entryId: "p3", type: "reversal", amountMinor: 120000, currency: "USD", createdAt: "2026-09-04T13:00:00.000Z", reversesPayment: false },
      { entryId: "p4", type: "reversal", amountMinor: 1000, currency: "USD", createdAt: "2026-09-04T14:00:00.000Z", reversesPayment: true },
    ],
    pauses: [{ id: "x1", startedAt: "2026-09-06T10:00:00.000Z", resumedAt: "2026-09-07T10:00:00.000Z", reason: "Injured" }],
  });
  assert.deepEqual(events.map(event => [event.title, event.tone]), [
    ["Unpaused", "success"], ["Paused: Injured", "warning"], ["Registration approved", "success"], ["Payment of $10.00 reversed", "danger"], ["Payment of $400.00 verified", "success"],
    ["Payment of $400.00 reported", "neutral"], ["Payment link sent", "info"], ["Corrected registration resubmitted", "info"], ["Changes requested", "warning"], ["Registration submitted by Jaden L.", "info"],
  ]);
  assert.deepEqual(activityFrom({ submissions: [], decisions: [], links: [], payments: [], pauses: [] }), []);
});

test("getPlayer reads the contact with the type check: another contact type or a 404 is undefined; only GET requests", async () => {
  resetFieldCache();
  const ghl = mockGhl({ c1: james, lead: { ...james, id: "lead", type: "lead" } });
  assert.equal((await getPlayer(ghl.config, "c1"))?.name, "James T.");
  assert.equal(await getPlayer(ghl.config, "lead"), undefined);
  assert.equal(await getPlayer(ghl.config, "nobody"), undefined);
  assert.ok(ghl.calls.every(call => call.method === "GET"), "nothing but reads");
});

test("getPlayer: GHL's 400 for an unknown contact ID is not found (QA bug 1); other failures still throw", async () => {
  resetFieldCache();
  const answer = (status: number) => ({ token: "t", locationId: "l", contactType: "customer", fetchImpl: (async (input: string) => String(input).includes("/locations/")
    ? Response.json({ customFields: fields }) : new Response("no", { status })) as unknown as typeof fetch });
  assert.equal(await getPlayer(answer(400), "aaaaaaaaaaaaaaaaaaaa"), undefined);
  await assert.rejects(getPlayer(answer(401), "c1"), (error: GhlError) => error.status === 502 && error.upstream === 401);
});

test("getPlayerDetail: a pre-portal player (GHL only) opens with every D1 part empty", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    resetFieldCache();
    const ghl = mockGhl({ c1: { ...james, email: "", customFields: [] } });
    const detail = await getPlayerDetail(ghl.config, database, "c1");
    assert.ok(detail);
    assert.deepEqual([detail.submission, detail.closer, detail.payment, detail.pause, detail.activity], [null, null, null, null, []]);
    assert.equal(detail.player.list, null, "plan 0083: no player_contacts row is not in a list, though the GHL rule says active");
    assert.equal(detail.nextAction.kind, "assets");
    assert.equal(await getPlayerDetail(ghl.config, database, "missing"), undefined);
    assert.equal(await getPlayerDetail(ghl.config, database, "bad id!"), undefined, "a malformed ID never reaches GHL");
    assert.ok(!ghl.calls.some(call => call.path.includes("bad")));
  } finally { await proxy.dispose(); }
});

test("getPlayerDetail joins D1 by contact ID (and an unlinked registration by the contact's email): newest registration, closer, payment, pause and activity", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    resetFieldCache();
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('closer-1','Jaden L.','jaden@example.test','closer','active',1,0)").run();
    const submit = (id: string, at: string, status: string, contact: string | null, email = "james@example.test") => database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_user_id,submitted_by_email)
      VALUES (?,?,?,?,?,?,'{}','[]',?,'closer-1','jaden@example.test')`).bind(id, at, at, at, email, contact, status).run();
    await submit("s-old", "2026-08-01T10:00:00.000Z", "approved", "c1");
    await submit("s-new", "2026-09-01T10:00:00.000Z", "approved", "c1");
    await submit("s-unlinked", "2026-07-01T10:00:00.000Z", "rejected", null, "JAMES@example.test");
    await submit("s-other", "2026-09-02T10:00:00.000Z", "approved", "c2", "other@example.test");
    await database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at,ghl_contact_id) VALUES ('d1','s-new','approved','pending_review',NULL,'closer-1','2026-09-03T10:00:00.000Z','c1')").run();
    await database.prepare("INSERT INTO payment_links(id,submission_id,token_hash,created_by_user_id,created_at,expires_at,sent_at) VALUES ('l1','s-new','h1','closer-1','2026-09-01T11:00:00.000Z','2026-09-08T11:00:00.000Z','2026-09-01T11:00:01.000Z')").run();
    await database.prepare("INSERT INTO player_pause(id,contact_id,reason,started_at,actor_user_id) VALUES ('x1','c1','Injured','2026-09-05T10:00:00.000Z','closer-1')").run();
    const common = { submissionId: "s-new", currency: "USD", actorUserId: "closer-1", ghlContactId: "c1" };
    await postEntries(database, [
      { ...common, entryId: "price", type: "price", amountMinor: 120000, at: "2026-09-01T10:00:00.000Z" },
      { ...common, entryId: "pay1", type: "payment_reported", amountMinor: 40000, paidOn: "2026-09-02", at: "2026-09-02T10:00:00.000Z" },
      { ...common, entryId: "ver1", type: "payment_verified", relatedEntryId: "pay1", amountMinor: 40000, paidOn: "2026-09-02", at: "2026-09-04T10:00:00.000Z" },
    ]);
    // Plan 0083: the status is D1's (completed), not what GHL's tags and Program Status say (paused).
    await database.prepare("INSERT INTO player_contacts(contact_id,status,added_by,created_at,updated_at) VALUES ('c1','completed','apply-1','t','t')").run();
    const ghl = mockGhl({ c1: { ...james, tags: ["program_paused", "pro_pathway", "shortlist_completed"], customFields: [...james.customFields, { id: "ps", value: "Pause" }, { id: "vd", value: "https://example.test/v" }] } });
    const detail = await getPlayerDetail(ghl.config, database, "c1");
    assert.ok(detail);
    assert.deepEqual(detail.submission, { id: "s-new", status: "approved", submittedAt: "2026-09-01T10:00:00.000Z" }, "the newest registration of this contact");
    assert.deepEqual(detail.closer, { name: "Jaden L." });
    assert.deepEqual(detail.payment, { label: "Deposit paid", priceMinor: 120000, verifiedMinor: 40000, remainingMinor: 80000, currency: "USD" });
    assert.deepEqual(detail.pause, { reason: "Injured", startedAt: "2026-09-05T10:00:00.000Z" });
    assert.equal(detail.player.list, "completed");
    assert.deepEqual(programBadge(detail.player), { label: "Completed", tone: "info" });
    assert.deepEqual([detail.nextAction.kind, detail.nextAction.title], ["payment", "Balance outstanding"]);
    assert.deepEqual(detail.activity.map(event => event.title), [
      "Paused: Injured", "Payment of $400.00 verified", "Registration approved", "Payment of $400.00 reported", "Payment link sent",
      "Registration submitted by Jaden L.", "Registration submitted by Jaden L.", "Registration submitted by Jaden L.",
    ], "three registrations (two linked, one by email), never another contact's");
    assert.ok(!detail.activity.some(event => event.id.includes("s-other")));
    assert.ok(ghl.calls.every(call => call.method === "GET"), "no GHL write");
  } finally { await proxy.dispose(); }
});

test("the tabs on a player's My profile (owner, 18 Nov; issue #143 and plans 0073 and 0091 before it): Overview and Activity; CV and video are wizard steps and Intake is gone, so ?tab=cv|video|assets|intake is Overview here", () => {
  assert.deepEqual(detailTabs("player").map(tab => tab.value), ["overview", "activity"]);
  assert.deepEqual(detailTabs("player").map(tab => tab.label), ["Overview", "Activity"]);
  assert.equal(detailTab("intake", "player"), "overview");
  assert.equal(detailTab("ghl", "player"), "overview", "issue #394: no GHL Details for a player either");
  assert.deepEqual(detailTabs().map(tab => tab.value), ["overview", "ghl", "assets", "opportunities", "activity", "social", "payments"], "admins keep their seven, in order (plan 0086 adds Intake, issue #394 renames it GHL Details)");
  assert.deepEqual(detailTabs().map(tab => tab.label), ["Overview", "GHL Details", "Assets", "Opportunities", "Activity", "Social Media", "Payments"]);
  assert.equal(detailTab("ghl"), "ghl");
  assert.equal(detailTab("intake"), "ghl", "issue #394: an old staff ?tab=intake link opens GHL Details");
  assert.equal(detailTab("documents"), "overview", "Documents is gone (plan 0075)");
  for (const value of ["payments", "opportunities", "documents", "social", "x", null]) assert.equal(detailTab(value, "player"), "overview");
  for (const value of ["assets", "cv", "video"]) assert.equal(detailTab(value, "player"), "overview", `${value}: the My profile page sends it to the wizard first`);
  assert.equal(detailTab("activity", "player"), "activity");
  for (const value of ["cv", "video"]) assert.equal(detailTab(value), "overview", `an admin cannot select ${value}`);
  assert.equal(detailTab("assets"), "assets", "unchanged for an admin");
  assert.equal(detailTab("payments"), "payments", "unchanged for an admin");
});
