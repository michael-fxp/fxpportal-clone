import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createDraftSaver } from "../src/lib/draft-saver";
import type { DraftReply, DraftStatus } from "../src/lib/draft-saver";
import { settleRemainingQuestion } from "../src/lib/shortlist";
import { NEW_VIDEO_LINK, SHORTLIST_CARD, SHORTLIST_NOT_OPEN, parseShortlistAnswers } from "../src/lib/shortlist-form";
import type { ShortlistAnswers, ShortlistCardData, ShortlistView } from "../src/lib/shortlist-form";
import type { PlayerVideo } from "../src/lib/video";
import { youtubeFiles } from "../src/lib/video-deliverables";
import { PlayerVideoDetail } from "../src/components/player-video-board";
import { ReadinessHomeView } from "../src/components/readiness-home";
import { ShortlistAdminCard, notShortlistedWhy } from "../src/components/shortlist-admin-card";
import { BALANCE_CHECKING, BALANCE_PAY, ShortlistBalanceCard } from "../src/components/shortlist-balance-card";
import { ShortlistForm, ShortlistFormPage } from "../src/components/shortlist-form";
import { ShortlistCards, ShortlistFormCard } from "../src/components/shortlist-form-card";
import { PaidHomeView } from "../src/components/paid-home";
import { copiedProfile } from "../src/server/ghl-copy";
import type { OwnContact } from "../src/server/own-contact";
import { paidHome } from "../src/server/paid-home";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { anonymisePlayer, exportPlayerData } from "../src/server/privacy";
import { GRANDFATHER_DONE_KEY, adminShortlist, contactYoutube, shownVideo, youtubeLinksFor } from "../src/server/shortlist";
import {
  ALREADY_SUBMITTED, DRAFT_MAX_BYTES, DRAFT_RATE_LIMIT, PLAYER_CHANGED, VIDEO_CHANGED, adminShortlistForm, adminShortlistFormRoute, formKeyOf, ownShortlistCard, playerShortlistDraftRoute, playerShortlistRoute, readShortlistDraft,
  readShortlistForm, saveShortlistDraft, saveShortlistForm, shortlistCard,
} from "../src/server/shortlist-form";
import { decidePlayerVideo, seedVideoSql } from "../src/server/videos";
import { payInFull } from "./paid-in-full";
import { openPortalDb } from "./portal-db";

/*
 * Issue #769: approving the highlights video opens the Shortlist form and the form saves drafts; issue #897: once the player is paid in full. The seeded Split player (both payments
 * in, or with `owing` €1,250.00 still to pay, a plan under the #758 video rule) with a portal video, on local D1. Made-up players and links.
 */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-11-18T10:00:00Z"), ORIGIN = "http://localhost:3000";
const STATE = "funds_received_split" as const, ACCOUNT = `seed-pay-${STATE}`, CONTACT = seedContactId(STATE), SUBMISSION = seedSubmissionId(STATE);
const PLAYER = { id: ACCOUNT, role: "player", status: "active" }, ADMIN = { id: "admin-1", role: "admin", status: "active" };
const LINK = "https://www.youtube.com/watch?v=dQw4w9WgXcQ", OLD_LINK = "https://www.youtube.com/watch?v=ccccccccccc";
const VALID = {
  freeAgent: false, currentClub: "FC Madeup", contractExpiry: "2027-06-30", passports: ["IT"], noVisa: true, visasHeld: "", visaExpiry: "", positions: ["ST"],
  availableDate: "2027-01-15", countryPreferences: ["ES"], videoHighlight: LINK, fullMatch: "", transfermarkt: "",
};
const HALF = { currentClub: "FC Ha", contractExpiry: "", positions: ["ST"], videoHighlight: "https://youtu", transfermarkt: "trans" };

const render = (element: React.ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: { refresh: () => undefined } as never }, element));
const request = (path: string, method: string, body?: unknown, origin = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin, host: "localhost:3000", "content-type": "application/json" }, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }) });
const count = async (database: D1Database, sql: string, ...values: unknown[]) => (await database.prepare(sql).bind(...values).first<{ n: number }>())?.n ?? 0;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

