import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { emptyCvAnswers } from "../src/lib/cv-answers";
import type { CvAnswers } from "../src/lib/cv-answers";

/*
 * Issue #817 (PR #835 risk review, findings 1 and 5) in the form itself: the pre-call CV goes to the AI model only when the player presses the button, and what a model read is in no
 * save until the player confirms it. Made-up player; the server's answers are canned.
 */
const window = new Window({ url: "https://portal.test/player/home" });
type Call = { method: string; url: string; body?: unknown };
const calls: Call[] = [];
let saving: Promise<void> | undefined;
/** Issue #898: the answers a test below holds back or refuses; unset, the server answers as usual. */
let photo: Promise<Response> | undefined, submit: Promise<Response> | undefined, form: Promise<Response> | undefined;
let intake: (asked: boolean) => Promise<Response> | Response, upload: () => Promise<Response> | Response = () => new Response("unset", { status: 500 }), revision = 0;
const withCv = { intakeCv: { fileName: "made-up.pdf", key: "0123456789abcdef" } };
let loaded: object = withCv;
Object.assign(globalThis, {
  React, window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, MutationObserver: window.MutationObserver, DOMRect: window.DOMRect, CustomEvent: window.CustomEvent, NodeFilter: window.NodeFilter, KeyboardEvent: window.KeyboardEvent, MouseEvent: window.MouseEvent, FocusEvent: window.FocusEvent, HTMLInputElement: window.HTMLInputElement, HTMLFormElement: window.HTMLFormElement, DocumentFragment: window.DocumentFragment, HTMLButtonElement: window.HTMLButtonElement, HTMLSelectElement: window.HTMLSelectElement, Event: window.Event,
  getComputedStyle: window.getComputedStyle.bind(window), ResizeObserver: window.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true, self: globalThis,
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0), cancelAnimationFrame: (id: number) => clearTimeout(id),
  fetch: async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET", body = typeof init.body === "string" ? JSON.parse(init.body) as unknown : undefined;
    calls.push({ method, url, body });
    if (url.endsWith("/import-intake")) return intake(Boolean(body));
    if (url.endsWith("/cv/upload")) return upload();
    if (url.endsWith("/cv/photo")) return photo;
    if (url.endsWith("/submit")) return submit ?? Response.json({});
    if (method === "GET" && form) return form;
    if (method === "PUT") { await saving; return Response.json({ revision: ++revision }); }
    return Response.json({ answers: emptyCvAnswers(), revision: 0, editable: true, ...loaded });
  },
});
// After the globals: React DOM decides when it loads whether it can hear typing.
const { createRoot } = await import("react-dom/client");
const { AUTOSAVE_MS, CvAnswersForm } = await import("../src/components/cv-answers-form");
const { TOP_LOADER_DELAY, topLoader } = await import("@fxp/design-system");

const wait = (ms: number) => act(async () => { await new Promise(done => setTimeout(done, ms)); });
async function mount(props: { onSubmitted?: () => unknown } = {}) {
  calls.length = 0; revision = 0; window.sessionStorage.clear();
  const container = document.createElement("div"), root = createRoot(container);
  document.body.appendChild(container);
  await act(async () => root.render(React.createElement(CvAnswersForm, props)));
  await wait(20);
  const input = (name: string) => container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const button = (label: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent?.trim() === label);
  return {
    container, input, button, text: () => container.textContent ?? "",
    type: (name: string, value: string) => act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input(name), value); input(name).dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event); }),
    press: async (label: string) => { await act(async () => { button(label)!.click(); }); await wait(20); },
    leave: () => act(async () => { root.unmount(); container.remove(); }),
  };
}
const saves = () => calls.filter(call => call.method === "PUT").map(call => (call.body as { answers: CvAnswers }).answers), asks = () => calls.filter(call => call.url.endsWith("/import-intake"));
const MODEL = { height: "182 cm", currentClub: "CD Muestra", clubs: [{ name: "CD Muestra", country: "Spain", years: "2023" }] }, FROM_AI = ["currentClub", "height", "clubs"];
const autosave = () => wait(AUTOSAVE_MS + 100);

