import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act, createElement, use, useEffect, useState } from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import type { PlayerCv } from "../src/lib/cv";
import type { PlayerDetail } from "../src/lib/player-detail";
import { emptyCvAnswers } from "../src/lib/cv-answers";
import { wizardSteps } from "../src/lib/player-wizard";

/*
 * Issue #757: Confirm shows its result at the press and saves behind it, and the CV step's answers are asked for before Continue. The real `PlayerWizard` in a DOM
 * (happy-dom); the router only follows the address, and the server answers each request when the test says so. Made-up player.
 */
const window = new Window({ url: "https://portal.test/player/home?step=details" });
// React decides at load whether the browser has `input` events: the document must exist before react-dom is imported.
Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(window.document, { oninput: null });
// Radix reads the DOM classes and a few functions from the global scope: copy what Node does not have.
for (const name of Object.getOwnPropertyNames(window)) {
  const value = (window as unknown as Record<string, unknown>)[name];
  if (name in globalThis || typeof value !== "function") continue;
  if (/^[A-Z]/.test(name) || ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].includes(name)) Object.assign(globalThis, { [name]: /^[A-Z]/.test(name) ? value : (value as (...args: unknown[]) => unknown).bind(window) });
}
Object.assign(globalThis, { Event: window.Event, CustomEvent: window.CustomEvent, NodeFilter: window.NodeFilter, sessionStorage: window.sessionStorage });
window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() { /* no layout here */ };

type Call = { url: string; method: string; answer: (body: unknown, status?: number) => Promise<void> };
const calls: Call[] = [];
globalThis.fetch = ((url: string, init: RequestInit = {}) => new Promise<Response>(resolve => {
  calls.push({ url, method: init.method ?? "GET", answer: (body, status = 200) => act(async () => { resolve(new Response(JSON.stringify(body), { status })); await new Promise(done => setTimeout(done, 5)); }) });
})) as typeof fetch;
const sent = (url: string) => calls.filter(call => call.url === url);
const TASKS = "/api/player/tasks", ANSWERS = "/api/player/cv/answers";

const { createRoot } = await import("react-dom/client");
const { PlayerWizard } = await import("../src/components/player-wizard");
const { SidebarStepsContext } = await import("../src/components/player-sidebar-steps");

const player = {
  id: "c1", name: "James T.", window: "Single", passportRegion: "Non-EU", passportCountry: ["United States"], positions: ["ST"], partners: [],
  cvUrl: "", videoUrl: "", tmUrl: "", age: 24, preferredCountries: [], club: "", paymentPlan: "", dateOfBirth: "2002-02-14", email: "james@example.test", phone: "", programStatus: "", list: "active",
} as PlayerDetail["player"];
/** What the server renders for a new-flow player, before (`null`) and after the confirm is stored. */
function server(details: string | null) {
  const tasks = { details, rules: null, videoUrl: null, confirm: [{ label: "Name", value: "James T." }], workOpen: true, fundsReceived: true };
  const detail: PlayerDetail = {
    player, submission: null, closer: null, payment: { label: "Paid in full", priceMinor: 120000, verifiedMinor: 120000, remainingMinor: 0, currency: "USD" },
    pause: null, guardian: null, cv: null, activity: [], nextAction: { kind: "none", title: "No pending action", description: "" },
    journey: { onboarding: "funds_received", receipt: true, video: null, payNowUrl: null, linkState: null, tasks },
  };
  return { detail, steps: wizardSteps({ onboarding: "funds_received", cv: null, video: null, tasks }) };
}

