import assert from "node:assert/strict";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import type { PriceRow } from "../src/lib/price-book";

/*
 * Issue #705: the Onboard Player form in a DOM (happy-dom), for the tests of its Edit modals, the error routing and the payload. The page is the real `OnboardingForm`; the server is
 * a fake that answers the three requests the form makes (the case study list, the lead and the save) and keeps what the form sent. Fictional data only.
 */
export const window = new Window({ url: "https://portal.test/onboarding" });
// React decides at load whether the browser has `input` events: the document must exist before react-dom is imported.
Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(window.document, { oninput: null });
// Radix reads the DOM classes and a few functions from the global scope: copy what Node does not have.
for (const name of Object.getOwnPropertyNames(window)) {
  const value = (window as unknown as Record<string, unknown>)[name];
  if (name in globalThis || typeof value !== "function") continue;
  if (/^[A-Z]/.test(name) || ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].includes(name)) Object.assign(globalThis, { [name]: /^[A-Z]/.test(name) ? value : (value as (...args: unknown[]) => unknown).bind(window) });
}
Object.assign(globalThis, { Event: window.Event, CustomEvent: window.CustomEvent, NodeFilter: window.NodeFilter, KeyboardEvent: window.KeyboardEvent, localStorage: window.localStorage, location: window.location, matchMedia: window.matchMedia.bind(window) });
window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() { /* no layout here */ };
const { createRoot } = await import("react-dom/client");
const { OnboardingForm } = await import("../src/components/onboarding-form");
const { ConfirmProvider } = await import("@fxp/design-system");

export const TODAY = "2026-12-21";
/** A Price Book list with one program each, in euros (the prices the page shows read from it). */
export const BOOK: PriceRow[] = [
  { id: "pr-one", listId: "pl-test", listName: "Test list", program: "one_window", fullMinor: 160000, firstMinor: 100000, secondMinor: 70000, archived: false },
  { id: "pr-two", listId: "pl-test", listName: "Test list", program: "two_window", fullMinor: 250000, firstMinor: 150000, secondMinor: 120000, archived: false },
];

export type Sent = { url: string; method: string; form?: FormData };
export type Server = { sent: Sent[]; restore: () => void };

/** The lead the fake server returns for a pick: every field the closer would otherwise type. */
export const LEAD = {
  id: "lead-1", firstName: "Ana", lastName: "Player", email: "ana.player@example.test", phoneCountry: "gb", whatsappNational: "7700900123", country: "GB", dateOfBirth: "2001-04-05",
  passports: "IT", positions: "CM, LW", level: "Entry Semi Pro", levelDetail: "", unmapped: { positions: [], passports: [] },
  goals: { goalMove: "first_abroad", goalMoveOther: "", goalPurposes: "regular_minutes,get_seen", goalPurposeOther: "", targetRegions: "target_nordics,target_western_europe", struggles: "no_mens_minutes,no_network", struggleOther: "" },
};

/**
 * A fetch that answers the form's requests: the case studies for a route and package, the lead, the contact search and the save. `save` is the answer to the POST (default: saved).
 */
export type CaseStudies = { choices: { id: string; name: string; text: string; match: boolean }[]; preselect: string };
export function fakeServer(options: { lead?: Record<string, unknown>; /** The lead's answer waits for this. */ leadAfter?: Promise<unknown>; /** Issue #792: the lead's own answers. */ application?: unknown[]; save?: { status: number; body: Record<string, unknown> }; /** The case studies for a route (default: one story, `cs-1`). */ caseStudies?: (route: string) => CaseStudies } = {}): Server {
  const sent: Sent[] = [], original = globalThis.fetch;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  globalThis.fetch = (async (input: string | URL | Request, init?: { method?: string; body?: unknown }) => {
    const url = String(input), method = init?.method ?? "GET";
    sent.push({ url, method, form: init?.body instanceof FormData ? init.body : undefined });
    if (url.includes("/api/onboarding/case-studies")) return json(options.caseStudies?.(new URL(url, "https://portal.test").searchParams.get("route") ?? "") ?? { choices: [{ id: "cs-1", name: "Robert", text: "Signed in Spain.", match: true }], preselect: "cs-1" });
    if (url.includes("/api/onboarding/contacts/lead")) {
      await options.leadAfter;
      // As the server: the region keys only for a form that asks for today's (issue #790).
      const lead = (options.lead ?? LEAD) as { goals?: Record<string, unknown> };
      return json({ lead: url.includes("regions=target") ? lead : { ...lead, goals: { ...lead.goals, targetRegions: undefined } }, application: options.application ?? [] });
    }
    if (url.includes("/api/onboarding/contacts/")) return json({ matches: [{ id: "lead-1", firstName: "Ana", lastName: "Player", email: "ana.player@example.test", phone: "" }] });
    if (url === "/api/onboarding" && method === "POST") return json(options.save?.body ?? { ok: true, id: "sub-1" }, options.save?.status ?? 200);
    return json({});
  }) as typeof fetch;
  return { sent, restore: () => { globalThis.fetch = original; } };
}