/** `video`: the status of the portal video (default approved). `youtube`: a link saved on the old step. `owing`: the second payment is not in. */
async function world(input: { owing?: boolean; video?: "player_review" | "done"; youtube?: string; flag?: boolean } = {}) {
  const opened = await openPortalDb(), { database } = opened, at = new Date(NOW).toISOString();
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('admin-1','Admin One','a1@example.test','admin','active',1), ('ed','Eddie','ed@example.test','staff','active',1), ('other','Other Player','other@example.test','player','active',1)").run();
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql(STATE, { passwordHash: "hash", now: at, offerExpiresOn: "2026-11-25" }));
  await database.prepare(`INSERT INTO payment_plan_extras(submission_id, second_due_after_video, profile_live_at) VALUES (?, 1, ?)
    ON CONFLICT(submission_id) DO UPDATE SET second_due_after_video = 1, profile_live_at = excluded.profile_live_at`).bind(SUBMISSION, at).run();
  await database.prepare("INSERT INTO ghl_fields(id, field_key, name, data_type, updated_at) VALUES ('f-club', 'contact.current_club', 'Current Club', 'TEXT', ?)").bind(at).run();
  if (!input.owing) await payInFull(database, SUBMISSION);
  const copy = { id: CONTACT, firstName: "Made", lastName: "Up", email: "made-up@example.test", custom: {} };
  await database.prepare("UPDATE player_contacts SET contact_json = ?, contact_copied_at = ? WHERE contact_id = ?").bind(JSON.stringify(copy), at, CONTACT).run();
  await database.exec(seedVideoSql({ statuses: [input.video ?? "done"], contactId: CONTACT, suffix: "v", playerName: "Pay Split", editorId: "ed" }).replaceAll("\n", " "));
  const videoId = `seed-v-${input.video ?? "done"}`;
  if (input.youtube) await database.prepare("INSERT INTO player_video_youtube(video_id, url, set_at, set_by) VALUES (?, ?, ?, ?)").bind(videoId, input.youtube, at, ACCOUNT).run();
  if (input.flag !== false) await database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1', 'on', ?) ON CONFLICT(key) DO UPDATE SET value = 'on'").bind(at).run();
  const profile = await copiedProfile(database, CONTACT);
  assert.ok(profile, "the copy reads back");
  const own: OwnContact = { status: "ready", contactId: CONTACT, copiedAt: at, ...profile };
  let clock = NOW;
  const deps = { database, zone: "UTC", now: () => clock };
  /** A save carries the page's key, as the browser sends it; a body with its own `formKey` (even undefined) is sent as it is. */
  const keyed = async (body: unknown, accountId: string) => (body && typeof body === "object" && !("formKey" in body)
    ? { ...body, formKey: await formKeyOf(accountId, CONTACT, await shownVideo(database, CONTACT)) } : body);
  const form = async (method: string, body?: unknown, user = PLAYER) =>
    playerShortlistRoute(request("/api/player/shortlist", method, method === "PUT" ? await keyed(body, user.id) : body), { ...deps, own: async () => own }, user);
  /** An admin's save from the Edit window, with the key and version that window was opened with (`edit`: one opened earlier). */
  const admin = async (body: unknown, edit?: ShortlistView) => {
    const opened = edit ?? (await adminShortlistForm(database, CONTACT, ACCOUNT)).edit;
    const sent = body && typeof body === "object" && !("formKey" in body) ? { ...body, formKey: opened.formKey, version: opened.version } : body;
    return adminShortlistFormRoute(request(`/api/players/${CONTACT}/shortlist`, "PUT", sent), deps, ADMIN, CONTACT);
  };
  const draft = (body: unknown, options: { user?: Parameters<typeof playerShortlistDraftRoute>[2]; contactId?: string; origin?: string; database?: D1Database } = {}) =>
    playerShortlistDraftRoute(request("/api/player/shortlist/draft", "PUT", body, options.origin), { ...deps, database: options.database ?? database, own: async () => options.contactId ?? CONTACT }, options.user === undefined ? PLAYER : options.user);
  const view = async () => ((await (await form("GET")).json()) as { view: ShortlistView }).view;
  /** A draft save as the browser sends it: the page's video key, this tab and the next number. */
  let seq = 0;
  const type = async (answers: unknown, writer = "tab1") => draft({ formKey: (await view()).formKey, writer, seq: ++seq, answers });
  const card = () => shortlistCard(deps, ACCOUNT, CONTACT);
  const staff = () => adminShortlistForm(database, CONTACT, ACCOUNT);
  /** The form as a player who still owed could send it before issue #897. */
  const sentBefore = async () => {
    const result = await saveShortlistForm(deps, { contactId: CONTACT, accountId: ACCOUNT, actorId: ACCOUNT, admin: false, playerName: "Made Up" }, await shownVideo(database, CONTACT), VALID);
    assert.ok(result.ok);
  };
  const replaceVideo = () => database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v2', ?, 'Made Up', 'done', '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z')").bind(CONTACT).run();
  return { ...opened, database, deps, form, admin, draft, view, type, card, staff, sentBefore, replaceVideo, tick: (ms: number) => { clock += ms; } };
}
const errorOf = async (response: Response) => ((await response.json()) as { error: string }).error;
/** A database whose batch number `nth` waits for `release`: that write is decided after what happens in between. */
function held(database: D1Database, nth: number) {
  const { promise: atBatch, resolve: signal } = Promise.withResolvers<void>(), { promise: go, resolve: release } = Promise.withResolvers<void>();
  let batches = 0;
  const wrapped = { prepare: database.prepare.bind(database), batch: async (statements: D1PreparedStatement[]) => { if (++batches === nth) { signal(); await go; } return database.batch(statements); } } as unknown as D1Database;
  return { database: wrapped, atBatch, release };
}

