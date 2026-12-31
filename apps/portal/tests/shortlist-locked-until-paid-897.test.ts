import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { POST as payEarly } from "../src/app/api/player/payment/pay-early/route";
import { PUT as saveDraft } from "../src/app/api/player/shortlist/draft/route";
import { addDays } from "../src/lib/payment-plan";
import { GET as readShortlist, PUT as saveShortlist } from "../src/app/api/player/shortlist/route";
import { POST as decideVideo } from "../src/app/api/player/video/decision/route";
import { GET as videoCard } from "../src/app/api/player/video/route";
import { PaidHomeView } from "../src/components/paid-home";
import { ShortlistCards } from "../src/components/shortlist-form-card";
import { SHORTLIST_CARD, SHORTLIST_FORM_HREF, SHORTLIST_NOT_OPEN } from "../src/lib/shortlist-form";
import type { ShortlistCardData, ShortlistView } from "../src/lib/shortlist-form";
import type { PlayerVideoCardData } from "../src/lib/video";
import { paidHome } from "../src/server/paid-home";
import { paymentScreen, planAction } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { resetFieldCache } from "../src/server/ghl";
import { SHORTLIST_NOTICE_KIND } from "../src/server/notifications";
import { postEntries } from "../src/server/payments-ledger";
import { GRANDFATHER_DONE_KEY, adminShortlist, shownVideo } from "../src/server/shortlist";
import { VIDEO_FIRST, adminShortlistForm, adminShortlistFormRoute, saveShortlistDraft, saveShortlistForm, shortlistFormAccess } from "../src/server/shortlist-form";
import { seedVideoSql } from "../src/server/videos";
import { cookieFor, fakeGhl, ghlFetch, person, routeRequest, withBindings } from "./player-import-fixtures";
import { openPortalDb } from "./portal-db";

/*
 * Issue #897: the Shortlist form stays locked until the player is paid in full. The real player routes with session cookies, and the staff's own payment actions, on local D1. Made-up
 * players: a Split with its second half to pay, one who sent the proof for the full price, an older one with a ledger, a migrated one with a GHL balance and one with no price on record.
 */
Object.assign(globalThis, { React });
const SPLIT = "seed-pay-funds_received_split", UPFRONT = "seed-pay-proof_uploaded", OLD = "p-old", MIGRATED = "p-migrated", UNKNOWN = "p-unknown";
const CONTACT: Record<string, string> = { [SPLIT]: seedContactId("funds_received_split"), [UPFRONT]: seedContactId("proof_uploaded"), [OLD]: "c-old", [MIGRATED]: "c-migrated", [UNKNOWN]: "c-unknown" };
const SPLIT_SUB = seedSubmissionId("funds_received_split"), UPFRONT_SUB = seedSubmissionId("proof_uploaded");
const NOW = new Date().toISOString(), TODAY = NOW.slice(0, 10), LINK = "https://www.youtube.com/watch?v=eeeeeeeeeee";
const FORM = {
  freeAgent: false, currentClub: "FC Made Up", contractExpiry: "2027-06-30", passports: ["IT"], noVisa: true, visasHeld: "", visaExpiry: "", positions: ["ST"],
  availableDate: "2027-01-15", countryPreferences: ["ES"], videoHighlight: LINK, fullMatch: "", transfermarkt: "",
};
const LORE = { id: "lore", role: "admin", status: "active", mustChangePassword: false }, TABLES = ["shortlist_forms", "shortlist_drafts", "shortlist_form_events", "notifications"];
const SECOND = { kind: "second", owing: "€1,250", dueOn: addDays(TODAY, 42), checking: false } as const;

