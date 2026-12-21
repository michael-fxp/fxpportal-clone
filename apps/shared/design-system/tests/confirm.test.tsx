// Issue #691: `useConfirm` in a DOM (happy-dom): the answer, Esc, the backdrop, where focus starts and where it returns, and one dialog at a time. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const window = new Window({ url: "https://portal.test/" });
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
const { createRoot } = await import("react-dom/client");
const { ConfirmProvider, useConfirm } = await import("../src/components/confirm");
// The provider loads the dialog's code lazily; load it once up front so a slow first import does not race the fixed wait below.
await import("../src/components/modal");
type Options = Parameters<ReturnType<typeof useConfirm>>[0];

const SAMPLE: Options = { title: "Remove this parent?", body: "They stop seeing this player at once.", confirmLabel: "Remove parent", tone: "danger" };

/** A button that asks `options` and records each answer, under a provider. */
function Asker({ options, answers, label = "Ask" }: { options: Options; answers: boolean[]; label?: string }) {
  const askConfirm = useConfirm();
  return <button type="button" onClick={() => void askConfirm(options).then(answer => { answers.push(answer); })}>{label}</button>;
}

async function mount(...askers: { options: Options; label?: string }[]) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container), answers: boolean[] = [];
  await act(async () => root.render(<ConfirmProvider>{askers.map((asker, index) => <Asker key={index} options={asker.options} label={asker.label} answers={answers} />)}</ConfirmProvider>));
  const buttons = (scope: ParentNode) => [...scope.querySelectorAll<HTMLButtonElement>("button")];
  const trigger = (label = "Ask") => buttons(container).find(entry => entry.textContent === label)!;
  /** The dialogs in the page. Its code loads on the first question, so wait a moment for it. */
  const dialogs = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); return [...document.body.querySelectorAll<HTMLElement>('[role="dialog"]')]; };
  return {
    answers, trigger, dialogs,
    /** Focus the trigger the way a click on it does, then press it. */
    open: async (label = "Ask") => { const button = trigger(label); button.focus(); await act(async () => { button.click(); }); return dialogs(); },
    press: async (label: string) => {
      const button = buttons(document.body.querySelector('[role="dialog"]')!).find(entry => (entry.textContent || entry.getAttribute("aria-label")) === label);
      assert.ok(button, `the dialog has a ${label} button`);
      await act(async () => { button.click(); });
    },
    key: async (key: string) => { await act(async () => { document.activeElement?.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); }); },
    clickBackdrop: async () => {
      const backdrop = document.body.querySelector(".modal__backdrop");
      assert.ok(backdrop, "the backdrop is on the page");
      // A plain event of the type Radix listens for: happy-dom's own PointerEvent never reaches Radix's document listener (tried: the dialog stays open).
      await act(async () => { backdrop.dispatchEvent(new window.Event("pointerdown", { bubbles: true, cancelable: true })); });
    },
    unmount: () => act(async () => { root.unmount(); container.remove(); }),
  };
}

test("it draws the title, the body and the named button, and the answer is true when the action is confirmed", async () => {
  const page = await mount({ options: SAMPLE });
  try {
    const [dialog] = await page.open();
    assert.ok(dialog, "a dialog opened");
    assert.match(dialog.textContent ?? "", /Remove this parent\?They stop seeing this player at once\.CancelRemove parent/);
    assert.equal(dialog.querySelector("h2")?.textContent, "Remove this parent?");
    assert.deepEqual(page.answers, [], "no answer while it is open");
    await page.press("Remove parent");
    assert.deepEqual(page.answers, [true]);
    assert.deepEqual(await page.dialogs(), [], "it closes once answered");
  } finally { await page.unmount(); }
});

test("Cancel, the close button, Esc and a click on the backdrop answer false", async () => {
  const page = await mount({ options: SAMPLE });
  try {
    await page.open(); await page.press("Cancel");
    await page.open(); await page.press("Close");
    await page.open(); await page.key("Escape");
    await page.open(); await page.clickBackdrop();
    assert.deepEqual(page.answers, [false, false, false, false]);
    assert.deepEqual(await page.dialogs(), []);
  } finally { await page.unmount(); }
});

test("focus starts on Cancel for a danger question and on the confirm button for the rest", async () => {
  const page = await mount({ options: SAMPLE, label: "Danger" }, { options: { title: "Tick VAT?", confirmLabel: "Tick VAT" }, label: "Brand" });
  try {
    await page.open("Danger");
    assert.equal(document.activeElement?.textContent, "Cancel");
    await page.press("Cancel");
    await page.open("Brand");
    assert.equal(document.activeElement?.textContent, "Tick VAT");
    await page.press("Cancel");
  } finally { await page.unmount(); }
});