/* ---------- The draft saver in the browser ---------- */

function saver() {
  const sent: { value: string; seq: number; keepalive: boolean; reply: (reply: DraftReply) => void }[] = [], statuses: [DraftStatus, string | undefined][] = [];
  const made = createDraftSaver<string>({ writer: "w", delayMs: 5, retryMs: 20, onStatus: (status, final) => statuses.push([status, final]),
    send: (value, order, keepalive) => new Promise<DraftReply>(reply => { sent.push({ value, seq: order.seq, keepalive, reply }); }) });
  return { ...made, sent, statuses, values: () => sent.map(item => item.value) };
}
const settle = (ms = 15) => new Promise(resolve => setTimeout(resolve, ms));

test("the saver: it waits for a pause, keeps one request out at a time, then sends the newest answers", async () => {
  const s = saver();
  s.change("F"); s.change("FC");
  await settle();
  assert.deepEqual(s.values(), ["FC"]);
  s.change("FC M"); s.change("FC Ma");
  await settle();
  assert.deepEqual(s.values(), ["FC"], "the first is still out");
  s.sent[0].reply({ ok: true });
  await settle();
  assert.deepEqual(s.sent.map(item => [item.value, item.seq]), [["FC", 1], ["FC Ma", 2]]);
  s.sent[1].reply({ ok: true });
  await settle();
  assert.equal(s.statuses.at(-1)?.[0], "saved");
});

test("the saver: leaving sends what the server may not have, at once and past the request still out", async () => {
  const s = saver();
  s.change("one");
  await settle();
  s.change("two");
  s.leave();
  assert.deepEqual(s.sent.map(item => [item.value, item.seq, item.keepalive]), [["one", 1, false], ["two", 2, true]]);
  const inFlight = saver();
  inFlight.change("only");
  await settle();
  inFlight.leave();
  assert.deepEqual(inFlight.sent.map(item => [item.value, item.keepalive]), [["only", false], ["only", true]], "a request the closing page may cancel is sent again");
  const idle = saver();
  idle.leave();
  assert.equal(idle.sent.length, 0);
});

test("the saver: nothing goes while a submit is on its way; a failed submit saves the answers again", async () => {
  const s = saver();
  s.change("typed");
  s.hold();
  s.change("more");
  s.leave();
  await settle();
  assert.equal(s.sent.length, 0);
  s.resume("more");
  await settle();
  assert.deepEqual(s.values(), ["more"]);
});

test("the saver: a failed save is tried again; a refusal for good stops it", async () => {
  const s = saver();
  s.change("a");
  await settle();
  s.sent[0].reply({ ok: false });
  await settle(40);
  assert.deepEqual(s.values(), ["a", "a"]);
  s.sent[1].reply({ ok: false, final: ALREADY_SUBMITTED });
  await settle();
  assert.deepEqual(s.statuses.at(-1), ["failed", ALREADY_SUBMITTED]);
  s.change("b");
  s.leave();
  await settle(40);
  assert.equal(s.sent.length, 2);
});

/* ---------- The link, asked once in the form ---------- */

test("AC3, AC4, AC12: no submit without a valid YouTube link; the form and staff hold the same link; a link saved on the old step is filled in", async () => {
  const s = await world();
  try {
    assert.equal((await s.view()).answers.videoHighlight, "");
    for (const videoHighlight of ["", "https://vimeo.com/1"]) {
      const refused = await s.form("PUT", { ...VALID, videoHighlight });
      assert.equal(refused.status, 400);
      assert.ok(((await refused.json()) as { errors: { videoHighlight?: string } }).errors.videoHighlight, "the field says what is wrong");
    }
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_forms"), 0);
    assert.equal((await s.form("PUT", { ...VALID, videoHighlight: "https://youtu.be/dQw4w9WgXcQ" })).status, 200);
    assert.equal((await readShortlistForm(s.database, CONTACT, ACCOUNT))?.answers.videoHighlight, LINK);
    assert.equal(await contactYoutube(s.database, CONTACT), LINK);
    assert.equal((await adminShortlist(s.deps, CONTACT))?.youtubeUrl, LINK);
    assert.equal((await s.staff()).answers?.videoHighlight, LINK);
  } finally { await s.proxy.dispose(); }
  const before = await world({ youtube: OLD_LINK });
  try { assert.equal((await before.view()).answers.videoHighlight, OLD_LINK); } finally { await before.proxy.dispose(); }
});

/* ---------- While a balance is left ---------- */

