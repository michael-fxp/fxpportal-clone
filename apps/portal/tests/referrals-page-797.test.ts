import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReferrerPageView } from "../src/components/referrer-page";
import { ReferralsPage } from "../src/components/referrals-page";
import { ReferredByCard } from "../src/components/referred-by-card";
import { REFERRAL_ACTIONS, REJECTION_TEXT, readReferralQuery, referralStatus, referralsHref, referrerHref, windowChanges } from "../src/lib/referral-admin";
import type { ReferralQuery, ReferralRow, RejectedRow } from "../src/lib/referral-admin";
import { SEARCH_CAP } from "../src/lib/search-term";
import { adminReferral } from "../src/server/referrals";
import { referralActionRoute } from "../src/server/referral-actions";
import { listReferrals, readReferrer } from "../src/server/referral-list";
import { openPortalDb } from "./portal-db";

/* Issue #797 on a local D1: the admin's Referrals page, its actions through the route, and "Referred by" on a shared contact. A fixed clock, made-up people. */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-11-18T10:00:00Z"), DAY = 86_400_000, OLD = "2026-01-01T00:00:00.000Z", ORIGIN = "https://portal.test", ZONE = "UTC";
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();
const ADMIN = { id: "jaden", role: "admin", status: "active", mustChangePassword: false }, LORE = { ...ADMIN, id: "lore" };
const ALL: ReferralQuery = { tab: "referrals", show: "all", q: "", page: 1, size: 25 };

type Friend = { by?: string; applied?: string; pay?: string | null; two?: boolean; email?: string | null; contactId?: string; name?: string };
async function world() {
  const opened = await openPortalDb(), { database } = opened;
  const account = (id: string, name: string, role: string) => database.prepare("INSERT INTO account(id, name, email, role, status, emailVerified, createdAt) VALUES (?, ?, ?, ?, 'active', 1, ?)").bind(id, name, `${id}@example.test`, role, OLD);
  await database.batch([account("jaden", "Jaden Admin", "admin"), account("lore", "Lore Admin", "admin")]);
  const referrer = async (id: string, name: string, status = "active", born = "2000-01-01") => {
    const [first, last] = name.split(" ");
    await database.batch([account(id, name, "player"), database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_at, created_by) VALUES (?, ?, ?, 'test')").bind(id, `c-${id}`, OLD),
      database.prepare("INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, contact_json, contact_copied_at, added_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'test', ?7, ?7)")
        .bind(`c-${id}`, first, last, `${id}@example.test`, status, JSON.stringify({ id: `c-${id}`, email: `${id}@example.test`, dateOfBirth: born }), OLD)]);
  };
  const apply = (id: string, { by = "rita", applied = ago(20), email = `${id}@example.test`, contactId = `c-${id}`, rejected = null }: Friend & { rejected?: string | null } = {}) =>
    database.prepare("INSERT INTO referral_applications(id, code, referrer_account_id, ghl_contact_id, email, applied_at, rejected_reason) VALUES (?, 'abcdefghjk', ?, ?, ?, ?, ?)").bind(id, by || null, contactId, email, applied, rejected).run();
  const register = (id: string, { applied = ago(20), pay = ago(5), two = false, email = `${id}@example.test`, contactId = `c-${id}`, name = `Friend ${id.toUpperCase()}` }: Friend = {}) => {
    const [firstName, lastName] = name.split(" "), at = pay ?? ago(5);
    return database.batch([
      database.prepare("INSERT INTO onboarding_submissions(id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, ghl_contact_id, flow_version) VALUES (?1, ?2, ?2, ?2, ?3, ?6, '[]', ?4, 1, 'test', ?5, 2)")
        .bind(`s-${id}`, applied, email, pay ? "funds_received" : "awaiting_payment", contactId, JSON.stringify({ firstName, lastName })),
      database.prepare(`INSERT INTO payment_plans(submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, funds_received_at, created_at, updated_at)
        VALUES (?1, ?2, ?2, ?3, 'Winter 2027', 'full', 160000, 168000, 8000, '2026-12-01', 'GB', 'EUR', 'P', 'p@example.test', '+440', ?4, ?5, ?5)`).bind(`s-${id}`, id.slice(0, 6).toUpperCase().padEnd(6, "X"), two ? "two_window" : "one_window", pay, applied),
      ...(pay ? [database.prepare("INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, received_on, recorded_at, created_at) VALUES (?, ?, 1, 'bank_transfer', 160000, ?, ?, ?)").bind(`${id}-p`, `s-${id}`, at.slice(0, 10), at, at)] : []),
    ]);
  };
  const friend = async (id: string, input: Friend = {}) => { await apply(id, input); await register(id, input); };
  const list = (query: Partial<ReferralQuery> = {}) => listReferrals(database, { ...ALL, ...query }, NOW);
  const rows = async (query: Partial<ReferralQuery> = {}) => (await list(query)).rows as ReferralRow[];
  const view = async (id = "rita") => (await readReferrer(database, id, NOW, ZONE))!;
  const act = async (body: unknown, who: Parameters<typeof referralActionRoute>[2] = ADMIN, origin = ORIGIN, db = database) => {
    const response = await referralActionRoute(new Request(`${ORIGIN}/api/referrals`, { method: "POST", headers: { origin, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) }), { database: db, now: () => NOW }, who);
    return { status: response.status, ...await response.json() as { changed?: boolean; error?: string } };
  };
  const html = async (id = "rita") => renderToStaticMarkup(createElement(ReferrerPageView, { view: await view(id), zone: ZONE, today: "2026-11-19", onChanged: () => undefined }));
  return { ...opened, referrer, apply, register, friend, list, rows, view, act, html };
}
type World = Awaited<ReturnType<typeof world>>;
const withWorld = (name: string, body: (w: World) => Promise<void>) => test(name, async () => { const w = await world(); try { await body(w); } finally { await w.proxy.dispose(); } });
const five = async (w: World, by: string) => { for (const [index, id] of ["a", "b", "c", "d", "e"].entries()) await w.friend(id, { by, applied: ago(20 - index), pay: ago(9 - index) }); };
/** A friend on the page of Rita, with what each button sends. */
const rowOf = async (w: World, id: string) => (await w.view()).referrals.find(row => row.applicationId === id)!;
const facts = (row: ReferralRow) => [row.referrer.name, row.payee, row.friend.name, row.window, row.paidAt?.slice(0, 10) ?? null, row.amountMinor, row.kind, row.status.label];