let reloads = 0, held = false;
/** Issue #898: while set, a reload is not drawn until it resolves, as Next holds its transition until the server answers. */
let drawing: Promise<void> | undefined, hold: (wait: Promise<void>) => void = () => undefined;
const router = { refresh: () => { reloads++; if (drawing) hold(drawing); }, push: () => undefined, replace: () => undefined, prefetch: () => undefined } as never;
/** Next's part here: `useSearchParams` follows pushState, replaceState and Back, but not while `held`: Next keeps them back until a running reload has answered. */
function Address({ children }: { children: React.ReactNode }) {
  const [search, setSearch] = useState(window.location.search);
  useEffect(() => {
    const history = window.history, push = history.pushState.bind(history), replace = history.replaceState.bind(history), read = () => { if (!held) setSearch(window.location.search); };
    history.pushState = (...args: Parameters<typeof push>) => { push(...args); read(); };
    history.replaceState = (...args: Parameters<typeof replace>) => { replace(...args); read(); };
    window.addEventListener("popstate", read);
    return () => { history.pushState = push; history.replaceState = replace; window.removeEventListener("popstate", read); };
  }, []);
  return createElement(SearchParamsContext.Provider, { value: new URLSearchParams(search) as never }, children);
}

async function mount() {
  calls.length = 0; reloads = 0; held = false;
  window.history.replaceState(null, "", "/player/home?step=details");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const element = ({ detail, steps }: ReturnType<typeof server>) => createElement(AppRouterContext.Provider, { value: router },
    createElement(Address, null, createElement(SidebarStepsContext.Provider, { value: steps }, createElement(PlayerWizard, { detail, steps }))));
  await act(async () => root.render(element(server(null))));
  const button = (label: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find(entry => entry.textContent?.trim() === label);
  return {
    button,
    text: () => container.textContent ?? "",
    heading: () => container.querySelector(".ds-wizard-panel__title")?.textContent,
    press: (label: string) => act(async () => { const target = button(label); assert.ok(target, `${label} is on the page`); target.click(); }),
    pressTwice: (label: string) => act(async () => { const target = button(label)!; target.click(); target.click(); }),
    back: () => act(async () => { window.history.replaceState(null, "", "/player/home?step=details"); window.dispatchEvent(new window.PopStateEvent("popstate")); }),
    serverRenders: (details: string | null) => act(async () => root.render(element(server(details)))),
    unmount: () => act(async () => { root.unmount(); container.remove(); }),
  };
}
const CONFIRM = "My details are correct", CHOOSE = /How do you want to start your CV\?|Upload my CV/;
const answers = () => ({ answers: emptyCvAnswers(), revision: 0, editable: true });

test("Confirm shows Details confirmed and Continue while the save is still running, and two presses save once", async () => {
  const page = await mount();
  assert.equal(page.button("Continue"), undefined);
  await page.pressTwice(CONFIRM);
  assert.match(page.text(), /Details confirmed/);
  assert.ok(page.button("Continue"));
  assert.equal(page.button(CONFIRM), undefined);
  assert.deepEqual(sent(TASKS).map(call => call.method), ["POST"]);
  await page.unmount();
});

test("Continue opens the CV step at once; its answers were asked for before the press and show without a second one", async () => {
  const page = await mount();
  assert.equal(sent(ANSWERS).length, 1, "asked for on Check your details");
  await page.press(CONFIRM);
  await page.press("Continue");
  assert.equal(page.heading(), "Build your CV", "with the save and the answers both still out");
  assert.match(page.text(), /Loading your CV form…/);
  await sent(ANSWERS)[0].answer(answers());
  assert.match(page.text(), CHOOSE);
  assert.equal(sent(ANSWERS).length, 1);
  await page.unmount();
});

test("an early request that failed is asked again when the CV step opens", async () => {
  const page = await mount();
  await sent(ANSWERS)[0].answer({ error: "Sign in required." }, 401);
  await page.press(CONFIRM);
  await page.press("Continue");
  assert.equal(sent(ANSWERS).length, 2);
  await sent(ANSWERS)[1].answer(answers());
  assert.match(page.text(), CHOOSE);
  await page.unmount();
});

test("Continue and Back draw the step while a reload still holds Next's address back", async () => {
  const page = await mount();
  await page.press(CONFIRM);
  held = true;
  await page.press("Continue");
  assert.equal(page.heading(), "Build your CV");
  assert.equal(window.location.search, "?step=cv");
  await page.back();
  assert.equal(page.heading(), "Check your details");
  await page.press("Continue");
  assert.equal(page.heading(), "Build your CV");
  await page.unmount();
});

test("a save that fails after the player moved on shows on that step with Try again, and nothing stays confirmed", async () => {
  const page = await mount();
  await page.press(CONFIRM);
  await page.press("Continue");
  await sent(TASKS)[0].answer({ error: "This step could not be saved. Try again." }, 500);
  assert.equal(page.heading(), "Build your CV", "the player is not moved");
  assert.match(page.text(), /Your details were not saved/);
  assert.equal(reloads, 0);

  await page.back();
  assert.equal(page.heading(), "Check your details");
  assert.ok(page.button(CONFIRM), "not confirmed");
  assert.equal(page.button("Continue"), undefined);
  assert.equal(page.text().match(/Your details were not saved/g)?.length, 1);

  await page.press("Try again");
  assert.doesNotMatch(page.text(), /Your details were not saved/);
  assert.match(page.text(), /Details confirmed/);
  assert.equal(sent(TASKS).length, 2);
  await page.unmount();
});

test("a lost connection counts as a failed save", async () => {
  const page = await mount(), real = globalThis.fetch;
  globalThis.fetch = (() => Promise.reject(new TypeError("offline"))) as typeof fetch;
  try { await page.press(CONFIRM); } finally { globalThis.fetch = real; }
  assert.match(page.text(), /Your details were not saved/);
  assert.ok(page.button(CONFIRM));
  await page.unmount();
});

test("after the save the server's data is reloaded, again at each step until it has arrived; Back and a late page keep the confirm", async () => {
  const page = await mount();
  await page.press(CONFIRM);
  await page.press("Continue");
  assert.equal(reloads, 0, "nothing to reload before the save answers");
  await sent(TASKS)[0].answer({ ok: true });
  assert.equal(reloads, 1);

  // Back drops a reload still running: the page still has the old data, and it is asked for again.
  await page.back();
  assert.equal(page.heading(), "Check your details");
  assert.match(page.text(), /Details confirmed/);
  assert.equal(reloads, 2);

  // A page rendered before the save arrives late: the player keeps what they saw, where they are.
  await page.serverRenders(null);
  assert.equal(page.heading(), "Check your details");
  assert.match(page.text(), /Details confirmed/);

  await page.serverRenders("2026-12-24T04:00:00.000Z");
  await page.press("Continue");
  assert.equal(page.heading(), "Build your CV");
  assert.equal(reloads, 2, "the server has it: no more reloads");
  await page.unmount();
});

test("after the CV step has been open, Back asks for nothing early: an autosave may still be running, so the form asks when it opens again", async () => {
  const page = await mount();
  await page.press(CONFIRM);
  await page.press("Continue");
  await sent(ANSWERS)[0].answer(answers());
  await page.back();
  assert.equal(sent(ANSWERS).length, 1, "answers read now could be older than the save");
  await page.press("Continue");
  assert.equal(sent(ANSWERS).length, 2);
  await page.unmount();
});

function Redraw() {
  const [wait, setWait] = useState<Promise<void>>();
  useEffect(() => { hold = setWait; }, []);
  if (wait) use(wait);
  return null;
}

/** The CV step of a player whose details are confirmed, with this CV and, optionally, the welcome card above it. */
async function openCvStep(cv: Partial<PlayerCv> & Pick<PlayerCv, "status">, welcome = false) {
  calls.length = 0; reloads = 0; held = false; drawing = undefined;
  window.history.replaceState(null, "", "/player/home?step=cv");
  const base = server("2026-12-24T04:00:00.000Z"), tasks = base.detail.journey!.tasks!;
  const detail: PlayerDetail = { ...base.detail, cv: { source: "generated", note: null, hasFile: true, ...cv } };
  const steps = wizardSteps({ onboarding: "funds_received", cv: cv.status, video: null, tasks });
  const welcomeVideo = welcome ? { url: "https://player.vimeo.com/video/1", closed: false } : null;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(AppRouterContext.Provider, { value: router }, createElement(Redraw),
    createElement(Address, null, createElement(SidebarStepsContext.Provider, { value: steps }, createElement(PlayerWizard, { detail, steps, welcomeVideo }))))));
  // The confirm window is drawn in the document's body, outside the page.
  const buttons = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].filter(entry => entry.textContent?.trim() === label);
  return {
    buttons,
    text: () => document.body.textContent ?? "",
    unmount: () => act(async () => { root.unmount(); container.remove(); }),
  };
}
const off = (button: Element) => button.getAttribute("aria-disabled") === "true" && button.getAttribute("aria-busy") === "true";
const pressTwice = (button: HTMLButtonElement) => act(async () => { button.focus(); button.click(); button.click(); });
/** The reload is answered: the refreshed page is drawn. */
const draw = async (page: PromiseWithResolvers<void>) => { await act(async () => { page.resolve(); await new Promise(done => setTimeout(done, 5)); }); drawing = undefined; };

