import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { planReview } from "../src/server/payment-flow";
import type { PlanReview } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

/*
 * Issues #690 to #694 in a DOM: the Proof & Funds Received card. The amount and the date start filled in (#692); one Funds Received button records the payment and ticks Funds Received,
 * after one question (#693); a short payment only records; a failed tick leaves a button that only ticks; Reject / void asks for its reason in a modal (#690); once the funds are in the card
 * is read only (#694). The server is a fake that answers each request in turn, so the test reads exactly what the page sent. Fictional seed data only.
 */
const window = new Window({ url: "https://portal.test/approvals/seed" });
// React decides at load whether the browser has `input` events: the document must exist before react-dom is imported.
Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(window.document, { oninput: null });
// Radix reads the DOM classes and a few functions from the global scope: copy what Node does not have.
for (const name of Object.getOwnPropertyNames(window)) {
  const value = (window as unknown as Record<string, unknown>)[name];
  if (name in globalThis || typeof value !== "function") continue;
  if (/^[A-Z]/.test(name) || ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].includes(name)) Object.assign(globalThis, { [name]: /^[A-Z]/.test(name) ? value : (value as (...args: unknown[]) => unknown).bind(window) });
}
Object.assign(globalThis, { Event: window.Event, CustomEvent: window.CustomEvent, NodeFilter: window.NodeFilter });
window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() { /* no layout here */ };
const { createRoot } = await import("react-dom/client");
const { PaymentPlanReview } = await import("../src/components/payment-plan-review");
const { ConfirmProvider, topLoader } = await import("@fxp/design-system");

const NOW = "2026-11-24T02:00:00.000Z", TODAY = "2026-12-21", CLOCK = { nowMs: Date.parse(NOW), zone: "UTC" };
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
async function review(state: SeedState): Promise<PlanReview> {
  const opened = await openPortalDb(), { database } = opened;
  try {
    await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
    await run(database, seedPlayerSql(state, { passwordHash: "hash", now: NOW, offerExpiresOn: "2026-11-30" }));
    return (await planReview(database, seedSubmissionId(state), { id: "lore", reviewer: true, approver: false }, CLOCK))!;
  } finally { await opened.proxy.dispose(); }
}

