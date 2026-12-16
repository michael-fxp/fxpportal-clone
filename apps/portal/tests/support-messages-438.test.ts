import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { MessageThread, ThreadList } from "@fxp/design-system";
import type { Delivery } from "@fxp/portal-chat/protocol";
import { PLAYER_TEAM_HREF, staffChatItems } from "../src/lib/messages";
import { directConversation } from "../src/lib/inbox-rows";
import { conversationListItem } from "../src/components/staff-inbox";
import { SupportThreadGate } from "../src/components/support-thread-gate";
import { threadHeldBy } from "../src/server/app-gate";
import type { AppGate } from "../src/server/app-gate";
import { playerGroupRoute, socketRoute } from "../src/server/group-messages";
import { inbox, markPlayerRead, playerMessages, playerMessagesRoute, playerReadRoute, sendPlayerMessage, sendStaffMessage, staffThread, staffThreadRoute } from "../src/server/messages";
import { playerRedirect } from "../src/server/payment-flow";
import { SEED_STATES, seedPlayerSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { NUDGE_SUBJECT, runSupportNudges, supportMessagingEnabled, supportNudgeMail } from "../src/server/support-messaging";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

Object.assign(globalThis, { React });

/*
 * Issue #438 (epic #606): support through the player's Portal Messages thread. A player the payment gate holds reaches their own team thread (list, send, mark read, socket), still
 * cannot reach another player's thread or a group, and the team sees where the message came from, who is still paying and gets one email when nobody answers.
 */
const ORIGIN = "http://localhost:3000", T0 = Date.parse("2026-12-16T10:00:00Z"), MIN = 60_000;
const request = (path: string, method = "GET", body?: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const user = (id: string, role: string, name = `${id} name`) => ({ id, role, status: "active", mustChangePassword: false, name });
const ADMIN = user("admin-1", "admin", "Ada Admin"), GATED = user("seed-pay-awaiting_payment", "player", "Pay awaiting payment"), RELEASED = user("seed-pay-expired", "player", "Pay expired");
const PAID = user("seed-pay-funds_received", "player", "Pay funds received");
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));

async function world() {
  const opened = await openPortalDb(), { database } = opened;
  await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,is_player_approver,password_reset_required) VALUES ('admin-1','Ada Admin','ada@example.test',1,'admin','active',0,0,0)").run();
  for (const state of SEED_STATES) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: "2026-12-10T00:00:00.000Z", offerExpiresOn: "2026-12-20" }));
  const setting = (value: string | null) => value === null ? database.prepare("DELETE FROM portal_settings WHERE key = 'support_messaging'").run()
    : database.prepare("INSERT INTO portal_settings(key,value,updated_at,updated_by) VALUES ('support_messaging',?,'2026-12-16T00:00:00Z','test') ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(value).run();
  return { ...opened, database, setting };
}

test("the setting is off by default and on only for \"on\" in portal_settings, never failing the page", async () => {
  const { proxy, database, setting } = await world();
  try {
    assert.equal(await supportMessagingEnabled(database), false);
    await setting("on");
    assert.equal(await supportMessagingEnabled(database), true);
    await setting("off");
    assert.equal(await supportMessagingEnabled(database), false);
    assert.equal(await supportMessagingEnabled({ prepare: () => { throw new Error("down"); } } as unknown as D1Database), false, "a failed read counts as off");
  } finally { await proxy.dispose(); }
});