/** Mount the form (the new flow unless said otherwise) and hand back what a person does with it. */
export async function mount(props: Record<string, unknown> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(ConfirmProvider, null, React.createElement(OnboardingForm, { newFlow: true, businessToday: TODAY, book: BOOK, ...props } as never))));
  const settle = (ms = 25) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
  await settle();
  const page = {
    container, settle,
    form: () => container.querySelector<HTMLFormElement>("form.form-sections")!,
    section: (id: string) => container.querySelector<HTMLElement>(`#${id}`)!,
    /** The modal on the page, or null. It draws in the document body. */
    dialog: () => document.body.querySelector<HTMLElement>('[role="dialog"]'),
    field: (name: string, within: ParentNode = document.body) => within.querySelector<HTMLInputElement>(`input[name="${name}"], textarea[name="${name}"]`),
    button: (label: string, within: ParentNode = document.body) => [...within.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.trim() === label),
    text: (within: ParentNode = container) => (within as HTMLElement).textContent ?? "",
    press: async (button: Element | null | undefined) => { assert.ok(button, "the button is on the page"); await act(async () => { (button as HTMLElement).click(); }); await settle(); },
    type: async (field: Element | null, value: string) => {
      assert.ok(field, "the field is on the page");
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(field instanceof window.HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype, "value")!.set!;
        setter.call(field, value);
        field.dispatchEvent(new window.Event("input", { bubbles: true }));
      });
    },
    /** Tick or untick a checkbox. */
    tick: async (name: string, on: boolean) => {
      const box = page.field(name);
      assert.ok(box, `the ${name} tick is on the page`);
      if (box.checked !== on) await act(async () => { box.click(); });
    },
    /** Tick or untick one checkbox of a group by the group's name and the box's value. */
    tickValue: async (name: string, value: string, on: boolean) => {
      const box = [...document.body.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"]`)].find(item => item.value === value);
      assert.ok(box, `the ${name} group offers ${value}`);
      if (box.checked !== on) await act(async () => { box.click(); });
    },
    /** Press the option of a segmented or tile choice by the field's name and the option's value; a dropdown of that name (the old form's) is chosen by the option's text. */
    choose: async (name: string, value: string) => {
      const radio = [...document.body.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${name}"]`)].find(item => item.value === value);
      const button = radio?.closest(".choice-item")?.querySelector<HTMLButtonElement>('[role="radio"]');
      if (button) { await act(async () => { button.click(); }); await settle(); return; }
      const option = document.body.querySelector<HTMLOptionElement>(`select[name="${name}"] option[value="${value}"]`);
      assert.ok(option, `the ${name} choice offers ${value}`);
      await page.pick(name, option.textContent!.trim());
    },
    /** Run `work` inside the Edit modal that `opener` opens; where the page has no such button (the old form) the fields are on the page and `work` runs there. */
    withModal: async (opener: string, work: () => Promise<void>) => {
      const button = page.button(opener);
      if (!button) { await work(); return; }
      await page.press(button);
      await work();
      await page.press(page.button("Save changes", page.dialog()!));
    },
    /** Choose an option of a dropdown by the field's name and the option's visible text. */
    pick: async (name: string, label: string) => {
      const trigger = document.body.querySelector<HTMLSelectElement>(`select[name="${name}"]`)?.parentElement?.querySelector<HTMLButtonElement>('button[role="combobox"]');
      assert.ok(trigger, `the ${name} menu is on the page`);
      await act(async () => { trigger.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, ctrlKey: false, pointerType: "mouse" })); });
      await settle();
      const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(item => item.textContent?.trim() === label);
      assert.ok(option, `the ${name} menu offers ${label}`);
      await act(async () => { option.dispatchEvent(new window.PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" })); option.click(); });
      await settle();
    },
    escape: async () => {
      await act(async () => {
        const target = document.activeElement ?? document.body;
        target.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
      });
      await settle();
    },
    /** A click on the dark area outside the modal. */
    backdrop: async () => {
      const overlay = document.body.querySelector<HTMLElement>(".modal__backdrop");
      assert.ok(overlay, "the modal has a backdrop");
      // A click is the press, the release and the click on the same element, as a person makes it.
      await act(async () => {
        overlay.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
        overlay.dispatchEvent(new window.PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
        overlay.click();
      });
      await settle(40);
    },
    /** Find a lead by typing in "Find the lead" and press the match: the form fills from the fake server's lead. */
    pickLead: async (text = "Ana") => {
      await page.type(page.field("leadSearch"), text);
      await settle(1150);
      const match = [...document.body.querySelectorAll<HTMLElement>('.email-lookup [role="option"]')].find(item => item.textContent?.includes("Ana Player"));
      assert.ok(match, "the lookup offers the lead");
      await act(async () => { match.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 })); });
      await settle(80);
    },
    submit: async () => { await act(async () => { page.form().dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); }); await settle(40); },
    unmount: async () => { await act(async () => root.unmount()); container.remove(); window.localStorage.clear(); },
  };
  return page;
}
export type Page = Awaited<ReturnType<typeof mount>>;

