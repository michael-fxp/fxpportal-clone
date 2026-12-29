import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { PlayerCard } from "../src/components/players-page";
import { PlayerDetailView } from "../src/components/player-detail";
import { PlayerVideoStepView } from "../src/components/player-video-board";
import { PlayerWizardView } from "../src/components/player-wizard";
import { frameJourney, journeyTracker } from "../src/lib/journey-tracker";
import { ACTIVE_CHILD_HEADER } from "../src/lib/portal-context";
import { cellText } from "../src/lib/player-export";
import { parsePlayerQuery } from "../src/lib/player-query";
import type { PlayerDetail } from "../src/lib/player-detail";
import type { Player } from "../src/lib/players";
import type { ShortlistView } from "../src/lib/shortlist-form";
import { FOOTAGE_ALREADY_SENT, TOO_FEW_CLIPS_BUTTON } from "../src/lib/too-few-clips";
import type { PlayerVideoCardData } from "../src/lib/video";
import { GET as videoCard, POST as sendFootage } from "../src/app/api/player/video/route";
import { POST as markRoute } from "../src/app/api/player/video/too-few-clips/route";
import { GET as readShortlist, PUT as saveShortlist } from "../src/app/api/player/shortlist/route";
import type { GhlConfig } from "../src/server/ghl";
import { planAction } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { getOwnPlayerJourney, getPlayerDetail } from "../src/server/player-detail";
import { queryPlayers } from "../src/server/players-store";
import { ownBalance, ownShortlistCard, shortlistFormAccess } from "../src/server/shortlist-form";
import { anonymisePlayer, exportPlayerData, requestDeletion } from "../src/server/privacy";
import { accountReadiness } from "../src/server/staff-readiness";
import { fundsReceivedTooFewClipsNotice } from "../src/server/too-few-clips";
import { withdrawPlayerVideo } from "../src/server/withdrawals";
import { ownContactIds } from "../src/server/contact-ownership";
import { cookieFor, routeRequest, withBindings } from "./player-import-fixtures";
import { openPortalDb } from "./portal-db";

/*
 * Issue #822: "I don't have enough clips yet" on the video step. The player goes on without footage, staff see the mark with its date and admins get one notice, both only once the
 * first funds are confirmed (as #819 does with footage), nobody writes to the player or the parent, and footage or an anonymise removes the mark. Real route handlers and session
 * cookies on a local D1; no network. The first player waits for funds, the others are funded.
 */
Object.assign(globalThis, { React });
const STATE = "proof_uploaded" as const, CONTACT = seedContactId(STATE), ACCOUNT = `seed-pay-${STATE}`, OTHER = "seed-pay-funds_received", OTHER_CONTACT = seedContactId("funds_received");
const SPLIT = "seed-pay-funds_received_split", SPLIT_CONTACT = seedContactId("funds_received_split"), LORE = { id: "lore", role: "admin", status: "active", isFundsReviewer: true };
const BEA_SUBMISSION = "sub-bea", GHL_CONTACT = "ghlContact822", HIGHLIGHT = "https://www.youtube.com/watch?v=eeeeeeeeeee";
const AT = "2026-11-18T10:00:00.000Z", CONFIG = { token: "", locationId: "", contactType: "", readOnly: true } as GhlConfig;
const VALID = { photos: ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], clips: [{ url: "https://youtu.be/clip1", title: "Header goal", timestamps: "0:00 - 2:10", linkKind: "full", durationSeconds: 5400 }], clipNote: "Jersey 9" };
const FORM = {
  freeAgent: true, currentClub: "", contractExpiry: "", passports: ["IT"], noVisa: true, visasHeld: "", visaExpiry: "", positions: ["ST"],
  availableDate: "2027-01-15", countryPreferences: ["ES"], videoHighlight: "", fullMatch: "", transfermarkt: "",
};
const realFetch = globalThis.fetch, network: string[] = [];
test.before(() => { globalThis.fetch = (async (input: unknown) => { network.push(String(input)); throw new Error("Network is off in tests."); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });
const batch = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const { log, error, warn } = console; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { Object.assign(console, { log, error, warn }); } };
const html = (element: React.ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: { refresh: () => undefined } as never }, createElement(SearchParamsContext.Provider, { value: new URLSearchParams() }, element)));