/** GHL as the routes read an older player's contact, live; `liveLink`: the highlight link it has there and not in the D1 copy. Nothing else is on the network. */
const realFetch = globalThis.fetch, ghl = fakeGhl(), setGhl = (liveLink = "") => {
  resetFieldCache();
  ghl.fields = [{ id: "f-video", name: "Video Highlight", fieldKey: "contact.video_highlight", dataType: "TEXT" }];
  ghl.contacts = ["c-old", "c-migrated", "c-unknown"].map(id => ({ ...person(id, "Made", "Up", { email: `${id}@example.test` }), customFields: liveLink ? [{ id: "f-video", value: liveLink }] : [] }));
};
test.before(() => { globalThis.fetch = ghlFetch(ghl); });
test.after(() => { globalThis.fetch = realFetch; resetFieldCache(); });
const quietly = async <T>(work: () => Promise<T>) => { const { log, error, warn } = console; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { Object.assign(console, { log, error, warn }); } };
const router = { refresh: () => undefined, push: () => undefined } as never;
const html = (node: ReactNode) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router }, node));
const cards = (data: ShortlistCardData) => html(createElement(ShortlistCards, { data }));

async function world({ flag = true } = {}) {
  const opened = await openPortalDb(), { database, files } = opened;
  setGhl();
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await database.prepare(`INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,0,0,1),
    ('ada','Ada','ada@example.test','admin','active',1,0,0,0), ('ed','Eddie','ed@example.test','staff','active',1,0,0,0), ('${OLD}','Old Player','c-old@example.test','player','active',1,0,0,0),
    ('${MIGRATED}','Mig Rated','c-migrated@example.test','player','active',1,0,0,0), ('${UNKNOWN}','Una Known','c-unknown@example.test','player','active',1,0,0,0)`).run();
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of ["funds_received_split", "proof_uploaded"] as const) await run(seedPlayerSql(state, { passwordHash: "hash", now: NOW, offerExpiresOn: "2027-11-30" }));
  await database.prepare("INSERT INTO payment_plan_extras(submission_id, second_due_after_video) VALUES (?, 1) ON CONFLICT(submission_id) DO UPDATE SET second_due_after_video = 1").bind(SPLIT_SUB).run();
  // Issue #908: the first payment is in today, so the second one is due 6 weeks from now.
  await database.prepare("UPDATE payment_plans SET first_funds_on = ? WHERE submission_id = ?").bind(TODAY, SPLIT_SUB).run();
  const contact = (id: string, more: { migrated?: boolean; balance?: object } = {}) => database.prepare(`INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at, migrated_live_at)
      VALUES (?1, 'Made', 'Up', ?1 || '@example.test', 'active', ?2, ?3, ?4, 'sync', ?4, ?4, ?5) ON CONFLICT(contact_id) DO UPDATE SET list_json = excluded.list_json, contact_json = excluded.contact_json, contact_copied_at = excluded.contact_copied_at`)
    .bind(id, JSON.stringify({ name: "Made Up", ...(more.balance ? { balance: more.balance } : {}) }), JSON.stringify({ id, firstName: "Made", lastName: "Up", email: `${id}@example.test`, custom: {} }), NOW, more.migrated ? NOW : null).run();
  await contact(CONTACT[SPLIT]); await contact(CONTACT[UPFRONT]); await contact("c-old"); await contact("c-unknown");
  /** The migrated player's balance as the GHL sync stores it. */
  const ghlPaid = (paidMinor: number) => contact("c-migrated", { migrated: true, balance: { totalMinor: 200000, paidMinor, dueOn: "2027-02-10" } });
  await ghlPaid(50000);
  await database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES (?, 'c-migrated', 'test'), (?, 'c-unknown', 'test')").bind(MIGRATED, UNKNOWN).run();
  await database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_user_id,submitted_by_email,player_account_id)
    VALUES ('s-old',?1,?1,?1,'c-old@example.test','c-old','{}','[]','approved','lore','lore@example.test','${OLD}')`).bind(NOW).run();
  const entry = { submissionId: "s-old", currency: "USD", actorUserId: "lore", ghlContactId: "c-old", at: NOW };
  /** Money of the older player, reported and verified in the ledger. */
  const ledgerPaid = (id: string, amountMinor: number) => postEntries(database, [
    { ...entry, entryId: id, type: "payment_reported" as const, amountMinor, paidOn: TODAY }, { ...entry, entryId: `${id}-ok`, type: "payment_verified" as const, relatedEntryId: id, amountMinor, paidOn: TODAY },
  ]);
  await postEntries(database, [{ ...entry, entryId: "price", type: "price" as const, amountMinor: 120000 }]);
  await ledgerPaid("pay1", 40000);
  if (flag) await database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1', 'on', ?1), (?2, 'done', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(NOW, GRANDFATHER_DONE_KEY).run();

  const cookies: Record<string, string> = {};
  const call = async (route: (request: Request) => Promise<Response>, path: string, who: string, method: string, body?: unknown) => {
    const request = routeRequest(path, body, cookies[who] ??= await cookieFor(database, who), method), response = await quietly(() => withBindings(database, files, () => route(request)));
    return { status: response.status, body: await response.json().catch(() => ({})) as Record<string, unknown> };
  };
  const flow: FlowDeps = { database, files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: "https://portal.test", zone: "UTC" };
  const read = async (who: string) => { const { status, body } = await call(readShortlist, "/api/player/shortlist", who, "GET"); return { status, body, view: body.view as ShortlistView | undefined }; };
  const save = async (who: string, answers: object = FORM) => call(saveShortlist, "/api/player/shortlist", who, "PUT", { ...answers, formKey: (await read(who)).view?.formKey ?? "none" });
  const draft = async (who: string) => call(saveDraft, "/api/player/shortlist/draft", who, "PUT", { formKey: (await read(who)).view?.formKey ?? "none", writer: "tab1", seq: 1, answers: FORM });
  const deps = { database, zone: "UTC" };
  return {
    ...opened, database, deps, call, read, save, draft, ledgerPaid, ghlPaid,
    access: (who: string, contactId = CONTACT[who]) => shortlistFormAccess(deps, who, contactId),
    card: async (who: string) => ((await call(videoCard, "/api/player/video", who, "GET")).body as unknown as PlayerVideoCardData).shortlist,
    video: (who: string, status: "admin_review" | "player_review" | "done" = "player_review") =>
      database.exec(seedVideoSql({ statuses: [status], contactId: CONTACT[who], suffix: who.replaceAll("_", "-"), playerName: "Made Up", editorId: "ed" }).replaceAll("\n", " ")),
    mark: (who: string) => database.prepare("INSERT INTO player_few_clips(id, account_id, marked_at, marked_by) VALUES (?1, ?1, ?2, ?1)").bind(who, NOW).run(),
    approve: (who: string) => call(decideVideo, "/api/player/video/decision", who, "POST", { decision: "approve" }),
    payEarly: (who: string) => call(payEarly, "/api/player/payment/pay-early", who, "POST", {}),
    screen: async (who: string) => (await paymentScreen(flow, { id: who, role: "player", status: "active" }))!,
    home: (who: string) => quietly(() => paidHome(flow, { id: who, name: "Made Up" }, { positions: [], passports: [] }, undefined)),
    /** A funds reviewer's button on the plan page. */
    staff: async (submission: string, body: object) => {
      const response = await quietly(() => planAction(new Request(`https://portal.test/api/approvals/${submission}/plan`, { method: "POST", headers: { origin: "https://portal.test", host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) }), flow, LORE, submission));
      assert.equal(response.status, 200, await response.clone().text());
    },
    /** The form and a draft as an owing player could save them before this release: by the saves themselves, past the lock. */
    sentBefore: async (who: string, kind: "form" | "draft" = "form") => {
      const own = { contactId: CONTACT[who], accountId: who, actorId: who, admin: false, playerName: "Made Up" }, shown = await shownVideo(database, CONTACT[who]);
      const result = await quietly<{ ok: boolean }>(() => kind === "form" ? saveShortlistForm(deps, own, shown, FORM) : saveShortlistDraft(deps, own, shown, { writer: "old", seq: 1, answers: FORM }));
      assert.ok(result.ok);
    },
    rows: async () => Object.fromEntries(await Promise.all(TABLES.map(async table => [table, (await database.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()).results]))),
    dispose: () => opened.proxy.dispose(),
  };
}
type World = Awaited<ReturnType<typeof world>>;
const using = (work: (s: World) => Promise<void>, options?: Parameters<typeof world>[0]) => async () => { const s = await world(options); try { await work(s); } finally { await s.dispose(); } };
const SECOND_IN = { action: "record_payment", seq: 2, method: "bank_transfer", amount: "1250", receivedOn: TODAY };

