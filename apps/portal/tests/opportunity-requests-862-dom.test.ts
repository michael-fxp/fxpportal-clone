import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { StrictMode, act, createElement } from "react";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";

/*
 * Issue #862, in a DOM (happy-dom): faults the browser walk found that markup alone cannot show. A click in a row's menu is not a click on the row, a request preview that is left
 * stops its read, and the address keeps what the page wrote. Made-up data.
 */
const window = new Window({ url: "https://portal.test/opportunities" });
Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(window.document, { oninput: null });
for (const name of Object.getOwnPropertyNames(window)) {
  const value = (window as unknown as Record<string, unknown>)[name];
  if (name in globalThis || typeof value !== "function") continue;
  if (/^[A-Z]/.test(name) || ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].includes(name)) Object.assign(globalThis, { [name]: /^[A-Z]/.test(name) ? value : (value as (...args: unknown[]) => unknown).bind(window) });
}
Object.assign(globalThis, { Event: window.Event, CustomEvent: window.CustomEvent, NodeFilter: window.NodeFilter });
const reads: { url: string; signal?: AbortSignal | null }[] = [];
globalThis.fetch = ((url: string, init: RequestInit = {}) => { reads.push({ url, signal: init.signal }); return new Promise<Response>(() => undefined); }) as typeof fetch;

const { createRoot } = await import("react-dom/client"), { createPortal } = await import("react-dom");
const { RecordDataTable, ToastProvider } = await import("@fxp/design-system");
const { RequestPreviewModal } = await import("../src/components/opportunity-request-preview");
const { useAddress } = await import("../src/lib/use-address");

const mount = async (view: React.ReactElement) => {
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host), draw = (next: React.ReactElement) => act(async () => root.render(next));
  await draw(view); return { host, draw, close: () => act(async () => { root.unmount(); host.remove(); }) };
};
const press = (node: Element) => act(async () => { node.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }) as unknown as Event); });

test("AC3: a click on a row opens it; a click on its button, or in a menu or dialog opened from it, does not", async () => {
  const opened: string[] = [];
  const cell = (row: { id: string }) => createElement(React.Fragment, null, createElement("span", { id: "text" }, row.id), createElement("button", { id: "own", type: "button" }, "Review"), createPortal(createElement("div", { id: "menu-item", role: "menuitem" }, "Not a fit"), document.body));
  const table = await mount(createElement(RecordDataTable<{ id: string }>, { label: "Requests", columns: [{ key: "a", header: "A", render: cell }], rows: [{ id: "r1" }], rowKey: row => row.id, onRowClick: row => { opened.push(row.id); } } as unknown as React.ComponentProps<typeof RecordDataTable<{ id: string }>>));
  await press(document.getElementById("menu-item")!); await press(document.getElementById("own")!); assert.deepEqual(opened, []);
  await press(document.getElementById("text")!); assert.deepEqual(opened, ["r1"]);
  await table.close();
});

test("AC21: a preview that is changed or closed stops its read, so no answer is left open", async () => {
  const modal = (requestId: string) => createElement(ToastProvider, null, createElement(RequestPreviewModal, { requestId, onClose: () => undefined, onChanged: () => undefined }));
  const view = await mount(modal("r1")); assert.deepEqual(reads.map(read => [read.url, read.signal?.aborted]), [["/api/opportunity-requests/r1", false]]);
  await view.draw(modal("r2")); assert.deepEqual(reads.map(read => [read.url, read.signal?.aborted]), [["/api/opportunity-requests/r1", true], ["/api/opportunity-requests/r2", false]]);
  await view.close(); assert.equal(reads[1].signal?.aborted, true);
});

test("AC1, AC5: the address keeps what the page wrote, and a link followed later still wins", async () => {
  let change: ReturnType<typeof useAddress>[1] = () => undefined;
  const Probe = () => { const [address, set] = useAddress(); change = set; return createElement("output", null, address.toString()); };
  const at = (query: string) => createElement(StrictMode, null, createElement(SearchParamsContext.Provider, { value: new URLSearchParams(query) as never }, createElement(Probe)));
  const page = await mount(at("")), shown = () => page.host.querySelector("output")!.textContent;
  await act(async () => change({ tab: "requests" })); assert.equal(shown(), "tab=requests");
  await act(async () => change({ q: "ada" })); await page.draw(at("tab=requests")); assert.equal(shown(), "tab=requests&q=ada", "a late report of the first write does not undo the second");
  await page.draw(at("tab=requests&q=ada")); await page.draw(at("tab=requests&request=r9")); assert.equal(shown(), "tab=requests&request=r9", "a notice's link opens its request");
  await act(async () => change({ request: "" })); assert.equal(shown(), "tab=requests");
  await page.close();
});
