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
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { resetFieldCache } from "../src/server/ghl";
import { copiedProfile } from "../src/server/ghl-copy";
import { ownVideoLink } from "../src/server/own-contact";
import { VIDEO_CHANGED, VIDEO_FIRST, ownShortlistCard, ownShortlistStep, shortlistView } from "../src/server/shortlist-form";
import { cookieFor, fakeGhl, ghlFetch, person, routeRequest, withBindings } from "./player-import-fixtures";
import { payInFull } from "./paid-in-full";
import { openPortalDb } from "./portal-db";

/*
 * Issue #875 (and #857): the Shortlist form's button right after the video highlights, for a portal video and for a highlight link from GHL. Real route handlers and session cookies
 * on a local D1, and the video step's own markup drawn from what the route answers; no network.
 */
Object.assign(globalThis, { React });
const STATE = "proof_uploaded" as const, NEW = `seed-pay-${STATE}`, OLD = "p-old", GHL_CONTACT = "ghlContact875", OLD_CONTACT = "ghlOlder875";
const AT = "2026-11-18T10:00:00.000Z", HIGHLIGHT = "https://www.youtube.com/watch?v=eeeeeeeeeee", OTHER = "https://www.youtube.com/watch?v=fffffffffff", THIRD = "https://www.youtube.com/watch?v=ggggggggggg";
const FOOTAGE = { photos: ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], clips: [{ url: "https://youtu.be/clip1", title: "Header goal", timestamps: "0:00 - 2:10", linkKind: "full", durationSeconds: 5400 }], clipNote: "Jersey 9" };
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

/** GHL answers live with `link` on the older player's contact while `work` runs. Read only: the calls it got come back. */
async function withLiveGhl<T>(link: string, work: () => Promise<T>) {
  const state = { ...fakeGhl([{ ...person(OLD_CONTACT, "Made", "Up", { email: "old@example.test" }), customFields: [{ id: "f-video", value: link }] }]), fields: [{ id: "f-video", name: "Video Highlight", fieldKey: "contact.video_highlight", dataType: "TEXT" }] };
  const off = globalThis.fetch;
  resetFieldCache();
  globalThis.fetch = ghlFetch(state);
  try { return { result: await work(), calls: state.calls }; } finally { globalThis.fetch = off; resetFieldCache(); }
}
/** D1 as the route sees it when `change` lands after the access check and just before the batch that writes the form or the draft. */
function changeBeforeWrite(database: D1Database, change: () => Promise<unknown>): D1Database {
  let armed = false, fired = false;
  const seen: Partial<D1Database> = {
    prepare: sql => { if (/INSERT INTO shortlist_(forms|drafts) /.test(sql)) armed = true; return database.prepare(sql); },
    batch: async statements => { if (armed && !fired) { fired = true; await change(); } return database.batch(statements); },
    exec: sql => database.exec(sql),
  };
  return seen as D1Database;
}

