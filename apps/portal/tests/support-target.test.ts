import assert from "node:assert/strict";
import test from "node:test";
import { SUPPORT_PREFILL, gateAllows, gateSends, supportContextOf, supportTarget } from "../src/lib/support-target";
import type { SupportContext, SupportPayment, SupportViewer } from "../src/lib/support-target";
import { SUPPORT_CONTEXT_LABEL, sentFromNote } from "../src/lib/messages";

/*
 * Issue #438 (epic #606): the one decision of where every "contact us" entry point goes, from who is asking, the payment state and the `support_messaging` setting. The tests
 * read the answer a given player gets, not how it is built.
 */
const EMAIL = { kind: "email", address: "onboarding@futxperform.com", href: "mailto:onboarding@futxperform.com" };
const PAYMENTS: SupportPayment[] = ["gated", "released", "before-funds", "funds-confirmed"];
const CONTEXTS: SupportContext[] = ["payment-trouble", "released", "contacts-card"];

test("setting on: a player in any payment state gets their team thread, with the screen they came from", () => {
  for (const payment of PAYMENTS) {
    for (const context of CONTEXTS) assert.deepEqual(supportTarget("player", payment, true, context), { kind: "thread", href: `/player/messages/team?from=${context}`, context }, `${payment} ${context}`);
    assert.deepEqual(supportTarget("player", payment, true), { kind: "thread", href: "/player/messages/team", context: null }, `${payment}: no screen`);
  }
});

test("setting on: nobody who is not a player is sent to a thread (sign-in help, a parent, the team keep the onboarding email)", () => {
  for (const viewer of ["signed-out", "parent", "staff"] as SupportViewer[]) {
    for (const payment of PAYMENTS) assert.deepEqual(supportTarget(viewer, payment, true, "contacts-card"), EMAIL, `${viewer} ${payment}`);
  }
});

test("setting off is today's behaviour: the onboarding email before funds are confirmed; after, Speak to the team opens Messages and the contacts card still says Email", () => {
  for (const payment of ["gated", "released", "before-funds"] as SupportPayment[]) {
    for (const context of CONTEXTS) assert.deepEqual(supportTarget("player", payment, false, context), EMAIL, `${payment} ${context}`);
  }
  assert.deepEqual(supportTarget("player", "funds-confirmed", false, "released"), { kind: "thread", href: "/player/messages", context: null }, "issue #309: Speak to the team after funds");
  assert.deepEqual(supportTarget("player", "funds-confirmed", false, "contacts-card"), EMAIL, "issue #364: the contacts card line is Email");
  for (const viewer of ["signed-out", "parent", "staff"] as SupportViewer[]) assert.deepEqual(supportTarget(viewer, "funds-confirmed", false, "released"), EMAIL, viewer);
});

test("the payment gate lets through the player's own team thread only, and only with the setting on", () => {
  for (const path of ["/player/messages/team", "/player/messages/team/"]) { assert.equal(gateAllows(path, true), true, path); assert.equal(gateAllows(path, false), false, `${path} with the setting off`); }
  for (const path of ["/player/messages", "/player/messages/groups/g-1", "/player/messages/team/extra", "/player/home", "/player/profile", "/player/market", "/player/opportunities", "/messages/player-b", "/messages/announcements", "/settings", "/player/messages/teams"]) {
    assert.equal(gateAllows(path, true), false, path);
  }
});

test("a held player who opens the Messages list (where reply emails and notices point) is sent to the thread, with the setting on only", () => {
  for (const path of ["/player/messages", "/player/messages/"]) { assert.equal(gateSends(path, true), "/player/messages/team", path); assert.equal(gateSends(path, false), null, `${path} with the setting off`); }
  for (const path of ["/player/messages/team", "/player/messages/groups/g-1", "/player/home", "/messages"]) assert.equal(gateSends(path, true), null, path);
});

test("the screen in a link is one of the three known screens, nothing else; each has a prefilled sentence and a label the team reads", () => {
  assert.equal(supportContextOf("payment-trouble"), "payment-trouble");
  assert.equal(supportContextOf(["released", "contacts-card"]), "released");
  for (const value of [undefined, null, "", "other", "__proto__", "constructor", "toString"]) assert.equal(supportContextOf(value), null, String(value));
  for (const context of CONTEXTS) { assert.ok(SUPPORT_PREFILL[context].length > 10 && SUPPORT_PREFILL[context].length < 200); assert.equal(sentFromNote(context), `Sent from: ${SUPPORT_CONTEXT_LABEL[context]}`); }
  assert.equal(sentFromNote("payment-trouble"), "Sent from: payment screen");
  assert.equal(sentFromNote(null), null);
  assert.equal(sentFromNote("made-up"), null);
});
