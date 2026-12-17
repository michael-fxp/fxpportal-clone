import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";

/*
 * Issue #622: the CV form's Height and Weight inputs in a DOM. The player types a number in cm or ft / in (kg or lbs) and the answer is stored as "<cm> cm" or "<kg> kg";
 * switching the unit converts what is shown; an unreadable older answer shows as a note over blank boxes; an error shows under the control.
 */
const window = new Window({ url: "https://portal.test/player/cv" });
// React decides at load whether the browser has `input` events: the document must exist, with `oninput`, before react-dom is imported (so typing reaches onChange).
Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(window.document, { oninput: null });
const { createRoot } = await import("react-dom/client");
const { BodyMeasureField } = await import("../src/components/body-measure-field");
const { cvSubmitErrors, emptyCvAnswers } = await import("../src/lib/cv-answers");

type Harness = { stored: () => string; set: (value: string) => Promise<void>; box: (name: string) => HTMLInputElement; type: (name: string, text: string) => Promise<void>; unit: (label: string) => Promise<void>; text: () => string; html: () => string; unmount: () => Promise<void> };
async function mount(measure: "height" | "weight", initial: string, error = ""): Promise<Harness> {
  let stored = initial, push: (value: string) => void = () => undefined;
  function Parent() {
    const [value, setValue] = React.useState(initial);
    push = setValue; stored = value;
    return React.createElement(BodyMeasureField, { measure, name: `personal.${measure}`, value, error, onChange: next => { stored = next; setValue(next); } });
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(Parent)));
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
  const box = (name: string) => container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  return {
    stored: () => stored, box, text: () => container.textContent ?? "", html: () => container.innerHTML,
    set: async value => { await act(async () => push(value)); },
    type: async (name, text) => { await act(async () => { setter.call(box(name), text); box(name).dispatchEvent(new window.Event("input", { bubbles: true })); }); },
    unit: async label => { const button = [...container.querySelectorAll("button")].find(item => item.textContent === label)!; await act(async () => { button.click(); }); },
    unmount: () => act(async () => root.unmount()),
  };
}

test("height in centimetres: the number typed is stored as '<cm> cm', and a blank box stores nothing", async () => {
  const field = await mount("height", "");
  await field.type("personal.height", "182"); assert.equal(field.stored(), "182 cm");
  await field.type("personal.height", ""); assert.equal(field.stored(), "");
  await field.type("personal.height", "18x2"); assert.equal(field.stored(), "182 cm", "a stray letter never reaches the answer");
  await field.type("personal.height", "300"); assert.equal(field.stored(), "300 cm", "out of range is kept in a draft; Send to team says so");
  await field.unmount();
});

test("height in feet and inches: 6 ft 0 in is stored as 183 cm; switching units converts what is shown and does not change the stored answer", async () => {
  const field = await mount("height", "182 cm");
  assert.equal(field.box("personal.height").value, "182");
  await field.unit("ft / in");
  assert.deepEqual([field.box("personal.height").value, field.box("personal.height.inches").value], ["6", "0"], "182 cm is 71.65 in, shown as 6 ft 0 in");
  assert.equal(field.stored(), "182 cm", "switching only changes what is shown");
  await field.type("personal.height.inches", "11"); assert.equal(field.stored(), "211 cm", "6 ft 11 in");
  await field.type("personal.height", "5"); assert.equal(field.stored(), "180 cm", "5 ft 11 in");
  await field.type("personal.height", "6"); await field.type("personal.height.inches", "0"); assert.equal(field.stored(), "183 cm", "6 ft 0 in");
  await field.type("personal.height.inches", ""); assert.equal(field.stored(), "183 cm", "feet alone");
  await field.type("personal.height", "5"); assert.equal(field.stored(), "152 cm", "5 ft");
  await field.type("personal.height", "6"); await field.type("personal.height.inches", "0");
  await field.unit("cm"); assert.equal(field.box("personal.height").value, "183");
  await field.unmount();
});

test("weight in kilograms and pounds: 168 lbs is stored as 76 kg", async () => {
  const field = await mount("weight", "");
  await field.type("personal.weight", "76"); assert.equal(field.stored(), "76 kg");
  await field.unit("lbs"); assert.equal(field.box("personal.weight").value, "168"); assert.equal(field.stored(), "76 kg");
  await field.type("personal.weight", "172"); assert.equal(field.stored(), "78 kg");
  await field.unit("kg"); assert.equal(field.box("personal.weight").value, "78");
  await field.unmount();
});

test("an older answer: readable text prefills cleanly; text that cannot be read leaves the box blank with a note until a number is typed", async () => {
  const readable = await mount("height", "1.82 m");
  assert.equal(readable.box("personal.height").value, "182"); assert.doesNotMatch(readable.text(), /Previously saved/);
  await readable.unmount();

  const legacy = await mount("height", "tall");
  assert.equal(legacy.box("personal.height").value, "", "the input starts empty");
  assert.match(legacy.text(), /Previously saved as "tall"\. Enter your height as a number, 140 to 220 cm\./);
  assert.equal(legacy.stored(), "tall", "nothing is rewritten until the player types");
  assert.ok(cvSubmitErrors({ ...emptyCvAnswers(), personal: { ...emptyCvAnswers().personal, height: legacy.stored() } })["personal.height"], "and Send to team asks for a number");
  await legacy.type("personal.height", "183");
  assert.equal(legacy.stored(), "183 cm"); assert.doesNotMatch(legacy.text(), /Previously saved/); assert.match(legacy.text(), /140 to 220 cm\./);
  await legacy.unmount();
});

test("the answer changing from outside (a CV import, Clear the filled details) shows in the boxes, in the unit chosen", async () => {
  const field = await mount("weight", "");
  await field.unit("lbs");
  await field.set("78 kg"); assert.equal(field.box("personal.weight").value, "172");
  await field.set(""); assert.equal(field.box("personal.weight").value, "");
  await field.unmount();
});

test("an error shows under the control, after the boxes and the unit toggle", async () => {
  const field = await mount("weight", "", "Enter your weight.");
  const html = field.html();
  assert.ok(html.indexOf('role="alert"') > html.lastIndexOf("<input"), "the error is below the input");
  assert.ok(html.indexOf('role="alert"') > html.indexOf("Weight unit"), "and below the unit toggle");
  assert.match(html, /aria-invalid="true"/); assert.match(field.text(), /Enter your weight\./);
  await field.unmount();
});
