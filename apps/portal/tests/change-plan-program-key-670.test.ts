import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { planStart } from "../src/lib/approval-review";
import { PACKAGES, packageKey } from "../src/lib/payment-plan";
import { planReview } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { changePlan } from "../src/server/plan-change";
import { bookFor } from "../src/server/price-book";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/*
 * Issue #670: Change plan on /approvals/<id> opens with Program matching the player's current program (key, not label) and keeps it on save when Program is untouched.
 * Local D1 and R2, a fixed clock, no network, fictional seed data only.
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

const { createRoot } = await import("react-dom/client");
const { PaymentPlanReview } = await import("../src/components/payment-plan-review");
const { ConfirmProvider } = await import("@fxp/design-system");

const ORIGIN = "https://portal.test", NOW = "2026-11-24T02:00:00.000Z", NOW_MS = Date.parse(NOW), CLOCK = { nowMs: NOW_MS, zone: "UTC" };
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

test("packageKey and planStart map every program label in PACKAGES to its key", () => {
  for (const program of PACKAGES) {
    assert.equal(packageKey(program.label), program.value, `packageKey(${program.label}) -> ${program.value}`);
    assert.equal(packageKey(program.value), program.value, `packageKey(${program.value}) stays ${program.value}`);
    assert.equal(planStart({ package: program.label, priceRowId: "pr-1", paymentOption: "full", split: null }).package, program.value, `${program.label} -> ${program.value}`);
    assert.equal(planStart({ package: program.value, priceRowId: "pr-1", paymentOption: "full", split: null }).package, program.value, `${program.value} stays ${program.value}`);
  }
  assert.equal(packageKey(""), "", "empty stays empty");
  assert.equal(planStart({ package: "", priceRowId: "", paymentOption: "full", split: null }).package, "", "empty stays empty");
});

test("opening Change plan for a Two Window player shows Program = Two Window and keeps the program in D1 on save", async () => {
  const opened = await openPortalDb(), { database, files } = opened;
  const at = "2026-11-01T00:00:00.000Z", id = seedSubmissionId("awaiting_payment");
  const lore = { id: "lore", role: "admin", status: "active" };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const originalFetch = globalThis.fetch;
  try {
    await database.batch([
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer,is_funds_approver) VALUES ('lore','Lore','lore@example.test','admin','active',1,1,1)"),
      database.prepare("INSERT INTO price_lists(id, name, created_at, updated_at) VALUES ('pl-up', 'Up', ?, ?)").bind(at, at),
      database.prepare(`INSERT INTO price_book_rows(id, list_id, program, full_minor, first_minor, second_minor, created_at, updated_at) VALUES
        ('pr-up-one', 'pl-up', 'one_window', 160000, 90000, 80000, ?, ?), ('pr-up-two', 'pl-up', 'two_window', 250000, 160000, 100000, ?, ?)`).bind(at, at, at, at),
    ]);
    await run(database, seedSettingsSql(at));
    await run(database, seedPlayerSql("awaiting_payment", { passwordHash: "hash", now: NOW, offerExpiresOn: "2026-11-30" }));
    await database.batch([
      database.prepare("UPDATE payment_plans SET package = 'two_window', price_row_id = 'pr-up-two', price_list_name = 'Up', bt_price_minor = 250000, standard_price_minor = 250000, saving_minor = 0 WHERE submission_id = ?").bind(id),
      database.prepare(`INSERT INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version,
        one_window_minor, two_window_minor, created_at, updated_at) VALUES (?, 'undecided', 0, '2027-01', 'Semi Pro', 'mens_minutes', 12, 'Entry Pro', 'full_season', 'full', 160000, 250000, ?, ?)`).bind(id, at, at),
      database.prepare("INSERT INTO letter_files(submission_id, object_key, values_hash, stored_at) VALUES (?, ?, 'h1', ?)").bind(id, `letters/${id}/FXP-FIRST.pdf`, at),
      database.prepare("INSERT INTO scheduled_sends(key, sent_at, completed_at) VALUES (?, ?, ?)").bind(`activation:letter:${id}`, at, at),
    ]);
    await files.put(`letters/${id}/FXP-FIRST.pdf`, new TextEncoder().encode("%PDF-first"));

    const review = (await planReview(database, id, { id: lore.id, reviewer: true, approver: true }, CLOCK))!;
    assert.equal(review.package, "Two Window", "PlanReview carries the display label");
    const book = await bookFor(database, lore);

    const mails: Mail[] = [];
    const flow: FlowDeps = { database, files, mailer: async mail => { mails.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW_MS };
    const sent: { url: string; body: string }[] = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (typeof url === "string" && url.startsWith("/api/approvals/") && url.endsWith("/plan-change")) {
        sent.push({ url, body: typeof init?.body === "string" ? init.body : "{}" });
        return new Response(JSON.stringify({ ok: true, version: 2, letterStored: true, review, versions: [], approval: null }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return originalFetch(url, init);
    }) as typeof fetch;

    await act(async () => root.render(React.createElement(ConfirmProvider, null, React.createElement(PaymentPlanReview, { initial: review, invoicing: false, planChange: { book, versions: [], approval: null } }))));
    const changeRow = [...container.querySelectorAll<HTMLButtonElement>("button.ds-disclosure__trigger")].find(button => button.querySelector(".ds-disclosure__title")?.textContent === "Change plan");
    assert.ok(changeRow, "Change plan row is on the page");
    await act(async () => { changeRow.click(); });

    const form = document.querySelector('form[aria-label="Change plan"]');
    assert.ok(form, "Change plan dialog opened");
    const programSelect = form.querySelector<HTMLSelectElement>('select[name="package"]');
    const programSummary = programSelect?.closest(".fxp-dropdown")?.querySelector(".fxp-dropdown__summary");
    assert.equal(programSelect?.value, "two_window", "Program select starts on the program key");
    assert.equal(programSummary?.textContent, "Two Window", "Program dropdown displays Two Window");
    const priceSelect = form.querySelector<HTMLSelectElement>('select[name="priceRowId"]');
    assert.equal(priceSelect?.disabled, false, "Price select is enabled");
    assert.equal(priceSelect?.value, "pr-up-two", "Price select starts on the current price row");

    const customAmount = form.querySelector<HTMLInputElement>('input[name="customAmount"]');
    assert.ok(customAmount, "Custom amount input is on the form");
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(customAmount, "2400");
      customAmount.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    await act(async () => { form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); });

    assert.equal(document.querySelector('form[aria-label="Change plan"]'), null, "dialog closed after saving");
    assert.equal(sent.length, 1, "form posted once");
    globalThis.fetch = originalFetch;

    const response = await quietly(() => changePlan(new Request(`${ORIGIN}${sent[0]!.url}`, { method: "POST", body: sent[0]!.body, headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" } }), flow, lore, id));
    assert.equal(response.status, 200, "plan-change route accepts the untouched Program payload");
    const saved = await database.prepare("SELECT package, bt_price_minor FROM payment_plans WHERE submission_id = ?").bind(id).first<{ package: string; bt_price_minor: number }>();
    assert.equal(saved?.package, "two_window", "D1 still stores two_window after saving without touching Program");
    assert.equal(saved?.bt_price_minor, 240000, "the edited custom amount was saved");
  } finally {
    globalThis.fetch = originalFetch;
    await act(async () => root.unmount());
    container.remove();
    await opened.proxy.dispose();
  }
});
