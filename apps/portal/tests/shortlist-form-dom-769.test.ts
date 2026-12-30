import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { EMPTY_ANSWERS } from "../src/lib/shortlist-form";
import type { ShortlistView } from "../src/lib/shortlist-form";

/*
 * Issue #769 (PR #778 risk review): the player's first fill-in reads the stored draft again when it opens. The fields are off until it has answered, so nothing typed meanwhile
 * can be lost. Made-up player; the server's answers are canned.
 */
const window = new Window({ url: "https://portal.test/player/shortlist" });
type Call = { method: string; url: string; signal?: AbortSignal | null; body?: { formKey?: string; answers?: { currentClub: string } } };
const calls: Call[] = [];
let saveAnswer: object = { saved: true };
let read: () => Promise<Response> = async () => new Response("unset", { status: 500 });
Object.assign(globalThis, {
  React, window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, MutationObserver: window.MutationObserver, DOMRect: window.DOMRect, CustomEvent: window.CustomEvent, NodeFilter: window.NodeFilter, KeyboardEvent: window.KeyboardEvent, MouseEvent: window.MouseEvent, FocusEvent: window.FocusEvent, HTMLInputElement: window.HTMLInputElement,
  getComputedStyle: window.getComputedStyle.bind(window), ResizeObserver: window.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0), cancelAnimationFrame: (id: number) => clearTimeout(id),
  requestIdleCallback: (callback: () => void) => setTimeout(callback, 0), cancelIdleCallback: (id: number) => clearTimeout(id), self: globalThis,
  fetch: async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    calls.push({ method, url: String(url), signal: init.signal, ...(init.body ? { body: JSON.parse(String(init.body)) as Call["body"] } : {}) });
    return method === "GET" ? read() : Response.json(saveAnswer);
  },
});
// After the globals: React DOM decides when it loads whether it can hear typing.
const { createRoot } = await import("react-dom/client");
const { ShortlistForm, ShortlistFormPage } = await import("../src/components/shortlist-form");
type FormProps = Parameters<typeof ShortlistForm>[0];

const viewOf = (currentClub: string, more: Partial<ShortlistView> = {}): ShortlistView => ({
  profile: { firstName: "Made", lastName: "Up", email: "made-up@example.test", dateOfBirth: "", whatsapp: "", residence: "", cvUrl: "" },
  answers: { ...EMPTY_ANSWERS, currentClub }, saved: false, submittedAt: null, grandfatheredAt: null, updatedAt: null, formKey: "page-key", ...more,
});
const stored = (currentClub: string, more: Partial<ShortlistView> = {}) => Response.json({ open: true, view: viewOf(currentClub, more) });
const PLAYER_FORM: FormProps = { view: viewOf("FC Served"), endpoint: "/api/player/shortlist", audience: "player", submitLabel: "Submit", draftUrl: "/api/player/shortlist/draft" };

async function mount(element: React.ReactElement) {
  calls.length = 0;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  const club = () => container.querySelector<HTMLInputElement>('input[name="currentClub"]')!;
  return {
    container, club,
    off: () => container.querySelector("fieldset.shortlist-form__fields")?.hasAttribute("disabled"),
    text: () => container.textContent ?? "",
    type: (value: string) => act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(club(), value);
      club().dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event);
    }),
    press: (label: string) => act(async () => { [...container.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.trim() === label)!.click(); }),
    leave: () => act(async () => { root.unmount(); container.remove(); }),
  };
}
const puts = () => calls.filter(call => call.method === "PUT");

test("while the stored draft is being read every field is off, with a status; then on with the stored answers, and what is typed is saved when the page is left", async () => {
  const answer = Promise.withResolvers<Response>();
  read = () => answer.promise;
  const page = await mount(React.createElement(ShortlistForm, PLAYER_FORM));
  assert.equal(page.off(), true);
  assert.match(page.text(), /Loading your draft…/);
  assert.doesNotMatch(page.text(), /saved as you type/);
  const controls = page.container.querySelectorAll("input, button, textarea, select");
  assert.ok(controls.length > 5);
  for (const control of controls) assert.ok(control.closest("fieldset.shortlist-form__fields"), "no control is outside the fieldset");
  await act(async () => answer.resolve(stored("FC Stored")));
  assert.equal(page.off(), false);
  assert.equal(page.club().value, "FC Stored");
  assert.doesNotMatch(page.text(), /Loading your draft/);
  await page.type("FC Typed");
  await page.leave();
  assert.deepEqual(puts().map(call => [call.url, call.body?.formKey, call.body?.answers?.currentClub]), [["/api/player/shortlist/draft", "page-key", "FC Typed"]]);
});

test("a read that fails or times out turns the fields on, with what the page was served", async () => {
  for (const failure of [async () => new Response("no", { status: 500 }), async () => { throw new DOMException("too slow", "TimeoutError"); }, async () => { throw new TypeError("offline"); }]) {
    read = failure;
    const page = await mount(React.createElement(ShortlistForm, PLAYER_FORM));
    try {
      assert.ok(calls[0].signal instanceof AbortSignal, "the read has a time limit");
      assert.equal(page.off(), false);
      assert.equal(page.club().value, "FC Served");
    } finally { await page.leave(); }
  }
});