test("a player the payment gate holds can list, send and mark read in their own team thread, and the team gets the thread; the gate still holds everything else", async () => {
  const { proxy, database } = await world();
  try {
    for (const gated of [GATED, RELEASED]) assert.equal(await playerRedirect(database, gated as never), "/player/payment", `${gated.id} is held by the payment gate`);
    const published: Delivery[][] = [], deps = { database, now: () => T0, publish: async (deliveries: Delivery[]) => { published.push(deliveries); }, groups: true };
    const sent = await playerMessagesRoute(request("/api/player/messages", "POST", { body: "I can't pay by transfer", context: "payment-trouble" }), deps, GATED);
    assert.equal(sent.status, 200);
    const listed = await (await playerMessagesRoute(request("/api/player/messages"), deps, GATED)).json() as { messages: Record<string, unknown>[]; announcements: unknown[] };
    assert.deepEqual(listed.messages.map(message => message.body), ["I can't pay by transfer"]);
    assert.ok(listed.messages.every(message => !("context" in message)), "the player's own view carries no screen key");
    await sendStaffMessage({ database, now: () => T0 + MIN }, ADMIN, GATED.id, { body: "Hi, here is how" });
    assert.equal((await playerMessages(database, GATED.id)).unread, 1);
    assert.equal((await playerReadRoute(request("/api/player/messages/read", "POST", {}), { database, now: () => T0 + 2 * MIN }, GATED)).status, 200);
    assert.equal((await playerMessages(database, GATED.id)).unread, 0, "marked read");
    // Live: the team's copy of the message names the screen, the player's does not.
    const live = published.flat().find(delivery => delivery.conversation === `dm:${GATED.id}`)!.events;
    assert.equal((live.find(envelope => envelope.to === "staff")!.event as { context?: string }).context, "payment-trouble");
    assert.equal("context" in live.find(envelope => envelope.to === "player")!.event, false);
    // The socket ticket: their own thread, nobody else's, no group.
    const socket = { database, enabled: true, signingKey: "k".repeat(32), now: () => T0 };
    assert.equal((await socketRoute(request(`/api/chat/socket?c=dm:${GATED.id}`), socket, GATED)).status, 200);
    assert.equal((await socketRoute(request(`/api/chat/socket?c=dm:${PAID.id}`), socket, GATED)).status, 404, "another player's thread");
    assert.equal((await socketRoute(request("/api/chat/socket?c=group:g-1"), socket, GATED)).status, 404, "a group they are not in");
    assert.equal((await playerGroupRoute(request("/api/player/messages/groups/g-1"), socket, GATED, "g-1")).status, 404, "a group they are not in");
    // Another player's thread by the team's route: refused for a player, as before.
    assert.equal((await staffThreadRoute(request(`/api/messages/${PAID.id}`), { database }, GATED, PAID.id)).status, 403);
    assert.equal((await staffThreadRoute(request(`/api/messages/${PAID.id}`, "POST", { body: "x" }), { database }, GATED, PAID.id)).status, 403);
  } finally { await proxy.dispose(); }
});

test("the page gate: the team thread shows with the setting on, every other held page stays held", () => {
  const player = user("p-1", "player") as never, held = (patch: Partial<Extract<AppGate, { kind: "open" }>>): AppGate => ({ kind: "open", user: player, deps: null, screen: null, home: null, invoice: false, locked: false, messaging: false, ...patch });
  assert.equal(threadHeldBy({ kind: "redirect", to: "/login" }), true, "signed out");
  assert.equal(threadHeldBy(held({})), false, "no gate");
  assert.equal(threadHeldBy(held({ locked: true, invoice: true })), true, "the invoice gate, setting off");
  assert.equal(threadHeldBy(held({ locked: true, messaging: false })), true, "the payment gate, setting off: as before");
  assert.equal(threadHeldBy(held({ locked: true, messaging: true })), false, "the payment gate, setting on");
  // The layout picks the page by its path; with no path it keeps the gate.
  const router = { push() {}, replace() {}, back() {}, forward() {}, refresh() {}, prefetch() {} };
  const html = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router as never }, createElement(SupportThreadGate, { gate: createElement("p", null, "THE GATE"), children: createElement("p", null, "THE THREAD") })));
  assert.match(html, /THE GATE/); assert.doesNotMatch(html, /THE THREAD/);
  assert.equal(PLAYER_TEAM_HREF, "/player/messages/team");
});