/** Locked everywhere a player asks: the card's line with no way into the form, `open: false`, both saves refused with that line, and nothing stored or told to anyone. */
async function assertLocked(s: World, who: string, balance: unknown, label: string) {
  const card = await s.card(who), before = await s.rows();
  assert.deepEqual([card?.locked, card?.balance], [true, balance], label);
  const shown = cards(card!);
  assert.ok(shown.includes(SHORTLIST_NOT_OPEN) && !shown.includes(SHORTLIST_FORM_HREF), label);
  const got = await s.read(who);
  assert.deepEqual([got.status, got.body.open, got.body.balance, got.view], [200, false, balance ?? null, undefined], label);
  for (const refused of [await s.save(who), await s.draft(who)]) assert.deepEqual([refused.status, refused.body.error], [409, SHORTLIST_NOT_OPEN], label);
  assert.deepEqual(await s.rows(), before, `${label}: nothing stored, no notice`);
  return shown;
}
async function assertOpen(s: World, who: string, label: string) {
  const card = await s.card(who), got = await s.read(who);
  assert.deepEqual([card?.locked, card?.balance, got.status, got.body.open], [undefined, undefined, 200, true], label);
  assert.ok(cards(card!).includes(`href="${SHORTLIST_FORM_HREF}"`), label);
}