test("AC1, AC6, AC7, AC17, AC18: the approval does not move the second payment's date (#908); a form sent with a balance is locked with the amount, the date and Pay now; paid, the player is shortlisted", async () => {
  const s = await world({ video: "player_review", owing: true });
  try {
    assert.deepEqual(await s.card(), { form: null, locked: true, balance: { kind: "second", owing: "€1,250", dueOn: "2026-11-22", checking: false } }, "issue #897");
    await quietly(() => decidePlayerVideo(s.database, CONTACT, { kind: "player", id: ACCOUNT }, { decision: "approve" }, new Date(NOW).toISOString()));
    assert.ok(await count(s.database, "SELECT COUNT(*) n FROM payment_plan_extras WHERE submission_id = ? AND video_approved_at IS NOT NULL", SUBMISSION), "the approval is kept, with no form sent");
    await s.sentBefore();
    const card = await s.card();
    assert.deepEqual(card?.balance, { kind: "second", owing: "€1,250", dueOn: "2026-11-22", checking: false });
    assert.equal(card?.locked, true);
    const admin = await adminShortlist(s.deps, CONTACT);
    assert.equal(admin?.shortlisted, false);
    assert.match(notShortlistedWhy(admin!), /paid|balance/i);

    const shown = render(createElement(ShortlistCards, { data: card! }));
    assert.ok(shown.includes(SHORTLIST_NOT_OPEN) && shown.includes("€1,250 left to pay") && shown.includes("Due 22/11/2026"));
    assert.ok(shown.includes(BALANCE_PAY) && !shown.includes("settle"), "no settle date question");

    await s.database.prepare("INSERT INTO plan_payments (id, submission_id, seq, uploaded_at, created_at) VALUES ('proof-2', ?, 2, ?, ?)").bind(SUBMISSION, "2026-11-19T10:00:00Z", "2026-11-19T10:00:00Z").run();
    const checking = (await s.card())!.balance!;
    assert.equal(checking.checking, true);
    const waiting = render(createElement(ShortlistBalanceCard, { balance: checking }));
    assert.ok(waiting.includes(BALANCE_CHECKING) && !waiting.includes(BALANCE_PAY) && !waiting.includes("href="), "no new ask");

    await payInFull(s.database, SUBMISSION);
    assert.equal((await adminShortlist(s.deps, CONTACT))?.shortlisted, true, "with no further action");
    assert.deepEqual(await s.card(), { form: { submittedAt: new Date(NOW).toISOString(), grandfatheredAt: null } });
  } finally { await s.proxy.dispose(); }
});

test("AC18: Home has one pay button for the second payment: an overdue instalment keeps the one thing today's, and the card keeps the amount", async () => {
  const s = await world({ owing: true });
  const home = () => quietly(() => paidHome(s.deps, { id: ACCOUNT, name: "Made Up" }, { positions: [], passports: [] }, undefined));
  try {
    await s.database.prepare("UPDATE payment_plan_extras SET video_approved_at = ? WHERE submission_id = ?").bind(new Date(NOW).toISOString(), SUBMISSION).run();
    const due = await home();
    assert.equal(due.shortlist?.balance?.kind, "second");
    assert.equal(due.shortlist?.noPay, undefined);
    s.tick(20 * 86_400_000);
    const late = await home();
    assert.equal(late.oneThing?.action.label, "Pay now");
    assert.equal(late.shortlist?.noPay, true);
    const html = render(createElement(ShortlistCards, { data: late.shortlist! }));
    assert.ok(html.includes("€1,250 left to pay") && !html.includes(BALANCE_PAY));
  } finally { await s.proxy.dispose(); }
});

test("#762 and AC18: Home names the second payment on one card with one button, before and after the approval, and asks for nothing while a deposit is being checked", async () => {
  const s = await world({ owing: true, video: "player_review" });
  const home = () => quietly(() => paidHome(s.deps, { id: ACCOUNT, name: "Made Up" }, { positions: [], passports: [] }, undefined));
  const buttons = async () => {
    const html = render(createElement(PaidHomeView, { home: await home() }));
    return { rest: html.split("Pay the rest now").length - 1, now: html.split(BALANCE_PAY).length - 1, amounts: html.split(/€1,250(?:\.00)? left/).length - 1 };
  };
  try {
    assert.deepEqual(await buttons(), { rest: 0, now: 1, amounts: 1 }, "before the approval: the locked form's balance card, not the pay card too (issue #897)");
    await s.database.prepare("UPDATE payment_plan_extras SET video_approved_at = ? WHERE submission_id = ?").bind(new Date(NOW).toISOString(), SUBMISSION).run();
    assert.deepEqual(await buttons(), { rest: 0, now: 1, amounts: 1 }, "asked for: the same card");
    await s.database.prepare("INSERT INTO airwallex_deposits(deposit_id, event_id, state, submission_id, seq, amount_minor, currency, reference_text, received_at, updated_at) VALUES ('dep', 'evt', 'received', ?, 2, 125000, 'EUR', 'x', ?, ?)")
      .bind(SUBMISSION, new Date(NOW).toISOString(), new Date(NOW).toISOString()).run();
    assert.deepEqual(await buttons(), { rest: 0, now: 0, amounts: 1 });
    assert.equal((await home()).shortlist?.balance?.checking, true);
  } finally { await s.proxy.dispose(); }
});

