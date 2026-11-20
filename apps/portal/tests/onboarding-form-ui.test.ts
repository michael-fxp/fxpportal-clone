// Markup checks for the Onboard Player form: email and WhatsApp side by side, the money inputs and the payment date picker.
import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OnboardingForm } from "../src/components/onboarding-form";
import { emptyAnswers } from "../src/lib/onboarding";

Object.assign(globalThis, { React });
const render = (answers = {}) => renderToStaticMarkup(createElement(OnboardingForm, { initial: { ...emptyAnswers(), ...answers } } as never));

test("contact: the player's email and the WhatsApp number share one grid row, and WhatsApp is marked with * like the other required fields", () => {
  const html = render();
  const grid = html.slice(html.indexOf('class="wizard-grid"'));
  const email = grid.indexOf("Player&#x27;s email address *"), phone = grid.indexOf("WhatsApp number *");
  assert.ok(email > 0 && phone > email, "WhatsApp follows the email inside the contact grid");
  assert.match(html, /class="phone-component"/, "no .wizard-field on the phone field, whose input rule drew a second border inside the phone box");
  assert.doesNotMatch(html, /WhatsApp number \(required\)/);
});

test("payment: Payment plan beside Payment date, then the two MoneyInputs; their currency button is the only currency choice", () => {
  const html = render({ currency: "EUR", totalPrice: "1200.00", amountPaid: "600.00", paymentDate: "2026-11-18" });
  for (const name of ["totalPrice", "amountPaid"]) assert.match(html, new RegExp(`<input id="[^"]+" type="text" inputMode="decimal"[^>]*class="ds-money__input"[^>]*name="${name}"`));
  assert.equal(html.match(/class="ds-money__symbol" aria-hidden="true">€</g)?.length, 2, "both amounts show the form currency's symbol");
  assert.equal(html.match(/role="group" aria-label="Quick add"/g)?.length, 2);
  assert.match(html, /aria-label="Add €1,000"/);
  assert.match(html, /class="field ds-date-picker"[^>]*>.*November 18, 2026/);
  assert.match(html, /<input type="hidden" name="paymentDate" value="2026-11-18"\/>/);
  assert.doesNotMatch(html, /type="date"/);
  assert.doesNotMatch(html, /Select a currency|>Currency<\/label>/, "no separate Currency field");
  const order = ["Payment plan", "Payment date", "Total program price", "Amount paid"].map(label => html.indexOf(">" + label + "</label>"));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), "plan, date, price, paid");
});