test("AC1, AC3, AC4, AC18: a Split player with footage sent is locked with the amount left; the second half confirmed opens the form, and the first submit tells each admin once", using(async s => {
  for (const status of ["admin_review", "player_review", "done"] as const) {
    await s.database.prepare("DELETE FROM player_videos").run();
    await s.video(SPLIT, status);
    const shown = await assertLocked(s, SPLIT, SECOND, status);
    assert.ok(shown.includes("€1,250 left to pay") && shown.includes("Pay now"), status);
  }
  await s.staff(SPLIT_SUB, SECOND_IN);
  await assertOpen(s, SPLIT, "the second half is confirmed");
  assert.ok(cards((await s.card(SPLIT))!).includes(SHORTLIST_CARD.action));
  assert.equal((await s.save(SPLIT)).status, 200);
  assert.equal((await s.save(SPLIT, { ...FORM, availableDate: "2027-02-01" })).status, 200);
  const { notifications, shortlist_forms: forms } = await s.rows();
  assert.equal(forms.length, 1);
  assert.deepEqual(notifications.filter(row => row.kind === SHORTLIST_NOTICE_KIND).map(row => row.account_id).sort(), ["ada", "lore"]);
}));

test("AC5: paid upfront: locked while the funds are being checked, with no request to pay again; Funds received opens the form", using(async s => {
  await s.video(UPFRONT, "admin_review");
  const shown = await assertLocked(s, UPFRONT, { kind: "first", checking: true }, "proof sent");
  assert.ok(shown.includes("We are checking your payment"));
  assert.doesNotMatch(shown, /Pay now|left to pay|<button|href=/);
  await s.staff(UPFRONT_SUB, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: TODAY });
  await s.staff(UPFRONT_SUB, { action: "funds_received" });
  await assertOpen(s, UPFRONT, "funds received");
}));

test("risk review: a Full and a Split plan paid in full before the fully paid stamp existed (#186) open the form; a Split with its second half not recorded stays locked", using(async s => {
  const noStamp = () => s.database.prepare("UPDATE payment_plan_extras SET club_outreach_started_at = NULL").run();
  await s.video(UPFRONT); await s.video(SPLIT);
  await s.staff(UPFRONT_SUB, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: TODAY });
  await noStamp();
  await assertLocked(s, UPFRONT, { kind: "first", checking: true }, "Full, recorded and the funds not confirmed");
  await s.staff(UPFRONT_SUB, { action: "funds_received" });
  await noStamp();
  await assertLocked(s, SPLIT, SECOND, "Split, the second half not recorded");
  await s.staff(SPLIT_SUB, SECOND_IN);
  await noStamp();
  assert.equal((await s.database.prepare("SELECT COUNT(*) AS n FROM payment_plan_extras WHERE club_outreach_started_at IS NOT NULL").first<{ n: number }>())?.n, 0);
  for (const who of [UPFRONT, SPLIT]) {
    await assertOpen(s, who, who);
    assert.equal((await s.save(who)).status, 200, who);
    assert.equal((await adminShortlist(s.deps, CONTACT[who]))?.paymentState, "clear", who);
  }
}));