test("Q16: any other balance keeps the settle date question or the agreed date", () => {
  const card = { submissionId: "s-1", agreedOn: null, settleOn: null, canSet: true, min: "2026-12-23", max: "2027-12-22" };
  const asked = render(createElement(ShortlistBalanceCard, { balance: { kind: "other", owing: "€800", agreedOn: null, checking: false, settle: { card, question: settleRemainingQuestion(80000) } } }));
  assert.ok(asked.includes("When can you settle the remaining €800?"));
  const agreed = render(createElement(ShortlistBalanceCard, { balance: { kind: "other", owing: "€800", agreedOn: "2027-01-15", checking: false, settle: null } }));
  assert.ok(agreed.includes("€800 left to pay") && agreed.includes("Agreed due date") && !agreed.includes("When can you settle"));
});

/* ---------- Drafts ---------- */

test("AC8: half-typed and invalid answers are saved and read back anywhere, with no form, no event and no notice", async () => {
  const s = await world();
  try {
    assert.deepEqual(await (await s.type(HALF)).json(), { saved: true });
    const got = (await s.view()).answers;
    assert.deepEqual([got.currentClub, got.videoHighlight, got.transfermarkt, got.positions], ["FC Ha", "https://youtu", "trans", ["ST"]]);
    for (const table of ["shortlist_forms", "shortlist_form_events", "notifications"]) assert.equal(await count(s.database, `SELECT COUNT(*) n FROM ${table}`), 0, table);
    assert.equal(await contactYoutube(s.database, CONTACT), "", "nothing reaches the video's link");
  } finally { await s.proxy.dispose(); }
});

test("AC9: staff see a draft as not submitted with what is missing; the player is not shortlisted; the first submit sends the notice once and ends the draft", async () => {
  const s = await world();
  try {
    await s.database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES (?, 'done', ?)").bind(GRANDFATHER_DONE_KEY, "2026-11-01T00:00:00Z").run();
    await s.type({ ...VALID, videoHighlight: "" });
    const form = await s.staff(), data = (await adminShortlist(s.deps, CONTACT))!;
    assert.deepEqual([form.state, form.answers, form.draft?.missing], [null, null, ["videoHighlight"]]);
    assert.equal(data.shortlisted, false);
    const html = render(createElement(ShortlistAdminCard, { contactId: CONTACT, data, manage: true, form }));
    assert.ok(html.includes("Draft, not submitted") && html.includes("Missing: Video highlight"));
    assert.deepEqual(await s.card(), { form: null, linkOnly: true });
    const home = render(createElement(ShortlistFormCard, (await s.card())!));
    assert.ok(home.includes(SHORTLIST_CARD.continueLine));
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM notifications"), 0);

    assert.equal((await s.form("PUT", VALID)).status, 200);
    assert.equal((await s.form("PUT", { ...VALID, availableDate: "2027-02-01" })).status, 200);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM notifications"), 1);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_drafts"), 0);
    assert.equal((await s.staff()).draft, undefined);
  } finally { await s.proxy.dispose(); }
});

test("AC10: a draft that lands after a submit changes nothing, also when it was already on its way; an older save of the same tab loses", async () => {
  const s = await world();
  try {
    const formKey = (await s.view()).formKey;
    await s.draft({ formKey, writer: "a", seq: 5, answers: { currentClub: "Newer" } });
    await s.draft({ formKey, writer: "a", seq: 4, answers: { currentClub: "Older" } });
    assert.equal((await readShortlistDraft(s.database, CONTACT, ACCOUNT))?.answers.currentClub, "Newer");
    await s.draft({ formKey, writer: "b", seq: 1, answers: { currentClub: "Other device" } });
    assert.equal((await readShortlistDraft(s.database, CONTACT, ACCOUNT))?.answers.currentClub, "Other device");
    // Tab a's slow first save, after its newer one and the other device's: every writer's own last number is kept, so it loses.
    assert.equal((await s.draft({ formKey, writer: "a", seq: 3, answers: { currentClub: "Oldest" } })).status, 200);
    assert.equal((await readShortlistDraft(s.database, CONTACT, ACCOUNT))?.answers.currentClub, "Other device");

    // The route's first batch counts the request; its second is the write itself.
    const slow = held(s.database, 2);
    const late = s.draft({ formKey, writer: "a", seq: 6, answers: { currentClub: "Late" } }, { database: slow.database });
    await slow.atBatch;
    try { assert.equal((await s.form("PUT", VALID)).status, 200); } finally { slow.release(); }
    const answer = await late;
    assert.deepEqual([answer.status, await errorOf(answer)], [409, ALREADY_SUBMITTED]);
    assert.equal((await readShortlistForm(s.database, CONTACT, ACCOUNT))?.answers.currentClub, "FC Madeup");
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_drafts"), 0);
    assert.equal((await s.draft({ formKey, writer: "a", seq: 7, answers: VALID })).status, 409);
  } finally { await s.proxy.dispose(); }
});

