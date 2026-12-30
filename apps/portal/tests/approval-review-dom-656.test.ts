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
import { TARGETS } from "../src/lib/approval-review";
import type { PlanChangeApprovalView, PlanVersionView } from "../src/server/plan-change";
import type { PriceRow } from "../src/lib/price-book";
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
// A dialog (Radix Dialog) builds `CustomEvent`s and hands them to the document: they must be happy-dom's own, not Node's.
Object.assign(globalThis, { Event: window.Event, CustomEvent: window.CustomEvent, NodeFilter: window.NodeFilter });
window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() { scrolled.push(this.id); };
const scrolled: string[] = [];
const { createRoot } = await import("react-dom/client");
const { PaymentPlanReview } = await import("../src/components/payment-plan-review");
const { ConfirmProvider } = await import("@fxp/design-system");

/** The review's clock is the seed's clock, so "expired" and "open" mean the same on every day the test runs. */
const NOW = "2026-11-24T02:00:00.000Z", CLOCK = { nowMs: Date.parse(NOW), zone: "UTC" };
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
async function review(state: SeedState, reviewer = true): Promise<PlanReview> {
  const opened = await openPortalDb(), { database } = opened;
  try {
    await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
    await run(database, seedPlayerSql(state, { passwordHash: "hash", now: NOW, offerExpiresOn: "2026-11-30" }));
    return (await planReview(database, seedSubmissionId(state), { id: "lore", reviewer, approver: false }, CLOCK))!;
  } finally { await opened.proxy.dispose(); }
}

type Props = Parameters<typeof PaymentPlanReview>[0];
async function mount(initial: PlanReview, invoicing = false, extra: Partial<Props> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(ConfirmProvider, null, React.createElement(PaymentPlanReview, { initial, invoicing, ...extra }))));
  const rows = () => [...container.querySelectorAll<HTMLButtonElement>("button.ds-disclosure__trigger")];
  const row = (title: string) => rows().find(button => button.querySelector(".ds-disclosure__title")?.textContent === title);
  return {
    container, rows, row,
    text: () => container.textContent ?? "",
    press: async (button: Element | null | undefined) => { assert.ok(button, "the button is on the page"); await act(async () => { (button as HTMLElement).click(); }); },
    unmount: () => act(async () => root.unmount()),
    /** Type into a field the way a person does: through the input event React listens to. */
    type: async (field: Element | null, value: string) => {
      assert.ok(field, "the field is on the page");
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(field instanceof window.HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype, "value")!.set!;
        setter.call(field, value);
        field.dispatchEvent(new window.Event("input", { bubbles: true }));
      });
    },
    submit: async (form: Element | null) => { assert.ok(form, "the form is on the page"); await act(async () => { form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); }); },
    /** Issue #691: the confirmation the page opened (it draws in the document body, outside the page's container; its code loads on the first one). */
    dialog: async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); return document.body.querySelector<HTMLElement>('[role="dialog"]'); },
    answer: async (label: string) => {
      const button = [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(entry => entry.textContent === label);
      assert.ok(button, `the dialog has a ${label} button`);
      await act(async () => { button.click(); });
    },
  };
}
/** A fetch that answers each call from `answers` in order and keeps the requests, so a test reads what the page sent. */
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