withWorld("AC1: every referral with its referrer, payee, friend, window, paid date, amount, kind and status; one that is not paid yet is listed as such", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.referrer("cody", "Cody Completed", "completed"); await w.referrer("paul", "Paul Paused", "paused"); await w.referrer("kid", "Kim Kid", "active", "2010-05-05");
  await w.database.batch([w.database.prepare("INSERT INTO account(id, name, email, role, status, emailVerified) VALUES ('mum', 'Mia Mum', 'mum@example.test', 'parent', 'active', 1)"), w.database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('mum', 'kid')")]);
  await w.friend("cash", { applied: ago(9) }); await w.friend("credit", { by: "cody", two: true, applied: ago(8) }); await w.friend("held", { by: "paul", applied: ago(7) }); await w.friend("young", { by: "kid", applied: ago(6) });
  await w.friend("waiting", { pay: null, applied: ago(5) }); await w.apply("stranger", { applied: ago(4) }); await w.apply("erased", { applied: ago(3), email: null });
  assert.deepEqual((await w.rows()).map(facts), [
    ["Rita Referrer", null, "Details removed", null, null, null, null, "Applied, not paid yet"], ["Rita Referrer", null, "stranger@example.test", null, null, null, null, "Applied, not paid yet"], ["Rita Referrer", null, "Friend WAITING", "One Window", null, null, null, "Applied, not paid yet"],
    ["Kim Kid", "Mia Mum (parent)", "Friend YOUNG", "One Window", "2026-11-13", 10_000, "cash", "To pay"], ["Paul Paused", "Paul Paused", "Friend HELD", "One Window", "2026-11-13", 10_000, "held", "Held"],
    ["Cody Completed", "Cody Completed", "Friend CREDIT", "Two Window", "2026-11-13", 15_000, "credit", "To use"], ["Rita Referrer", "Rita Referrer", "Friend CASH", "One Window", "2026-11-13", 10_000, "cash", "To pay"],
  ]);
  const shows = async (query: Partial<ReferralQuery>) => (await w.rows(query)).map(row => row.applicationId);
  assert.deepEqual([await shows({ show: "unpaid" }), await shows({ show: "cash_open" }), await shows({ show: "credit" }), await shows({ show: "held" }), await shows({ show: "removed" }), await shows({ show: "five" })],
    [["erased", "stranger", "waiting"], ["young", "cash"], ["credit"], ["held"], [], []]);
  assert.deepEqual([await shows({ q: "friend held" }), await shows({ q: "CODY" }), await shows({ q: "stranger@" }), await shows({ q: "%" })], [["held"], ["credit"], ["stranger"], []]);
  const list = await w.list(), html = renderToStaticMarkup(createElement(ReferralsPageAlone, { list, query: ALL }));
  for (const text of ["Referrer", "Payee", "Friend", "Window", "Paid on", "Amount", "Reward", "Status", "Mia Mum (parent)", "€100 cash to pay", "13/11/2026", "Open the referrals of Kim Kid"]) assert.ok(html.includes(text), text);
});
/** The list component needs Next's router for its filters: a stand-in for a static render. */
const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
const ROUTER = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as unknown as React.ContextType<typeof AppRouterContext>;
const ReferralsPageAlone = ({ list, query }: { list: Awaited<ReturnType<typeof listReferrals>>; query: ReferralQuery }) => createElement(AppRouterContext.Provider, { value: ROUTER }, createElement(ReferralsPage, { list, query, zone: ZONE }));

withWorld("many referrers: a page reads the standing of the referrers on it only; a page past the end shows the last one; an empty database opens", async w => {
  assert.deepEqual(await w.list(), { tab: "referrals", rows: [], total: 0, page: 1 });
  for (let index = 0; index < 30; index++) { const id = `r${String(index).padStart(2, "0")}`; await w.referrer(id, `Ref ${id}`); await w.friend(`f${id}`, { by: id, applied: ago(40 - index) }); }
  const counts = async (query: Partial<ReferralQuery>) => { let reads = 0; const prepare = w.database.prepare.bind(w.database); const watched = new Proxy(w.database, { get: (target, key) => key === "prepare" ? (sql: string) => { if (sql.includes("AS version")) reads++; return prepare(sql); } : Reflect.get(target, key).bind(target) });
    const list = await listReferrals(watched, { ...ALL, ...query }, NOW); return { reads, rows: list.rows.length, total: list.total, page: list.page }; };
  // The first read of a referrer writes the rewards and reads them again.
  await counts({ size: 10 }); await counts({ size: 25, page: 9 });
  assert.deepEqual(await counts({ size: 10 }), { reads: 10, rows: 10, total: 30, page: 1 });
  assert.deepEqual(await counts({ size: 25, page: 9 }), { reads: 5, rows: 5, total: 30, page: 2 });
  assert.equal(await w.database.prepare("SELECT count(*) AS n FROM referral_rewards").first("n"), 15, "only the referrers that were shown were read");
});

withWorld("AC2: applications that do not count are listed with a reason in plain words, also a friend who applied twice with two emails", async w => {
  await w.referrer("rita", "Rita Referrer");
  for (const [index, reason] of Object.keys(REJECTION_TEXT).entries()) await w.apply(reason, { by: reason === "unknown_code" ? "" : "rita", applied: ago(10 - index), rejected: reason });
  await w.friend("twice"); await w.apply("second", { email: "other@example.test", contactId: "c-second" });
  await w.database.prepare("UPDATE payment_plans SET lead_contact_id = 'c-second' WHERE submission_id = 's-twice'").run();
  await w.list();
  const list = await w.list({ tab: "not_counted" }), rows = list.rows as RejectedRow[], reasonOf = (id: string) => rows.find(row => row.applicationId === id)?.reason ?? "";
  assert.equal(list.total, 7); for (const [reason, text] of Object.entries(REJECTION_TEXT)) assert.equal(reasonOf(reason), text);
  assert.match(reasonOf("second"), /One friend gives one reward/); assert.equal(rows.find(row => row.applicationId === "unknown_code")!.referrer, null);
  assert.equal((await w.rows()).find(row => row.applicationId === "second")!.status.label, "Counted once already"); assert.equal((await w.view()).earnedMinor, 10_000, "one reward");
  await w.register("second-own", { email: "other@example.test", contactId: "c-new", pay: null });
  assert.equal((await w.list({ tab: "not_counted" })).total, 6, "once the other email has a registration of its own, it is a friend of its own");
  assert.ok(renderToStaticMarkup(createElement(ReferralsPageAlone, { list, query: { ...ALL, tab: "not_counted" } })).includes("Unknown code abcdefghjk"));
});

withWorld("AC3: every action is refused to everyone but an active admin, and from another site", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.friend("a"); await w.view();
  for (const action of REFERRAL_ACTIONS) {
    const body = { action, applicationId: "a", amountMinor: 10_000, reason: "x" };
    for (const role of ["staff", "closer", "player", "parent", "partner"]) assert.equal((await w.act(body, { ...ADMIN, role })).status, 403, `${role} ${action}`);
    assert.deepEqual([(await w.act(body, null)).status, (await w.act(body, { ...ADMIN, status: "disabled" })).status, (await w.act(body, { ...ADMIN, mustChangePassword: true })).status, (await w.act(body, ADMIN, "https://evil.test")).status], [401, 401, 403, 403], action);
  }
  assert.deepEqual([(await w.act({ action: "nothing" })).status, (await w.act("x")).status, (await w.act({ action: "cash_paid", applicationId: "a", amountMinor: 10_000, paidTo: ["rita"], extra: 1 })).status], [400, 400, 400]);
  assert.equal(await w.database.prepare("SELECT count(*) AS n FROM audit_events").first("n"), 0);
});