test("AC11: a page read for the old video can write neither a draft nor a submit onto the replacement, also when the draft was already on its way", async () => {
  const s = await world({ youtube: OLD_LINK });
  try {
    const formKey = (await s.view()).formKey, video = await shownVideo(s.database, CONTACT);
    const slow = held(s.database, 1);
    const late = saveShortlistDraft({ ...s.deps, database: slow.database }, { contactId: CONTACT, accountId: ACCOUNT, actorId: ACCOUNT }, video, { answers: VALID, writer: "a", seq: 1 });
    await slow.atBatch;
    try { await s.replaceVideo(); } finally { slow.release(); }
    assert.deepEqual(await late, { ok: false, status: 409, error: VIDEO_CHANGED });
    const stale = await s.draft({ formKey, writer: "a", seq: 2, answers: VALID });
    assert.deepEqual([stale.status, await errorOf(stale)], [409, VIDEO_CHANGED]);
    const submit = await s.form("PUT", { ...VALID, formKey });
    assert.deepEqual([submit.status, await errorOf(submit)], [409, VIDEO_CHANGED]);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_drafts"), 0);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_forms"), 0);
  } finally { await s.proxy.dispose(); }
});

test("AC11: after the replacement the card and the form ask for the new video's link only", async () => {
  const s = await world();
  try {
    await s.form("PUT", VALID);
    await s.replaceVideo();
    const card = (await s.card())!;
    assert.equal(card.newVideo, true);
    assert.ok(render(createElement(ShortlistFormCard, card)).includes(NEW_VIDEO_LINK));
    const page = render(createElement(ShortlistFormPage, { view: await s.view() }));
    assert.ok(page.includes(NEW_VIDEO_LINK) && page.includes("<form") && page.includes("FC Madeup"));
  } finally { await s.proxy.dispose(); }
});

test("one key names the account, the contact and the video: a save that carries another child's key is refused and writes nothing", async () => {
  const s = await world();
  try {
    const mine = (await s.view()).formKey!, video = await shownVideo(s.database, CONTACT);
    assert.match(mine, /^[0-9a-f]{16}$/);
    assert.equal(mine, await formKeyOf(ACCOUNT, CONTACT, video));
    const others = await Promise.all([formKeyOf("other", CONTACT, video), formKeyOf(ACCOUNT, "other-contact", video), formKeyOf(ACCOUNT, CONTACT, null)]);
    assert.equal(new Set([mine, ...others]).size, 4, "another account, contact or video gives another key, and none is empty");
    for (const formKey of [others[0], others[1]]) {
      assert.equal((await s.draft({ formKey, writer: "a", seq: 1, answers: VALID })).status, 409);
      assert.equal((await s.form("PUT", { ...VALID, formKey })).status, 409);
    }
    assert.equal(await count(s.database, "SELECT (SELECT COUNT(*) FROM shortlist_forms) + (SELECT COUNT(*) FROM shortlist_drafts) n"), 0);
  } finally { await s.proxy.dispose(); }
});

test("a staff edit opened before the player's newer draft or save cannot overwrite it: 409, nothing written, and the player's first submit still sends the notice", async () => {
  const s = await world({ youtube: OLD_LINK });
  try {
    assert.equal((await s.type({ ...VALID, currentClub: "FC Draft" })).status, 200);
    const opened = (await s.staff()).edit;
    assert.equal(opened.answers.currentClub, "FC Draft");
    assert.equal((await s.type({ ...VALID, currentClub: "FC Newer" })).status, 200);
    const refused = await s.admin({ ...opened.answers, formKey: opened.formKey, version: opened.version });
    assert.deepEqual([refused.status, await errorOf(refused)], [409, PLAYER_CHANGED]);
    assert.equal(await count(s.database, "SELECT (SELECT COUNT(*) FROM shortlist_forms) + (SELECT COUNT(*) FROM shortlist_form_events) n"), 0);
    assert.equal((await readShortlistDraft(s.database, CONTACT, ACCOUNT))?.answers.currentClub, "FC Newer", "the newer draft stays");
    assert.equal((await s.form("PUT", VALID)).status, 200);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM notifications WHERE kind = 'shortlist_submitted'"), 1, "the first submit is the player's");

    const stale = (await s.staff()).edit;
    s.tick(60_000);
    assert.equal((await s.form("PUT", { ...VALID, videoHighlight: OLD_LINK })).status, 200, "the player saves another link");
    const again = await s.admin({ ...stale.answers, formKey: stale.formKey, version: stale.version });
    assert.deepEqual([again.status, await errorOf(again)], [409, PLAYER_CHANGED]);
    assert.equal((await readShortlistForm(s.database, CONTACT, ACCOUNT))?.answers.videoHighlight, OLD_LINK);
    assert.equal(await contactYoutube(s.database, CONTACT), OLD_LINK, "the staff edit does not restore the older link");
    assert.equal((await s.admin({ ...stale.answers, formKey: stale.formKey })).status, 409, "no version: refused too");
    assert.equal((await s.admin({ ...VALID, currentClub: "FC Staff" })).status, 200, "a window opened now saves");
  } finally { await s.proxy.dispose(); }
});