async function mount(initial: PlanReview) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(ConfirmProvider, null, React.createElement(PaymentPlanReview, { initial, invoicing: false, today: TODAY }))));
  const card = () => container.querySelector<HTMLElement>("#review-proofs");
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  return {
    container, card, settle,
    text: () => card()?.textContent ?? "",
    field: (name: string) => container.querySelector<HTMLInputElement>(`input[name="${name}"]`),
    button: (label: string, within: ParentNode = container) => [...within.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === label),
    press: async (button: Element | null | undefined) => { assert.ok(button, "the button is on the page"); await act(async () => { (button as HTMLElement).click(); }); },
    unmount: () => act(async () => root.unmount()),
    type: async (field: Element | null, value: string) => {
      assert.ok(field, "the field is on the page");
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(field instanceof window.HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype, "value")!.set!;
        setter.call(field, value);
        field.dispatchEvent(new window.Event("input", { bubbles: true }));
      });
    },
    submit: async (form: Element | null) => { assert.ok(form, "the form is on the page"); await act(async () => { form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); }); },
    /** The question the page opened (it draws in the document body; its code loads on the first one). */
    dialog: async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); return document.body.querySelector<HTMLElement>('[role="dialog"]'); },
    answer: async (label: string) => {
      const button = [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(entry => entry.textContent === label);
      assert.ok(button, `the dialog has a ${label} button`);
      await act(async () => { button.click(); });
    },
  };
}
/** A fetch that answers each call from `answers` in order and keeps the requests. */
function fakeFetch(...answers: Record<string, unknown>[]) {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: { body?: string }) => {
    sent.push({ url: String(url), body: JSON.parse(init?.body ?? "{}") });
    const answer = answers.shift() ?? { error: "unexpected call" };
    return new Response(JSON.stringify(answer), { status: "error" in answer ? 400 : 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { sent, restore: () => { globalThis.fetch = original; } };
}
const GBP_QUOTE = { seq: 1 as const, currency: "GBP", amountMinor: 210000, text: "£2,100.00" };
/** The review once the payment is recorded: it covers what is due, so only the tick is left. */
const recordedAnswer = (base: PlanReview, patch: Partial<PlanReview> = {}): PlanReview => ({ ...base, canFundsReceived: true,
  payments: base.payments.map(payment => ({ ...payment, recordedAt: "2026-12-21T09:00:00Z", checkedAt: "2026-12-21T09:00:00Z", amount: "€2,500.00", channel: "Airwallex", receivedOn: TODAY, methodLabel: "Bank transfer (Airwallex)" })), ...patch });
const paidAnswer = (base: PlanReview): PlanReview => ({ ...recordedAnswer(base), status: "funds_received", statusLabel: "Funds received", fundsReceivedAt: "2026-12-21T09:01:00Z", canFundsReceived: false });

test("the record form starts filled in: the locked quote due now and today (#692); the quote reads beside the button", async () => {
  const page = await mount(await review("proof_uploaded"));
  try {
    assert.equal(page.field("amount")?.value, "2500.00", "the full EUR quote");
    assert.equal(page.field("receivedOn")?.value, TODAY, "today in the business time zone, as the server read it");
    assert.match(page.card()?.querySelector(".ds-review-form-foot__note")?.textContent ?? "", /Locked quote for what is due now: €2,500\.00\./);
    assert.ok(page.button("Funds Received", page.card()!), "one button");
    assert.equal(page.button("Record payment", page.card()!), undefined, "no separate Record payment");
    assert.equal(page.button("Proof checked", page.card()!), undefined, "and no Proof checked");
  } finally { await page.unmount(); }
});

test("a proof declared in GBP starts the amount at the GBP quote, in GBP (#692)", async () => {
  const base = await review("proof_uploaded");
  const page = await mount({ ...base, quotes: [...base.quotes, GBP_QUOTE], payments: base.payments.map(payment => ({ ...payment, declaredCurrency: "GBP", declared: "£2,100.00" })) });
  try {
    assert.equal(page.field("amount")?.value, "2100.00");
    assert.match(page.card()?.textContent ?? "", /Declared£2,100\.00/, "the proof row says what the player declared");
    assert.match(page.card()?.querySelector(".ds-money__currency")?.textContent ?? "", /GBP/);
    assert.match(page.card()?.querySelector(".ds-review-form-foot__note")?.textContent ?? "", /£2,100\.00 \(at the rate locked on the offer\)/);
  } finally { await page.unmount(); }
});

test("an amount staff typed stays when the page redraws; the date can be changed too (#692 decision 3)", async () => {
  const page = await mount(await review("proof_uploaded"));
  try {
    await page.type(page.field("amount"), "2400.00");
    assert.equal(page.field("amount")?.value, "2400.00");
    assert.match(page.card()?.textContent ?? "", /€100\.00 short of the quote in EUR\. You can still record it; the rest stays due\./, "the short-of-quote warning still applies to what is typed");
    await page.type(page.field("amount"), "2500.00");
    assert.equal(page.field("amount")?.value, "2500.00");
    assert.doesNotMatch(page.card()?.textContent ?? "", /short of the quote/);
  } finally { await page.unmount(); }
});

test("one press, the exact amount: the page asks once, records the payment, then ticks Funds Received; the player is in", async () => {
  const base = await review("proof_uploaded"), recorded = recordedAnswer(base), paid = paidAnswer(base);
  const server = fakeFetch({ review: recorded }, { review: paid });
  const page = await mount(base);
  try {
    await page.submit(page.container.querySelector('form[aria-label="Funds Received"]'));
    const dialog = await page.dialog();
    assert.match(dialog?.textContent ?? "", /Record €2,500\.00 and tick Funds Received\?/);
    assert.match(dialog?.textContent ?? "", /The player gets You're in and the Welcome Pack\./);
    assert.deepEqual(server.sent, [], "nothing is sent before the answer");
    await page.answer("Funds Received");
    await page.settle();
    assert.deepEqual(server.sent.map(call => call.body.action), ["record_payment", "funds_received"], "in that order, one request each");
    assert.deepEqual(server.sent[0]!.body, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500.00", currency: "EUR", receivedOn: TODAY, receivedIn: "airwallex" });
    assert.match(server.sent[0]!.url, /\/api\/approvals\/[^/]+\/plan$/);
    assert.equal(page.container.querySelector('form[aria-label="Funds Received"]'), null, "the form is gone once the funds are in");
    assert.equal(page.button("Funds Received", page.card()!), undefined, "and so is the button");
    assert.match(page.text(), /Saved · Funds received\. The player is in\./, "the green line under the rows");
    assert.match(page.container.textContent ?? "", /Payment recorded and Funds Received ticked\. The player is in\./, "one notice says both steps, under the card");
  } finally { server.restore(); await page.unmount(); }
});

test("declining the question sends nothing", async () => {
  const server = fakeFetch();
  const page = await mount(await review("proof_uploaded"));
  try {
    await page.submit(page.container.querySelector('form[aria-label="Funds Received"]'));
    assert.ok(await page.dialog());
    await page.answer("Cancel");
    await page.settle();
    assert.deepEqual(server.sent, []);
    assert.ok(page.container.querySelector('form[aria-label="Funds Received"]'), "the form stays as it was");
  } finally { server.restore(); await page.unmount(); }
});

test("a payment short by more than the tolerance only records it: the question says so, and the notice says why Funds Received waits", async () => {
  const base = await review("proof_uploaded");
  const partial: PlanReview = { ...recordedAnswer(base), canFundsReceived: false, amountStillDue: "€100.00", tolerance: "€10.00", status: "proof_uploaded" };
  const server = fakeFetch({ review: partial, shortOfQuote: "€100.00", quote: "€2,500.00" });
  const page = await mount(base);
  try {
    await page.type(page.field("amount"), "2400.00");
    await page.submit(page.container.querySelector('form[aria-label="Funds Received"]'));
    const dialog = await page.dialog();
    assert.match(dialog?.textContent ?? "", /Record €2,400\.00 only\?/);
    assert.match(dialog?.textContent ?? "", /so Funds Received waits for the rest/);
    await page.answer("Record payment");
    await page.settle();
    assert.deepEqual(server.sent.map(call => call.body.action), ["record_payment"], "Funds Received is not sent");
    assert.equal(server.sent[0]!.body.amount, "2400.00");
    assert.match(page.text(), /Payment recorded\./);
    assert.match(page.text(), /It is €100\.00 short of the locked quote of €2,500\.00\./);
    assert.match(page.text(), /€100\.00 is still due, more than the €10\.00 tolerance, so Funds Received waits for the rest\./);
  } finally { server.restore(); await page.unmount(); }
});

test("the question said Record only but the server finds the total covers what is due: the press stops at the record, and the button that is left only ticks", async () => {
  const base = await review("proof_uploaded");
  const server = fakeFetch({ review: recordedAnswer(base) });
  const page = await mount(base);
  try {
    await page.type(page.field("amount"), "2400.00");
    await page.submit(page.container.querySelector('form[aria-label="Funds Received"]'));
    assert.match((await page.dialog())?.textContent ?? "", /Record €2,400\.00 only\?/);
    await page.answer("Record payment");
    await page.settle();
    assert.deepEqual(server.sent.map(call => call.body.action), ["record_payment"], "Funds Received (and You're in) is never sent unasked");
    assert.match(page.text(), /Payment recorded\. It now covers what is due: press Funds Received to finish\./);
    assert.ok(page.button("Funds Received", page.card()!), "the tick-only button is left");
  } finally { server.restore(); await page.unmount(); }
});

test("the payment went in and the tick failed: the notice says so, and the next press only ticks (the payment is not recorded twice)", async () => {
  const base = await review("proof_uploaded"), recorded = recordedAnswer(base), paid = paidAnswer(base);
  const server = fakeFetch({ review: recorded }, { error: "The mail service is down." }, { review: paid });
  const page = await mount(base);
  try {
    await page.submit(page.container.querySelector('form[aria-label="Funds Received"]'));
    await page.dialog(); await page.answer("Funds Received"); await page.settle();
    assert.match(page.text(), /Recorded, but Funds Received failed\. Try again\./);
    assert.equal(page.container.querySelector('form[aria-label="Funds Received"]'), null, "the form gave way: the payment is recorded");
    assert.match(page.text(), /The payment is recorded against €2,500\.00 due\. Funds Received lets the player in\./);
    await page.press(page.button("Funds Received", page.card()!));
    const dialog = await page.dialog();
    assert.match(dialog?.textContent ?? "", /Tick Funds Received\?/);
    await page.answer("Funds Received"); await page.settle();
    assert.deepEqual(server.sent.map(call => call.body.action), ["record_payment", "funds_received", "funds_received"], "the retry sends the tick only");
    assert.match(page.text(), /Saved · Funds received\. The player is in\./);
  } finally { server.restore(); await page.unmount(); }
});

test("inside the tolerance the button says Accept as paid in full, and the question names the difference", async () => {
  const base = await review("proof_uploaded");
  const server = fakeFetch();
  const page = await mount(base);
  try {
    await page.type(page.field("amount"), "2495.00");
    await page.submit(page.container.querySelector('form[aria-label="Funds Received"]'));
    const dialog = await page.dialog();
    assert.match(dialog?.textContent ?? "", /Record €2,495\.00 and accept as paid in full\?/);
    assert.match(dialog?.textContent ?? "", /€5\.00 short of what is due, within the €[\d.]+ tolerance/);
    await page.answer("Cancel");
  } finally { server.restore(); await page.unmount(); }
});

test("Reject opens a modal that asks for the reason, with the help for the player; the reason is sent with the proof", async () => {
  const base = await review("proof_uploaded");
  const rejected: PlanReview = { ...base, payments: base.payments.map(payment => ({ ...payment, rejectedAt: "2026-12-21T09:00:00Z", rejectReason: "The screenshot is cropped." })) };
  const server = fakeFetch({ review: rejected });
  const page = await mount(base);
  try {
    assert.equal(document.querySelector('[role="dialog"]'), null, "no dialog and no reason field until Reject / void is pressed");
    assert.equal(page.container.querySelector("textarea"), null);
    await page.press(page.button("Reject / void"));
    const dialog = await page.dialog();
    assert.match(dialog?.textContent ?? "", /Reject this proof\?/);
    assert.match(dialog?.textContent ?? "", /Visible to the player, and to the parent who sent the proof\./);
    const confirm = [...dialog!.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Reject proof");
    assert.equal(confirm?.disabled, true, "no reason, no button");
    await page.type(dialog!.querySelector("textarea"), "The screenshot is cropped.");
    await act(async () => { dialog!.querySelector("form")!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); });
    await page.settle();
    assert.equal(server.sent.length, 1);
    assert.equal(server.sent[0]!.body.action, "reject_proof");
    assert.equal(server.sent[0]!.body.reason, "The screenshot is cropped.");
    assert.equal(typeof server.sent[0]!.body.paymentId, "string");
    assert.equal(document.querySelector('[role="dialog"]'), null, "the modal closed");
    assert.match(page.text(), /Proof rejected\. The player was told why\./, "under the rows");
  } finally { server.restore(); await page.unmount(); }
});

test("a recorded part is voided through the same modal, with the evidence-log help (not visible to the player)", async () => {
  const base = await review("proof_uploaded"), recorded = recordedAnswer(base, { canFundsReceived: false });
  const server = fakeFetch({ review: base });
  const page = await mount(recorded);
  try {
    await page.press(page.button("Reject / void"));
    const dialog = await page.dialog();
    assert.match(dialog?.textContent ?? "", /Void this recorded part\?/);
    assert.match(dialog?.textContent ?? "", /Evidence log only\. The player does not see it\./);
    await page.type(dialog!.querySelector("textarea"), "Typed the wrong amount.");
    await act(async () => { dialog!.querySelector("form")!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); });
    await page.settle();
    assert.equal(server.sent[0]!.body.action, "void_payment");
    assert.equal(server.sent[0]!.body.reason, "Typed the wrong amount.");
    assert.match(page.text(), /Recorded part voided\. Record the right amount\./);
  } finally { server.restore(); await page.unmount(); }
});

test("once the funds are in the card is read only: the rows with Open proof, the received facts and the green line; no form and no Funds Received button (#694)", async () => {
  const base = await review("proof_uploaded");
  const page = await mount(paidAnswer(base));
  try {
    assert.equal(page.container.querySelector('form[aria-label="Funds Received"]'), null);
    assert.equal(page.button("Funds Received", page.card()!), undefined);
    assert.match(page.card()?.querySelector("h2")?.textContent ?? "", /Proofs & Payments/);
    const row = page.card()?.querySelector(".ds-payment-row");
    assert.match(row?.textContent ?? "", /First payment/);
    assert.match(row?.textContent ?? "", /Proof uploaded .*·\s*Checked /, "Proof uploaded <time> · Checked <time>");
    assert.match(row?.textContent ?? "", /Received€2,500\.00/, "the amount received");
    assert.match(row?.textContent ?? "", /ChannelAirwallex/);
    assert.ok(page.button("Open proof", page.card()!), "Open proof stays");
    assert.match(page.text(), /Saved · Funds received\. The player is in\./);
  } finally { await page.unmount(); }
});

/** Pick a currency in the money field's menu the way a person does: open it, then choose the option. */
async function pickCurrency(page: Awaited<ReturnType<typeof mount>>, code: string) {
  const trigger = page.card()?.querySelector<HTMLButtonElement>(".ds-money__currency button[role=combobox]");
  assert.ok(trigger, "the currency menu is on the page");
  await act(async () => { trigger.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, ctrlKey: false, pointerType: "mouse" })); });
  await page.settle();
  const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(item => item.textContent?.trim() === code);
  assert.ok(option, `the menu offers ${code}`);
  await act(async () => { option.dispatchEvent(new window.PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" })); option.click(); });
  await page.settle();
}

test("changing the currency refills the amount with that currency's quote, unless staff already typed an amount (#692)", async () => {
  const base = await review("proof_uploaded"), withGbp = { ...base, quotes: [...base.quotes, GBP_QUOTE] };
  const untouched = await mount(withGbp);
  try {
    assert.equal(untouched.field("amount")?.value, "2500.00");
    await pickCurrency(untouched, "GBP");
    assert.equal(untouched.field("amount")?.value, "2100.00", "the GBP quote, in GBP");
    await pickCurrency(untouched, "EUR");
    assert.equal(untouched.field("amount")?.value, "2500.00", "and back");
  } finally { await untouched.unmount(); }
  const typed = await mount(withGbp);
  try {
    await typed.type(typed.field("amount"), "2400.00");
    await pickCurrency(typed, "GBP");
    assert.equal(typed.field("amount")?.value, "2400.00", "an amount staff typed is theirs: it stays");
  } finally { await typed.unmount(); }
});

/** Issue #898: a fetch whose requests wait until the test answers them, so the screen can be read while one runs. */
function heldFetch() {
  const sent: { body: Record<string, unknown> }[] = [], waiting: ((response: Response) => void)[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = ((_url: string, init?: { body?: string }) => { sent.push({ body: JSON.parse(init?.body ?? "{}") }); return new Promise<Response>(resolve => waiting.push(resolve)); }) as typeof fetch;
  const answer = (body: Record<string, unknown>) => act(async () => { waiting.shift()!(new Response(JSON.stringify(body), { status: "error" in body ? 400 : 200, headers: { "content-type": "application/json" } })); await new Promise(resolve => setTimeout(resolve, 20)); });
  return { sent, answer, restore: () => { globalThis.fetch = original; } };
}
const state = (button: Element | undefined) => [button?.getAttribute("aria-disabled"), button?.getAttribute("aria-busy"), (button as HTMLButtonElement | undefined)?.disabled];
/** `assert.ok`, not `equal`: a failed comparison of two DOM nodes prints both and runs out of memory. */
const hasFocus = (element: Element | undefined) => assert.ok(!!element && document.activeElement === element, "the focus is on the button");

test("Funds Received stays busy from the record to the tick: two submits ask once and record once, and nothing else can be pressed (issue #898)", async () => {
  const base = await review("proof_uploaded"), server = heldFetch();
  const page = await mount(base);
  try {
    const form = page.container.querySelector('form[aria-label="Funds Received"]');
    const funds = () => page.button("Funds Received", page.card()!);
    funds()!.focus();
    await page.submit(form);
    await page.submit(form);
    await page.dialog();
    assert.equal(document.querySelectorAll('[role="dialog"]').length, 1, "one question");
    assert.equal(topLoader.state().phase, "idle", "no bar while the page only asks");
    await page.answer("Funds Received");
    await page.settle();
    assert.equal(server.sent.length, 1);
    assert.deepEqual(state(funds()), ["true", "true", false], "off and busy, not natively disabled");
    hasFocus(funds());
    assert.notEqual(topLoader.state().phase, "idle", "the top bar runs");
    assert.equal(page.button("Reject / void")?.disabled, true, "the card's other button waits");
    await page.submit(form);
    assert.equal(server.sent.length, 1, "Enter again sends nothing");
    await server.answer({ review: recordedAnswer(base) });
    assert.deepEqual(server.sent.map(call => call.body.action), ["record_payment", "funds_received"]);
    assert.deepEqual(state(funds()), ["true", "true", false], "still busy between the two requests");
    await server.answer({ review: paidAnswer(base) });
    assert.equal(funds(), undefined, "the card is read only");
    assert.equal(topLoader.state().phase, "idle", "the bar ended");
  } finally { server.restore(); await page.unmount(); }
});

test("a refused record turns Funds Received on again, with the focus on it and the message below (issue #898)", async () => {
  const server = heldFetch();
  const page = await mount(await review("proof_uploaded"));
  try {
    const funds = () => page.button("Funds Received", page.card()!);
    funds()!.focus();
    await page.submit(page.container.querySelector('form[aria-label="Funds Received"]'));
    await page.dialog();
    await page.answer("Funds Received");
    await page.settle();
    await server.answer({ error: "The offer has expired." });
    assert.deepEqual(state(funds()), [null, null, false]);
    hasFocus(funds());
    assert.match(page.text(), /The offer has expired\./);
    assert.equal(topLoader.state().phase, "idle");
  } finally { server.restore(); await page.unmount(); }
});