test("finding 1: opening the form asks for the rules' read only; the model's read is one press of the button, offered only for facts still blank", async () => {
  intake = asked => Response.json(asked ? { facts: { foot: "Right", ...MODEL }, fromAi: FROM_AI } : { facts: { foot: "Right" }, aiOffer: FROM_AI });
  const page = await mount();
  await autosave();
  assert.deepEqual(asks().map(call => call.body), [undefined], "no body: rules only");
  assert.match(page.text(), /Still blank: current club, height, club history\. An AI model can read that CV/);
  await page.press("Read my CV with AI");
  assert.deepEqual(asks().map(call => call.body), [undefined, { ai: true }]);
  assert.equal(page.input("personal.currentClub").value, "CD Muestra"); assert.equal(page.button("Read my CV with AI"), undefined, "asked once");
  await page.leave();
  intake = () => Response.json({ facts: { foot: "Right" } });
  const off = await mount(); assert.equal(off.button("Read my CV with AI"), undefined, "nothing offered while the switch is off"); await off.leave();
});

test("finding 5, pre-call: an edit to another field while the model reads, and after, is saved without what the model read; the player's own Save stores it", async () => {
  const answer = Promise.withResolvers<Response>();
  intake = asked => asked ? answer.promise : Response.json({ facts: {}, aiOffer: FROM_AI });
  const page = await mount();
  await page.press("Read my CV with AI");
  await page.type("personal.pob", "Sevilla");
  await act(async () => answer.resolve(Response.json({ facts: MODEL, fromAi: FROM_AI }))); // before the autosave of that edit
  assert.equal(page.input("personal.currentClub").value, "CD Muestra", "the player sees it");
  await autosave();
  const clean = (at: number, pob: string) => { const saved = saves().at(at)!; assert.equal(saved.personal.pob, pob); assert.equal(saved.personal.height, ""); assert.equal(saved.personal.currentClub, ""); assert.deepEqual(saved.clubs, [{ name: "", country: "", years: "" }]); };
  assert.equal(saves().length, 1); clean(0, "Sevilla");
  assert.match(page.text(), /not saved yet: current club, height, club history/); assert.match(page.text(), /Saved, except the details from your CV/);
  await page.type("personal.pob", "Madrid"); await autosave(); clean(1, "Madrid");
  // A row of the club list says nothing about the other rows; a field the player changed themselves is theirs.
  await page.type("clubs.0.country", "Portugal"); await page.type("personal.currentClub", "My Own FC"); await autosave();
  assert.equal(saves().at(-1)!.personal.currentClub, "My Own FC"); assert.equal(saves().at(-1)!.clubs[0].name, ""); assert.equal(saves().at(-1)!.personal.height, "");
  await page.press("Save these answers");
  assert.equal(saves().at(-1)!.personal.height, "182 cm"); assert.deepEqual(saves().at(-1)!.clubs, [{ name: "CD Muestra", country: "Portugal", years: "2023" }]);
  assert.doesNotMatch(page.text(), /not saved yet/);
  await page.leave();
});

test("finding 5, pre-call: the model's answer that lands while the player saves the rules' details still waits, with its banner", async () => {
  const answer = Promise.withResolvers<Response>(), saved = Promise.withResolvers<void>();
  intake = asked => asked ? answer.promise : Response.json({ facts: { foot: "Right" }, aiOffer: FROM_AI });
  const page = await mount();
  await page.press("Read my CV with AI");
  saving = saved.promise; await page.press("Save these answers");
  await act(async () => answer.resolve(Response.json({ facts: MODEL, fromAi: FROM_AI }))); await wait(20);
  await act(async () => saved.resolve()); saving = undefined; await wait(20);
  assert.equal(saves().length, 1); assert.equal(saves()[0].personal.foot, "Right"); assert.equal(saves()[0].personal.height, "");
  assert.match(page.text(), /not saved yet: current club, height, club history/);
  await page.press("Save these answers"); assert.equal(saves().at(-1)!.personal.height, "182 cm");
  await page.leave();
});