withWorld("AC4 and AC9: cash is marked paid for the amount that is owed, shows who and when, and is undone; a second click and an old amount record nothing", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.friend("a");
  assert.equal((await w.view()).referrals[0].actions.cashMinor, 10_000); assert.ok((await w.html()).includes("Mark €100 paid"));
  const paid = { action: "cash_paid", applicationId: "a", amountMinor: 10_000, paidTo: ["rita"] };
  assert.deepEqual([await w.act({ ...paid, amountMinor: 9_000 }), await w.act(paid), await w.act(paid, LORE)].map(answer => [answer.status, answer.changed]), [[409, undefined], [200, true], [200, false]]);
  const view = await w.view(), [change] = view.changes;
  assert.deepEqual([view.referrals[0].status.label, view.cash, view.referrals[0].actions.cashMinor, change.by, change.at, change.text], ["Paid", [], 0, "Jaden Admin", new Date(NOW).toISOString(), "Cash paid: €100 to Rita Referrer for Friend A."]);
  assert.ok((await w.html()).includes("Jaden Admin, <time"));
  assert.equal(change.undo?.action, "undo"); const { useId } = change.undo as { useId: string };
  assert.deepEqual([(await w.act({ action: "undo", useId }, LORE)).changed, (await w.act({ action: "undo", useId })).changed], [true, false]);
  const undone = await w.view(); assert.equal(undone.referrals[0].status.label, "To pay");
  assert.deepEqual(undone.changes.map(item => [item.by, item.text.split(":")[0], !!item.undo]).sort(), [["Jaden Admin", "Cash paid", false], ["Lore Admin", "Undone", false]]);
});

withWorld("AC5: credit is marked used in part, for the credit the page showed, and undone", async w => {
  await w.referrer("rita", "Rita Referrer", "completed"); await w.friend("a", { two: true }); await w.friend("b");
  const use = { action: "credit_used", accountId: "rita", amountMinor: 17_000, creditMinor: 25_000 };
  assert.equal((await w.view()).creditMinor, 25_000); assert.equal((await w.act({ ...use, creditMinor: 20_000 })).status, 409); assert.equal((await w.act(use)).changed, true);
  const view = await w.view(); assert.deepEqual([view.creditMinor, view.changes[0].text, view.referrals.map(row => row.status.label).sort()], [8_000, "Credit used: €170 by Rita Referrer.", ["Used", "€80 still to use"].sort()]);
  assert.equal((await w.act({ action: "undo", useId: (view.changes[0].undo as { useId: string }).useId })).changed, true); assert.equal((await w.view()).creditMinor, 25_000);
});

withWorld("AC6, AC7 and AC8 for cash: a removal needs a reason, leaves the totals and the 5; one after payment stays in the history; the unpaid bonus goes, a paid one stays", async w => {
  await w.referrer("rita", "Rita Referrer"); await five(w, "rita");
  const before = await w.view(); assert.deepEqual([before.period?.paid, before.cash[0].openMinor, before.bonuses.map(line => [line.amountMinor, line.status.label])], [5, 70_000, [[20_000, "To pay"]]]);
  assert.equal((await w.rows({ show: "five" })).length, 5); assert.equal((await w.rows())[0].open, "€700 cash to pay");
  assert.equal((await w.act({ action: "remove", applicationId: "b", reason: " ", ...(await rowOf(w, "b")).actions.remove! })).status, 400);
  await w.act({ action: "cash_paid", applicationId: "a", amountMinor: 10_000, paidTo: ["rita"] });
  assert.equal((await w.act({ action: "remove", applicationId: "a", reason: "Refunded in full", ...(await rowOf(w, "a")).actions.remove! })).changed, true);
  const after = await w.view(), a = after.referrals.find(row => row.applicationId === "a")!;
  assert.deepEqual([after.period?.paid, after.cash[0].openMinor, after.earnedMinor, after.bonuses.length, a.status.label, a.actions.remove, a.actions.cashMinor], [4, 40_000, 50_000, 0, "Removed after payment", null, 0], "the paid €100 stays, nothing is taken off the others, the bonus is gone");
  const removal = after.changes.find(change => change.text.startsWith("Reward removed"))!; assert.deepEqual([removal.by, removal.reason, removal.undo], ["Jaden Admin", "Refunded in full", undefined]);
  await w.act({ action: "remove", applicationId: "b", reason: "Refunded", ...(await rowOf(w, "b")).actions.remove! }); const two = await w.view();
  assert.deepEqual([two.period?.paid, two.cash[0].openMinor, two.referrals.find(row => row.applicationId === "b")!.status.label], [3, 30_000, "Removed"]);
  assert.deepEqual((await w.rows({ show: "removed" })).map(row => row.applicationId), ["b", "a"]);
});

withWorld("AC8: a paid bonus and a used free window are only recorded after a removal; an open free window goes and the amounts return", async w => {
  await w.referrer("rita", "Rita Referrer"); await five(w, "rita"); await w.view();
  assert.equal((await w.act({ action: "cash_paid", applicationId: "a", bonus: true, amountMinor: 20_000, paidTo: ["rita"] })).changed, true);
  await w.act({ action: "remove", applicationId: "e", reason: "Refunded", ...(await rowOf(w, "e")).actions.remove! });
  const paid = await w.view(); assert.deepEqual([paid.bonuses.map(line => line.status.label), paid.period?.paid, paid.changes.some(change => change.text === "Cash paid: €200 to Rita Referrer for the bonus.")], [["Paid"], 4, true]);
});
withWorld("AC8 for a completed player: the free window, its price, its use and undo, and the credit that returns", async w => {
  await w.referrer("rita", "Rita Referrer", "completed"); await five(w, "rita");
  const before = await w.view(); assert.deepEqual([before.creditMinor, before.windows.map(item => [item.status.label, item.priceMinor, item.friends]), before.referrals[0].status.label], [0, [["To use", 0, 5]], "In the free window"]);
  assert.equal((await w.rows())[0].open, "Free window to use");
  assert.equal((await w.act({ action: "window_used", applicationId: "a", priceMinor: 100 })).status, 409); assert.equal((await w.act({ action: "window_used", applicationId: "a", priceMinor: 0 })).changed, true);
  const used = await w.view(); assert.equal(used.changes[0].text, "Free window used by Rita Referrer.");
  await w.act({ action: "undo", useId: (used.changes[0].undo as { useId: string }).useId });
  await w.act({ action: "remove", applicationId: "e", reason: "Refunded", ...(await rowOf(w, "e")).actions.remove! });
  const back = await w.view(); assert.deepEqual([back.windows, back.creditMinor], [[], 40_000], "four friends of €100 again");
});