/** A new-flow player who is paid in full (issue #897) and an older player with a price in the ledger (`oldPaid`: all of it is in). Each has a GHL contact with its D1 copy; `link` is its highlight video. */
async function world({ link = "", oldPaid = true, flag = true } = {}) {
  const opened = await openPortalDb(), { database, files } = opened;
  await database.prepare(`INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('closer-1','Closer','closer@example.test','closer','active',1,0,0),
    ('${OLD}','Old Player','old@example.test','player','active',1,0,0)`).run();
  for (const sql of [seedSettingsSql("2026-11-01T00:00:00Z"), seedPlayerSql(STATE, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30" })]) {
    await database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  }
  await payInFull(database, seedSubmissionId(STATE));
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
  const syncGhl = async (value: unknown, more: object = {}, fields: object = {}) => {
    for (const [id, email] of [[GHL_CONTACT, "pay-proof-uploaded@example.test"], [OLD_CONTACT, "old@example.test"]]) {
      const copy = JSON.stringify({ id, firstName: "Made", lastName: "Up", email, ...more, custom: { "contact.video_highlight": value, ...fields } });
      await database.prepare(`INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at) VALUES (?1, 'Made', 'Up', ?2, 'onboarding', ?3, ?4, ?5, 'sync', ?5, ?5)
        ON CONFLICT(contact_id) DO UPDATE SET list_json = excluded.list_json, contact_json = excluded.contact_json, contact_copied_at = excluded.contact_copied_at`)
        .bind(id, email, JSON.stringify({ name: "Made Up", email, videoUrl: String(value) }), copy, new Date().toISOString()).run();
    }
  };
  await syncGhl(link);
  const cookies: Record<string, string> = {};
  const call = async (route: (request: Request) => Promise<Response>, path: string, who: string, method: string, body?: unknown, bound = database) => {
    const request = routeRequest(path, body, cookies[who] ??= await cookieFor(database, who), method), response = await quietly(() => withBindings(bound, files, () => route(request)));
    return { status: response.status, body: await response.json().catch(() => ({})) as Record<string, unknown> };
  };
  const card = async (who: string) => (await call(videoCard, "/api/player/video", who, "GET")).body as unknown as PlayerVideoCardData;
  const read = async (who: string) => { const { status, body } = await call(readShortlist, "/api/player/shortlist", who, "GET"); return { status, body, view: body.view as ShortlistView }; };
  const save = async (who: string, answers: object = FORM, bound = database) => call(saveShortlist, "/api/player/shortlist", who, "PUT", { ...answers, formKey: (await read(who)).view?.formKey ?? "none" }, bound);
  const draft = async (who: string, seq: number, bound = database) => call(saveDraft, "/api/player/shortlist/draft", who, "PUT", { formKey: (await read(who)).view.formKey, writer: "tab1", seq, answers: FORM }, bound);
  return { ...opened, database, syncGhl, call, card, read, save, draft, footage: () => call(sendFootage, "/api/player/video", NEW, "POST", FOOTAGE) };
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

test("AC9: an older player who owes, said they have too few clips, and whose link only GHL live has (no D1 copy), has no button; a paid one has it and the form", async () => {
  for (const oldPaid of [false, true]) {
    const s = await world({ oldPaid });
    try {
      await s.database.prepare("INSERT INTO player_few_clips(id, account_id, marked_at, marked_by) VALUES ('mark-old', ?1, ?2, ?1)").bind(OLD, AT).run();
      await s.database.prepare("UPDATE player_contacts SET contact_json = '{}', contact_copied_at = NULL WHERE contact_id = ?").bind(OLD_CONTACT).run();
      const { result: card, calls } = await withLiveGhl(HIGHLIGHT, () => s.card(OLD));
      assert.ok(calls.some(call => call.path === `/contacts/${OLD_CONTACT}`), "the profile came from GHL live");
      assert.deepEqual([card.state, step(card).button], ["complete", oldPaid ? "primary" : null], oldPaid ? "paid" : "owes");
      if (oldPaid) assert.equal((await withLiveGhl(HIGHLIGHT, () => s.read(OLD))).result.body.open, true);
    } finally { await s.proxy.dispose(); }
  }
});

test("AC11: a save and an automatic save that passed the access check write nothing when the GHL link, their only right to the form, is gone before the write", async () => {
  const s = await world({ link: HIGHLIGHT });
  const rows = async () => Promise.all(["shortlist_forms", "shortlist_form_events", "shortlist_drafts", `notifications WHERE kind = 'shortlist_submitted'`]
    .map(async table => (await s.database.prepare(`SELECT COUNT(*) n FROM ${table}`).first<{ n: number }>())!.n));
  try {
    const gone: [string, () => Promise<unknown>][] = [
      ["the link was taken out", () => s.syncGhl("")],
      ["the copy was blanked", () => s.database.prepare("UPDATE player_contacts SET contact_json = '{}' WHERE contact_id = ?").bind(GHL_CONTACT).run()],
      ["another link came", () => s.syncGhl(OTHER)],
    ];
    for (const [why, change] of gone) {
      for (const [what, write] of [["save", (db: D1Database) => s.save(NEW, FORM, db)], ["draft", (db: D1Database) => s.draft(NEW, 1, db)]] as const) {
        await s.syncGhl(HIGHLIGHT);
        const { status, body } = await write(changeBeforeWrite(s.database, change));
        assert.deepEqual([status, body.error, await rows()], [409, VIDEO_CHANGED, [0, 0, 0, 0]], `${what}: ${why}`);
      }
    }
    // A refresh from GHL that keeps the link changes nothing for the player, whatever shape GHL gives the value in.
    for (const [seq, value] of [HIGHLIGHT, [HIGHLIGHT, "https://example.com/2"], `Goals "2026" é: ${HIGHLIGHT}`].entries()) {
      await s.syncGhl(value);
      const refresh = () => s.syncGhl(value, { dateUpdated: "2026-11-19T00:00:00Z", city: `Town ${seq}` });
      assert.equal((await s.draft(NEW, seq + 1, changeBeforeWrite(s.database, refresh))).status, 200, `draft: ${JSON.stringify(value)}`);
    }
    assert.equal((await rows())[2], 1);
    assert.equal((await s.save(NEW, FORM, changeBeforeWrite(s.database, () => s.syncGhl(`Goals "2026" é: ${HIGHLIGHT}`, { city: "Town" })))).status, 200);
    assert.deepEqual((await rows()).slice(0, 3), [1, 1, 0], "the form and one event, and the draft is gone");
  } finally { await s.proxy.dispose(); }
});

test("the Home card never reads a contact copy whose email is another person's: a sibling's highlight link opens nothing", async () => {
  const s = await world({ link: HIGHLIGHT });
  try {
    const home = async () => [!!(await ownShortlistCard({ database: s.database }, NEW)), (await ownShortlistStep({ database: s.database }, NEW))?.card !== null, step(await s.card(NEW)).button];
    assert.deepEqual(await home(), [true, true, "primary"], "their own link");
    await s.syncGhl(HIGHLIGHT, { email: "sibling@example.test" });
    assert.deepEqual(await home(), [false, false, null]);
    assert.equal((await s.read(NEW)).status, 409, "the form's page refuses the same contact");
  } finally { await s.proxy.dispose(); }
});

test("a tab opened for one GHL link saves nothing once GHL has another: the page then has the new link, also over a draft typed for the old one", async () => {
  const s = await world({ link: HIGHLIGHT });
  try {
    const old = (await s.read(NEW)).view.formKey;
    const autosave = (formKey: string, answers: object, seq: number) => s.call(saveDraft, "/api/player/shortlist/draft", NEW, "PUT", { formKey, writer: "tab1", seq, answers });
    const submit = (formKey: string, answers: object) => s.call(saveShortlist, "/api/player/shortlist", NEW, "PUT", { ...answers, formKey });
    const draftLink = async () => s.database.prepare("SELECT json_extract(answers_json, '$.videoHighlight') link FROM shortlist_drafts").first<string>("link");
    assert.equal((await autosave(old, FORM, 1)).status, 200);
    await s.syncGhl(HIGHLIGHT, { city: "Town" });
    assert.equal((await s.read(NEW)).view.formKey, old, "a refresh that keeps the link keeps the tab");
    await s.syncGhl(OTHER);
    for (const late of [await autosave(old, { ...FORM, currentClub: "FC Late" }, 2), await submit(old, FORM)]) assert.deepEqual([late.status, late.body.error], [409, VIDEO_CHANGED]);
    assert.deepEqual([await draftLink(), await s.database.prepare("SELECT COUNT(*) n FROM shortlist_forms").first<number>("n")], [HIGHLIGHT, 0]);
    const { view } = await s.read(NEW);
    assert.deepEqual([view.answers.videoHighlight, view.answers.currentClub], [OTHER, "FC Made Up"], "the new link, with the rest of the draft");
    // A page read whose profile is older than the link its key is for.
    const [link, stale] = [await ownVideoLink(s.database, NEW, GHL_CONTACT), (await copiedProfile(s.database, GHL_CONTACT))!];
    await s.database.prepare("DELETE FROM shortlist_drafts").run();
    assert.equal((await shortlistView(s.database, GHL_CONTACT, NEW, null, { ...stale, player: { ...stale.player, videoUrl: HIGHLIGHT } }, "", undefined, "player", link!)).answers.videoHighlight, OTHER);
    // The player may still give a link of their own (GHL's can be a Drive file, which the form does not take), and a reload keeps it.
    assert.equal((await autosave(view.formKey, { ...FORM, videoHighlight: THIRD }, 3)).status, 200);
    assert.equal((await s.read(NEW)).view.answers.videoHighlight, THIRD);
    assert.equal((await submit(view.formKey, { ...FORM, videoHighlight: OTHER })).status, 200);
    assert.equal((await s.read(NEW)).view.answers.videoHighlight, OTHER);
  } finally { await s.proxy.dispose(); }
});

test("a sync between the access check and the write that puts another link in the field that comes first stops it, though the old link is still in the other field", async () => {
  const s = await world(), fallback = { "contact.video_link": HIGHLIGHT };
  try {
    await s.database.prepare("INSERT INTO ghl_fields(id, field_key, name, data_type, updated_at) VALUES ('f-link', 'contact.video_link', 'Video Link', 'TEXT', ?)").bind(AT).run();
    for (const write of [(db: D1Database) => s.draft(NEW, 1, db), (db: D1Database) => s.save(NEW, FORM, db)]) {
      await s.syncGhl("", {}, fallback);
      const { status, body } = await write(changeBeforeWrite(s.database, () => s.syncGhl(OTHER, {}, fallback)));
      assert.deepEqual([status, body.error], [409, VIDEO_CHANGED]);
    }
    for (const table of ["shortlist_forms", "shortlist_form_events", "shortlist_drafts"]) assert.equal(await s.database.prepare(`SELECT COUNT(*) n FROM ${table}`).first<number>("n"), 0, table);
  } finally { await s.proxy.dispose(); }
});

test("a sync between the access check and the write that changes only the words around the same link does not stop it", async () => {
  const s = await world();
  try {
    for (const write of [(db: D1Database) => s.draft(NEW, 1, db), (db: D1Database) => s.save(NEW, FORM, db)]) {
      await s.syncGhl(`Draft: ${HIGHLIGHT}`);
      assert.equal((await write(changeBeforeWrite(s.database, () => s.syncGhl(`Final: ${HIGHLIGHT}`)))).status, 200);
    }
    assert.deepEqual([(await s.read(NEW)).view.answers.videoHighlight, await s.database.prepare("SELECT COUNT(*) n FROM shortlist_form_events").first<number>("n")], [HIGHLIGHT, 1], "saved once");
  } finally { await s.proxy.dispose(); }
});

test("a change between the access check and the write to what else selects the link, the GHL field names or the account's email, stops it; a change that selects the same link does not", async () => {
  // GHL keeps a field's key when it is renamed, so the key of a field named Video Highlight can be of an earlier name.
  const s = await world(), own = { "contact.asset_1": HIGHLIGHT }, both = { ...own, "contact.video_link": OTHER };
  const run = (text: string, ...values: string[]) => s.database.prepare(text).bind(...values).run();
  const rename = (id: string, name: string) => run("UPDATE ghl_fields SET name = ? WHERE id = ?", name, id);
  const writes = [["draft", (db: D1Database) => s.draft(NEW, 1, db)], ["save", (db: D1Database) => s.save(NEW, FORM, db)]] as const;
  try {
    await run("INSERT INTO ghl_fields(id, field_key, name, data_type, updated_at) VALUES ('f-asset', 'contact.asset_1', 'Video Highlight', 'TEXT', ?1), ('f-link', 'contact.video_link', 'Video Link', 'TEXT', ?1), ('f-town', 'contact.town', 'Town', 'TEXT', ?1)", AT);
    const { email } = (await s.database.prepare("SELECT email FROM account WHERE id = ?").bind(NEW).first<{ email: string }>())!;
    const cases: [string, object, string | null, () => Promise<unknown>][] = [
      ["the field was renamed, and another field has a link", both, OTHER, () => rename("f-asset", "Archived Asset")],
      ["the only field with a link was renamed", own, null, () => rename("f-asset", "Archived Asset")],
      ["the account has another email", own, null, () => run("UPDATE account SET email = 'moved@example.test' WHERE id = ?", NEW)],
    ];
    for (const [why, fields, then, change] of cases) {
      for (const [what, write] of writes) {
        await rename("f-asset", "Video Highlight");
        await run("UPDATE account SET email = ? WHERE id = ?", email, NEW);
        await s.syncGhl("", {}, fields);
        assert.equal((await s.read(NEW)).view.answers.videoHighlight, HIGHLIGHT);
        const { status, body } = await write(changeBeforeWrite(s.database, change));
        assert.deepEqual([status, body.error, (await ownVideoLink(s.database, NEW, GHL_CONTACT))?.url ?? null], [409, VIDEO_CHANGED, then], `${what}: ${why}`);
      }
    }
    for (const table of ["shortlist_forms", "shortlist_form_events", "shortlist_drafts"]) assert.equal(await s.database.prepare(`SELECT COUNT(*) n FROM ${table}`).first<number>("n"), 0, table);
    await rename("f-asset", "Video Highlight");
    await run("UPDATE account SET email = ? WHERE id = ?", email, NEW);
    for (const [what, write] of writes) assert.equal((await write(changeBeforeWrite(s.database, () => rename("f-town", `Town for ${what}`)))).status, 200, `${what}: another field was renamed`);
  } finally { await s.proxy.dispose(); }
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