test("the team sees which screen a message came from; an unknown screen is dropped and a team message has none", async () => {
  const { proxy, database, setting } = await world();
  try {
    await setting("on");
    await sendPlayerMessage({ database, now: () => T0 }, GATED, { body: "Trouble paying", context: "payment-trouble" });
    await sendPlayerMessage({ database, now: () => T0 + MIN }, GATED, { body: "Follow up" });
    await sendPlayerMessage({ database, now: () => T0 + 2 * MIN }, GATED, { body: "Odd", context: "<script>" });
    await sendStaffMessage({ database, now: () => T0 + 3 * MIN }, ADMIN, GATED.id, { body: "On it", context: "released" });
    const thread = (await staffThread(database, GATED.id, ADMIN.id))!;
    assert.deepEqual(thread.messages.map(message => message.context ?? null), ["payment-trouble", null, null, null]);
    const html = renderToStaticMarkup(createElement(MessageThread, { variant: "chat", items: staffChatItems(thread.messages, thread.playerReadAt, "UTC", T0 + 5 * MIN) }));
    assert.equal((html.match(/Sent from: payment screen/g) ?? []).length, 1, "once, under the first message");
    assert.doesNotMatch(html, /script|released offer/);
    assert.equal(thread.player.submissionId, seedSubmissionId("awaiting_payment"), "the registration, so the team can open the payment plan");
    await setting("off");
    const plain = (await staffThread(database, GATED.id, ADMIN.id))!;
    assert.equal(plain.messages.some(message => "context" in message), false, "off: no context key on a message");
    assert.equal("submissionId" in plain.player, false, "off: no registration to open");
    assert.doesNotMatch(renderToStaticMarkup(createElement(MessageThread, { variant: "chat", items: staffChatItems(plain.messages, plain.playerReadAt, "UTC", T0 + 5 * MIN) })), /Sent from/);
  } finally { await proxy.dispose(); }
});

test("the team's inbox tags the players the payment gate still holds, from the same rule as the layout", async () => {
  const { proxy, database, setting } = await world();
  try {
    for (const state of SEED_STATES) await sendPlayerMessage({ database, now: () => T0 }, user(`seed-pay-${state}`, "player", `Pay ${state}`), { body: `Hello from ${state}` });
    const off = await inbox(database);
    assert.equal(off.length, SEED_STATES.length);
    assert.equal(off.some(row => "paymentPending" in row), false, "off: no flag, no tag");
    assert.doesNotMatch(renderToStaticMarkup(createElement(ThreadList, { items: off.map(directConversation).map(row => conversationListItem(row, { archived: false, zone: "UTC", pathname: "/messages" })) })), /Payment pending/);
    await setting("on");
    const rows = await inbox(database);
    assert.equal(rows.length, SEED_STATES.length);
    for (const row of rows) assert.equal(row.paymentPending, await playerRedirect(database, { id: row.accountId, role: "player", status: "active" }) !== null, row.accountId);
    assert.equal(rows.find(row => row.accountId === GATED.id)!.paymentPending, true);
    assert.equal(rows.find(row => row.accountId === PAID.id)!.paymentPending, false);
    const items = rows.map(directConversation).map(row => conversationListItem(row, { archived: false, zone: "UTC", pathname: "/messages" }));
    const html = renderToStaticMarkup(createElement(ThreadList, { items }));
    const tagged = rows.filter(row => row.paymentPending).length;
    assert.ok(tagged >= 3, "awaiting payment, expired and the card states are held");
    assert.equal((html.match(/Payment pending/g) ?? []).length, tagged, "one tag per held player");
    assert.match(html, /Pay funds received/);
  } finally { await proxy.dispose(); }
});

const nudges = (database: D1Database, mails: Mail[], at: number) => runSupportNudges({ database, now: () => at, baseUrl: "https://portal.example", mailer: async mail => { mails.push(mail); } });

