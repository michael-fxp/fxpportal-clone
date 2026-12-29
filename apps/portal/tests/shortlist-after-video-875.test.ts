import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { PlayerVideoStepView } from "../src/components/player-video-board";
import type { ShortlistView } from "../src/lib/shortlist-form";
import type { PlayerVideoCardData } from "../src/lib/video";
import { GET as videoCard, POST as sendFootage } from "../src/app/api/player/video/route";
import { PUT as saveDraft } from "../src/app/api/player/shortlist/draft/route";
import { GET as readShortlist, PUT as saveShortlist } from "../src/app/api/player/shortlist/route";
import { postEntries } from "../src/server/payments-ledger";
import { seedContactId, seedPlayerSql, seedSettingsSql } from "../src/server/payment-flow-seed";
import { VIDEO_FIRST, ownShortlistCard } from "../src/server/shortlist-form";
import { cookieFor, routeRequest, withBindings } from "./player-import-fixtures";
import { openPortalDb } from "./portal-db";

/*
 * Issue #875 (and #857): the Shortlist form's button right after the video highlights, for a portal video and for a highlight link from GHL. Real route handlers and session cookies
 * on a local D1, and the video step's own markup drawn from what the route answers; no network.
 */
Object.assign(globalThis, { React });
const STATE = "proof_uploaded" as const, NEW = `seed-pay-${STATE}`, OLD = "p-old", GHL_CONTACT = "ghlContact875", OLD_CONTACT = "ghlOlder875";
const AT = "2026-11-18T10:00:00.000Z", HIGHLIGHT = "https://www.youtube.com/watch?v=eeeeeeeeeee";
const FOOTAGE = { photos: ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], clips: [{ url: "https://youtu.be/clip1", title: "Header goal", timestamps: "0:00 - 2:10", linkKind: "full" }], clipNote: "Jersey 9" };
const FORM = {
  freeAgent: false, currentClub: "FC Made Up", contractExpiry: "2027-06-30", passports: ["IT"], noVisa: true, visasHeld: "", visaExpiry: "", positions: ["ST"],
  availableDate: "2027-01-15", countryPreferences: ["ES"], videoHighlight: HIGHLIGHT, fullMatch: "", transfermarkt: "",
};
const realFetch = globalThis.fetch, network: string[] = [];
test.before(() => { globalThis.fetch = (async (input: unknown) => { network.push(String(input)); throw new Error("Network is off in tests."); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; assert.deepEqual(network, []); });
const quietly = async <T>(work: () => Promise<T>) => { const { log, error, warn } = console; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { Object.assign(console, { log, error, warn }); } };

/** The video step as the player sees it for this card, and its link to the Shortlist form: "primary", "secondary" or none. */
function step(card: PlayerVideoCardData) {
  const html = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: { refresh: () => undefined } as never },
    createElement(SearchParamsContext.Provider, { value: new URLSearchParams() }, createElement(PlayerVideoStepView, { card, onChanged: () => undefined }))));
  const links = [...html.matchAll(/<a class="([^"]*)" href="\/player\/shortlist">(.*?)<\/a>/g)];
  assert.ok(links.length <= 1, "one button at most");
  const [, classes = "", inner = ""] = links[0] ?? [], button = !links.length ? null : /btn-primary/.test(classes) ? "primary" : /btn-secondary/.test(classes) ? "secondary" : classes;
  return { html, button, small: /btn-(small|sm)/.test(classes), text: inner.replace(/<[^>]+>/g, "") };
}