test("a staff save on the player's draft writes all of it: the form, the video's link and the end of the draft, so staff can edit again", async () => {
  const s = await world();
  try {
    assert.equal((await s.type(VALID)).status, 200);
    const saved = await s.admin(VALID);
    assert.deepEqual([saved.status, ((await saved.json()) as { youtubeSynced: boolean }).youtubeSynced], [200, true]);
    assert.equal(await contactYoutube(s.database, CONTACT), LINK);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_drafts"), 0);
    s.tick(60_000);
    assert.equal((await s.admin({ ...VALID, videoHighlight: OLD_LINK })).status, 200, "a second edit saves");
    assert.equal(await contactYoutube(s.database, CONTACT), OLD_LINK);
  } finally { await s.proxy.dispose(); }
});

test("a page opened before the release (no key) cannot save, for the player or an admin: 409 and nothing written", async () => {
  const s = await world();
  try {
    for (const response of [await s.form("PUT", { ...VALID, formKey: undefined }), await s.admin({ ...VALID, formKey: undefined })]) {
      assert.deepEqual([response.status, await errorOf(response)], [409, VIDEO_CHANGED]);
    }
    assert.equal(await count(s.database, "SELECT (SELECT COUNT(*) FROM shortlist_forms) + (SELECT COUNT(*) FROM shortlist_form_events) + (SELECT COUNT(*) FROM player_video_youtube) n"), 0);
    assert.equal((await s.admin(VALID)).status, 200, "with the key the same save goes through");
  } finally { await s.proxy.dispose(); }
});

test("a player never receives a link another account gave: the contact's new account sees no old link and is not told it has one; staff still read it", async () => {
  const s = await world({ youtube: OLD_LINK });
  try {
    assert.equal((await s.type({ ...VALID, videoHighlight: OLD_LINK })).status, 200);
    await s.replaceVideo();
    await s.database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES ('other', ?, 'test')").bind(CONTACT).run();
    await s.database.prepare("INSERT INTO shortlist_payment_checks(account_id, submission_id, checked_at, checked_by) VALUES ('other', '', '2026-11-18T10:00:00.000Z', 'admin-1')").run();
    const response = await s.form("GET", undefined, { id: "other", role: "player", status: "active" });
    const body = await response.text(), view = (JSON.parse(body) as { view: ShortlistView }).view;
    assert.deepEqual([response.status, view.answers.videoHighlight, view.newVideo], [200, "", undefined]);
    assert.ok(!body.includes("ccccccccccc"), "the other account's link is nowhere in the answer");
    assert.equal((await youtubeLinksFor(s.database, [CONTACT]))[CONTACT], OLD_LINK, "staff read by contact");
  } finally { await s.proxy.dispose(); }
});