/** The request the form made to save: the answers and the setup it sent (parsed), and `from` for a correction. Null when none was made. */
export function savedBody(server: Server) {
  const request = [...server.sent].reverse().find(item => item.method === "POST" && item.url === "/api/onboarding");
  if (!request?.form) return null;
  const text = (name: string) => { const value = request.form!.get(name); return typeof value === "string" ? value : null; };
  return { answers: JSON.parse(text("answers") ?? "null") as Record<string, unknown>, setup: text("setup") === null ? null : JSON.parse(text("setup")!) as Record<string, unknown>, from: text("from"), fields: [...request.form.keys()] };
}

export type Scenario = "full" | "split" | "custom" | "minor" | "other";
/** The lead the fake server returns for a scenario: a player under 18 for `minor`, the usual lead otherwise. */
export const scenarioLead = (scenario: Scenario): Record<string, unknown> => (scenario === "minor" ? { ...LEAD, dateOfBirth: "2010-05-05" } : LEAD);

/** Press a day in the date picker of the hidden input `name` (the picker's trigger is its sibling). */
async function pickDate(page: Page, name: string, iso: string) {
  const hidden = document.body.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`);
  assert.ok(hidden, `the ${name} date is on the page`);
  await page.press(hidden.parentElement!.querySelector<HTMLButtonElement>("button.ds-date-picker") ?? hidden.parentElement!.querySelector<HTMLButtonElement>("button"));
  const cell = document.body.querySelector<HTMLElement>(`[data-day="${iso}"]`);
  assert.ok(cell, `the picker offers ${iso}`);
  await page.press(cell.querySelector("button") ?? cell);
}
/** The old form asks for the why lines; the new one writes the first fitting line itself. Either way the first line is the one sent. */
async function firstWhys(page: Page) {
  for (const name of ["window1Why", "window2Why"]) {
    const select = document.body.querySelector<HTMLSelectElement>(`select[name="${name}"]`);
    const first = [...(select?.options ?? [])].find(option => option.value);
    if (first) await page.choose(name, first.value);
  }
}
/** The pathway answers the calls without their own share: not in the EU, undecided, window 1 Early 2027 and window 2 at a higher level. */
async function plainPathway(page: Page) {
  await page.choose("euHome", "no");
  await page.choose("commitment", "undecided");
  await page.choose("window1", "2027-01"); await page.choose("window1Level", "Entry Semi Pro");
  await page.choose("window2Level", "Semi Pro");
  await firstWhys(page);
  await page.settle(150);
}

/**
 * A closer's calls, as the same list of steps for the old form and the new one (the steps name the fields, and `choose` and `withModal` find the control each form draws).
 * - `full`: the lead, Two Window at its full price, the player pays.
 * - `split`: Two Window split in two, a parent pays, a 7 day deadline, a proven spender, other goals.
 * - `custom`: a custom amount of 2,000 with a split of 1,200 and 800, and a custom onboard-by date. The amount is typed with spaces and a comma, then left (the old form tidies it when the box loses focus).
 * - `minor`: a player under 18, so a parent pays: the payer's name and email typed with spare spaces and capitals.
 * - `other`: one program in full, someone else pays, and the letter edited (route changed, level detail, countries tried, answer and opening typed).
 */
export async function completeForm(page: Page, scenario: Scenario): Promise<void> {
  await page.pickLead();
  if (scenario === "full") {
    await page.choose("package", "two_window");
    await page.pick("priceRowId", "\u20ac2,500 in full, or \u20ac1,500 + \u20ac1,200");
    await page.choose("euHome", "no");
    await page.choose("commitment", "undecided");
    await page.choose("window1", "2027-01"); await page.choose("window1Level", "Entry Semi Pro");
    await page.choose("window2Level", "Semi Pro");
  } else if (scenario === "split") {
    await page.choose("package", "two_window");
    await page.pick("priceRowId", "\u20ac2,500 in full, or \u20ac1,500 + \u20ac1,200");
    await page.choose("paymentOption", "split");
    await page.choose("expiryPreset", "7d");
    await page.choose("euHome", "yes");
    await page.tick("payerIsPlayer", false);
    await page.withModal("Edit payer", async () => {
      await page.choose("payerKind", "parent");
      await page.type(page.field("payerName"), "Pat Parent");
      await page.type(page.field("payerEmail"), "pat.parent@example.test");
      await page.type(page.field("payerWhatsapp_national"), "7700 900222");
    });
    await page.choose("commitment", "leaning_one");
    await page.tick("provenSpender", true);
    await page.choose("window1", "2027-07"); await page.choose("window1Level", "Semi Pro");
    await page.choose("window2Level", "Entry Pro");
    await page.choose("playingLevel", "Mid-Level Pro");
    await page.choose("goalMove", "step_up");
    await page.tickValue("targetRegions", "target_north_america", true); await page.tickValue("targetRegions", "target_nordics", false);
    await page.tickValue("struggles", "no_network", false); await page.tickValue("struggles", "free_agent", true);
  } else if (scenario === "custom") {
    await page.choose("package", "two_window");
    await page.pick("priceRowId", "\u20ac2,500 in full, or \u20ac1,500 + \u20ac1,200");
    await page.choose("paymentOption", "split");
    await page.withModal("Edit custom amount", async () => {
      await page.type(page.field("customAmount"), " 2,000 ");
      await act(async () => { page.field("customAmount")!.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true })); });
    });
    await page.type(page.field("splitFirst"), "1200 "); await page.type(page.field("splitSecond"), "800");
    await page.choose("expiryPreset", "custom");
    // The new form opens the Custom amount & deadline modal for the date; the old one has the date on the page.
    if (page.dialog()) { await pickDate(page, "offerExpiresOn", "2026-12-30"); await page.press(page.button("Save changes", page.dialog()!)); }
    else await pickDate(page, "offerExpiresOn", "2026-12-30");
    await plainPathway(page);
  } else if (scenario === "minor") {
    await page.choose("package", "two_window");
    await page.pick("priceRowId", "\u20ac2,500 in full, or \u20ac1,500 + \u20ac1,200");
    await page.withModal("Edit payer", async () => {
      await page.type(page.field("payerName"), "  Pat Parent ");
      await page.type(page.field("payerEmail"), " Pat.Parent@Example.test ");
      await page.type(page.field("payerWhatsapp_national"), "7700 900222");
    });
    await plainPathway(page);
  } else {
    await page.choose("package", "one_window");
    await page.choose("paymentOption", "full");
    await page.tick("payerIsPlayer", false);
    await page.withModal("Edit payer", async () => {
      await page.choose("payerKind", "other");
      await page.type(page.field("payerName"), "Sam Sponsor");
      await page.type(page.field("payerEmail"), "sam@example.test");
      await page.type(page.field("payerWhatsapp_national"), "7700 900333");
    });
    await page.choose("currency", "EUR");
    await plainPathway(page);
    await page.withModal("Edit copy & route", async () => {
      await page.type(page.field("playingLevelDetail"), "NCAA Division II ");
      await page.type(page.field("countriesTried"), "Spain");
      await page.type(page.field("callAnswer"), " Yes, we cover housing. ");
      await page.pick("route", "Within Europe");
      await page.type(page.field("letterOpening"), "My own opening.");
    });
    await page.settle(150);
  }
  if (scenario === "full" || scenario === "split") { await firstWhys(page); await page.settle(150); }
}

/** Issue #686: setup keys the form sends that the #705 capture predates. Billing details stay empty unless the closer opens that section, which no capture step does. */
/**
 * What the form sends today for a setup the old form sent. Issue #789 removed the Window 2 timing: no `window2Months`, and the why lines no longer depend on it, so the steps pick
 * the first line of the whole list. Issue #791 removed the route tick: no `routeConfirmed`.
 */
export function setupToday(captured: Record<string, unknown>): Record<string, unknown> {
  const rest = Object.fromEntries(Object.entries(captured).filter(([key]) => !["window2Months", "routeConfirmed"].includes(key)));
  return { ...rest, window2Why: "full_season", ...SETUP_ADDED_SINCE_CAPTURE };
}
/** The answers of a captured call as the form sends them today. Issue #791 removed the consent tick: no `consent`. */
export const answersToday = (captured: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(captured).filter(([key]) => key !== "consent"));
export const SETUP_ADDED_SINCE_CAPTURE = { billingStreet: "", billingCity: "", billingPostcode: "", billingCountry: "" } as const;