test("#898: Approve sends once and stays off until the refreshed step is drawn", async () => {
  const page = await openCvStep({ status: "ready_for_player" }), refreshed = Promise.withResolvers<void>();
  drawing = refreshed.promise;
  const [approve] = page.buttons("Approve");
  await pressTwice(approve);
  assert.equal(sent("/api/player/cv/decision").length, 1);
  assert.ok(off(approve));
  await sent("/api/player/cv/decision")[0].answer({});
  assert.equal(reloads, 1);
  assert.ok(off(approve), "saved, but the step is not drawn yet");
  await draw(refreshed);
  assert.ok(!off(approve));
  await page.unmount();
});

test("#898: a failed Approve turns the button on again, with the focus and today's message", async () => {
  const page = await openCvStep({ status: "ready_for_player" });
  const [approve] = page.buttons("Approve");
  await pressTwice(approve);
  await sent("/api/player/cv/decision")[0].answer({ error: "Your answer could not be saved." }, 500);
  assert.ok(!off(approve)); assert.ok(document.activeElement === approve);
  assert.match(page.text(), /Your answer could not be saved\./);
  assert.equal(reloads, 0);
  await page.unmount();
});

test("#898: Delete CV in the confirm window sends once, and the window stays with its button off until the step is drawn", async () => {
  const page = await openCvStep({ status: "own_check", source: "own", fileId: "0123456789abcdef0123456789abcdef.pdf" }), refreshed = Promise.withResolvers<void>();
  await act(async () => { page.buttons("Delete CV")[0].click(); });
  drawing = refreshed.promise;
  const confirm = page.buttons("Delete CV")[1];
  await pressTwice(confirm);
  assert.equal(sent("/api/player/cv").length, 1);
  assert.ok(off(confirm));
  await sent("/api/player/cv")[0].answer({});
  assert.ok(off(confirm), "deleted, but the step is not drawn yet");
  await draw(refreshed);
  assert.equal(page.buttons("Delete CV").length, 1, "the window is closed");
  await page.unmount();
});