withWorld("AC10: a paid upgrade is recorded once with its price, adds €50, and is undone; without a known price the admin says it is all of it", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.friend("a"); await w.friend("b"); await w.friend("two", { two: true });
  await w.database.prepare("INSERT INTO membership_upgrade_requests(submission_id, requested_at, requested_by, price_minor, currency) VALUES ('s-a', ?, 'x', 90000, 'EUR')").bind(ago(2)).run();
  const upgradeOf = async (id: string) => (await w.view()).referrals.find(row => row.applicationId === id)!.actions.upgrade;
  assert.deepEqual([await upgradeOf("a"), await upgradeOf("b"), await upgradeOf("two")], [{ submissionId: "s-a", priceMinor: 90_000 }, { submissionId: "s-b", priceMinor: null }, null]);
  const record = { action: "upgrade_paid", applicationId: "a", submissionId: "s-a", amountMinor: 90_000, paidOn: "2026-11-18" };
  assert.deepEqual([(await w.act({ ...record, amountMinor: 100 })).status, (await w.act({ ...record, applicationId: "b", submissionId: "s-b" })).status, (await w.act(record)).changed, (await w.act(record)).changed], [400, 400, true, false]);
  const view = await w.view(), a = view.referrals.find(row => row.applicationId === "a")!;
  assert.deepEqual([a.amountMinor, a.window, a.actions.cashMinor, a.actions.upgrade, view.changes[0].text], [15_000, "One Window, upgraded", 15_000, null, "Paid upgrade: Friend A paid €900 on 18/11/2026."]);
  assert.equal((await w.act({ action: "upgrade_undone", paymentId: (view.changes[0].undo as { paymentId: string }).paymentId })).changed, true); assert.equal((await w.view()).referrals.find(row => row.applicationId === "a")!.amountMinor, 10_000);
});

withWorld("to confirm: a reward found by a shared family contact says why, and counts once an admin confirms it", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.apply("own", { contactId: "c-family" }); await w.register("brother", { contactId: "c-family" });
  const [row] = await w.rows({ show: "all" }); assert.deepEqual([row.status.label, (await w.rows({ show: "to_confirm" })).length], ["To confirm", 1]); assert.match(row.note!, /only share a GHL contact/);
  assert.equal((await w.view()).cash.length, 0); assert.ok((await w.html()).includes(">Confirm<"));
  assert.equal((await w.act({ action: "confirm", applicationId: "own", submissionId: "s-brother" })).changed, true);
  const view = await w.view(); assert.deepEqual([view.cash[0].openMinor, view.changes[0].by, view.changes[0].text, view.referrals[0].actions.confirm], [10_000, "Jaden Admin", "Reward confirmed. Applied: own@example.test, Paid: Friend BROTHER (brother@example.test).", null]);
});

withWorld("AC11: no action writes a payment, an invoice, a task or a message", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.friend("a"); await w.view();
  const tables = ["plan_payments", "payment_tasks", "messages", "notifications"], count = () => Promise.all(tables.map(table => w.database.prepare(`SELECT count(*) AS n FROM ${table}`).first<number>("n"))), before = await count();
  await w.act({ action: "upgrade_paid", applicationId: "a", submissionId: "s-a", amountMinor: 90_000, paidOn: "2026-11-18", isFullAmount: true }); await w.act({ action: "cash_paid", applicationId: "a", amountMinor: 15_000, paidTo: ["rita"] }); await w.act({ action: "remove", applicationId: "a", reason: "Refunded", ...(await rowOf(w, "a")).actions.remove! });
  assert.equal((await w.view()).changes.length, 3); assert.deepEqual(await count(), before);
});

withWorld("Referred by: on a shared contact the player's own email decides, so a sibling never shows the other's referrer; a match by the contact alone says so", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.referrer("otto", "Otto Other");
  const contact = (id: string, email: string) => w.database.prepare("INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, contact_json, contact_copied_at, added_by, created_at, updated_at) VALUES (?1, 'F', 'F', ?2, 'active', '{}', ?3, 'test', ?3, ?3)").bind(id, email, OLD).run();
  const who = async (id: string) => { const found = await adminReferral(w.database, id); return found && [found.referrerAccountId, found.emailMatches]; };
  await contact("c-fam", "sib1@example.test"); await w.apply("x1", { by: "otto", email: "sib2@example.test", contactId: "c-fam" }); await w.apply("x2", { by: "rita", email: "sib1@example.test", contactId: "c-else" });
  assert.deepEqual(await who("c-fam"), ["rita", true], "the own email on another contact comes before the shared contact");
  await w.database.prepare("DELETE FROM referral_applications WHERE id = 'x2'").run();
  assert.deepEqual(await who("c-fam"), ["otto", false], "nobody has the other email: shown, and marked");
  await w.register("sib2", { email: "sib2@example.test", contactId: "c-fam" });
  assert.equal(await who("c-fam"), null, "the application is the registered sibling's");
  await contact("c-lost", "late@example.test"); await w.apply("y1", { by: "rita", email: "first@example.test", contactId: "c-lost" }); await w.apply("y2", { by: "otto", email: "late@example.test", contactId: "c-lost", rejected: "earlier_link" });
  assert.equal(await who("c-lost"), null, "the own application was not attributed");
  const html = renderToStaticMarkup(createElement(ReferredByCard, { referral: { referrerAccountId: "rita", referrer: "Rita Referrer", referrerContactId: "c-rita", appliedAt: OLD, emailMatches: false }, zone: ZONE }));
  assert.ok(html.includes(`href="${referrerHref("rita")}"`) && html.includes("shared GHL contact only"));
});

/* ---------- The risk review of #809 ---------- */

