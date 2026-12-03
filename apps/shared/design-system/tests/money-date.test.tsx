// Markup checks for MoneyInput and DatePicker. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DatePicker, MoneyInput, cleanAmount, currencySymbol, fieldIsoDate, formatIsoDate, localIsoDate, parseIsoDate } from "../src";

const noop = () => {};

test("MoneyInput: a muted symbol, a decimal input, the currency button inside the field, chips and the range hint", () => {
  const html = renderToStaticMarkup(createElement(MoneyInput, { id: "price", name: "totalPrice", value: "60.00", onChange: noop, currency: "USD", currencies: ["USD", "EUR"], quickAdd: [10, 50, 100], min: 1, max: 2480 }));
  assert.match(html, /<span class="ds-money__symbol" aria-hidden="true">\$<\/span>/);
  const input = html.match(/<input id="price"[^>]*>/)?.[0] ?? "";
  for (const part of ['type="text"', 'inputMode="decimal"', 'name="totalPrice"', 'value="60.00"', 'aria-describedby="price-range"']) assert.ok(input.includes(part), part);
  assert.ok(html.indexOf("ds-money__currency") > html.indexOf("ds-money__input") && html.indexOf("ds-money__currency") < html.indexOf("ds-money__toolbar"), "the currency button sits inside the field, after the amount");
  assert.match(html, /aria-label="Currency"/);
  assert.match(html, /role="group" aria-label="Quick add"/);
  for (const chip of ["$10", "$50", "$100"]) assert.match(html, new RegExp(`aria-label="Add \\${chip}">\\+\\${chip}<`));
  assert.match(html, /<span id="price-range" class="ds-money__range">\$1\.00 to \$2,480\.00<\/span>/);
});

test("MoneyInput: no currency list shows the code as text; no chips and no range means no toolbar; an error marks the field", () => {
  const html = renderToStaticMarkup(createElement(MoneyInput, { value: "", onChange: noop, currency: "EUR", "aria-invalid": true }));
  assert.match(html, /<span class="ds-money__symbol" aria-hidden="true">€<\/span>/);
  assert.match(html, /<span class="ds-money__code">EUR<\/span>/);
  assert.doesNotMatch(html, /ds-money__toolbar|Quick add/);
  assert.match(html, /class="field ds-money__control is-error"/);
});

test("amount helpers: symbols by code, typing kept to one point and two decimals", () => {
  assert.equal(currencySymbol("USD"), "$");
  assert.equal(currencySymbol("PHP"), "₱");
  assert.equal(currencySymbol(""), "");
  assert.equal(currencySymbol("nope"), "");
  assert.equal(cleanAmount("1,2a00.505"), "1200.50");
  assert.equal(cleanAmount("1.2.3"), "1.23");
  assert.equal(cleanAmount("abc"), "");
});

test("DatePicker: a field button with the calendar icon and the date as DD/MM/YYYY, a hidden input carries the ISO value", () => {
  const html = renderToStaticMarkup(createElement(DatePicker, { id: "paid", name: "paymentDate", value: "2026-11-18", onChange: noop, max: "2026-11-19" }));
  assert.match(html, /<button id="paid" type="button" class="field ds-date-picker" aria-haspopup="dialog" aria-expanded="false"/);
  assert.match(html, /<svg[^>]*class="ds-date-picker__icon"/);
  assert.match(html, /<span class="ds-date-picker__value">18\/11\/2026<\/span>/);
  assert.match(html, /<input type="hidden" name="paymentDate" value="2026-11-18"\/>/);
  const empty = renderToStaticMarkup(createElement(DatePicker, { value: "", onChange: noop, placeholder: "Pick a date" }));
  assert.match(empty, /class="ds-date-picker__value is-placeholder">Pick a date</);
});

test("date helpers: local YYYY-MM-DD both ways, impossible dates refused", () => {
  assert.equal(localIsoDate(new Date(2026, 0, 5)), "2026-01-05");
  assert.equal(parseIsoDate("2026-02-30"), undefined);
  assert.equal(parseIsoDate("2026-11-18")?.getDate(), 18);
  assert.equal(formatIsoDate("bad"), "");
  // Issue #365: a date field shows DD/MM/YYYY whatever the locale; running text keeps the long form.
  assert.equal(fieldIsoDate("2026-01-05"), "05/01/2026");
  assert.equal(fieldIsoDate("2026-02-30"), "");
  assert.equal(formatIsoDate("2026-11-18"), "November 18, 2026");
});

test("the money and date styles use theme tokens only", () => {
  const css = readFileSync(new URL("../src/styles/money-date.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/money-date\.css";/);
});
