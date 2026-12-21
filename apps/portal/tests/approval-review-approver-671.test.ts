import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { planReview } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { loginAction } from "../src/server/login-link-route";
import { clearGoalsReview } from "../src/server/goals-review";
import { packResendRoute } from "../src/server/welcome-pack-route";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { PlanChangeApprovalView } from "../src/server/plan-change";
import type { PriceRow } from "../src/lib/price-book";
import { openPortalDb } from "./portal-db";
import { seedWelcomePack } from "./welcome-pack-fixtures";

/*
 * Issue #671: after a login link, goals review or Welcome Pack action on the Approvals review page, the funds approver keeps Approve and Decline on a waiting plan change without a
 * reload. The page's fetch goes to the real route handlers on a real database, so the review the page shows next is the one the route answers. Fictional seed data only.
 */
const window = new Window({ url: "https://portal.test/approvals/seed" });
Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(window.document, { oninput: null });
for (const name of Object.getOwnPropertyNames(window)) {
  const value = (window as unknown as Record<string, unknown>)[name];
  if (name in globalThis || typeof value !== "function") continue;
  if (/^[A-Z]/.test(name) || ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].includes(name)) Object.assign(globalThis, { [name]: /^[A-Z]/.test(name) ? value : (value as (...args: unknown[]) => unknown).bind(window) });
}
Object.assign(globalThis, { Event: window.Event, CustomEvent: window.CustomEvent, NodeFilter: window.NodeFilter });
window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() { /* no layout in happy-dom */ };
const { createRoot } = await import("react-dom/client");
const { PaymentPlanReview } = await import("../src/components/payment-plan-review");
const { ConfirmProvider } = await import("@fxp/design-system");

// The login link follows the real clock (Better Auth), so the test clock does too; the offer is still open on it.
const ORIGIN = "https://portal.test", ZONE = "Asia/Manila", NOW = Math.floor(Date.now() / 3_600_000) * 3_600_000, OFFER_EXPIRES_ON = new Date(NOW + 12 * 86_400_000).toISOString().slice(0, 10);
const AWAITING = seedSubmissionId("awaiting_payment"), PAID = seedSubmissionId("funds_received");
const APPROVER = { id: "jaden", role: "admin", status: "active" };
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };

const BOOK: PriceRow[] = [{ id: "pr-1", listId: "l1", listName: "Test list", program: "two_window", fullMinor: 250000, firstMinor: 160000, secondMinor: 90000, archived: false }];
const WAITING: PlanChangeApprovalView = { id: "ap1", from: { program: "Two Window", payment: "Full", investment: "€2,500.00" }, to: { program: "Two Window", payment: "Split", investment: "€2,600.00" },
  fromTotal: "€2,500.00", toTotal: "€2,600.00", requestedBy: "Kaz Closer", requestedAt: "2026-11-24T01:00:00Z" };

/** A funds approver, an invited player waiting to pay whose goals wait for review, a paid player and a Welcome Pack. */
async function setup() {
  const opened = await openPortalDb(), { database } = opened;
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of ["awaiting_payment", "funds_received"] as const) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: OFFER_EXPIRES_ON }));
  const at = new Date(NOW).toISOString();
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer,is_funds_approver) VALUES ('jaden','Jaden','jaden@example.test','admin','active',1,1,1)"),
    database.prepare("UPDATE account SET status = 'invited' WHERE id = 'seed-pay-awaiting_payment'"),
    database.prepare("INSERT INTO player_goals(submission_id, move_key, purposes_json, regions_json, struggles_json, needs_review, created_at, updated_at) VALUES (?,?,?,?,?,1,?,?)").bind(AWAITING, "abroad", "[]", "[]", "[]", at, at),
  ]);
  await seedWelcomePack(database, opened.files!);
  const flow: FlowDeps = { database, files: opened.files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: ZONE, now: () => NOW, flowEnabled: async () => true };
  return { ...opened, flow };
}

/** The page's fetch, answered by the real route handlers for the signed-in approver. */
function routedFetch(flow: FlowDeps) {
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
    const path = String(url), request = new Request(`${ORIGIN}${path}`, { method: init?.method ?? "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: init?.body });
    const id = decodeURIComponent(path.split("/")[3] ?? "");
    if (path.endsWith("/login")) return quietly(() => loginAction(request, flow, APPROVER, id));
    if (path.endsWith("/goals-review")) return quietly(() => clearGoalsReview(request, flow, APPROVER, id));
    if (path.endsWith("/welcome-pack/resend")) return quietly(() => packResendRoute(request, flow, APPROVER, id));
    throw new Error(`unexpected call ${path}`);
  }) as typeof fetch;
  return () => { globalThis.fetch = original; };
}

async function mountFor(flow: FlowDeps, id: string) {
  const initial = (await planReview(flow.database, id, { id: APPROVER.id, reviewer: true, approver: true, admin: true, welcomePack: true }, { zone: ZONE, nowMs: NOW }))!;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(ConfirmProvider, null, React.createElement(PaymentPlanReview, { initial, invoicing: false, planChange: { book: BOOK, versions: [], approval: WAITING } }))));
  const button = (text: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find(candidate => candidate.textContent === text);
  const decision = () => [...container.querySelectorAll<HTMLButtonElement>("#review-plan-approval button")].map(candidate => candidate.textContent);
  return {
    container, button, decision,
    press: async (text: string) => { const found = button(text); assert.ok(found, `${text} is on the page`); await act(async () => { found.click(); }); },
    /** The route answers through a real database: wait (up to 10 s) until the page shows its result. */
    settled: async (result: RegExp) => {
      for (let tries = 0; tries < 500 && !result.test(container.textContent ?? ""); tries++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
      assert.match(container.textContent ?? "", result, "the action went through the route");
    },
    unmount: () => act(async () => root.unmount()),
  };
}

for (const [label, id, press, result] of [
  ["Resend login link", AWAITING, "Resend login link", /A new login link is on its way/],
  ["Mark as reviewed (goals review)", AWAITING, "Mark as reviewed", /Goals review clearedJaden/],
  ["Resend Welcome Pack to the player", PAID, "Resend Welcome Pack to the player", /The Welcome Pack is on its way to the player/],
] as const) {
  test(`issue #671: after ${label}, the funds approver still sees Approve and Decline on the waiting plan change, without a reload`, async () => {
    const { proxy, flow } = await setup();
    const restore = routedFetch(flow);
    const page = await mountFor(flow, id);
    try {
      assert.deepEqual(page.decision(), ["Approve and send the letter", "Decline"], "the approver's buttons before the action");
      await page.press(press);
      await page.settled(result);
      assert.deepEqual(page.decision(), ["Approve and send the letter", "Decline"], "the approver's buttons after the action");
    } finally { await page.unmount(); restore(); await proxy.dispose(); }
  });
}