const voided = (w: World, id: string) => w.database.prepare("UPDATE plan_payments SET rejected_at = ?, voided_at = ? WHERE submission_id = ?").bind(ago(0), ago(0), `s-${id}`).run();
const ids = async (w: World, query: Partial<ReferralQuery>) => { const list = await w.list(query); assert.equal(list.total, list.rows.length, "the count and the rows agree"); return list.rows.map(row => row.applicationId); };

withWorld("review 1: on a shared contact the page names who applied and who paid, in the row, the note, the actions and the history", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.apply("own", { contactId: "c-family" }); await w.register("brother", { contactId: "c-family" });
  const both = "Applied: own@example.test, Paid: Friend BROTHER (brother@example.test)", [listed] = await w.rows(), row = await rowOf(w, "own");
  for (const shown of [listed, row]) { assert.deepEqual([shown.friend.name, shown.paidBy?.name, shown.pair], ["own@example.test", "Friend BROTHER", both]); assert.ok(shown.note!.startsWith(`${both}. `)); }
  const html = await w.html(); assert.ok(html.includes("Paid by Friend BROTHER") && html.includes(both));
  assert.deepEqual([(await ids(w, { q: "own@" })), await ids(w, { q: "brother" })], [["own"], ["own"]], "found by either person");
  await w.act({ action: "confirm", applicationId: "own", submissionId: "s-brother" }); await w.act({ action: "upgrade_paid", applicationId: "own", submissionId: "s-brother", amountMinor: 90_000, paidOn: "2026-11-18", isFullAmount: true });
  await w.act({ action: "cash_paid", applicationId: "own", amountMinor: 15_000, paidTo: ["rita"] }); await w.act({ action: "remove", applicationId: "own", reason: "Refunded", ...(await rowOf(w, "own")).actions.remove! });
  assert.deepEqual((await w.view()).changes.map(change => change.text).sort(), [`Cash paid: €150 to Rita Referrer. ${both}.`, "Paid upgrade: Friend BROTHER paid €900 on 18/11/2026.", `Reward confirmed. ${both}.`, `Reward removed. ${both}.`]);
  await w.friend("same"); assert.equal((await rowOf(w, "same")).pair, undefined, "one person: one name");
});
withWorld("review 1: once the applicant registers too, they are named by their own registration, and the window shown is the payer's", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.apply("own", { contactId: "c-family" }); await w.register("brother", { contactId: "c-family", two: true }); await w.register("own", { contactId: "c-family", pay: null, name: "Ann Own" });
  const row = await rowOf(w, "own"); assert.deepEqual([row.pair, row.window], ["Applied: Ann Own (own@example.test), Paid: Friend BROTHER (brother@example.test)", "Two Window"]);
});
withWorld("review 1: a confirmation is for the payer that was shown, and is refused when the reward was removed or moved to another plan meanwhile", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.apply("own", { contactId: "c-family" }); await w.register("brother", { contactId: "c-family" }); await w.view();
  assert.equal((await w.act({ action: "confirm", applicationId: "own", submissionId: "s-other" })).status, 409);
  await w.act({ action: "confirm", applicationId: "own", submissionId: "s-brother" });
  await voided(w, "brother"); await w.register("own", { contactId: "c-family", name: "Ann Own" }); const view = await w.view();
  assert.deepEqual([view.referrals[0].friend.name, view.referrals[0].pair], ["Ann Own", undefined]);
  assert.equal(view.changes[0].text, "Reward confirmed. Applied: Ann Own (own@example.test), Paid: Friend BROTHER (brother@example.test).", "the history keeps who was confirmed then");
});

withWorld("review 2: undo of an upgrade names its record: an older one is refused and the corrected one stays", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.friend("a"); await w.view();
  const record = (amountMinor: number) => w.act({ action: "upgrade_paid", applicationId: "a", submissionId: "s-a", amountMinor, paidOn: "2026-11-18", isFullAmount: true }), undoOf = async () => (await w.view()).changes.find(change => change.undo)!.undo as { action: string; paymentId: string };
  await record(90_000); const old = await undoOf(); assert.deepEqual(Object.keys(old).sort(), ["action", "paymentId", "what"]);
  const undo = (paymentId: string) => w.act({ action: "upgrade_undone", paymentId }, LORE);
  assert.equal((await undo(old.paymentId)).changed, true); await record(95_000);
  const late = await undo(old.paymentId); assert.equal(late.status, 409); assert.match(late.error!, /changed since you opened/);
  assert.deepEqual([(await rowOf(w, "a")).amountMinor, await w.database.prepare("SELECT amount_minor FROM membership_upgrade_payments WHERE undone_at IS NULL").first("amount_minor")], [15_000, 95_000]);
  assert.equal((await undo((await undoOf()).paymentId)).changed, true); assert.equal((await undo("nobody")).status, 404);
});

withWorld("review 3: a paid upgrade is recorded only while the application has its reward on that plan, checked in the write itself", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.friend("a"); await w.friend("b"); await w.register("stranger"); await w.view();
  const body = (id: string, submissionId = `s-${id}`) => ({ action: "upgrade_paid", applicationId: id, submissionId, amountMinor: 90_000, paidOn: "2026-11-18", isFullAmount: true });
  assert.equal((await w.act({ ...body("a"), applicationId: undefined })).status, 400);
  assert.deepEqual([(await w.act(body("a", "s-stranger"))).status, (await w.act(body("a", "s-b"))).status, (await w.act(body("stranger"))).status], [409, 409, 409], "no referral, or another friend's plan");
  await w.database.prepare("INSERT INTO membership_upgrade_requests(submission_id, requested_at, requested_by, price_minor, currency) VALUES ('s-a', ?, 'x', 90000, 'EUR')").bind(ago(2)).run();
  // Another admin removes the reward after every check has passed, just before the write.
  let writing = false, raced = false;
  const racing = { prepare: (sql: string) => { writing ||= sql.startsWith("INSERT INTO plan_events"); return w.database.prepare(sql); }, batch: async (statements: D1PreparedStatement[]) => {
    if (writing && !raced) { raced = true; await w.database.prepare("UPDATE referral_rewards SET removed_at = 't', removed_by = 'lore', removed_reason = 'x' WHERE application_id = 'a'").run(); }
    return w.database.batch(statements);
  } } as unknown as D1Database;
  const answer = await w.act(body("a"), ADMIN, ORIGIN, racing);
  assert.equal(raced, true); assert.equal(answer.status, 409); assert.equal(await w.database.prepare("SELECT count(*) AS n FROM membership_upgrade_payments").first("n"), 0);
  assert.equal(await w.database.prepare("SELECT handled_at FROM membership_upgrade_requests").first("handled_at"), null, "the player's request stays open");
});

