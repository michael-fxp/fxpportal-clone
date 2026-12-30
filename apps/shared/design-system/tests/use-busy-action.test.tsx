// Issue #898: `useBusyAction` in a DOM (happy-dom): one run for two presses, busy until the work ends, busy kept for a page change and until a refresh is drawn, an error turns
// the button on with the focus where it was, and the browser's Back. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";

const window = new Window({ url: "https://portal.test/login" });
// React decides at load whether the browser has `input` events: the document must exist before react-dom is imported.
Object.assign(globalThis, { React, window, document: window.document, location: window.location, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(window.document, { oninput: null });
const { createRoot } = await import("react-dom/client");
const { Button } = await import("../src/components/button");
const { TOP_LOADER_DELAY, TOP_LOADER_WORKING, TopLoader, topLoader } = await import("../src/components/top-loader");
const { useBusyAction } = await import("../src/components/use-busy-action");
type Work = Parameters<ReturnType<typeof useBusyAction>["run"]>[0];

/** A promise the test settles, like a request the test answers. Every one is answered when its page is removed, so a failed check leaves no action running (its bar would keep this file alive for 2 minutes). */
const open = new Set<() => void>();
function request() {
  let resolve!: () => void, reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  open.add(resolve);
  return { promise, resolve, reject };
}
/** Which element has the focus, by name: a failed `assert.equal` on two DOM nodes prints both in full and runs out of memory. */
const focusOn = () => { const active = document.activeElement; return active === document.body ? "body" : active?.tagName.toLowerCase() ?? "nothing"; };
const pause = (ms = 0) => act(async () => { await new Promise(done => setTimeout(done, ms)); });

/** A form like the portal's: a field that waits while the action runs, and the button with the words of its state. */
function Form({ work, routeKey }: { work: Work; routeKey: string }) {
  const action = useBusyAction();
  const [error, setError] = React.useState("");
  const send = () => void action.run(work).catch((problem: Error) => setError(problem.message));
  return (
    <>
      <TopLoader routeKey={routeKey} />
      <input aria-label="Email" disabled={action.busy} />
      <Button type="button" busy={action.busy} onClick={send}>{action.leaving ? "Opening…" : action.busy ? "Sending…" : "Send"}</Button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

async function mount(work: Work) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const draw = (routeKey: string) => act(async () => root.render(<Form work={work} routeKey={routeKey} />));
  await draw("/login?");
  const button = container.querySelector("button")!, field = container.querySelector("input")!;
  return {
    button, field, draw,
    press: () => act(async () => { button.click(); }),
    status: () => container.querySelector('[role="status"]')!.textContent,
    bar: () => container.querySelector(".ds-top-loader"),
    unmount: async () => { await act(async () => { for (const answer of open) answer(); open.clear(); }); await act(async () => { root.unmount(); container.remove(); }); topLoader.arrive(); },
  };
}

test("two fast presses run the work once; the button is off and busy at once, keeps the focus, and is on again when the work ends", async () => {
  const sent = request();
  let runs = 0;
  const page = await mount(() => { runs += 1; return sent.promise; });
  try {
    page.button.focus();
    // Both presses land before React draws anything: the guard is a ref, not the drawn state.
    await act(async () => { page.button.click(); page.button.click(); });
    await page.press();
    assert.equal(runs, 1);
    assert.equal(page.button.getAttribute("aria-disabled"), "true");
    assert.equal(page.button.getAttribute("aria-busy"), "true");
    assert.equal(page.button.disabled, false, "not the native disabled, which can drop the focus");
    assert.equal(page.button.textContent, "Sending…");
    assert.equal(page.field.disabled, true, "the form's field waits too");
    assert.equal(focusOn(), "button", "the focus stays on the pressed button");
    await act(async () => { sent.resolve(); });
    assert.equal(page.button.getAttribute("aria-disabled"), null);
    assert.equal(page.button.textContent, "Send");
    await page.press();
    assert.equal(runs, 2, "usable again");
    await act(async () => { await sent.promise; });
  } finally { await page.unmount(); }
});

test("the bar and the status line show from 150 ms until the work ends; faster work shows neither", async () => {
  const slow = request();
  let work: Work = () => slow.promise;
  const page = await mount(() => work());
  try {
    await page.press();
    assert.equal(page.bar(), null, "nothing before 150 ms");
    assert.equal(page.status(), "");
    await pause(TOP_LOADER_DELAY + 30);
    assert.ok(page.bar(), "the bar shows");
    assert.equal(page.bar()!.getAttribute("aria-hidden"), "true", "the bar itself is not read");
    assert.equal(page.status(), TOP_LOADER_WORKING, "one line says the portal is working");
    await act(async () => { slow.resolve(); });
    assert.equal(page.status(), "");
    assert.notEqual(topLoader.state().phase, "running");
    await pause(250);
    work = () => undefined;
    await page.press();
    assert.equal(topLoader.state().phase, "idle", "work that ends at once leaves no bar waiting");
    assert.equal(page.bar(), null);
  } finally { await page.unmount(); }
});

test("a page change keeps the button off and the bar on until the next page shows", async () => {
  const signedIn = request();
  let runs = 0;
  const page = await mount(async () => { runs += 1; await signedIn.promise; return "leaving"; });
  try {
    await page.press();
    await act(async () => { signedIn.resolve(); });
    assert.equal(page.button.getAttribute("aria-disabled"), "true", "it never turns on in between");
    assert.equal(page.button.textContent, "Opening…");
    await pause(TOP_LOADER_DELAY + 30);
    assert.equal(topLoader.state().phase, "running", "the bar goes on for the page change");
    assert.equal(page.status(), "", "a page change is announced by the page, not by the status line");
    await page.press();
    assert.equal(runs, 1, "a press while leaving does nothing");
    // The next page kept this form (the same route group): it is usable there.
    await page.draw("/player/home?");
    assert.equal(page.button.getAttribute("aria-disabled"), null);
    assert.notEqual(topLoader.state().phase, "running");
  } finally { await page.unmount(); }
});

test("the browser's Back to a page left by a press: the button is usable", async () => {
  const page = await mount(() => "leaving");
  try {
    await page.press();
    assert.equal(page.button.getAttribute("aria-disabled"), "true");
    const restored = new window.Event("pageshow");
    Object.assign(restored, { persisted: true });
    await act(async () => { window.dispatchEvent(restored); });
    assert.equal(page.button.getAttribute("aria-disabled"), null);
    assert.equal(topLoader.state().phase, "idle");
  } finally { await page.unmount(); }
});

test("work that waits for the refreshed screen keeps the button off until it is drawn", async () => {
  const saved = request(), drawn = request();
  const page = await mount(async () => { await saved.promise; await drawn.promise; });
  try {
    await page.press();
    await act(async () => { saved.resolve(); });
    assert.equal(page.button.getAttribute("aria-disabled"), "true", "saved, but the new screen is not drawn yet");
    await act(async () => { drawn.resolve(); });
    assert.equal(page.button.getAttribute("aria-disabled"), null);
  } finally { await page.unmount(); }
});

test("an error turns the button on, ends the bar and leaves the focus on the button", async () => {
  const sent = request();
  const page = await mount(() => sent.promise);
  try {
    page.button.focus();
    await page.press();
    await pause(TOP_LOADER_DELAY + 30);
    assert.equal(topLoader.state().phase, "running");
    await act(async () => { sent.reject(new Error("We could not reach the server.")); });
    assert.equal(page.button.getAttribute("aria-disabled"), null);
    assert.equal(page.button.textContent, "Send");
    assert.equal(document.querySelector('[role="alert"]')?.textContent, "We could not reach the server.");
    assert.equal(focusOn(), "button");
    assert.notEqual(topLoader.state().phase, "running", "the bar ends");
  } finally { await page.unmount(); }
});

test("focus lost while the action ran (Enter in a field that turned off) goes back to that field when the action ends", async () => {
  const sent = request();
  const page = await mount(() => sent.promise);
  try {
    page.field.focus();
    assert.equal(focusOn(), "input");
    await page.press();
    // What a browser does to the focus of a field that turns off (happy-dom leaves it there).
    await act(async () => { page.field.disabled = false; page.field.blur(); page.field.disabled = true; });
    assert.equal(focusOn(), "body");
    await act(async () => { sent.resolve(); });
    assert.equal(focusOn(), "input");
  } finally { await page.unmount(); }
});