test("AC6: with no footage, no mark and no highlight link a new-flow player is asked for the footage first, paid or not", using(async s => {
  const footageFirst = async (label: string) => {
    assert.equal((await s.access(SPLIT)).reason, "video", label);
    assert.equal(await s.card(SPLIT), undefined, label);
    const got = await s.read(SPLIT), saved = await s.save(SPLIT);
    assert.deepEqual([got.status, got.body.error, saved.status, saved.body.error], [404, VIDEO_FIRST, 404, VIDEO_FIRST], label);
  };
  await footageFirst("owing");
  await s.staff(SPLIT_SUB, SECOND_IN);
  await footageFirst("paid");
}));

test("AC7, AC23: a plan of three payments is locked with two confirmed and open after the third; approving the video there stays on the video step", using(async s => {
  const schedule = [125000, 75000, 50000].map((amountMinor, index) => ({ amountMinor, dueOn: `2027-1${index}-10` }));
  await s.database.prepare("UPDATE payment_plans SET split_custom = 1, split_approved_at = activated_at, schedule_json = ?, next_due_minor = ?, split_due_date = ? WHERE submission_id = ?").bind(JSON.stringify(schedule), 75000, schedule[1].dueOn, SPLIT_SUB).run();
  await s.video(SPLIT);
  await assertLocked(s, SPLIT, { kind: "other", owing: "€1,250", agreedOn: "2027-11-10", checking: false, settle: null }, "one confirmed");
  assert.deepEqual((await s.approve(SPLIT)).body, { ok: true });
  await s.staff(SPLIT_SUB, { ...SECOND_IN, amount: "750" });
  const shown = await assertLocked(s, SPLIT, { kind: "other", owing: "€500", agreedOn: "2027-12-10", checking: false, settle: null }, "two confirmed");
  assert.ok(shown.includes("€500 left to pay") && !shown.includes("Pay now"));
  await s.staff(SPLIT_SUB, { ...SECOND_IN, seq: 3, amount: "500" });
  await assertOpen(s, SPLIT, "all three confirmed");
}));

test("AC8, AC23: an older player who owes, with a portal video or a too-few-clips mark, is locked with the settle-date question; paid, the form opens", async () => {
  for (const by of ["video", "mark", "mark, link in live GHL only"] as const) await using(async s => {
    if (by === "video") await s.video(OLD); else await s.mark(OLD);
    if (by === "mark, link in live GHL only") { setGhl(LINK); await s.database.prepare("UPDATE player_contacts SET contact_json = '{}', contact_copied_at = NULL WHERE contact_id = 'c-old'").run(); }
    const { balance } = (await s.card(OLD))!;
    assert.ok(balance?.kind === "other" && /800/.test(balance.owing ?? "") && balance.settle?.card.canSet, by);
    const shown = await assertLocked(s, OLD, balance, by);
    assert.ok(shown.includes(balance.settle.question.replaceAll("'", "&#x27;")) && !shown.includes("Pay now"), by);
    if (by === "video") assert.deepEqual((await s.approve(OLD)).body, { ok: true });
    await s.ledgerPaid("pay2", 80000);
    await assertOpen(s, OLD, by);
  })();
});