withWorld("review 4: the filters agree with the ledger: a voided payment leaves, a payment whose reward was not written comes in", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.referrer("cody", "Cody Completed", "completed"); await w.referrer("paul", "Paul Paused", "paused");
  await w.friend("cash"); await w.friend("credit", { by: "cody" }); await w.friend("held", { by: "paul" }); await w.apply("own", { contactId: "c-family" }); await w.register("brother", { contactId: "c-family" });
  const shows = async () => Object.fromEntries(await Promise.all((["unpaid", "cash_open", "credit", "held", "to_confirm"] as const).map(async show => [show, await ids(w, { show })])));
  const paid = { unpaid: [], cash_open: ["cash"], credit: ["credit"], held: ["held"], to_confirm: ["own"] };
  assert.equal(await w.database.prepare("SELECT count(*) AS n FROM referral_rewards").first("n"), 0, "no reward is written yet"); assert.deepEqual(await shows(), paid);
  for (const id of ["cash", "credit", "held", "brother"]) await voided(w, id);
  assert.deepEqual(await shows(), { unpaid: [], cash_open: [], credit: [], held: [], to_confirm: [] });
  assert.deepEqual([(await rowOf(w, "own")).status.label, (await rowOf(w, "own")).actions.confirm], ["No longer paid in full", null]);
  await w.database.prepare("UPDATE plan_payments SET rejected_at = NULL, voided_at = NULL").run(); assert.deepEqual(await shows(), paid);
  await w.database.prepare("UPDATE player_contacts SET status = 'active' WHERE contact_id = 'c-paul'").run(); assert.deepEqual([await ids(w, { show: "held" }), (await ids(w, { show: "cash_open" })).sort()], [[], ["cash", "held"]], "a held reward that became cash");
});
withWorld("review 4: a referrer whose only open cash is the €200 bonus is in the cash filter, and the row says so", async w => {
  await w.referrer("rita", "Rita Referrer"); await five(w, "rita"); await w.view();
  for (const id of ["a", "b", "c", "d", "e"]) await w.act({ action: "cash_paid", applicationId: id, amountMinor: 10_000, paidTo: ["rita"] });
  const [row, ...others] = await w.rows({ show: "cash_open" }); assert.equal(others.length, 0);
  assert.deepEqual([row.applicationId, row.open], ["a", "€200 cash to pay"]); assert.match(row.note!, /€200 bonus for 5 friends is not paid yet/);
  await w.act({ action: "cash_paid", applicationId: "a", bonus: true, amountMinor: 20_000, paidTo: ["rita"] }); assert.deepEqual(await ids(w, { show: "cash_open" }), []);
  assert.equal((await ids(w, { show: "five" })).length, 5); await voided(w, "c"); assert.deepEqual(await ids(w, { show: "five" }), [], "4 are left");
});
withWorld("review 4: a filter reads a fixed number of referrers, pages through what it found and says when there are more; a search narrows it", async w => {
  for (let index = 0; index < 4; index++) { await w.referrer(`r${index}`, `Ref ${index}`); await w.friend(`x${index}`, { by: `r${index}`, applied: ago(20 - index) }); await w.friend(`y${index}`, { by: `r${index}`, applied: ago(30 - index) }); }
  const read = (query: Partial<ReferralQuery>, limit: number) => listReferrals(w.database, { ...ALL, show: "cash_open", ...query }, NOW, limit);
  const cut = await read({}, 3); assert.deepEqual([cut.total, cut.rows.map(row => row.applicationId), cut.limited], [6, ["x3", "x2", "x1", "y3", "y2", "y1"], { read: 3, of: 4 }]);
  const paged = await read({ size: 10, page: 7 }, 9); assert.deepEqual([paged.total, paged.page, paged.limited], [8, 1, undefined]);
  assert.deepEqual([(await read({ q: "ref 0" }, 3)).total, (await read({ q: "ref 0" }, 3)).limited], [2, undefined]);
  const html = renderToStaticMarkup(createElement(ReferralsPageAlone, { list: cut, query: ALL })); assert.ok(html.includes("3 of 4 referrers"));
});

withWorld("review 5: the history names the parent who was paid then, also after another guardian is linked; without an account it says parent or guardian", async w => {
  await w.referrer("rita", "Kim Kid", "active", "2010-05-05"); await w.friend("a"); await w.friend("b"); await w.view();
  const parent = (id: string, name: string) => w.database.prepare("INSERT INTO account(id, name, email, role, status, emailVerified) VALUES (?, ?, ?, 'parent', 'active', 1)").bind(id, name, `${id}@example.test`).run(), link = (id: string) => w.database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES (?, 'rita')").bind(id).run();
  const pay = async (id: string) => { const { cashTo, cashMinor } = (await rowOf(w, id)).actions; return { action: "cash_paid", applicationId: id, amountMinor: cashMinor, paidTo: cashTo }; };
  assert.equal((await w.act(await pay("b"))).changed, true);
  await parent("mum", "Mia Mum"); await parent("dad", "Dan Dad"); await link("mum"); const seen = await pay("a"); assert.deepEqual(seen.paidTo, ["mum"]);
  assert.equal((await w.act(seen)).changed, true);
  await w.database.prepare("DELETE FROM parent_links").run(); await link("dad");
  assert.deepEqual((await w.view()).changes.map(change => change.text).sort(), ["Cash paid: €100 to Mia Mum (parent) for Friend A.", "Cash paid: €100 to the parent or guardian of Kim Kid, who had no portal account, for Friend B."]);
  assert.deepEqual(JSON.parse((await w.database.prepare("SELECT metadata_json FROM audit_events WHERE metadata_json LIKE '%\"a\"%'").first<string>("metadata_json"))!).parents, ["mum"], "ids only");
  await w.friend("c"); await w.view(); assert.equal((await w.act({ action: "cash_paid", applicationId: "c", amountMinor: 10_000, paidTo: ["mum"] })).status, 409, "the dialog named another parent");
});