test("#898: the welcome card's Close sends once and is off while it saves", async () => {
  const page = await openCvStep({ status: "for_review" }, true);
  const [close] = page.buttons("Close");
  await pressTwice(close);
  assert.equal(sent("/api/player/welcome-video/close").length, 1);
  assert.ok(off(close));
  await sent("/api/player/welcome-video/close")[0].answer({});
  assert.equal(reloads, 1);
  assert.equal(page.buttons("Close").length, 0, "the small link took the card's place");
  await page.unmount();
});

test("#898: Send in the Ask for a change window sends once, and the window stays with its button off until the step is drawn", async () => {
  const page = await openCvStep({ status: "ready_for_player" }), refreshed = Promise.withResolvers<void>();
  await act(async () => { page.buttons("Ask for a change")[0].click(); });
  const note = document.querySelector("textarea")!;
  await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!.call(note, "My club is wrong."); note.dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event); });
  drawing = refreshed.promise;
  const [send] = page.buttons("Send");
  await pressTwice(send);
  assert.equal(sent("/api/player/cv/decision").length, 1);
  assert.equal(send.getAttribute("aria-disabled"), "true");
  await sent("/api/player/cv/decision")[0].answer({});
  assert.equal(send.getAttribute("aria-disabled"), "true", "sent, but the step is not drawn yet");
  await draw(refreshed);
  assert.ok(!document.querySelector("textarea"), "the window is closed");
  await page.unmount();
});