test("with no draft there is no read and the fields are never off: the admin's edit, and a sent form being edited", async () => {
  read = async () => stored("FC Stored");
  const admin = await mount(React.createElement(ShortlistForm, { ...PLAYER_FORM, draftUrl: undefined, audience: "admin" }));
  assert.deepEqual([admin.off(), calls.length], [false, 0]);
  await admin.leave();

  const sent = await mount(React.createElement(AppRouterContext.Provider, { value: { refresh: () => undefined } as never },
    React.createElement(ShortlistFormPage, { view: viewOf("FC Sent", { saved: true, submittedAt: "2026-12-01T00:00:00Z" }) })));
  assert.equal(sent.container.querySelector("fieldset.shortlist-form__fields"), null, "the read-only view has no form");
  await sent.press("Edit answers");
  assert.deepEqual([sent.off(), calls.length, sent.club().value], [false, 0, "FC Sent"]);
  await sent.leave();
});

test("answers read for another account or video, or a form sent meanwhile, are never shown: the page asks for a reload, stays off and saves nothing", async () => {
  for (const [name, answer] of [
    ["another account or video", () => stored("FC Another Child", { formKey: "another-key" })],
    ["sent meanwhile", () => stored("FC Sent Elsewhere", { submittedAt: "2026-12-01T00:00:00Z" })],
  ] as const) {
    read = async () => answer();
    const page = await mount(React.createElement(ShortlistForm, PLAYER_FORM));
    assert.equal(page.club().value, "FC Served", name);
    assert.match(page.text(), /Reload the page/, name);
    assert.equal(page.off(), true, name);
    assert.doesNotMatch(page.text(), /saved as you type|Loading your draft/, name);
    await page.leave();
    assert.deepEqual(puts(), [], name);
  }
});

test("#824: after a save the page says what the team can see, as the server answers it", async () => {
  const answers = { ...EMPTY_ANSWERS, freeAgent: true, passports: ["IT"], noVisa: true, positions: ["ST" as const], availableDate: "2027-01-15", countryPreferences: ["ES"] };
  const view = viewOf("", { answers, saved: true, submittedAt: "2026-12-01T00:00:00Z", linkLater: true });
  for (const [answer, line] of [[{ teamSees: "none" }, "Saved. The team can see your answers once your payment is confirmed."],
    [{ teamSees: "answers" }, "Saved. The team can see your answers. Video links may stay hidden until your payment is confirmed."], [{ teamSees: "all" }, "Saved. The team can see your answers."], [{}, "Saved."]] as const) {
    saveAnswer = { submittedAt: view.submittedAt, ...answer };
    const page = await mount(React.createElement(AppRouterContext.Provider, { value: { refresh: () => undefined } as never }, React.createElement(ShortlistFormPage, { view })));
    await page.press("Edit answers");
    await page.press("Save changes");
    const said = [...page.container.querySelectorAll(".fxp-alert__description")].map(alert => alert.textContent?.trim());
    assert.deepEqual([puts().length, said], [1, [line]]);
    await page.leave();
  }
  saveAnswer = { saved: true };
});

test("#898: Submit sends once, is busy and keeps the focus until what follows the save is drawn; an error turns it on again", async () => {
  const answers = { ...EMPTY_ANSWERS, freeAgent: true, passports: ["IT"], noVisa: true, positions: ["ST" as const], availableDate: "2027-01-15", countryPreferences: ["ES"], videoHighlight: "https://youtu.be/v0000000001" };
  const after = Promise.withResolvers<void>(), original = globalThis.fetch;
  let answer = Promise.withResolvers<Response>(), sent = 0;
  globalThis.fetch = (async () => { sent++; return answer.promise; }) as never;
  const page = await mount(React.createElement(ShortlistForm, { view: viewOf("", { answers }), endpoint: "/api/player/shortlist", audience: "player", submitLabel: "Submit", onSaved: () => after.promise, onCancel: () => undefined }));
  const submit = page.container.querySelector<HTMLButtonElement>('button[type="submit"]')!, cancel = () => [...page.container.querySelectorAll("button")].find(button => button.textContent === "Cancel")!;
  const off = () => [submit.getAttribute("aria-disabled"), submit.disabled, cancel().disabled];
  submit.focus();
  await act(async () => { submit.click(); submit.click(); });
  assert.deepEqual([sent, off()], [1, ["true", false, true]]);
  await act(async () => { answer.resolve(Response.json({ error: "Try later." }, { status: 500 })); answer = Promise.withResolvers<Response>(); });
  assert.deepEqual([off(), page.text().includes("Try later."), document.activeElement === submit], [[null, false, false], true, true]);
  await act(async () => { submit.click(); });
  await act(async () => answer.resolve(Response.json({ submittedAt: "2026-12-30T00:00:00Z" })));
  await act(async () => { submit.click(); });
  assert.deepEqual([sent, off()], [2, ["true", false, true]], "saved, and the screen is still being redrawn");
  await act(async () => after.resolve());
  assert.deepEqual(off(), [null, false, false]);
  await page.leave();
  globalThis.fetch = original;
});
