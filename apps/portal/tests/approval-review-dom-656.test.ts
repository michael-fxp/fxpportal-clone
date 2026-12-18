import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { planReview } from "../src/server/payment-flow";
import type { PlanReview } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { parentInviteLine } from "../src/lib/invoice";
import { openPortalDb } from "./portal-db";

/*
 * Issue #656: the Approvals review page in a DOM. The rarely used forms (Invite parent, Issue a card link, Set a new offer expiry, Invoices) are closed rows that open when pressed, and
 * the one next action in the summary opens the form it names. Fictional seed data only.
 */
const window = new Window({ url: "https://portal.test/approvals/seed" });
// React decides at load whether the browser has `input` events: the document must exist before react-dom is imported.
Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(window.document, { oninput: null });
// Radix reads the DOM classes and a few functions from the global scope: copy what Node does not have (constructors such as DocumentFragment; the animation-frame and style functions).
for (const name of Object.getOwnPropertyNames(window)) {
  const value = (window as unknown as Record<string, unknown>)[name];
  if (name in globalThis || typeof value !== "function") continue;
  if (/^[A-Z]/.test(name) || ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].includes(name)) Object.assign(globalThis, { [name]: /^[A-Z]/.test(name) ? value : (value as (...args: unknown[]) => unknown).bind(window) });
}
window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() { scrolled.push(this.id); };
const scrolled: string[] = [];
const { createRoot } = await import("react-dom/client");
const { PaymentPlanReview } = await import("../src/components/payment-plan-review");

const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
async function review(state: SeedState, reviewer = true): Promise<PlanReview> {
  const opened = await openPortalDb(), { database } = opened;
  try {
    await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
    await run(database, seedPlayerSql(state, { passwordHash: "hash", now: "2026-11-24T02:00:00.000Z", offerExpiresOn: "2026-11-30" }));
    return (await planReview(database, seedSubmissionId(state), { id: "lore", reviewer }))!;
  } finally { await opened.proxy.dispose(); }
}

async function mount(initial: PlanReview, invoicing = false) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(PaymentPlanReview, { initial, invoicing })));
  const rows = () => [...container.querySelectorAll<HTMLButtonElement>("button.ds-disclosure__trigger")];
  const row = (title: string) => rows().find(button => button.querySelector(".ds-disclosure__title")?.textContent === title);
  return {
    container, rows, row,
    text: () => container.textContent ?? "",
    press: async (button: Element | null | undefined) => { assert.ok(button, "the button is on the page"); await act(async () => { (button as HTMLElement).click(); }); },
    unmount: () => act(async () => root.unmount()),
  };
}

test("the rarely used forms are closed rows; pressing a row opens its form and pressing again closes it", async () => {
  const page = await mount(await review("awaiting_payment"));
  try {
    assert.deepEqual(page.rows().map(button => button.querySelector(".ds-disclosure__title")?.textContent), ["Invoices", "Issue a card link", "Set a new offer expiry", "Invite parent"]);
    assert.ok(page.rows().every(button => button.getAttribute("aria-expanded") === "false"), "every row starts closed");
    assert.equal(page.container.querySelectorAll("form").length, 0, "no form is in the page while the rows are closed");
    for (const [title, form] of [["Issue a card link", "Issue card link"], ["Set a new offer expiry", "New expiry date"], ["Invite parent", "Invite parent"]]) {
      assert.equal(page.container.querySelector(`form[aria-label="${form}"]`), null, `${title}: no form while closed`);
      await page.press(page.row(title));
      assert.equal(page.row(title)?.getAttribute("aria-expanded"), "true", title);
      assert.ok(page.container.querySelector(`form[aria-label="${form}"]`), `${title} shows its form`);
    }
    await page.press(page.row("Invite parent"));
    assert.equal(page.row("Invite parent")?.getAttribute("aria-expanded"), "false");
    assert.equal(page.container.querySelector('form[aria-label="Invite parent"]'), null, "closed again, the form leaves the page");
  } finally { await page.unmount(); }
});

test("issue #285 with #270: the Invite parent row promises invoices only with the switch on", async () => {
  const base = await review("awaiting_payment");
  const inviting = { ...base, login: { ...base.login, parent: { email: null, status: null, linked: false, canResend: false, canInvite: true, canRemove: false, flag: null } } };
  for (const invoicing of [false, true]) {
    const page = await mount(inviting, invoicing);
    try {
      await page.press(page.row("Invite parent"));
      assert.ok(page.text().includes(parentInviteLine(invoicing)), `the ${invoicing ? "on" : "off"} line`);
      if (!invoicing) assert.doesNotMatch(page.text(), /Acceptance Letter and invoices/);
    } finally { await page.unmount(); }
  }
});

test("issue #285: the Invoices row opens on its own once there is something to act on, and says no invoice is made with the switch off", async () => {
  const base = await review("awaiting_payment");
  const closed = await mount(base);
  try { assert.equal(closed.row("Invoices")?.getAttribute("aria-expanded"), "false"); assert.doesNotMatch(closed.text(), /Invoicing is off/); } finally { await closed.unmount(); }
  const waiting = { ...base, vat: { ...base.vat, state: "potential" as const, decision: null } };
  for (const [invoicing, line] of [[false, /Invoicing is off\./], [true, /No invoice yet\. One is made for each confirmed receipt/]] as const) {
    const page = await mount(waiting, invoicing);
    try {
      assert.equal(page.row("Invoices")?.getAttribute("aria-expanded"), "true", "a VAT decision waits, so the row is open");
      assert.match(page.text(), line);
      assert.doesNotMatch(page.text(), invoicing ? /Invoicing is off/ : /One is made for each confirmed receipt/);
    } finally { await page.unmount(); }
  }
});

test("the next action in the summary opens the form it names and scrolls to it", async () => {
  const page = await mount(await review("awaiting_payment"));
  try {
    const button = page.container.querySelector<HTMLButtonElement>("button[data-next-action]");
    assert.equal(button?.textContent, "Set a new expiry date");
    assert.equal(page.row("Set a new offer expiry")?.getAttribute("aria-expanded"), "false");
    scrolled.length = 0;
    await page.press(button);
    assert.equal(page.row("Set a new offer expiry")?.getAttribute("aria-expanded"), "true", "the form it names is open");
    assert.deepEqual(scrolled, ["review-adjust"], "and the page scrolled to the card that holds it");
  } finally { await page.unmount(); }
});

test("a proof waits: the next action scrolls to the proofs card and no form is opened by it", async () => {
  const page = await mount(await review("proof_uploaded"));
  try {
    const button = page.container.querySelector<HTMLButtonElement>("button[data-next-action]");
    assert.equal(button?.textContent, "Check the proof");
    scrolled.length = 0;
    await page.press(button);
    assert.deepEqual(scrolled, ["review-proofs"]);
    assert.ok(page.container.querySelector("#review-proofs"), "the anchor is on the page");
  } finally { await page.unmount(); }
});