test("AC8: a migrated player's balance from GHL shows the amount left and its due date, and no settle date question; GHL paid in full opens the form", using(async s => {
  await s.video(MIGRATED, "done");
  const shown = await assertLocked(s, MIGRATED, { kind: "other", owing: "€1,500", agreedOn: "2027-02-10", checking: false, settle: null }, "GHL balance");
  assert.ok(shown.includes("€1,500 left to pay") && shown.includes("Agreed due date: Wed 10 Feb"), shown);
  await s.ghlPaid(200000);
  await assertOpen(s, MIGRATED, "GHL says paid");
}));

test("AC9: an older player with no portal video and no mark reads the payment as before: the settle date with a balance, the form when paid", using(async s => {
  const access = await s.access(OLD);
  assert.ok(access.reason === "settle" && access.next.owingMinor === 80000 && access.next.card.canSet);
  assert.equal(await s.card(OLD), undefined);
  assert.equal((await s.save(OLD)).status, 409);
  await s.ledgerPaid("pay2", 80000);
  assert.equal((await s.access(OLD)).open, true);
}));

test("AC10: an unknown payment is locked with no amount until an admin marks it checked", using(async s => {
  await s.video(UNKNOWN);
  const shown = await assertLocked(s, UNKNOWN, undefined, "not checked");
  assert.doesNotMatch(shown, /left to pay|Pay now/);
  assert.deepEqual((await s.approve(UNKNOWN)).body, { ok: true });
  await s.database.prepare("INSERT INTO shortlist_payment_checks(account_id, submission_id, checked_at, checked_by) VALUES (?, '', ?, 'lore')").bind(UNKNOWN, NOW).run();
  await assertOpen(s, UNKNOWN, "checked");
}));

test("AC11, AC23: approving the video leads an owing Split to the second payment, a paid one to the form, and one whose proof is being checked nowhere", async () => {
  const proof = (s: World) => s.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('p2', ?, 2, ?, ?)").bind(SPLIT_SUB, NOW, NOW).run();
  for (const [label, before, answer] of [
    ["owing", async () => undefined, { ok: true, payment: true }],
    ["paid", (s: World) => s.staff(SPLIT_SUB, SECOND_IN), { ok: true, form: true }],
    ["proof waiting", proof, { ok: true }],
  ] as const) await using(async s => {
    await s.video(SPLIT);
    await before(s);
    const approved = await s.approve(SPLIT);
    assert.deepEqual([approved.status, approved.body], [200, answer], label);
    if (label === "proof waiting") {
      const { balance } = (await s.card(SPLIT))!;
      assert.ok(balance?.kind === "second" && balance.checking);
      const shown = await assertLocked(s, SPLIT, balance, label);
      assert.ok(shown.includes("We are checking your payment") && !shown.includes("Pay now"));
    }
  })();
});

test("AC22: the locked form's Pay now works before the video is approved: it records the choice, and only then does the payment step show the second payment; Home has that one button", using(async s => {
  await s.video(SPLIT);
  await s.database.prepare("UPDATE payment_plan_extras SET profile_live_at = ? WHERE submission_id = ?").bind(NOW, SPLIT_SUB).run();
  const home = await s.home(SPLIT);
  assert.deepEqual([home.shortlist?.balance, home.shortlist?.noPay, home.payRest ?? null], [SECOND, undefined, null]);
  assert.equal([...html(createElement(PaidHomeView, { home })).matchAll(/<button[^>]*>(?:(?!<\/button>).)*Pay(?:(?!<\/button>).)*<\/button>/g)].length, 1);
  assert.equal((await s.screen(SPLIT)).second, null, "a plain link would show nothing to pay");
  assert.equal((await s.payEarly(SPLIT)).status, 200);
  assert.equal((await s.screen(SPLIT)).second?.canUpload, true);
  assert.equal((await s.payEarly(SPLIT)).status, 200, "a second press");
  assert.equal((await s.card(SPLIT))?.locked, true, "choosing to pay is not paying");
}));