test("AC14: a draft is read and written only by its own account, is in that player's export and goes with anonymise", async () => {
  const s = await world();
  try {
    await s.type(HALF);
    assert.equal((await s.draft({ formKey: "", writer: "x", seq: 1, answers: VALID }, { user: { id: "other", role: "player", status: "active" } })).status, 404, "another account");
    assert.equal(await readShortlistDraft(s.database, CONTACT, "other"), null);
    const exported = await exportPlayerData(s.database, ACCOUNT);
    assert.match(JSON.stringify(exported), /"shortlistDraft":\[\{"answers"/);
    assert.doesNotMatch(JSON.stringify(await exportPlayerData(s.database, "other")), /FC Ha/);
    await s.database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('del-1', ?, 'open', ?)").bind(ACCOUNT, new Date(NOW).toISOString()).run();
    await quietly(() => anonymisePlayer({ database: s.database, files: s.files, now: () => NOW }, "del-1", ADMIN));
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_drafts"), 0);
    assert.equal((await s.draft({ formKey: "", writer: "x", seq: 2, answers: VALID })).status === 200, false);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_drafts"), 0);
  } finally { await s.proxy.dispose(); }
});

test("the draft route: its own session, origin, size, shape and rate limit; 404 while shortlist_v1 is off", async () => {
  const s = await world();
  try {
    const formKey = (await s.view()).formKey, body = { formKey, writer: "a", seq: 1, answers: HALF };
    assert.equal((await s.draft(body, { user: null })).status, 401);
    assert.equal((await s.draft(body, { user: ADMIN })).status, 403);
    assert.equal((await s.draft(body, { origin: "https://evil.example" })).status, 403);
    for (const bad of ["not json", { ...body, writer: "" }, { ...body, writer: "w".repeat(65) }, { ...body, writer: "a.b" }, { ...body, writer: 'a"b' }, { ...body, writer: "Tab" }, { ...body, seq: 1.5 }, { ...body, answers: "text" }]) assert.equal((await s.draft(bad)).status, 400, JSON.stringify(bad));
    assert.equal((await s.draft({ ...body, answers: { currentClub: "x".repeat(DRAFT_MAX_BYTES) } })).status, 413);
    assert.equal(await count(s.database, "SELECT COUNT(*) n FROM shortlist_drafts"), 0);
    await s.database.prepare("UPDATE auth_rate_limits SET attempts = ?").bind(DRAFT_RATE_LIMIT).run();
    assert.equal((await s.draft(body)).status, 429);
  } finally { await s.proxy.dispose(); }
  const off = await world({ flag: false });
  try {
    assert.equal((await off.draft({ formKey: "", writer: "a", seq: 1, answers: HALF })).status, 404);
    assert.equal(await ownShortlistCard(off.deps, ACCOUNT), null);
  } finally { await off.proxy.dispose(); }
});

/* ---------- What is on screen ---------- */

const FILES = [
  { item: "final" as const, url: "/api/player/video/files/0123456789abcdef0123456789abcdef.mp4", fileName: "Made Up_Final video_Rev1.mp4" },
  { item: "yt_cover" as const, url: "/api/player/video/files/fedcba9876543210fedcba9876543210.jpg", fileName: "Made Up_YouTube Cover_Rev1.jpg" },
];
const answers = () => { const parsed = parseShortlistAnswers(VALID); assert.ok(parsed.ok); return parsed.answers as ShortlistAnswers; };
const viewOf = (): ShortlistView => ({
  profile: { firstName: "Made", lastName: "Up", email: "made-up@example.test", dateOfBirth: "", whatsapp: "", residence: "", cvUrl: "" },
  answers: answers(), saved: false, submittedAt: null, grandfatheredAt: null, updatedAt: null, formKey: "k",
});

test("AC5: the form has the downloads and the folded how-to by the link field; without files, neither", () => {
  const form = (files?: typeof FILES) => render(createElement(ShortlistForm, { view: viewOf(), endpoint: "/x", audience: "player", submitLabel: "Submit", files }));
  const html = form(FILES);
  assert.deepEqual([...html.matchAll(/href="([^"]+)\?download=1"/g)].map(match => match[1]), FILES.map(file => file.url));
  assert.match(html, /<details class="form-disclosure"><summary[^>]*>(?:(?!<\/summary>).)*How to upload/);
  for (const step of ["Upload the video to your YouTube channel", "Use the YouTube Cover as its thumbnail", "Set the visibility to Public or Unlisted"]) assert.ok(html.includes(step), step);
  assert.ok(html.indexOf("How to upload") < html.indexOf('name="videoHighlight"'), "above the link field");
  assert.ok(form([FILES[0]]).includes("Choose a thumbnail for it"));
  assert.ok(!form().includes("How to upload") && !form().includes("Files for YouTube"));
});

test("the files for YouTube are the final video then the YouTube Cover; a video approved before the five items has only its final link", () => {
  const all = [{ item: "capcut" as const, url: "/c", fileName: "" }, { item: "yt_cover" as const, url: "/y", fileName: "y.jpg" }, { item: "final" as const, url: "/f", fileName: "f.mp4" }];
  assert.deepEqual(youtubeFiles(all, "/ignored").map(file => file.item), ["final", "yt_cover"]);
  assert.deepEqual(youtubeFiles(undefined, "/old.mp4"), [{ item: "final", url: "/old.mp4", fileName: "" }]);
  assert.deepEqual(youtubeFiles([], ""), []);
});

test("AC2, AC15: the approved video's card and the readiness Home show the form card, with no YouTube step; without the data (off), nothing", () => {
  const video: PlayerVideo = { status: "done", onScreenLabel: "Header goal", clipNote: "", missingFilesNote: null, revisionsLeft: 3, photos: [], clips: [], finalUrl: FILES[0].url, deliverables: FILES, revisions: [] };
  const board = (shortlist?: ShortlistCardData) => render(createElement(PlayerVideoDetail, { card: { state: "video", cvUrl: "", video, ...(shortlist ? { shortlist } : {}) }, onDone: () => undefined }));
  const on = board({ form: null });
  assert.ok(on.includes(SHORTLIST_CARD.action) && on.includes('href="/player/shortlist"'));
  assert.ok(!on.includes("Upload your video to YouTube") && !board().includes(SHORTLIST_CARD.action));
  const readiness = { score: 75, rows: [], next: undefined };
  const home = render(createElement(ReadinessHomeView, { readiness, plan: null, shortlist: createElement(ShortlistCards, { data: { form: null } }) }));
  assert.ok(home.includes(SHORTLIST_CARD.action));
});