test("the confirm button is red for a danger question and the brand button for the rest", async () => {
  const page = await mount({ options: SAMPLE, label: "Danger" }, { options: { title: "Tick VAT?", confirmLabel: "Tick VAT" }, label: "Brand" });
  try {
    const [danger] = await page.open("Danger");
    const red = [...danger!.querySelectorAll("button")].find(entry => entry.textContent === "Remove parent");
    assert.match(red?.className ?? "", /btn-destructive/);
    await page.press("Cancel");
    const [brand] = await page.open("Brand");
    const gold = [...brand!.querySelectorAll("button")].find(entry => entry.textContent === "Tick VAT");
    assert.match(gold?.className ?? "", /btn-primary/);
    assert.equal(brand!.querySelector(".modal__description"), null, "no body, no description");
    await page.press("Cancel");
  } finally { await page.unmount(); }
});

test("focus goes back to the button that asked, after an answer and after Esc", async () => {
  const page = await mount({ options: SAMPLE });
  try {
    await page.open();
    assert.notEqual(document.activeElement, page.trigger(), "the dialog took focus");
    await page.press("Remove parent");
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    assert.equal(document.activeElement, page.trigger(), "after Remove parent");
    await page.open(); await page.key("Escape");
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    assert.equal(document.activeElement, page.trigger(), "after Esc");
  } finally { await page.unmount(); }
});

/** A dropdown: its opener names the menu with `aria-controls`; choosing the option closes the menu and asks. */
function MenuAsker({ answers }: { answers: boolean[] }) {
  const askConfirm = useConfirm();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button type="button" aria-controls="access-menu" aria-expanded={open} onClick={() => setOpen(true)}>Workspace access</button>
      {open && <div id="access-menu" role="group"><button type="button" onClick={() => { setOpen(false); void askConfirm(SAMPLE).then(answer => { answers.push(answer); }); }}>Editor</button></div>}
    </>
  );
}

test("asked from a menu option that closes, focus goes back to the control that opened the menu, not the page", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container), answers: boolean[] = [];
  await act(async () => root.render(<ConfirmProvider><MenuAsker answers={answers} /></ConfirmProvider>));
  const opener = container.querySelector<HTMLButtonElement>("[aria-controls]")!;
  try {
    await act(async () => { opener.click(); });
    const option = [...container.querySelectorAll("button")].find(button => button.textContent === "Editor")!;
    option.focus();
    await act(async () => { option.click(); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    assert.ok(document.body.querySelector('[role="dialog"]'), "the question is open");
    assert.equal(container.querySelector("#access-menu"), null, "the menu closed");
    await act(async () => { document.activeElement?.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    assert.deepEqual(answers, [false]);
    assert.equal(document.activeElement, opener, "focus is on Workspace access, not on the page");
  } finally { await act(async () => { root.unmount(); container.remove(); }); }
});

test("only one dialog is open at a time: a question asked meanwhile is answered false and the open one stays", async () => {
  const page = await mount({ options: SAMPLE, label: "First" }, { options: { title: "Tick VAT?", confirmLabel: "Tick VAT" }, label: "Second" });
  try {
    await page.open("First");
    // Press the second asker without the first's backdrop in the way, as a keyboard shortcut or a timer could.
    await act(async () => { page.trigger("Second").click(); });
    const open = await page.dialogs();
    assert.equal(open.length, 1, "still one dialog");
    assert.equal(open[0]!.querySelector("h2")?.textContent, "Remove this parent?", "the first question is the one open");
    assert.deepEqual(page.answers, [false], "the second was refused");
    await page.press("Remove parent");
    assert.deepEqual(page.answers, [false, true], "the first still gets its answer");
    // Two questions in one tick (a double click before React renders) open one dialog and run the action at most once.
    await act(async () => { page.trigger("First").click(); page.trigger("First").click(); });
    assert.equal((await page.dialogs()).length, 1);
    assert.deepEqual(page.answers, [false, true, false]);
    await page.press("Cancel");
  } finally { await page.unmount(); }
});

test("a question that is open when the provider unmounts is answered false, so nothing waits for ever", async () => {
  const page = await mount({ options: SAMPLE });
  await page.open();
  await page.unmount();
  assert.deepEqual(page.answers, [false]);
  assert.deepEqual([...document.body.querySelectorAll('[role="dialog"]')], []);
});

test("useConfirm without a provider says what is missing", () => {
  const Lonely = () => { useConfirm(); return null; };
  const quiet = console.error; console.error = () => undefined;
  try { assert.throws(() => renderToStaticMarkup(<Lonely />), /useConfirm needs a ConfirmProvider above it\./); } finally { console.error = quiet; }
});