test("AC12, AC13, AC17: a form sent while owing keeps its answers and date behind the lock, staff read and edit it as before, and the last payment opens it and shortlists the player with no new submit", using(async s => {
  await s.video(SPLIT, "done");
  await s.database.prepare("UPDATE payment_plan_extras SET profile_live_at = ? WHERE submission_id = ?").bind(NOW, SPLIT_SUB).run();
  await s.sentBefore(SPLIT);
  const stored = (await s.rows()).shortlist_forms;
  await assertLocked(s, SPLIT, SECOND, "sent while owing");
  const submittedAt = String(stored[0].submitted_at), contact = CONTACT[SPLIT];
  assert.equal((await s.card(SPLIT))?.form?.submittedAt, submittedAt);
  const staff = await adminShortlistForm(s.database, contact, SPLIT);
  assert.deepEqual([staff.state?.submittedAt, staff.answers?.currentClub, (await adminShortlist(s.deps, contact))?.shortlisted], [submittedAt, "FC Made Up", false]);

  const edited = await adminShortlistFormRoute(routeRequest(`/api/players/${contact}/shortlist`, { ...FORM, currentClub: "FC Corrected", formKey: staff.edit.formKey, version: staff.edit.version }, "", "PUT"), s.deps, LORE, contact);
  assert.equal(edited.status, 200, "an admin's Edit answers is not locked");
  await s.staff(SPLIT_SUB, SECOND_IN);
  await assertOpen(s, SPLIT, "paid");
  const { view } = await s.read(SPLIT);
  assert.deepEqual([view?.submittedAt, view?.answers.currentClub], [submittedAt, "FC Corrected"]);
  assert.ok(cards((await s.card(SPLIT))!).includes("Submitted"));
  assert.equal((await adminShortlist(s.deps, contact))?.shortlisted, true);
}));

test("AC14: a draft saved while owing is in the form when the payment opens it", using(async s => {
  await s.video(SPLIT);
  await s.sentBefore(SPLIT, "draft");
  await assertLocked(s, SPLIT, SECOND, "a draft");
  await s.staff(SPLIT_SUB, SECOND_IN);
  const { view } = await s.read(SPLIT);
  assert.deepEqual([view?.answers.currentClub, view?.submittedAt], ["FC Made Up", null]);
}));

test("AC15: a paused migrated player's save and a completed player's are refused as read only, paid or not", using(async s => {
  await s.video(MIGRATED, "done");
  for (const paid of [50000, 200000]) for (const status of ["paused", "completed"]) {
    await s.ghlPaid(paid);
    await s.database.prepare("UPDATE player_contacts SET status = ? WHERE contact_id = 'c-migrated'").bind(status).run();
    const saved = await s.save(MIGRATED);
    assert.deepEqual([saved.status, saved.body.readOnly], [409, status], `${status}, ${paid}`);
  }
  assert.deepEqual((await s.rows()).shortlist_forms, []);
}));

test("AC16: a grandfathered player who is paid in full keeps the card to check the answers, the form and the shortlisted status", using(async s => {
  await s.video(MIGRATED, "done"); await s.ghlPaid(200000);
  await s.database.prepare("INSERT INTO shortlist_forms(contact_id, account_id, answers_json, grandfathered_at, updated_at, updated_by) VALUES ('c-migrated', ?, ?, ?, ?, 'system')").bind(MIGRATED, JSON.stringify(FORM), NOW, NOW).run();
  await assertOpen(s, MIGRATED, "grandfathered");
  assert.ok(cards((await s.card(MIGRATED))!).includes(SHORTLIST_CARD.reviewLine.replaceAll("'", "&#x27;")));
  assert.equal((await adminShortlist(s.deps, "c-migrated"))?.shortlisted, true);
}));

test("AC19: with shortlist_v1 off the routes answer 404, and another account's contact is never this player's", async () => {
  await using(async s => {
    await s.video(SPLIT); await s.staff(SPLIT_SUB, SECOND_IN);
    assert.deepEqual([(await s.access(SPLIT)).reason, (await s.read(SPLIT)).status, (await s.save(SPLIT)).status, (await s.draft(SPLIT)).status, await s.card(SPLIT)], ["off", 404, 404, 404, undefined]);
  }, { flag: false })();
  await using(async s => { await s.video(OLD); assert.equal((await s.access(SPLIT, "c-old")).reason, "owner"); })();
});