test("the rarely used forms are closed rows; pressing a row opens its form and pressing again closes it", async () => {
  const page = await mount(await review("awaiting_payment"));
  try {
    assert.deepEqual(page.rows().map(button => button.querySelector(".ds-disclosure__title")?.textContent), ["Issue a card link", "Set a new offer expiry", "Invite parent"], "Plan terms and Invoices are cards that are always open (issue #690), not closed rows");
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

test("issue #285 (issue #690: a card, always open): Invoices & Letter says no invoice is made with the switch off, and what a waiting VAT decision does", async () => {
  const base = await review("awaiting_payment");
  const off = await mount(base);
  try {
    assert.match(off.text(), /Invoices & Letter/);
    assert.match(off.text(), /Invoicing is off\./, "there is no row to open: the card is the answer");
    assert.doesNotMatch(off.text(), /Its invoices wait for the VAT reviewer/, "no VAT decision waits");
  } finally { await off.unmount(); }
  const waiting = { ...base, vat: { ...base.vat, state: "potential" as const, stateLabel: "Potential VAT", decision: null, decisionLabel: "Not decided" } };
  for (const [invoicing, line] of [[false, /Invoicing is off\./], [true, /No invoice yet\. One is made for each confirmed receipt/]] as const) {
    const page = await mount(waiting, invoicing);
    try {
      assert.match(page.text(), /Its invoices wait for the VAT reviewer's tick in Approvals, VAT tab\./, "a VAT decision waits");
      assert.match(page.text(), invoicing ? /Invoicing on · Potential VAT · Not decided/ : /Invoicing off · Potential VAT · Not decided/);
      assert.match(page.text(), line);
      assert.doesNotMatch(page.text(), invoicing ? /Invoicing is off/ : /One is made for each confirmed receipt/);
    } finally { await page.unmount(); }
  }
});

test("awaiting payment with the offer open: the summary says who has to act and offers no button, and the expiry row does not promise to open an expired offer", async () => {
  const page = await mount(await review("awaiting_payment"));
  try {
    assert.equal(page.container.querySelector("button[data-next-action]"), null);
    assert.match(page.text(), /Next actionWaiting for the player to pay\./);
    assert.equal(page.row("Set a new offer expiry")?.querySelector(".ds-disclosure__summary")?.textContent, "Give the player more time to pay");
  } finally { await page.unmount(); }
});

test("an expired offer: the next action opens the expiry form, scrolls to it and moves focus into its first field", async () => {
  const page = await mount(await review("expired"));
  try {
    const button = page.container.querySelector<HTMLButtonElement>("button[data-next-action]");
    assert.equal(button?.textContent, "Set a new expiry date");
    assert.match(page.text(), /The offer expired\. The player cannot pay\./);
    assert.equal(page.row("Set a new offer expiry")?.querySelector(".ds-disclosure__summary")?.textContent, "Open an expired offer again");
    assert.equal(page.row("Set a new offer expiry")?.getAttribute("aria-expanded"), "false");
    scrolled.length = 0;
    await page.press(button);
    assert.equal(page.row("Set a new offer expiry")?.getAttribute("aria-expanded"), "true", "the form it names is open");
    assert.deepEqual(scrolled, ["review-adjust"], "and the page scrolled to the card that holds it");
    const form = page.container.querySelector('form[aria-label="New expiry date"]');
    assert.ok(form?.contains(document.activeElement), "focus is inside the form that opened, not left on the button that was pressed");
  } finally { await page.unmount(); }
});

test("a proof waits: the next action scrolls to the proofs card and no form is opened by it", async () => {
  const page = await mount(await review("proof_uploaded"));
  try {
    const button = page.container.querySelector<HTMLButtonElement>("button[data-next-action]");
    assert.equal(button?.textContent, "Review");
    assert.match(page.text(), /Verify proof & confirm deposit/, "the tile says what to do; the button only leads to the card");
    scrolled.length = 0;
    await page.press(button);
    assert.deepEqual(scrolled, ["review-proofs"]);
    assert.ok(page.container.querySelector("#review-proofs"), "the anchor is on the page");
  } finally { await page.unmount(); }
});

/* ---- The review of PR #666 ---- */
const BOOK: PriceRow[] = [{ id: "pr-1", listId: "l1", listName: "Test list", program: "two_window", fullMinor: 250000, firstMinor: 160000, secondMinor: 90000, archived: false }];
const version = (n: number, current: boolean): PlanVersionView => ({ version: n, at: "2026-11-24T03:00:00Z", by: "Kaz Closer", current, voided: !current, letterStored: true, program: "Two Window", payment: "Full", investment: "€2,500.00" });
const WAITING: PlanChangeApprovalView = { id: "ap1", from: { program: "Two Window", payment: "Full", investment: "€2,500.00" }, to: { program: "Two Window", payment: "Split", investment: "€2,600.00" },
  fromTotal: "€2,500.00", toTotal: "€2,600.00", requestedBy: "Kaz Closer", requestedAt: "2026-11-24T01:00:00Z" };
const buttonNamed = (page: Awaited<ReturnType<typeof mount>>, text: string) => [...page.container.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === text);

test("blocker: a plan change that waits for the funds approver is on the page, with the decision as the next action, without opening Change plan", async () => {
  const base = { ...(await review("awaiting_payment")), approver: true };
  const fetcher = fakeFetch({ ok: true, version: 2, letterStored: true, review: base, versions: [version(2, true), version(1, false)], approval: null });
  const page = await mount(base, false, { planChange: { book: BOOK, versions: [], approval: WAITING } });
  try {
    assert.match(page.text(), /Next actionA plan change waits for your decision\./);
    const next = page.container.querySelector<HTMLButtonElement>("button[data-next-action]");
    assert.equal(next?.textContent, "Decide on the plan change");
    assert.equal(page.row("Change plan")?.getAttribute("aria-expanded"), "false", "the Change plan dialog is closed");
    assert.equal(document.querySelector('[role="dialog"]'), null, "and no dialog is open");
    const card = page.container.querySelector("#review-plan-approval");
    assert.ok(card?.querySelector('[aria-label="Change waiting for approval"]'), "the waiting change is a card on the page");
    assert.match(card?.textContent ?? "", /Kaz Closer asked to move this plan from paying in full to a split/);
    assert.ok(card?.closest("#review-needs-action"), "the approver finds it in the zone of what waits for them");
    assert.equal(page.row("Change plan")?.querySelector(".ds-disclosure__summary")?.textContent, "A change waits for the funds approver");
    scrolled.length = 0;
    await page.press(next);
    assert.deepEqual(scrolled, ["review-plan-approval"]);
    assert.ok(card?.contains(document.activeElement), "focus moved to the card the button named");
    await page.press(buttonNamed(page, "Approve and send the letter"));
    assert.deepEqual(fetcher.sent.map(call => [call.url, call.body.decision]), [["/api/approvals/seed-sub-awaiting-payment/plan-change/approval", "approve"]]);
    assert.match(page.container.querySelector("#review-plan-approval")?.textContent ?? "", /Approved\. Version 2 is the current plan, with its new letter/, "the result stays on the card");
    assert.equal(page.container.querySelector('[aria-label="Change waiting for approval"]'), null, "the waiting change is gone");
    assert.match(page.text(), /Next actionWaiting for the player to pay\./, "and the next action moves on");
  } finally { fetcher.restore(); await page.unmount(); }
});

test("a plan change waits and the viewer is not the approver: the card is with the plan, with no decision buttons, and the next action says who decides", async () => {
  const base = { ...(await review("awaiting_payment")), approver: false };
  const page = await mount(base, false, { planChange: { book: BOOK, versions: [], approval: WAITING } });
  try {
    assert.match(page.text(), /Next actionA plan change waits for the funds approver\./);
    assert.equal(page.container.querySelector<HTMLButtonElement>("button[data-next-action]")?.textContent, "See the request");
    const card = page.container.querySelector("#review-plan-approval");
    assert.ok(card && !card.closest("#review-needs-action"), "not in the zone of what waits for the viewer");
    assert.equal(buttonNamed(page, "Approve and send the letter"), undefined);
    assert.equal(buttonNamed(page, "Decline"), undefined);
  } finally { await page.unmount(); }
});

test("two Change plan saves in a row: the second names the newest version and keeps the first change, though the page loaded the old plan", async () => {
  const base = { ...(await review("awaiting_payment")), priceRowId: "pr-1" };
  const fetcher = fakeFetch(
    { ok: true, version: 2, letterStored: true, review: base, versions: [version(2, true), version(1, false)], approval: null },
    { ok: true, version: 3, letterStored: true, review: base, versions: [version(3, true), version(2, false), version(1, false)], approval: null });
  const page = await mount(base, false, { planChange: { book: BOOK, versions: [], approval: null } });
  const form = () => document.querySelector('form[aria-label="Change plan"]');
  const amount = () => document.querySelector<HTMLInputElement>('input[name="customAmount"]');
  try {
    await page.press(page.row("Change plan"));
    assert.ok(form(), "the dialog shows the form");
    await page.type(amount(), "1500");
    await page.submit(form());
    assert.equal(fetcher.sent[0]!.body.planVersion, 1);
    assert.equal(fetcher.sent[0]!.body.customAmount, "1500");
    assert.equal(form(), null, "the dialog folded shut after the save");
    assert.match(page.text(), /Version 2 saved with its new letter/, "the result is under the row");
    await page.press(page.row("Change plan"));
    assert.equal(amount()?.value, "1500", "the form starts from the first change, not from the plan the page loaded");
    assert.match(document.body.textContent ?? "", /Version 2.*Current.*Version 1.*Voided/s, "the version list is the new one");
    await page.submit(form());
    assert.equal(fetcher.sent[1]!.body.planVersion, 2, "the second save names the newest version, so the server does not answer 409");
    assert.equal(fetcher.sent[1]!.body.customAmount, "1500", "and keeps the first change");
    assert.equal(fetcher.sent[1]!.body.priceRowId, "pr-1");
  } finally { fetcher.restore(); await page.unmount(); }
});

test("a saved letter that failed: reopening Change plan offers Make the letter again", async () => {
  const base = await review("awaiting_payment");
  const noLetter = { ...version(2, true), letterStored: false };
  const fetcher = fakeFetch({ ok: true, version: 2, letterStored: false, review: base, versions: [noLetter, version(1, false)], approval: null });
  const page = await mount(base, false, { planChange: { book: BOOK, versions: [], approval: null } });
  try {
    await page.press(page.row("Change plan"));
    await page.submit(document.querySelector('form[aria-label="Change plan"]'));
    assert.match(page.text(), /Version 2 saved, but its letter PDF could not be made/);
    await page.press(page.row("Change plan"));
    assert.ok([...document.querySelectorAll("button")].some(button => button.textContent === "Make the letter again"));
  } finally { fetcher.restore(); await page.unmount(); }
});

const INVITE = { email: null, status: null, linked: false, canResend: false, canInvite: true, canRemove: false, flag: null };
async function invitable() {
  const base = await review("awaiting_payment");
  return { ...base, login: { ...base.login, player: { ...base.login.player, canResend: true }, parent: INVITE } };
}

test("Invite parent has its own result: with a resendable login and the form open, an error shows once, in the form", async () => {
  const fetcher = fakeFetch({ error: "That email already belongs to a staff account." });
  const page = await mount(await invitable());
  try {
    await page.press(page.row("Invite parent"));
    await page.type(page.container.querySelector('input[name="parentEmail"]'), "parent@example.test");
    await page.submit(page.container.querySelector('form[aria-label="Invite parent"]'));
    assert.equal(page.text().split("already belongs to a staff account").length - 1, 1, "one message, not one under the login buttons and one in the form");
    assert.ok(page.container.querySelector('form[aria-label="Invite parent"]')?.textContent?.includes("already belongs"), "it sits under the button that caused it");
  } finally { fetcher.restore(); await page.unmount(); }
});

test("a saved inline form folds shut and focus goes back to its row, with the result under the row", async () => {
  const base = await invitable();
  const fetcher = fakeFetch({ review: base, message: "Invitation sent to the parent." });
  const page = await mount(base);
  try {
    await page.press(page.row("Invite parent"));
    const email = page.container.querySelector<HTMLInputElement>('input[name="parentEmail"]');
    await page.type(email, "parent@example.test");
    email?.focus();
    await page.submit(page.container.querySelector('form[aria-label="Invite parent"]'));
    assert.equal(page.container.querySelector('form[aria-label="Invite parent"]'), null, "the form folded shut");
    assert.ok(document.activeElement === page.row("Invite parent"), "focus is on the row's button, not lost on the page");
    assert.equal(page.text().split("Invitation sent to the parent.").length - 1, 1, "the result shows once, under the row");
  } finally { fetcher.restore(); await page.unmount(); }
});

test("Invite parent succeeds: the parent is now linked, the row goes, and the result and focus stay in the Logins card", async () => {
  const base = await invitable();
  const linked = { ...base, login: { ...base.login, parent: { ...INVITE, email: "parent@example.test", status: "invited", linked: true, canInvite: false, canRemove: true, canResend: true } } };
  const fetcher = fakeFetch({ review: linked, message: "Invitation sent to the parent." });
  const page = await mount(base);
  try {
    await page.press(page.row("Invite parent"));
    const email = page.container.querySelector<HTMLInputElement>('input[name="parentEmail"]');
    await page.type(email, "parent@example.test");
    email?.focus();
    await page.submit(page.container.querySelector('form[aria-label="Invite parent"]'));
    assert.equal(page.row("Invite parent"), undefined, "a linked parent has no invite row any more");
    const logins = page.container.querySelector("#review-logins");
    assert.match(logins?.textContent ?? "", /Invitation sent to the parent\./, "the result is in the Logins card");
    assert.equal(page.text().split("Invitation sent to the parent.").length - 1, 1, "and shows once");
    assert.match(logins?.textContent ?? "", /parent@example\.test · Invited, password not set yet/, "the row shows the linked parent");
    assert.ok(buttonNamed(page, "Remove parent"), "with the buttons for a linked parent");
    assert.ok(document.activeElement === logins, "focus is on the Logins card, not dropped to the page");
  } finally { fetcher.restore(); await page.unmount(); }
});

test("a new expiry saved on an expired offer opens it: the next action and the expiry row follow without a reload", async () => {
  const fetcher = fakeFetch({ ok: true, offerExpiresOn: "2026-12-30", offerDeadlineAt: null });
  const page = await mount(await review("expired"));
  try {
    assert.match(page.text(), /The offer expired\. The player cannot pay\./);
    await page.press(page.container.querySelector("button[data-next-action]"));
    const form = page.container.querySelector('form[aria-label="New expiry date"]');
    await page.press(form?.querySelector("button.ds-date-picker") ?? null);
    await page.press([...document.querySelectorAll<HTMLButtonElement>("button")].find(button => /^\d+$/.test(button.textContent ?? "") && !button.disabled));
    await page.submit(page.container.querySelector('form[aria-label="New expiry date"]'));
    assert.equal(fetcher.sent[0]!.url, "/api/approvals/seed-sub-expired/expiry");
    assert.match(page.text(), /New expiry date saved\./, "the result is under the row");
    assert.match(page.text(), /Next actionWaiting for the player to pay\./, "the offer is open again, so the player is the one being waited for");
    assert.doesNotMatch(page.text(), /The offer expired/);
    assert.equal(page.container.querySelector("button[data-next-action]"), null, "and there is no button to set a date");
    assert.equal(page.row("Set a new offer expiry")?.querySelector(".ds-disclosure__summary")?.textContent, "Give the player more time to pay");
  } finally { fetcher.restore(); await page.unmount(); }
});

/** A custom split nobody has approved yet: the approver decides on what the plan terms list, so they must be in front of them. */
const SPLIT = { custom: true, approvedAt: null, declinedAt: null, declineReason: null, first: "€1,000.00", second: "€1,500.00", dueText: "10 January 2027", schedule: [], nextSeq: 2 };
test("a split or custom price waits for a decision: Plan terms is open and lists every amount, date and instalment the approver decides on", async () => {
  const base = await review("awaiting_payment");
  const waiting = { ...base, price: "€2,500.00", amountDue: "€1,000.00", priceList: "Test list", priceOverride: true, paymentOption: "split", split: SPLIT };
  const page = await mount(waiting);
  try {
    assert.ok(page.container.querySelector('section[aria-labelledby] [aria-label="Plan terms"]'), "the terms are a card that is always open (issue #690): nothing to press");
    for (const line of [/Payment optionCustom|Payment optionSplit/, /First amount\s*€1,000\.00/, /Second amount\s*10 January 2027/, /Price\s*€2,500\.00/, /Price list\s*Test list · custom amount, needs approval/]) assert.match(page.text(), line);
    assert.ok(page.container.querySelector("#review-split"), "next to the decision");
  } finally { await page.unmount(); }
  const dated = await mount({ ...waiting, split: { ...SPLIT, schedule: [{ seq: 1, amount: "€900.00", dueOn: "2026-12-01" }, { seq: 2, amount: "€1,600.00", dueOn: "2027-02-01" }] } });
  try {
    assert.match(dated.text(), /Payment optionCustom/);
    assert.match(dated.text(), /Instalment 1\s*€900\.00 by December 1, 2026/);
    assert.match(dated.text(), /Instalment 2\s*€1,600\.00 by February 1, 2027/);
  } finally { await dated.unmount(); }
  const decided = await mount({ ...waiting, split: { ...SPLIT, approvedAt: "2026-11-24T03:00:00Z" } });
  try { assert.doesNotMatch(decided.text(), /Needs action/, "once decided the approval card says Approved"); assert.match(decided.container.querySelector("#review-split")?.textContent ?? "", /Approved/); } finally { await decided.unmount(); }
});

test("Issue a card link succeeds: its row goes, and focus lands on the Card link card that holds the link", async () => {
  const base = await review("awaiting_payment");
  const link = { id: "l1", open: true, invoiceUrl: "https://shop.example.test/invoice/1", price: "€2,500.00", reason: "Card agreed on the call", issuedBy: "Lore", issuedAt: "2026-11-24T03:00:00Z", cancelledAt: null, closedAt: null };
  const sent = { ...base, status: "card_link_sent", statusLabel: "Card link sent", canIssueCardLink: false, cardLinks: [link] };
  const fetcher = fakeFetch({ ok: true, review: sent });
  const page = await mount({ ...base, canIssueCardLink: true });
  try {
    await page.press(page.row("Issue a card link"));
    await page.type(page.container.querySelector('input[name="cardLinkUrl"]'), "https://shop.example.test/invoice/1");
    await page.type(page.container.querySelector('textarea'), "Card agreed on the call");
    await page.submit(page.container.querySelector('form[aria-label="Issue card link"]'));
    const asked = await page.dialog();
    assert.match(asked?.textContent ?? "", /Issue a card link at .+, paid in full\?The player is told by email\.CancelIssue card link/, "the page asks first, with the action named on the button");
    assert.deepEqual(fetcher.sent, [], "nothing is sent before the answer");
    await page.answer("Issue card link");
    assert.equal(fetcher.sent[0]!.body.action, "issue_card_link");
    assert.equal(page.row("Issue a card link"), undefined, "the row is gone");
    const card = page.container.querySelector("#review-card-link");
    assert.match(card?.textContent ?? "", /Card agreed on the call/);
    assert.ok(document.activeElement === card, "focus is on the Card link card");
  } finally { fetcher.restore(); await page.unmount(); }
});

test("the section navigation moves focus to the section it scrolled to", async () => {
  const page = await mount(await review("awaiting_payment"));
  try {
    scrolled.length = 0;
    const link = [...page.container.querySelectorAll<HTMLAnchorElement>("nav a")].find(item => item.textContent === "Player");
    await page.press(link);
    assert.deepEqual(scrolled, ["review-player"]);
    const section = page.container.querySelector("#review-player");
    assert.ok(document.activeElement === section, "focus is on the section, so the next Tab starts inside it");
    assert.equal(section?.getAttribute("tabindex"), "-1", "reachable by script, not an extra Tab stop");
  } finally { await page.unmount(); }
});

test("the plan terms are a card that is always open (issue #690): the facts, the locked rates strip and, as the pill, whether the terms were accepted", async () => {
  for (const state of ["awaiting_payment", "proof_uploaded"] as const) {
    const page = await mount(await review(state));
    try {
      assert.match(page.text(), /Plan Terms & Locked Rates/);
      assert.match(page.text(), /Settlement currency/, `${state}: the terms are on the page without a press`);
      assert.match(page.text(), /Locked rates \(per 1 EUR\)/);
      assert.match(page.text(), /Terms accepted [A-Z][a-z]+ \d+|Terms not accepted yet/, "the pill");
      assert.equal(page.rows().some(button => button.textContent?.includes("Plan terms")), false, "and no row to open");
    } finally { await page.unmount(); }
  }
});

test("Plan terms lists the Full price only where it differs from the agreed price the summary shows as the amount due", async () => {
  const base = await review("awaiting_payment");
  const same = await mount(base);
  try {
    assert.doesNotMatch(same.text(), /Full price/, "each fact once: the amount due in the summary is the price");
  } finally { await same.unmount(); }
  const listed = await mount({ ...base, standardPrice: "€3,000.00" });
  try {
    assert.match(listed.text(), /Full price[\s\S]*?€3,000\.00/, "a program price above the agreed one is still listed");
  } finally { await listed.unmount(); }
});

test("issue #391: the fully paid date is a row of the Plan terms, labelled Fully paid, never Club outreach started", async () => {
  const page = await mount({ ...(await review("funds_received")), clubOutreachStartedAt: "2026-11-20T09:00:00.000Z" });
  try {
    assert.match(page.text(), /Fully paid\s*November 20, 2026/, "label Fully paid, value the date (issue #694: not the words twice)");
    assert.doesNotMatch(page.text(), /Fully paid\s*Fully paid/);
    assert.doesNotMatch(page.text(), /club outreach/i);
  } finally { await page.unmount(); }
});

test("every anchor in TARGETS is an element the page renders (one mount per state that shows them)", async () => {
  const found = new Set<string>();
  const base = await review("proof_uploaded");
  const states: PlanReview[] = [
    await review("awaiting_payment"),
    { ...base, split: { custom: true, approvedAt: null, declinedAt: null, schedule: [], first: "", second: "", dueText: "", nextSeq: 1, declineReason: null } as unknown as PlanReview["split"], welcomeFailedAt: "2026-11-24T03:00:00Z",
      ghlFailed: [{ depositId: "d1", amount: "€10.00", paidOn: "2026-11-24", state: "failed", message: "GHL did not answer." } as PlanReview["ghlFailed"][number]] },
    await review("card_requested"),
    await review("second_proof_uploaded"),
  ];
  for (const state of states) {
    const page = await mount(state, false, { planChange: { book: BOOK, versions: [], approval: WAITING } });
    try { for (const target of Object.values(TARGETS)) if (page.container.querySelector(`#${target.anchor}`)) found.add(target.anchor); } finally { await page.unmount(); }
  }
  for (const [name, target] of Object.entries(TARGETS)) assert.ok(found.has(target.anchor), `${name}: #${target.anchor} is on the page for some state`);
});

/** Issue #898: a fetch whose requests wait until the test answers them, so the screen can be read while one runs. */
function heldFetch() {
  const sent: string[] = [], waiting: ((response: Response) => void)[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = ((url: string) => { sent.push(String(url)); return new Promise<Response>(resolve => waiting.push(resolve)); }) as typeof fetch;
  const answer = (body: Record<string, unknown>) => act(async () => { waiting.shift()!(new Response(JSON.stringify(body), { status: "error" in body ? 400 : 200, headers: { "content-type": "application/json" } })); await new Promise(resolve => setTimeout(resolve, 20)); });
  return { sent, answer, restore: () => { globalThis.fetch = original; } };
}
const off = (button: Element | null | undefined) => button?.getAttribute("aria-disabled") === "true" && button.getAttribute("aria-busy") === "true" && !(button as HTMLButtonElement).disabled;
const named = (container: ParentNode, label: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === label);
/** `assert.ok`, not `equal`: a failed comparison of two DOM nodes prints both and runs out of memory. */
const hasFocus = (element: Element | null | undefined) => assert.ok(!!element && document.activeElement === element, "the focus is on the button");

test("a card's button: two fast presses send one request; it alone is busy and the others wait; a refusal turns it on with the focus on it (issue #898)", async () => {
  const server = heldFetch();
  const page = await mount(await review("card_requested"));
  try {
    const first = () => named(page.container, "Contact first"), other = () => named(page.container, "Return to bank transfer");
    first()!.focus();
    await act(async () => { first()!.click(); first()!.click(); });
    assert.equal(server.sent.length, 1);
    assert.ok(off(first()), "off and busy, not natively disabled");
    assert.equal(other()?.disabled, true, "the other button waits");
    assert.equal(other()?.getAttribute("aria-busy"), null, "only the pressed one is busy");
    await server.answer({ error: "The request was already closed." });
    assert.equal(first()?.getAttribute("aria-disabled"), null);
    assert.equal(other()?.disabled, false);
    hasFocus(first());
    assert.match(page.text(), /The request was already closed\./);
  } finally { server.restore(); await page.unmount(); }
});

test("Set new expiry date and Save billing details: Enter twice sends one request, and the button is off until the answer (issue #898)", async () => {
  const server = heldFetch(), base = await review("awaiting_payment");
  const page = await mount({ ...base, canEditBilling: true });
  try {
    await page.press(page.row("Set a new offer expiry"));
    const expiry = page.container.querySelector('form[aria-label="New expiry date"]')!;
    const save = () => named(expiry, "Set new expiry date");
    await act(async () => { for (let press = 0; press < 2; press++) expiry.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); });
    assert.equal(server.sent.length, 1);
    assert.ok(off(save()));
    await server.answer({ error: "Choose a later date." });
    assert.equal(save()?.getAttribute("aria-disabled"), null);

    await page.press(named(page.container, "Edit billing details"));
    const modal = await page.dialog();
    const billing = modal!.querySelector('form[aria-label="Edit billing details"]')!;
    await act(async () => { for (let press = 0; press < 2; press++) billing.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); });
    assert.equal(server.sent.length, 2, "one request for the billing details");
    assert.ok(off(named(billing, "Saving…")));
    assert.equal(named(billing, "Cancel")?.disabled, true);
    await server.answer({ review: base });
    assert.equal(document.querySelector('[role="dialog"]'), null, "saved, the window closed");
  } finally { server.restore(); await page.unmount(); }
});