/** A new-flow player who waits for funds and an older player with a price in the ledger (`oldPaid`: all of it is in). Each has a GHL contact with its D1 copy; `link` is its highlight video. */
async function world({ link = "", oldPaid = true, flag = true } = {}) {
  const opened = await openPortalDb(), { database, files } = opened;
  await database.prepare(`INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('closer-1','Closer','closer@example.test','closer','active',1,0,0),
    ('${OLD}','Old Player','old@example.test','player','active',1,0,0)`).run();
  for (const sql of [seedSettingsSql("2026-11-01T00:00:00Z"), seedPlayerSql(STATE, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30" })]) {
    await database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  }
  for (const [table, column] of [["onboarding_submissions", "ghl_contact_id"], ["player_account_contacts", "contact_id"], ["player_contacts", "contact_id"]]) {
    await database.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`).bind(GHL_CONTACT, seedContactId(STATE)).run();
  }
  await database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_user_id,submitted_by_email,player_account_id)
    VALUES ('s-old',?1,?1,?1,'old@example.test',?2,'{}','[]','approved','closer-1','closer@example.test',?3)`).bind(AT, OLD_CONTACT, OLD).run();
  const common = { submissionId: "s-old", currency: "USD", actorUserId: "closer-1", ghlContactId: OLD_CONTACT }, paid = oldPaid ? 120000 : 40000;
  await postEntries(database, [
    { ...common, entryId: "price", type: "price" as const, amountMinor: 120000, at: AT },
    { ...common, entryId: "pay1", type: "payment_reported" as const, amountMinor: paid, paidOn: "2026-11-18", at: AT },
    { ...common, entryId: "ver1", type: "payment_verified" as const, relatedEntryId: "pay1", amountMinor: paid, paidOn: "2026-11-18", at: AT },
  ]);
  await database.prepare("INSERT INTO ghl_fields(id, field_key, name, data_type, updated_at) VALUES ('f-video', 'contact.video_highlight', 'Video Highlight', 'TEXT', ?) ON CONFLICT DO NOTHING").bind(AT).run();
  if (flag) await database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1', 'on', ?) ON CONFLICT(key) DO UPDATE SET value = 'on'").bind(AT).run();
  /** The highlight link of both contacts, as the GHL sync writes it. */
  const syncGhl = async (value: string) => {
    for (const [id, email] of [[GHL_CONTACT, "pay-proof-uploaded@example.test"], [OLD_CONTACT, "old@example.test"]]) {
      const copy = JSON.stringify({ id, firstName: "Made", lastName: "Up", email, custom: { "contact.video_highlight": value } });
      await database.prepare(`INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at) VALUES (?1, 'Made', 'Up', ?2, 'onboarding', ?3, ?4, ?5, 'sync', ?5, ?5)
        ON CONFLICT(contact_id) DO UPDATE SET list_json = excluded.list_json, contact_json = excluded.contact_json, contact_copied_at = excluded.contact_copied_at`)
        .bind(id, email, JSON.stringify({ name: "Made Up", email, videoUrl: value }), copy, new Date().toISOString()).run();
    }
  };
  await syncGhl(link);
  const cookies: Record<string, string> = {};
  const call = async (route: (request: Request) => Promise<Response>, path: string, who: string, method: string, body?: unknown) => {
    const request = routeRequest(path, body, cookies[who] ??= await cookieFor(database, who), method), response = await quietly(() => withBindings(database, files, () => route(request)));
    return { status: response.status, body: await response.json().catch(() => ({})) as Record<string, unknown> };
  };
  const card = async (who: string) => (await call(videoCard, "/api/player/video", who, "GET")).body as unknown as PlayerVideoCardData;
  const read = async (who: string) => { const { status, body } = await call(readShortlist, "/api/player/shortlist", who, "GET"); return { status, body, view: body.view as ShortlistView }; };
  const save = async (who: string, answers: object = FORM) => call(saveShortlist, "/api/player/shortlist", who, "PUT", { ...answers, formKey: (await read(who)).view?.formKey ?? "none" });
  return { ...opened, database, syncGhl, call, card, read, save, footage: () => call(sendFootage, "/api/player/video", NEW, "POST", FOOTAGE) };
}

test("AC1, AC2, AC7: the send turns the footage form into the video with one prominent button to the form, from the card the step loads next", async () => {
  const s = await world();
  try {
    const before = await s.card(NEW);
    assert.deepEqual([before.state, step(before).button], ["form", null]);
    assert.equal((await s.footage()).status, 200);
    for (const status of ["admin_review", "player_review", "done"]) {
      await s.database.prepare("UPDATE player_videos SET status = ? WHERE ghl_contact_id = ?").bind(status, GHL_CONTACT).run();
      const card = await s.card(NEW), { button, small, text } = step(card);
      assert.deepEqual([card.state, button, small, text], ["video", "primary", false, "Open Shortlist form"], status);
      assert.equal((await s.read(NEW)).status, 200, `${status}: the form opens`);
    }
  } finally { await s.proxy.dispose(); }
});

test("AC3, AC8, AC10, #857: a new-flow player whose only video is a GHL highlight link gets the button, saves the form and reads the answers back", async () => {
  const s = await world({ link: HIGHLIGHT });
  try {
    const card = await s.card(NEW), { button, small, html } = step(card);
    assert.deepEqual([card.state, button, small], ["complete", "primary", false]);
    assert.ok(html.includes("Your highlight video is complete.") && html.includes(HIGHLIGHT), "the video is still there");
    const open = await s.read(NEW);
    assert.deepEqual([open.status, open.view.answers.videoHighlight, open.view.linkLater], [200, HIGHLIGHT, undefined], "the link is filled in, and needed, as the video is finished");
    assert.equal((await s.call(saveDraft, "/api/player/shortlist/draft", NEW, "PUT", { formKey: open.view.formKey, writer: "tab1", seq: 1, answers: FORM })).status, 200, "the automatic save works too");
    assert.equal((await s.save(NEW)).status, 200);
    const { view } = await s.read(NEW);
    assert.deepEqual([view.answers.currentClub, view.answers.videoHighlight, !!view.submittedAt], ["FC Made Up", HIGHLIGHT, true]);
    const sent = step(await s.card(NEW));
    assert.deepEqual([sent.button, sent.text, sent.html.includes("Submitted")], ["secondary", "View Shortlist form", true]);
    assert.ok((await ownShortlistCard({ database: s.database }, NEW))?.form?.submittedAt, "Home has the same card");
  } finally { await s.proxy.dispose(); }
});

test("AC10: with a portal video, a submitted form says Submitted with a secondary button", async () => {
  const s = await world();
  try {
    await s.footage();
    assert.equal((await s.save(NEW, { ...FORM, videoHighlight: "" })).status, 200);
    const { button, text, html } = step(await s.card(NEW));
    assert.deepEqual([button, text, html.includes("Submitted")], ["secondary", "View Shortlist form", true]);
  } finally { await s.proxy.dispose(); }
});

test("AC11: a new-flow player with no video by any route still has to send the footage first; a link taken out of GHL closes the form again", async () => {
  const s = await world();
  try {
    const refused = async () => { const { status, body } = await s.read(NEW); return [status, body.error, (await s.save(NEW)).status, step(await s.card(NEW)).button, await ownShortlistCard({ database: s.database }, NEW)]; };
    const closed = [404, VIDEO_FIRST, 404, null, null];
    assert.deepEqual(await refused(), closed);
    await s.syncGhl(HIGHLIGHT);
    assert.equal((await s.read(NEW)).status, 200);
    await s.syncGhl("");
    assert.deepEqual(await refused(), closed);
  } finally { await s.proxy.dispose(); }
});

test("AC9: an older player with a GHL highlight link and a balance keeps the settle date and has no button; a paid one has both", async () => {
  const owing = await world({ link: HIGHLIGHT, oldPaid: false });
  try {
    const card = await owing.card(OLD);
    assert.deepEqual([card.state, step(card).button], ["complete", null]);
    const { status, body } = await owing.read(OLD);
    assert.deepEqual([status, body.open, (body.next as { kind: string }).kind, (await owing.save(OLD)).status], [200, false, "settle", 409]);
  } finally { await owing.proxy.dispose(); }
  const paid = await world({ link: HIGHLIGHT });
  try {
    const card = await paid.card(OLD);
    assert.deepEqual([card.state, step(card).button, (await paid.read(OLD)).body.open], ["complete", "primary", true]);
  } finally { await paid.proxy.dispose(); }
});

test("AC6: with shortlist_v1 off the video step has no button, for a GHL link and for a portal video", async () => {
  const s = await world({ link: HIGHLIGHT, flag: false });
  try {
    for (const who of [NEW, OLD]) { const card = await s.card(who); assert.deepEqual([card.state, step(card).button, (await s.read(who)).status], ["complete", null, 404]); }
    await s.syncGhl("");
    await s.footage();
    const card = await s.card(NEW);
    assert.deepEqual([card.state, step(card).button], ["video", null]);
  } finally { await s.proxy.dispose(); }
});