withWorld("review 6: the removal says what goes and what stays, and is refused when that changed", async w => {
  await w.referrer("rita", "Rita Referrer", "completed"); await w.friend("a", { two: true }); await w.view();
  await w.act({ action: "credit_used", accountId: "rita", amountMinor: 2_000, creditMinor: 15_000 });
  const { removal, submissionId } = (await rowOf(w, "a")).actions.remove!; assert.deepEqual(removal, { goes: ["€130 of open credit for this friend"], comes: [], stays: ["€20 of credit that was already used"] });
  await w.act({ action: "credit_used", accountId: "rita", amountMinor: 1_000, creditMinor: 13_000 });
  const late = await w.act({ action: "remove", applicationId: "a", reason: "Refunded", submissionId, removal }); assert.equal(late.status, 409); assert.equal((await rowOf(w, "a")).status.label, "€120 still to use");
  assert.equal((await w.act({ action: "remove", applicationId: "a", reason: "Refunded", ...(await rowOf(w, "a")).actions.remove! })).changed, true);
  assert.equal((await rowOf(w, "a")).actions.remove, null);
});
withWorld("review 6: with exactly 5 cash friends the unpaid bonus goes too; a paid bonus stays; with 6 friends the bonus stays open", async w => {
  await w.referrer("rita", "Rita Referrer"); await five(w, "rita"); const removal = async () => (await rowOf(w, "b")).actions.remove?.removal;
  const own = "€100 of cash to pay for this friend", bonus = "bonus of €200 for 5 friends (cash for the player)";
  assert.deepEqual(await removal(), { goes: [own, `The open ${bonus}`], comes: [], stays: [] });
  await w.friend("f", { applied: ago(3), pay: ago(1) }); assert.deepEqual(await removal(), { goes: [own], comes: [], stays: [`The open ${bonus}: 5 other friends count`] });
  await w.act({ action: "cash_paid", applicationId: "b", amountMinor: 10_000, paidTo: ["rita"] }); await w.act({ action: "cash_paid", applicationId: "a", bonus: true, amountMinor: 20_000, paidTo: ["rita"] });
  assert.deepEqual(await removal(), { goes: [], comes: [], stays: ["€100 of cash that was already paid", "The bonus of €200 that was already paid"] });
});
withWorld("review 6: for a completed player the open free window goes and the other friends' credit comes back; a used window stays", async w => {
  await w.referrer("rita", "Rita Referrer", "completed"); await five(w, "rita"); const removal = async () => (await rowOf(w, "b")).actions.remove?.removal;
  assert.deepEqual(await removal(), { goes: ["The open free window for 5 friends"], comes: ["€400 of credit for the other friends"], stays: [] });
  await w.act({ action: "window_used", applicationId: "a", priceMinor: 0 }); assert.deepEqual(await removal(), { goes: [], comes: [], stays: ["The free window that was already used"] });
});

withWorld("review 7: a player whose contact has an old email keeps the card through the linked account; a sibling on a shared contact still never shows the other's referrer", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.referrer("otto", "Otto Other"); await w.referrer("pia", "Pia Player");
  await w.database.prepare("UPDATE player_contacts SET email = 'old@example.test' WHERE contact_id = 'c-pia'").run();
  await w.friend("pia", { by: "rita" }); await w.database.prepare("UPDATE onboarding_submissions SET player_account_id = 'pia' WHERE id = 's-pia'").run();
  const who = async () => { const found = await adminReferral(w.database, "c-pia"); return found && [found.referrerAccountId, found.emailMatches]; };
  assert.deepEqual(await who(), ["rita", true]);
  await w.register("old", { email: "old@example.test", contactId: "c-pia" }); assert.equal(await who(), null, "the contact's email is a sibling's: the linked account is not this player");
  await w.apply("old", { by: "otto", email: "old@example.test", contactId: "c-elsewhere" }); assert.deepEqual(await who(), ["otto", true]);
});

/* ---------- The second risk review of #809 ---------- */

/** What the page sends for each button, from the view it shows now. */
const cashOf = async (w: World, id: string, by = "rita") => { const { cashMinor, cashTo } = (await w.view(by)).referrals.find(row => row.applicationId === id)!.actions; return { action: "cash_paid", applicationId: id, amountMinor: cashMinor, paidTo: cashTo }; };

withWorld("second review 1: a search never hides a payment whose reward was not written yet; who the search names is read first", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.referrer("otto", "Otto Other"); await w.apply("own", { contactId: "c-family" }); await w.register("brother", { contactId: "c-family" });
  const missing = () => w.database.prepare("DELETE FROM referral_rewards").run();
  assert.deepEqual(await ids(w, { show: "to_confirm", q: "brother@example.test" }), ["own"], "found by the payer at the first search");
  await missing(); assert.deepEqual([await ids(w, { show: "all", q: "brother@" }), await ids(w, { show: "unpaid", q: "own@" })], [["own"], []]);
  await missing(); await w.friend("new", { by: "otto", applied: ago(3), pay: ago(1) });
  const cut = await listReferrals(w.database, { ...ALL, show: "to_confirm", q: "own@" }, NOW, 1);
  assert.deepEqual([cut.rows.map(row => (row as ReferralRow).applicationId), cut.limited], [["own"], { read: 1, of: 2 }], "a newer payment of another referrer does not push the searched one out");
  assert.deepEqual(await ids(w, { show: "cash_open", q: "own@" }), [], "the rows still follow the search");
});