test("finding 5, pre-call: Clear takes the model's details out and keeps what the player typed", async () => {
  intake = asked => Response.json(asked ? { facts: MODEL, fromAi: FROM_AI } : { facts: {}, aiOffer: FROM_AI });
  const page = await mount();
  await page.press("Read my CV with AI"); await page.type("personal.pob", "Sevilla"); await page.press("Clear the filled details"); await autosave();
  assert.equal(page.input("personal.currentClub").value, ""); assert.equal(page.input("personal.pob").value, "Sevilla");
  assert.ok(saves().length); for (const saved of saves()) { assert.equal(saved.personal.pob, "Sevilla"); assert.equal(saved.personal.height, ""); }
  await page.leave();
});

test("finding 5, upload: an edit after the upload saves the rules' facts as before, never the model's before the player saves them", async () => {
  loaded = {}; intake = () => { throw new Error("no pre-call CV"); };
  upload = () => Response.json({ facts: { foot: "Right", ...MODEL }, found: [], fromAi: FROM_AI });
  try {
    const page = await mount();
    await page.press("Upload a CV PDF");
    const file = new File(["%PDF-1.7 made up"], "cv.pdf", { type: "application/pdf" }), picker = page.container.querySelector<HTMLInputElement>("input[type=file]")!;
    await act(async () => { Object.defineProperty(picker, "files", { value: [file], configurable: true }); picker.dispatchEvent(new window.Event("change", { bubbles: true }) as unknown as Event); });
    await wait(50); await page.press("Read my CV"); await autosave();
    assert.equal(page.input("personal.currentClub").value, "CD Muestra"); assert.equal(saves().length, 0, "nothing is saved by itself");
    await page.type("personal.pob", "Sevilla"); await autosave();
    assert.equal(saves().length, 1); assert.equal(saves()[0].personal.pob, "Sevilla"); assert.equal(saves()[0].personal.foot, "Right", "a rule's fact, as before");
    assert.equal(saves()[0].personal.height, ""); assert.equal(saves()[0].personal.currentClub, ""); assert.equal(saves()[0].clubs[0].name, "");
    await page.press("Save these answers"); assert.equal(saves().at(-1)!.personal.currentClub, "CD Muestra");
    await page.leave();
  } finally { loaded = withCv; }
});

/*
 * Issue #898: each button of the form that sends is off from the press, stays marked busy and focused while it works, and sends once. A working button keeps the keyboard focus
 * (`aria-disabled`, not `disabled`).
 */
const off = (button: Element) => button.getAttribute("aria-disabled") === "true" && button.getAttribute("aria-busy") === "true";
const pressTwice = async (button: HTMLButtonElement) => { button.focus(); await act(async () => { button.click(); button.click(); }); await wait(20); };
const answer = async (to: PromiseWithResolvers<Response>, body: unknown, status = 200) => { await act(async () => to.resolve(Response.json(body, { status }))); await wait(20); };
const to = (path: string) => calls.filter(call => call.url.endsWith(path) && call.method !== "GET");
const choose = async (picker: HTMLInputElement, file: File) => {
  await act(async () => { Object.defineProperty(picker, "files", { value: [file], configurable: true }); picker.dispatchEvent(new window.Event("change", { bubbles: true }) as unknown as Event); });
  await wait(50);
};

test("#898: two fast presses of Read my CV send one file; an error turns it on again with the focus on it", async () => {
  loaded = {};
  const sent = Promise.withResolvers<Response>();
  upload = () => sent.promise;
  try {
    const page = await mount();
    await page.press("Upload a CV PDF");
    await choose(page.container.querySelector<HTMLInputElement>("input[type=file]")!, new File(["%PDF-1.7 made up"], "cv.pdf", { type: "application/pdf" }));
    const read = page.button("Read my CV")!;
    await pressTwice(read);
    assert.equal(to("/cv/upload").length, 1);
    assert.ok(off(read));
    await answer(sent, { error: "Your CV could not be read." }, 500);
    assert.ok(!off(read)); assert.ok(document.activeElement === read);
    assert.match(page.text(), /Your CV could not be read\./);
    await page.leave();
  } finally { loaded = withCv; }
});