test("the team gets one email when a player message has no reply after 15 minutes, at most one an hour per thread, and none with the setting off", async () => {
  const { proxy, database, setting } = await world();
  try {
    const mails: Mail[] = [];
    await sendPlayerMessage({ database, now: () => T0 }, GATED, { body: "SECRET TEXT I cannot pay", context: "payment-trouble" });
    assert.deepEqual(await nudges(database, mails, T0 + 20 * MIN), { supportNudges: 0 }, "setting off: nothing");
    await setting("on");
    assert.deepEqual(await nudges(database, mails, T0 + 10 * MIN), { supportNudges: 0 }, "not yet 15 minutes");
    assert.deepEqual(await nudges(database, mails, T0 + 16 * MIN), { supportNudges: 1 });
    assert.equal(mails.length, 1);
    const [mail] = mails;
    assert.equal(mail.to, "onboarding@futxperform.com");
    assert.equal(mail.subject, NUDGE_SUBJECT("Pay awaiting payment"));
    for (const part of [mail.html, mail.text]) {
      assert.match(part, /Pay awaiting payment/); assert.match(part, /Sent from: payment screen/); assert.match(part, /portal\.example\/messages\/seed-pay-awaiting_payment/);
      assert.doesNotMatch(part, /SECRET TEXT/, "no message text in the email");
    }
    assert.doesNotMatch(mail.text, /Questions about the portal/, "a staff email: no player support line");
    assert.deepEqual(await nudges(database, mails, T0 + 20 * MIN), { supportNudges: 0 }, "the same message is not nudged twice");
    // A new message while the first is unanswered: not within the hour, then once.
    await sendPlayerMessage({ database, now: () => T0 + 30 * MIN }, GATED, { body: "Still stuck" });
    assert.deepEqual(await nudges(database, mails, T0 + 50 * MIN), { supportNudges: 0 }, "within the hour of the last nudge");
    assert.deepEqual(await nudges(database, mails, T0 + 77 * MIN), { supportNudges: 1 }, "an hour later, still unanswered");
    assert.equal(mails.length, 2);
    assert.deepEqual(await nudges(database, mails, T0 + 200 * MIN), { supportNudges: 0 });
  } finally { await proxy.dispose(); }
});

test("no nudge when the team replied, none without a mailer, and a failed send is not retried", async () => {
  const { proxy, database, setting } = await world();
  try {
    await setting("on");
    const mails: Mail[] = [];
    await sendPlayerMessage({ database, now: () => T0 }, GATED, { body: "Question" });
    await sendPlayerMessage({ database, now: () => T0 }, RELEASED, { body: "Reopen please" });
    await sendStaffMessage({ database, now: () => T0 + 5 * MIN }, ADMIN, GATED.id, { body: "Answer" });
    assert.deepEqual(await runSupportNudges({ database, now: () => T0 + 16 * MIN, baseUrl: "https://portal.example" }), { supportNudges: 0 }, "without a mailer nothing is claimed");
    assert.deepEqual(await nudges(database, mails, T0 + 16 * MIN), { supportNudges: 1 }, "the answered thread is skipped");
    assert.match(mails[0].subject, /Pay expired/);
    await sendPlayerMessage({ database, now: () => T0 + 100 * MIN }, GATED, { body: "Another" });
    const failing = await runSupportNudges({ database, now: () => T0 + 120 * MIN, baseUrl: "https://portal.example", mailer: async () => { throw new Error("down"); } });
    assert.deepEqual(failing, { supportNudges: 0 });
    assert.deepEqual(await nudges(database, mails, T0 + 130 * MIN), { supportNudges: 0 }, "a missed nudge is preferred to a duplicate");
  } finally { await proxy.dispose(); }
});

test("a read of the thread by the player does not touch the nudge, and the email names a hostile name safely", async () => {
  const { proxy, database } = await world();
  try {
    await markPlayerRead({ database, now: () => T0 }, GATED.id);
    const mail = supportNudgeMail({ to: "onboarding@futxperform.com", playerName: "<b>Ana</b>\r\nBcc: x@y.test", accountId: "p-1", context: null, baseUrl: "https://portal.example" });
    assert.doesNotMatch(mail.subject, /[\r\n]/);
    assert.doesNotMatch(mail.html, /<b>Ana/);
    assert.doesNotMatch(mail.html, /Sent from/);
  } finally { await proxy.dispose(); }
});
