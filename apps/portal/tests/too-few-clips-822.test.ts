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
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { getOwnPlayerJourney, getPlayerDetail } from "../src/server/player-detail";
import { queryPlayers } from "../src/server/players-store";
import { anonymisePlayer, exportPlayerData, requestDeletion } from "../src/server/privacy";
import { accountReadiness } from "../src/server/staff-readiness";
import { withdrawPlayerVideo } from "../src/server/withdrawals";
import { cookieFor, routeRequest, withBindings } from "./player-import-fixtures";
import { openPortalDb } from "./portal-db";

/*
 * Issue #822: "I don't have enough clips yet" on the video step. The player goes on without footage, staff see the mark with its date, admins get one notice, nobody writes to the
 * player or the parent, and footage or an anonymise removes the mark. Real route handlers and session cookies on a local D1, before the player's first funds are confirmed; no network.
 */
Object.assign(globalThis, { React });
const STATE = "proof_uploaded" as const, CONTACT = seedContactId(STATE), ACCOUNT = `seed-pay-${STATE}`, OTHER = "seed-pay-funds_received", OTHER_CONTACT = seedContactId("funds_received");
const AT = "2026-11-18T10:00:00.000Z", CONFIG = { token: "", locationId: "", contactType: "", readOnly: true } as GhlConfig;
const VALID = { photos: ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], clips: [{ url: "https://youtu.be/clip1", title: "Header goal", timestamps: "0:00 - 2:10", linkKind: "full" }], clipNote: "Jersey 9" };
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
/** Two players of the new flow (one before funds, one after), two active admins and one disabled, a guardian of the first player, and a guardian and an editor who are nothing to them. */
async function world({ guide = false } = {}) {
  const opened = await openPortalDb(), { database, files } = opened;
  await database.prepare(`INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('lore','Lore','lore@example.test','admin','active',1,0,0),
    ('ada','Ada','ada@example.test','admin','active',1,0,0), ('old','Old','old@example.test','admin','disabled',1,0,0), ('ed','Eddie','ed@example.test','staff','active',1,0,0),
    ('pat','Pat Parent','pat@example.test','parent','active',1,0,0), ('sam','Sam Stranger','sam@example.test','parent','active',1,0,0)`).run();
  await batch(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of [STATE, "funds_received"] as const) await batch(database, seedPlayerSql(state, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30" }));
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
  const footage = () => call(sendFootage, "/api/player/video", ACCOUNT, "POST", VALID);
  const marks = async () => (await database.prepare("SELECT contact_id, account_id, marked_at, marked_by FROM player_few_clips ORDER BY contact_id").all<{ contact_id: string; account_id: string; marked_at: string; marked_by: string }>()).results;
  const notices = async () => (await database.prepare("SELECT account_id, kind, title, href FROM notifications ORDER BY account_id").all<{ account_id: string; kind: string; title: string; href: string }>()).results;
  const detail = () => quietly(() => getPlayerDetail(CONFIG, database, CONTACT)) as Promise<PlayerDetail>;
  const listed = async () => (await queryPlayers(database, parsePlayerQuery("tab=all"), { zone: "UTC" })).rows;
  return { ...opened, database, files, call, mark, card, footage, marks, notices, detail, listed };
}

test("AC1, AC2, AC3, AC6: a player with no clips confirms; one mark with the date, one notice for each active admin, and nothing for the player or the parent", async () => {
  const s = await world();
  try {
    network.length = 0;
    const [first, second] = await Promise.all([s.mark(), s.mark()]);
    assert.deepEqual([first.status, second.status], [200, 200], "a double press");
    assert.equal((await s.mark()).status, 200, "a later press");
    const [row, ...more] = await s.marks();
    assert.deepEqual([row.contact_id, row.account_id, row.marked_by, more.length], [CONTACT, ACCOUNT, ACCOUNT, 0]);
    assert.ok(Math.abs(Date.parse(row.marked_at) - Date.now()) < 60_000 && first.body.markedAt === row.marked_at);
    const notices = await s.notices();
    assert.deepEqual(notices.map(notice => [notice.account_id, notice.kind, notice.href]), [["ada", "too_few_clips", `/players/${CONTACT}`], ["lore", "too_few_clips", `/players/${CONTACT}`]]);
    assert.match(notices[0].title, /^Pay .* doesn't have enough clips yet$/);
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
    assert.deepEqual((await s.marks()).map(row => [row.contact_id, row.account_id, row.marked_by]), [[CONTACT, ACCOUNT, "pat"]]);
    assert.deepEqual((await s.notices()).map(notice => notice.account_id), ["ada", "lore"]);
  } finally { await s.proxy.dispose(); }
});

test("AC4: footage removes the mark; a player with footage cannot be marked; after a withdrawal they can say it again", async () => {
  const s = await world();
  try {
    await s.mark(); await s.mark(OTHER);
    assert.equal((await s.footage()).status, 200);
    assert.deepEqual((await s.marks()).map(row => row.contact_id), [OTHER_CONTACT], "only the sender's mark goes");
    assert.deepEqual([(await s.detail()).tooFewClipsAt, (await s.listed()).find(row => row.id === CONTACT)?.tooFewClipsAt], [undefined, undefined]);
    const refused = await s.mark();
    assert.deepEqual([refused.status, refused.body.error], [409, FOOTAGE_ALREADY_SENT]);
    assert.deepEqual([(await s.marks()).length, (await s.notices()).length], [1, 4], "no new mark and no new notice");
    const { id } = (await s.database.prepare("SELECT id FROM player_videos WHERE ghl_contact_id = ?").bind(CONTACT).first<{ id: string }>())!;
    await quietly(() => withdrawPlayerVideo(s.database, s.files as never, CONTACT, { kind: "player", id: ACCOUNT }, { id }));
    const form = await s.card();
    assert.ok(form.state === "form" && !form.tooFewClipsAt, "the button is back");
    assert.equal((await s.mark()).status, 200);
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

test("AC2, AC10: the Players list, its card and its export, and Player Detail show the mark and its date, before funds too", async () => {
  const s = await world();
  try {
    await s.mark();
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
    assert.ok(((await exportPlayerData(s.database, ACCOUNT))!.tooFewClips as { markedAt: string }).markedAt);
    const anonymise = async (account: string) => {
      await requestDeletion(s.database, { id: account, name: "Pay" });
      const { id } = (await s.database.prepare("SELECT id FROM deletion_requests WHERE account_id = ?").bind(account).first<{ id: string }>())!;
      await anonymisePlayer({ database: s.database, files: s.files as never }, id, { id: "lore" });
    };
    const left = async () => ({ marks: (await s.marks()).map(row => row.contact_id), notices: (await s.notices()).filter(notice => notice.kind === "too_few_clips").map(notice => notice.href) });
    await anonymise(ACCOUNT);
    assert.deepEqual(await left(), { marks: [OTHER_CONTACT], notices: [`/players/${OTHER_CONTACT}`, `/players/${OTHER_CONTACT}`] });
    await s.database.prepare("DELETE FROM player_few_clips").run();
    await anonymise(OTHER);
    assert.deepEqual(await left(), { marks: [], notices: [] }, "a notice whose mark is already gone");
  } finally { await s.proxy.dispose(); }
});