test("#898: Upload a CV PDF and Save these answers are off while their save runs, and save once", async () => {
  intake = () => Response.json({ facts: { foot: "Right" } });
  const page = await mount(), kept = Promise.withResolvers<void>();
  saving = kept.promise;
  const keep = page.button("Save these answers")!;
  await pressTwice(keep);
  assert.ok(off(keep));
  await act(async () => kept.resolve()); saving = undefined; await wait(20);
  assert.equal(saves().length, 1);
  assert.equal(page.button("Save these answers"), undefined, "saved: the banner is gone");

  const before = Promise.withResolvers<void>();
  await page.type("personal.pob", "Sevilla");
  saving = before.promise;
  const open = page.button("Upload a CV PDF")!;
  await pressTwice(open);
  assert.ok(off(open)); assert.equal(open.textContent?.trim(), "Loading…");
  await act(async () => before.resolve()); saving = undefined; await wait(20);
  assert.equal(saves().length, 2);
  assert.ok(page.button("Read my CV"), "then the upload opens");
  await page.leave();
});

test("#898: Read my CV with AI stays off for as long as the read runs, and asks once", async () => {
  const read = Promise.withResolvers<Response>();
  intake = asked => asked ? read.promise : Response.json({ facts: {}, aiOffer: FROM_AI });
  const page = await mount(), button = page.button("Read my CV with AI")!;
  await pressTwice(button);
  assert.equal(asks().filter(call => call.body).length, 1);
  assert.ok(off(button)); assert.ok(document.activeElement === button);
  await answer(read, { error: "Your CV could not be read. Please try again." }, 500);
  assert.ok(!off(button)); assert.ok(document.activeElement === button);
  await page.leave();
});

test("#898: Send to team sends once and stays off until the new screen is drawn", async () => {
  loaded = {};
  const sent = Promise.withResolvers<Response>(), drawn = Promise.withResolvers<void>();
  submit = sent.promise;
  try {
    const page = await mount({ onSubmitted: () => drawn.promise }), send = page.button("Send to team")!;
    await pressTwice(send);
    assert.equal(to("/submit").length, 1);
    assert.ok(off(send));
    await answer(sent, {});
    assert.ok(off(send), "sent, but the page is not drawn yet");
    assert.equal(page.input("personal.pob").disabled, true, "the fields wait too");
    await act(async () => drawn.resolve()); await wait(20);
    assert.ok(!off(send));
    await page.leave();
  } finally { loaded = withCv; submit = undefined; }
});

test("#898: the top bar stays for a photo still uploading after Send to team has ended", async () => {
  loaded = {};
  const uploading = Promise.withResolvers<Response>();
  photo = uploading.promise;
  try {
    const page = await mount(), picker = page.container.querySelector<HTMLInputElement>("#cv-photo")!;
    await choose(picker, new File(["made up"], "me.jpg", { type: "image/jpeg" }));
    assert.equal(to("/cv/photo").length, 1);
    assert.equal(picker.disabled, true);
    await page.press("Send to team");
    assert.equal(to("/submit").length, 1);
    assert.ok(!off(page.button("Send to team")!), "Send to team has ended");
    await wait(TOP_LOADER_DELAY + 50);
    assert.equal(topLoader.working(), true);
    await answer(uploading, { id: "made-up-photo" });
    assert.equal(topLoader.working(), false);
    await page.leave();
  } finally { loaded = withCv; photo = undefined; }
});

test("#898: Try again loads the form again with the top bar", async () => {
  const first = Promise.withResolvers<Response>(), second = Promise.withResolvers<Response>();
  form = first.promise;
  try {
    const page = await mount();
    await answer(first, {}, 500);
    form = second.promise;
    await page.press("Try again");
    await wait(TOP_LOADER_DELAY + 50);
    assert.equal(topLoader.working(), true);
    await answer(second, { answers: emptyCvAnswers(), revision: 0, editable: true });
    assert.equal(topLoader.working(), false);
    assert.ok(page.button("Send to team"));
    await page.leave();
  } finally { form = undefined; }
});
