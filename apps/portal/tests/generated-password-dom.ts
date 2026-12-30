import assert from "node:assert/strict";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";

/*
 * Issue #900: the Invite user form and the Reset password modal in a DOM (happy-dom), for the tests of the generated password field. The server is a fake `fetch` that keeps what
 * the form sent, and the clipboard is a fake that keeps what Copy wrote. Fictional data only.
 */
export const window = new Window({ url: "https://portal.test/users" });
// React decides at load whether the browser has `input` events: the document must exist before react-dom is imported.
Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node, FormData: window.FormData, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(window.document, { oninput: null });
// Radix reads the DOM classes and a few functions from the global scope: copy what Node does not have.
for (const name of Object.getOwnPropertyNames(window)) {
  const value = (window as unknown as Record<string, unknown>)[name];
  if (name in globalThis || typeof value !== "function") continue;
  if (/^[A-Z]/.test(name) || ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].includes(name)) Object.assign(globalThis, { [name]: /^[A-Z]/.test(name) ? value : (value as (...args: unknown[]) => unknown).bind(window) });
}
Object.assign(globalThis, { Event: window.Event, CustomEvent: window.CustomEvent, NodeFilter: window.NodeFilter, KeyboardEvent: window.KeyboardEvent, matchMedia: window.matchMedia.bind(window) });

/** What Copy wrote, newest last. */
export const copied: string[] = [];
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: "node", clipboard: { writeText: async (text: string) => { copied.push(text); } } } });

export type Sent = { url: string; method: string; body: Record<string, unknown> };
/** Every request the page made. `answer` is what the next ones get; a test can hold it open to see the busy state. */
export const server = { sent: [] as Sent[], answer: (async () => Response.json({ id: "new-1", status: "invited" }, { status: 201 })) as () => Promise<Response> };
globalThis.fetch = (async (input: string | URL | Request, init?: { method?: string; body?: unknown }) => {
  server.sent.push({ url: String(input), method: init?.method ?? "GET", body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
  return server.answer();
}) as typeof fetch;

const { createRoot } = await import("react-dom/client");

/** Mounts `element` and hands back what a person does with it. The page is the whole document, because a modal draws in the body. */
export async function mount(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  const page = {
    /** The password input of the field, shown or masked. */
    password: () => document.body.querySelector<HTMLInputElement>(".auth-password input")!,
    button: (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(button => (button.getAttribute("aria-label") ?? button.textContent?.trim()) === label),
    press: async (label: string) => { const button = page.button(label); assert.ok(button, `the ${label} button is on the page`); await act(async () => { button.click(); }); },
    fill: (name: string, value: string) => { document.body.querySelector<HTMLInputElement>(`input[name="${name}"]`)!.value = value; },
    submit: () => act(async () => { document.body.querySelector("form")!.requestSubmit(); }),
    text: () => document.body.textContent ?? "",
    unmount: async () => { await act(async () => root.unmount()); container.remove(); },
  };
  return page;
}