type Route = (request: Request) => Promise<Response>;
/** Three players of the new flow (one before funds, one after, one after with a second payment to come), two active admins and one disabled, a guardian of the first player, and a guardian and an editor who are nothing to them. */
async function world({ guide = false } = {}) {
  const opened = await openPortalDb(), { database, files } = opened;
  await database.prepare(`INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('lore','Lore','lore@example.test','admin','active',1,0,0),
    ('ada','Ada','ada@example.test','admin','active',1,0,0), ('old','Old','old@example.test','admin','disabled',1,0,0), ('ed','Eddie','ed@example.test','staff','active',1,0,0),
    ('pat','Pat Parent','pat@example.test','parent','active',1,0,0), ('sam','Sam Stranger','sam@example.test','parent','active',1,0,0)`).run();
  await batch(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of [STATE, "funds_received", "funds_received_split"] as const) await batch(database, seedPlayerSql(state, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30" }));
  await database.prepare("UPDATE account SET is_funds_reviewer = 1 WHERE id = 'lore'").run();
  await database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('pat', ?)").bind(ACCOUNT).run();
  await database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('sam', ?)").bind(OTHER).run();
  for (const [key, value] of [["shortlist_v1", "on"], ...(guide ? [["filming_guide_video_url", "https://example.com/guide.mp4"]] : [])]) {
    await database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(key, value, AT).run();
  }
  const cookies: Record<string, string> = {};
  const call = async (route: Route, path: string, who: string, method: string, body?: unknown, child?: string, origin?: string) => {
    const cookie = who ? cookies[who] ??= await cookieFor(database, who) : "", request = routeRequest(path, body, cookie, method, origin);
    if (child) request.headers.set(ACTIVE_CHILD_HEADER, child);
    const response = await quietly(() => withBindings(database, files, () => route(request)));
    return { status: response.status, body: await response.json().catch(() => ({})) as Record<string, unknown> & { error?: string } };
  };
  const mark = (who = ACCOUNT, body: unknown = { tooFewClips: true }, child?: string, origin?: string) => call(markRoute, "/api/player/video/too-few-clips", who, "POST", body, child, origin);
  const card = async (who = ACCOUNT) => (await call(videoCard, "/api/player/video", who, "GET")).body as unknown as PlayerVideoCardData;
  /** The real way the first player's funds land: the first payment recorded, then Funds received. */
  const land = async (submission = seedSubmissionId(STATE)) => {
    const flow: FlowDeps = { database, files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: "http://localhost:3000", zone: "UTC" };
    const path = `/api/approvals/${submission}/plan`;
    for (const body of [{ action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: "2026-11-18" }, { action: "funds_received" }]) {
      const response = await quietly(() => planAction(routeRequest(path, body, "", "POST"), flow, LORE as never, submission));
      assert.equal(response.status, 200, await response.clone().text());
    }
  };
  /** The first player's contact and registration move to another account (Bea), with her email. */
  const bea = () => database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('bea','Bea','bea@example.test','player','active',1,0,0)").run();
  const reassign = async () => {
    await bea();
    await database.prepare("UPDATE onboarding_submissions SET player_account_id = 'bea', player_email = 'bea@example.test', answers_json = json_set(answers_json, '$.playerEmail', 'bea@example.test') WHERE id = ?").bind(seedSubmissionId(STATE)).run();
    await database.prepare("UPDATE player_account_contacts SET account_id = 'bea' WHERE contact_id = ?").bind(CONTACT).run();
    await database.prepare("UPDATE player_contacts SET email = 'bea@example.test' WHERE contact_id = ?").bind(CONTACT).run();
  };
  /** A closer reuses the first player's GHL lead for Bea: her own, newer registration on the same contact, which now has her email. The first player has the login link of an import. */
  const reuse = async () => {
    await bea();
    const copy = async (table: string, key: string, changes: Record<string, string>) => {
      const row = { ...(await database.prepare(`SELECT * FROM ${table} WHERE ${key} = ?`).bind(seedSubmissionId(STATE)).first<Record<string, unknown>>())!, ...changes };
      await database.prepare(`INSERT INTO ${table}(${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`).bind(...Object.values(row)).run();
    };
    await copy("onboarding_submissions", "id", { id: BEA_SUBMISSION, player_account_id: "bea", player_email: "bea@example.test", submitted_at: "2026-11-17T10:00:00.000Z", answers_json: JSON.stringify({ firstName: "Bea", lastName: "Reused", playerEmail: "bea@example.test" }) });
    await copy("payment_plans", "submission_id", { submission_id: BEA_SUBMISSION, public_code: "BEA822", reference: "BEA-REF" });
    await copy("plan_payments", "submission_id", { id: "pp-bea", submission_id: BEA_SUBMISSION });
    await copy("invoice_details", "submission_id", { submission_id: BEA_SUBMISSION, account_id: "bea" });
    await database.prepare("UPDATE player_contacts SET first_name = 'Bea', last_name = 'Reused', email = 'bea@example.test' WHERE contact_id = ?").bind(CONTACT).run();
    await database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES (?, ?, 'import')").bind(ACCOUNT, CONTACT).run();
  };
  /** A contact of GHL itself (`GHL_CONTACT`), with its D1 copy, in place of the first player's portal-only one. `link`: its highlight video, as the sync writes it. */
  const syncGhl = async (link: string) => {
    for (const [table, column] of [["onboarding_submissions", "ghl_contact_id"], ["player_account_contacts", "contact_id"], ["player_contacts", "contact_id"]]) await database.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`).bind(GHL_CONTACT, CONTACT).run();
    await database.prepare("INSERT INTO ghl_fields(id, field_key, name, data_type, updated_at) VALUES ('f-video', 'contact.video_highlight', 'Video Highlight', 'TEXT', ?) ON CONFLICT DO NOTHING").bind(AT).run();
    const now = new Date().toISOString(), email = "pay-proof-uploaded@example.test", copied = JSON.stringify({ id: GHL_CONTACT, firstName: "Pay", lastName: "Ghl", email, custom: { "contact.video_highlight": link } });
    await database.prepare(`INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at) VALUES (?1, 'Pay', 'Ghl', ?2, 'onboarding', ?3, ?4, ?5, 'sync', ?5, ?5)
      ON CONFLICT(contact_id) DO UPDATE SET list_json = excluded.list_json, contact_json = excluded.contact_json, contact_copied_at = excluded.contact_copied_at`).bind(GHL_CONTACT, email, JSON.stringify({ name: "Pay Ghl", email, videoUrl: link }), copied, now).run();
  };
  const anonymise = async (account: string) => {
    await requestDeletion(database, { id: account, name: "Pay" });
    const { id } = (await database.prepare("SELECT id FROM deletion_requests WHERE account_id = ?").bind(account).first<{ id: string }>())!;
    await anonymisePlayer({ database, files: files as never }, id, { id: "lore" });
  };
  const withdraw = async () => {
    const { id } = (await database.prepare("SELECT id FROM player_videos WHERE ghl_contact_id = ?").bind(CONTACT).first<{ id: string }>())!;
    await quietly(() => withdrawPlayerVideo(database, files as never, CONTACT, { kind: "player", id: ACCOUNT }, { id }));
  };
  const footage = () => call(sendFootage, "/api/player/video", ACCOUNT, "POST", VALID);
  const marks = async () => (await database.prepare("SELECT account_id, marked_at, marked_by FROM player_few_clips WHERE cleared_at IS NULL ORDER BY account_id").all<{ account_id: string; marked_at: string; marked_by: string }>()).results;
  /** The bell notices, without the mark's id in their link. */
  const notices = async () => (await database.prepare("SELECT account_id, kind, title, href FROM notifications WHERE kind = 'too_few_clips' ORDER BY account_id, href").all<{ account_id: string; kind: string; title: string; href: string }>()).results
    .map(row => { assert.match(row.href, /\?clips=[0-9a-f-]{36}$/); return { ...row, href: row.href.split("?")[0] }; });
  const detail = (contact = CONTACT) => quietly(() => getPlayerDetail(CONFIG, database, contact)) as Promise<PlayerDetail>;
  const listed = async () => (await queryPlayers(database, parsePlayerQuery("tab=all"), { zone: "UTC" })).rows;
  return { ...opened, database, files, call, mark, card, land, reassign, reuse, syncGhl, anonymise, withdraw, footage, marks, notices, detail, listed };
}

test("AC1, AC2, AC3, AC6: a player with no clips confirms; one mark with the date, one notice for each active admin, and nothing for the player or the parent", async () => {
  const s = await world();
  try {
    network.length = 0;
    const [first, second] = await Promise.all([s.mark(OTHER), s.mark(OTHER)]);
    assert.deepEqual([first.status, second.status], [200, 200], "a double press");
    assert.equal((await s.mark(OTHER)).status, 200, "a later press");
    const [row, ...more] = await s.marks();
    assert.deepEqual([row.account_id, row.marked_by, more.length], [OTHER, OTHER, 0]);
    assert.ok(Math.abs(Date.parse(row.marked_at) - Date.now()) < 60_000 && first.body.markedAt === row.marked_at);
    const notices = await s.notices();
    assert.deepEqual(notices.map(notice => [notice.account_id, notice.kind, notice.href]), [["ada", "too_few_clips", `/players/${OTHER_CONTACT}`], ["lore", "too_few_clips", `/players/${OTHER_CONTACT}`]]);
    assert.match(notices[0].title, /^Pay .* said they don't have enough clips yet$/);
    assert.deepEqual(network, [], "no email, and nothing else leaves the portal");
  } finally { await s.proxy.dispose(); }
});

test("AC6: the guardian marks their own child, by their own account; no one else can mark a player, and the body cannot name one", async () => {
  const s = await world();
  try {
    for (const [who, status] of [["", 401], ["lore", 403], ["ed", 403]] as const) assert.equal((await s.mark(who)).status, status, who || "signed out");
    assert.equal((await s.mark("sam", { tooFewClips: true }, ACCOUNT)).status, 409, "a guardian who names another family's child");
    assert.equal((await s.mark("pat", { tooFewClips: true })).status, 409, "a guardian's write that names no child");
    assert.equal((await s.mark(ACCOUNT, { tooFewClips: true }, undefined, "https://evil.test")).status, 403, "another site");
    for (const body of [undefined, {}, { tooFewClips: false }, { tooFewClips: true, contactId: CONTACT }, { tooFewClips: true, accountId: ACCOUNT }]) assert.equal((await s.mark(OTHER, body ?? null)).status, 400);
    assert.deepEqual([await s.marks(), await s.notices()], [[], []]);
    assert.equal((await s.mark("pat", { tooFewClips: true }, ACCOUNT)).status, 200);
    assert.deepEqual((await s.marks()).map(row => [row.account_id, row.marked_by]), [[ACCOUNT, "pat"]]);
  } finally { await s.proxy.dispose(); }
});

test("AC4: footage removes the mark; a player with footage cannot be marked; after a withdrawal they can say it again", async () => {
  const s = await world();
  try {
    await s.land(); await s.mark(); await s.mark(OTHER);
    assert.ok((await s.detail()).tooFewClipsAt);
    assert.equal((await s.footage()).status, 200);
    assert.deepEqual((await s.marks()).map(row => row.account_id), [OTHER], "only the sender's mark goes");
    assert.deepEqual([(await s.detail()).tooFewClipsAt, (await s.listed()).find(row => row.id === CONTACT)?.tooFewClipsAt], [undefined, undefined]);
    const refused = await s.mark();
    assert.deepEqual([refused.status, refused.body.error], [409, FOOTAGE_ALREADY_SENT]);
    assert.deepEqual([(await s.marks()).length, (await s.notices()).length], [1, 4], "no new mark and no new notice");
    await s.withdraw();
    const form = await s.card();
    assert.ok(form.state === "form" && !form.tooFewClipsAt, "the button is back");
    assert.equal((await s.mark()).status, 200);
    assert.deepEqual([(await s.marks()).length, (await s.notices()).length], [2, 6], "the new mark is told once more");
  } finally { await s.proxy.dispose(); }
});

test("AC5: the filming guide lock refuses footage but not the button", async () => {
  const s = await world({ guide: true });
  try {
    assert.equal((await s.footage()).status, 409, "locked");
    const locked = await s.card();
    assert.ok(locked.state === "form" && locked.guide && !locked.guide.watchedAt);
    const markup = html(createElement(PlayerVideoStepView, { card: locked, onChanged: () => undefined }));
    const button = new RegExp(`<button[^>]*>(?:(?!</button>).)*${TOO_FEW_CLIPS_BUTTON.replace("'", "&#x27;")}`).exec(markup)?.[0] ?? "";
    assert.ok(button && !/ disabled=""| aria-disabled="true"/.test(button.slice(0, button.indexOf(">"))), button);
    assert.equal((await s.mark()).status, 200);
    assert.ok((await s.card() as { tooFewClipsAt?: string }).tooFewClipsAt);
  } finally { await s.proxy.dispose(); }
});

test("AC8: the step is not done, the score has no points for it, and Home goes to what is still the player's", async () => {
  const s = await world();
  try {
    const own = { id: ACCOUNT, email: "pay-proof-uploaded@example.test", name: "Pay" };
    const video = async () => { const journey = await quietly(() => getOwnPlayerJourney(CONFIG, s.database, own)); return { journey, step: journey.steps.find(step => step.id === "video")! }; };
    assert.equal((await video()).step.phase, "action");
    await s.mark();
    const { journey, step } = await video();
    assert.deepEqual([step.phase, step.state === "done"], ["waiting", false]);
    const footage = journeyTracker({ ...frameJourney(null, journey, false)!, details: true, welcome: true }).subSteps.find(sub => sub.key === "footage")!;
    assert.deepEqual([footage.detail, footage.state], ["Not enough clips yet", "team"]);
    // Everything else done: the profile still stops short of live.
    await s.database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,created_at,updated_at) VALUES (?,?,'Made Up','generated','approved',?,?)").bind(CONTACT, ACCOUNT, AT, AT).run();
    await s.database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(seedSubmissionId(STATE)).run();
    const readiness = (await accountReadiness(s.database, ACCOUNT))!, row = readiness.rows.find(item => item.id === "video")!;
    assert.ok(readiness.score <= 80 && row.state === "team", JSON.stringify(readiness));
  } finally { await s.proxy.dispose(); }
});

test("AC8: Continue on the skipped video step opens an earlier step that is still the player's, and shows for nobody else", () => {
  const steps = [{ id: "cv", title: "CV information", state: "current", phase: "action" }, { id: "video", title: "Footage", state: "pending", phase: "waiting" }] as never;
  const wizard = (journey: object, phases = steps) => html(createElement(PlayerWizardView, { detail: { player: {}, journey } as never, steps: phases, selected: "video", onSelect: () => undefined }));
  assert.match(wizard({ video: null, tooFewClips: true }), />Continue</);
  assert.doesNotMatch(wizard({ video: "admin_review" }), />Continue</);
  assert.doesNotMatch(wizard({ video: null, tooFewClips: true }, [{ id: "video", title: "Footage", state: "current", phase: "waiting" }] as never), />Continue</, "nothing is left to do");
});

test("AC9: after the confirm the Shortlist form opens, on the video step too, and saves without the video link; footage sent later keeps it", async () => {
  const s = await world();
  try {
    const read = () => s.call(readShortlist, "/api/player/shortlist", ACCOUNT, "GET");
    assert.equal((await read()).status, 404, "closed before");
    const before = await s.card();
    assert.ok(before.state === "form" && !before.shortlist);
    await s.mark();
    const opened = await read(), view = opened.body.view as ShortlistView;
    assert.deepEqual([opened.status, opened.body.open, view.linkLater], [200, true, true]);
    const card = await s.card();
    assert.ok(card.state === "form" && card.shortlist);
    const saved = await s.call(saveShortlist, "/api/player/shortlist", ACCOUNT, "PUT", { ...FORM, formKey: view.formKey });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal((await s.footage()).status, 200);
    const later = await read();
    assert.ok((later.body.view as ShortlistView).submittedAt);
  } finally { await s.proxy.dispose(); }
});

test("AC7: the video step has the button; once marked, the date and what comes next stand in its place, and the footage form stays", () => {
  const step = (card: object) => html(createElement(PlayerVideoStepView, { card: { state: "form", cvUrl: "", ...card } as PlayerVideoCardData, onChanged: () => undefined })), name = TOO_FEW_CLIPS_BUTTON.replace("'", "&#x27;");
  assert.ok(step({}).includes(name));
  const marked = step({ tooFewClipsAt: "2026-12-28T04:00:00Z", shortlist: { form: null } });
  assert.ok(!marked.includes(name));
  assert.match(marked, /On 28\/12\/2026 you told us/);
  assert.match(marked, /href="\/player\/shortlist"/);
  assert.match(marked, /footage-form/);
  const sent = step({ state: "complete", videoUrl: "https://example.com/v" });
  assert.ok(!sent.includes(name));
});

test("AC2, AC10: the Players list, its card and its export, and Player Detail show the mark and its date once the first funds are confirmed", async () => {
  const s = await world();
  try {
    await s.mark(); await s.land();
    await s.database.prepare("UPDATE player_few_clips SET marked_at = '2026-12-27T20:00:00.000Z'").run();
    const rowFor = async (match: (row: Player) => boolean) => (await s.listed()).find(match)!;
    const asContact = await rowFor(row => row.id === CONTACT);
    assert.equal(asContact?.tooFewClipsAt, "2026-12-27T20:00:00.000Z");
    assert.match(html(createElement(PlayerCard, { row: asContact, handlers: {} as never })), /No clips yet<.*since December 28, 2026/s);
    assert.equal(cellText(asContact, "video"), "No clips yet (since December 28, 2026)");
    // A highlight video link in GHL is a video: the mark is not shown.
    const setLink = (link: string) => s.database.prepare("UPDATE player_contacts SET list_json = json_set(list_json, '$.videoUrl', ?) WHERE contact_id = ?").bind(link, CONTACT).run();
    await setLink("https://example.com/highlight");
    const linked = await rowFor(row => row.id === CONTACT);
    assert.deepEqual([linked.video, linked.tooFewClipsAt], ["Link only", undefined]);
    await setLink("");
    // A player who is listed by their open registration only.
    await s.database.prepare("DELETE FROM player_contacts WHERE contact_id = ?").bind(CONTACT).run();
    const asRegistration = await rowFor(row => row.id === seedSubmissionId(STATE));
    assert.ok(asRegistration.registration && asRegistration.tooFewClipsAt);
    const detail = await s.detail();
    assert.ok(detail.tooFewClipsAt);
    assert.match(html(createElement(PlayerDetailView, { detail, now: Date.now(), tab: "overview", onTabChange: () => undefined, zone: "Asia/Manila" })), /No clips yet since December 28, 2026/);
  } finally { await s.proxy.dispose(); }
});

test("AC11: anonymising a player removes their mark and the notices that name them, also after footage; another player's stay; the export has the mark", async () => {
  const s = await world();
  try {
    await s.mark(); await s.mark(OTHER);
    assert.ok(((await exportPlayerData(s.database, ACCOUNT))!.tooFewClips as { markedAt: string }[])[0].markedAt);
    const left = async () => ({ marks: (await s.marks()).map(row => row.account_id), notices: (await s.notices()).filter(notice => notice.kind === "too_few_clips").map(notice => notice.href) });
    await s.anonymise(ACCOUNT);
    assert.deepEqual(await left(), { marks: [OTHER], notices: [`/players/${OTHER_CONTACT}`, `/players/${OTHER_CONTACT}`] });
    await s.database.prepare("UPDATE player_few_clips SET cleared_at = ?").bind(AT).run();
    await s.anonymise(OTHER);
    assert.deepEqual(await left(), { marks: [], notices: [] }, "a notice whose mark is already gone");
  } finally { await s.proxy.dispose(); }
});

test("AC2, #819: before the first funds are confirmed staff see no mark and hear nothing, in no list, card, export, detail or score; with the funds they see the player's date, and each admin is told once", async () => {
  const s = await world();
  try {
    const staff = async () => {
      const row = (await s.listed()).find(item => item.id === CONTACT)!, detail = await s.detail();
      return JSON.stringify({ row, card: html(createElement(PlayerCard, { row, handlers: {} as never })), cell: cellText(row, "video"), detail, notices: await s.notices(), readiness: await accountReadiness(s.database, ACCOUNT) });
    };
    const before = await staff();
    const { markedAt } = (await s.mark()).body;
    assert.equal(await staff(), before, "nothing staff read changes with the mark");
    assert.ok((await s.card() as { tooFewClipsAt?: string }).tooFewClipsAt, "the player's own step has it at once");
    await s.land();
    assert.equal((await s.detail()).tooFewClipsAt, markedAt);
    assert.equal((await s.listed()).find(item => item.id === CONTACT)?.tooFewClipsAt, markedAt);
    const told = [["ada", `/players/${CONTACT}`], ["lore", `/players/${CONTACT}`]], notices = async () => (await s.notices()).map(notice => [notice.account_id, notice.href]);
    assert.deepEqual(await notices(), told);
    assert.match((await s.notices())[0].title, /^Pay .* said they don't have enough clips yet$/);
    await fundsReceivedTooFewClipsNotice(s.database, seedSubmissionId(STATE), "2026-11-18T10:00:00.000Z").run();
    await s.mark();
    assert.deepEqual(await notices(), told, "once");
  } finally { await s.proxy.dispose(); }
});

test("AC4, #819: footage sent before the first funds are confirmed: staff never hear of the mark, also after the funds", async () => {
  const s = await world();
  try {
    await s.mark();
    assert.equal((await s.footage()).status, 200);
    const seen = async () => [(await s.notices()).length, (await s.detail()).tooFewClipsAt, (await s.listed()).find(row => row.id === CONTACT)?.tooFewClipsAt];
    assert.deepEqual(await seen(), [0, undefined, undefined]);
    await s.land();
    assert.deepEqual(await seen(), [0, undefined, undefined]);
  } finally { await s.proxy.dispose(); }
});

test("AC9, #819: a marked player who submits the Shortlist form with no video is not asked for the balance, on the Home card or the page; the approved video asks for it", async () => {
  const s = await world();
  try {
    const deps = { database: s.database, zone: "UTC" };
    const asked = async () => {
      const access = await shortlistFormAccess(deps, SPLIT, SPLIT_CONTACT), card = await ownShortlistCard(deps, SPLIT);
      assert.ok(access.open);
      return { submitted: !!card?.form?.submittedAt, card: !!(card?.owing || card?.balance), page: !!(await ownBalance(deps, SPLIT, access)) };
    };
    await s.mark(SPLIT);
    const { view } = (await s.call(readShortlist, "/api/player/shortlist", SPLIT, "GET")).body as unknown as { view: ShortlistView };
    assert.equal((await s.call(saveShortlist, "/api/player/shortlist", SPLIT, "PUT", { ...FORM, formKey: view.formKey })).status, 200);
    assert.deepEqual(await asked(), { submitted: true, card: false, page: false });
    const setVideo = (status: string) => s.database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v1', ?1, 'Pay', ?2, ?3, ?3) ON CONFLICT(id) DO UPDATE SET status = excluded.status").bind(SPLIT_CONTACT, status, AT).run();
    await setVideo("admin_review");
    assert.deepEqual(await asked(), { submitted: true, card: false, page: false });
    await setVideo("done");
    assert.deepEqual(await asked(), { submitted: true, card: true, page: true });
  } finally { await s.proxy.dispose(); }
});

test("AC11: anonymising removes the notices that name the player also when footage cleared the mark and the contact's email changed in GHL since", async () => {
  const s = await world();
  try {
    await s.land(); await s.mark(); await s.mark(OTHER);
    assert.equal((await s.footage()).status, 200);
    assert.equal((await s.notices()).filter(notice => notice.href.endsWith(CONTACT)).length, 2);
    // Linked only through the registration, and the synced copy has another email: the contact is no longer provably the account's.
    await s.database.prepare("DELETE FROM player_account_contacts WHERE contact_id = ?").bind(CONTACT).run();
    await s.database.prepare("UPDATE player_contacts SET email = 'new-address@example.test' WHERE contact_id = ?").bind(CONTACT).run();
    assert.equal((await ownContactIds(s.database, ACCOUNT, [CONTACT])).size, 0);
    await s.anonymise(ACCOUNT);
    assert.deepEqual((await s.notices()).map(notice => notice.href), [`/players/${OTHER_CONTACT}`, `/players/${OTHER_CONTACT}`]);
    assert.equal((await s.database.prepare("SELECT COUNT(*) AS n FROM player_few_clips WHERE account_id = ?").bind(ACCOUNT).first<{ n: number }>())!.n, 0);
  } finally { await s.proxy.dispose(); }
});

test("AC6: a mark is its account's: the next account of the contact inherits it nowhere (footage, Shortlist, wizard, staff views, the funds notice), and makes its own", async () => {
  const s = await world();
  try {
    await s.mark(); await s.reassign();
    const card = await s.card("bea");
    assert.ok(card.state === "form" && !card.tooFewClipsAt && !card.shortlist, JSON.stringify(card));
    assert.equal((await s.call(readShortlist, "/api/player/shortlist", "bea", "GET")).status, 404, "her Shortlist form is closed until her footage or her own mark");
    const step = async () => (await quietly(() => getOwnPlayerJourney(CONFIG, s.database, { id: "bea", email: "bea@example.test", name: "Bea" }))).steps.find(item => item.id === "video")!.phase;
    assert.equal(await step(), "action");
    await s.land();
    const staff = async () => [(await s.detail()).tooFewClipsAt, (await s.listed()).find(row => row.id === CONTACT)?.tooFewClipsAt, (await accountReadiness(s.database, "bea"))!.rows.find(row => row.id === "video")!.state === "team", (await s.notices()).length];
    assert.deepEqual(await staff(), [undefined, undefined, false, 0], "the old account's mark tells staff nothing about her");
    assert.ok([403, 409].includes((await s.mark()).status), "the old account cannot mark the contact any more");
    assert.equal((await s.notices()).length, 0);
    const own = await s.mark("bea");
    assert.equal(own.status, 200);
    assert.deepEqual(await staff(), [own.body.markedAt, own.body.markedAt, true, 2], "her own mark, with her own date, told once");
    assert.equal(await step(), "waiting");
  } finally { await s.proxy.dispose(); }
});

test("AC11: anonymising an account removes its own notices only: the next owner of the contact keeps theirs, and their mark", async () => {
  const s = await world();
  try {
    await s.land(); await s.mark();
    assert.equal((await s.footage()).status, 200);
    await s.withdraw(); await s.reassign();
    assert.equal((await s.mark("bea")).status, 200);
    const ids = async () => (await s.database.prepare("SELECT id FROM notifications WHERE kind = 'too_few_clips' ORDER BY rowid").all<{ id: string }>()).results.map(row => row.id), before = await ids();
    assert.equal(before.length, 4, "two for each account");
    assert.ok(before.every(id => id.length <= 64), "the bell's read call takes the id");
    await s.anonymise(ACCOUNT);
    assert.deepEqual(await ids(), before.slice(2), "only hers are left");
    assert.deepEqual((await s.marks()).map(row => row.account_id), ["bea"]);
    assert.ok((await s.detail()).tooFewClipsAt);
    await s.anonymise("bea");
    assert.deepEqual([await ids(), await s.marks()], [[], []]);
  } finally { await s.proxy.dispose(); }
});

test("AC2, AC6, AC11: a GHL lead reused for a second player, while the first keeps the login link: she marks herself; the list, Player Detail and the bell have only her mark, and anonymising her takes only hers", async () => {
  const s = await world();
  try {
    await s.mark();
    await s.database.prepare("UPDATE player_few_clips SET marked_at = '2026-11-18T11:00:00.000Z'").run();
    await s.reuse();
    const card = await s.card("bea");
    assert.ok(card.state === "form" && !card.tooFewClipsAt, "his mark is not on her step");
    const { status, body } = await s.mark("bea");
    assert.equal(status, 200, JSON.stringify(body));
    await s.land(BEA_SUBMISSION);
    assert.deepEqual([...new Set((await s.listed()).flatMap(row => row.tooFewClipsAt ?? []))], [body.markedAt]);
    assert.equal((await s.detail()).tooFewClipsAt, body.markedAt);
    assert.deepEqual((await s.notices()).map(notice => [notice.account_id, notice.title, notice.href]), ["ada", "lore"].map(admin => [admin, "Bea said they don't have enough clips yet", `/players/${CONTACT}`]));
    await s.anonymise("bea");
    assert.deepEqual([(await s.notices()).length, (await s.marks()).map(row => row.account_id)], [0, [ACCOUNT]]);
  } finally { await s.proxy.dispose(); }
});

test("AC2, #819: a GHL lead reused for a second player who never says it: her Funds received sends nothing, and staff see no mark on her", async () => {
  const s = await world();
  try {
    await s.mark(); await s.reuse(); await s.land(BEA_SUBMISSION);
    assert.deepEqual([(await s.notices()).length, (await s.detail()).tooFewClipsAt, (await s.listed()).filter(row => row.tooFewClipsAt).length], [0, undefined, 0]);
    assert.equal((await accountReadiness(s.database, "bea"))!.rows.find(row => row.id === "video")!.state === "team", false);
  } finally { await s.proxy.dispose(); }
});

test("AC9: a new-flow player who submitted the form with no video keeps it, with their answers, once GHL gets a highlight link", async () => {
  const s = await world();
  try {
    await s.syncGhl("");
    assert.equal((await s.mark()).status, 200);
    const read = async () => { const { status, body } = await s.call(readShortlist, "/api/player/shortlist", ACCOUNT, "GET"); return { status, view: body.view as ShortlistView }; };
    const save = async (currentClub: string) => (await s.call(saveShortlist, "/api/player/shortlist", ACCOUNT, "PUT", { ...FORM, freeAgent: false, currentClub, contractExpiry: "2027-06-30", formKey: (await read()).view.formKey })).status;
    assert.equal(await save("FC First"), 200);
    await s.syncGhl(HIGHLIGHT);
    assert.equal((await s.card()).state, "complete", "the video step is complete");
    const { status, view } = await read();
    assert.deepEqual([status, view.answers.currentClub, !!view.submittedAt], [200, "FC First", true]);
    assert.equal(await save("FC Second"), 200);
    assert.equal((await read()).view.answers.currentClub, "FC Second");
  } finally { await s.proxy.dispose(); }
});

test("AC2: with no copy of the GHL contact at Funds received, each admin is told once what the player said; a highlight link that comes later hides the mark on the list and Player Detail", async () => {
  const s = await world();
  try {
    await s.syncGhl("");
    assert.equal((await s.mark()).status, 200);
    await s.database.prepare("DELETE FROM player_contacts WHERE contact_id = ?").bind(GHL_CONTACT).run();
    await s.land();
    const told = async () => (await s.notices()).map(notice => [notice.account_id, notice.title, notice.href]), expected = ["ada", "lore"].map(admin => [admin, "Pay proof uploaded said they don't have enough clips yet", `/players/${GHL_CONTACT}`]);
    assert.deepEqual(await told(), expected);
    const shown = async () => [(await s.listed()).filter(row => row.tooFewClipsAt).length, !!(await s.detail(GHL_CONTACT)).tooFewClipsAt];
    await s.syncGhl("");
    assert.deepEqual(await shown(), [1, true]);
    await s.syncGhl(HIGHLIGHT);
    assert.deepEqual([await shown(), await told(), (await s.marks()).length], [[0, false], expected, 1], "GHL changes what the pages show, not the mark");
  } finally { await s.proxy.dispose(); }
});

test("AC2, AC4: footage, its withdrawal and a second mark: each admin gets one new notice, with the new mark's own link", async () => {
  const s = await world();
  try {
    await s.land(); await s.mark();
    const links = async () => (await s.database.prepare("SELECT account_id, href FROM notifications WHERE kind = 'too_few_clips' ORDER BY rowid").all<{ account_id: string; href: string }>()).results;
    const first = await links();
    assert.deepEqual(first.map(row => row.account_id).sort(), ["ada", "lore"]);
    assert.equal((await s.footage()).status, 200);
    await s.withdraw();
    assert.equal((await s.mark()).status, 200); await s.mark();
    const added = (await links()).slice(first.length);
    assert.deepEqual(added.map(row => row.account_id).sort(), ["ada", "lore"]);
    assert.ok(added[0].href === added[1].href && added[0].href !== first[0].href);
  } finally { await s.proxy.dispose(); }
});