withWorld("second review 2: cash to a parent says only what is known: one name, one of two, or a parent who had no portal account then", async w => {
  await w.referrer("rita", "Kim Kid", "active", "2010-05-05"); for (const id of ["a", "b", "c"]) await w.friend(id); await w.view();
  const parent = (id: string, name: string) => w.database.batch([w.database.prepare("INSERT INTO account(id, name, email, role, status, emailVerified) VALUES (?, ?, ?, 'parent', 'active', 1)").bind(id, name, `${id}@example.test`), w.database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES (?, 'rita')").bind(id)]);
  await w.act(await cashOf(w, "a")); await parent("dad", "Dan Dad"); await w.act(await cashOf(w, "b")); await parent("mum", "Mia Mum");
  const view = await w.view(), either = "a parent (Dan Dad or Mia Mum)"; assert.deepEqual([view.cash[0].name, view.referrals.find(row => row.applicationId === "c")!.payee], [either, either], "the dialog and its answer name the payee");
  const html = await w.html(); assert.ok(html.includes(`is for ${either}.`) && !html.includes("Mia Mum (parent)"));
  assert.equal((await w.act(await cashOf(w, "c"))).changed, true);
  assert.deepEqual((await w.view()).changes.map(change => change.text).sort(), [`Cash paid: €100 to Dan Dad (parent) for Friend B.`, `Cash paid: €100 to ${either} for Friend C.`, "Cash paid: €100 to the parent or guardian of Kim Kid, who had no portal account, for Friend A."]);
  const kept = JSON.stringify((await w.database.prepare("SELECT metadata_json FROM audit_events").all()).results); assert.ok(kept.includes("mum") && !/Mia|Dan /.test(kept), "ids only");
  await w.database.batch([w.database.prepare("DELETE FROM parent_links WHERE parent_account_id = 'mum'"), w.database.prepare("DELETE FROM account WHERE id = 'mum'")]);
  assert.ok((await w.view()).changes.some(change => change.text === "Cash paid: €100 to a parent (Dan Dad or Deleted account) for Friend C."), "still one of two");
});

withWorld("second review 3: a removal says when the free window that stays costs more and ends later, and is refused when that changed", async w => {
  await w.referrer("rita", "Rita Referrer", "completed"); await five(w, "rita"); await w.friend("f", { applied: ago(3), pay: ago(1) });
  assert.equal((await w.act({ action: "credit_used", accountId: "rita", amountMinor: 10_000, creditMinor: 10_000 })).changed, true);
  const removeOf = async (id: string) => ({ action: "remove", applicationId: id, reason: "Refunded", ...(await rowOf(w, id)).actions.remove! }), body = await removeOf("b");
  const stays = ["The open free window: 5 other friends count"], ends = (paid: string) => new Date(Date.parse(paid) + 365 * DAY).toISOString();
  assert.deepEqual(body.removal, { goes: [], comes: [], stays, window: { before: { priceMinor: 0, friends: 5, expiresAt: ends(ago(5)) }, after: { priceMinor: 10_000, friends: 5, expiresAt: ends(ago(1)) } } });
  assert.deepEqual(windowChanges(body.removal.window, ZONE), ["The player pays €100 for the free window, not €0", "The free window ends on 17/11/2027, not 13/11/2027"]);
  assert.deepEqual((await removeOf("f")).removal, { goes: [], comes: [], stays: ["€100 of credit that was already used", ...stays] }, "the sixth friend changes nothing of the window");
  await w.database.prepare("INSERT INTO player_next_window(account_id, placed, price_minor, updated_at, updated_by) VALUES ('rita', 'placed', 5000, 't', 'x')").run();
  assert.equal((await w.act(body)).status, 409, "the window costs €50 now"); assert.equal((await removeOf("b")).removal.window!.after.priceMinor, 5_000);
  assert.equal((await w.act(await removeOf("b"))).changed, true); assert.equal((await w.view()).windows[0].priceMinor, 5_000, "as the dialog said");
});

withWorld("second review 4: a removal is for the plan that was shown: refused when the reward moved to another payer, also when it moves during the request", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.apply("own", { contactId: "c-family" }); await w.register("brother", { contactId: "c-family" });
  const old = { action: "remove", applicationId: "own", reason: "Not this friend", ...(await rowOf(w, "own")).actions.remove! }; assert.equal(old.submissionId, "s-brother");
  await voided(w, "brother"); await w.register("sister", { contactId: "c-family" });
  const planOf = () => w.database.prepare("SELECT submission_id FROM referral_rewards").first("submission_id"); assert.equal(await planOf(), "s-brother", "nobody read the ledger yet");
  assert.equal((await w.act(old)).status, 409, "it moves while the request reads the ledger"); assert.equal(await planOf(), "s-sister");
  const now = (await rowOf(w, "own")).actions.remove!; assert.deepEqual(now, { submissionId: "s-sister", removal: old.removal }, "the same words, another payer");
  assert.equal((await w.act(old)).status, 409); assert.equal(await w.database.prepare("SELECT count(*) AS n FROM referral_rewards WHERE removed_at IS NOT NULL").first("n"), 0);
  assert.equal((await w.act({ ...old, ...now })).changed, true);
  assert.deepEqual(JSON.parse((await w.database.prepare("SELECT metadata_json FROM audit_events WHERE action = 'referral.removed'").first<string>("metadata_json"))!), { applicationId: "own", submissionId: "s-sister" });
});

withWorld("second review 5: a player linked only through the registration keeps Referred by when the contact has an old email; not with a second player on the contact", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.referrer("otto", "Otto Other"); await w.friend("pia", { by: "rita" });
  const run = (sql: string) => w.database.prepare(sql).run(), who = async () => { const found = await adminReferral(w.database, "c-pia"); return found && [found.referrerAccountId, found.emailMatches]; };
  await w.database.batch([w.database.prepare("INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, contact_json, contact_copied_at, added_by, created_at, updated_at) VALUES ('c-pia', 'Pia', 'P', 'old@example.test', 'active', '{}', ?1, 'test', ?1, ?1)").bind(OLD),
    w.database.prepare("INSERT INTO account(id, name, email, role, status, emailVerified) VALUES ('pia', 'Pia Player', 'pia@example.test', 'player', 'active', 1)")]);
  await run("UPDATE onboarding_submissions SET player_account_id = 'pia' WHERE id = 's-pia'"); assert.deepEqual(await who(), ["rita", true]);
  await w.register("again", { email: "pia@example.test", contactId: "c-pia" }); assert.deepEqual(await who(), ["rita", true], "her own second registration, not linked yet");
  await w.register("sib", { email: "sib@example.test", contactId: "c-pia" }); assert.equal(await who(), null, "two players on the contact");
  await run("UPDATE onboarding_submissions SET ghl_contact_id = 'c-sib' WHERE id = 's-sib'"); assert.deepEqual(await who(), ["rita", true]);
  await w.apply("old", { by: "", email: "old@example.test", contactId: "c-pia", rejected: "unknown_code" }); assert.equal(await who(), null, "the contact's email is somebody else's");
});

withWorld("second review: a confirmation, a removal and a cash payment without what the page showed are refused", async w => {
  await w.referrer("rita", "Rita Referrer"); await w.friend("a"); const { submissionId, removal } = (await rowOf(w, "a")).actions.remove!, remove = { action: "remove", applicationId: "a", reason: "x" };
  for (const body of [{ action: "confirm", applicationId: "a" }, { ...remove, removal }, { ...remove, submissionId }, { ...(await cashOf(w, "a")), paidTo: undefined }]) assert.equal((await w.act(body)).status, 400, JSON.stringify(body));
  assert.equal(await w.database.prepare("SELECT count(*) AS n FROM audit_events").first("n"), 0);
});

test("the address holds the list's state; anything unknown is the default", () => {
  const read = (text: string) => readReferralQuery(new URLSearchParams(text));
  assert.deepEqual(read("show=x&tab=y&page=-1&size=9999"), ALL);
  for (const query of [ALL, { ...ALL, show: "held", q: "ann b", page: 3, size: 10 }, { ...ALL, tab: "not_counted", page: 2 }] as ReferralQuery[]) assert.deepEqual(read(referralsHref(query).split("?")[1] ?? ""), query);
  assert.equal(read(`q=${"x".repeat(500)}`).q.length, SEARCH_CAP, "the shared cap of the staff lists");
  assert.equal(referralStatus({ lines: [], removed: false, duplicate: false }).label, "Applied, not paid yet");
});
